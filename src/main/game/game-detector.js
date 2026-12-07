'use strict';
/**
 * @module game-detector
 * @description High-level game detection that wraps game-throttle with richer
 * metadata: game name normalization, genre hints, and per-game config lookup.
 *
 * Public surface:
 *   start()              — begin polling (delegates to game-throttle)
 *   stop()               — stop polling
 *   on(event, fn)        — subscribe ('game-start', 'game-stop')
 *   current()            — { id, name, processName, genre, config, since } | null
 *   isActive()           — boolean
 *   identify(processName, title) — { id, name, genre } | null
 */
const throttle = require('../scheduler/game-throttle');
const config   = require('../config-store');

/* ---- Known games database (processName → metadata) ---- */

const KNOWN_GAMES = new Map([
  ['leagueclientux',    { id: 'lol',        name: 'League of Legends',    genre: 'moba' }],
  ['league of legends', { id: 'lol',        name: 'League of Legends',    genre: 'moba' }],
  ['rocketleague',      { id: 'rocket',     name: 'Rocket League',        genre: 'sports' }],
  ['monsterhunterwilds',{ id: 'mhwilds',    name: 'Monster Hunter Wilds', genre: 'action-rpg' }],
  ['mhwilds',           { id: 'mhwilds',    name: 'Monster Hunter Wilds', genre: 'action-rpg' }],
  ['valorant',          { id: 'valorant',   name: 'VALORANT',             genre: 'fps' }],
  ['cs2',               { id: 'cs2',        name: 'Counter-Strike 2',     genre: 'fps' }],
  ['csgo',              { id: 'csgo',       name: 'Counter-Strike: GO',   genre: 'fps' }],
  ['genshinimpact',     { id: 'genshin',    name: 'Genshin Impact',       genre: 'action-rpg' }],
  ['zenlesszonezero',   { id: 'zzz',        name: 'Zenless Zone Zero',    genre: 'action-rpg' }],
  ['starrail',          { id: 'starrail',   name: 'Honkai: Star Rail',    genre: 'turn-rpg' }],
  ['minecraft',         { id: 'minecraft',  name: 'Minecraft',            genre: 'sandbox' }],
  ['javaw',             { id: 'minecraft',  name: 'Minecraft (Java)',     genre: 'sandbox' }],
  ['overwatch',         { id: 'overwatch',  name: 'Overwatch 2',          genre: 'fps' }],
  ['fortnite',          { id: 'fortnite',   name: 'Fortnite',             genre: 'battle-royale' }],
  ['eldenring',         { id: 'eldenring',  name: 'Elden Ring',           genre: 'action-rpg' }],
  ['darksouls',         { id: 'darksouls',  name: 'Dark Souls',           genre: 'action-rpg' }],
  ['cyberpunk2077',     { id: 'cyberpunk',  name: 'Cyberpunk 2077',       genre: 'action-rpg' }],
  ['baldursgate3',      { id: 'bg3',        name: "Baldur's Gate 3",      genre: 'crpg' }],
  ['balatro',           { id: 'balatro',    name: 'Balatro',              genre: 'roguelike' }],
  ['deadlock',          { id: 'deadlock',   name: 'Deadlock',             genre: 'moba' }],
  ['project8',          { id: 'deadlock',   name: 'Deadlock',             genre: 'moba' }],
  ['valorant-win64-shipping', { id: 'valorant', name: 'VALORANT',        genre: 'fps' }],
  ['fortniteclient-win64-shipping', { id: 'fortnite', name: 'Fortnite',  genre: 'battle-royale' }],
  ['minecraft.windows', { id: 'minecraft',  name: 'Minecraft',            genre: 'sandbox' }],
  ['darksoulsii',       { id: 'darksouls',  name: 'Dark Souls II',        genre: 'action-rpg' }],
  ['darksoulsiii',      { id: 'darksouls',  name: 'Dark Souls III',       genre: 'action-rpg' }],
  ['darksoulsremastered', { id: 'darksouls', name: 'Dark Souls Remastered', genre: 'action-rpg' }],
  ['bg3_dx11',          { id: 'bg3',        name: "Baldur's Gate 3",      genre: 'crpg' }],

  ['bg3',               { id: 'bg3',        name: "Baldur's Gate 3",      genre: 'crpg' }],
]);

let _current = null;

/* ---- Identification ---- */

function _palavraInteira(texto, termo) {
  if (!texto || !termo) return false;
  const esc = termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(^|[^\\p{L}\\p{N}])' + esc + '($|[^\\p{L}\\p{N}])', 'u').test(texto);
}

/**
 * Identify a game from process name or window title.
 * @param {string} processName
 * @param {string} [title]
 * @returns {{ id: string, name: string, genre: string }|null}
 */
function identify(processName, title) {
  const pLower = (processName || '').toLowerCase();
  const tLower = (title || '').toLowerCase();

  // Direct match by process name
  if (KNOWN_GAMES.has(pLower)) return { ...KNOWN_GAMES.get(pLower) };

  // Reserva pelo título: nome do jogo como palavra inteira (antes "cs2" casava com "docs2")
  for (const [, meta] of KNOWN_GAMES) {
    if (_palavraInteira(tLower, meta.name.toLowerCase())) return { ...meta };
  }

  // Custom games from config
  const custom = config.get('games.customGames', []) || [];
  for (const cg of custom) {
    if (!cg || !cg.process) continue;
    if (pLower === cg.process.toLowerCase().replace(/\.exe$/, '') ||
        (!cg.soProcesso && _palavraInteira(tLower, (cg.name || cg.process).toLowerCase()))) {
      return { id: cg.id || cg.process, name: cg.name || cg.process, genre: cg.genre || 'unknown' };
    }
  }

  return null;
}

/* ---- Lifecycle ---- */

function _onGameStart(raw) {
  const meta = identify(raw.processName, raw.title);
  _current = {
    id: meta ? meta.id : raw.processName.toLowerCase(),
    name: meta ? meta.name : raw.title || raw.processName,
    processName: raw.processName,
    pid: raw.pid || 0,
    genre: meta ? meta.genre : 'unknown',
    config: meta ? config.get(`games.${meta.id}`, {}) : {},
    since: raw.since || Date.now()
  };
  try { require('../features/diary').autoLog('jogo', 'Jogou ' + _current.name); } catch (_) {}
}

function _onGameStop() {
  _current = null;
}

/** Start game detection polling. */
function start(opts) {
  throttle.on('game-start', _onGameStart);
  throttle.on('game-stop', _onGameStop);
  throttle.start(opts);
}

/** Stop game detection polling. */
function stop() {
  throttle.stop();
  _current = null;
}

/**
 * Subscribe to game events.
 * @param {'game-start'|'game-stop'} event
 * @param {Function} fn
 * @returns {Function} unsubscribe
 */
function on(event, fn) {
  return throttle.on(event, fn);
}

/** @returns {object|null} Current game info or null */
function current() { return _current; }

/** @returns {boolean} */
function isActive() { return _current !== null; }

/** @returns {boolean} jogo em foco agora (sem alt-tab) */
function isFocused() { return _current !== null && throttle.isGameFocused(); }

/** Dados de janela do jogo (tela cheia, exclusiva, monitor) vindos do último poll. */
function window() { return throttle.currentGame(); }

/** Estado do polling (game-throttle) para o comando "status gamer". */
function pollStatus() { return throttle.status(); }

/* ---- "isso é um jogo" / "isso não é um jogo" ---- */

const _procKey = (p) => String(p || '').toLowerCase().replace(/\.exe$/, '').trim();

/** Nome legível a partir do título da janela ("Hades II - v1.0 (DX12)" -> "Hades II"); senão o processo. */
function _nomeDoJogo(title, processName) {
  let t = String(title || '').trim();
  for (let i = 0; i < 4; i++) {   // sufixos podem vir em qualquer ordem: "Hades II - v1.0 (DX12)"
    const a = t;
    t = t.replace(/\s*\((?:dx1[12]|vulkan|64-bit|32-bit|x64|shipping)\)\s*$/i, '')
      .replace(/\s*[-–—|:]\s*(?:v?\d[\w.]*|dx1[12]|vulkan|directx.*|steam|epic games|build.*|demo)\s*$/i, '').trim();
    if (t === a) break;
  }
  if (!t || t.length > 60 || /^(?:untitled|sem t[ií]tulo|game|jogo)$/i.test(t)) t = String(processName || '').replace(/\.exe$/i, '');
  return t.slice(0, 60);
}

/**
 * Marca a janela que a pessoa está usando como jogo (fica salvo em games.knownProcesses + games.customGames).
 * @param {{ nome?: string }} [opts] nome opcional dito no comando ("isso é um jogo chamado Hades")
 * @returns {Promise<{ ok: boolean, msg: string, nome?: string, processo?: string }>}
 */
async function marcarJogo(opts = {}) {
  const w = await throttle.janelaDoUsuario();
  if (!w) return { ok: false, msg: 'Não consegui ver qual janela você estava usando. Deixe o jogo aberto na frente, abra a barra e diga de novo.' };
  const proc = _procKey(w.processName);
  if (throttle.ehExcluido(proc)) {
    return { ok: false, msg: 'A última janela que vi foi ' + (w.processName || 'um programa') + ', e isso eu nunca trato como jogo. Volte para o jogo, deixe ele na frente uns segundos e diga de novo.' };
  }
  const nome = String(opts.nome || '').trim().slice(0, 60) || _nomeDoJogo(w.title, w.processName);

  // tira da lista de "não é jogo", caso tenha sido marcado antes
  const nao = (config.get('games.notGames', []) || []).filter((p) => _procKey(p) !== proc);
  config.set('games.notGames', nao);

  const conhecido = identify(proc, '');
  const jaNaLista = (config.get('games.knownProcesses', []) || []).map(_procKey).includes(proc);
  if (!jaNaLista && !conhecido) config.set('games.knownProcesses', [...(config.get('games.knownProcesses', []) || []), proc]);

  const custom = (config.get('games.customGames', []) || []).filter((cg) => cg && _procKey(cg.process) !== proc);
  if (!conhecido || opts.nome) custom.push({ process: proc, name: nome, genre: 'unknown', soProcesso: true, adicionado: new Date().toISOString().slice(0, 10) });
  config.set('games.customGames', custom);
  throttle.refreshPatterns();

  const exibido = conhecido && !opts.nome ? conhecido.name : nome;
  if (conhecido && !opts.nome && !jaNaLista) return { ok: true, nome: exibido, processo: proc, msg: 'Eu já reconheço ' + exibido + ' como jogo. Se eu não apareci, ele pode estar em tela cheia exclusiva: use janela sem bordas.' };
  return { ok: true, nome: exibido, processo: proc, msg: 'Anotado: ' + exibido + ' (' + proc + '.exe) agora é um jogo para mim. Quando você voltar para ele, eu entro no modo jogo.' };
}

/**
 * "isso não é um jogo": o processo nunca mais conta como jogo e a sessão atual (se for ele) termina.
 * @returns {Promise<{ ok: boolean, msg: string }>}
 */
async function desmarcarJogo() {
  const atual = throttle.currentGame();
  const w = atual || await throttle.janelaDoUsuario();
  if (!w) return { ok: false, msg: 'Não consegui ver qual janela você estava usando. Deixe o programa na frente, abra a barra e diga de novo.' };
  const proc = _procKey(w.processName);
  const nome = (identify(proc, w.title) || {}).name || _nomeDoJogo(w.title, w.processName);
  config.set('games.knownProcesses', (config.get('games.knownProcesses', []) || []).filter((p) => _procKey(p) !== proc));
  config.set('games.customGames', (config.get('games.customGames', []) || []).filter((cg) => cg && _procKey(cg.process) !== proc));
  const nao = (config.get('games.notGames', []) || []).map(_procKey);
  if (!nao.includes(proc)) config.set('games.notGames', [...nao, proc]);
  throttle.refreshPatterns();
  const encerrou = throttle.encerrarSe(proc);
  return { ok: true, msg: 'Certo: ' + nome + ' (' + proc + '.exe) não é jogo para mim.' + (encerrou ? ' Saí do modo jogo.' : '') + ' Se mudar de ideia, diga “isso é um jogo” com ele aberto.' };
}

/** Jogos marcados por você com "isso é um jogo". */
function jogosMarcados() {
  return (config.get('games.customGames', []) || []).filter((cg) => cg && cg.soProcesso).map((cg) => ({ nome: cg.name || cg.process, processo: cg.process, adicionado: cg.adicionado || '' }));
}

module.exports = { start, stop, on, current, isActive, isFocused, window, identify, pollStatus, marcarJogo, desmarcarJogo, jogosMarcados };
