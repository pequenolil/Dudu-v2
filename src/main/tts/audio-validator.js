'use strict';
/**
 * @module audio-validator
 * @description WAV/PCM audio validation running in a Worker thread.
 *
 * Replaces v1's synchronous `wavLe()` + `xttsConfere()` that blocked the
 * Main Process for tens of ms on long XTTS responses.
 *
 * Detects:
 *   - Empty / too-short audio
 *   - "False start" silence at the beginning (trims it)
 *   - Hallucinated / looped audio (periodic repetition)
 *   - Whisper / near-silence (RMS below threshold)
 *
 * Usage:
 *   const validator = require('./audio-validator');
 *   const result = await validator.validate(wavBuffer, originalText);
 *   // result = { ok, trimmedBuffer, reason }
 */
const { Worker } = require('worker_threads');
const path = require('path');

const WORKER_PATH = path.join(__dirname, 'audio-validator-worker.js');

/** @type {Worker|null} */
let _worker = null;
let _reqId = 0;
/** @type {Map<number, { resolve: Function, reject: Function, timer: NodeJS.Timeout }>} */
const _pending = new Map();

const TIMEOUT_MS = 8000;

/* ---- Worker lifecycle ---- */

function _ensureWorker() {
  if (_worker) return _worker;
  _worker = new Worker(WORKER_PATH);
  _worker.on('message', (msg) => {
    const p = _pending.get(msg.id);
    if (!p) return;
    _pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) p.reject(new Error(msg.error));
    else p.resolve(msg.result);
  });
  _worker.on('error', (err) => {
    for (const [id, p] of _pending) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    _pending.clear();
    _worker = null;
  });
  _worker.on('exit', () => { _worker = null; });
  return _worker;
}

/* ---- Public API ---- */

/**
 * Validate a WAV buffer off the main thread.
 * @param {Buffer} wavBuf  - Raw WAV file bytes
 * @param {string} text    - Original text (used to estimate expected duration)
 * @param {{ rmsThreshold?: number, maxSilenceMs?: number }} [opts]
 * @returns {Promise<{ ok: boolean, trimmedBuffer: Buffer|null, reason: string|null }>}
 */
function validate(wavBuf, text, opts = {}) {
  const w = _ensureWorker();
  const id = ++_reqId;

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      _pending.delete(id);
      resolve({ ok: true, trimmedBuffer: wavBuf, reason: 'timeout-passthrough' });
    }, TIMEOUT_MS);

    _pending.set(id, { resolve, reject, timer });

    w.postMessage({
      id,
      wavBuf,
      textLen: text.length,
      rmsThreshold: opts.rmsThreshold || 0.01,
      maxSilenceMs: opts.maxSilenceMs || 500
    }, [wavBuf.buffer.slice(wavBuf.byteOffset, wavBuf.byteOffset + wavBuf.byteLength)]);
  });
}

/**
 * Quick synchronous check: is the buffer a valid WAV with enough data?
 * Does NOT do deep analysis — use validate() for that.
 * @param {Buffer} buf
 * @returns {boolean}
 */
function isValidWavHeader(buf) {
  if (!buf || buf.length < 44) return false;
  const riff = buf.toString('ascii', 0, 4);
  const wave = buf.toString('ascii', 8, 12);
  return riff === 'RIFF' && wave === 'WAVE';
}

/** Terminate the worker (call on app quit). */
function destroy() {
  if (_worker) {
    _worker.terminate();
    _worker = null;
  }
  for (const [, p] of _pending) {
    clearTimeout(p.timer);
    p.reject(new Error('Worker destroyed'));
  }
  _pending.clear();
}

module.exports = { validate, isValidWavHeader, destroy };
