'use strict';
/**
 * @module galeria/vetImg
 * @description Busca imagem com imagem (como a "busca reversa" do Eagle): o CLIP transforma cada imagem num vetor de
 * "como ela parece" (composição, cores, traço, assunto) e imagens com vetores próximos são parecidas de verdade — não só
 * cópias, como o hash antigo achava.
 *
 * - O modelo roda na linha separada 'img' (ia-remoto), com no máximo 2 núcleos, sem travar o Du-Du.
 * - Prepara em segundo plano as imagens da galeria que ainda não têm vetor (das mais novas para as mais antigas), a partir
 *   das miniaturas de 320 px; para durante jogos. ~50 mil imagens levam algumas dezenas de minutos, uma vez só.
 * - Vetores (512 números, Int8 em base64) em %AppData%/dudu-v2/galeria/vetoresImg.json.
 * - porArquivo(arq) / porId(id): as imagens mais parecidas, por nota de 0 a 1.
 */
const fs = require('fs');
const path = require('path');
const banco = require('./banco');

const MODELO = 'Xenova/clip-vit-base-patch32';
const SALVAR_MS = 60000;
const MIN_NOTA = 0.35;   // piso baixo: o que manda é a ordem (as mais parecidas primeiro), não um corte fixo

const _lazy = (f) => { let m = null; return () => { if (m) return m; const x = f(); if (x && Object.keys(x).length) m = x; return x; }; };
const config = _lazy(() => require('../../config-store'));
const rem = _lazy(() => require('../../utils/ia-remoto'));
const gal = _lazy(() => require('./index'));
const _emJogo = () => { try { return require('../../game/game-overlay').isGameMode(); } catch (_) { return false; } };
const _economia = () => { try { return require('../hardware').esperarParado(); } catch (_) { return false; } };   // economizando ou PC em uso (vetor de imagem roda no PC: só com o PC parado)
const _nota = (t) => { try { require('./lentidao').nota(t); } catch (_) {} };

let _vets = null, _dirVets = null;            // Map id -> base64 (Int8)
let _salvaT = null, _sujo = false;
let _st = { pronto: false, carregando: false, pct: 0, erro: '', rodando: false };
let _carregar = null, _rodando = false, _parar = false;
const _falhou = new Set();
let _teste = { pasta: null, modulo: null, espera: null };

/* ---------------- guardar ---------------- */
function _arq() { return path.join(_teste.pasta || banco.dir(), 'vetoresImg.json'); }
function _carrega() {
  const d = _teste.pasta || banco.dir();
  if (_vets && _dirVets === d) return;
  _dirVets = d; _vets = new Map(); _mat = null;
  try { const o = JSON.parse(fs.readFileSync(_arq(), 'utf8')); if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (typeof v === 'string') _vets.set(k, v); } catch (_) {}
}
function _agendaSalvar() {
  _sujo = true;
  if (_salvaT) return;
  _salvaT = setTimeout(() => { _salvaT = null; salvar().catch(() => {}); }, SALVAR_MS);
  if (_salvaT.unref) _salvaT.unref();
}
async function salvar() {
  if (!_sujo || !_vets) return;
  _sujo = false;
  const txt = await banco._jsonEmPedacos(Object.fromEntries(_vets), 'gravar vetoresImg.json');
  const tmp = _arq() + '.tmp';
  await fs.promises.writeFile(tmp, txt);
  await fs.promises.rename(tmp, _arq());
}
function salvarJa() {   // ao fechar o Du-Du
  if (!_sujo || !_vets) return;
  try { fs.writeFileSync(_arq(), JSON.stringify(Object.fromEntries(_vets))); _sujo = false; } catch (_) {}
}

function poe(id, f32) {
  _carrega();
  const q = new Int8Array(f32.length);
  for (let k = 0; k < f32.length; k++) q[k] = Math.max(-127, Math.min(127, Math.round(f32[k] * 127)));
  _vets.set(id, Buffer.from(q.buffer).toString('base64'));
  if (_mat) _matPoe(_mat, id, q);
  _agendaSalvar();
}
function tem(id) { _carrega(); return _vets.has(id); }
function renomeia(v, n) {   // a pasta mudou de lugar: o vetor vai junto com o id novo
  _carrega();
  const b = _vets.get(v);
  if (!b || v === n) return;
  _vets.delete(v); if (_mat) _matTira(_mat, v);
  _vets.set(n, b); if (_mat) _matPoe(_mat, n, _decod(b));
  _agendaSalvar();
}
function tira(id) { _carrega(); if (_vets.delete(id)) { if (_mat) _matTira(_mat, id); _agendaSalvar(); } }
function _decod(b64) { const b = Buffer.from(b64, 'base64'); return new Int8Array(b.buffer, b.byteOffset, b.length); }
function vetor(id) {
  _carrega();
  const b = _vets.get(id);
  if (!b) return null;
  const q = _decod(b), f = new Float32Array(q.length);
  let n = 0; for (let k = 0; k < q.length; k++) { f[k] = q[k]; n += q[k] * q[k]; }
  n = Math.sqrt(n) || 1; for (let k = 0; k < f.length; k++) f[k] /= n;
  return f;
}

/* ---------------- notas (todas numa passada, como banco.pontuador) ---------------- */
let _mat = null;
function _matPoe(m, id, q) {
  if (q.length !== m.D) return;
  let r = m.linha.get(id);
  if (r === undefined) {
    if (m.n === m.cap) {
      const cap = Math.max(1024, m.cap * 2);
      const d = new Int8Array(cap * m.D); d.set(m.dados); m.dados = d;
      const no = new Float32Array(cap); no.set(m.norma); m.norma = no;
      const ok = new Uint8Array(cap); ok.set(m.ok); m.ok = ok;
      m.cap = cap;
    }
    r = m.n++; m.linha.set(id, r); m.ids[r] = id;
  }
  m.dados.set(q, r * m.D);
  let n = 0; for (let k = 0; k < q.length; k++) n += q[k] * q[k];
  m.norma[r] = Math.sqrt(n) || 1; m.ok[r] = 1;
}
function _matTira(m, id) { const r = m.linha.get(id); if (r !== undefined) { m.ok[r] = 0; m.linha.delete(id); } }
function _matriz() {
  if (_mat) return _mat;
  let D = 512;
  for (const b of _vets.values()) { D = Buffer.byteLength(b, 'base64'); break; }
  const m = { D, n: 0, cap: 0, dados: new Int8Array(0), norma: new Float32Array(0), ok: new Uint8Array(0), linha: new Map(), ids: [] };
  for (const [id, b] of _vets) _matPoe(m, id, _decod(b));
  _mat = m;
  return m;
}
/** As imagens mais parecidas com o vetor qv (normalizado): [{ id, nota }], da maior nota para a menor. */
function maisParecidas(qv, { lim = 300, tirar = null, min = MIN_NOTA } = {}) {
  _carrega();
  const m = _matriz(), D = m.D, L = Math.min(D, qv.length);
  const out = [];
  for (let r = 0; r < m.n; r++) {
    if (!m.ok[r]) continue;
    const o = r * D;
    let s = 0;
    for (let k = 0; k < L; k++) s += m.dados[o + k] * qv[k];
    s /= m.norma[r];
    if (s >= min && m.ids[r] !== tirar) out.push({ id: m.ids[r], nota: s });
  }
  out.sort((a, b) => b.nota - a.nota);
  return out.slice(0, lim);
}

/* ---------------- modelo ---------------- */
function _cacheDir() {
  if (_teste.pasta) return path.join(_teste.pasta, 'ml-cache');
  try { return path.join(require('electron').app.getPath('userData'), 'ml-cache'); } catch (_) { return path.join(banco.dir(), '..', 'ml-cache'); }
}
function carregar() {
  if (_st.pronto) return Promise.resolve(true);
  if (_carregar) return _carregar;
  _st.carregando = true; _st.erro = ''; _st.pct = 0;
  const arquivos = new Map();
  _carregar = rem().img.carregar({ modelo: MODELO, cacheDir: _cacheDir(), threads: 2 }, (p) => {
    arquivos.set(p.file, p);
    let l = 0, t = 0; for (const a of arquivos.values()) { l += a.loaded; t += a.total; }
    _st.pct = t ? Math.floor((l / t) * 100) : 0;
  }).then(() => { _st.pronto = true; _nota('busca por imagem: modelo pronto na linha separada'); return true; })
    .catch((e) => { _st.erro = String((e && e.message) || e).slice(0, 200); _nota('busca por imagem: o modelo não carregou — ' + _st.erro); return false; })
    .finally(() => { _st.carregando = false; _carregar = null; });
  return _carregar;
}
async function _embedArq(arq) {
  try { return await rem().img.embed(arq); }
  catch (e) {
    if ((e && e.morto) || /não carregado/.test(String(e && e.message))) { _st.pronto = false; if (await carregar()) return rem().img.embed(arq); }
    throw e;
  }
}

/* ---------------- preparar a galeria em segundo plano ---------------- */
const _ligado = () => { try { return config().get('galeria.buscaImagem', true) !== false; } catch (_) { return true; } };
const _dorme = (ms) => new Promise((r) => { const t = setTimeout(r, _teste.espera != null ? Math.min(ms, _teste.espera) : ms); if (t.unref && !_teste.pasta) t.unref(); });
function _proxima() {
  let melhor = null;
  for (const i of banco.todos()) {
    if (_vets.has(i.id) || _falhou.has(i.id) || i.semMini) continue;
    if (!melhor || (i.add || 0) > (melhor.add || 0)) melhor = i;
  }
  return melhor;
}
async function iniciar() {
  if (_rodando || !_ligado()) return;
  _rodando = true; _parar = false; _st.rodando = true;
  try {
    _carrega();
    if (!_proxima()) return;
    /* espera a vez (jogo, economia, PC em uso) ANTES de carregar o modelo: antes carregava os 300–400 MB logo ao abrir
     * o Du-Du e ficava esperando com ele na memória */
    while (!_parar && (_emJogo() || _economia())) await _dorme(15000);
    if (_parar || !(await carregar())) return;
    let desdeSalvar = 0;
    while (!_parar) {
      if (_emJogo() || _economia()) { await _dorme(15000); continue; }   // jogo aberto, economizando ou PC em uso
      const i = _proxima();
      if (!i) break;
      let arq = null;
      try { arq = _teste.arquivo ? _teste.arquivo(i) : gal().miniaturaArquivo(i.id); } catch (_) {}
      if (!arq) { _falhou.add(i.id); continue; }
      try {
        const f = await _embedArq(arq);
        if (f && f.length) poe(i.id, f); else _falhou.add(i.id);
      } catch (e) {
        _falhou.add(i.id);
        if (e && e.morto && !_st.pronto) { await _dorme(10000); }
      }
      if (++desdeSalvar >= 500) { desdeSalvar = 0; salvar().catch(() => {}); }
      await _dorme(15);   // folga: o Du-Du continua leve
    }
    await salvar().catch(() => {});
  } finally { _rodando = false; _st.rodando = false; }
}
function parar() { _parar = true; }

function estado() {   // não lê o arquivo dos vetores (36 MB) só para a tela: conta o que já está na memória
  const total = banco.todos().length;
  return { ligado: _ligado(), pronto: _st.pronto, carregando: _st.carregando, pct: _st.pct, erro: _st.erro, rodando: _st.rodando, feitos: _vets ? Math.min(_vets.size, total) : null, total };
}

/* ---------------- buscar ---------------- */
async function porArquivo(arq, lim = 300) {
  if (!(await carregar())) return { ok: false, msg: 'O modelo da busca por imagem não carregou' + (_st.erro ? ': ' + _st.erro : '.') };
  const qv = await _embedArq(arq);
  return { ok: true, lista: maisParecidas(qv, { lim }) };
}
/** CLIP texto→imagem: as imagens que mais parecem com uma frase em inglês ("a picture of hands"). Não precisa
 *  do modelo de visão (os vetores das imagens já estão prontos), só da parte de texto (baixa uma vez, ~60 MB). */
async function porTexto(en, lim = 3000) {
  const t = String(en || '').trim().slice(0, 120);
  if (!t) return { ok: false, msg: 'Sem termo em inglês para olhar as imagens.' };
  _carrega();
  if (!_vets || !_vets.size) return { ok: false, msg: 'A busca por imagem ainda não preparou nenhuma imagem.' };
  let vs;
  try { vs = await rem().img.texto(['a picture of ' + t, t], { modelo: MODELO, cacheDir: _cacheDir(), threads: 2 }); }
  catch (e) { _nota('sugerir tag: a parte de texto do CLIP não carregou — ' + ((e && e.message) || e)); return { ok: false, msg: 'Não consegui carregar a parte do modelo que lê texto (' + String((e && e.message) || e).slice(0, 120) + ').' }; }
  const D = vs[0].length, qv = new Float32Array(D);
  for (const v of vs) for (let k = 0; k < D; k++) qv[k] += v[k];
  let n = 0; for (let k = 0; k < D; k++) n += qv[k] * qv[k];
  n = Math.sqrt(n) || 1; for (let k = 0; k < D; k++) qv[k] /= n;
  return { ok: true, lista: maisParecidas(qv, { lim, min: -1 }), feitas: _vets.size };
}
async function porId(id, lim = 300) {
  let qv = vetor(id);
  if (!qv) {
    if (!(await carregar())) return { ok: false, msg: 'O modelo da busca por imagem não carregou.' };
    let arq = null;
    try { arq = _teste.arquivo ? _teste.arquivo(banco.pega(id)) : gal().miniaturaArquivo(id); } catch (_) {}
    if (!arq) return { ok: false, msg: 'Não achei o arquivo dessa imagem.' };
    const f = await _embedArq(arq);
    poe(id, f);
    qv = vetor(id);
  }
  return { ok: true, lista: maisParecidas(qv, { lim, tirar: id }) };
}

module.exports = {
  MODELO, renomeia, iniciar, parar, estado, porArquivo, porId, porTexto, maisParecidas, poe, tem, tira, vetor, salvar, salvarJa, carregar,
  _teste: { set: (o) => { Object.assign(_teste, o); _vets = null; _mat = null; _st = { pronto: false, carregando: false, pct: 0, erro: '', rodando: false }; _falhou.clear(); } }
};
