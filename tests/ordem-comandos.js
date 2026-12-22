'use strict';
/**
 * Ordem dos comandos da barra (CMD_RUN em src/main/ipc/barra.js, registrado pelo ipc-registry.js) — sem Electron, sem rede.
 * Prova QUEM responde cada tipo de frase, para que um comando novo não "roube" frases de outro sem ninguém perceber.
 *
 * Ordem atual (de cima para baixo; o primeiro que aceita a frase responde):
 *    1. Gatilhos ("quando eu abrir X, faça Y", "gatilhos", "apagar gatilho 2"); frase que parece gatilho mas
 *       não foi entendida -> explicação, nunca vai para a IA
 *    2. "reiniciar du-du"                      -> pergunta na janela
 *    3. "ativar/desativar escuta"              -> wake word
 *    4. "atualize-se" / "verificar atualização"
 *    5. "status gamer" / "status voz"
 *    6. "bom dia" / "boa tarde" / "boa noite"  -> saudação com hora e data
 *    7. "tutorial" / "guia rápido"
 *    8. "sim"/"não" logo depois de "Você quis dizer …?"
 *    9. "não era isso"                         -> cérebro apaga a frase guardada
 *   10. Cérebro (IA com ferramentas) — PULADO quando a frase é atalho exato (atalhoRapido: notas, contas, tarefas,
 *       modo inglês, upar atualização, uso de memória, metas, "esquece essa partida"…) ou trigger de skill do usuário
 *   11. execLocal (comandos locais da v1)
 *   12. Voz: nome de jogo/app falado
 *   13. ML local (só se ligado e pronto; nunca para pergunta aberta); faixa de dúvida pergunta "Você quis dizer…?"
 *   14. "tour", "criar skill"
 *   15. Skills do usuário
 *   16. Conversa com a IA (persona do Du-Du)
 *
 *   node tests/ordem-comandos.js        (roda também no `npm test`)
 * Mudou a ordem de propósito? Atualize esta lista e os casos abaixo junto.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');

const RAIZ = path.resolve(__dirname, '..');
const UD = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-ordem-'));   // userData descartável: nada grava no PC de verdade

const log = [];   // quem foi chamado, em ordem
let cerebroLigado = true;
let cerebroResponde = true;
let mlModo = 'off';   // 'off' | 'executa' | 'duvida'

const noop = () => undefined;
const proxyVazio = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : proxyVazio()), apply: () => undefined, construct: () => ({}) });
const ipcHandlers = {};
const electron = new Proxy({
  app: { isPackaged: false, getPath: () => UD, getVersion: () => '0.0.0', whenReady: () => Promise.resolve(), on: noop, quit: noop, getAppPath: () => RAIZ, commandLine: { appendSwitch: noop }, setLoginItemSettings: noop, getLoginItemSettings: () => ({}) },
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
  'gemini-client':     { hasKey: () => true, callText: async () => { log.push('ia'); return 'Oi, eu sou o Du-Du!'; }, callJson: async () => ({}) },
  'claude-client':     { isBlocked: () => false, isServiceError: () => false, callText: async () => { throw new Error('sem chave'); }, callJson: async () => ({}), preconnect: noop },
  'openrouter-client': { hasKey: () => false, callText: async () => { throw new Error('sem chave'); }, callJson: async () => ({}) },
  'ollama-client':     { isOff: () => true, callText: async () => { throw new Error('ollama desligado'); }, callJson: async () => ({}), warmup: noop }
};

const SKILL = 'minha skill de teste';
const embrulhados = {};
const original = Module._load;
Module._load = function (req, parent, ...r) {
  const base = path.basename(String(req)).replace(/\.js$/, '');
  if (req === 'electron') return electron;
  if (req === 'electron-store') return FakeStore;
  if (clientesIA[base] && /ai[\\/]/.test(String(parent && parent.filename))) return clientesIA[base];
  if (base === 'fila-fala' || base === 'falar' || base === 'voz-gratis') return { falar: noop, parar: noop, terminou: noop };
  if (base === 'ml-brain') {
    return {
      isEnabled: () => mlModo !== 'off', isReady: () => mlModo !== 'off',
      avaliaIntent: async (t) => { log.push('ml'); return mlModo === 'executa' ? { tipo: 'executar', cmd: 'abrir diário', score: 0.99 } : mlModo === 'duvida' ? { tipo: 'duvida', cmd: 'abrir diário', score: 0.6 } : null; },
      cacheBusca: async () => '', cacheGuarda: async () => {}, learnVoicePhrase: async () => {}, learnUserPhrase: async () => {}, learnNegative: async () => {}
    };
  }
  if (base === 'cerebro' && /ai[\\/]/.test(String(req) + String(parent && parent.filename))) {
    return {
      disponivel: () => cerebroLigado,
      naoEraIsso: (t) => (/^n[aã]o era isso$/i.test(String(t).trim()) ? (log.push('nao-era-isso'), { msg: 'Esqueci aquela.' }) : null),
      pensar: async () => { log.push('cerebro'); return cerebroResponde ? { msg: 'resposta do cérebro' } : null; }
    };
  }
  // módulos reais, com a parte que AGE (abre programa, grava, publica) trocada por um registro
  if (base === 'gatilhos' || base === 'v1-command-executor' || base === 'skill-engine') {
    const real = original.call(this, req, parent, ...r);
    if (!embrulhados[base]) {
      if (base === 'gatilhos') embrulhados[base] = Object.assign({}, real, { executar: async (p) => { log.push('gatilhos:' + p.tipo); return { msg: 'gatilho ok' }; } });
      if (base === 'v1-command-executor') embrulhados[base] = Object.assign({}, real, { execLocal: async (t) => { log.push('local:' + t); return /^(abrir diário|notas|2\+2|listas|modo inglês|upar atualização|uso de memória|abre o bloco)$/.test(t) ? { msg: 'local ok' } : null; } });
      if (base === 'skill-engine') embrulhados[base] = Object.assign({}, real, {
        findByTrigger: (t) => (String(t).trim() === SKILL ? { id: 'teste' } : null),
        run: async (t) => { log.push('skills'); return String(t).trim() === SKILL ? { ok: true, msg: 'skill ok' } : null; },
        reload: noop, init: noop
      });
    }
    return embrulhados[base];
  }
  return original.call(this, req, parent, ...r);
};

const falsas = proxyVazio();
const windows = new Proxy({
  getCommand: () => null, getCompanion: () => null, setCmdRunning: noop, openSettings: noop,
  openReiniciar: () => log.push('reiniciar'), openTutorial: () => log.push('tutorial')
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
  const manda = async (t) => { log.length = 0; let r; try { r = await run(ev, t, {}); } catch (e) { r = { excecao: e.message }; } return r; };
  const quem = () => log.join(' → ') || '(ninguém)';

  console.log('1) Cérebro ligado: comandos exatos passam na frente dele');
  {
    let r = await manda('quando eu abrir o clip studio, liga o modo desenho');
    checa('gatilho → gatilhos (o cérebro nem é chamado)', log[0] === 'gatilhos:criar' && !log.includes('cerebro') && r.msg === 'gatilho ok', quem());
    r = await manda('gatilhos');
    checa('"gatilhos" → lista dos gatilhos', /^gatilhos:/.test(log[0] || '') && !log.includes('cerebro'), quem());
    r = await manda('quando eu abrir, faz alguma coisa aí');
    checa('parece gatilho mas não deu para entender → explica, sem IA', !!(r && r.error && /gatilho/i.test(r.error)) && !log.includes('cerebro') && !log.includes('ia'), quem() + ' ' + JSON.stringify(r));
    await manda('reiniciar du-du');
    checa('"reiniciar du-du" → pergunta na janela', log[0] === 'reiniciar' && !log.includes('cerebro'), quem());
    r = await manda('bom dia');
    checa('"bom dia" → saudação com hora (sem cérebro, sem IA)', !!(r && r.msg) && !log.includes('cerebro') && !log.includes('ia') && !log.some((x) => /^local:/.test(x)), quem() + ' ' + JSON.stringify(r));
    await manda('tutorial');
    checa('"tutorial" → guia rápido', log[0] === 'tutorial' && !log.includes('cerebro'), quem());
    r = await manda('não era isso');
    checa('"não era isso" → cérebro apaga a frase, sem pensar de novo', log[0] === 'nao-era-isso' && !log.includes('cerebro'), quem());
    for (const f of ['notas', '2+2', 'listas', 'modo inglês', 'upar atualização', 'uso de memória', 'esquece essa partida', 'esquece as derrotas']) {
      await manda(f);
      checa('atalho "' + f + '" → execLocal direto, sem cérebro', log[0] === 'local:' + f && !log.includes('cerebro'), quem());
    }
    r = await manda(SKILL);
    checa('trigger de skill → skill, sem cérebro', !log.includes('cerebro') && log.includes('skills') && r.msg === 'skill ok', quem());
    r = await manda('me conta uma curiosidade sobre polvos');
    checa('conversa → cérebro responde (e para ali)', log.join() === 'cerebro' && r.msg === 'resposta do cérebro', quem());
  }

  console.log('2) Cérebro sem resposta (sem crédito/cota): caminho antigo');
  cerebroResponde = false;
  {
    let r = await manda('abre o bloco');
    checa('comando local depois do cérebro → execLocal', log.join(' ') === 'cerebro local:abre o bloco' && r.msg === 'local ok', quem());
    r = await manda('me conta uma curiosidade sobre polvos');
    checa('ninguém aceitou → skills → conversa com a IA', log.join(' ') === 'cerebro local:me conta uma curiosidade sobre polvos skills ia' && r.ok && /Du-Du/.test(r.msg), quem());
  }

  console.log('3) Cérebro desligado + ML local');
  cerebroLigado = false; mlModo = 'executa';
  {
    let r = await manda('abre aí aquele caderno');
    checa('ML com certeza alta → executa o comando dele', log.join(' ') === 'local:abre aí aquele caderno ml local:abrir diário' && r.msg === 'local ok', quem());
    await manda('Por que o céu é azul?');
    checa('pergunta aberta → ML nem é consultado, vai para a IA', !log.includes('ml') && log[log.length - 1] === 'ia', quem());
    mlModo = 'duvida';
    r = await manda('abre aí aquele caderno');
    checa('ML em dúvida → pergunta "Você quis dizer…?"', /Você quis dizer/.test(r.msg || '') && !log.includes('ia'), quem());
    mlModo = 'off';
    r = await manda('sim');
    checa('"sim" logo depois → executa o comando sugerido', log.join(' ') === 'local:abrir diário' && r.msg === 'local ok', quem());
    r = await manda('sim');
    checa('"sim" solto, sem pergunta antes → não executa nada sozinho', !log.includes('local:abrir diário'), quem());
  }

  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (_) { /* pasta temporária */ }
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('ERRO NO TESTE:', e); process.exit(2); });
