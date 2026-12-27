'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module ipc/config-seguro
 * @description cfg:get / cfg:toggle seguros (segredos nunca voltam em texto, só chaves permitidas), switches das Configurações, "Copiar diagnóstico" e "Testar" das chaves.
 * Separado do ipc-registry.js em 21/12/2026 (mesmo código, só mudou de arquivo).
 */
const { app } = require('electron');
const config = require('../config-store');
const state = require('../state-store');
const companion = require('../features/companion');
const tts = require('../tts/tts-manager');
const cloud = require('../tts/cloud-provider');
const aiRouter = require('../ai/ai-router');
const { setWakeWord } = require('./diagnostico-voz');

/* ---- Config vista pelo renderer: segredos nunca voltam em texto ---- */

/* Chaves que os renderers podem GRAVAR por cfg:toggle (antes qualquer caminho passava).
 * Levantamento (config.html, settings, onboarding): nenhum renderer LÊ segredo; só gravam.
 * As planas do fim (screenFreq … aiModel, pin … dev) são o que as telas gravam hoje; mantidas
 * para não mudar comportamento, mesmo que nenhum módulo leia algumas delas. */
const CFG_TOGGLE_PERMITIDAS = new Set([
  // config.html (switches)
  'appearance.cursor', 'appearance.cursorEstilo', 'appearance.capa', 'appearance.nota', 'appearance.menus',
  'games.gameCoachEnabled', 'games.companionInGame', 'games.lol.autoCards', 'games.rocketLeague.on', 'mlEnabled', 'mlCacheRespostas',
  'pin', 'spin', 'login', 'comp', 'guarda', 'diarioAuto', 'fechar', 'dev',
  // settings / onboarding
  'ai.provider', 'ai.gemini.key', 'ai.claude.key', 'ai.openrouter.key',
  'ai.groq.key', 'ai.cerebras.key', 'ai.nvidia.key', 'ai.livres', 'voz.nuvem', 'voz.microfone', 'arrastar.borda', 'arrastar.mascote', 'arrastar.noNavegador', 'arrastar.sons',   // IAs grátis (vão na frente da cadeia); voz pela Groq
  'ai.gemini.model', 'ai.claude.model', 'ai.openrouter.model', 'ai.ollama.modelLarge',
  'tts.fish.voiceId', 'tts.eleven.voiceId', 'feedback.discordWebhook',
  'screenFreq', 'screenPct', 'talkCooldown', 'ttsVolume', 'ttsProvider', 'aiProvider', 'aiModel',
  'arquivos.marcar.autoLimite',   // teto por dia da marcação automática (Configurações › Voz e inteligência)
  'desempenho.tetoRamMB', 'desempenho.perfil', 'desempenho.economizarNaBateria', 'desempenho.fecharEscondidas', 'desempenho.pesadoSoParado', 'desempenho.olharCPU'   // Desempenho (features/hardware.js, windows.js)
]);

const _ehSegredo = (k) => config.SECRET_PATHS.includes(k);
const _prefixoDeSegredo = (k) => config.SECRET_PATHS.some((sp) => sp.startsWith(k + '.'));

/** cfg:get — segredo: só true/false (tem ou não tem). Prefixo de segredo: subárvore do getSafe (segredos já viram booleanos). */
/* Switches da tela Configurações que NÃO moram no config: cada um lê e grava onde o recurso realmente olha
 * (antes "Modo companheiro", "Guarda de foco", "Diário automático", "Sempre por cima", "Iniciar com o Windows"…
 * gravavam uma chave solta no config que ninguém lia, e ligar/desligar não fazia nada). */
const _loginOpts = () => (app.isPackaged ? {} : { path: process.execPath, args: ['"' + app.getAppPath() + '"'] });
const SWITCHES = {
  comp:        { get: () => { try { return companion.ativo(); } catch (_) { return !!state.get('compOn', false); } },
                 set: (v) => { if (v) companion.open(); else companion.close(); try { require('../windows').emitChange(); } catch (_) {} } },
  compJogos:   { get: () => config.get('games.companionAutoOnGame', true) !== false,
                 set: (v) => { try { companion.setAutoNosJogos(!!v); } catch (_) { config.set('games.companionAutoOnGame', !!v); } } },
  diarioAuto:  { get: () => state.get('diary.autoOn', true) !== false, set: (v) => require('../features/diary').autoSet(!!v) },
  pin:         { get: () => !!state.get('pinned', false),
                 set: (v) => { const w = require('../windows'); w.setCmdPinned(!!v); state.set('pinned', !!v); w.broadcast('pin:changed', !!v); } },
  spin:        { get: () => !!state.get('spotPin', false),
                 set: (v) => { const on = require('../features/spotify-bridge').setPin(!!v); const sw = require('../windows').getSpotify(); if (sw && !sw.isDestroyed()) sw.setAlwaysOnTop(true, on ? 'screen-saver' : 'floating'); } },
  login:       { get: () => { try { return !!app.getLoginItemSettings(_loginOpts()).openAtLogin; } catch (_) { return false; } },
                 set: (v) => { try { app.setLoginItemSettings(Object.assign({ openAtLogin: !!v }, _loginOpts())); } catch (_e) { _avisaErro('ipc-config:57', _e); } } },
  wake:        { get: () => config.get('voz.wakeWord', false) === true, set: (v) => setWakeWord(!!v) },
  voz:         { get: () => config.get('tts.enabled', true) !== false, set: (v) => { config.set('tts.enabled', !!v); if (!v) { try { require('../tts/fila-fala').parar(); } catch (_e) { _avisaErro('ipc-config:59', _e); } } } },
  espiar:      { get: () => state.get('espiar.on', true) !== false, set: (v) => require('../features/screen-comments').setOn(!!v) },
  desenho:     { get: () => state.get('desenho.on', true) !== false, set: (v) => state.set('desenho.on', !!v) },
  desenhoAviso:{ get: () => state.get('desenho.aviso', true) !== false, set: (v) => state.set('desenho.aviso', !!v) },
  desenhoQuieto:{ get: () => state.get('desenho.quieto', true) !== false, set: (v) => state.set('desenho.quieto', !!v) },
  marcarAuto:  { get: () => config.get('arquivos.marcar.auto', true) !== false, set: (v) => config.set('arquivos.marcar.auto', !!v) },
  compVivo:    { get: () => state.get('comp.vivo', true) !== false, set: (v) => { state.set('comp.vivo', !!v); if (!v) { try { require('../features/companion-vivo').parar(); } catch (_) {} } } },
  modo100:     { get: () => { try { return !!require('../game/game-coach').modoTeste(); } catch (_) { return false; } },
                 set: (v) => { try { require('../game/game-coach').handleCommand(v ? 'ativar modo teste' : 'desativar modo teste'); } catch (_e) { _avisaErro('ipc-config:67', _e); } } }
};

function _cfgGetSeguro(key, fb) {
  if (!key) {   // tela Configurações: config inteiro (sem segredos) + o estado real dos switches acima + valores flat
    const o = Object.assign({}, config.getSafe());
    for (const k of Object.keys(SWITCHES)) { try { o[k] = !!SWITCHES[k].get(); } catch (_e) { _avisaErro('ipc-config:73', _e); } }
    // Expõe chaves flat legacy (ttsVolume etc.) para que a UI antiga continue funcionando
    o.ttsVolume = Math.round((+config.get('tts.volume', 1.0) || 1) * 100);
    o.ttsProvider = config.get('tts.provider', 'fish');
    o.screenFreq = config.get('screenCapture.intervalMinutes.min', 30);
    o.screenPct = config.get('screenCapture.musicChancePercent', 30);
    o.talkCooldown = config.get('games.watchTogether.talkCooldownSeconds', 100);
    o.aiProvider = config.get('ai.provider', 'auto');
    o.aiModel = config.get('ai.gemini.model', 'gemini-4-hydrogen');
    try { o.cursorEstilos = Array.from(require('../features/cursores')._estilosDoZip()).sort(); } catch (_) { o.cursorEstilos = []; }   // lista "Estilo do cursor"
    try { o.hardware = require('../features/hardware').estado(); } catch (_) { o.hardware = null; }
    try { o.marcacao = require('../features/busca-arquivos').marcacaoInfo(); } catch (_) { o.marcacao = null; /* esperado: busca ainda não carregou */ }   // última/próxima marcação automática   // Desempenho: PC, perfil, teto e uso de RAM
    return o;
  }
  if (SWITCHES[String(key)]) { try { return !!SWITCHES[String(key)].get(); } catch (_) { return fb; } }
  const k = String(key);
  if (_ehSegredo(k)) return !!config.get(k, '');
  if (_prefixoDeSegredo(k)) {
    const sub = k.split('.').reduce((o, p) => (o && typeof o === 'object') ? o[p] : undefined, config.getSafe());
    return sub === undefined ? fb : sub;
  }
  return config.get(k, fb);
}

/* Efeito imediato de alguns switches (antes só gravavam no config e nada acontecia). */
function _efeitoCfg(k, v) {
  if (k === 'appearance.cursor') { try { require('../features/cursores').ligar(!!v).catch(() => {}); } catch (_e) { _avisaErro('ipc-config:99', _e); } }
  if (k === 'arrastar.borda') { try { require('../features/arrastar-universal').refazBorda(); } catch (_e) { _avisaErro('ipc-config:100', _e); } }
  if (k === 'voz.microfone' && config.get('voz.wakeWord', false) === true) { setWakeWord(false); setWakeWord(true); }   // escuta ligada: reabre já com o microfone novo
  if (k === 'appearance.cursorEstilo') { try { require('../features/cursores').escolher(v).catch(() => {}); } catch (_e) { _avisaErro('ipc-config:102', _e); } }
}

/** Mapa de chaves flat legadas (renderer) para dot-paths corretos (config-store). */
const CFG_FLAT_MAP = {
  ttsVolume: 'tts.volume',
  ttsProvider: 'tts.provider',
  screenFreq: 'screenCapture.intervalMinutes.min',
  screenPct: 'screenCapture.musicChancePercent',
  talkCooldown: 'games.watchTogether.talkCooldownSeconds',
  aiProvider: 'ai.provider',
  aiModel: 'ai.gemini.model'   // simplificado: grava no Gemini por padrão (antes não gravava em lugar nenhum)
};

/** Transforma valores flat antes de salvar (ex.: ttsVolume 0-100 → tts.volume 0.0-1.0). */
function _cfgTransform(flatKey, val) {
  if (flatKey === 'ttsVolume') return Math.max(0, Math.min(1, (+val || 0) / 100));
  /* as telas usam 'elevenlabs'; o TTS (tts-manager / cloud-provider) entende 'eleven' */
  if (flatKey === 'ttsProvider') return String(val || '') === 'elevenlabs' ? 'eleven' : val;
  if (flatKey === 'screenFreq') return Math.max(5, Math.min(240, Math.round(+val) || 30));
  if (flatKey === 'talkCooldown') return Math.max(30, Math.min(600, Math.round(+val) || 100));
  if (flatKey === 'arrastar.borda') return ['direita', 'esquerda', 'desligado'].includes(String(val)) ? String(val) : 'direita';
  if (flatKey === 'arrastar.mascote' || flatKey === 'arrastar.sons') return !!val;
  if (flatKey === 'arrastar.noNavegador') return String(val) === 'extensao' ? 'extensao' : 'dudu';
  if (flatKey === 'arquivos.marcar.autoLimite') return Math.max(0.05, Math.min(1, Math.round((+val || 0.05) * 100) / 100));
  if (flatKey === 'desempenho.tetoRamMB') { const n = Math.round(+val || 0); return n >= 300 ? Math.min(16000, n) : 0; }   // 0 = automático
  if (flatKey === 'desempenho.perfil') return ['leve', 'normal', 'forte'].includes(String(val)) ? String(val) : 'auto';
  if (['desempenho.economizarNaBateria', 'desempenho.fecharEscondidas', 'desempenho.pesadoSoParado', 'desempenho.olharCPU'].includes(flatKey)) return !!val;
  if (flatKey === 'voz.microfone') {   // { id, nome } do microfone escolhido; vazio = padrão do Windows
    if (!val || typeof val !== 'object') return null;
    const id = String(val.id || '').slice(0, 200), nome = String(val.nome || '').slice(0, 120);
    return id || nome ? { id, nome } : null;
  }
  if (flatKey === 'appearance.cursorEstilo') return /^[a-z0-9]{1,24}$/.test(String(val || '')) ? String(val) : '';   // '' = igual à barra
  return val;
}

/* Depois de gravar: o intervalo de comentários de tela é um sorteio entre min e max (max = 2x o mínimo). */
function _depoisDeGravar(mapped, v) {
  if (mapped === 'screenCapture.intervalMinutes.min') config.set('screenCapture.intervalMinutes.max', Math.min(480, v * 2));
  if (mapped === 'ai.nvidia.key' && v) { try { require('../ai/nvidia-sonda').agendar(5000); } catch (_e) { _avisaErro('ipc-config:142', _e); } }
}

/** Voice ID do Fish: vazio = volta para a voz padrão; URL da voz vira o ID; o resto é recusado com explicação. */
function _confereFishVoz(v) {
  const bruto = String(v == null ? '' : v).trim();
  if (!bruto) return config.DEFAULTS.tts.fish.voiceId;
  const id = config.normalizaFishVoz(bruto);
  if (!/^[0-9a-f]{32}$/.test(id)) {
    throw Object.assign(new Error('Isso não parece um Voice ID do Fish. Cole o endereço da voz (fish.audio/m/…) ou o ID de 32 letras e números.'), { user: true });
  }
  return id;
}
function _voiceIdMudou(k) { if (k === 'tts.fish.voiceId' || k === 'tts.eleven.voiceId') { try { tts.resetAvisos(); } catch (_e) { _avisaErro('ipc-config:155', _e); } } }

/** cfg:toggle — só chaves da lista; aceita (chave, valor) ou ({ chave: valor, ... }). Nunca devolve segredo. */
function _cfgToggleSeguro(key, val) {
  if (key && typeof key === 'object' && !Array.isArray(key)) {
    const chaves = Object.keys(key);
    const proibida = chaves.find((k) => !CFG_TOGGLE_PERMITIDAS.has(k));
    if (proibida) throw new Error('Configuração não permitida: ' + proibida);
    for (const k of chaves) {
      const mapped = CFG_FLAT_MAP[k] || k;
      let transformed = _cfgTransform(k, key[k]);
      if (mapped === 'tts.fish.voiceId') transformed = _confereFishVoz(transformed);
      config.set(mapped, transformed);
      _depoisDeGravar(mapped, transformed);
      _efeitoCfg(mapped, transformed);
      _voiceIdMudou(mapped);
    }
    return true;
  }
  const k = String(key || '');
  if (SWITCHES[k]) { SWITCHES[k].set(!!val); try { return !!SWITCHES[k].get(); } catch (_) { return !!val; } }
  if (!CFG_TOGGLE_PERMITIDAS.has(k)) throw new Error('Configuração não permitida: ' + k);
  const mapped = CFG_FLAT_MAP[k] || k;
  let transformed = _cfgTransform(k, val);
  if (mapped === 'tts.fish.voiceId') transformed = _confereFishVoz(transformed);
  config.set(mapped, transformed);
  _depoisDeGravar(mapped, transformed);
  _efeitoCfg(mapped, transformed);
  _voiceIdMudou(mapped);
  return _ehSegredo(mapped) ? !!val : config.get(mapped);
}

/* F1: botão "Copiar diagnóstico" — copia versão, IA, ML e o fim dos logs (sem chaves) */
function _copiaDiagnostico() {
  try {
    const { clipboard, dialog } = require('electron');
    const txt = require('../utils/logger').diagnostico();
    clipboard.writeText(txt);
    dialog.showMessageBox({ type: 'info', title: 'Diagnóstico copiado', noLink: true, buttons: ['OK', 'Abrir pasta dos logs'],
      message: 'Copiei o diagnóstico do Du-Du (' + txt.split('\n').length + ' linhas).',
      detail: 'É só colar (Ctrl+V) junto com a descrição do problema. Nenhuma chave de API vai junto.' })
      .then((r) => { if (r.response === 1) require('electron').shell.openPath(require('../utils/logger').caminho()); })
      .catch(() => {});
  } catch (e) { console.error('[ipc] diagnóstico:', e.message); }
}

/* F4: botão "Testar" das chaves. prov: 'gemini' | 'claude' | 'openrouter' | 'ollama' | 'auto' | 'fish' | 'eleven' */
async function _testaChave(prov) {
  const p = String(prov || 'auto');
  try {
    if (p === 'fish' || p === 'eleven') return { ok: true, msg: await cloud.testar(p) };
    if (p === 'groq' || p === 'cerebras' || p === 'nvidia') {   // IAs grátis no formato da OpenAI
      const livre = require('../ai/livre-client');
      if (!livre.tem(p)) return { ok: false, msg: 'Sem chave do ' + livre.nome(p) + ' salva.' };
      const r = await livre.callText(p, 'Responda apenas: OK', [{ role: 'user', content: 'teste' }], { maxTokens: 16, timeout: 20000 });
      return { ok: true, msg: livre.nome(p) + ' respondeu: ' + String(r || '').trim().slice(0, 40) };
    }
    const alvo = p === 'auto' ? aiRouter.currentProvider() : p;
    const cli = { gemini: '../ai/gemini-client', claude: '../ai/claude-client', openrouter: '../ai/openrouter-client', ollama: '../ai/ollama-client' }[alvo];   // caminho a partir de src/main/ipc/
    if (!cli) return { ok: false, msg: 'Provedor desconhecido: ' + alvo };
    const c = require(cli);
    if (alvo === 'gemini' && !c.hasKey()) return { ok: false, msg: 'Sem chave do Gemini salva.' };
    if (alvo === 'openrouter' && !c.hasKey()) return { ok: false, msg: 'Sem chave do OpenRouter salva.' };
    if (alvo === 'claude' && !config.get('ai.claude.key')) return { ok: false, msg: 'Sem chave da Claude salva.' };
    const r = await c.callText('Responda apenas: OK', [{ role: 'user', content: 'teste' }], { maxTokens: 16, light: true, timeout: 20000 });
    return { ok: true, msg: alvo + ' respondeu: ' + String(r || '').trim().slice(0, 40) };
  } catch (e) {
    return { ok: false, msg: String((e && e.message) || e).slice(0, 200) };
  }
}

module.exports = { _cfgGetSeguro, _cfgToggleSeguro, _copiaDiagnostico, _testaChave };
