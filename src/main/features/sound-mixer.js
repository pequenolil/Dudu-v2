'use strict';
/**
 * @module sound-mixer
 * @description Ambient sound mixer for Du-Du v2.
 *
 * Replaces v1's mix:* IPC handlers in src/main/07-atalho-extras-sons.js.
 *
 * The actual audio playback happens in the renderer (Web Audio API).
 * This module tracks which sounds are active and at what volume, persists
 * the state, and provides IPC-ready handlers.
 *
 * Public surface:
 *   init(soundsDir)             — scan sound directory, build catalogue
 *   getState()                  — { sons, ativos, volumes, glitch }
 *   toggle(nome)                — activate/deactivate a sound by name
 *   setVolume(nome, volume)     — set volume 0..1 for a sound
 *   stopAll()                   — deactivate every sound
 *   getGlitch()                 — glitch-FX settings object
 *   setGlitch(key, value)       — set a glitch-FX parameter
 *   scanSons(dir?)              — re-scan directory
 */

const fs   = require('fs');
const path = require('path');
const state = require('../state-store');
const config = require('../config-store');

const AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.opus']);

/** @type {string[]} list of available sound names (no extension) */
let _catalogue = [];
/** @type {Object<string, string[]>} nome → caminhos completos dos arquivos */
let _files = {};
/** @type {string} base directory */
let _dir = '';

/* ---- Internal helpers ---- */

/* Lê a pasta de sons de forma recursiva: cada subpasta vira um som (ex.: sons/chuva/*.mp3 -> "chuva").
 * Arquivos soltos no nível de cima continuam valendo pelo nome do arquivo.
 * Nomes de subpasta com várias faixas (nier repose/parte-00.mp3, parte-01.mp3…) ficam juntos, em ordem. */
function _loadCatalogue(dir) {
  _dir = dir;
  _files = {};
  const walk = (atual, sub) => {
    let entries = [];
    try { entries = fs.readdirSync(atual, { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      const full = path.join(atual, e.name);
      if (e.isDirectory()) { walk(full, sub ? sub + '/' + e.name : e.name); continue; }
      if (!e.isFile() || !AUDIO_EXTS.has(path.extname(e.name).toLowerCase())) continue;
      const nome = sub ? sub : path.basename(e.name, path.extname(e.name));
      (_files[nome] = _files[nome] || []).push(full);
    }
  };
  walk(dir, '');
  for (const k of Object.keys(_files)) _files[k].sort();   // parte-00, parte-01… em ordem
  _catalogue = Object.keys(_files).sort();
}

/**
 * Caminhos dos arquivos de um som (para o player tocar).
 * @param {string} nome
 * @returns {string[]}
 */
function getFiles(nome) {
  return Object.prototype.hasOwnProperty.call(_files, nome) ? _files[nome].slice() : [];
}

function _ativos() {
  return state.get('mixer.ativos', []);
}

function _volumes() {
  return state.get('mixer.volumes', {});
}

function _setAtivos(arr) {
  state.set('mixer.ativos', arr);
}

function _setVolumes(obj) {
  state.set('mixer.volumes', obj);
}

/* ---- Public API ---- */

/**
 * Initialise the mixer: scan the sounds directory.
 * @param {string} soundsDir  — absolute path to the sounds folder
 */
function init(soundsDir) {
  const dir = soundsDir || config.get('sounds.dir', '');
  if (dir) _loadCatalogue(dir);
  /* nada toca ao abrir o app: limpa os "ativos" da sessão anterior (senão o mixer mostrava ■ sem som
   * e era preciso clicar duas vezes para tocar) */
  _setAtivos([]);
}

/**
 * Returns the full mixer state.
 * @returns {{ sons: string[], ativos: string[], volumes: object, glitch: object }}
 */
function getState() {
  return {
    sons:    _catalogue,
    ativos:  _ativos(),
    volumes: _volumes(),
    glitch:  getGlitch()
  };
}

/**
 * Toggle a sound on/off.
 * @param {string} nome
 */
function toggle(nome) {
  const ativos = _ativos();
  const idx = ativos.indexOf(nome);
  if (idx === -1) {
    ativos.push(nome);
  } else {
    ativos.splice(idx, 1);
  }
  _setAtivos(ativos);
}

/**
 * Set volume for a sound (0..1).
 * @param {string} nome
 * @param {number} volume
 */
function setVolume(nome, volume) {
  const vols = _volumes();
  vols[nome] = Math.min(1, Math.max(0, Number(volume) || 0));
  _setVolumes(vols);
}

/** Deactivate all sounds. */
function stopAll() {
  _setAtivos([]);
}

/**
 * Get glitch/FX settings.
 * @returns {object}
 */
function getGlitch() {
  return state.get('mixer.glitch', {
    on:        false,
    rate:      1.0,
    detune:    0,
    reverb:    0.2,
    distort:   0
  });
}

/**
 * Set a single glitch parameter.
 * @param {string} key
 * @param {*} value
 */
function setGlitch(key, value) {
  const g = getGlitch();
  g[key] = value;
  state.set('mixer.glitch', g);
}

/**
 * Re-scan the sound directory.
 * @param {string} [dir]  — override directory (falls back to last init dir)
 */
function scanSons(dir) {
  _loadCatalogue(dir || _dir || config.get('sounds.dir', ''));
}

module.exports = { init, getState, toggle, setVolume, stopAll, getGlitch, setGlitch, scanSons, getFiles };
