'use strict';
/**
 * @module pomodoro
 * @description Focus cycles (Pomodoro) manager for Du-Du v2.
 *
 * Replaces v1's timer/pomodoro logic (src/main/09-foco-companheiro-modos.js).
 *
 * Public surface:
 *   init(timerWin)  — register timer BrowserWindow
 *   start(opts)     — start a new session { focusMinutes?, phase? }
 *   pause()         — pause
 *   resume()        — resume
 *   skip()          — skip to next phase
 *   stop()          — stop & reset
 *   status()        — { phase, label, running, elapsed, total, remain, cycles }
 *   resetCycles()   — reset completed-cycle counter
 *   setWindow(win)  — update timerWin ref
 */

const { PUSH } = require('../../preload/channels');
const config    = require('../config-store');
const state     = require('../state-store');
const companion = require('./companion');

const PHASE = { FOCUS: 'focus', SHORT_BREAK: 'short_break', LONG_BREAK: 'long_break' };

/** @type {Electron.BrowserWindow|null} */
let _win = null;
let _phase   = PHASE.FOCUS;
let _running = false;
let _elapsed = 0;
let _total   = 0;
let _cycles  = 0;
let _ticker  = null;

function _cfg(key, def) { return config.get(`pomodoro.${key}`, def); }

function _phaseTotal(ph) {
  if (ph === PHASE.FOCUS)       return _cfg('focusMinutes', 25) * 60;
  if (ph === PHASE.SHORT_BREAK) return _cfg('shortBreakMinutes', 5) * 60;
  if (ph === PHASE.LONG_BREAK)  return _cfg('longBreakMinutes', 15) * 60;
  return _cfg('focusMinutes', 25) * 60;
}

function _label(ph) {
  return { [PHASE.FOCUS]: 'Foco', [PHASE.SHORT_BREAK]: 'Pausa Curta', [PHASE.LONG_BREAK]: 'Pausa Longa' }[ph] || ph;
}

function _safe(fn) {
  try { if (_win && !_win.isDestroyed()) fn(_win); } catch (_) {}
}

/* Texto do relógio no formato que o timer.html mostra (mm:ss, ou hh:mm:ss acima de 1 h). */
function _texto(seg) {
  const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h > 0 ? p(h) + ':' + p(m) + ':' + p(s) : p(m) + ':' + p(s);
}

function _payload() {
  const remain = Math.max(0, _total - _elapsed);
  return { id: 'foco', name: 'Foco', text: _texto(remain), end: remain === 0 && _total > 0,
           run: _running, phase: _phase, label: _label(_phase), running: _running,
           elapsed: _elapsed, total: _total, remain, cycles: _cycles };
}

/* O timer flutuante (timer.html) escuta windows.broadcast('timer:state'): manda para todas as janelas de timer. */
function _broadcast() {
  try { require('../windows').broadcast(PUSH.TIMER_STATE, _payload()); } catch (_) {}
  _safe(w => w.webContents.send(PUSH.TIMER_STATE, _payload()));
}

function _onPhaseComplete() {
  _running = false;
  if (_ticker) { clearInterval(_ticker); _ticker = null; }
  if (_phase === PHASE.FOCUS) {
    _cycles += 1;
    try { require('./diary').autoLog('foco', 'Concluiu um foco de ' + Math.round(_total / 60) + ' min'); } catch (_) {}
    state.set('pomodoro.cycles', _cycles);
    const longEvery = _cfg('cyclesBeforeLong', 4);
    if (_cycles % longEvery === 0) {
      _phase = PHASE.LONG_BREAK;
      companion.say(`${_cycles} sessões! Pausa longa de ${_cfg('longBreakMinutes', 15)} min. 🎉`, 'feliz', false, 7000);
    } else {
      _phase = PHASE.SHORT_BREAK;
      companion.say(`Sessão concluída! Descanse ${_cfg('shortBreakMinutes', 5)} min. ☕`, 'animado', false, 5000);
    }
  } else {
    _phase = PHASE.FOCUS;
    companion.say('Pausa acabou! Hora de focar. 💪', 'ok', false, 4000);
  }
  _elapsed = 0;
  _total   = _phaseTotal(_phase);
  state.set('pomodoro.phase', _phase);
  _broadcast();
}

function _tick() {
  if (!_running) return;
  _elapsed += 1;
  _broadcast();
  if (_elapsed >= _total) _onPhaseComplete();
}

function init(win) {
  _win     = win;
  _cycles  = state.get('pomodoro.cycles', 0);
  _phase   = state.get('pomodoro.phase', PHASE.FOCUS);
  _total   = _phaseTotal(_phase);
  _elapsed = 0;
  win.webContents.on('did-finish-load', () => _broadcast());
}

function setWindow(win) { _win = win; }

/* Ao iniciar o foco: abre o timer flutuante (windows.openTimer) e liga o som ambiente do Mixer. */
function _abreTimerEAmbiente() {
  try {
    /* janela do timer (timer.html). O estado chega por windows.broadcast('timer:state'), como no ipc-registry. */
    require('../windows').openTimer({ id: 'foco', name: 'Foco' });
  } catch (e) { console.error('[pomodoro] timer:', e.message); }
  _tocaAmbiente();
}

/* Som ambiente: o primeiro som do Mixer, tocado pelo player.html (mesmo caminho do mix:toggle).
 * Só toca se nada estiver tocando; se o player falhar, desfaz o toggle para não deixar o mixer "ativo" mudo. */
function _tocaAmbiente() {
  try {
    const mixer = require('./sound-mixer');
    const { pathToFileURL } = require('url');
    const st = mixer.getState();
    if (st.ativos && st.ativos.length) return;          // já tem som tocando: não mexe
    const nome = (st.sons || [])[0];
    if (!nome) return;                                    // pasta de sons vazia
    const urls = mixer.getFiles(nome).map((p) => pathToFileURL(p).href);
    if (!urls.length) return;
    const vol = st.volumes[nome] != null ? st.volumes[nome] : 0.4;
    mixer.toggle(nome);
    const windows = require('../windows');
    Promise.resolve(windows.getPlayerWin()).then((w) => {
      if (!w || w.isDestroyed()) throw new Error('player indisponível');
      return w.webContents.executeJavaScript('window.tocar(' + JSON.stringify(nome) + ',' + JSON.stringify(urls) + ',' + vol + ')');
    }).catch((e) => {
      console.error('[pomodoro] ambiente:', e.message);
      mixer.toggle(nome);   // desfaz: o mixer não fica marcando um som que não está tocando
    });
  } catch (e) { console.error('[pomodoro] ambiente:', e.message); }
}

function start(opts = {}) {
  stop();
  if (opts.focusMinutes) config.set('pomodoro.focusMinutes', opts.focusMinutes);
  _phase   = (opts.phase && Object.values(PHASE).includes(opts.phase)) ? opts.phase : PHASE.FOCUS;
  _elapsed = 0;
  _total   = _phaseTotal(_phase);
  _running = true;
  companion.say(`Iniciando ${_label(_phase)} de ${Math.round(_total / 60)} min. 🍅`, 'animado', false, 4000);
  if (_phase === PHASE.FOCUS) { try { require('./diary').autoLog('foco', 'Começou um foco de ' + Math.round(_total / 60) + ' min'); } catch (_) {} }
  _abreTimerEAmbiente();
  _ticker  = setInterval(_tick, 1000);
  _broadcast();
}

function pause() {
  if (!_running) return;
  _running = false;
  if (_ticker) { clearInterval(_ticker); _ticker = null; }
  companion.say('Timer pausado. Volta logo!', 'sono', false, 3000);
  _broadcast();
}

function resume() {
  if (_running || _elapsed === 0) return;
  _running = true;
  _ticker  = setInterval(_tick, 1000);
  companion.say('Voltou! Continuando...', 'ok', false, 2000);
  _broadcast();
}

/** Botão ▶/⏸ do timer flutuante. Depois que uma fase termina (tempo zerado), o ▶ começa a próxima fase.
 *  (Antes o ▶ só chamava resume(), que recusa quando o tempo está zerado: depois da 1ª rodada nada acontecia.) */
function toggle() {
  if (_running) return pause();
  if (_elapsed > 0) return resume();
  if (_ticker) { clearInterval(_ticker); _ticker = null; }
  _total   = _phaseTotal(_phase);
  _running = true;
  _ticker  = setInterval(_tick, 1000);
  companion.say(`Iniciando ${_label(_phase)} de ${Math.round(_total / 60)} min. 🍅`, 'animado', false, 4000);
  _broadcast();
}

/** Reenvia o estado (o timer flutuante pede ao abrir). */
function sync() { _broadcast(); }

function skip() {
  if (_ticker) { clearInterval(_ticker); _ticker = null; }
  _running = false;
  if (_phase === PHASE.FOCUS) {
    _cycles += 1;
    state.set('pomodoro.cycles', _cycles);
    _phase = (_cycles % _cfg('cyclesBeforeLong', 4) === 0) ? PHASE.LONG_BREAK : PHASE.SHORT_BREAK;
  } else {
    _phase = PHASE.FOCUS;
  }
  _elapsed = 0;
  _total   = _phaseTotal(_phase);
  state.set('pomodoro.phase', _phase);
  _broadcast();
}

function stop() {
  _running = false;
  if (_ticker) { clearInterval(_ticker); _ticker = null; }
  _elapsed = 0;
  _total   = _phaseTotal(_phase);
  _broadcast();
}

function status() { return _payload(); }

function resetCycles() {
  _cycles = 0;
  state.set('pomodoro.cycles', 0);
  _broadcast();
}

module.exports = { PHASE, init, setWindow, start, pause, resume, toggle, sync, skip, stop, status, resetCycles };
