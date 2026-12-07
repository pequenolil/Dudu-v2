'use strict';
/**
 * @module ollama-client
 * @description Local Ollama API client for Du-Du v2.
 * Manages model selection (large/light), VRAM-aware switching,
 * warm-up, unloading, and JSON/text calls.
 */
const config = require('../config-store');
const state  = require('../state-store');
const { stripMarker } = require('./prompt-builder');

const uerr = (msg) => Object.assign(new Error(msg), { user: true });

const _url = () => String(config.get('ai.ollama.url', 'http://localhost:11434')).replace(/\/+$/, '');
const _large = () => String(config.get('ai.ollama.modelLarge', 'gemma3:12b')).split(',')[0].trim();
const _light = () => String(config.get('ai.ollama.modelLight', 'gemma3:4b')).trim();
const _keep  = () => { const k = config.get('ai.ollama.keepAlive'); return k == null || k === '' ? '30s' : k; };
const CTX = () => config.get('ai.ollama.contextSize', 4096);

let _mode = 'grande'; // 'grande' | 'leve'
let _off = false;      // auto-disabled (not enough VRAM)
let _lastMetrics = null;

function current() { return ((state.get('iaManual') || _mode) === 'leve') ? _light() : _large(); }
function isOff() { return state.get('iaOffManual') === true || _off; }

/** Unload a model from VRAM */
function unload(model) {
  if (!model) return;
  fetch(_url() + '/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, keep_alive: 0 }), signal: AbortSignal.timeout(15000) }).catch(() => {});
}

/** VRAM used by Ollama (MB) */
async function vramUsed() {
  try {
    const r = await fetch(_url() + '/api/ps', { signal: AbortSignal.timeout(3000) });
    const j = await r.json();
    return ((j.models || []).reduce((a, m) => a + (m.size_vram || 0), 0)) / 1048576;
  } catch (_) { return 0; }
}

/** Warm up the current model (called when bar opens) */
let _warmAt = 0;
async function warmup() {
  try {
    if (isOff() || Date.now() - _warmAt < 20000) return;
    _warmAt = Date.now();
    const m = current();
    const r = await fetch(_url() + '/api/ps', { signal: AbortSignal.timeout(2000) });
    const j = await r.json();
    if ((j.models || []).some(x => x.name === m || x.model === m)) return;
    fetch(_url() + '/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: m, keep_alive: _keep(), options: { num_ctx: CTX() } }),
      signal: AbortSignal.timeout(120000) }).catch(() => {});
  } catch (_) {}
}

function _measure(model, d) {
  try {
    if (d && d.total_duration) {
      const ns = (n) => Math.round((+n || 0) / 1e6);
      _lastMetrics = { model, total: ns(d.total_duration), load: ns(d.load_duration),
        pTok: d.prompt_eval_count || 0, pMs: ns(d.prompt_eval_duration),
        rTok: d.eval_count || 0, rMs: ns(d.eval_duration), t: Date.now() };
    }
  } catch (_) {}
}

/**
 * Call Ollama for a JSON response.
 * @param {string} system
 * @param {string} text
 * @param {object} [opts]
 * @returns {Promise<object>}
 */
async function callJson(system, text, opts = {}) {
  if (isOff()) throw uerr(state.get('iaOffManual') ? 'IA desligada. Diga "ia ligar".' : 'IA descarregada (pouca VRAM). Volta quando liberar.');
  const sys = stripMarker(system);
  const models = [current(), ...[_large(), _light()].filter((x, i, a) => a.indexOf(x) === i && x !== current())];
  const { parseAIJson } = require('./claude-client');

  for (let i = 0; i < models.length; i++) {
    let res, data;
    try {
      res = await fetch(_url() + '/api/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: models[i], stream: false, format: 'json',
          keep_alive: _keep(), options: { temperature: 0, num_predict: 160, num_ctx: CTX() },
          messages: [{ role: 'system', content: sys }, { role: 'user', content: String(text).slice(0, 300) }] }),
        signal: AbortSignal.timeout(55000)
      });
      data = await res.json();
    } catch (e) {
      if (e && e.name === 'TimeoutError') throw uerr('Modelo local demorou demais. Tente de novo.');
      throw uerr('Não consegui falar com o Ollama. Abra o Ollama e tente de novo.');
    }
    if (!res.ok) {
      if (res.status === 404 && i < models.length - 1) continue;
      throw uerr((data && data.error) ? 'Ollama: ' + data.error : 'Ollama erro ' + res.status);
    }
    _measure(models[i], data);
    return parseAIJson(data && data.message && data.message.content);
  }
}

/**
 * Call Ollama for free-form text.
 */
async function callText(system, msgs, opts = {}) {
  if (isOff()) throw uerr('IA local desligada.');
  const sys = stripMarker(system);
  const res = await fetch(_url() + '/api/chat', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: current(), stream: false, keep_alive: _keep(),
      options: { temperature: 0.4, num_predict: opts.maxTokens || 400, num_ctx: CTX() },
      messages: [{ role: 'system', content: sys }].concat(
        (msgs || []).map(m => ({ role: m.role, content: typeof m.content === 'string' ? m.content : String(m.content) }))
      ) }),
    signal: AbortSignal.timeout(90000)
  });
  const j = await res.json();
  _measure(current(), j);
  return j && j.message && j.message.content;
}

/** Set mode */
function setMode(mode) { _mode = mode; }
function setOff(v) { _off = v; }
function getMetrics() { return _lastMetrics; }

module.exports = {
  callJson, callText, warmup, unload, vramUsed,
  current, isOff, setMode, setOff, getMetrics,
  large: _large, light: _light, url: _url
};
