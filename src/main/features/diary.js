'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module diary
 * @description Diário do Du-Du (v2): entradas escritas à mão + registro automático do que o Du-Du viu.
 *
 * Arquivos em userData:
 *   diario.json       — entradas escritas (lista)
 *   diario-auto.json  — registro automático { 'AAAA-MM-DD': [{ t:'HH:MM', k, x }] }
 * Na 1ª vez, importa o diário do Du-Du antigo (%APPDATA%\lembretes-postit ou \Du-Du), sem apagar nada lá.
 *
 * Public surface (formatos que o diario.html espera):
 *   init()
 *   estado()                    → { locked, temPin, hoje, entries, autoDias, seq, auto, ... }
 *   look() / lookSet(obj)
 *   unlock(pin) → { ok } / lock()
 *   salvar({ id?, data?, titulo, texto, humor, tags, fav }) → entrada salva
 *   apagar(id) → bool
 *   listar(data)
 *   auto(data)                  → [{ t:'HH:MM', k, x }]
 *   autoSet(on)
 *   autoLog(tipo, texto)        — anota algo no registro automático do dia
 *   setPin(novo, antigo) → { ok, temPin } | { ok:false, erro }
 *   resumo(data)                → Promise<{ ok, texto, ia }>
 *   exportar(md)                → Promise<{ ok, caminho? }>
 *   metas() / metaSalvar(m) / metaApagar(id) — metas de longo prazo (diario-metas.json), com etapas e notas
 *
 * Entradas podem ter stickers: [{ id, k:'e'|'d'|'i'|'a', v, x, y, w, r }] (emoji, desenho pronto, imagem sua,
 * "o meu dia"); x, y e w são frações da LARGURA do livro (assim não andam quando o texto cresce), r em graus.
 */

const fs      = require('fs');
const path    = require('path');
const crypto  = require('crypto');
const { app, dialog } = require('electron');
const state    = require('../state-store');
const config   = require('../config-store');

const FILE  = () => path.join(app.getPath('userData'), 'diario.json');
const AUTOF = () => path.join(app.getPath('userData'), 'diario-auto.json');
const METASF = () => path.join(app.getPath('userData'), 'diario-metas.json');
const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

let _entries = [];          // entradas escritas
let _auto = {};             // registro automático por dia
let _loaded = false;
let _desbloqueado = false;  // PIN: vale só enquanto o app está aberto
let _timer = null, _sujo = false, _sujoAuto = false, _fezBackup = false;

/* datas no fuso do PC (antes era UTC: depois das 21h no Brasil tudo caía no dia seguinte) */
const pad = (n) => String(n).padStart(2, '0');
const dataK = (d) => { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const horaK = (d) => { d = d || new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const _today = () => dataK();

function _lerJson(f, pad0) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return pad0; } }
function _gravaAtomico(f, obj) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1), 'utf8');
  fs.renameSync(tmp, f);
}
/* aceita a lista da v2 ou o formato do Du-Du antigo ({ v, pin, entries }) */
function _listaDe(j) {
  const L = Array.isArray(j) ? j : (j && Array.isArray(j.entries) ? j.entries : []);
  return L.filter((e) => e && e.id && DATA_RE.test(String(e.data || '')));
}
/* stickers de uma entrada: só o que o diário sabe desenhar, com limites (imagem até ~300 KB, 40 por entrada) */
const _num = (v, a, b, d) => { v = +v; return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
function _stickers(L) {
  if (!Array.isArray(L)) return [];
  let img = 0;
  const out = [];
  for (const s of L.slice(0, 40)) {
    if (!s || !['e', 'd', 'i', 'a'].includes(s.k)) continue;
    let v = String(s.v || '');
    if (s.k === 'e') v = v.slice(0, 16);
    else if (s.k === 'd' || s.k === 'a') v = v.replace(/[^a-z0-9_-]/gi, '').slice(0, 30);
    else { if (!/^data:image\/(?:png|webp|jpeg|gif);base64,[a-z0-9+/=]+$/i.test(v) || v.length > 300000 || (img += v.length) > 3000000) continue; }
    if (!v) continue;
    out.push({ id: String(s.id || crypto.randomBytes(4).toString('hex')).slice(0, 20), k: s.k, v,
      x: _num(s.x, 0, 1, 0.5), y: _num(s.y, 0, 6, 0.3), w: _num(s.w, 0.03, 0.6, 0.1), r: _num(s.r, -180, 180, 0) });
  }
  return out;
}
function _normaliza(e) {
  return {
    id: String(e.id), data: e.data,
    titulo: String(e.titulo || ''), texto: String(e.texto || ''),
    humor: Math.max(0, Math.min(5, Math.round(+e.humor || 0))),
    tags: Array.isArray(e.tags) ? e.tags.map(String) : [],
    fav: !!e.fav, criada: e.criada || new Date().toISOString(), t: e.t || Date.now(),
    ...(e.rapida ? { rapida: true } : {}),
    ...(e.tituloAuto ? { tituloAuto: true, tituloLen: +e.tituloLen || 0 } : {}),
    ...(Array.isArray(e.stickers) && e.stickers.length ? { stickers: _stickers(e.stickers) } : {})
  };
}

/* Importa o diário do Du-Du antigo uma única vez (entradas + registro automático), juntando sem duplicar. */
function _migraAntigo() {
  if (state.get('diary.migrado', false)) return;
  state.set('diary.migrado', true);
  const ids = new Set(_entries.map((e) => e.id));
  let n = 0;
  for (const nome of ['lembretes-postit', 'Du-Du']) {
    const dir = path.join(app.getPath('appData'), nome);
    if (path.resolve(dir) === path.resolve(app.getPath('userData'))) continue;
    for (const e of _listaDe(_lerJson(path.join(dir, 'diario.json'), null))) {
      if (ids.has(String(e.id))) continue;
      ids.add(String(e.id)); _entries.push(_normaliza(e)); n++;
    }
    const a = _lerJson(path.join(dir, 'diario-auto.json'), null);
    if (a && typeof a === 'object') {
      for (const k of Object.keys(a)) {
        if (!DATA_RE.test(k) || !Array.isArray(a[k])) continue;
        const L = _auto[k] || (_auto[k] = []);
        const ja = new Set(L.map((x) => x.t + '|' + x.x));
        a[k].forEach((x) => { if (x && x.x && !ja.has(x.t + '|' + x.x)) { L.push({ t: String(x.t || ''), k: String(x.k || 'sistema'), x: String(x.x) }); ja.add(x.t + '|' + x.x); } });
        L.sort((p, q) => String(p.t).localeCompare(String(q.t)));
        _sujoAuto = true;
      }
    }
  }
  if (n) _sujo = true;
  if (n || _sujoAuto) { _grava(); console.log('[diary] importado do Du-Du antigo:', n, 'entradas'); }
}

function _load() {
  if (_loaded) return;
  _loaded = true;
  const bruto = _lerJson(FILE(), []);
  const todos = Array.isArray(bruto) ? bruto : (bruto && Array.isArray(bruto.entries) ? bruto.entries : []);
  /* versões anteriores da v2 misturavam o registro automático na mesma lista: separa */
  for (const e of todos) {
    if (!e) continue;
    if (e.auto) {
      const d = new Date(e.t || Date.now());
      const k = DATA_RE.test(String(e.data || '')) ? e.data : dataK(d);
      (_auto[k] || (_auto[k] = [])).push({ t: horaK(d), k: String(e.tipo || 'sistema'), x: String(e.texto || '') });
      _sujo = _sujoAuto = true;
    }
  }
  _entries = _listaDe(todos.filter((e) => e && !e.auto)).map(_normaliza);
  const a = _lerJson(AUTOF(), {});
  if (a && typeof a === 'object' && !Array.isArray(a)) {
    for (const k of Object.keys(a)) if (DATA_RE.test(k) && Array.isArray(a[k])) _auto[k] = (_auto[k] || []).concat(a[k]);
  }
  const corte = dataK(new Date(Date.now() - 800 * 864e5));   // guarda ~2 anos do registro automático
  Object.keys(_auto).forEach((k) => { if (k < corte) { delete _auto[k]; _sujoAuto = true; } });
  _migraAntigo();
  if (_sujo || _sujoAuto) _grava();
}

function _gravaJa() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
  try {
    if (_sujo) {
      if (!_fezBackup && fs.existsSync(FILE())) { try { fs.copyFileSync(FILE(), FILE().replace(/\.json$/, '.bak.json')); } catch (_e) { _avisaErro('diario:158', _e); } _fezBackup = true; }
      _gravaAtomico(FILE(), _entries); _sujo = false;
    }
    if (_sujoAuto) { _gravaAtomico(AUTOF(), _auto); _sujoAuto = false; }
  } catch (e) { console.error('[diary] não consegui gravar:', e.message); }
  try { require('./obsidian').agenda('diario'); } catch (e) { _avisaErro('diario:163', e); }   // manda pro Obsidian, se ligado
}
/** Todas as entradas escritas (para o Obsidian); null se o diário estiver trancado. */
function todasEntradas() { _load(); if (_travado()) return null; return _entries.map((e) => Object.assign({}, e)); }
function _grava() { if (!_timer) _timer = setTimeout(_gravaJa, 400); }
try { app.on('before-quit', _gravaJa); } catch (_e) { _avisaErro('diario:168', _e); }

const _travado = () => !!config.get('diary.pinHash', null) && !_desbloqueado;
const _hash = (s) => crypto.createHash('sha256').update(String(s || '')).digest('hex');

/* ---- Public API ---- */

function init() { _load(); try { require('./diario-titulos').init(); } catch (e) { _avisaErro('diario:175', e); } }
/** diario-titulos: põe o nome que o Du-Du deu, se a entrada ainda não tem um título seu */
function poeTituloAuto(id, titulo, len) {
  _load(); if (_travado()) return false;
  const it = _entries.find((x) => x.id === String(id)); if (!it) return false;
  if (String(it.titulo || '').trim() && !it.tituloAuto) return false;
  it.titulo = String(titulo).slice(0, 200); it.tituloAuto = true; it.tituloLen = +len || 0;
  _sujo = true; _grava(); return true;
}

/* dias seguidos com entrada (contando de hoje, ou de ontem se hoje ainda não tem) */
function _sequencia() {
  const dias = new Set(_entries.map((e) => e.data));
  let d = new Date(), n = 0;
  if (!dias.has(dataK(d))) d = new Date(d.getTime() - 864e5);
  while (dias.has(dataK(d))) { n++; d = new Date(d.getTime() - 864e5); }
  return n;
}

function estado() {
  _load();
  const temPin = !!config.get('diary.pinHash', null);
  const autoOn = state.get('diary.autoOn', true);
  const base = { temPin, auto: autoOn, autoOn, hoje: _today() };
  if (_travado()) return Object.assign(base, { locked: true, desbloqueado: false });
  const autoDias = {};
  Object.keys(_auto).forEach((k) => { if (_auto[k].length) autoDias[k] = _auto[k].length; });
  return Object.assign(base, {
    locked: false, desbloqueado: true,
    entries: _entries, autoDias, seq: _sequencia(), totalEntries: _entries.length,
    palavras: _entries.reduce((n, e) => n + (String(e.texto).trim().match(/\S+/g) || []).length, 0)
  });
}

function setPin(novo, antigo) {
  const atual = config.get('diary.pinHash', null);
  if (atual && _hash(antigo) !== atual) return { ok: false, erro: 'PIN atual incorreto.' };
  const n = String(novo || '');
  if (!n) { config.set('diary.pinHash', null); _desbloqueado = true; return { ok: true, temPin: false }; }
  if (n.length < 4 || n.length > 32) return { ok: false, erro: 'O PIN precisa ter de 4 a 32 caracteres.' };
  config.set('diary.pinHash', _hash(n));
  _desbloqueado = true;
  return { ok: true, temPin: true };
}

function look() { return state.get('diary.look', { estilo: 'dudu', cor: null, dark: false }); }
function lookSet(obj) { state.set('diary.look', Object.assign({}, look(), obj)); return look(); }

function unlock(pin) {
  const h = config.get('diary.pinHash', null);
  if (!h || _hash(pin) === h) { _desbloqueado = true; return { ok: true }; }
  return { ok: false };
}
function lock() { _desbloqueado = false; }

/** Grava ou atualiza uma entrada escrita. Devolve a entrada completa (o editor a substitui na lista). */
function salvar(e) {
  _load();
  if (_travado()) return null;
  e = e || {};
  const campos = {
    data: DATA_RE.test(String(e.data || '')) ? e.data : _today(),
    titulo: String(e.titulo || '').slice(0, 200),
    texto: String(e.texto || '').slice(0, 100000),
    humor: Math.max(0, Math.min(5, Math.round(+e.humor || 0))),
    tags: Array.isArray(e.tags) ? [...new Set(e.tags.map((t) => String(t).replace(/^#+/, '').trim().toLowerCase().slice(0, 30)).filter(Boolean))].slice(0, 20) : [],
    fav: !!e.fav,
    stickers: _stickers(e.stickers)
  };
  let it = e.id ? _entries.find((x) => x.id === String(e.id)) : null;
  /* título que o Du-Du deu (diario-titulos): a janela que estava aberta manda "" — continua o do Du-Du; escrever
   * um título seu troca e desliga o automático */
  if (it && it.tituloAuto) { if (!campos.titulo.trim() || campos.titulo === it.titulo) campos.titulo = it.titulo; else { delete it.tituloAuto; delete it.tituloLen; } }
  if (!it) { it = { id: Date.now().toString(36) + crypto.randomBytes(3).toString('hex'), criada: new Date().toISOString() }; _entries.push(it); }
  Object.assign(it, campos, { t: Date.now(), editada: new Date().toISOString() });
  _sujo = true; _grava();
  try { require('./diario-titulos').agenda(it.id); } catch (err) { _avisaErro('diario:251', err); }
  return it;
}

/** "diário <texto>" pela barra: junta as notas rápidas do dia numa entrada só, com o horário. */
function anotarRapido(texto) {
  _load();
  const t = String(texto || '').trim();
  if (!t) return null;
  const hoje = _entries.filter((e) => e.data === _today() && e.rapida).pop();
  if (hoje) { hoje.texto = (hoje.texto + '\n' + horaK() + ' — ' + t).slice(0, 100000); hoje.t = Date.now(); _sujo = true; _grava(); try { require('./diario-titulos').agenda(hoje.id); } catch (err) { _avisaErro('diario:261', err); } return hoje; }
  const e = { id: Date.now().toString(36) + crypto.randomBytes(3).toString('hex'), data: _today(), titulo: '', texto: horaK() + ' — ' + t, humor: 0, tags: [], fav: false, criada: new Date().toISOString(), t: Date.now(), rapida: true };
  _entries.push(e); _sujo = true; _grava();
  try { require('./diario-titulos').agenda(e.id); } catch (err) { _avisaErro('diario:264', err); }
  return e;
}

function apagar(id) {
  _load();
  if (_travado()) return false;
  const antes = _entries.length;
  _entries = _entries.filter((e) => e.id !== String(id));
  if (_entries.length !== antes) { _sujo = true; _grava(); return true; }
  return false;
}

/** Diário de bordo do projeto: entradas com a tag do projeto, ou que citam o nome (ou #nome). Trancado com PIN: nada. */
function doProjeto(nome) {
  _load();
  if (_travado()) return { trancado: true, itens: [] };
  const n = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const k = n(nome).trim();
  if (k.length < 2) return { trancado: false, itens: [] };
  const re = new RegExp('(^|[^a-z0-9])#?' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z0-9])');
  const itens = _entries.filter((e) => (e.tags || []).some((t) => n(t) === k) || re.test(n(e.titulo)) || re.test(n(String(e.texto || '').replace(/<[^>]+>/g, ' '))))
    .sort((a, b) => String(b.data).localeCompare(String(a.data))).slice(0, 30)
    .map((e) => ({ id: e.id, data: e.data, titulo: e.titulo || '', trecho: String(e.texto || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220) }));
  return { trancado: false, itens };
}
function listar(data) { _load(); const alvo = data || _today(); return _entries.filter((e) => e.data === alvo); }

function auto(data) {
  _load();
  if (_travado()) return [];
  return (_auto[data || _today()] || []).map((e) => ({ t: e.t, k: e.k, x: e.x }));
}

function autoSet(on) { state.set('diary.autoOn', !!on); }

/** Anota no registro automático do dia (ex.: autoLog('app', 'Abriu Discord')). Ignora repetição seguida. */
function autoLog(tipo, texto) {
  if (!state.get('diary.autoOn', true)) return;
  _load();
  const k = String(tipo || 'sistema'), x = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!x) return;
  const dk = _today(), L = _auto[dk] || (_auto[dk] = []), ult = L[L.length - 1];
  if (ult && ult.k === k && ult.x === x) return;
  L.push({ t: horaK(), k, x });
  if (L.length > 400) L.splice(0, L.length - 400);
  _sujoAuto = true; _grava();
}

function pin(nome, acao) {
  const pinned = state.get('diary.pinned', []);
  if (acao === 'pin' && !pinned.includes(nome)) pinned.push(nome);
  else if (acao === 'unpin') { const i = pinned.indexOf(nome); if (i !== -1) pinned.splice(i, 1); }
  state.set('diary.pinned', pinned);
}

const ROTULO = { app: 'abriu', musica: 'ouviu', lembrete: 'lembrete', foco: 'foco', estilo: 'aparência', fechar: 'fechou', som: 'som', jogo: 'jogo', sistema: 'Du-Du', tarefa: 'tarefa', horario: 'horário' };
function _resumoLocal(L) {
  const por = (k) => [...new Set(L.filter((e) => e.k === k).map((e) => e.x))];
  const partes = [];
  const apps = por('app').map((x) => x.replace(/^Abriu\s+/i, '')); if (apps.length) partes.push('Abri ' + apps.slice(0, 6).join(', ') + (apps.length > 6 ? ' e mais ' + (apps.length - 6) : '') + '.');
  const mus = por('musica'); if (mus.length) partes.push('Ouvi ' + mus.length + (mus.length === 1 ? ' música' : ' músicas') + ', como “' + mus[0] + '”.');
  const foc = L.filter((e) => e.k === 'foco' && /concluiu/i.test(e.x)).length; if (foc) partes.push('Fiz ' + foc + (foc === 1 ? ' sessão de foco.' : ' sessões de foco.'));
  const jg = por('jogo'); if (jg.length) partes.push(jg.slice(0, 3).join('; ') + '.');
  return partes.length ? partes.join(' ') : 'Dia tranquilo: ' + L.length + ' anotações do Du-Du.';
}

/** Resumo do dia para o Obsidian (sem IA, na hora): o que o registro automático anotou. null = nada anotado ou trancado. */
function resumoDoDia(dk) {
  _load(); if (_travado()) return null;
  const L = _auto[dk] || []; if (!L.length) return null;
  const por = (k) => [...new Set(L.filter((e) => e.k === k).map((e) => e.x))];
  return { texto: _resumoLocal(L), apps: por('app').map((x) => x.replace(/^Abriu\s+/i, '')).slice(0, 20), musicas: por('musica').length,
    focos: L.filter((e) => e.k === 'foco' && /concluiu/i.test(e.x)).length, jogos: por('jogo').slice(0, 10), tarefas: por('tarefa').slice(0, 20) };
}
/** Dias que têm registro automático (para o Obsidian ter nota mesmo sem entrada escrita). */
function diasComRegistro() { _load(); return _travado() ? [] : Object.keys(_auto).filter((k) => DATA_RE.test(k) && (_auto[k] || []).length); }

async function resumo(data) {
  _load();
  const dk = data || _today();
  const L = _auto[dk] || [];
  if (!L.length) return { ok: true, texto: 'O Du-Du não anotou nada neste dia.', ia: false };
  const linhas = L.slice(-80).map((e) => e.t + ' ' + (ROTULO[e.k] || e.k) + ': ' + e.x).join('\n');
  try {
    const t = await require('../ai/ai-router').callTextLight(
      'Você escreve o diário pessoal do usuário em português do Brasil, em primeira pessoa, com tom natural e calmo. Resuma o dia em 3 a 6 frases curtas usando SÓ os eventos listados. Não invente nada, não use listas nem títulos.',
      [{ role: 'user', content: 'Eventos do dia ' + dk + ':\n' + linhas }], { maxTokens: 300 });
    const txt = String(t || '').trim();
    if (txt.length > 20) return { ok: true, texto: txt, ia: true };
  } catch (_e) { _avisaErro('diario:354', _e); }
  return { ok: true, texto: _resumoLocal(L), ia: false };
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const dataBonita = (k) => { const [a, m, d] = k.split('-').map(Number); return d + ' de ' + MESES[m - 1] + ' de ' + a; };
const HUMOR = ['', '😞', '🙁', '😐', '🙂', '😄'];
function _textoExport(md) {
  const L = _entries.slice().sort((a, b) => (a.data + a.criada).localeCompare(b.data + b.criada));
  return L.map((e) => {
    const cab = dataBonita(e.data) + (e.titulo ? ' — ' + e.titulo : '') + (e.humor ? '  ' + HUMOR[e.humor] : '') + (e.fav ? '  ★' : '');
    const tags = e.tags && e.tags.length ? '\n' + e.tags.map((t) => '#' + t).join(' ') : '';
    return md ? '## ' + cab + '\n\n' + e.texto + '\n' + (tags ? '\n' + tags.trim() + '\n' : '') : cab + '\n' + '-'.repeat(Math.min(60, cab.length)) + '\n' + e.texto + tags + '\n';
  }).join('\n\n');
}

async function exportar(md) {
  _load();
  if (_travado()) return { ok: false, erro: 'Diário bloqueado.' };
  const r = await dialog.showSaveDialog({
    title: 'Exportar diário', defaultPath: 'diario-' + _today() + (md ? '.md' : '.txt'),
    filters: md ? [{ name: 'Markdown', extensions: ['md'] }] : [{ name: 'Texto', extensions: ['txt'] }]
  });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, (md ? '# Diário\n\n' : '') + _textoExport(md), 'utf8');
  return { ok: true, caminho: r.filePath };
}

/* ---- Metas: objetivos de longo prazo ("terminar o projeto X"), que não cabem em lembrete nem em tarefa ----
 * diario-metas.json: [{ id, titulo, porque, prazo:'AAAA-MM-DD'|'', etapas:[{ id, t, feita }], progresso 0–100 (quando
 * não há etapas), feita, cor, criada, t, notas:[{ data, texto }] }]. Trancado pelo mesmo PIN do diário. */
let _metas = null;
function _metasCarrega() { if (_metas) return _metas; const j = _lerJson(METASF(), []); _metas = Array.isArray(j) ? j.filter((m) => m && m.id).map(_metaLimpa) : []; return _metas; }
function _metaLimpa(m) {
  const etapas = (Array.isArray(m.etapas) ? m.etapas : []).slice(0, 60).map((x) => ({ id: String(x.id || crypto.randomBytes(3).toString('hex')).slice(0, 16), t: String(x.t || '').slice(0, 200), feita: !!x.feita })).filter((x) => x.t.trim());
  const notas = (Array.isArray(m.notas) ? m.notas : []).slice(-200).map((n) => ({ data: DATA_RE.test(String(n.data || '')) ? n.data : _today(), texto: String(n.texto || '').slice(0, 2000) })).filter((n) => n.texto.trim());
  return {
    id: String(m.id).slice(0, 24), titulo: String(m.titulo || '').slice(0, 160), porque: String(m.porque || '').slice(0, 1000),
    prazo: DATA_RE.test(String(m.prazo || '')) ? m.prazo : '', etapas, progresso: Math.round(_num(m.progresso, 0, 100, 0)),
    feita: !!m.feita, cor: /^#[0-9a-f]{6}$/i.test(String(m.cor || '')) ? m.cor : '', criada: m.criada || new Date().toISOString(), t: m.t || Date.now(), notas
  };
}
function _metasGrava() { try { _gravaAtomico(METASF(), _metas || []); } catch (e) { console.error('[diary] não consegui gravar as metas:', e.message); } }
function metas() { if (_travado()) return null; return _metasCarrega(); }
function metaSalvar(m) {
  if (_travado() || !m) return null;
  const L = _metasCarrega();
  const titulo = String(m.titulo || '').trim();
  if (!titulo) return null;
  let it = m.id ? L.find((x) => x.id === String(m.id)) : null;
  const limpa = _metaLimpa(Object.assign({}, m, { id: it ? it.id : Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), criada: it ? it.criada : undefined, t: Date.now() }));
  if (it) Object.assign(it, limpa); else { L.push(limpa); it = limpa; }
  _metasGrava();
  return it;
}
function metaApagar(id) {
  if (_travado()) return false;
  const L = _metasCarrega(), i = L.findIndex((x) => x.id === String(id));
  if (i < 0) return false;
  L.splice(i, 1); _metasGrava();
  return true;
}

module.exports = { poeTituloAuto, resumoDoDia, diasComRegistro, todasEntradas, doProjeto, init, estado, look, lookSet, unlock, lock, salvar, anotarRapido, apagar, listar, auto, autoSet, autoLog, pin, setPin, resumo, exportar, metas, metaSalvar, metaApagar, _gravaJa };
