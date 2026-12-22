'use strict';
/**
 * @module features/busca-arquivos/marcador
 * @description Marca com IA as PASTAS pessoais (pelo contexto do que tem dentro) e os PROGRAMAS instalados (pelo que
 * fazem), para a barra achar sem lembrar o nome: "refs de armadura" → a pasta; "gravar tela" → o OBS.
 *
 * - IA paga do OpenRouter (padrão Gemini 2.5 Flash-Lite), com teto em US$: antes de cada pedido reserva o custo máximo
 *   estimado, então não passa do teto. O custo vem do próprio OpenRouter (usage.cost).
 * - Só texto, em lotes (40 programas ou 8 pastas por pedido): nomes dos arquivos e subpastas, as tags que a Galeria já
 *   deu às imagens da pasta e um pedaço do texto dos documentos já lidos. Nada de abrir arquivo.
 * - Guardado em <userData>/busca-arquivos/marcas.json. Pasta que mudou bastante (quantidade de arquivos ±25% ou outras
 *   subpastas) é marcada de novo na próxima vez; programa novo também.
 *
 *   iniciar({ limite, oque: 'tudo'|'pastas'|'programas' }) / parar() / estado() / textoEstado() / procura(palavras)
 */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const config = require('../../config-store');

const MODELO_PADRAO = 'google/gemini-2.5-flash-lite';
const LOTE_PROG = 40, LOTE_PASTA = 8, PARALELOS = 6, TENTATIVAS = 4;

let _fetch = (...a) => fetch(...a);
const _chave = () => { try { return require('../../ai/openrouter-client').chave(); } catch (_) { return ''; } };
const tira = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/* ---------- dados ---------- */
let _dados = null, _salvaT = null;
const _arq = () => path.join(app.getPath('userData'), 'busca-arquivos', 'marcas.json');
function dados() {
  if (_dados) return _dados;
  try { _dados = JSON.parse(fs.readFileSync(_arq(), 'utf8')); } catch (_) { _dados = null; }
  if (!_dados || typeof _dados !== 'object') _dados = { v: 1 };
  _dados.pastas = _dados.pastas || {};
  _dados.programas = _dados.programas || {};
  _indice = null;
  return _dados;
}
function salvar(agora) {
  clearTimeout(_salvaT);
  const f = () => { try { fs.mkdirSync(path.dirname(_arq()), { recursive: true }); const tmp = _arq() + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(_dados)); fs.renameSync(tmp, _arq()); } catch (e) { console.warn('[marcar] não salvei:', e && e.message); } };
  if (agora) f(); else _salvaT = setTimeout(f, 1500);
}

/* ---------- busca nas marcas (texto já sem acento, guardado junto) ---------- */
let _indice = null;
function _monta() {
  const d = dados(), l = [];
  for (const [k, v] of Object.entries(d.programas)) if (v && v.t) l.push({ tipo: 'programa', k, v, txt: tira([v.nome].concat(v.t, v.d || '').join(' | ')) });
  for (const [k, v] of Object.entries(d.pastas)) if (v && v.t) l.push({ tipo: 'pasta', k, v, txt: tira([path.basename(v.p || k)].concat(v.t, v.d || '').join(' | ')) });
  _indice = l;
  return l;
}
/** palavras (sem "acha") → { programas: [{k, nome, t, d}], pastas: [{caminho, t, d}] } com todas as palavras nas tags/frase/nome */
function procura(palavras, lim) {
  const pal = (palavras || []).map(tira).filter((w) => w.length >= 2);
  if (!pal.length) return { programas: [], pastas: [] };
  const l = _indice || _monta();
  const prog = [], pastas = [];
  for (const x of l) {
    if (!pal.every((w) => x.txt.includes(w))) continue;
    if (x.tipo === 'programa') prog.push({ k: x.k, nome: x.v.nome, t: x.v.t, d: x.v.d || '' });
    else pastas.push({ caminho: x.v.p || x.k, t: x.v.t, d: x.v.d || '' });
  }
  lim = lim || 6;
  return { programas: prog.slice(0, lim), pastas: pastas.slice(0, lim) };
}

/* ---------- busca pelo SENTIDO (machine learning local, de graça) ----------
 * Com o "Machine Learning Local" ligado, cada marca (nome + tags + frase) vira um vetor de 384 números pelo mesmo
 * modelo pequeno que o Du-Du já usa (MiniLM, roda num processo à parte). A busca compara o sentido da frase com eles:
 * "gravação de tela" acha o OBS marcado "gravar tela"; "fotos da viagem" acha a pasta "férias na praia".
 * Vetores guardados em marcas-vec.json (Int8, ~400 bytes por marca); só calcula o que é novo ou mudou. */
let _vec = null, _vecSujo = false, _vecRodando = false;
const _vecArq = () => path.join(app.getPath('userData'), 'busca-arquivos', 'marcas-vec.json');
const _ml = () => { try { const m = require('../../ai/ml-brain'); return m.isEnabled() && m.isReady() ? m : null; } catch (_) { return null; } };
const _assina = (txt) => { let h = 0; for (let i = 0; i < txt.length; i++) h = (h * 31 + txt.charCodeAt(i)) | 0; return txt.length + ':' + h; };
function _vetores() {
  if (_vec) return _vec;
  _vec = new Map();
  try { const o = JSON.parse(fs.readFileSync(_vecArq(), 'utf8')); for (const [k, v] of Object.entries(o.v || {})) _vec.set(k, { a: v.a, q: Int8Array.from(Buffer.from(v.q, 'base64')) }); } catch (_) {}
  return _vec;
}
function _salvaVetores() {
  if (!_vecSujo) return;
  try {
    const o = { v: {} };
    for (const [k, v] of _vec) o.v[k] = { a: v.a, q: Buffer.from(v.q.buffer, v.q.byteOffset, v.q.byteLength).toString('base64') };
    fs.mkdirSync(path.dirname(_vecArq()), { recursive: true });
    const tmp = _vecArq() + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(o)); fs.renameSync(tmp, _vecArq()); _vecSujo = false;
  } catch (e) { console.warn('[marcar] vetores:', e && e.message); }
}
const _chaveVec = (x) => x.tipo + ':' + x.k;
/** calcula (devagar, em segundo plano) os vetores que faltam; sem o ML ligado e pronto, não faz nada */
async function preparaSentido() {
  if (_vecRodando) return;
  const m = _ml();
  if (!m) return;
  _vecRodando = true;
  try {
    const V = _vetores(), l = _indice || _monta(), vivos = new Set();
    let n = 0;
    for (const x of l) {
      const ch = _chaveVec(x), txt = x.txt.slice(0, 300), a = _assina(txt);
      vivos.add(ch);
      const v = V.get(ch);
      if (v && v.a === a) continue;
      let gameMode = false; try { gameMode = require('../../game/game-overlay').isGameMode(); } catch (_) {}
      if (!gameMode) { try { gameMode = require('../hardware').economizando(); } catch (_) {} }   // teto de RAM: também espera
      if (gameMode) break;   // jogo aberto: continua outra hora
      /* calcular vetor roda no PC: espera o PC ficar parado (volta a olhar a cada 20 s) */
      for (;;) { let esp = false; try { esp = require('../hardware').esperarParado(); } catch (_) {} if (!esp) break; await new Promise((r) => { const t = setTimeout(r, 20000); if (t.unref) t.unref(); }); }
      const e = await m.embed(txt);
      if (!e) continue;
      V.set(ch, { a, q: Int8Array.from(e, (f) => Math.max(-127, Math.min(127, Math.round(f * 127)))) });
      _vecSujo = true;
      if (++n % 200 === 0) _salvaVetores();
      await new Promise((s) => setTimeout(s, 5));
    }
    for (const k of [...V.keys()]) if (!vivos.has(k)) { V.delete(k); _vecSujo = true; }
    _salvaVetores();
    if (n) console.log('[marcar] sentido: ' + n + ' marca(s) prontas para a busca pelo sentido');
  } catch (e) { console.warn('[marcar] sentido:', e && e.message); }
  _vecRodando = false;
}
/** frase → marcas mais parecidas pelo sentido (só com o ML ligado e os vetores prontos) */
async function procuraSentido(texto, lim, min) {
  const m = _ml();
  if (!m || !String(texto || '').trim()) return { programas: [], pastas: [] };
  const V = _vetores();
  if (!V.size) { preparaSentido(); return { programas: [], pastas: [] }; }
  const e = await m.embed(String(texto).slice(0, 200));
  if (!e) return { programas: [], pastas: [] };
  const l = _indice || _monta(), notas = [];
  for (const x of l) {
    const v = V.get(_chaveVec(x));
    if (!v) continue;
    let s = 0; for (let i = 0; i < e.length; i++) s += e[i] * v.q[i];
    notas.push([s / 127, x]);
  }
  notas.sort((a, b) => b[0] - a[0]);
  const corte = min || 0.5, prog = [], pastas = [];
  for (const [s, x] of notas) {
    if (s < corte) break;
    if (x.tipo === 'programa' && prog.length < (lim || 4)) prog.push({ k: x.k, nome: x.v.nome, t: x.v.t, d: x.v.d || '', sentido: s });
    else if (x.tipo === 'pasta' && pastas.length < (lim || 4)) pastas.push({ caminho: x.v.p || x.k, t: x.v.t, d: x.v.d || '', sentido: s });
  }
  if (V.size < l.length) preparaSentido();   // marcas novas ainda sem vetor: calcula aos poucos
  return { programas: prog, pastas };
}

/* ---------- estado ---------- */
let _st = { rodando: false, fase: '', progFeitos: 0, progTotal: 0, pastasFeitas: 0, pastasTotal: 0, gasto: 0, limite: 0, modelo: '', erro: '', msg: '', inicio: 0, fim: 0 };
let _parar = false, _reservado = 0, _precos = null;
function estado() { return Object.assign({}, _st); }
function textoEstado() {
  const d = dados(), np = Object.keys(d.pastas).length, ng = Object.keys(d.programas).length;
  const base = 'Marcadas com IA: ' + ng + ' programas e ' + np.toLocaleString('pt-BR') + ' pastas.';
  if (_st.rodando && _st.fase === 'lista') return base + ' Esperando a lista de arquivos ficar pronta para marcar as pastas.';
  if (_st.rodando) return base + ' Marcando agora (' + (_st.fase === 'programas' ? 'programas ' + _st.progFeitos + '/' + _st.progTotal : 'pastas ' + _st.pastasFeitas + '/' + _st.pastasTotal) + ', US$ ' + _st.gasto.toFixed(3) + ' de ' + _st.limite.toFixed(2) + ').';
  return base + (_st.msg ? ' ' + _st.msg : '');
}

async function _carregaPrecos(modelo) {
  try {
    const r = await _fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(15000) });
    const d = await r.json();
    const m = ((d && d.data) || []).find((x) => x.id === modelo);
    if (!m) return null;
    const p = m.pricing || {};
    return { prompt: +p.prompt || 0, completion: +p.completion || 0 };
  } catch (_) { return null; }
}
/* custo máximo de um pedido (reserva): ~5 mil tokens de entrada + 2,5 mil de saída, com folga */
const _reserva = () => (_precos ? 5200 * _precos.prompt + 2600 * _precos.completion : 0.003);
const _custo = (u) => (u && Number.isFinite(+u.cost) && +u.cost > 0 ? +u.cost : (_precos && u ? (+u.prompt_tokens || 0) * _precos.prompt + (+u.completion_tokens || 0) * _precos.completion : _reserva()));

const SIS_PROG = 'Você cataloga programas e jogos instalados num PC para uma busca em português. Para cada item, diga o que ele é e para que serve, ' +
  'em 4 a 10 tags curtas e minúsculas que alguém digitaria para achá-lo sem lembrar o nome (ex.: OBS Studio → "gravar tela", "transmitir", "live", "streaming", "captura de video"; ' +
  'Clip Studio Paint → "desenhar", "ilustracao", "manga", "pintura digital"). Misture português e os termos em inglês mais usados. Jogo: "jogo" + gênero. ' +
  'Se não conhecer o programa, deduza pelo nome e use poucas tags. frase: até 10 palavras em português. Responda só JSON: {"itens":[{"i":0,"tags":["..."],"frase":"..."}]}';
const SIS_PASTA = 'Você cataloga PASTAS de um PC para uma busca em português, pelo contexto do que tem dentro (nomes de arquivos e subpastas, tags de imagens, trechos de texto). ' +
  'Para cada pasta, dê 4 a 10 tags curtas e minúsculas sobre o ASSUNTO e o tipo de conteúdo (ex.: "refs de pose", "armadura", "commissions", "trabalho da faculdade", "prints de jogo", "fotos de viagem"), ' +
  'misturando português e inglês quando comum, e uma frase de até 12 palavras em português dizendo o que tem lá. Não repita só o nome da pasta; não invente o que não dá para deduzir. ' +
  'Responda só JSON: {"itens":[{"i":0,"tags":["..."],"frase":"..."}]}';

function _limpaTags(l) {
  return [...new Set((Array.isArray(l) ? l : []).map((x) => String(x || '').toLowerCase().trim().replace(/\s+/g, ' ')).filter((x) => x && x.length <= 40))].slice(0, 12);
}

async function _pedido(sistema, texto) {
  const body = { model: _st.modelo, messages: [{ role: 'system', content: sistema }, { role: 'user', content: texto }], max_tokens: 2400, temperature: 0.2, response_format: { type: 'json_object' }, usage: { include: true } };
  let res, data;
  try {
    res = await _fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + _chave(), 'X-Title': 'Du-Du busca' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(90000)
    });
    data = await res.json().catch(() => null);
  } catch (_) { return { ok: false, rede: true }; }
  if (res.status === 401) return { ok: false, fatal: 'A chave do OpenRouter não foi aceita.' };
  if (res.status === 402) return { ok: false, fatal: 'Acabou o crédito no OpenRouter.' };
  if (res.status === 403) return { ok: false, fatal: 'O OpenRouter recusou (limite da conta ou da chave).' };
  if (res.status === 404) return { ok: false, fatal: 'O OpenRouter não achou o modelo "' + _st.modelo + '".' };
  if (res.status === 429 || res.status >= 500) return { ok: false, freio: true };
  const custo = data && data.usage ? _custo(data.usage) : 0;
  const ch = data && data.choices && data.choices[0];
  const txt = String((ch && ch.message && ch.message.content) || '');
  let j = null;
  try { j = JSON.parse(txt.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (_) { const m = /\{[\s\S]*\}/.exec(txt); if (m) { try { j = JSON.parse(m[0]); } catch (_e) { j = null; } } }
  if (!j || !Array.isArray(j.itens)) return { ok: false, custo, erro: 'resposta fora do formato' };
  return { ok: true, custo, itens: j.itens };
}

/* roda uma fila de lotes com N ao mesmo tempo, respeitando o teto */
async function _roda(lotes, sistema, aplica) {
  let i = 0, fatal = '';
  const um = async () => {
    while (!_parar && !fatal && i < lotes.length) {
      if (_st.gasto + _reservado + _reserva() > _st.limite) { _st.msg = 'Chegou no teto de US$ ' + _st.limite.toFixed(2) + '.'; _parar = true; break; }
      const lote = lotes[i++];
      let r = null;
      for (let t = 0; t < TENTATIVAS && !_parar; t++) {
        _reservado += _reserva();
        try { r = await _pedido(sistema, lote.texto); } finally { _reservado -= _reserva(); }
        if (r.custo) _st.gasto += r.custo;
        if (r.ok || r.fatal) break;
        await new Promise((s) => setTimeout(s, r.freio ? 4000 * (t + 1) : 1500));
      }
      if (r && r.fatal) { fatal = r.fatal; break; }
      if (r && r.ok) aplica(lote, r.itens);
      else _st.erro = (r && r.erro) || 'falhou';
    }
  };
  await Promise.all(Array.from({ length: PARALELOS }, um));
  if (fatal) { _st.erro = fatal; _st.msg = fatal; _parar = true; }
}

/* ---------- programas ---------- */
function _programas() {
  let idx = [];
  try { idx = require('../game-launcher').appsIndex(); } catch (_) { idx = []; }
  const vistos = new Map();
  for (const a of idx) {
    const k = String(a.key || '').trim();
    if (!k || vistos.has(k) || /uninstall|desinstal|read ?me|leia-me|help|ajuda|website|site oficial|manual|license|licen[cç]a|changelog|release notes/i.test(a.nome)) continue;
    vistos.set(k, a);
  }
  return vistos;
}
async function _marcaProgramas() {
  const d = dados(), lista = [..._programas().entries()].filter(([k, a]) => !d.programas[k] || d.programas[k].nome !== a.nome);
  _st.fase = 'programas'; _st.progTotal = lista.length; _st.progFeitos = 0;
  const lotes = [];
  for (let i = 0; i < lista.length; i += LOTE_PROG) {
    const parte = lista.slice(i, i + LOTE_PROG);
    lotes.push({ parte, texto: parte.map(([, a], n) => n + '. ' + a.nome + (a.steam ? ' (jogo da Steam)' : a.epic ? ' (jogo da Epic)' : '')).join('\n') });
  }
  await _roda(lotes, SIS_PROG, (lote, itens) => {
    for (const it of itens) {
      const par = lote.parte[+it.i];
      if (!par) continue;
      d.programas[par[0]] = { nome: par[1].nome, t: _limpaTags(it.tags), d: String(it.frase || '').slice(0, 120), q: Date.now() };
      _st.progFeitos++;
    }
    _indice = null; salvar();
  });
}

/* ---------- pastas ---------- */
function _tagsGaleriaPorPasta() {
  const m = new Map();
  try {
    for (const i of require('../galeria/banco').todos()) {
      const tags = (i.ia && Array.isArray(i.ia.pt) && i.ia.pt) || [];
      if (!i.path || !tags.length) continue;
      const dir = path.dirname(String(i.path)).toLowerCase();
      let c = m.get(dir); if (!c) { c = new Map(); m.set(dir, c); }
      for (const t of tags.slice(0, 15)) c.set(t, (c.get(t) || 0) + 1);
    }
  } catch (_) { /* Galeria não carregada: segue só com os nomes */ }
  return m;
}
async function _marcaPastas(lista) {
  const d = dados();
  const gal = _tagsGaleriaPorPasta();
  const falta = lista.filter((p) => {
    const v = d.pastas[p.k];
    if (!v || !v.m) return true;
    return Math.abs((v.m.n || 0) - p.n) > Math.max(3, 0.25 * (v.m.n || 0)) || (v.m.s || 0) !== p.subs.length;
  });
  _st.fase = 'pastas'; _st.pastasTotal = falta.length; _st.pastasFeitas = 0;
  const lotes = [];
  for (let i = 0; i < falta.length; i += LOTE_PASTA) {
    const parte = falta.slice(i, i + LOTE_PASTA);
    const texto = parte.map((p, n) => {
      const g = gal.get(p.k);
      const tg = g ? [...g.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map((x) => x[0]).join(', ') : '';
      return '### ' + n + '\nPasta: ' + p.p.replace(/^[a-z]:\\users\\[^\\]+\\/i, '~\\') + '\n' +
        (p.subs.length ? 'Subpastas: ' + p.subs.slice(0, 20).join(', ') + '\n' : '') +
        'Arquivos (' + p.n + '): ' + p.arquivos.slice(0, 40).join(', ') + '\n' +
        (tg ? 'Tags das imagens: ' + tg + '\n' : '') +
        (p.textos.length ? 'Trechos de documentos: ' + p.textos.map((x) => x.slice(0, 220)).join(' / ') + '\n' : '');
    }).join('\n');
    lotes.push({ parte, texto });
  }
  await _roda(lotes, SIS_PASTA, (lote, itens) => {
    for (const it of itens) {
      const p = lote.parte[+it.i];
      if (!p) continue;
      d.pastas[p.k] = { p: p.p, t: _limpaTags(it.tags), d: String(it.frase || '').slice(0, 140), m: { n: p.n, s: p.subs.length }, q: Date.now() };
      _st.pastasFeitas++;
    }
    _indice = null; salvar();
  });
}

/**
 * Começa a marcar. o.pastas(): Promise da lista de pastas do índice (vem do index.js, que pergunta ao processo da busca).
 * o.oque: 'tudo' | 'pastas' | 'programas'; o.limite em US$.
 */
async function iniciar(o) {
  o = o || {};
  if (_st.rodando) return { ok: false, msg: 'Já estou marcando. ' + textoEstado() };
  if (!_chave()) return { ok: false, msg: 'Precisa da chave do OpenRouter (Configurações → IA).' };
  const limite = Math.max(0.05, Math.min(20, +o.limite || +config.get('arquivos.marcar.limite', 1) || 1));
  const modelo = String(config.get('arquivos.marcar.modelo', MODELO_PADRAO) || MODELO_PADRAO);
  _precos = await _carregaPrecos(modelo);
  _parar = false; _reservado = 0;
  _st = { rodando: true, fase: '', progFeitos: 0, progTotal: 0, pastasFeitas: 0, pastasTotal: 0, gasto: 0, limite, modelo, erro: '', msg: '', inicio: Date.now(), fim: 0 };
  const oque = o.oque || 'tudo';
  (async () => {
    try {
      if (oque !== 'pastas') await _marcaProgramas();
      if (oque !== 'programas' && !_parar && o.pastas) {
        _st.fase = 'lista';
        const lista = await o.pastas();
        if (lista && lista.length) await _marcaPastas(lista);
        else if (!_st.msg) _st.msg = 'A lista de arquivos ainda não está pronta para as pastas.';
      }
    } catch (e) { _st.erro = String((e && e.message) || e); }
    _st.rodando = false; _st.fim = Date.now();
    if (!_st.msg) _st.msg = _parar ? 'Parado.' : 'Terminei: ' + _st.progFeitos + ' programas e ' + _st.pastasFeitas + ' pastas, US$ ' + _st.gasto.toFixed(3) + '.';
    salvar(true);
    console.log('[marcar] ' + _st.msg);
    setTimeout(() => { preparaSentido().catch(() => {}); }, 3000);   // vetores das marcas novas (ML local, de graça)
    try { if (o.aoTerminar) o.aoTerminar(estado()); } catch (_) {}
  })();
  return { ok: true, msg: 'Comecei a marcar ' + (oque === 'tudo' ? 'programas e pastas' : oque) + ' com IA (até US$ ' + limite.toFixed(2) + '). "status marcação" mostra o andamento.' };
}
function parar() { if (_st.rodando) { _parar = true; _st.msg = 'Parado.'; return { ok: true, msg: 'Parando a marcação.' }; } return { ok: true, msg: 'Não estou marcando nada agora.' }; }

module.exports = { preparaSentido, procuraSentido, iniciar, parar, estado, textoEstado, procura, dados, _programas, MODELO_PADRAO, _teste: { setFetch: (f) => { _fetch = f; }, reset: () => { _dados = null; _indice = null; }, limpaTags: _limpaTags } };
