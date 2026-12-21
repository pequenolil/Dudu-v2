'use strict';
/**
 * @module config-store
 * @description Reactive config store for Du-Du v2.
 * Uses electron-store + safeStorage to encrypt API keys.
 * Replaces prototype's 3-file cascade + fs.statSync polling.
 */
const path = require('path');
const fs = require('fs');
const { app, safeStorage } = require('electron');
const ElectronStore = require('electron-store');
const paths = require('./utils/paths');

/** Dot-paths that hold API secrets */
const SECRET_PATHS = [
  'ai.gemini.key', 'ai.claude.key', 'ai.openrouter.key', 'ai.openrouter.managementKey', 'ai.nvidia.key', 'ai.groq.key', 'ai.cerebras.key',
  'tts.eleven.key', 'tts.fish.key',
  'feedback.discordWebhook'   // quem tem a URL consegue postar no canal: tratado como segredo
];
// já estava, apenas confirmando que OpenRouter key está incluída

/* ---- Defaults ---- */
const DEFAULTS = {
  version: 2,
  ai: {
    provider: 'auto', fallbackProvider: 'claude',
    gemini: { key: '', model: 'gemini-4-hydrogen', reserveModel: 'gemini-3.5-flash-lite' },
    claude: { key: '', model: 'claude-haiku-5-5', budget: 5.0, price: [0.10, 0.50] },
    openrouter: { key: '', model: 'anthropic/claude-haiku-4.5' },
    visao: { tetoDiario: 300 },   // teto diário de chamadas de visão do app todo (0 = sem teto)
    ollama: { url: 'http://localhost:11434', modelLarge: 'gemma3:12b', modelLight: 'gemma3:4b',
              keepAlive: '30s', contextSize: 4096, vramThresholdMB: 4096 }
  },
  screenCapture: {
    enabled: true, intervalMinutes: { min: 30, max: 60 },
    resolution: 1280, jpegQuality: 70, cooldownSeconds: 120,
    musicChancePercent: 30,
    sensitivePatterns: ['banco','bank','nubank','itau','bradesco','santander',
      'paypal','pix','senha','password','login','sign in','1password',
      'bitwarden','keepass','metamask','carteira','fatura','gov.br','2fa']
  },
  tts: {
    // Fish Audio is the primary cloud provider by default.
    // ElevenLabs is the cloud fallback. XTTS (local) is disabled by default;
    // re-enable via settings by setting provider:'xtts'.
    enabled: true, provider: 'fish', fallbackProvider: 'eleven', volume: 1.0, speed: 1.15,
    xtts: { url: 'http://127.0.0.1:8020', pythonPath: 'C:\\XTTS\\venv\\Scripts\\python.exe',
            speakerRef: 'gohan_animada', vramLimitMB: 10240, autoStart: false },
    eleven: { key: '', voiceId: '', dailyLimit: 10000 },
    fish: { key: '', voiceId: 'f8f4f6ebba814970998f60c7f78503f2' },
    randomVoice: { enabled: false, chancePercent: 15, autoRange: { min: 1, max: 3 } }
  },
  games: {
    gameCoachEnabled: true,
    prefs: {},   // por jogo: 'sempre' | 'nunca' (ausente = perguntar)
    visao: { maxPorHora: 40, maxPorSessao: 150 },   // prints do olheiro de jogo enviados à IA
    // companionInGame: true por padrão — o mascote fica visível por cima do jogo (clique atravessa; Ctrl clica)
    companionInGame: true, overlayLevel: 'screen-saver', throttleBackground: true,
    lol: { enabled: true, timings: [8, 15, 25], chancePerMatch: [50, 100], autoCards: true },
    rocketLeague: { enabled: true, intervalSeconds: { min: 90, max: 150 } },
    watchTogether: { intervalSeconds: 40, talkCooldownSeconds: 100, captureWidth: 960 },
    vpnWarning: { enabled: true, mode: 'ligada' }
  },
  appearance: {
    style: 'cmin', randomStyle: false, nightStyle: 'dark', nightSchedule: true,
    character: 'dudu', characterSize: 120, opacity: 1.0, barMode: 'tela',
    // switches da janela Aparência (config.html): efeito aplicado na hora pelo ipc-registry
    cursor: false, capa: false, nota: false, menus: true
  },
  sounds: {
    enabled: true   // efeitos sonoros da barra (abertura/fechamento/glitch)
  },
  skills: { enabled: true, maxPlugins: 50, autoReload: true },
  // Machine Learning local opcional (ml-brain.js): DESLIGADO por padrão (liga em Liga/Desliga modos).
  // Quando ligado, baixa o modelo Xenova/paraphrase-multilingual-MiniLM-L12-v2 para <userData>/ml-cache em background.
  // Modo companheiro (mascote flutuante): DESLIGADO por padrão. Enquanto false, a janela companion nunca é mostrada.
  compOn: false,
  mlEnabled: false,   // instalação nova: desligado (o modelo ocupa ~300–500 MB de RAM); liga em Liga/Desliga modos
  mlCacheRespostas: false,   // D6: cache semântico de respostas do chat (opcional)
   user: { nickname: '', language: 'pt-BR' },
   feedback: { discordWebhook: '' },   // sem URL no código: vem das Configurações ou de DUDU_FEEDBACK_WEBHOOK
   programs: {}
};

/* ---- Encryption helpers (OS keychain via safeStorage) ---- */

function encrypt(plain) {
  if (!plain) return '';
  try {
    if (safeStorage.isEncryptionAvailable())
      return safeStorage.encryptString(plain).toString('base64');
  } catch (_) {}
  return plain;
}

function decrypt(cipher) {
  if (!cipher) return '';
  try {
    if (safeStorage.isEncryptionAvailable())
      return safeStorage.decryptString(Buffer.from(cipher, 'base64'));
  } catch (_) {}
  return cipher;
}

function readJsonSafe(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); }
  catch (_) { return {}; }
}

/* ---- Legacy migration (prototype flat keys → v2 nested) ---- */

function mapKey(store, data, oldK, newP, secret, xform) {
  if (!(oldK in data) || data[oldK] === '' || data[oldK] == null) return;
  let v = xform ? xform(data[oldK]) : data[oldK];
  if (v === undefined) return;
  if (secret) v = encrypt(String(v));
  store.set(newP, v);
}

function mergeLegacy(store) {
  const files = [
    path.join(paths.srcRoot(), '..', '..', 'config.json'),
    path.join(path.dirname(process.execPath), 'config.json'),
    paths.userConfigPath()
  ];
  for (const f of files) {
    const d = readJsonSafe(f);
    if (!Object.keys(d).length) continue;
    mapKey(store, d, 'provedor',           'ai.provider');
    mapKey(store, d, 'geminiKey',          'ai.gemini.key',         true);
    mapKey(store, d, 'geminiModelo',       'ai.gemini.model');
    mapKey(store, d, 'geminiModeloReserva','ai.gemini.reserveModel');
    mapKey(store, d, 'anthropicKey',       'ai.claude.key',         true);
    mapKey(store, d, 'anthropicModelo',    'ai.claude.model');
    mapKey(store, d, 'claudeOrcamento',    'ai.claude.budget');
    mapKey(store, d, 'claudePreco',        'ai.claude.price');
    mapKey(store, d, 'openrouterKey',      'ai.openrouter.key',     true);
    mapKey(store, d, 'openrouterModelo',   'ai.openrouter.model');
    mapKey(store, d, 'ollamaUrl',          'ai.ollama.url');
    mapKey(store, d, 'modeloOllama',       'ai.ollama.modelLarge');
    mapKey(store, d, 'modeloOllamaLeve',   'ai.ollama.modelLight');
    mapKey(store, d, 'ollamaKeepAlive',    'ai.ollama.keepAlive');
    mapKey(store, d, 'iaVramOutrosMB',     'ai.ollama.vramThresholdMB');
    mapKey(store, d, 'elevenKey',          'tts.eleven.key',        true);
    mapKey(store, d, 'elevenVoz',          'tts.eleven.voiceId');
    mapKey(store, d, 'fishKey',            'tts.fish.key',          true);
    mapKey(store, d, 'fishVoz',            'tts.fish.voiceId');
    mapKey(store, d, 'xttsAjustes',        'tts.speed', false, v => v && v.speed ? v.speed : undefined);
    mapKey(store, d, 'vejaComigoSeg',      'games.watchTogether.intervalSeconds');
    mapKey(store, d, 'vejaComigoFalaSeg',  'games.watchTogether.talkCooldownSeconds');
    mapKey(store, d, 'companheiroJogo',    'games.companionInGame');
    mapKey(store, d, 'nome',               'user.nickname', false, v => Array.isArray(v) ? v[0] : v);
    if (d.programas && typeof d.programas === 'object') {
      store.set('programs', Object.assign({}, store.get('programs', {}), d.programas));
    }
  }
}

/* ---- Store singleton ---- */

/** @type {ElectronStore|null} */
let _store = null;

/**
 * Initialise (or return) the config store singleton.
 * Must be called after app.whenReady() so safeStorage is available.
 * @returns {ElectronStore}
 */
function init() {
  if (_store) return _store;
  _store = new ElectronStore({
    name: 'config',
    defaults: DEFAULTS,
    clearInvalidConfig: true
  });
  // Migração única: o padrão de companionInGame passou de false para true (config antigo já tinha false gravado)
  if (!_store.get('_mig_companionInGame_v2')) {
    _store.set('games.companionInGame', true);
    _store.set('_mig_companionInGame_v2', true);
  }
  /* Padrões de fábrica v3 (instalação nova: pt-BR, personagem Du-Du). */
  if (!_store.get('_mig_padroes_v3')) {
    if (!_store.get('user.language')) _store.set('user.language', 'pt-BR');
    _store.set('_mig_padroes_v3', true);
  }
  /* v4: escuta "Dudu" (Whisper, ~1 GB de RAM) e Machine Learning (~300–500 MB) desligados para TODOS, uma única vez,
   * inclusive quem já usava (a v3 ligava a escuta para eles). Quem religar depois em Liga/Desliga modos mantém a escolha. */
  if (!_store.get('_mig_ram_v4')) {
    _store.set('voz.wakeWord', false);
    _store.set('mlEnabled', false);
    _store.set('_mig_ram_v4', true);
  }
  if (!_store.get('_migrated')) {
    mergeLegacy(_store);
    _store.set('_migrated', true);
  }
  // ---- Migração: se Claude key começa com 'sk-or-' (OpenRouter), mover para ai.openrouter.key ----
  try {
    const claudeKeyEncrypted = _store.get('ai.claude.key', '');
    const claudeKeyDecrypted = decrypt(claudeKeyEncrypted);
    if (claudeKeyDecrypted && claudeKeyDecrypted.startsWith('sk-or-')) {
      _store.set('ai.openrouter.key', claudeKeyEncrypted);  // move a chave já criptografada
      _store.set('ai.claude.key', '');  // limpa a chave inválida
       // Syncronize ai.provider to openrouter so ai-router detects it
       const currentProvider = _store.get('ai.provider', 'gemini');
       if (currentProvider === 'claude') {
         _store.set('ai.provider', 'openrouter');
       }

    }
  } catch (_) {}
  return _store;
}

/* ---- Public helpers ---- */

/* ---- Limpeza de chaves e Voice IDs colados ----
 * Espaço, quebra de linha ou caractere invisível antes/depois da chave quebrava a voz e a IA.
 * Vale ao gravar E ao ler (corrige também o que já estava salvo errado). */
const VOICE_ID_PATHS = ['tts.fish.voiceId', 'tts.eleven.voiceId'];
const _INVISIVEIS = /[\s\u00A0\u200B-\u200D\u2060\uFEFF]+/g;

/** Voice ID do Fish: aceita o ID puro ou o endereço da voz (fish.audio/m/<id>) e devolve só o ID de 32 caracteres. */
function normalizaFishVoz(v) {
  const t = String(v == null ? '' : v).replace(_INVISIVEIS, '');
  const m = t.match(/[0-9a-f]{32}/i);
  return m ? m[0].toLowerCase() : t;
}

function _limpa(keyPath, v) {
  if (typeof v !== 'string') return v;
  if (keyPath === 'tts.fish.voiceId') return normalizaFishVoz(v);
  if (SECRET_PATHS.includes(keyPath) || VOICE_ID_PATHS.includes(keyPath)) {
    return v.replace(_INVISIVEIS, '').replace(/^bearer(?=[A-Za-z0-9_-]{16,})/i, '');   // colou "Bearer xxx"
  }
  return v;
}

/**
 * Get a config value by dot-path, auto-decrypting secrets.
 * @param {string} keyPath
 * @param {*} [fallback]
 * @returns {*}
 */
/* ---- Cópia na memória ----
 * O electron-store (conf) relê o config.json do disco e decodifica o arquivo inteiro a CADA get. Código que consulta
 * uma opção para cada uma das 50 mil imagens da galeria fazia dezenas de milhares de leituras de disco (o Du-Du travava
 * centenas de ms por varredura). Agora o arquivo é lido uma vez e guardado; um set daqui joga a cópia fora, e uma
 * edição feita à mão no config.json é percebida em até 1 s (pela data do arquivo).
 * Objetos e listas saem copiados, para quem mexer no que recebeu não estragar a cópia guardada. */
let _foto = null, _fotoVista = 0, _fotoData = -1;
function _dataDoArquivo(s) { try { return fs.statSync(s.path).mtimeMs; } catch (_) { return -1; } }
function _fotoAtual(s) {
  const agora = Date.now();
  if (_foto && agora - _fotoVista < 1000) return _foto;
  const d = _dataDoArquivo(s);
  if (!_foto || d !== _fotoData) { _foto = s.store; _fotoData = d; }
  _fotoVista = agora;
  return _foto;
}
function _esquece() { _foto = null; _fotoVista = 0; _fotoData = -1; }
function _peloCaminho(obj, keyPath) {
  let o = obj;
  for (const k of String(keyPath).split('.')) {
    if (o == null || typeof o !== 'object' || !Object.prototype.hasOwnProperty.call(o, k)) return undefined;
    o = o[k];
  }
  return o;
}
const _copia = (v) => (v !== null && typeof v === 'object' ? (typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v))) : v);

function get(keyPath, fallback) {
  const s = init();
  let v;
  try {
    v = _peloCaminho(_fotoAtual(s), keyPath);
    v = v === undefined ? fallback : _copia(v);
  } catch (_) { v = s.get(keyPath, fallback); }   // qualquer problema com a cópia: lê do jeito antigo
  if (SECRET_PATHS.includes(keyPath) && typeof v === 'string') v = decrypt(v);
  return _limpa(keyPath, v);
}

/**
 * Set a config value by dot-path, auto-encrypting secrets.
 * @param {string} keyPath
 * @param {*} value
 */
function set(keyPath, value) {
  const s = init();
  value = _limpa(keyPath, value);
  try {
    if (SECRET_PATHS.includes(keyPath) && typeof value === 'string') {
      s.set(keyPath, encrypt(value));
    } else {
      s.set(keyPath, value);
    }
  } finally { _esquece(); }
}

/**
 * Return full config snapshot with secrets decrypted.
 * @returns {object}
 */
function getAll() {
  const s = init();
  const data = JSON.parse(JSON.stringify(s.store));
  for (const sp of SECRET_PATHS) {
    const parts = sp.split('.');
    let obj = data;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!obj[parts[i]]) break;
      obj = obj[parts[i]];
    }
    const last = parts[parts.length - 1];
    if (typeof obj[last] === 'string') obj[last] = decrypt(obj[last]);
  }
  return data;
}

/**
 * Return safe config snapshot (secrets replaced with boolean flags).
 * Suitable for sending to renderer.
 * @returns {object}
 */
function getSafe() {
  const data = getAll();
  for (const sp of SECRET_PATHS) {
    const parts = sp.split('.');
    let obj = data;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!obj[parts[i]]) break;
      obj = obj[parts[i]];
    }
    const last = parts[parts.length - 1];
    if (typeof obj[last] === 'string') obj[last] = !!obj[last];
  }
  return data;
}

/**
 * Subscribe to changes on a specific key path.
 * @param {string} keyPath
 * @param {(newVal: *, oldVal: *) => void} fn
 * @returns {Function} unsubscribe
 */
function onChange(keyPath, fn) {
  return init().onDidChange(keyPath, fn);
}

/** Reset config to defaults */
function reset() { init().clear(); _store = null; _esquece(); }

module.exports = { normalizaFishVoz, init, get, set, getAll, getSafe, onChange, reset, DEFAULTS, SECRET_PATHS, _esquece };


