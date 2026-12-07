'use strict';
/**
 * @module openrouter-client
 * @description OpenRouter API client for Du-Du v2.
 * OpenAI-compatible endpoint. Supports multiple model fallback, credit checking,
 * vision, token accounting via state-store.
 */
const config = require('../config-store');
const state  = require('../state-store');
const { stripMarker, withUniverse } = require('./prompt-builder');

const uerr = (msg) => Object.assign(new Error(msg), { user: true });

function _key() {
  // Prioridade: ai.openrouter.key > ai.key (se for sk-or-*) > ''
  let k = String(config.get('ai.openrouter.key', '')).trim();
  if (k) return k;
  // Fallback: se ai.key é sk-or-* (OpenRouter), usar
  const aiKey = String(config.get('ai.key', '')).trim();
  if (aiKey && aiKey.startsWith('sk-or-')) return aiKey;
  return '';
}

function _model() {
  // Prioridade: ai.openrouter.model > ai.openrouter.reserveModels > padrão Claude Haiku 5.5
  const m = config.get('ai.openrouter.model', '');
  if (m && String(m).trim()) return String(m).trim();
  const extra = config.get('ai.openrouter.reserveModels');
  if (Array.isArray(extra) && extra.length) {
    for (const e of extra) {
      const s = String(e || '').trim();
      if (s) return s;
    }
  }
  return 'anthropic/claude-haiku-5.5';  // padrão
}

function _models() {
  const m = _model();
  const extra = config.get('ai.openrouter.reserveModels');
  return [...new Set([m].concat(Array.isArray(extra) ? extra : []).map(x => String(x || '').trim()).filter(Boolean))];
}

const _blocked = {};
const _isBlocked = (m) => Date.now() < (_blocked[m] || 0);

/* ---- Credits ---- */
let _cred = null, _credAt = 0, _credBusy = false;
async function _fetchCredits() {
  if (_credBusy) return;
  if (_cred && Date.now() - _credAt < 90000) return;  // cache: 90s, mas só se já tinha dados
  _credBusy = true; _credAt = Date.now();
  const h = { authorization: 'Bearer ' + _key() };
  try {
    const r = await fetch('https://openrouter.ai/api/v1/credits', { headers: h, signal: AbortSignal.timeout(8000) });
    if (r.ok) { const d = await r.json(); if (d && d.data) { _cred = { total: +d.data.total_credits || 0, uso: +d.data.total_usage || 0, real: true }; return; } }
    const r2 = await fetch('https://openrouter.ai/api/v1/key', { headers: h, signal: AbortSignal.timeout(8000) });
    if (r2.ok) { const d = await r2.json(); if (d && d.data) _cred = { uso: +d.data.usage || 0, lim: d.data.limit_remaining != null ? +d.data.limit_remaining : null, real: false }; }
  } catch (_) {} finally { _credBusy = false; }
}

function _accountTokens(usage) {
  try {
    if (!usage) return;
    const mes = new Date().toISOString().slice(0, 7);
    let c = state.get('claudeUso');
    if (!c || c.mes !== mes) c = { mes, ent: 0, sai: 0, n: 0 };
    c.ent += +usage.prompt_tokens || 0;
    c.sai += +usage.completion_tokens || 0;
    c.n++;
    state.set('claudeUso', c);
    _credAt = 0; // force credit refresh
  } catch (_) {}
}

/**
 * Call OpenRouter with model fallback.
 * @param {string} system
 * @param {Array<{role: string, content: string}>} msgs
 * @param {object} [opts]
 * @returns {Promise<string>}
 */
async function call(system, msgs, opts = {}) {
  const key = _key(), mods = _models();
  if (!key || !mods.length) throw uerr('Coloque a openrouterKey e o openrouterModelo no config.json.');
  const sys = stripMarker(system);
  const messages = [{ role: 'system', content: sys }].concat(
    (msgs || []).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user',
      content: typeof m.content === 'string' ? m.content : (m.content || []).map(b => b.text || '').join('') }))
  );
  if (opts.image && messages.length > 1) {
    const u = messages[messages.length - 1];
    u.content = [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + opts.image } }, { type: 'text', text: u.content }];
  }
  let last = null;
  for (const mod of mods) {
    if (_isBlocked(mod)) continue;
    let res, data;
    try {
      const maxTokens = opts.maxTokens || (opts.vision ? 220 : 1000);
      res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key, 'X-Title': 'Du-Du' },
        body: JSON.stringify({ model: mod, messages, max_tokens: maxTokens + 1500, temperature: opts.json ? 0.2 : 0.9 }),
        signal: AbortSignal.timeout(40000)
      });
      data = await res.json();
    } catch (_) { last = uerr('Sem conexão com o OpenRouter.'); continue; }
    if (res.status === 401 || res.status === 403) throw uerr('openrouterKey não aceita.');
    if (res.status === 402) throw uerr('Sem crédito no OpenRouter.');
    if (!res.ok) {
      if (res.status === 429) _blocked[mod] = Date.now() + 60000;
      else if (res.status === 404) _blocked[mod] = Date.now() + 6 * 3600000;
      last = uerr('OpenRouter (' + mod + '): ' + String((data && data.error && (data.error.message || data.error)) || 'erro ' + res.status).slice(0, 140));
      continue;
    }
    _accountTokens(data && data.usage);
    const t = String(data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content || '').trim();
    if (t) return t;
    last = uerr('OpenRouter veio vazio (' + mod + ').');
  }
  throw last || uerr('Todos os modelos do OpenRouter em pausa.');
}

async function callJson(system, text, opts = {}) {
  const { parseAIJson } = require('./claude-client');
  return parseAIJson(await call(system, [{ role: 'user', content: String(text).slice(0, 4000) /* E6: antes 300, cortava pedidos longos sem avisar */ }], { ...opts, json: true }));
}
const callText = (system, msgs, opts = {}) => call(system, msgs, opts);
function hasKey() { return !!_key() && _models().length > 0; }

function _provider() {
  // Detecta se OpenRouter está ativado (chave disponível)
  return hasKey() ? 'openrouter' : null;
}

function usageInfo() {
  _fetchCredits();
  const o = _cred;
  if (!o) return { remaining: null, percentage: 100, real: false, active: hasKey(), displayText: 'OR • Auto (100%)' };
  if (o.real) {
    const remaining = Math.max(0, o.total - o.uso);
    // Formato: "OR • Auto (100%)" quando crédito disponível, senão saldo em dólar
    const pct = remaining > 0 ? Math.round((remaining / o.total) * 100) : 0;
    const displayText = pct >= 100 ? 'OR • Auto (100%)' : '$' + (remaining / 100).toFixed(2);
    return { remaining, total: o.total, percentage: pct, real: true, displayText };
  }
  // Fallback: exibe OR • Auto (100%) se não conseguir dados reais
  return { remaining: o.lim, percentage: o.lim ? Math.round((o.lim / (o.lim + o.uso)) * 100) : 100, real: false, active: hasKey(), displayText: 'OR • Auto (100%)' };
}

/**
 * Get exact credit balance: total_credits - total_usage, formatado em "$X.XX"
 * @returns {Promise<string|null>} Saldo em dólar (ex: "$5.25") ou null se indisponível
 */
async function getCredits() {
  await _fetchCredits();
  const o = _cred;
  if (!o || !o.real) return null;
  const remaining = Math.max(0, o.total - o.uso);
  return '$' + (remaining / 100).toFixed(2);  // Converte para formato monetário
}

module.exports = { call, callJson, callText, hasKey, usageInfo, getCredits, _provider };
