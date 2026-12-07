'use strict';
/**
 * @module claude-client
 * @description Anthropic Claude API client for Du-Du v2.
 * Prompt Caching via MARCA_DIN, universo-dudu injection, token accounting,
 * budget tracking, API-disabled guard, vision support, pre-warming.
 */
const config = require('../config-store');
const state  = require('../state-store');
const { cacheBlocks, stripMarker } = require('./prompt-builder');

const uerr = (msg) => Object.assign(new Error(msg), { user: true });

function parseAIJson(raw) {
  const s = String(raw || '').replace(/```json|```/g, '').trim();
  try { return JSON.parse(s); } catch (_) {}
  const i = s.indexOf('{'), j = s.lastIndexOf('}');
  if (i >= 0 && j > i) { try { return JSON.parse(s.slice(i, j + 1)); } catch (_) {} }
  throw uerr('Não consegui interpretar o pedido. Tente reformular.');
}

/* ---- API block guard ---- */
let _apiBlockUntil = 0;
const API_BLOCK_MSG = 'A conta da API da Claude está desativada. Peça revisão em console.anthropic.com/appeal.';
function _guard() { if (Date.now() < _apiBlockUntil) throw uerr(API_BLOCK_MSG); }
function _apiErr(res, data) {
  const m = (data && data.error && data.error.message) || ('Erro ' + res.status);
  if (/organization has been disabled/i.test(m)) { _apiBlockUntil = Date.now() + 30 * 60000; return API_BLOCK_MSG; }
  return m;
}

/* ---- Token accounting ----
 * E6: tabela de preços (US$ por milhão de tokens: entrada, saída, fração do preço de entrada na leitura de cache,
 * multiplicador acima de 100K tokens de prompt). Fonte: platform.claude.com/docs/en/about-claude/pricing (dez/2026).
 * Escrita de cache (5 min) = 1,25x a entrada em todos. O modelo casa pelo prefixo (aceita IDs com data). */
const PRICES = [
  ['claude-haiku-5-5',  [0.10, 0.50, 0.10, 5]],
  ['claude-sonnet-5-5', [2,    10,   0.05, 1]],
  ['claude-opus-5-5',   [4,    20,   0.05, 1]],
  ['claude-fable-5-2',  [8,    40,   0.025, 1]],
  ['claude-sonnet-5',   [2,    10,   0.10, 1]],
  ['claude-opus-5',     [5,    25,   0.10, 1]],
  ['claude-opus-4-7',   [5,    25,   0.10, 1]],
  ['claude-opus-4-5',   [5,    25,   0.10, 1]],
  ['claude-sonnet-4-6', [3,    15,   0.10, 1]],
  ['claude-sonnet-4-5', [3,    15,   0.10, 1]],
  ['claude-haiku-4-5',  [1,    5,    0.10, 1]]
];
const _model = () => String(config.get('ai.claude.model', 'claude-haiku-5-5'));
/** @returns {[number, number, number, number]|null} [entrada, saída, fraçãoCache, multLongo] */
function _price() {
  const p = config.get('ai.claude.price');
  if (Array.isArray(p) && p.length >= 2 && +p[0] >= 0) return [+p[0], +p[1], p[2] != null ? +p[2] : 0.10, p[3] != null ? +p[3] : 1];
  const m = _model();
  const hit = PRICES.find(([k]) => m === k || m.startsWith(k + '-'));
  return hit ? hit[1] : null;
}
function _ensureMonth() {
  const mes = new Date().toISOString().slice(0, 7);
  const cur = state.get('claudeUso');
  if (!cur || cur.mes !== mes) state.set('claudeUso', { mes, ent: 0, sai: 0, n: 0, cacheLidos: 0, cacheCriados: 0 });
  return state.get('claudeUso');
}
function _ensureBudget() {
  const cur = state.get('claudeSaldo');
  if (!cur || !cur.orc) state.set('claudeSaldo', { orc: config.get('ai.claude.budget', 5), custo: 0, desde: new Date().toISOString().slice(0, 10) });
  return state.get('claudeSaldo');
}
function _account(usage) {
  if (!usage) return;
  const c = _ensureMonth(), s = _ensureBudget(), pr = _price();
  const ent = +usage.input_tokens || 0, cw = +usage.cache_creation_input_tokens || 0;
  const cr = +usage.cache_read_input_tokens || 0, sai = +usage.output_tokens || 0;
  c.ent += ent + cw + cr; c.sai += sai; c.n++;
  // E3: o cache de prompt está funcionando? (cache_read_input_tokens > 0 = economizou)
  c.cacheLidos = (c.cacheLidos || 0) + cr; c.cacheCriados = (c.cacheCriados || 0) + cw;
  state.set('claudeUso', c);
  if (pr) {
    const f = (ent + cw + cr) > 100000 ? (pr[3] || 1) : 1;   // Haiku 5.5: preço 5x acima de 100K tokens de prompt
    s.custo += f * (ent * pr[0] + cw * pr[0] * 1.25 + cr * pr[0] * (pr[2] != null ? pr[2] : 0.1) + sai * pr[1]) / 1e6;
    state.set('claudeSaldo', s);
  }
}
function _headers(key) {
  return { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' };
}
function _key() {
  const k = config.get('ai.claude.key');
  if (!k) throw uerr('Coloque sua anthropicKey no config.json (ai.claude.key).');
  return k;
}

/* ---- Core API calls ----
 * E6: erros diferenciados (todos continuam "de serviço" para o ai-router passar ao próximo provedor):
 *   timeout  -> "A Claude demorou demais para responder (timeout)."
 *   rede     -> "Sem conexão com a IA. Verifique a internet."
 *   HTTP     -> "Erro <status>: <mensagem da API>"  (e.status = código)
 *   JSON     -> "Resposta inválida da Claude (não veio em JSON)."
 */
const JSON_MAX_CHARS = 4000;   // antes cortava em 300 sem avisar

async function _post(body, timeout) {
  _guard();
  const key = _key();
  let res;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: _headers(key), body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout)
    });
  } catch (e) {
    if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw Object.assign(uerr('A Claude demorou demais para responder (timeout).'), { kind: 'timeout' });
    throw Object.assign(uerr('Sem conexão com a IA. Verifique a internet.'), { kind: 'rede' });
  }
  let data = null;
  try { data = await res.json(); }
  catch (_) {
    if (!res.ok) throw Object.assign(uerr('Erro ' + res.status + ' da API da Claude.'), { kind: 'http', status: res.status });
    throw Object.assign(uerr('Resposta inválida da Claude (não veio em JSON).'), { kind: 'json' });
  }
  if (!res.ok) {
    const m = _apiErr(res, data);
    throw Object.assign(uerr(m === API_BLOCK_MSG ? m : 'Erro ' + res.status + ': ' + m), { kind: 'http', status: res.status });
  }
  try { _account(data.usage); } catch (_) {}
  return (data.content || []).map(c => c.text || '').join('').trim();
}

async function callJson(system, text, opts = {}) {
  let t = String(text);
  if (t.length > JSON_MAX_CHARS) {
    console.warn('[claude] callJson: texto com ' + t.length + ' caracteres cortado em ' + JSON_MAX_CHARS + '.');
    t = t.slice(0, JSON_MAX_CHARS);
  }
  const raw = await _post({ model: _model(), max_tokens: opts.maxTokens || 1000,
    system: cacheBlocks(system), messages: [{ role: 'user', content: t }] }, opts.timeout || 30000);
  return parseAIJson(raw);
}

async function callText(system, msgs, opts = {}) {
  return _post({ model: _model(), max_tokens: opts.maxTokens || 1000,
    system: cacheBlocks(system), messages: msgs }, opts.timeout || 30000);
}

async function callVision(system, text, base64Jpeg, opts = {}) {
  // E3: visão manda o prompt sem o marcador <<DIN>> (antes ia o texto "<<DIN>>" literal para a API)
  return _post({ model: _model(), max_tokens: opts.maxTokens || 1500,
    system: stripMarker(system),
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64Jpeg } },
      { type: 'text', text: String(text).slice(0, 6000) }
    ] }] }, opts.timeout || 40000);
}

let _pcT = 0;
function preconnect() {
  try {
    if (!config.get('ai.claude.key') || Date.now() - _pcT < 20000) return;
    _pcT = Date.now();
    fetch('https://api.anthropic.com/', { method: 'HEAD', signal: AbortSignal.timeout(4000) }).catch(() => {});
  } catch (_) {}
}

/* ---- Info helpers ---- */

function usageInfo() {
  const active = !!config.get('ai.claude.key') && config.get('ai.provider') !== 'ollama';
  const c = _ensureMonth(), s = _ensureBudget(), pr = _price();
  const orc = +s.orc > 0 ? +s.orc : config.get('ai.claude.budget', 5);
  const resta = pr ? Math.max(0, orc - s.custo) : null;
  const pct = pr ? Math.max(0, Math.min(100, Math.round((resta / orc) * 100))) : null;
  return { active, ent: c.ent, sai: c.sai, n: c.n, total: c.ent + c.sai,
    cacheLidos: c.cacheLidos || 0, cacheCriados: c.cacheCriados || 0,
    cost: pr ? s.custo : null, budget: orc, remaining: resta, pct,
    since: s.desde, model: _model() };
}
function setBudget(p) {
  const s = _ensureBudget();
  if (p.reset) { s.custo = 0; s.desde = new Date().toISOString().slice(0, 10); state.set('claudeSaldo', s);
    return 'Zerei a contagem. Saldo: US$ ' + (+s.orc || 5).toFixed(2).replace('.', ',') + '.'; }
  if (!(p.valor > 0 && p.valor <= 10000)) return 'Quanto você tem de saldo? Diga "saldo da claude 5".';
  s.orc = p.valor; s.custo = 0; s.desde = new Date().toISOString().slice(0, 10); state.set('claudeSaldo', s);
  return 'Anotado: saldo de US$ ' + p.valor.toFixed(2).replace('.', ',') + ' na Claude.';
}
function isBlocked() { return Date.now() < _apiBlockUntil; }
function clearBlock() { _apiBlockUntil = 0; }
function isServiceError(e) {
  return !!(e && e.user && (e.kind === 'timeout' || e.kind === 'rede' || e.kind === 'json' || (e.kind === 'http' && e.status !== 400) ||
    /Sem conexão|desativada|Erro \d|overloaded|credit|billing|balance|rate|limit|timeout/i.test(String(e.message))));
}

module.exports = {
  callJson, callText, callVision, preconnect,
  usageInfo, setBudget, isBlocked, clearBlock, isServiceError, parseAIJson
};
