'use strict';
/**
 * @module ai/livre-client
 * @description IAs com plano grátis que falam o formato da OpenAI (chat/completions): Groq, Cerebras e NVIDIA.
 * O ai-router põe as que têm chave NA FRENTE da cadeia (config ai.livres, padrão ligado): a conversa, o cérebro
 * (ferramentas), os comentários de tela e o JSON tentam primeiro de graça; 429/cota/erro → o próximo da cadeia
 * (outra grátis, depois o provedor pago escolhido).
 *
 * Modelos: cada provedor tem uma lista de preferência (padrões abaixo, por expressão); na primeira chamada o
 * cliente lê o /models do provedor (guarda 6 h) e usa os da lista que existirem. ai.<prov>.modelos (lista de ids)
 * troca a preferência. Modelo que dá 404 fica de fora por 6 h; 429 por 1 min.
 *
 *   tem(prov) / call(prov, system, msgs, opts) / callJson / callText / callTools / temVisao(prov) / modelos(prov, tipo)
 *   PROVEDORES (ordem de uso)
 */
const config = require('../config-store');
const { stripMarker } = require('./prompt-builder');

const uerr = (msg) => Object.assign(new Error(msg), { user: true });

const P = {
  groq: {
    nome: 'Groq', base: 'https://api.groq.com/openai/v1',
    texto: [/^openai\/gpt-oss-120b$/, /^llama-3\.3-70b-versatile$/, /^openai\/gpt-oss-20b$/, /^llama-3\.1-8b-instant$/],
    ferramentas: [/^openai\/gpt-oss-120b$/, /^llama-3\.3-70b-versatile$/],
    visao: [/llama-4-scout/, /llama-4-maverick/],
    reserva: { texto: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile'], ferramentas: ['openai/gpt-oss-120b'], visao: ['meta-llama/llama-4-scout-17b-16e-instruct'] }
  },
  cerebras: {
    nome: 'Cerebras', base: 'https://api.cerebras.ai/v1',
    texto: [/^gpt-oss-120b$/, /qwen-3-235b/, /^llama-3\.3-70b$/],
    ferramentas: [/^gpt-oss-120b$/, /qwen-3-235b/],
    visao: [],
    reserva: { texto: ['gpt-oss-120b', 'llama-3.3-70b'], ferramentas: ['gpt-oss-120b'], visao: [] }
  },
  nvidia: {
    nome: 'NVIDIA', base: 'https://integrate.api.nvidia.com/v1',
    texto: [/mistral-small-4/, /kimi-k2/, /llama-3\.3-70b-instruct/, /qwen3-235b/],
    ferramentas: [/mistral-small-4/, /llama-3\.3-70b-instruct/, /kimi-k2/],
    visao: [/mistral-small-4/, /nemotron-nano-12b-v2-vl/, /llama-3\.2-11b-vision/],
    reserva: { texto: ['mistralai/mistral-small-4-119b-2603', 'meta/llama-3.3-70b-instruct'], ferramentas: ['mistralai/mistral-small-4-119b-2603', 'meta/llama-3.3-70b-instruct'], visao: ['mistralai/mistral-small-4-119b-2603', 'nvidia/nemotron-nano-12b-v2-vl'] }
  }
};
const PROVEDORES = ['groq', 'cerebras', 'nvidia'];

let _fetch = (...a) => fetch(...a);
const _blocked = {};                 // `${prov}|${modelo}` -> até quando
const _lista = {};                   // prov -> { t, ids:Set }
const _chave = (p) => String(config.get('ai.' + p + '.key', '') || '').trim();
const tem = (p) => !!P[p] && !!_chave(p);
const ligadas = () => config.get('ai.livres', true) !== false;

async function _ids(p) {
  const c = _lista[p];
  if (c && Date.now() - c.t < 6 * 3600000) return c.ids;
  try {
    const r = await _fetch(P[p].base + '/models', { headers: { authorization: 'Bearer ' + _chave(p) }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('models ' + r.status);
    const d = await r.json();
    const ids = new Set(((d && d.data) || []).map((m) => String(m.id || '')).filter(Boolean));
    if (!ids.size) throw new Error('lista vazia');
    _lista[p] = { t: Date.now(), ids };
    return ids;
  } catch (_) {
    _lista[p] = { t: Date.now() - 5.5 * 3600000, ids: null };   // tenta ler de novo em ~30 min
    return null;
  }
}

/** Modelos a tentar, em ordem, para um tipo ('texto' | 'ferramentas' | 'visao'). */
async function modelos(p, tipo) {
  const conf = config.get('ai.' + p + '.modelos', null);
  if (Array.isArray(conf) && conf.length && tipo !== 'visao') return conf.map(String);
  const prefs = P[p][tipo] || [];
  const ids = await _ids(p);
  let out;
  if (ids) {
    out = [];
    for (const re of prefs) for (const id of ids) if (re.test(id) && !out.includes(id)) { out.push(id); break; }
  } else out = (P[p].reserva[tipo] || []).slice();
  return out.filter((m) => !((_blocked[p + '|' + m] || 0) > Date.now()));
}
const temVisao = (p) => tem(p) && (P[p].visao || []).length > 0;

function _msgs(system, msgs, opts) {
  const out = [{ role: 'system', content: stripMarker(system) }];
  for (const m of msgs || []) {
    if (m.role === 'tool') out.push({ role: 'tool', tool_call_id: m.id, content: String(m.content == null ? '' : m.content).slice(0, 6000) });
    else if (m.role === 'assistant') {
      const o = { role: 'assistant', content: m.content || (m.calls && m.calls.length ? null : '') };
      if (m.calls && m.calls.length) o.tool_calls = m.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.nome, arguments: JSON.stringify(c.args || {}) } }));
      out.push(o);
    } else out.push({ role: 'user', content: typeof m.content === 'string' ? m.content : (m.content || []).map((b) => b.text || '').join('') });
  }
  if (opts.image && out.length > 1) {
    const u = out[out.length - 1];
    u.content = [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + opts.image } }, { type: 'text', text: String(u.content || '') }];
  }
  return out;
}

async function _pede(p, tipo, corpo, opts) {
  if (!tem(p)) throw uerr('Sem chave do ' + P[p].nome + '.');
  const mods = await modelos(p, tipo);
  if (!mods.length) throw uerr(P[p].nome + ': nenhum modelo disponível agora.');
  let last = null;
  for (const mod of mods) {
    let res, data;
    try {
      res = await _fetch(P[p].base + '/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + _chave(p) },
        body: JSON.stringify(Object.assign({ model: mod, stream: false }, corpo)),
        signal: AbortSignal.timeout(opts.timeout || 30000)
      });
      data = await res.json().catch(() => null);
    } catch (e) {
      last = e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? uerr(P[p].nome + ' demorou demais (timeout).') : uerr('Sem conexão com o ' + P[p].nome + '.');
      continue;
    }
    const em = String((data && ((data.error && (data.error.message || data.error)) || data.detail || data.message)) || '').slice(0, 160);
    if (res.status === 401 || res.status === 403) throw uerr('A chave do ' + P[p].nome + ' não foi aceita.');
    if (res.status === 429) { _blocked[p + '|' + mod] = Date.now() + 60000; last = uerr(P[p].nome + ': limite do plano grátis (429).'); continue; }
    if (res.status === 404 || (res.status === 400 && /model.*(not|does not|unknown)|not found|decommission/i.test(em))) {
      _blocked[p + '|' + mod] = Date.now() + 6 * 3600000; last = uerr(P[p].nome + ': modelo ' + mod + ' não existe mais.'); continue;
    }
    if (res.status === 400 && corpo.tools && /tool|function/i.test(em)) { _blocked[p + '|' + mod] = Date.now() + 6 * 3600000; last = uerr(P[p].nome + ' (' + mod + ') não usa ferramentas.'); continue; }
    if (!res.ok) { last = uerr(P[p].nome + ' (' + mod + '): ' + (em || 'erro ' + res.status)); continue; }
    const msg = data && data.choices && data.choices[0] && data.choices[0].message;
    if (!msg) { last = uerr(P[p].nome + ' veio vazio (' + mod + ').'); continue; }
    return { msg, modelo: mod };
  }
  throw last || uerr(P[p].nome + ': todos os modelos em pausa.');
}

async function call(p, system, msgs, opts = {}) {
  const tipo = opts.image ? 'visao' : 'texto';
  const max = opts.maxTokens || (opts.vision ? 220 : 1000);
  const corpo = { messages: _msgs(system, msgs, opts), max_tokens: max + 1500, temperature: opts.json ? 0.2 : 0.8 };
  if (opts.json && p !== 'nvidia') corpo.response_format = { type: 'json_object' };
  const { msg, modelo } = await _pede(p, tipo, corpo, opts);
  const t = String(msg.content || '').trim();
  if (!t) throw uerr(P[p].nome + ' veio vazio (' + modelo + ').');
  return t;
}
async function callJson(p, system, text, opts = {}) {
  const { parseAIJson } = require('./claude-client');
  return parseAIJson(await call(p, system, [{ role: 'user', content: String(text).slice(0, 4000) }], { ...opts, json: true }));
}
const callText = (p, system, msgs, opts = {}) => call(p, system, msgs, opts);

/** Ferramentas no formato neutro do cérebro (igual ao openrouter-client). */
async function callTools(p, system, msgs, tools, opts = {}) {
  const ftools = (tools || []).map((t) => ({ type: 'function', function: { name: t.nome, description: t.desc, parameters: t.params } }));
  const { msg, modelo } = await _pede(p, 'ferramentas', { messages: _msgs(system, msgs, {}), tools: ftools, tool_choice: 'auto', max_tokens: (opts.maxTokens || 500) + 1500, temperature: 0.3 }, opts);
  const chamadas = (msg.tool_calls || []).map((tc, i) => {
    let args = {};
    try { args = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments || '{}') : (tc.function.arguments || {}); } catch (_) {}
    return { id: tc.id || (p + i), nome: tc.function && tc.function.name, args: args && typeof args === 'object' ? args : {} };
  }).filter((c) => c.nome);
  const texto = String(msg.content || '').trim();
  if (!texto && !chamadas.length) throw uerr(P[p].nome + ' veio vazio (' + modelo + ').');
  return { texto, chamadas, provedor: p, modelo };
}

module.exports = { PROVEDORES, tem, ligadas, temVisao, modelos, call, callJson, callText, callTools, nome: (p) => (P[p] ? P[p].nome : p),
  _teste: { setFetch: (f) => { _fetch = f; }, reset: () => { for (const k of Object.keys(_blocked)) delete _blocked[k]; for (const k of Object.keys(_lista)) delete _lista[k]; } } };
