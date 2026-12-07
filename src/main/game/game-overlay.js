'use strict';
/**
 * @module game-overlay
 * @description Manages overlay visibility during games to avoid micro-stutter.
 *
 * Problem: calling setAlwaysOnTop / setOpacity on a BrowserWindow while a
 * DirectX borderless game is running causes the compositor to flush, dropping
 * 1-3 frames ("micro-stutter"). The v1 code only handled LoL (lolComp flag).
 *
 * Solution: generalise for all games. When a game starts, all managed overlays
 * are hidden via setOpacity(0) + moved off-screen. To speak, we batch all
 * window property changes into a single rAF-aligned "show slot" and hide again
 * after the message is done, with a minimum visibility of 100 ms to avoid
 * flicker.
 *
 * Public surface:
 *   register(id, browserWindow)  — track an overlay window
 *   unregister(id)               — stop tracking
 *   showBriefly(id, durationMs)  — make visible for N ms then re-hide
 *   hideAll()                    — force-hide all overlays
 *   restoreAll()                 — restore normal overlay behaviour
 *   isGameMode()                 — boolean
 *   cliquePassaDireto()          — jogo ativo ou sessão do Modo Gamer: o mouse atravessa o overlay (Ctrl = clicar nele)
 */
const detector = require('./game-detector');
const config   = require('../config-store');

/** @type {Map<string, Electron.BrowserWindow>} */
const _windows = new Map();
const _manter = new Set();   // overlays que continuam VISÍVEIS em jogo (o mascote)
const _ouvindo = new WeakSet();
let _gameMode = false;
let _showTimers = new Map();
let _sessaoAtiva = false;      // sessão do Modo Gamer (game-coach) em andamento
let _topTimer = null;
const TOP_MS = 5000;           // reaplica o always-on-top 'screen-saver' (jogos em tela cheia/sem borda o derrubam)

/* ---- Internal helpers ---- */

function _safeOp(bw, fn) {
  try { if (bw && !bw.isDestroyed()) fn(bw); } catch (_) {}
}

function _hideWindow(id) {
  if (_manter.has(id) && config.get('games.companionInGame', true) !== false) return;   // mascote visível por cima do jogo
  const bw = _windows.get(id);
  _safeOp(bw, w => {
    w.setOpacity(0);
    w.setIgnoreMouseEvents(true, { forward: true });
  });
}

/* jogo em tela cheia exclusiva: janela por cima faz o Windows tirar o jogo do modo exclusivo (~1 s travado) */
function _exclusivo() {
  try { const g = require('../scheduler/game-throttle').currentGame(); return !!(g && g.exclusive); } catch (_) { return false; }
}

function _showWindow(id, forcar) {
  const bw = _windows.get(id);
  if (_gameMode && _exclusivo()) return;
  _safeOp(bw, w => {
    /* Acima de jogos em tela cheia / sem borda (como o main.js antigo): screen-saver + visível em tela cheia.
     * showInactive (só ao falar): aparece sem roubar o teclado/controle do jogo. */
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    if (forcar && !w.isVisible()) w.showInactive();
    w.setOpacity(1);
    /* sessão ativa: o clique atravessa para o jogo (o Ctrl liga o clique de volta: veja comp:hit) */
    if (_sessaoAtiva || _gameMode) w.setIgnoreMouseEvents(true, { forward: true }); else w.setIgnoreMouseEvents(false);
    try { w.moveTop(); } catch (_) {}
  });
}

/* ---- Public API ---- */

/**
 * Register an overlay window to be managed during games.
 * @param {string} id - Unique identifier (e.g. 'companion', 'command')
 * @param {Electron.BrowserWindow} browserWindow
 * @param {{ visivelEmJogo?: boolean }} [opts] visivelEmJogo: não esconde em jogo (mascote)
 */
function register(id, browserWindow, opts) {
  _windows.set(id, browserWindow);
  if (opts && opts.visivelEmJogo) _manter.add(id);
  if (_gameMode) _hideWindow(id);
  if (_ouvindo.has(browserWindow)) return;   // já registrada antes (ex.: windows.js e index.js): um ouvinte só
  _ouvindo.add(browserWindow);

  browserWindow.on('closed', () => {
    if (_windows.get(id) === browserWindow) _windows.delete(id);
    const timer = _showTimers.get(id);
    if (timer) { clearTimeout(timer); _showTimers.delete(id); }
  });
}

/**
 * Unregister an overlay window.
 * @param {string} id
 */
function unregister(id) {
  const timer = _showTimers.get(id);
  if (timer) { clearTimeout(timer); _showTimers.delete(id); }
  _windows.delete(id);
}

/**
 * Briefly show an overlay during a game (e.g. companion speaking).
 * Batches the opacity changes to minimise compositor flushes.
 * @param {string} id
 * @param {number} [durationMs=5000]
 */
/* O mascote só aparece com o companheiro ligado (pelo usuário ou automático no jogo).
 * Antes, o LoL/módulo genérico chamavam showBriefly('companion') e a janela aparecia sem balão
 * mesmo com o companheiro desligado, e ficava na tela até o fim da partida. */
function _podeMostrar(id) {
  if (id !== 'companion') return true;
  try { return require('../features/companion').ativo(); } catch (_) { return true; }
}

function showBriefly(id, durationMs = 5000) {
  if (!_gameMode) return; // not in game mode, overlays already visible
  if (!_podeMostrar(id)) return;
  const bw = _windows.get(id);
  if (!bw || bw.isDestroyed()) return;

  // Clear any pending hide timer
  const existing = _showTimers.get(id);
  if (existing) clearTimeout(existing);

  // Show with minimal property changes (single opacity set)
  _showWindow(id, true);

  // Schedule hide
  const dur = Math.max(durationMs, 100);
  _showTimers.set(id, setTimeout(() => {
    _showTimers.delete(id);
    if (_gameMode) _hideWindow(id);
  }, dur));
}

/**
 * Force-hide all managed overlays (called on game-start).
 */
function hideAll() {
  _gameMode = true;
  for (const id of _windows.keys()) _hideWindow(id);
}

/**
 * Restore all managed overlays to visible (called on game-stop).
 */
function restoreAll() {
  _gameMode = false;
  for (const [id, timer] of _showTimers) {
    clearTimeout(timer);
    _showTimers.delete(id);
  }
  for (const id of _windows.keys()) if (_podeMostrar(id)) _showWindow(id);
}

/** @returns {boolean} Whether overlays are in game-suppressed mode */
function isGameMode() { return _gameMode; }

/* ---- Tela cheia exclusiva (C6) ----
 * Em tela cheia EXCLUSIVA o Windows não deixa nenhuma janela aparecer por cima do jogo
 * (e o print sai preto). Avisa UMA vez por jogo; a voz continua funcionando normalmente. */
function avisaTelaCheiaExclusiva(jogoId, nome, motivo) {
  const id = String(jogoId || 'jogo');
  const avisados = Object.assign({}, config.get('games.avisoExclusivo', {}) || {});
  if (avisados[id]) return false;
  avisados[id] = Date.now();
  config.set('games.avisoExclusivo', avisados);
  const n = nome || 'seu jogo';
  const msg = motivo === 'tela-preta'
    ? 'O ' + n + ' está em tela cheia exclusiva: meus prints saem pretos. Se quiser que eu veja a partida, troque para "janela sem borda" nas opções de vídeo.'
    : 'O ' + n + ' está em tela cheia exclusiva, então não consigo aparecer por cima dele. A voz continua; se quiser me ver, use "janela sem borda" nas opções de vídeo.';
  try { require('../tts/falar').falar(msg, 'timido', { ms: 9000 }); } catch (_) {}
  return true;
}

/* ---- Sessão do Modo Gamer: clique atravessa o overlay + always-on-top reaplicado ---- */

/** @returns {boolean} true durante a sessão ativa do Modo Gamer (o clique passa direto para o jogo) */
function cliquePassaDireto() { return _sessaoAtiva || _gameMode; }

function _reaplicaTopo() {
  for (const bw of _windows.values()) {
    _safeOp(bw, w => {
      if (!w.isVisible() || w.getOpacity() <= 0) return;   // escondido: não mexe (evita micro-engasgo)
      if (_gameMode && _exclusivo()) return;
      w.setAlwaysOnTop(true, 'screen-saver');
      try { w.moveTop(); } catch (_) {}
    });
  }
}

function _aplicaSessao(ativa) {
  _sessaoAtiva = !!ativa;
  for (const bw of _windows.values()) {
    _safeOp(bw, w => { if (_sessaoAtiva) w.setIgnoreMouseEvents(true, { forward: true }); });
  }
  if (_topTimer) { clearInterval(_topTimer); _topTimer = null; }
  if (_sessaoAtiva) { _topTimer = setInterval(_reaplicaTopo, TOP_MS); if (_topTimer.unref) _topTimer.unref(); }
}

try {
  const coach = require('./game-coach');
  coach.onSession((s) => _aplicaSessao(!!s));
  _aplicaSessao(!!coach.session());
} catch (_) {}

/* ---- Janelas flutuantes (mini players do Spotify / YouTube Music) ----
 * Durante o jogo o cursor fica escondido e era fácil clicar nelas sem querer: o clique ia para a janela e o
 * jogo perdia o teclado/mouse. Em jogo elas não pegam o foco e o clique atravessa (Ctrl + clique ainda funciona:
 * veja janela:hit no ipc-registry). Fora do jogo voltam ao normal. */
const _flutuantes = new Set();
function _modoFlutuante(w, jogo) {
  _safeOp(w, (x) => {
    if (jogo) { x.setFocusable(false); x.setIgnoreMouseEvents(true, { forward: true }); }
    else { x.setIgnoreMouseEvents(false); x.setFocusable(true); }
  });
}
function registerFlutuante(win) {
  if (!win || win.isDestroyed()) return;
  _flutuantes.add(win);
  win.on('closed', () => _flutuantes.delete(win));
  if (_gameMode) _modoFlutuante(win, true);
}

/* ---- Auto-bind to game-detector events ---- */

detector.on('game-start', () => { hideAll(); for (const w of _flutuantes) _modoFlutuante(w, true); });
detector.on('game-stop', () => { restoreAll(); for (const w of _flutuantes) _modoFlutuante(w, false); });

module.exports = { register, unregister, registerFlutuante, showBriefly, hideAll, restoreAll, isGameMode, cliquePassaDireto, avisaTelaCheiaExclusiva };
