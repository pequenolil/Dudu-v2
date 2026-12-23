'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module xtts-provider
 * @description Local XTTS-API-Server provider for Du-Du v2.
 *
 * Manages the XTTS server lifecycle (auto-start, health polling, auto-restart),
 * VRAM-aware pause/resume, and audio generation with validation + retry.
 *
 * Replaces v1's xttsLiga/xttsPara/xttsAjusta/xttsFala/xttsConfere/xttsVramTick.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const config   = require('../config-store');
const state    = require('../state-store');
const vram     = require('../utils/vram-monitor');
const validator = require('./audio-validator');

/* ---- Constants ---- */
const POLL_INTERVAL  = 2000;
const MAX_POLL_WAIT  = 4 * 60 * 1000; // 4 min startup
const SETTINGS_INTERVAL = 10 * 60 * 1000; // re-apply settings every 10 min
const MAX_RETRIES    = 2;
const RESTART_LIMIT  = 2; // max restarts per hour

/* ---- State ---- */
/** @type {'off'|'starting'|'ready'|'paused'|'error'} */
let _status = 'off';
let _proc = null;
let _pollTimer = null;
let _settingsTimer = null;
let _restarts = [];
let _lastSettings = 0;

/* ---- Helpers ---- */

function _url(path) {
  const base = config.get('tts.xtts.url', 'http://127.0.0.1:8020');
  return `${base}${path}`;
}

async function _fetch(url, opts = {}) {
  const timeout = opts.timeout || 30000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    return res;
  } finally { clearTimeout(timer); }
}

function _pythonPath() {
  return config.get('tts.xtts.pythonPath', 'C:\\XTTS\\venv\\Scripts\\python.exe');
}

function _hasPython() {
  try { return fs.existsSync(_pythonPath()); } catch (_) { return false; }
}

/* ---- Server lifecycle ---- */

async function _checkHealth() {
  try {
    const res = await _fetch(_url('/speakers_list'), { timeout: 5000 });
    return res.ok;
  } catch (_) { return false; }
}

async function _applySettings() {
  try {
    const speed = config.get('tts.speed', 1.15);
    await _fetch(_url('/set_tts_settings'), {
      method: 'POST', timeout: 5000,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stream_chunk_size: 100, temperature: 0.75, speed, enable_text_splitting: true })
    });
    _lastSettings = Date.now();
  } catch (_e) { _avisaErro('xtts:78', _e); }
}

function _startPolling(resolve, reject) {
  const start = Date.now();
  _pollTimer = setInterval(async () => {
    if (await _checkHealth()) {
      clearInterval(_pollTimer); _pollTimer = null;
      _status = 'ready';
      await _applySettings();
      _settingsTimer = setInterval(() => _applySettings(), SETTINGS_INTERVAL);
      if (resolve) resolve();
    } else if (Date.now() - start > MAX_POLL_WAIT) {
      clearInterval(_pollTimer); _pollTimer = null;
      _status = 'error';
      if (reject) reject(new Error('XTTS startup timeout'));
    }
  }, POLL_INTERVAL);
}

/**
 * Start the XTTS server process.
 * @returns {Promise<void>}
 */
function start() {
  if (_status === 'ready' || _status === 'starting') return Promise.resolve();
  if (!config.get('tts.xtts.autoStart', true)) return Promise.resolve();
  if (!_hasPython()) {
    _status = 'off';
    return Promise.resolve();
  }

  _status = 'starting';
  const py = _pythonPath();
  const cwd = py.replace(/\\venv\\Scripts\\python\.exe$/i, '');

  return new Promise((resolve, reject) => {
    try {
      _proc = spawn(py, ['-m', 'xtts_api_server', '-sf', 'speakers'], {
        cwd, windowsHide: true, stdio: 'ignore'
      });
      _proc.on('exit', () => {
        _proc = null;
        if (_status === 'ready' || _status === 'starting') {
          _status = 'off';
          _tryAutoRestart();
        }
      });
      _proc.on('error', () => {
        _proc = null; _status = 'error';
      });
      _startPolling(resolve, reject);
    } catch (e) { _status = 'error'; reject(e); }
  });
}

function _tryAutoRestart() {
  const now = Date.now();
  _restarts = _restarts.filter(t => now - t < 3600000);
  if (_restarts.length >= RESTART_LIMIT) return;
  _restarts.push(now);
  setTimeout(() => start().catch((e) => _avisaErro('xtts:139', e)), 5000);
}

/** Stop the XTTS server. */
function stop() {
  if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; }
  if (_settingsTimer) { clearInterval(_settingsTimer); _settingsTimer = null; }
  if (_proc) { try { _proc.kill(); } catch (_) { /* esperado: o processo já tinha saído */ } _proc = null; }
  _status = 'off';
}

/* ---- VRAM-aware pause/resume ---- */

/**
 * Check VRAM and pause XTTS if another app is using too much.
 * Called periodically by tts-manager.
 */
async function vramCheck() {
  if (_status !== 'ready' && _status !== 'paused') return;
  const limit = config.get('tts.xtts.vramLimitMB', 10240);
  try {
    const info = await vram.query();
    const xttsProcs = vram.findProcess(/xtts|python/i);
    const xttsPids = xttsProcs.map(p => p.pid);
    const othersUsed = vram.usedByOthers(xttsPids);

    if (_status === 'ready' && othersUsed > limit) {
      // Pause — another app needs VRAM
      state.set('xttsVramPausa', { mb: othersUsed, desde: Date.now(), para: 'cloud' });
      stop();
      _status = 'paused';
    } else if (_status === 'paused' && othersUsed <= limit * 0.8) {
      // Resume — VRAM freed
      state.set('xttsVramPausa', null);
      _status = 'off';
      start().catch((e) => _avisaErro('xtts:174', e));
    }
  } catch (_e) { _avisaErro('xtts:176', _e); }
}

/* ---- TTS generation ---- */

/**
 * Prepare text for XTTS (clean markdown, URLs, etc.)
 * @param {string} text
 * @returns {string}
 */
function _cleanText(text) {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_~`#>]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Generate audio from text via XTTS.
 * @param {string} text
 * @param {string} [lang='pt']
 * @returns {Promise<{ buffer: Buffer, local: true, format: 'wav' }>}
 */
async function speak(text, lang = 'pt') {
  if (_status !== 'ready') throw Object.assign(new Error('XTTS não está pronto'), { user: true });

  const speakerRef = config.get('tts.xtts.speakerRef', 'gohan_animada');
  const cleanedText = _cleanText(text);
  if (!cleanedText) throw new Error('Texto vazio para TTS');

  // Re-apply settings periodically
  if (Date.now() - _lastSettings > SETTINGS_INTERVAL) _applySettings();

  let lastErr = null;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await _fetch(_url('/tts_to_audio/'), {
        method: 'POST', timeout: 30000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: cleanedText, speaker_wav: speakerRef, language: lang })
      });
      if (!res.ok) throw new Error(`XTTS HTTP ${res.status}`);

      const buf = Buffer.from(await res.arrayBuffer());
      if (!validator.isValidWavHeader(buf)) throw new Error('XTTS retornou WAV inválido');

      const result = await validator.validate(buf, cleanedText);
      if (!result.ok) {
        lastErr = new Error(`XTTS audio: ${result.reason}`);
        if (attempt < MAX_RETRIES) continue;
        throw lastErr;
      }
      return { buffer: result.trimmedBuffer || buf, local: true, format: 'wav' };
    } catch (e) {
      lastErr = e;
      if (attempt >= MAX_RETRIES) throw e;
    }
  }
  throw lastErr;
}

/* ---- Public API ---- */

/** @returns {'off'|'starting'|'ready'|'paused'|'error'} */
function status() { return _status; }
function isReady() { return _status === 'ready'; }
function isPaused() { return _status === 'paused'; }

/** Pitch multiplier based on speaker ref mood */
function pitchRate() {
  const ref = config.get('tts.xtts.speakerRef', 'gohan_animada');
  if (/animad/i.test(ref)) return 1.05;
  if (/calm/i.test(ref)) return 0.95;
  return 1.0;
}

module.exports = { start, stop, speak, status, isReady, isPaused, vramCheck, pitchRate };
