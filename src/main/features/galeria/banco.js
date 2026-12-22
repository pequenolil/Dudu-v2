'use strict';
/**
 * @module galeria/banco
 * @description Banco da Galeria do Du-Du: um JSON com os itens e outro com os vetores de sentido.
 *
 * Fica em %AppData%\dudu-v2\galeria\ (itens.json, vetores.json, miniaturas\<id>.jpg).
 * Gravação com atraso de 1,5 s e troca atômica (arquivo .tmp -> rename), para não corromper se o PC desligar.
 *
 * Item:
 *   { id, fonte: 'pasta'|'eagle', path, raiz, nome, ext, w, h, tam, mtime, add,
 *     hash, cores: [{ c: '#rrggbb', r: 0.3 }],
 *     tags: [], nota: '', estrelas: 0, colecoes: [],          // o que a pessoa escreveu
 *     ia: { pt: [], en: [], sin: [], desc: '', tipo: '', t },  // o que o Gemini marcou (uma vez só)
 *     eid, url, eagleTags: [], pastasEagle: [] }               // só itens do Eagle
 */
const fs = require('fs');
const path = require('path');

let _dir = null;
let _itens = null;     // Map id -> item
let _vets = null;      // Map id -> base64 (Int8Array)
const _timers = {};

function dir() {
  if (_dir) return _dir;
  const { app } = require('electron');
  let base;
  try { base = process.env.DUDU_DADOS || path.join(app.getPath('appData'), 'dudu-v2'); } catch (_) { base = app.getPath('userData'); }   // DUDU_DADOS: Galeria sozinha (galeria-app)
  _dir = path.join(base, 'galeria');
  try { fs.mkdirSync(path.join(_dir, 'miniaturas'), { recursive: true }); } catch (_) {}
  return _dir;
}
/** Só para testes: aponta o banco para outra pasta e zera o que está na memória. */
function _usarPasta(p) {
  _dir = p; _itens = null; _vets = null; _vq.clear(); _mat = null;
  try { fs.mkdirSync(path.join(_dir, 'miniaturas'), { recursive: true }); } catch (_) {}
}

const miniaturaPath = (id) => path.join(dir(), 'miniaturas', String(id).replace(/[^\w-]/g, '') + '.jpg');

function _le(nome, def) {
  try { return JSON.parse(fs.readFileSync(path.join(dir(), nome), 'utf8')); } catch (_) { return def; }
}
function _gravaAgora(nome, obj) {
  const alvo = path.join(dir(), nome), tmp = alvo + '.tmp';
  try { fs.writeFileSync(tmp, JSON.stringify(obj)); fs.renameSync(tmp, alvo); }
  catch (e) { console.error('[galeria] não consegui gravar ' + nome + ':', e && e.message); }
}
/* Gravação em segundo plano: o arquivo é escrito sem travar o Du-Du (só o JSON.stringify é síncrono).
 * Com 50 mil imagens o itens.json passa de 40 MB: antes ele era regravado inteiro a cada mudança (1,5 s depois),
 * o que com a IA marcando uma imagem por segundo travava a barra e as janelas. Agora: no máximo uma gravação a cada
 * 20 s (vetores: 60 s), e a primeira mudança depois de um tempo parado grava em 1,5 s. Ao fechar, flush() grava na hora. */
const _ultGrav = {}, _gravando = {};
let _geracao = 0;
let _seqTmp = 0;
const INTERVALO = { 'itens.json': 20000, 'vetores.json': 60000 };
/* O mesmo texto do JSON.stringify(obj), montado em pedaços de 1500 imagens com uma pausa entre eles: com 50 mil
 * imagens marcadas o itens.json passa de 60 MB, e montar tudo de uma vez segurava o Du-Du ~300 ms a cada gravação. */
const _PASSO = 1500;
async function _jsonEmPedacos(obj, rotulo, saida) {
  const med = () => { try { return require('./lentidao').medir(rotulo); } catch (_) { return () => {}; } };
  const pausa = () => new Promise((r) => setImmediate(r));
  /* com `saida` (função async que recebe cada pedaço), os pedaços vão direto para o arquivo e nada é juntado */
  const partes = [];
  let n = 0;
  if (saida) partes.push = (x) => { n++; partes._p = (partes._p || Promise.resolve()).then(() => saida(x)); return n; };
  const fim = async (x) => { if (!saida) return x; await partes._p; return null; };
  let f = med();
  try {
    if (obj && Array.isArray(obj.itens) && Object.keys(obj).pop() === 'itens') {
      const resto = Object.assign({}, obj); delete resto.itens;
      const cab = JSON.stringify(resto);
      partes.push((cab === '{}' ? '{' : cab.slice(0, -1) + ',') + '"itens":[');
      for (let k = 0; k < obj.itens.length; k += _PASSO) {
        partes.push((k ? ',' : '') + obj.itens.slice(k, k + _PASSO).map((x) => (x === undefined ? 'null' : JSON.stringify(x))).join(','));
        f(); if (saida) await partes._p; await pausa(); f = med();
      }
      partes.push(']}');
      return fim(saida ? null : partes.join(''));
    }
    const chaves = obj && typeof obj === 'object' && !Array.isArray(obj) ? Object.keys(obj) : null;
    if (chaves && chaves.length > _PASSO) {   // vetores.json: { id: "base64", ... }
      partes.push('{');
      for (let k = 0; k < chaves.length; k += _PASSO) {
        const fatia = [];
        for (const c of chaves.slice(k, k + _PASSO)) if (obj[c] !== undefined) fatia.push(JSON.stringify(c) + ':' + JSON.stringify(obj[c]));
        if (fatia.length) partes.push(((saida ? n : partes.length) > 1 ? ',' : '') + fatia.join(','));
        f(); if (saida) await partes._p; await pausa(); f = med();
      }
      partes.push('}');
      return fim(saida ? null : partes.join(''));
    }
    if (saida) { await saida(JSON.stringify(obj)); return null; }
    return JSON.stringify(obj);
  } finally { f(); }
}

async function _gravaFundo(nome, obj) {
  const alvo = path.join(dir(), nome), tmp = alvo + '.' + (++_seqTmp) + '.tmp';
  _gravando[nome] = (async () => {
    const ger = _geracao;
    try {
      /* escreve pedaço por pedaço (~1 MB cada): antes juntava o texto inteiro (60 MB) e mais uma cópia dele para
       * gravar, e o coletor de lixo do Node segurava o Du-Du 150–300 ms a cada gravação (lentidao.log) */
      const fh = await fs.promises.open(tmp, 'w');
      try { await _jsonEmPedacos(obj, 'gravar ' + nome, (pedaco) => fh.write(pedaco)); }
      finally { await fh.close(); }
      if (ger !== _geracao) { fs.promises.unlink(tmp).catch(() => {}); return; }   // flush() gravou algo mais novo no meio
      await fs.promises.rename(tmp, alvo);
    }
    catch (e) { try { fs.unlinkSync(tmp); } catch (_) {} console.error('[galeria] não consegui gravar ' + nome + ':', e && e.message); }
  })();
  try { await _gravando[nome]; } finally { _gravando[nome] = null; }
}
function _agenda(nome, getObj) {
  if (_timers[nome]) return;   // já tem gravação marcada: ela leva esta mudança junto
  const espera = Math.max(1500, (_ultGrav[nome] || 0) + (INTERVALO[nome] || 20000) - Date.now());
  _timers[nome] = setTimeout(async () => {
    if (_gravando[nome]) { await _gravando[nome].catch(() => {}); }   // não escreve dois ao mesmo tempo
    delete _timers[nome];
    _ultGrav[nome] = Date.now();
    await _gravaFundo(nome, getObj());
  }, espera);
}

function _carrega() {
  if (_itens) return;
  const j = _le('itens.json', { versao: 1, itens: [] });
  _itens = new Map((Array.isArray(j.itens) ? j.itens : []).filter((i) => i && i.id).map((i) => [i.id, i]));
  _compartilhaTextos(_itens);
  const v = _le('vetores.json', {});
  _vets = new Map(Object.entries(v && typeof v === 'object' ? v : {}));
}
/* Com 50 mil imagens, as mesmas tags ("boca aberta", "cabelo longo"…) se repetem um milhão de vezes, e o JSON.parse
 * cria uma cópia de cada. Trocando as repetidas por uma só (os textos não mudam, só quem aponta para eles),
 * a Galeria usa uns 30 MB a menos. As listas continuam as mesmas (só os itens dentro delas são trocados). */
function _compartilhaTextos(itens) {
  const V = new Map();
  const um = (s) => { if (typeof s !== 'string') return s; const x = V.get(s); if (x !== undefined) return x; V.set(s, s); return s; };
  const lista = (a) => { if (Array.isArray(a)) for (let k = 0; k < a.length; k++) a[k] = um(a[k]); };
  for (const i of itens.values()) {
    lista(i.tags); lista(i.tagsAuto);
    if (i.ext) i.ext = um(i.ext);
    if (i.fonte) i.fonte = um(i.fonte);
    const ia = i.ia;
    if (ia && typeof ia === 'object') { lista(ia.pt); lista(ia.en); lista(ia.sin); lista(ia.cats); if (ia.modelo) ia.modelo = um(ia.modelo); if (ia.tipo) ia.tipo = um(ia.tipo); if (ia.por) ia.por = um(ia.por); }
  }
}
const _objItens = () => ({ versao: 1, itens: [..._itens.values()] });
const _objVets = () => Object.fromEntries(_vets);

function salvar() { _agenda('itens.json', _objItens); }
function flush() {
  if (!_itens) return;
  for (const nome of Object.keys(_timers)) { clearTimeout(_timers[nome]); delete _timers[nome]; }
  _geracao++;   // uma gravação em segundo plano que ainda esteja rodando não sobrescreve esta
  _gravaAgora('itens.json', _objItens());
  _gravaAgora('vetores.json', _objVets());
}

/* ---- itens ---- */
function todos() { _carrega(); return [..._itens.values()]; }
function pega(id) { _carrega(); return _itens.get(id) || null; }
let _ver = 0;   // muda a cada alteração: quem calcula contagens pesadas guarda o resultado enquanto ela não muda
function versao() { return _ver; }
function poe(item) { _carrega(); _itens.set(item.id, item); _ver++; salvar(); return item; }
function tira(id) {
  _carrega();
  const tinha = _itens.delete(id);
  if (tinha) _ver++;
  _vq.delete(id);
  if (_vets.delete(id)) _agenda('vetores.json', _objVets);
  try { fs.unlinkSync(miniaturaPath(id)); } catch (_) {}
  if (tinha) salvar();
  return tinha;
}
function total() { _carrega(); return _itens.size; }

/* ---- vetores (Int8 em base64: 384 dimensões = 512 caracteres) ---- */
function poeVetor(id, f32) {
  _carrega();
  if (!f32 || !f32.length) return;
  const q = new Int8Array(f32.length);
  for (let i = 0; i < f32.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round(f32[i] * 127)));
  _vets.set(id, Buffer.from(q.buffer).toString('base64'));
  _vq.delete(id);
  if (_mat) _matPoe(_mat, id, q);
  if (_mudaramNaMontagem) _mudaramNaMontagem.add(id);
  _agenda('vetores.json', _objVets);
}
function vetor(id) {
  _carrega();
  const b = _vets.get(id);
  if (!b) return null;
  const buf = Buffer.from(b, 'base64');
  const q = new Int8Array(buf.buffer, buf.byteOffset, buf.length);
  const f = new Float32Array(q.length);
  let n = 0;
  for (let i = 0; i < q.length; i++) { f[i] = q[i] / 127; n += f[i] * f[i]; }
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < f.length; i++) f[i] /= n;
  return f;
}
function temVetor(id) { _carrega(); return _vets.has(id); }
/* Para a busca: os vetores já decodificados (Int8, ~19 MB para 50 mil) com a norma calculada. Antes cada busca
 * decodificava os 50 mil do base64 e criava 50 mil Float32Array (~0,3–0,9 s por busca). */
const _vq = new Map();
function _vecQ(id) {
  let c = _vq.get(id);
  if (c) return c;
  const b = _vets.get(id);
  if (!b) return null;
  const buf = Buffer.from(b, 'base64');
  const q = new Int8Array(buf.length);
  let n = 0;
  for (let i = 0; i < buf.length; i++) { const x = (buf[i] << 24) >> 24; q[i] = x; n += x * x; }
  c = { q, n: Math.sqrt(n) || 1 };
  _vq.set(id, c);
  return c;
}
/** Cosseno entre o vetor guardado da imagem e qv (que precisa vir normalizado). null se a imagem não tem vetor. */
function similaridade(id, qv) {
  _carrega();
  const c = _vecQ(id);
  if (!c) return null;
  const q = c.q, L = Math.min(q.length, qv.length);
  let s = 0;
  for (let i = 0; i < L; i++) s += q[i] * qv[i];
  return s / c.n;
}
function tiraVetor(id) { _carrega(); _vq.delete(id); if (_mat) _matTira(_mat, id); if (_mudaramNaMontagem) _mudaramNaMontagem.add(id); if (_vets.delete(id)) _agenda('vetores.json', _objVets); }

/* ---- Busca pelo sentido em lote: todos os vetores num bloco só (Int8, linha por imagem) e uma passada só pela
 * conta. Imagem por imagem (Map + função + 384 multiplicações) custava ~60 ms por letra com 50 mil imagens.
 * O bloco é montado na primeira busca e depois acompanha poeVetor/tiraVetor. ---- */
let _mat = null;   // { D, n, cap, dados: Int8Array, norma: Float32Array, ok: Uint8Array, linha: Map(id -> linha) }
function _decod(b64) { const buf = Buffer.from(b64, 'base64'); return new Int8Array(buf.buffer, buf.byteOffset, buf.length); }
function _matPoe(m, id, q) {
  if (q.length !== m.D) { _matTira(m, id); return; }   // tamanho diferente (outro modelo): fica de fora do bloco
  let r = m.linha.get(id);
  if (r === undefined) {
    if (m.n === m.cap) {
      const cap = Math.max(1024, m.cap * 2);
      const d = new Int8Array(cap * m.D); d.set(m.dados); m.dados = d;
      const no = new Float32Array(cap); no.set(m.norma); m.norma = no;
      const ok = new Uint8Array(cap); ok.set(m.ok); m.ok = ok;
      m.cap = cap;
    }
    r = m.n++; m.linha.set(id, r);
  }
  m.dados.set(q, r * m.D);
  let n = 0; for (let k = 0; k < q.length; k++) n += q[k] * q[k];
  m.norma[r] = Math.sqrt(n) || 1; m.ok[r] = 1;
}
function _matTira(m, id) { const r = m.linha.get(id); if (r !== undefined) { m.ok[r] = 0; m.linha.delete(id); } }
function _matriz() {
  if (_mat) return _mat;
  let D = 0;
  for (const b of _vets.values()) { D = Buffer.byteLength(b, 'base64'); break; }
  const m = { D: D || 384, n: 0, cap: 0, dados: new Int8Array(0), norma: new Float32Array(0), ok: new Uint8Array(0), linha: new Map() };
  for (const [id, b] of _vets) _matPoe(m, id, _decod(b));
  _mat = m;
  return m;
}
/** Monta o bloco dos vetores em pedaços, sem travar (chamado em segundo plano depois de abrir). */
async function prepararMatriz() {
  _carrega();
  if (_mat) return;
  let D = 0;
  for (const b of _vets.values()) { D = Buffer.byteLength(b, 'base64'); break; }
  const m = { D: D || 384, n: 0, cap: 0, dados: new Int8Array(0), norma: new Float32Array(0), ok: new Uint8Array(0), linha: new Map() };
  const ids = [..._vets.keys()];
  const vets0 = _vets;
  _mudaramNaMontagem = new Set();
  try {
    for (let k = 0; k < ids.length; k++) {
      const b = _vets.get(ids[k]);
      if (b) _matPoe(m, ids[k], _decod(b));
      if (k % 4000 === 3999) { await new Promise((r) => setTimeout(r, 5)); if (_mat || _vets !== vets0) return; }   // já montado por uma busca, ou trocou de pasta
    }
    /* só os vetores que mudaram enquanto montava */
    for (const id of _mudaramNaMontagem) { const b = _vets.get(id); if (b) _matPoe(m, id, _decod(b)); else _matTira(m, id); }
    if (!_mat) _mat = m;
  } finally { _mudaramNaMontagem = null; }
}
let _mudaramNaMontagem = null;
/** Para a busca: calcula o cosseno de qv (normalizado) com todas as imagens de uma vez e devolve id -> nota (null = sem vetor). */
function pontuador(qv) {
  _carrega();
  const m = _matriz(), D = m.D, L = Math.min(D, qv.length), n = m.n, dados = m.dados, norma = m.norma, ok = m.ok;
  const q = Float32Array.from(qv.subarray ? qv.subarray(0, L) : Array.from(qv).slice(0, L));
  const notas = new Float32Array(n);
  for (let r = 0; r < n; r++) {
    if (!ok[r]) continue;
    const o = r * D;
    let s = 0;
    for (let k = 0; k < L; k++) s += dados[o + k] * q[k];
    notas[r] = s / norma[r];
  }
  const linha = m.linha;
  return (id) => {
    const r = linha.get(id);
    if (r === undefined || r >= n || _mat !== m || !m.ok[r]) return id && _vets.has(id) ? similaridade(id, qv) : null;   // mudou no meio: conta do jeito antigo
    return notas[r];
  };
}

/* troca o id de um item (a pasta mudou de lugar): leva junto o vetor de texto e a miniatura, sem refazer nada */
function renomeia(v, n, patch) {
  _carrega();
  const it = _itens.get(v);
  if (!it || v === n || _itens.has(n)) return false;
  const b = _vets.get(v);
  _itens.delete(v); _vq.delete(v);
  if (_mat) _matTira(_mat, v);
  if (_mudaramNaMontagem) _mudaramNaMontagem.add(v);
  _vets.delete(v);
  _itens.set(n, Object.assign({}, it, patch || {}, { id: n }));
  if (b) { _vets.set(n, b); if (_mat) _matPoe(_mat, n, _decod(b)); if (_mudaramNaMontagem) _mudaramNaMontagem.add(n); _agenda('vetores.json', _objVets); }
  try { fs.renameSync(miniaturaPath(v), miniaturaPath(n)); } catch (_) {}
  _ver++; salvar();
  return true;
}

module.exports = { renomeia, prepararMatriz, pontuador, _jsonEmPedacos, dir, miniaturaPath, todos, pega, poe, tira, total, salvar, flush, versao, poeVetor, vetor, temVetor, tiraVetor, similaridade, _usarPasta };
