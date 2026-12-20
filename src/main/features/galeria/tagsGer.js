'use strict';
/**
 * @module galeria/tagsGer
 * @description Gerenciar tags da Galeria (como o "Todas as tags" do Eagle), sem reescrever 50 mil imagens:
 *   - renomear / juntar / apagar viram uma tabela "tag X agora é Y" (galeria.tagAlias; "" = apagada), aplicada
 *     em tudo que a Galeria lê — inclusive nas tags que a IA ainda vai criar. Cada operação pode ser desfeita.
 *   - grupos de tags com cor (galeria.tagGrupos) e tags favoritas (galeria.tagFav).
 */
/* módulo guardado depois da primeira chamada (estas funções são chamadas para cada uma das 50 mil imagens; o require
 * resolvia o caminho toda vez). Módulo ainda carregando (objeto vazio) não fica guardado. */
const _lazy = (f) => { let m = null; return () => { if (m) return m; const x = f(); if (x && Object.keys(x).length) m = x; return x; }; };
const config = _lazy(() => require('../../config-store'));
let _ver = 0;   // muda a cada renomear/juntar/apagar/grupo/favorita: as contagens da Galeria se refazem
const _mudou = () => { _ver++; };

const _nBruto = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
/* as mesmas poucas mil tags se repetem nas 50 mil imagens: guardar a forma normalizada evita ~2 milhões de
 * normalize() a cada varredura (busca, contagens, vetores) */
const _nMemo = new Map();
const _n = (s) => {
  if (typeof s !== 'string') return _nBruto(s);
  let v = _nMemo.get(s);
  if (v === undefined) { if (_nMemo.size > 200000) _nMemo.clear(); v = _nBruto(s); _nMemo.set(s, v); }
  return v;
};
const _limpa = (s) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

let _mapa = null;
function _alias() {
  if (_mapa) return _mapa;
  const a = config().get('galeria.tagAlias', {});
  _mapa = new Map(Object.entries(a && typeof a === 'object' ? a : {}).map(([k, v]) => [_n(k), String(v)]));
  return _mapa;
}
function _grava(m) {
  _mapa = m; _trocaMemo.clear();
  const o = {};
  for (const [k, v] of m) o[k] = v;
  _mudou(), config().set('galeria.tagAlias', o);
}

/** Nome atual de uma tag (null = apagada). Segue a cadeia: a→b, b→c dá c. */
const _trocaMemo = new Map();
let _trocaMapa = null;
function troca(t) {
  if (_trocaMapa !== _alias()) { _trocaMemo.clear(); _trocaMapa = _alias(); }   // a tabela mudou: esquece as respostas guardadas
  const chave = String(t == null ? '' : t);
  if (_trocaMemo.has(chave)) return _trocaMemo.get(chave);
  if (_trocaMemo.size > 200000) _trocaMemo.clear();
  const r = _troca(chave);
  _trocaMemo.set(chave, r);
  return r;
}
function _troca(t) {
  let x = String(t || '').trim();
  for (let k = 0; k < 8; k++) {
    const v = _alias().get(_n(x));
    if (v === undefined) return x;
    if (v === '') return null;
    if (_n(v) === _n(x)) return v;
    x = v;
  }
  return x;
}
/** Lista de tags com a tabela aplicada, sem repetidas (ignora maiúscula e acento). */
function lista(arr) {
  const out = [], vistos = new Set();
  for (const t of arr || []) {
    const y = troca(t);
    if (!y) continue;
    const k = _n(y);
    if (vistos.has(k)) continue;
    vistos.add(k); out.push(y);
  }
  return out;
}
/* guardado por imagem enquanto as listas dela e a tabela de nomes não mudam (as listas são sempre trocadas inteiras,
 * nunca alteradas no lugar); sai uma cópia, para quem recebe poder mexer */
const _tagsMemo = new WeakMap();
function tagsDe(i) {
  if (!i || typeof i !== 'object') return lista([]);
  const pt = (i.ia && i.ia.pt) || null, mapa = _alias();
  const c = _tagsMemo.get(i);
  if (c && c.t === i.tags && c.a === i.tagsAuto && c.p === pt && c.m === mapa) return c.r.slice();
  const r = lista([...(i.tags || []), ...(i.tagsAuto || []), ...(pt || [])]);
  _tagsMemo.set(i, { t: i.tags, a: i.tagsAuto, p: pt, m: mapa, r });
  return r.slice();
}

/* ---------- operações (com desfazer) ---------- */
function _historico() { const h = config().get('galeria.tagHist', []); return Array.isArray(h) ? h : []; }
function _opera(mudancas, rotulo) {
  const m = new Map(_alias());
  const antes = {};
  for (const [de, para] of mudancas) {
    const k = _n(de);
    if (!k) continue;
    antes[k] = m.has(k) ? m.get(k) : null;
    m.set(k, para);
    // quem apontava para a tag de origem passa a apontar para o novo destino
    for (const [k2, v2] of [...m]) if (k2 !== k && _n(v2) === k) { if (!(k2 in antes)) antes[k2] = v2; m.set(k2, para); }
  }
  _grava(m);
  const h = _historico();
  h.push({ rotulo, antes, t: Date.now() });
  _mudou(), config().set('galeria.tagHist', h.slice(-30));
  return { ok: true, msg: rotulo };
}
function renomear(de, para) {
  const a = _limpa(de), b = _limpa(para);
  if (!a || !b) return { ok: false, msg: 'Faltou o nome da tag.' };
  if (_n(a) === _n(b) && a === b) return { ok: false, msg: 'É o mesmo nome.' };
  // só maiúscula/acento: guarda como "de → para" mesmo (o nome mostrado muda)
  return _opera([[a, b]], '"' + a + '" agora é "' + b + '".');
}
function juntar(origens, destino) {
  const d = _limpa(destino);
  const os = [...new Set((origens || []).map(_limpa).filter((x) => x && _n(x) !== _n(d)))];
  if (!d || !os.length) return { ok: false, msg: 'Escolha as tags e para qual juntar.' };
  return _opera(os.map((o) => [o, d]), os.map((o) => '"' + o + '"').join(', ') + ' juntada' + (os.length > 1 ? 's' : '') + ' em "' + d + '".');
}
function apagar(tags) {
  const ts = [...new Set((tags || []).map(_limpa).filter(Boolean))];
  if (!ts.length) return { ok: false, msg: 'Escolha as tags.' };
  return _opera(ts.map((t) => [t, '']), (ts.length === 1 ? '"' + ts[0] + '" apagada' : ts.length + ' tags apagadas') + ' (as imagens continuam).');
}
function desfazer() {
  const h = _historico();
  const ult = h.pop();
  if (!ult) return { ok: false, msg: 'Nada para desfazer.' };
  const m = new Map(_alias());
  for (const [k, v] of Object.entries(ult.antes || {})) { if (v === null) m.delete(k); else m.set(k, v); }
  _grava(m);
  _mudou(), config().set('galeria.tagHist', h);
  return { ok: true, msg: 'Desfeito: ' + ult.rotulo };
}
const podeDesfazer = () => { const h = _historico(); return h.length ? h[h.length - 1].rotulo : ''; };

/* ---------- grupos e favoritas ---------- */
const CORES = ['#4d8dff', '#3fb950', '#f0883e', '#a371f7', '#e5484d', '#f2c94c', '#2bb6c4', '#ec6cb9', '#8b949e'];
function grupos() {
  const g = config().get('galeria.tagGrupos', []);
  return (Array.isArray(g) ? g : []).filter((x) => x && x.id && x.nome).map((x) => ({ id: String(x.id), nome: String(x.nome), cor: /^#[0-9a-f]{6}$/i.test(x.cor) ? x.cor : CORES[0], tags: (Array.isArray(x.tags) ? x.tags : []).map(String), aberto: x.aberto !== false }));
}
function salvarGrupos(lista) {
  if (!Array.isArray(lista)) return { ok: false, msg: 'Lista inválida.' };
  const limpos = lista.slice(0, 40).map((x, k) => ({
    id: String((x && x.id) || ('g' + Date.now().toString(36) + k)).slice(0, 40),
    nome: _limpa(x && x.nome) || 'Grupo',
    cor: x && /^#[0-9a-f]{6}$/i.test(x.cor) ? x.cor : CORES[k % CORES.length],
    tags: [...new Set(((x && x.tags) || []).map(_limpa).filter(Boolean))].slice(0, 500),
    aberto: !(x && x.aberto === false)
  }));
  _mudou(), config().set('galeria.tagGrupos', limpos);
  return { ok: true, grupos: limpos };
}
function favoritas() { const f = config().get('galeria.tagFav', []); return (Array.isArray(f) ? f : []).map(String).slice(0, 40); }
function salvarFavoritas(l) { const f = [...new Set((l || []).map(_limpa).filter(Boolean))].slice(0, 40); _mudou(), config().set('galeria.tagFav', f); return { ok: true, favoritas: f }; }

module.exports = { versao: () => _ver, troca, lista, tagsDe, renomear, juntar, apagar, desfazer, podeDesfazer, grupos, salvarGrupos, favoritas, salvarFavoritas, CORES, _n, _reset: () => { _mapa = null; _trocaMemo.clear(); } };
