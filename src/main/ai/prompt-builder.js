'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module prompt-builder
 * @description Builds system prompts with universo-dudu injection and MARCA_DIN
 * cache-boundary support. Replaces the v1 universoDudu() / comUniverso() /
 * sysBlocos() / semMarca() helpers with async file reads and proper caching.
 */
const fs = require('fs');
const path = require('path');
const paths = require('../utils/paths');

/* ---- Constants ---- */

/** Marker that separates the cacheable (static) part of a prompt from the
 *  dynamic part. Everything before MARCA_DIN can be cached by the API;
 *  everything after changes per request. */
const MARCA_DIN = '\n<<DIN>>\n';

const MAX_UNIVERSO = 3000; // characters

/* ---- Universe cache (lazy, by mtime) ---- */

let _univ = { mtime: 0, text: '' };

/**
 * Resolve the absolute path to universo-dudu.txt.
 * Dev:      <project>/assets/universo-dudu.txt
 * Packaged: <resources>/universo-dudu.txt
 * Fallback: srcRoot parent (legacy compat)
 */
function _universoPath() {
  // empacotado: process.resourcesPath/universo-dudu.txt (extraResources do electron-builder.yml)
  const candidates = [
    path.join(paths.assetsRoot(), 'universo-dudu.txt'),
    path.join(paths.srcRoot(), '..', '..', 'assets', 'universo-dudu.txt'),
    path.join(paths.srcRoot(), '..', '..', 'universo-dudu.txt')
  ];
  for (const p of candidates) {
    try { fs.statSync(p); return p; } catch (_) { /* esperado: só testa se o arquivo existe */ }
  }
  return candidates[0]; // default even if missing
}

/**
 * Read universo-dudu.txt (cached by mtime). Sync for simplicity — the file
 * is tiny (<3 KB) and read at most once per change.
 * @returns {string}
 */
function universoDudu() {
  try {
    const f = _universoPath();
    const m = fs.statSync(f).mtimeMs;
    if (m !== _univ.mtime) {
      // UTF-8 explícito (o arquivo tem acentos e emojis do universo)
      _univ = { mtime: m, text: fs.readFileSync(f, 'utf8').trim().slice(0, MAX_UNIVERSO) };
    }
    return _univ.text;
  } catch (_) { return ''; }
}

/* ---- Prompt composition helpers ---- */

/**
 * Inject universo-dudu into a system prompt, before the dynamic part.
 * Only injected when the prompt mentions "Você é o Du-Du" and doesn't
 * already contain the universe block.
 * @param {string} system
 * @returns {string}
 */
/* Idioma das respostas: o do usuário (user.language, padrão pt-BR), mesmo com o Windows em inglês. */
function _regraIdioma() {
  let lang = 'pt-BR';
  try { lang = String(require('../config-store').get('user.language', 'pt-BR') || 'pt-BR'); } catch (_e) { _avisaErro('prompt:74', _e); }
  if (/^pt/i.test(lang)) return 'Responda sempre em português do Brasil, a não ser que o usuário peça outro idioma.';
  return '';
}

function withUniverse(system) {
  let s = String(system);
  const regra = _regraIdioma();
  if (regra && !s.includes(regra)) {
    const k = s.indexOf(MARCA_DIN);   // antes da parte dinâmica: não quebra o cache do prompt
    s = k < 0 ? s + '\n' + regra : s.slice(0, k) + '\n' + regra + s.slice(k);
  }
  const u = universoDudu();
  if (!u || !/Você é o Du-Du/.test(s) || s.includes('EXISTÊNCIA DO DU-DU')) return s;
  const i = s.indexOf(MARCA_DIN);
  return i < 0
    ? s + '\n\n' + u
    : s.slice(0, i) + '\n\n' + u + '\n' + s.slice(i);
}

/**
 * Remove MARCA_DIN from a prompt, joining the parts with a newline.
 * Used by providers that don't support prompt caching (Gemini, Ollama, OpenRouter).
 * @param {string} system
 * @returns {string}
 */
function stripMarker(system) {
  return String(withUniverse(system)).split(MARCA_DIN).join('\n');
}

/**
 * Split a system prompt at MARCA_DIN into Anthropic cache-control blocks.
 * The part before the marker gets `cache_control: { type: 'ephemeral' }`.
 * If there's no marker, returns the plain string (Anthropic accepts both).
 * @param {string} system
 * @returns {string | Array<{type: string, text: string, cache_control?: object}>}
 */
function cacheBlocks(system) {
  const s = withUniverse(system);
  const i = s.indexOf(MARCA_DIN);
  if (i < 0) return s;
  return [
    { type: 'text', text: s.slice(0, i), cache_control: { type: 'ephemeral' } },
    { type: 'text', text: s.slice(i + MARCA_DIN.length) || '.' }
  ];
}

module.exports = {
  MARCA_DIN,
  universoDudu,
  withUniverse,
  stripMarker,
  cacheBlocks
};
