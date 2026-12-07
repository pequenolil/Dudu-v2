'use strict';
/**
 * @module state-store
 * @description In-memory session state with debounced persistence to state.json.
 *
 * Replaces the v1 mutable global `state` object + raw `saveState()`.
 * - Reads from userData/state.json on init.
 * - Writes are debounced (500 ms) to avoid disk thrashing.
 * - Provides get/set/update with dot-path access and change listeners.
 */
const fs = require('fs');
const path = require('path');
const paths = require('./utils/paths');

/* ---- Defaults ---- */

const DEFAULTS = {
  pinned: false,
  bounds: { x: 100, y: 100, width: 300, height: 360 },
  barMode: 'tela',
  barEstilo: 'cmin',
  barCor: null,
  barAleat: false,
  personagem: 'dudu',   // instalação nova: o Du-Du ("aleatorio" sorteava entre todos os PNGs: quase sempre a Lily)
  atalho: 'Control+Alt+L',
  voz: { on: false, lang: 'pt-BR', motor: 'web', provedor: 'xtts', elevenId: '', rate: 1, pitch: 1 },
  vozAlea: { on: false, chance: 15, auto: { min: 1, max: 3 }, dia: '' },
  vozHits: {},
  elevenUso: { mes: '', n: 0 },
  elevenDia: { dia: '', n: 0 },
  claudeUso: { mes: '', ent: 0, sai: 0, n: 0 },
  claudeSaldo: { orc: 5, custo: 0, desde: '' },
  spotify: { clientId: '', accessToken: '', refreshToken: '', expiresAt: 0 },
  spotPos: null,
  spotSize: null,
  spotPin: false,
  spotMini: false,
  espiar: { on: true, min: 30, max: 60, next: 0, ult: [] },
  uso: {},
  favs: [],
  guarda: { on: false, modo: 'sempre', lista: '', listas: {}, tarefas: {}, dia: '' },
  iaManual: null,
  iaOffManual: false,
  iaAuto: true,
  provedorIa: null,
  conversaModo: false,
  xttsAuto: true,
  xttsVramPausa: null,
  horario: { on: true, noite: false },
  compPos: null,
  compOn: false,
  calado: false,
  cmdHist: [],
  nomeUsuario: '',
  resumoDia: { on: false, h: 22, min: 0, ult: '' }
};

/* ---- Internal state ---- */

let _data = null;
let _saveTimer = null;
const _listeners = new Map(); // keyPath → Set<fn>

/* ---- Helpers ---- */

function deepClone(o) { return JSON.parse(JSON.stringify(o)); }

function getByPath(obj, p) {
  const parts = p.split('.');
  let cur = obj;
  for (const k of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[k];
  }
  return cur;
}

function setByPath(obj, p, val) {
  const parts = p.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur[parts[i]] == null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = val;
}

function persist() {
  if (_saveTimer) return;
  _saveTimer = setTimeout(() => {
    _saveTimer = null;
    try {
      const filePath = paths.statePath();
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(_data, null, 2), 'utf8');
    } catch (_) { /* disk error — non-fatal */ }
  }, 500);
}

/* ---- Public API ---- */

/**
 * Load state from disk (or start with defaults). Call once after app.whenReady().
 * @returns {object} current state snapshot
 */
function init() {
  if (_data) return _data;
  let disk = {};
  try { disk = JSON.parse(fs.readFileSync(paths.statePath(), 'utf8')); } catch (_) {}
  _data = Object.assign(deepClone(DEFAULTS), disk);
  return _data;
}

/**
 * @param {string} keyPath dot-separated path e.g. 'espiar.on'
 * @param {*} [fallback]
 * @returns {*}
 */
function get(keyPath, fallback) {
  if (!_data) init();
  const v = getByPath(_data, keyPath);
  return v === undefined ? fallback : v;
}

/**
 * @param {string} keyPath
 * @param {*} value
 */
function set(keyPath, value) {
  if (!_data) init();
  const old = getByPath(_data, keyPath);
  setByPath(_data, keyPath, value);
  persist();
  const fns = _listeners.get(keyPath);
  if (fns) for (const fn of fns) try { fn(value, old); } catch (_) {}
}

/**
 * Merge partial object into a sub-path.
 * @param {string} keyPath
 * @param {object} partial
 */
function update(keyPath, partial) {
  if (!_data) init();
  const cur = getByPath(_data, keyPath);
  const merged = Object.assign({}, cur, partial);
  set(keyPath, merged);
}

/** @returns {object} full state (reference — treat as read-only outside state-store) */
function getAll() { if (!_data) init(); return _data; }

/**
 * @param {string} keyPath
 * @param {(newVal: *, oldVal: *) => void} fn
 * @returns {Function} unsubscribe
 */
function onChange(keyPath, fn) {
  if (!_listeners.has(keyPath)) _listeners.set(keyPath, new Set());
  _listeners.get(keyPath).add(fn);
  return () => _listeners.get(keyPath).delete(fn);
}

/** Flush pending writes immediately (call before app.quit) */
function flush() {
  if (_saveTimer) { clearTimeout(_saveTimer); _saveTimer = null; }
  if (!_data) return;
  try {
    const filePath = paths.statePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(_data, null, 2), 'utf8');
  } catch (_) {}
}

/** Reset to defaults (testing) */
function reset() { _data = deepClone(DEFAULTS); persist(); }

module.exports = { init, get, set, update, getAll, onChange, flush, reset, DEFAULTS };
