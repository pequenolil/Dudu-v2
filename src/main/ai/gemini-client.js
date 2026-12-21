'use strict';
/**
 * @module gemini-client
 * @description Google Gemini API client for Du-Du v2.
 * Supports multiple free-tier API keys with automatic rotation on 429,
 * reserve model fallback chain, daily usage counting per model,
 * model name resolution via API listing, and vision.
 */
const config = require('../config-store');
const state  = require('../state-store');
const { stripMarker } = require('./prompt-builder');

const uerr = (msg) => Object.assign(new Error(msg), { user: true });

/* ---- Key rotation ---- */

/**
 * Return array of Gemini keys. Supports a single string or an array in config.
 * @returns {string[]}
 */
function _keys() {
  const raw = config.get('ai.gemini.key', '');
  if (Array.isArray(raw)) return raw.map(k => String(k).trim()).filter(Boolean);
  return String(raw).split(',').map(k => k.trim()).filter(Boolean);
}

let _keyIdx = 0;
/** Pick the current key (round-robin on 429). */
function _currentKey() {
  const ks = _keys();
  if (!ks.length) return '';
  return ks[_keyIdx % ks.length];
}
/** Advance to the next key after a 429. */
function _rotateKey() {
  const ks = _keys();
  if (ks.length > 1) _keyIdx = (_keyIdx + 1) % ks.length;
}

/* ---- Model helpers ---- */

const _model = () => String(config.get('ai.gemini.model', 'gemini-3.5-flash-lite')).trim();
/* Modelo por tarefa ("ai.gemini.tarefas": { "acoes": "...", "conversa": "...", ... }); sem tarefa: o modelo normal */
function _modeloTarefa(tarefa) {
  const t = tarefa && (config.get('ai.gemini.tarefas') || {})[tarefa];
  const v = Array.isArray(t) ? t[0] : t;
  return v && String(v).trim() ? String(v).trim() : _model();
}
const _thinkLevel = () => {
  const n = String(config.get('ai.gemini.thinkingLevel', 'medium')).toLowerCase();
  return ['minimal', 'low', 'medium', 'high', 'xhigh'].includes(n) ? n : 'medium';
};
const GEM_RESERVES_DEFAULT = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];
function _reserves() {
  const r = config.get('ai.gemini.reserveModels');
  const l = Array.isArray(r) ? r : [config.get('ai.gemini.reserveModel')].concat(GEM_RESERVES_DEFAULT);
  return [...new Set(l.map(m => String(m || '').trim()).filter(Boolean))];
}
const _blocked = {};
const _isBlocked = (m) => Date.now() < (_blocked[m] || 0);
/* Cota do plano grátis: 429 "por dia" bloqueia o modelo até a meia-noite do Pacífico (quando a cota zera);
 * 429 por minuto só por 1 min. Modelo que já chegou no limite diário conhecido nem é tentado. */
function _meiaNoitePT() {
  const agora = new Date(), pt = new Date(agora.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const falta = (24 * 3600 - (pt.getHours() * 3600 + pt.getMinutes() * 60 + pt.getSeconds())) * 1000;
  return Date.now() + Math.max(60000, falta) + 60000;
}
function _bloqueia429(mod, data) {
  const m = JSON.stringify((data && data.error) || '');
  _blocked[mod] = /per ?day|perday|daily|RPD/i.test(m) ? _meiaNoitePT() : Date.now() + 60000;
}
function _usoHoje(m) { try { const u = state.get('gemUso'); return u && u.dia === _dayPT() ? (u.m && u.m[m]) || 0 : 0; } catch (_) { return 0; } }
function _semCota(m) { const lim = _limitFor(m); return lim > 0 && _usoHoje(m) >= lim; }
const LIMITE_MSG = 'Gemini: limite do plano grátis por hoje.';

let _modelList = null, _modelListTs = 0;
async function _resolve(mod, key) {
  try {
    if (!_modelList || Date.now() - _modelListTs > 6 * 3600000) {
      const out = []; let tok = '';
      for (let p = 0; p < 4; p++) {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200' + (tok ? '&pageToken=' + encodeURIComponent(tok) : ''), { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(8000) });
        const d = await r.json(); if (!r.ok) break;
        (d.models || []).forEach(m => { if ((m.supportedGenerationMethods || []).includes('generateContent')) out.push(String(m.name).replace(/^models\//, '')); });
        tok = d.nextPageToken; if (!tok) break;
      }
      _modelList = out; _modelListTs = Date.now() - (out.length ? 0 : 5.5 * 3600000);
    }
    if (_modelList && _modelList.length) {
      if (_modelList.includes(mod)) return mod;
      const alt = _modelList.filter(n => n.startsWith(mod + '-') && !/image|tts|live|audio|embed/.test(n)).sort();
      if (alt.length) return alt.find(n => /preview|latest/.test(n)) || alt[0];
    }
  } catch (_) { _modelList = _modelList || []; _modelListTs = Date.now() - 5.5 * 3600000; }
  return mod;
}

const GEM_LIMITS = [[/hydrogen/i, 20], [/3\.5.*lite/i, 500], [/3\.1.*lite/i, 500], [/2\.5.*lite/i, 20], [/3\.8|3\.6|gemini-3-flash/i, 20]];
function _limitFor(m) { const c = (config.get('ai.gemini.limits') || {})[m]; if (+c > 0) return +c; const x = GEM_LIMITS.find(p => p[0].test(m)); return x ? x[1] : 0; }
const _dayPT = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Los_Angeles' });
let _usT = null;
function _count(m) { try { let u = state.get('gemUso'); if (!u || u.dia !== _dayPT()) u = { dia: _dayPT(), m: {} }; u.m[m] = (u.m[m] || 0) + 1; state.set('gemUso', u); if (!_usT) _usT = setTimeout(() => { _usT = null; }, 20000); } catch (_) {} }

function _extract(d) { const c = d && d.candidates && d.candidates[0], p = c && c.content && c.content.parts; return p ? p.map(x => x.text || '').join('').trim() : ''; }

async function _tryModel(mod, key, sys, contents, gc0, retries, extra) {
  const gc = Object.assign({}, gc0);
  if (/2\.5/.test(mod)) gc.thinkingConfig = { thinkingBudget: 0 };
  else if (/gemini-4/.test(mod)) { gc.thinkingConfig = { thinkingLevel: _thinkLevel() }; gc.maxOutputTokens += 3000; }
  else gc.maxOutputTokens += 2000;
  let res, data;
  for (let i = 0; i < retries; i++) {
    try {
      res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(await _resolve(mod, key)) + ':generateContent', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(Object.assign({ systemInstruction: { parts: [{ text: sys }] }, contents, generationConfig: gc }, extra || {})),
        signal: AbortSignal.timeout(30000)
      });
      data = await res.json();
    } catch (_) { throw uerr('Sem conexão com o Gemini. Verifique a internet.'); }
    const m = (data && data.error && data.error.message) || '';
    // Modelo que não aceita mediaResolution (pedido da galeria para economizar tokens): repete sem ele
    if (res.status === 400 && gc.mediaResolution && /media_?resolution|unknown name|invalid json payload/i.test(m)) { delete gc.mediaResolution; i--; continue; }
    const busy = !res.ok && (res.status === 503 || res.status === 500 || res.status === 504 || /high demand|overloaded|unavailable|try again/i.test(m));
    if (!busy || i >= retries - 1) break;
    await new Promise(r => setTimeout(r, i === 0 ? 1200 : 3000));
  }
  return { res, data };
}

async function call(system, msgs, opts = {}) {
  const keys = _keys();
  if (!keys.length) throw uerr('Coloque a geminiKey no config.json (ai.gemini.key).');
  const sys = stripMarker(system);
  const contents = (msgs || []).map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: typeof m.content === 'string' ? m.content : (m.content || []).map(b => b.text || '').join('') }]
  }));
  if (opts.image && contents.length) contents[contents.length - 1].parts.unshift({ inlineData: { mimeType: 'image/jpeg', data: opts.image } });
  /* várias imagens no mesmo pedido (ajudante da Galeria): vão na ordem, antes do texto */
  if (Array.isArray(opts.images) && opts.images.length && contents.length) contents[contents.length - 1].parts.unshift(...opts.images.map((d) => ({ inlineData: { mimeType: 'image/jpeg', data: d } })));
  const modelo = _modeloTarefa(opts.tarefa);
  const base = { maxOutputTokens: opts.maxTokens || 1000, temperature: opts.json ? 0.2 : 0.9 };
  if (opts.json) base.responseMimeType = 'application/json';
  if ((opts.image || (Array.isArray(opts.images) && opts.images.length)) && /^MEDIA_RESOLUTION_(LOW|MEDIUM|HIGH)$/.test(String(opts.mediaResolution || ''))) base.mediaResolution = opts.mediaResolution;
  const reserves = _reserves().filter(r => r !== modelo);
  /* opts.modelos: lista fechada (o ajudante da Galeria usa só os Flash-Lite, para não gastar a cota dos outros) */
  const todos = Array.isArray(opts.modelos) && opts.modelos.length ? opts.modelos.map(String) : (opts.light ? reserves.concat([modelo]) : [modelo].concat(reserves));
  let ordem = todos.filter(m => !_isBlocked(m) && !_semCota(m));
  if (!ordem.length && Array.isArray(opts.modelos) && opts.modelos.length) throw uerr(LIMITE_MSG);
  if (!ordem.length) {
    if (todos.every(m => _semCota(m) || (_blocked[m] || 0) - Date.now() > 10 * 60000)) throw uerr(LIMITE_MSG);
    ordem = [modelo];
  }
  let res, data, txt = '', lastErr = null;
  for (let k = 0; k < ordem.length; k++) {
    const mod = ordem[k];
    for (let ki = 0; ki < Math.min(keys.length, 3); ki++) {
      const key = keys[(_keyIdx + ki) % keys.length];
      let r;
      try { r = await _tryModel(mod, key, sys, contents, base, ordem.length > 1 ? 1 : 3); }
      catch (e) { lastErr = e; continue; }
      res = r.res; data = r.data; lastErr = null;
      if (res.ok) { _count(mod); txt = _extract(data); if (txt) break; continue; }
      if (res.status === 401 || res.status === 403) break;
      if (res.status === 429) { if (ki >= Math.min(keys.length, 3) - 1) _bloqueia429(mod, data); _rotateKey(); continue; }
      if (res.status === 404) _blocked[mod] = Date.now() + 6 * 3600000;
      break;
    }
    if (txt) break;
  }
  if (!txt && lastErr && !res) throw lastErr;
  if (!txt && res && !res.ok) {
    const m = (data && data.error && data.error.message) || ('Erro ' + res.status);
    if (res.status === 429) throw uerr('Gemini: limite do plano grátis. Tente em instantes.');
    if (/API key/i.test(m)) throw uerr('A geminiKey não foi aceita pelo Google.');
    if (/high demand|overloaded/i.test(m) || res.status === 503) throw uerr('Gemini sobrecarregado. Tente de novo.');
    throw uerr('Gemini: ' + String(m).slice(0, 160));
  }
  if (!txt) throw uerr(data && data.promptFeedback && data.promptFeedback.blockReason ? 'Gemini recusou (filtro de segurança).' : 'Gemini veio vazio. Tente de novo.');
  return txt;
}

async function callJson(system, text, opts = {}) {
  const msgs = [{ role: 'user', content: String(text).slice(0, 4000) /* E6: antes 300, cortava pedidos longos sem avisar */ }];
  const { parseAIJson } = require('./claude-client');
  try { return parseAIJson(await call(system, msgs, { ...opts, json: true, light: true })); }
  catch (e) { if (e && e.user && /Não entendi|JSON|formato/i.test(e.message)) return parseAIJson(await call(system, msgs, { ...opts, json: true, light: true })); throw e; }
}
const callText = (system, msgs, opts = {}) => call(system, msgs, { ...opts, json: false });

/* ---- Ferramentas (function calling do Gemini, funciona no plano grátis) ----
 * As partes que o modelo devolve vão de volta exatamente como vieram (os modelos 3.x exigem a "thought signature"
 * junto com a chamada). Devolve { texto, chamadas:[{id,nome,args}], provedor:'gemini', modelo, bruto:{parts} }. */
function _contentsGemini(msgs) {
  const out = [];
  for (const m of msgs || []) {
    if (m.role === 'tool') {
      const parte = { functionResponse: { name: m.nome, response: { resultado: String(m.content == null ? '' : m.content).slice(0, 6000) } } };
      const ult = out[out.length - 1];
      if (ult && ult.role === 'user' && ult.parts.every(p => p.functionResponse)) ult.parts.push(parte);
      else out.push({ role: 'user', parts: [parte] });
    } else if (m.role === 'assistant') {
      if (m.bruto && m.provedor === 'gemini' && Array.isArray(m.bruto.parts)) out.push({ role: 'model', parts: m.bruto.parts });
      else {
        const parts = [];
        if (m.content) parts.push({ text: String(m.content) });
        for (const k of m.calls || []) parts.push({ functionCall: { name: k.nome, args: k.args || {} } });
        out.push({ role: 'model', parts: parts.length ? parts : [{ text: '.' }] });
      }
    } else out.push({ role: 'user', parts: [{ text: String(m.content || '') }] });
  }
  return out;
}
async function callTools(system, msgs, tools, opts = {}) {
  const keys = _keys();
  if (!keys.length) throw uerr('Coloque a geminiKey no config.json (ai.gemini.key).');
  const sys = stripMarker(system), contents = _contentsGemini(msgs);
  const extra = { tools: [{ functionDeclarations: (tools || []).map(t => ({ name: t.nome, description: t.desc, parameters: t.params })) }],
    toolConfig: { functionCallingConfig: { mode: 'AUTO' } } };
  const modelo = _modeloTarefa(opts.tarefa || 'acoes');
  const todos = [modelo].concat(_reserves().filter(r => r !== modelo));
  let ordem = todos.filter(m => !_isBlocked(m) && !_semCota(m));
  if (!ordem.length) {
    if (todos.every(m => _semCota(m) || (_blocked[m] || 0) - Date.now() > 10 * 60000)) throw uerr(LIMITE_MSG);
    ordem = [modelo];
  }
  ordem = ordem.slice(0, 3);   // no máximo 3 modelos por pedido: a barra não fica esperando a lista toda
  const base = { maxOutputTokens: opts.maxTokens || 500, temperature: 0.3 };
  let res = null, data = null, lastErr = null;
  for (const mod of ordem) {
    for (let ki = 0; ki < Math.min(keys.length, 3); ki++) {
      const key = keys[(_keyIdx + ki) % keys.length];
      let r;
      try { r = await _tryModel(mod, key, sys, contents, base, 1, extra); }
      catch (e) { lastErr = e; continue; }
      res = r.res; data = r.data; lastErr = null;
      if (res.ok) {
        _count(mod);
        const parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
        const chamadas = parts.filter(p => p.functionCall && p.functionCall.name)
          .map((p, i) => ({ id: p.functionCall.id || ('g' + i), nome: p.functionCall.name, args: p.functionCall.args && typeof p.functionCall.args === 'object' ? p.functionCall.args : {} }));
        const texto = parts.filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('').trim();
        if (texto || chamadas.length) return { texto, chamadas, provedor: 'gemini', modelo: mod, bruto: { parts } };
        break;   // veio vazio: tenta o próximo modelo
      }
      if (res.status === 401 || res.status === 403) break;
      if (res.status === 429) { if (ki >= Math.min(keys.length, 3) - 1) _bloqueia429(mod, data); _rotateKey(); continue; }
      if (res.status === 404) _blocked[mod] = Date.now() + 6 * 3600000;
      break;
    }
  }
  if (lastErr && !res) throw lastErr;
  if (res && !res.ok) {
    const m = (data && data.error && data.error.message) || ('Erro ' + res.status);
    if (res.status === 429) throw uerr('Gemini: limite do plano grátis. Tente em instantes.');
    if (/API key/i.test(m)) throw uerr('A geminiKey não foi aceita pelo Google.');
    throw uerr('Gemini: ' + String(m).slice(0, 160));
  }
  throw uerr('Gemini veio vazio. Tente de novo.');
}
function hasKey() { return _keys().length > 0; }

function usageCmd() {
  if (!hasKey()) return { msg: 'Sem geminiKey no config.json.' };
  const u = state.get('gemUso'), uso = (u && u.dia === _dayPT()) ? u.m || {} : {};
  const lista = [_model()].concat(_reserves().filter(x => x !== _model()));
  let resta = 0, linhas = [];
  for (const m of lista) { const lim = _limitFor(m), n = uso[m] || 0; if (lim) { resta += Math.max(0, lim - n); linhas.push(m.replace(/^gemini-/, '') + ': ' + n + '/' + lim); } else linhas.push(m.replace(/^gemini-/, '') + ': ' + n + ' (sem limite)'); }
  return { msg: 'Gemini grátis hoje:\n' + linhas.join('\n') + '\n~' + resta + ' pedidos restantes.' };
}

/* ---- Busca no Google (Grounding with Google Search) ----
 * Para perguntas que precisam de dado ATUAL (build do patch, augments do Mayhem...). Nem todo modelo
 * tem a busca no plano grátis: começa pelos que costumam ter (2.5 Flash-Lite / 2.5 Flash) e pula o
 * modelo que recusar a busca. "ai.gemini.searchModels" no config.json troca a ordem. */
const SEARCH_MODELS_DEFAULT = ['gemini-2.5-flash-lite', 'gemini-2.5-flash'];
const _blockedBusca = {};
function _searchModels() {
  const c = config.get('ai.gemini.searchModels');
  const l = Array.isArray(c) && c.length ? c : SEARCH_MODELS_DEFAULT.concat([_model()], _reserves());
  return [...new Set(l.map(m => String(m || '').trim()).filter(Boolean))];
}
function _fontes(data) {
  const c = data && data.candidates && data.candidates[0], g = c && c.groundingMetadata;
  if (!g) return { fontes: [], buscou: false };
  const fontes = [...new Set((g.groundingChunks || []).map(ch => ch && ch.web && (ch.web.title || ch.web.uri)).filter(Boolean).map(t => String(t).replace(/^https?:\/\/(www\.)?/, '').split('/')[0]))];
  return { fontes, buscou: fontes.length > 0 || !!(g.webSearchQueries && g.webSearchQueries.length) };
}

/**
 * Pergunta com busca no Google.
 * @returns {Promise<{ texto: string, fontes: string[], buscou: boolean, modelo: string }>}
 *   buscou=false: o modelo respondeu de memória (sem pesquisar) — o chamador decide se aceita.
 */
async function buscar(system, pergunta, opts = {}) {
  const keys = _keys();
  if (!keys.length) throw uerr('Para pesquisar eu uso o Gemini: coloque uma chave do Gemini nas Configurações.');
  const sys = stripMarker(system);
  const contents = [{ role: 'user', parts: [{ text: String(pergunta || '').slice(0, 2000) }] }];
  const base = { maxOutputTokens: opts.maxTokens || 400, temperature: 0.3 };
  const ordem = _searchModels().filter(m => Date.now() >= (_blockedBusca[m] || 0));
  let ultimo = '';
  for (const mod of ordem) {
    for (let ki = 0; ki < Math.min(keys.length, 3); ki++) {
      const key = keys[(_keyIdx + ki) % keys.length];
      let r;
      try { r = await _tryModel(mod, key, sys, contents, base, 1, { tools: [{ google_search: {} }] }); }
      catch (e) { ultimo = e.message; break; }
      const { res, data } = r;
      if (res.ok) {
        _count(mod);
        const texto = _extract(data);
        if (texto) return Object.assign({ texto, modelo: mod }, _fontes(data));
        break;
      }
      const m = (data && data.error && data.error.message) || ('Erro ' + res.status);
      ultimo = m;
      if (res.status === 401 || res.status === 403) break;
      if (res.status === 429) { _rotateKey(); if (ki >= Math.min(keys.length, 3) - 1) _blockedBusca[mod] = Date.now() + 10 * 60000; continue; }
      _blockedBusca[mod] = Date.now() + (res.status === 404 || /not supported|grounding|search/i.test(m) ? 6 * 3600000 : 60000);
      break;
    }
  }
  throw uerr('Não consegui pesquisar agora' + (/quota|limit|exceeded|429/i.test(ultimo) ? ' (limite da busca do Gemini).' : '.'));
}

/** Uso de hoje e limite diário conhecido de um modelo (dia do Pacífico, quando o Google zera a cota). */
function cotaHoje(m) { return { uso: _usoHoje(m), limite: _limitFor(m), bloqueadoAte: _isBlocked(m) ? _blocked[m] : 0 }; }

module.exports = { call, callJson, callText, callTools, hasKey, usageCmd, buscar, cotaHoje };
