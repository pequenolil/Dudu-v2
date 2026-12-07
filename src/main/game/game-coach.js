'use strict';
/**
 * @module game-coach
 * @description Acompanhamento de partida (LoL, Deadlock, Rocket League).
 *
 * Fluxo:
 *   1. game-detector avisa 'game-start' ao detectar um jogo suportado.
 *   2. Se games.gameCoachEnabled estiver ligado, olha a preferência do jogo
 *      (games.prefs[id]: 'sempre' | 'nunca' | 'perguntar', padrão 'perguntar').
 *      'perguntar' -> pergunta UMA vez por partida; a pergunta expira em ~60 s sem falar nada.
 *   3. "sim/pode/acompanhar" -> sessão ativa; "não/agora não" -> ignora até a próxima partida;
 *      "sempre" / "nunca" -> responde e guarda a preferência daquele jogo.
 *      Também: "sempre acompanhar <jogo>", "nunca acompanhar <jogo>", "perguntar sobre <jogo>".
 *   Qualquer jogo detectado pode ser acompanhado (o olheiro genérico cuida dos que não têm módulo).
 *   A sessão só acaba quando o jogo fecha (o alt-tab não encerra: veja game-throttle).
 *   4. Os módulos (lol-module, deadlock-module, rocket-module) assinam
 *      onSession(fn) e recebem a sessão { id, name, processName, since }.
 *
 * Public:
 *   start() / stop()
 *   isEnabled() / setEnabled(bool)
 *   onSession(fn) -> unsubscribe
 *   session()     -> { id, name, processName, since } | null
 *   handleCommand(text) -> { msg, humor } | null
 */
const config    = require('../config-store');
const detector  = require('./game-detector');
const { falar } = require('../tts/falar');

const SUPORTADOS = {
  lol:      { name: 'League of Legends', processes: ['league of legends', 'leagueclientux'] },
  deadlock: { name: 'Deadlock',          processes: ['deadlock', 'project8'] },
  rocket:   { name: 'Rocket League',     processes: ['rocketleague'] }
};

const RE_SIM = /^(?:sim|pode|pode sim|acompanhar|acompanha|acompanhe|quero|claro|bora|beleza|ok|isso)$/;
const RE_NAO = /^(?:nao|agora nao|nao quero|depois|deixa|deixa pra la|pula)$/;
const RE_SEMPRE = /^(?:sempre|sempre acompanhar|acompanha sempre|pode sempre|sempre que eu jogar)$/;
const RE_NUNCA  = /^(?:nunca|nunca acompanhar|nunca mais|nao acompanha nunca|nunca nesse jogo)$/;
const RE_PREF   = /^(sempre|nunca) acompanhar (?:o |a |no |na )?(.+)$|^perguntar (?:sobre|no|na|do|da) (.+)$/;
const PERGUNTA_EXPIRA_MS = 60_000;
const RE_ON  = /^(?:ativar acompanhamento de jogo|modo gamer on|modo gamer ligar|modo gamer ativar)$/;
const RE_OFF = /^(?:desativar acompanhamento de jogo|modo gamer off|modo gamer desligar|modo gamer desativar)$/;

let _session = null;      // partida acompanhada agora
let _pending = null;      // partida aguardando resposta
let _pendingTimer = null; // a pergunta expira sozinha
const _asked = new Set(); // partidas já perguntadas
const _listeners = new Set();
let _unsubStart = null, _unsubStop = null;

/* ---- helpers ---- */

function _norm(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function _identifica(processName) {
  const p = String(processName || '').toLowerCase();
  for (const id of Object.keys(SUPORTADOS)) {
    if (SUPORTADOS[id].processes.some(x => p === x || p.includes(x))) {
      return { id, name: SUPORTADOS[id].name };
    }
  }
  return null;
}

function _fala(msg, humor) {
  falar(msg, humor || 'animado', { prioridade: 'alerta' });   // pergunta/aviso de acompanhamento: fura a fila de comentários
}

/** Nome falado -> { id, name } (módulos próprios, jogos conhecidos ou o jogo aberto agora). */
function _resolveJogo(nome) {
  const n = _norm(nome).replace(/^(?:o|a|os|as) /, '');
  if (!n) return null;
  for (const id of Object.keys(SUPORTADOS)) {
    if (_norm(SUPORTADOS[id].name) === n || id === n) return { id, name: SUPORTADOS[id].name };
  }
  try {
    const m = detector.identify(n, n);
    if (m) return { id: m.id, name: m.name };
    const g = detector.current();
    if (g && (n === 'esse jogo' || n === 'este jogo' || _norm(g.name) === n)) return { id: g.id, name: g.name };
  } catch (_) {}
  return null;
}

function _emite() {
  for (const fn of _listeners) { try { fn(_session); } catch (_) {} }
}

/* ---- ciclo da partida ---- */

/**
 * Pergunta "quer que eu acompanhe?" a partir de um módulo que detectou a partida por conta própria
 * (ex.: lol-module via Live Client Data API, que independe do foco da janela).
 * @param {string} id        'lol' | 'deadlock' | 'rocket'
 * @param {string} name      nome legível
 * @param {string} matchKey  chave única da partida (não pergunta duas vezes a mesma)
 */
function offerMatch(id, name, matchKey) {
  if (!isEnabled()) return;
  _ofereceSessao({ id, name, processName: '', pid: 0 }, String(matchKey || (id + ':' + Date.now())));
}

/* ---- Preferência por jogo (C3) ---- */

function getPref(id) {
  const p = (config.get('games.prefs', {}) || {})[id];
  if (p === 'nunca') return 'nunca';
  if (modoTeste()) return 'sempre';   // modo 100%: acompanha direto (só respeita "nunca")
  return p === 'sempre' ? p : 'perguntar';
}

/* ---- Modo 100% / modo teste ("modo teste", "modo 100%"): vale para qualquer jogo ----
 * acompanha sem perguntar, olheiro sem sorteio/limite/intervalo entre falas e com print a cada ~20 s,
 * LoL com todas as chances em 100% e limites de prints por hora/sessão soltos (o teto diário continua). */
function modoTeste() { return config.get('games.modoTeste', false) === true; }
const RE_TESTE_G = /^(?:(ligar|ativar|desligar|desativar) )?(?:o )?modo (?:de )?(?:teste|100 ?%?|100 por cento|cem por cento)(?: (?:dos|nos|para os|pra|em todos os) jogos| geral| global)?(?: (ligar|ligado|on|ativar|desligar|desligado|off|desativar))?$/;

function setPref(id, pref) {
  const prefs = Object.assign({}, config.get('games.prefs', {}) || {});
  if (pref === 'perguntar') delete prefs[id]; else prefs[id] = pref;
  config.set('games.prefs', prefs);
}

function _limpaPendente() {
  _pending = null;
  if (_pendingTimer) { clearTimeout(_pendingTimer); _pendingTimer = null; }
}

function _iniciaSessao(meta) {
  _limpaPendente();
  _session = { id: meta.id, name: meta.name, processName: meta.processName || '', pid: meta.pid || 0, since: Date.now() };
  _emite();
}

/** Decide entre acompanhar direto, ignorar ou perguntar (uma vez por partida). */
function _ofereceSessao(meta, chave) {
  if ((_session && _session.id === meta.id) || (_pending && _pending.id === meta.id)) return;
  if (_asked.has(chave)) return;
  if ((+require('../state-store').get('pausa.jogoAte', 0) || 0) > Date.now()) return;   // F3: pausado por 1 h
  _asked.add(chave);
  const pref = getPref(meta.id);
  if (pref === 'nunca') return;
  if (pref === 'sempre') {
    _iniciaSessao(meta);
    _fala('Bora! Tô acompanhando sua partida de ' + meta.name + '.', 'animado');
    return;
  }
  _limpaPendente();
  _pending = { id: meta.id, name: meta.name, processName: meta.processName || '', pid: meta.pid || 0, since: Date.now() };
  // sem resposta em ~60 s: a pergunta some sem atrapalhar (pergunta de novo só na próxima partida)
  _pendingTimer = setTimeout(() => { _pendingTimer = null; _pending = null; }, PERGUNTA_EXPIRA_MS);
  _fala('Ei! Você entrou em partida de ' + meta.name + '. Quer que eu acompanhe? Responde "sim", "não", "sempre" ou "nunca".', 'animado');
}

/** Esquece as perguntas já feitas de um jogo (fim da sessão: a próxima partida pergunta de novo). */
function _limpaAsked(id) {
  for (const k of Array.from(_asked)) if (!id || k.startsWith(id + ':')) _asked.delete(k);
}

/** Encerra a sessão/pergunta de um jogo (partida acabou). */
function endSession(id) {
  if (_pending && (!id || _pending.id === id)) _limpaPendente();
  if (_session && (!id || _session.id === id)) { _session = null; _emite(); }
  _limpaAsked(id);
}

/* Gestão de VRAM: jogo em foco -> descarrega o modelo ativo do Ollama (keep_alive: 0). Só com ML local ligado. */
let _vramAt = 0;
function liberaVram() {
  try {
    const ml = require('../ai/ml-brain');
    if (!ml.isEnabled() || Date.now() - _vramAt < 30000) return;
    _vramAt = Date.now();
    ml.unloadOllama().catch(() => {});
  } catch (_) {}
}

function _onGameStart(raw) {
  liberaVram();   // vale para qualquer jogo detectado, mesmo sem o acompanhamento ligado
  if (!isEnabled()) return;
  const game = detector.current();
  const processName = (game && game.processName) || (raw && raw.processName) || '';
  // jogo com módulo próprio (SUPORTADOS) ou qualquer jogo detectado (olheiro genérico)
  const meta = _identifica(processName) || (game ? { id: game.id, name: game.name } : null);
  if (!meta) return;
  if (meta.id === 'lol') return;   // LoL: a pergunta vem da Live Client Data API (lol-module -> offerMatch)
  const chave = meta.id + ':' + ((game && game.since) || (raw && raw.since) || Date.now());
  _ofereceSessao({ id: meta.id, name: meta.name, processName, pid: (raw && raw.pid) || (game && game.pid) || 0 }, chave);
}

/* game-stop agora só chega quando o jogo FECHOU (ou ficou >2 min fora de foco): o alt-tab não encerra mais. */
function _onGameStop() {
  /* LoL: a partida é detectada pela Live Client Data API (lol-module). */
  if (_pending && _pending.id !== 'lol') _limpaPendente();
  if (_session && _session.id !== 'lol') { const id = _session.id; _session = null; _emite(); _limpaAsked(id); }
}

/* ---- API pública ---- */

function isEnabled() { return config.get('games.gameCoachEnabled', true) !== false; }

function setEnabled(on) {
  config.set('games.gameCoachEnabled', !!on);
  if (!on) { _limpaPendente(); if (_session) { _session = null; _emite(); } }
}

function onSession(fn) {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

function session() { return _session; }

function start() {
  if (_unsubStart) return;
  _unsubStart = detector.on('game-start', _onGameStart);
  _unsubStop = detector.on('game-stop', _onGameStop);
}

function stop() {
  if (_unsubStart) { _unsubStart(); _unsubStart = null; }
  if (_unsubStop) { _unsubStop(); _unsubStop = null; }
  _limpaPendente();
  if (_session) { _session = null; _emite(); }
}

/**
 * Trata comandos de texto: ligar/desligar o acompanhamento e responder à pergunta.
 * @returns {{ msg: string, humor: string }|null}
 */
function handleCommand(text) {
  const t = _norm(text);
  if (!t) return null;
  const mt = t.match(RE_TESTE_G);
  if (mt) {
    const on = !/^(?:des|off)/.test(mt[2] || mt[1] || '');
    config.set('games.modoTeste', on);
    try { require('./lol-module').atualizaSorteio(); } catch (_) {}   // vale já numa partida de LoL em andamento
    if (on && _pending) { const p = _pending; _iniciaSessao(p); }   // havia uma pergunta no ar: acompanha já
    return on
      ? { msg: 'Modo 100% ligado: em qualquer jogo eu acompanho direto, olho a tela a cada ~20 s e comento o que estiver acontecendo, sem limite de falas (no LoL, todas as chances em 100%). Gasta bem mais IA; o teto diário de prints continua valendo. Para voltar: “desligar modo teste”.', humor: 'animado' }
      : { msg: 'Modo 100% desligado: voltei ao ritmo normal.', humor: 'ok' };
  }
  try { const rp = require('./perfil-jogo').handleCommand(t); if (rp) return rp; } catch (_) {}   // perfis de jogo
  try { const rr = require('./rocket-module').handleCommand(text); if (rr) return rr; } catch (_) {}   // Rocket League
  try { const rb = require('./balatro-module').handleCommand(text); if (rb) return rb; } catch (_) {}   // Balatro
  if (RE_ON.test(t)) {
    setEnabled(true);
    start();   // garante os ouvintes do detector (start() não duplica se já estiverem lá)
    return { msg: 'Acompanhamento de jogo ligado. Pergunto quando você entrar numa partida.', humor: 'feliz' };
  }
  if (RE_OFF.test(t)) {
    // Não chama stop(): ele remove os ouvintes do detector e o "modo gamer on" não voltava.
    // setEnabled(false) já limpa sessão e pergunta pendente; _onGameStart ignora com isEnabled() falso.
    setEnabled(false);
    return { msg: 'Acompanhamento de jogo desligado.', humor: 'ok' };
  }
  const mp = t.match(RE_PREF);
  if (mp) {
    const pref = mp[1] || 'perguntar';
    const alvo = _resolveJogo(mp[2] || mp[3]);
    if (!alvo) return { msg: 'Não reconheci esse jogo. Tente com ele aberto ou pelo nome (ex.: "sempre acompanhar rocket league").', humor: 'confuso' };
    setPref(alvo.id, pref);
    const txt = pref === 'sempre' ? 'Combinado: sempre acompanho ' + alvo.name + ', sem perguntar.'
      : pref === 'nunca' ? 'Combinado: nunca acompanho ' + alvo.name + '.'
      : 'Combinado: pergunto antes de acompanhar ' + alvo.name + '.';
    return { msg: txt, humor: 'ok' };
  }
  if (!_pending) return null;
  if (RE_SIM.test(t) || RE_SEMPRE.test(t)) {
    const p = _pending, sempre = RE_SEMPRE.test(t);
    if (sempre) setPref(p.id, 'sempre');
    _iniciaSessao(p);
    return { msg: 'Pode deixar, acompanho a partida de ' + p.name + '.' + (sempre ? ' E nas próximas também, sem perguntar.' : ''), humor: 'feliz' };
  }
  if (RE_NAO.test(t) || RE_NUNCA.test(t)) {
    const p = _pending, nunca = RE_NUNCA.test(t);
    if (nunca) setPref(p.id, 'nunca');
    _limpaPendente();
    return { msg: nunca ? 'Beleza, não acompanho mais ' + p.name + '. Se mudar de ideia: "perguntar sobre ' + p.name.toLowerCase() + '".'
                        : 'Beleza, não acompanho essa partida. Pergunto de novo na próxima.', humor: 'ok' };
  }
  return null;
}

function iniciado() { return !!_unsubStart; }

module.exports = { start, stop, iniciado, isEnabled, setEnabled, onSession, session, handleCommand, offerMatch, endSession, liberaVram, getPref, setPref, modoTeste };
