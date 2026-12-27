'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module tts-cache
 * @description Disk-backed audio cache for TTS responses.
 *
 * Key = MD5 de provedor|voz|texto (idioma entra no texto quando não é pt): trocar de provedor ou de voz
 * nunca devolve o áudio de outra voz. O áudio de fallback gratuito nunca é gravado aqui.
 * Files stored in userData/voz-cache/ as .mp3 (cloud) or .wav (XTTS).
 *
 * Tracks hit counts in state.vozHits so the UI can show "frases frequentes".
 * Auto-prunes when cache exceeds maxFiles (default 2000, oldest-access first).
 */
const fs   = require('fs');
const path = require('path');
const crypto = require('crypto');
const paths  = require('../utils/paths');
const state  = require('../state-store');

const MAX_FILES = 2000;
const EXT_MAP   = { mp3: '.mp3', wav: '.wav', ogg: '.ogg' };

/* ---- Helpers ---- */

/**
 * Build a deterministic cache key.
 * @param {string} provider  e.g. 'xtts', 'eleven', 'fish'
 * @param {string} voiceId
 * @param {string} lang
 * @param {string} text
 * @returns {string} hex MD5
 */
function _hash(provider, voiceId, lang, text) {
  const t = (!lang || lang === 'pt') ? text : `${lang}:${text}`;
  return crypto.createHash('md5')
    .update(`${provider}|${voiceId}|${t}`)
    .digest('hex');
}

function _ensureDir() {
  const dir = paths.voiceCacheDir();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/* ---- Public API ---- */

/**
 * Look up a cached audio file.
 * @param {string} provider
 * @param {string} voiceId
 * @param {string} lang
 * @param {string} text
 * @param {string} [ext='mp3']
 * @returns {{ hit: boolean, filePath: string, hash: string }}
 */
function lookup(provider, voiceId, lang, text, ext = 'mp3') {
  const h = _hash(provider, voiceId, lang, text);
  const filePath = path.join(_ensureDir(), `${h}${EXT_MAP[ext] || '.mp3'}`);
  const hit = fs.existsSync(filePath);
  if (hit) {
    // bump hit counter
    const hits = state.get('vozHits', {});
    hits[h] = (hits[h] || 0) + 1;
    state.set('vozHits', hits);
    // touch atime for LRU pruning
    try { const now = new Date(); fs.utimesSync(filePath, now, now); } catch (_e) { _avisaErro('tts-cache:67', _e); }
  }
  return { hit, filePath, hash: h };
}

/**
 * Write audio buffer to cache.
 * @param {string} filePath  - from lookup().filePath
 * @param {Buffer} buf
 */
function store(filePath, buf) {
  _ensureDir();
  fs.writeFileSync(filePath, buf);
  _pruneIfNeeded();
}

/**
 * Read cached file as Buffer (or null).
 * @param {string} filePath
 * @returns {Buffer|null}
 */
function read(filePath) {
  try { return fs.readFileSync(filePath); }
  catch (_) { return null; }
}

/**
 * Read cached file as base64 string (or null).
 * @param {string} filePath
 * @returns {string|null}
 */
function readBase64(filePath) {
  const buf = read(filePath);
  return buf ? buf.toString('base64') : null;
}

/**
 * Delete a specific cache entry.
 * @param {string} filePath
 */
function remove(filePath) {
  try { fs.unlinkSync(filePath); } catch (_e) { _avisaErro('tts-cache:108', _e); }
}

/**
 * Prune oldest files when cache exceeds MAX_FILES.
 */
function _pruneIfNeeded() {
  try {
    const dir = paths.voiceCacheDir();
    const files = fs.readdirSync(dir)
      .map(f => {
        const full = path.join(dir, f);
        try {
          const st = fs.statSync(full);
          return { path: full, atime: st.atimeMs };
        } catch (_) { return null; }
      })
      .filter(Boolean);

    if (files.length <= MAX_FILES) return;

    files.sort((a, b) => a.atime - b.atime);
    const toRemove = files.length - MAX_FILES;
    for (let i = 0; i < toRemove; i++) {
      try { fs.unlinkSync(files[i].path); } catch (_e) { _avisaErro('tts-cache:132', _e); }
    }
    _limpaHits(dir);
  } catch (_e) { _avisaErro('tts-cache:135', _e); }
}

/** Tira do contador as frases cujo áudio já foi apagado (senão state.vozHits cresce para sempre). */
function _limpaHits(dir) {
  const hits = state.get('vozHits', {});
  const vivos = new Set(fs.readdirSync(dir).map((f) => f.split('.')[0]));
  let mudou = false;
  for (const h of Object.keys(hits)) if (!vivos.has(h)) { delete hits[h]; mudou = true; }
  if (mudou) state.set('vozHits', hits);
}

/**
 * Clear entire voice cache.
 * @returns {number} files removed
 */
function clearAll() {
  let n = 0;
  try {
    const dir = paths.voiceCacheDir();
    for (const f of fs.readdirSync(dir)) {
      try { fs.unlinkSync(path.join(dir, f)); n++; } catch (_e) { _avisaErro('tts-cache:156', _e); }
    }
    state.set('vozHits', {});
  } catch (_e) { _avisaErro('tts-cache:159', _e); }
  return n;
}

/** @returns {number} number of cached files */
function count() {
  try { return fs.readdirSync(paths.voiceCacheDir()).length; }
  catch (_) { return 0; }
}

module.exports = { lookup, store, read, readBase64, remove, clearAll, count, _limpaHits };
