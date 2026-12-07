'use strict';
/**
 * @module env-importer
 * @description One-shot importer that reads API keys from environment variables
 * and injects them into config-store (encrypted via safeStorage).
 *
 * Useful for CI, first-run setup, or migrating from .env workflows.
 * Call once after config-store.init().
 *
 * Env vars checked (all optional):
 *   DUDU_GEMINI_KEY, DUDU_CLAUDE_KEY, DUDU_OPENROUTER_KEY,
 *   DUDU_ELEVEN_KEY, DUDU_FISH_KEY, DUDU_FEEDBACK_WEBHOOK
 */
const config = require('../config-store');

/** @type {Array<[envVar: string, configPath: string]>} */
const MAP = [
  ['DUDU_GEMINI_KEY',      'ai.gemini.key'],
  ['DUDU_CLAUDE_KEY',      'ai.claude.key'],
  ['DUDU_OPENROUTER_KEY',  'ai.openrouter.key'],
  ['DUDU_ELEVEN_KEY',      'tts.eleven.key'],
  ['DUDU_FISH_KEY',        'tts.fish.key'],
  ['DUDU_FEEDBACK_WEBHOOK', 'feedback.discordWebhook']
];

/**
 * Import env vars into config if present and config value is currently empty.
 * @param {{ overwrite?: boolean }} [opts]
 * @returns {string[]} list of config paths that were written
 */
function importEnv(opts = {}) {
  const written = [];
  for (const [envVar, cfgPath] of MAP) {
    const val = process.env[envVar];
    if (!val) continue;
    const current = config.get(cfgPath);
    if (current && !opts.overwrite) continue;
    config.set(cfgPath, val);
    written.push(cfgPath);
  }
  return written;
}

module.exports = { importEnv, MAP };
