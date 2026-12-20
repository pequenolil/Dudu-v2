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

function _models(tarefa) {
  const m = _model();
  const extra = config.get('ai.openrouter.reserveModels');
  return [...new Set(_daTarefa(tarefa).concat([m], Array.isArray(extra) ? extra : []).map(x => String(x || '').trim()).filter(Boolean))];
}

/* Modelo por tarefa: "ai.openrouter.tarefas" no config.json, ex.:
 *   { "acoes": "anthropic/claude-haiku-5.5", "conversa": "anthropic/claude-sonnet-5.5", "visao": "google/gemini-3.5-flash", "leve": "..." }
 * Cada valor pode ser um modelo ou uma lista (o primeiro que responder). Tarefa sem modelo usa o modelo normal. */
const TAREFAS = ['acoes', 'conversa', 'visao', 'leve', 'json'];
function _daTarefa(tarefa) {
  if (!tarefa) return [];
  const t = (config.get('ai.openrouter.tarefas') || {})[tarefa];
  return (Array.isArray(t) ? t : t ? [t] : []).map(x => String(x || '').trim()).filter(Boolean);
}
function modelosPorTarefa() {
  const o = {}; for (const t of TAREFAS) o[t] = _models(t)[0] || null; return o;
}

const _blocked = {};
const _isBlocked = (m) => Date.now() < (_blocked[m] || 0);

/* ---- Saldo (valores em dólar) ----
 * 1) Saldo da CONTA: GET /credits, que só aceita uma "management key" (crie em openrouter.ai > Settings > Management
 *    Keys e cole em "ai.openrouter.managementKey"; fica criptografada no config). saldo = total_credits - total_usage.
 * 2) Sem ela: GET /key com a chave normal. Se a chave tiver um limite de gasto (definido no painel do OpenRouter),
 *    limit_remaining é quanto ainda dá para gastar com ela. Sem limite: só o gasto acumulado (usage) é conhecido.
 * (Antes o valor era dividido por 100 e o /credits era chamado com a chave normal, que sempre recusa.) */
let _cred = null, _credAt = 0, _credBusy = false;
function _mgmtKey() { return String(config.get('ai.openrouter.managementKey', '') || '').trim(); }
async function _fetchCredits(forcar) {
  if (_credBusy) return;
  if (!forcar && _cred && Date.now() - _credAt < 90000) return;  // cache: 90s, mas só se já tinha dados
  _credBusy = true; _credAt = Date.now();
  try {
    const novo = {};
    const mk = _mgmtKey();
    if (mk) {
      const r = await fetch('https://openrouter.ai/api/v1/credits', { headers: { authorization: 'Bearer ' + mk }, signal: AbortSignal.timeout(8000) });
      if (r.ok) { const d = await r.json(); if (d && d.data) { novo.total = +d.data.total_credits || 0; novo.usoConta = +d.data.total_usage || 0; novo.fonte = 'conta'; } }
      else novo.erroGestao = r.status;
    }
    if (_key()) {
      const r2 = await fetch('https://openrouter.ai/api/v1/key', { headers: { authorization: 'Bearer ' + _key() }, signal: AbortSignal.timeout(8000) });
      if (r2.ok) {
        const d = await r2.json(), k = d && d.data;
        if (k) {
          novo.usoChave = +k.usage || 0; novo.usoHoje = +k.usage_daily || 0; novo.usoMes = +k.usage_monthly || 0;
          if (k.limit != null) { novo.limite = +k.limit; novo.limiteResta = k.limit_remaining != null ? +k.limit_remaining : null; }
          if (!novo.fonte && novo.limiteResta != null) novo.fonte = 'chave';
        }
      }
    }
    if (novo.fonte || novo.usoChave != null) _cred = novo;
  } catch (_) {} finally { _credBusy = false; }
}
const _usd = (v) => 'US$ ' + (+v || 0).toFixed(2).replace('.', ',');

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
  // opts.modelos força a lista (a galeria usa só os modelos grátis, nunca o pago configurado)
  const key = _key(), mods = Array.isArray(opts.modelos) && opts.modelos.length ? opts.modelos.map(String) : _models(opts.tarefa);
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

/* ---- Ferramentas (tool calling, formato OpenAI que o OpenRouter usa para qualquer modelo) ----
 * msgs neutras do cérebro: {role:'user',content} | {role:'assistant',content,calls:[{id,nome,args}]} | {role:'tool',id,nome,content}
 * tools: [{ nome, desc, params (JSON Schema) }]
 * Devolve { texto, chamadas:[{id,nome,args}], provedor:'openrouter', modelo }. */
function _sistemaComCache(system, mod) {
  const { withUniverse, MARCA_DIN } = require('./prompt-builder');
  const s = withUniverse(system), i = s.indexOf(MARCA_DIN);
  if (i < 0 || !/^anthropic\//.test(mod)) return stripMarker(system);
  // modelos da Anthropic: a parte fixa do prompt fica em cache (paga ~10% nas próximas chamadas)
  return [{ type: 'text', text: s.slice(0, i), cache_control: { type: 'ephemeral' } }, { type: 'text', text: s.slice(i + MARCA_DIN.length) || '.' }];
}
function _msgsOpenAI(msgs) {
  const out = [];
  for (const m of msgs || []) {
    if (m.role === 'tool') out.push({ role: 'tool', tool_call_id: m.id, content: String(m.content == null ? '' : m.content).slice(0, 6000) });
    else if (m.role === 'assistant') {
      const o = { role: 'assistant', content: m.content || (m.calls && m.calls.length ? null : '') };
      if (m.calls && m.calls.length) o.tool_calls = m.calls.map(c => ({ id: c.id, type: 'function', function: { name: c.nome, arguments: JSON.stringify(c.args || {}) } }));
      out.push(o);
    } else out.push({ role: 'user', content: typeof m.content === 'string' ? m.content : String(m.content || '') });
  }
  return out;
}
async function callTools(system, msgs, tools, opts = {}) {
  const key = _key(), mods = _models(opts.tarefa || 'acoes');
  if (!key || !mods.length) throw uerr('Coloque a openrouterKey e o openrouterModelo no config.json.');
  const ftools = (tools || []).map(t => ({ type: 'function', function: { name: t.nome, description: t.desc, parameters: t.params } }));
  let last = null;
  for (const mod of mods) {
    if (_isBlocked(mod)) continue;
    let res, data;
    try {
      res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key, 'X-Title': 'Du-Du' },
        body: JSON.stringify({ model: mod, messages: [{ role: 'system', content: _sistemaComCache(system, mod) }].concat(_msgsOpenAI(msgs)),
          tools: ftools, tool_choice: 'auto', max_tokens: opts.maxTokens || 500, temperature: 0.3 }),
        signal: AbortSignal.timeout(opts.timeout || 20000)
      });
      data = await res.json();
    } catch (e) {
      last = e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? uerr('O OpenRouter demorou demais (timeout).') : uerr('Sem conexão com o OpenRouter.');
      continue;
    }
    if (res.status === 401 || res.status === 403) throw uerr('openrouterKey não aceita.');
    if (res.status === 402) throw uerr('Sem crédito no OpenRouter.');
    if (!res.ok) {
      if (res.status === 429) _blocked[mod] = Date.now() + 60000;
      else if (res.status === 404) _blocked[mod] = Date.now() + 6 * 3600000;   // modelo sumiu ou não faz tool calling
      last = uerr('OpenRouter (' + mod + '): ' + String((data && data.error && (data.error.message || data.error)) || 'erro ' + res.status).slice(0, 140));
      continue;
    }
    _accountTokens(data && data.usage);
    const msg = data && data.choices && data.choices[0] && data.choices[0].message;
    if (!msg) { last = uerr('OpenRouter veio vazio (' + mod + ').'); continue; }
    const chamadas = (msg.tool_calls || []).map((tc, i) => {
      let args = {};
      try { args = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments || '{}') : (tc.function.arguments || {}); } catch (_) {}
      return { id: tc.id || ('or' + i), nome: tc.function && tc.function.name, args: args && typeof args === 'object' ? args : {} };
    }).filter(c => c.nome);
    const texto = String(msg.content || '').trim();
    if (!texto && !chamadas.length) { last = uerr('OpenRouter veio vazio (' + mod + ').'); continue; }
    return { texto, chamadas, provedor: 'openrouter', modelo: mod };
  }
  throw last || uerr('Todos os modelos do OpenRouter em pausa.');
}
function hasKey() { return !!_key() && _models().length > 0; }

function _provider() {
  // Detecta se OpenRouter está ativado (chave disponível)
  return hasKey() ? 'openrouter' : null;
}

/**
 * Saldo para a tela de Tokens e o "status ia". real=true quando o valor restante é conhecido.
 * @returns {{ real:boolean, remaining:number|null, total:number|null, percentage:number|null, fonte:'conta'|'chave'|null,
 *             gastoHoje:number|null, gastoMes:number|null, displayText:string, formatted:string|null, active:boolean }}
 */
function usageInfo() {
  _fetchCredits();
  const o = _cred, active = hasKey();
  if (!o) return { real: false, remaining: null, total: null, percentage: null, fonte: null, gastoHoje: null, gastoMes: null, displayText: 'saldo ainda não lido', formatted: null, active };
  let remaining = null, total = null;
  if (o.fonte === 'conta') { total = o.total; remaining = Math.max(0, o.total - o.usoConta); }
  else if (o.fonte === 'chave') { total = o.limite; remaining = Math.max(0, o.limiteResta); }
  const real = remaining != null;
  const pct = real && total > 0 ? Math.max(0, Math.min(100, Math.round((remaining / total) * 100))) : null;
  const gasto = o.usoMes != null ? ' · gasto no mês ' + _usd(o.usoMes) : '';
  const displayText = real
    ? _usd(remaining) + (o.fonte === 'chave' ? ' (limite da chave)' : '') + gasto
    : 'gasto total ' + _usd(o.usoChave) + gasto + (o.erroGestao ? ' · management key recusada (' + o.erroGestao + ')' : ' · para ver o saldo: management key ou limite na chave');
  return { real, remaining, total, percentage: pct, fonte: o.fonte || null, gastoHoje: o.usoHoje != null ? o.usoHoje : null, gastoMes: o.usoMes != null ? o.usoMes : null,
    displayText, formatted: real ? _usd(remaining) : null, active };
}

/** Saldo restante formatado ("US$ 7,00") ou null se não der para saber. Lê na hora (ignora o cache). */
async function getCredits() {
  await _fetchCredits(true);
  const u = usageInfo();
  return u.real ? u.formatted : null;
}

function temChave() { return !!_key(); }

module.exports = { call, callJson, callText, callTools, modelosPorTarefa, hasKey, temChave, usageInfo, getCredits, _provider, chave: _key };
