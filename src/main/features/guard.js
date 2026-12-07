'use strict';
/**
 * @module guard
 * @description Focus guard / productivity enforcer for Du-Du v2.
 *
 * Replaces v1's guarda.js (isolado).
 *
 * Checks whether the user is trying to open a "distraction" app (games,
 * Discord, YouTube, etc.) while there are mandatory tasks pending AND
 * the current time is outside their defined leisure hours.
 *
 * Public surface:
 *   init()                      — load state, start periodic check
 *   shutdown()                  — clear timers
 *   setOn(on)                   — enable/disable guard
 *   setMode(mode)               — 'soft' (warn) | 'hard' (block)
 *   addDistraction(name)
 *   removeDistraction(name)
 *   check(processName)          → { block, reason }
 *   status()                    → { on, mode, distractions, inLeisure }
 */

const state     = require('../state-store');
const config    = require('../config-store');
const companion = require('./companion');

/* ---- Default distraction list ---- */

const DEFAULT_DISTRACTIONS = [
  'leagueclient', 'leagueclientux', 'rocketleague',
  'discord', 'steam', 'epicgameslauncher',
  'monsterhunterworld', 'monsterhunterwild',
  'pathofexile', 'valorant', 'csgo', 'cs2'
];

/* ---- Leisure hours helper ---- */

/**
 * Returns true if the current time is inside any configured leisure window.
 * @returns {boolean}
 */
function _isLeisureTime() {
  const horarios = state.get('folga.horarios', []);
  if (!horarios.length) return false;
  const now = new Date();
  const hhmm = now.getHours() * 60 + now.getMinutes();
  const dow   = now.getDay(); // 0=Sun..6=Sat

  return horarios.some(h => {
    if (h.dias && !h.dias.includes(dow)) return false;
    const start = _toMin(h.inicio);
    const end   = _toMin(h.fim);
    if (start === null || end === null) return false;
    // Overnight window (e.g. 22:00–02:00)
    if (end < start) return hhmm >= start || hhmm < end;
    return hhmm >= start && hhmm < end;
  });
}

function _toMin(str) {
  if (!str) return null;
  const [h, m] = String(str).split(':').map(Number);
  if (isNaN(h)) return null;
  return h * 60 + (m || 0);
}

/* ---- Public API ---- */

function init() {
  // Ensure defaults are set
  if (!state.get('guarda.distractions')) {
    state.set('guarda.distractions', DEFAULT_DISTRACTIONS);
  }
}

function shutdown() {
  // No background timers needed in v2 (guard is called on-demand)
}

/** @param {boolean} on */
function setOn(on) {
  state.set('guarda.on', !!on);
}

/**
 * @param {'soft'|'hard'} mode
 *   soft = warn user but allow launch
 *   hard = prevent launch (companion blocks)
 */
function setMode(mode) {
  if (mode === 'soft' || mode === 'hard') state.set('guarda.mode', mode);
}

/** @param {string} name  — lowercase process name without .exe */
function addDistraction(name) {
  const list = state.get('guarda.distractions', [...DEFAULT_DISTRACTIONS]);
  const lower = name.toLowerCase();
  if (!list.includes(lower)) {
    list.push(lower);
    state.set('guarda.distractions', list);
  }
}

/** @param {string} name */
function removeDistraction(name) {
  const list = state.get('guarda.distractions', [...DEFAULT_DISTRACTIONS]);
  const lower = name.toLowerCase();
  const idx = list.indexOf(lower);
  if (idx !== -1) {
    list.splice(idx, 1);
    state.set('guarda.distractions', list);
  }
}

/**
 * Check whether a process should be blocked.
 * Called by game-detector or ipc-registry when a new window/process is detected.
 *
 * @param {string} processName — lowercase, no .exe
 * @returns {{ block: boolean, reason: string|null }}
 */
function check(processName) {
  if (!state.get('guarda.on', false)) return { block: false, reason: null };
  if (_isLeisureTime()) return { block: false, reason: null };

  // Check pending mandatory tasks
  const tarefas  = state.get('guarda.tarefas', []);
  const pending  = tarefas.filter(t => !t.feita && t.obrigatoria);
  if (!pending.length) return { block: false, reason: null };

  const distractions = state.get('guarda.distractions', DEFAULT_DISTRACTIONS);
  const lower = (processName || '').toLowerCase().replace(/\.exe$/, '');
  if (!distractions.includes(lower)) return { block: false, reason: null };

  const mode   = state.get('guarda.mode', 'soft');
  const reason = `Você ainda tem ${pending.length} tarefa(s) obrigatória(s) pendente(s)!`;

  if (mode === 'soft') {
    companion.say(`Ei! ${reason} Vai fazer suas obrigações primeiro! 😤`, 'bravo', false, 8000);
  } else {
    companion.say(`Bloqueado! ${reason} Termine suas tarefas antes de jogar. 🚫`, 'bravo', false, 10000);
  }

  return { block: mode === 'hard', reason };
}

/**
 * @returns {{ on: boolean, mode: string, distractions: string[], inLeisure: boolean }}
 */
function status() {
  return {
    on:           state.get('guarda.on', false),
    mode:         state.get('guarda.mode', 'soft'),
    distractions: state.get('guarda.distractions', DEFAULT_DISTRACTIONS),
    inLeisure:    _isLeisureTime()
  };
}

module.exports = { init, shutdown, setOn, setMode, addDistraction, removeDistraction, check, status };
