'use strict';
/**
 * @module generic-game-module
 * @description Generic game companion integration for non-LoL games.
 *
 * Provides periodic factual tips (from game-knowledge) and overlay management
 * for any detected game. Tips are never AI-generated to avoid hallucination;
 * they come from the verified knowledge base only.
 *
 * Public surface:
 *   start(companionSay)  — begin generic game features
 *   stop()               — cleanup
 *   isActive()           — boolean
 */
const config    = require('../config-store');
const detector  = require('./game-detector');
const knowledge = require('./game-knowledge');
const overlay   = require('./game-overlay');
const { falar } = require('../tts/falar');

let _tipTimer = null;
let _companionSay = null;
let _active = false;
let _lastTip = 0;
let _unsubStart = null;
let _unsubStop = null;

/* ---- Helpers ---- */

function _randomBetween(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

async function _giveTip() {
  const game = detector.current();
  if (!game || !_companionSay) return;

  // Don't give tips for LoL (handled by lol-module)
  if (game.id === 'lol') return;

  // Respect cooldown
  const now = Date.now();
  if (now - _lastTip < 60_000) return;

  // Try factual tip from knowledge base
  const tip = knowledge.getGameTip(game.id);
  if (!tip) return; // No verified tip available — stay silent, never invent

  _lastTip = now;
  overlay.showBriefly('companion', 6000);
  falar(tip, 'animado', { say: _companionSay });   // balão + voz (respeita tts.enabled)
}

function _scheduleNext() {
  if (_tipTimer) clearTimeout(_tipTimer);
  if (!_active) return;

  const game = detector.current();
  if (!game) return;

  // Use per-game config or defaults
  const gameCfg = game.config || {};
  const minSec = (gameCfg.intervalSeconds && gameCfg.intervalSeconds.min) || 90;
  const maxSec = (gameCfg.intervalSeconds && gameCfg.intervalSeconds.max) || 180;
  const delayMs = _randomBetween(minSec, maxSec) * 1000;

  _tipTimer = setTimeout(() => {
    _giveTip().catch(() => {});
    _scheduleNext();
  }, delayMs);
}

/* ---- Event handlers ---- */

function _onGameStart() {
  const game = detector.current();
  if (!game || game.id === 'lol') return; // LoL handled by lol-module

  _active = true;
  _lastTip = 0;
  _scheduleNext();
}

function _onGameStop() {
  _active = false;
  if (_tipTimer) { clearTimeout(_tipTimer); _tipTimer = null; }
}

/* ---- Public API ---- */

/**
 * Start generic game companion integration.
 * @param {Function} companionSay - fn(text, humor) to show companion message
 */
function start(companionSay) {
  if (!config.get('games.companionInGame', true)) return;

  _companionSay = companionSay || (() => {});
  _unsubStart = detector.on('game-start', _onGameStart);
  _unsubStop = detector.on('game-stop', _onGameStop);

  // If a non-LoL game is already running
  const cur = detector.current();
  if (cur && cur.id !== 'lol') {
    _active = true;
    _scheduleNext();
  }
}

/** Stop generic game module and cleanup. */
function stop() {
  _active = false;
  if (_tipTimer) { clearTimeout(_tipTimer); _tipTimer = null; }
  if (_unsubStart) { _unsubStart(); _unsubStart = null; }
  if (_unsubStop) { _unsubStop(); _unsubStop = null; }
  _companionSay = null;
}

/** @returns {boolean} */
function isActive() { return _active; }

module.exports = { start, stop, isActive };
