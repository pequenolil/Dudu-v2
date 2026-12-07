'use strict';
/**
 * @module english-corrector
 * @description English text corrector for Du-Du v2.
 *
 * Replaces v1's registraInglesAtalho / corrigeIngles logic
 * (src/main/07-atalho-extras-sons.js, 11-comentarios-tela-saldo.js).
 *
 * Flow:
 *   1. User triggers shortcut (default Control+Alt+E) or calls correct(text).
 *   2. Clipboard text (or provided text) is sent to AI with a correction prompt.
 *   3. Corrected text is placed back on the clipboard.
 *   4. Companion reports the result.
 *
 * Public surface:
 *   init()              — register global shortcut
 *   shutdown()          — unregister shortcut
 *   correct(text)       → Promise<{ original, corrected, diff }>
 *   setShortcut(accel)  — change shortcut (unregisters old one)
 *   getShortcut()       → string
 */

const { globalShortcut, clipboard } = require('electron');
const state     = require('../state-store');
const config    = require('../config-store');
const aiRouter  = require('../ai/ai-router');
const companion = require('./companion');

const DEFAULT_SHORTCUT = 'Control+Alt+E';

const SYSTEM_PROMPT =
`You are an English writing assistant. The user will provide a text in English.
Return ONLY a JSON object with two keys:
  "corrected": the corrected text with grammar, spelling, and style improvements.
  "diff": a brief one-sentence note about the main changes made (in Portuguese).
If the text has no errors, return the same text as "corrected" and "diff": "Nenhuma correção necessária."
Never add explanations outside the JSON.`;

let _shortcut = '';
let _busy     = false;

/* ---- Internal ---- */

function _currentShortcut() {
  return state.get('ingles.atalho', config.get('englishCorrector.shortcut', DEFAULT_SHORTCUT));
}

async function _doCorrect(text) {
  if (!text || !text.trim()) return { original: text, corrected: text, diff: 'Texto vazio.' };

  const raw = await aiRouter.callTextLight(SYSTEM_PROMPT, [{ role: 'user', content: text.trim() }], { maxTokens: 500 });
  let corrected = text;
  let diff = '';
  try {
    const json = JSON.parse(raw.trim().replace(/```json|```/g, '').trim());
    corrected = json.corrected || text;
    diff = json.diff || '';
  } catch (_) {
    // Fallback: treat raw response as corrected text
    corrected = raw.trim() || text;
    diff = '';
  }
  return { original: text, corrected, diff };
}

async function _trigger() {
  if (_busy) return;
  _busy = true;

  companion.say('Corrigindo texto... ✍️', 'pensando', false, 2000);

  try {
    const original = clipboard.readText();
    if (!original.trim()) {
      companion.say('Clipboard vazio! Copie algum texto primeiro.', 'confuso', false, 4000);
      return;
    }

    const result = await _doCorrect(original);
    clipboard.writeText(result.corrected);

    const msg = result.diff
      ? `Texto corrigido! ${result.diff}`
      : 'Texto copiado sem alterações — estava perfeito!';
    companion.say(msg, 'ok', false, 6000);
  } catch (err) {
    companion.say('Não consegui corrigir o texto. Tente novamente.', 'erro', true, 5000);
  } finally {
    _busy = false;
  }
}

/* ---- Public API ---- */

/** Register global shortcut for English correction. */
function init() {
  _shortcut = _currentShortcut();
  try {
    const ok = globalShortcut.register(_shortcut, () => {
      _trigger().catch(() => {});
    });
    if (!ok) {
      // Shortcut already in use; skip silently — same behaviour as v1
      _shortcut = '';
    }
  } catch (_) {
    _shortcut = '';
  }
}

/** Unregister global shortcut. */
function shutdown() {
  if (_shortcut) {
    try { globalShortcut.unregister(_shortcut); } catch (_) {}
    _shortcut = '';
  }
}

/**
 * Correct text directly (programmatic call).
 * @param {string} text
 * @returns {Promise<{ original: string, corrected: string, diff: string }>}
 */
async function correct(text) {
  return _doCorrect(text);
}

/**
 * Change the global shortcut for correction.
 * @param {string} accel  — Electron accelerator string
 */
function setShortcut(accel) {
  shutdown();
  state.set('ingles.atalho', accel);
  _shortcut = accel;
  try {
    const ok = globalShortcut.register(accel, () => {
      _trigger().catch(() => {});
    });
    if (!ok) { _shortcut = ''; }
  } catch (_) { _shortcut = ''; }
}

/** @returns {string} */
function getShortcut() {
  return _shortcut || _currentShortcut();
}

module.exports = { init, shutdown, correct, setShortcut, getShortcut };
