'use strict';
/**
 * @module eagle-bridge
 * @description Conversa com o Eagle (eagle.cool) pela API local dele (http://localhost:41595).
 *
 * A API só existe com o Eagle aberto. Sem ele, tudo devolve { ok: false } rápido (timeout curto),
 * e status() diz online: false — nunca trava a galeria.
 *
 * Versões novas do Eagle podem exigir um token: ele vem em /api/application/info
 * (preferences.developer.apiToken). Se vier, vai em toda chamada como ?token=.
 *
 *   status()                       -> { online, versao, biblioteca }
 *   listar({ limit, offset, orderBy, keyword, tags, folders, ext })  -> { ok, itens }
 *   info(id)                       -> { ok, item }
 *   atualizar(id, { tags, annotation, url, star })                   -> { ok, item }
 *   adicionarCaminhos(itens, folderId)   itens: [{ path, name, website, annotation, tags }]
 *   adicionarUrls(itens, folderId)       itens: [{ url, name, website, annotation, tags, headers }]
 *   pastas()                       -> { ok, pastas }  (árvore achatada: { id, nome, caminho, n })
 *   arquivos(eid, nome, ext)       -> { original, miniatura }  (caminhos dentro da biblioteca, se existirem)
 */
const fs = require('fs');
const path = require('path');

const BASE = 'http://localhost:41595';
let _token = null, _tokenT = 0;
let _biblioteca = null, _bibT = 0;
let _offlineAte = 0;               // depois de uma falha de conexão, não insiste por 5 s

const _porta = () => {
  try { const p = require('../config-store').get('eagle.url', ''); if (p && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(p)) return p; } catch (_) {}
  return BASE;
};

async function _http(metodo, rota, { query, body, timeout = 4000, semToken = false } = {}) {
  if (Date.now() < _offlineAte) return { ok: false, offline: true, msg: 'O Eagle está fechado.' };
  const u = new URL(_porta() + rota);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
  if (!semToken) { const t = await _pegaToken(); if (t) u.searchParams.set('token', t); }
  let res;
  try {
    res = await fetch(u, {
      method: metodo,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout)
    });
  } catch (e) {
    _offlineAte = Date.now() + 5000;
    return { ok: false, offline: true, msg: 'O Eagle está fechado (abra o Eagle para o Du-Du conversar com ele).' };
  }
  let j = null;
  try { j = await res.json(); } catch (_) {}
  if (res.status === 401 || res.status === 403 || (j && /token/i.test(String(j.message || j.data || '')) && j.status !== 'success')) {
    _token = null; _tokenT = 0;
    return { ok: false, msg: 'O Eagle recusou a conexão (token). Abra o Eagle e tente de novo.' };
  }
  if (!res.ok || !j || j.status !== 'success') return { ok: false, msg: 'O Eagle respondeu com erro' + (j && j.message ? ': ' + String(j.message).slice(0, 120) : ' ' + res.status) + '.' };
  return { ok: true, data: j.data };
}

async function _pegaToken() {
  if (_token !== null && Date.now() - _tokenT < 10 * 60000) return _token;
  const r = await _http('GET', '/api/application/info', { semToken: true, timeout: 2500 });
  if (!r.ok) return null;
  const d = r.data || {};
  _token = (d.preferences && d.preferences.developer && d.preferences.developer.apiToken) || '';
  _tokenT = Date.now();
  return _token;
}

async function status() {
  const r = await _http('GET', '/api/application/info', { semToken: true, timeout: 2500 });
  if (!r.ok) return { online: false, msg: r.msg };
  const d = r.data || {};
  if (d.preferences && d.preferences.developer && d.preferences.developer.apiToken) { _token = d.preferences.developer.apiToken; _tokenT = Date.now(); }
  const bib = await biblioteca();
  return { online: true, versao: String(d.version || '') + (d.buildVersion ? ' build ' + d.buildVersion : ''), biblioteca: bib };
}

async function biblioteca() {
  if (_biblioteca && Date.now() - _bibT < 60000) return _biblioteca;
  const r = await _http('GET', '/api/library/info');
  if (!r.ok) return _biblioteca;
  const lib = (r.data && r.data.library) || {};
  _biblioteca = lib.path ? { caminho: String(lib.path), nome: String(lib.name || path.basename(String(lib.path)).replace(/\.library$/i, '')) } : null;
  _bibT = Date.now();
  return _biblioteca;
}

async function listar(o = {}) {
  const r = await _http('GET', '/api/item/list', {
    query: {
      limit: Math.max(1, Math.min(1000, o.limit || 200)), offset: Math.max(0, o.offset || 0), orderBy: o.orderBy,
      keyword: o.keyword, ext: o.ext,
      tags: Array.isArray(o.tags) ? o.tags.join(',') : o.tags,
      folders: Array.isArray(o.folders) ? o.folders.join(',') : o.folders
    },
    timeout: 15000
  });
  return r.ok ? { ok: true, itens: Array.isArray(r.data) ? r.data : [] } : r;
}

async function info(id) {
  const r = await _http('GET', '/api/item/info', { query: { id } });
  return r.ok ? { ok: true, item: r.data } : r;
}

async function atualizar(id, campos = {}) {
  const body = { id: String(id) };
  if (Array.isArray(campos.tags)) body.tags = campos.tags.map(String).filter(Boolean);
  if (typeof campos.annotation === 'string') body.annotation = campos.annotation;
  if (typeof campos.url === 'string') body.url = campos.url;
  if (Number.isFinite(campos.star)) body.star = Math.max(0, Math.min(5, Math.round(campos.star)));
  const r = await _http('POST', '/api/item/update', { body });
  return r.ok ? { ok: true, item: r.data } : r;
}

function _limpaItem(i, campoOrigem) {
  const o = { [campoOrigem]: String(i[campoOrigem]), name: String(i.name || path.parse(String(i[campoOrigem])).name).slice(0, 200) };
  if (i.website) o.website = String(i.website);
  if (i.annotation) o.annotation = String(i.annotation).slice(0, 2000);
  if (Array.isArray(i.tags) && i.tags.length) o.tags = i.tags.map(String).filter(Boolean).slice(0, 60);
  if (i.headers && typeof i.headers === 'object') o.headers = i.headers;
  return o;
}

async function adicionarCaminhos(itens, folderId) {
  const lista = (itens || []).filter((i) => i && i.path).map((i) => _limpaItem(i, 'path'));
  if (!lista.length) return { ok: false, msg: 'Nada para mandar.' };
  const body = { items: lista };
  if (folderId) body.folderId = String(folderId);
  const r = await _http('POST', '/api/item/addFromPaths', { body, timeout: 30000 });
  return r.ok ? { ok: true, n: lista.length } : r;
}

async function adicionarUrls(itens, folderId) {
  const lista = (itens || []).filter((i) => i && /^https?:\/\//i.test(String(i.url || ''))).map((i) => _limpaItem(i, 'url'));
  if (!lista.length) return { ok: false, msg: 'Nenhum link válido.' };
  const body = { items: lista };
  if (folderId) body.folderId = String(folderId);
  const r = await _http('POST', '/api/item/addFromURLs', { body, timeout: 30000 });
  return r.ok ? { ok: true, n: lista.length } : r;
}

async function pastas() {
  const r = await _http('GET', '/api/folder/list');
  if (!r.ok) return r;
  const out = [];
  const anda = (lista, pai, paiId, nivel) => {
    for (const f of lista || []) {
      if (!f || !f.id) continue;
      const caminho = pai ? pai + ' / ' + f.name : String(f.name || '');
      out.push({ id: f.id, nome: String(f.name || ''), caminho, n: f.imageCount || 0, pai: paiId || null, nivel });
      if (Array.isArray(f.children) && f.children.length && typeof f.children[0] === 'object') anda(f.children, caminho, f.id, nivel + 1);
    }
  };
  anda(Array.isArray(r.data) ? r.data : [], '', null, 0);
  return { ok: true, pastas: out };
}

async function criarPasta(nome, paiId) {
  const body = { folderName: String(nome || '').slice(0, 120) };
  if (paiId) body.parent = String(paiId);
  const r = await _http('POST', '/api/folder/create', { body });
  return r.ok ? { ok: true, pasta: r.data } : r;
}

/**
 * Caminhos dos arquivos de um item na biblioteca: <biblioteca>/images/<id>.info/<nome>.<ext>
 * e a miniatura <nome>_thumbnail.png. Procura na pasta do item em vez de adivinhar o nome exato.
 */
function arquivos(bib, eid, nome, ext) {
  if (!bib || !bib.caminho || !/^[A-Z0-9]+$/i.test(String(eid || ''))) return { original: null, miniatura: null };
  const pasta = path.join(bib.caminho, 'images', eid + '.info');
  let lista = [];
  try { lista = fs.readdirSync(pasta); } catch (_) { return { original: null, miniatura: null }; }
  const e = String(ext || '').toLowerCase();
  const miniatura = lista.find((f) => /_thumbnail\.png$/i.test(f)) || null;
  let original = lista.find((f) => f.toLowerCase() === (String(nome || '') + '.' + e).toLowerCase())
    || lista.find((f) => e && f.toLowerCase().endsWith('.' + e) && !/_thumbnail\./i.test(f))
    || null;
  return { original: original ? path.join(pasta, original) : null, miniatura: miniatura ? path.join(pasta, miniatura) : null };
}

function abrirNoEagle(eid) {
  if (!/^[A-Z0-9]+$/i.test(String(eid || ''))) return false;
  try { require('electron').shell.openExternal('eagle://item/' + eid); return true; } catch (_) { return false; }
}

/** Manda itens para a lixeira do próprio Eagle (dá para recuperar por lá). */
async function lixeira(ids) {
  const itemIds = [...new Set([].concat(ids || []).map(String).filter(Boolean))];
  if (!itemIds.length) return { ok: true, n: 0 };
  const r = await _http('POST', '/api/item/moveToTrash', { body: { itemIds }, timeout: 15000 });
  return r.ok ? { ok: true, n: itemIds.length } : r;
}

function _reset() { _token = null; _tokenT = 0; _biblioteca = null; _bibT = 0; _offlineAte = 0; }

module.exports = { status, biblioteca, listar, info, atualizar, adicionarCaminhos, adicionarUrls, pastas, criarPasta, arquivos, abrirNoEagle, lixeira, _reset };
