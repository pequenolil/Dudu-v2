'use strict';
/**
 * Teste simulado do chat aberto da barra (sem Electron, sem rede): envia frases pelo handler real CMD_RUN
 * do ipc-registry e confere que, quando nenhum comando local bate, o texto chega no ai-router (persona do Du-Du)
 * e a resposta (ou o erro real) volta para a barra.
 *   node tests/chat-simulado.js            (usa ../src)
 * Roda também no `npm test` (tests/run-checks.js).
 */
const path = require('path');
const Module = require('module');

const RAIZ = path.resolve(__dirname, '..');
const chamadasIA = [];          // o que chegou nos provedores de IA
let iaModo = 'ok';              // 'ok' | 'falha'
let universoModo = 'ok';        // 'ok' | 'ausente' (universo-dudu.txt não encontrado)
let mlModo = 'off';             // 'off' | 'falso-positivo'
const mlLog = [];

const noop = () => undefined;
const proxyVazio = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : proxyVazio()), apply: () => undefined, construct: () => ({}) });
const ipcHandlers = {};
const electron = new Proxy({
  app: { isPackaged: false, getPath: () => path.join(RAIZ, '.sim-userdata'), getVersion: () => '0.0.0', whenReady: () => Promise.resolve(), on: noop, quit: noop, getAppPath: () => RAIZ, commandLine: { appendSwitch: noop } },
  ipcMain: { handle: (c, fn) => { ipcHandlers[c] = fn; }, on: noop, removeHandler: noop, removeAllListeners: noop, once: noop },
  globalShortcut: { register: () => true, unregister: noop, isRegistered: () => false, unregisterAll: noop },
  clipboard: { writeText: noop, readText: () => '' },
  shell: { openExternal: noop, openPath: async () => '' },
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1920, height: 1080 }, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }), getCursorScreenPoint: () => ({ x: 0, y: 0 }), getAllDisplays: () => [], on: noop },
  BrowserWindow: Object.assign(function () {}, { getAllWindows: () => [], fromWebContents: () => null }),
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (s) => Buffer.from(s), decryptString: (b) => String(b) }
}, { get: (t, k) => (k in t ? t[k] : proxyVazio()) });

class FakeStore {
  constructor(o) { this.d = JSON.parse(JSON.stringify((o && o.defaults) || {})); }
  _get(k) { return String(k).split('.').reduce((a, p) => (a == null ? undefined : a[p]), this.d); }
  get(k, def) { const v = this._get(k); return v === undefined ? def : v; }
  set(k, v) { if (typeof k === 'object') { Object.assign(this.d, k); return; } const ps = String(k).split('.'); let o = this.d; ps.slice(0, -1).forEach((p) => { o = o[p] = o[p] || {}; }); o[ps[ps.length - 1]] = v; }
  has(k) { return this._get(k) !== undefined; }
  delete(k) { this.set(k, undefined); }
  get store() { return this.d; }
}

const clientesIA = {
  'gemini-client':     { hasKey: () => true, callText: async (sys, msgs) => { chamadasIA.push({ sys, msgs }); if (iaModo === 'falha') throw Object.assign(new Error('Gemini HTTP 429: cota esgotada'), {}); return 'Eu sou o Du-Du, seu assistente! Posso ajudar com o que precisar.'; }, callJson: async () => ({}) },
  'claude-client':     { isBlocked: () => false, isServiceError: () => false, callText: async () => { throw new Error('sem chave'); }, callJson: async () => ({}), preconnect: noop },
  'openrouter-client': { hasKey: () => false, callText: async () => { throw new Error('sem chave'); }, callJson: async () => ({}) },
  'ollama-client':     { isOff: () => true, callText: async () => { throw new Error('ollama desligado'); }, callJson: async () => ({}), warmup: noop }
};

const original = Module._load;
Module._load = function (req, parent, ...r) {
  const base = path.basename(String(req)).replace(/\.js$/, '');
  if (req === 'electron') return electron;
  if (req === 'electron-store') return FakeStore;
  if (clientesIA[base] && /ai[\\/]/.test(String(parent && parent.filename))) return clientesIA[base];
  if (base === 'ml-brain') {   // ML fake: ligado, pronto, e com um "falso positivo" para qualquer frase (prova a trava)
    return {
      isEnabled: () => mlModo !== 'off', isReady: () => mlModo !== 'off',
      avaliaIntent: async (t) => { mlLog.push(t); return mlModo === 'falso-positivo' ? { tipo: 'executar', cmd: 'abrir diário', score: 0.76 } : null; },
      cacheBusca: async () => '', cacheGuarda: async () => {}, learnVoicePhrase: async () => {}, learnUserPhrase: async () => {}, learnNegative: async () => {}
    };
  }
  if (base === 'prompt-builder' && universoModo === 'ausente') return { universoDudu: () => { throw new Error('ENOENT: universo-dudu.txt'); } };
  if (base === 'fila-fala' || base === 'falar' || base === 'voz-gratis') return { falar: noop };
  return original.call(this, req, parent, ...r);
};

const falsas = proxyVazio();
const windows = new Proxy({
  getCommand: () => null, getCompanion: () => null, setCmdRunning: noop, openSettings: noop,
  saudacaoTexto: () => 'Oi!'
}, { get: (t, k) => (k in t ? t[k] : (k === 'then' ? undefined : falsas)) });

let falhas = 0, ok = 0;
const checa = (nome, cond, det) => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

(async () => {
  const reg = require(path.join(RAIZ, 'src/main/ipc-registry'));
  const { INVOKE } = require(path.join(RAIZ, 'src/preload/channels'));
  try { reg.register(windows); } catch (e) { console.log('  (aviso) register():', e.message.split('\n')[0]); }
  const run = ipcHandlers[INVOKE.CMD_RUN];
  if (!run) { console.log('  FALHA: handler CMD_RUN não foi registrado'); process.exit(1); }
  const ev = { sender: {} };
  const FRASES = ['Quem é você?', 'O que acha da Lily?', 'me conta uma curiosidade', 'por que o céu é azul?'];

  for (const modo of ['off', 'falso-positivo']) {
    mlModo = modo;
    console.log('\nML ' + (modo === 'off' ? 'desligado' : 'LIGADO com falso positivo (score 0.76 em tudo)'));
    for (const f of FRASES) {
      chamadasIA.length = 0; mlLog.length = 0;
      let r; try { r = await run(ev, f, {}); } catch (e) { r = { excecao: e.message }; }
      const chegou = chamadasIA.length === 1;
      checa('"' + f + '" chegou no ai-router', chegou, JSON.stringify(r).slice(0, 140));
      checa('"' + f + '" voltou com resposta', !!(r && r.ok && r.msg && !r.error), JSON.stringify(r).slice(0, 140));
      if (chegou) checa('"' + f + '" usou a persona do Du-Du', /Du-Du/.test(chamadasIA[0].sys), '');
    }
  }

  mlModo = 'off'; iaModo = 'falha';
  console.log('\nTodas as IAs falhando (o erro real tem que aparecer na barra)');
  for (const f of ['Quem é você?', 'O que acha da Lily?']) {
    const r = await run(ev, f, {});
    checa('"' + f + '" mostra o erro real, não fica mudo', !!(r && r.error && /429|cota|Gemini/i.test(r.error)), JSON.stringify(r).slice(0, 160));
  }
  iaModo = 'ok';

  console.log('\nuniverso-dudu.txt ausente (o chat não pode quebrar e a persona continua)');
  universoModo = 'ausente';
  for (const k of Object.keys(require.cache)) if (/ipc-registry\.js$|ipc[\\/]barra\.js$/.test(k)) delete require.cache[k];   // o chat (CMD_RUN) mora em ipc/barra.js
  for (const k of Object.keys(ipcHandlers)) delete ipcHandlers[k];
  const reg2 = require(path.join(RAIZ, 'src/main/ipc-registry'));
  try { reg2.register(windows); } catch (_) {}
  chamadasIA.length = 0;
  const r2 = await ipcHandlers[INVOKE.CMD_RUN](ev, 'Quem é você?', {});
  checa('responde mesmo sem o arquivo do universo', !!(r2 && r2.ok && r2.msg), JSON.stringify(r2).slice(0, 140));
  checa('persona reserva (Dudus/Lily) foi enviada à IA', chamadasIA.length === 1 && /Dudus/.test(chamadasIA[0].sys) && /Lily/.test(chamadasIA[0].sys));

  console.log('\nehPerguntaAberta');
  const aberta = reg2.ehPerguntaAberta;
  checa('perguntas abertas reconhecidas', ['Quem é você?', 'O que acha da Lily?', 'me conta uma história', 'Por que isso?', 'como funciona o Du-Du', 'Você gosta de jogos?'].every(aberta));
  checa('comandos curtos NÃO são perguntas abertas', !['abrir diário', 'abrir spotify', 'volume 50', 'modo foco 25', 'status gamer'].some(aberta));
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('ERRO NO TESTE:', e); process.exit(2); });
