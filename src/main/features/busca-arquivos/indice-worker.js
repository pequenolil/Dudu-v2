'use strict';
/**
 * Processo separado (utilityProcess, prioridade baixa) que guarda o índice de nomes dos arquivos e responde buscas.
 * Também guarda, devagar e em segundo plano, o TEXTO dos documentos (conteudo.json, ao lado do índice): assim "o pdf que
 * fala de aluguel" procura em todos os documentos lidos, não só nos 40 mais novos.
 * Mensagens do principal: { tipo: 'iniciar', arquivo, raizes, ignorar, idadeMax } | { tipo: 'buscar', id, q, lim, espiar, ms }
 *                        | { tipo: 'pausa', on } | { tipo: 'revarrer' }
 * Respostas: { tipo: 'estado', ... } | { tipo: 'resultado', id, itens }
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const N = require('./nucleo');
const E = require('./espiar');

try { os.setPriority(0, os.constants.priority.PRIORITY_LOW); } catch (_) {}
const port = process.parentPort;
const manda = (m) => { try { port.postMessage(m); } catch (_) {} };

let ix = null, cfg = null, pausado = false, varrendo = false;
const extra = { add: new Map(), fora: new Set() };
const est = { fase: 'parado', pastas: 0, arquivos: 0, quando: 0, erro: '' };
const estado = () => manda(Object.assign({ tipo: 'estado' }, est, { extras: extra.add.size }));
let _soltaPausa = [];
const pausa = () => (pausado ? new Promise((r) => _soltaPausa.push(r)) : Promise.resolve());
/* ler documentos: espera também o PC ficar parado (o principal manda 'pausaDocs') */
let pausadoDocs = false, _soltaDocs = [];
const pausaDocs = () => (pausadoDocs ? new Promise((r) => _soltaDocs.push(r)) : Promise.resolve());

async function varreTudo() {
  if (varrendo) return;
  varrendo = true; est.fase = ix ? 'atualizando' : 'varrendo'; est.pastas = 0; estado();
  try {
    const novo = await N.varrer(cfg.raizes, { ignorar: cfg.ignorar, pausa, progresso: (n) => { est.pastas = n; estado(); } });
    ix = novo; extra.add.clear(); extra.fora.clear();
    est.arquivos = ix.fins.length; est.pastas = ix.dFins.length; est.quando = ix.quando; est.fase = 'pronto'; est.erro = '';
    { const t = setTimeout(lerDocumentos, 30000); if (t.unref) t.unref(); }
    try { fs.mkdirSync(path.dirname(cfg.arquivo), { recursive: true }); const tmp = cfg.arquivo + '.tmp'; fs.writeFileSync(tmp, N.serializa(ix)); fs.renameSync(tmp, cfg.arquivo); } catch (e) { est.erro = 'não salvei o índice: ' + e.message; }
  } catch (e) { est.erro = String((e && e.message) || e); est.fase = ix ? 'pronto' : 'erro'; }
  varrendo = false; estado();
}

/* avisos do Windows: arquivo novo, renomeado ou apagado → só a camada de cima muda */
const _pend = new Set(); let _pendT = null;
const ignorado = (p) => p.toLowerCase().split(/[\\/]/).some((s) => N.IGNORAR.has(s) || (cfg.ignorar || []).includes(s));
function vigia() {
  for (const r of cfg.raizes) {
    try {
      fs.watch(r, { recursive: true, persistent: false }, (_ev, rel) => {
        if (!rel) return;
        const p = path.join(r, String(rel));
        if (ignorado(p)) return;
        _pend.add(p);
        if (!_pendT) _pendT = setTimeout(aplica, 2500);
      }).on('error', () => {});
    } catch (_) { /* disco sem suporte a aviso: a conferência periódica pega */ }
  }
}
function aplica() {
  _pendT = null;
  const l = [..._pend]; _pend.clear();
  for (const p of l) {
    const k = p.toLowerCase();
    let st = null; try { st = fs.statSync(p); } catch (_) { st = null; }
    if (st && st.isFile()) { extra.add.set(k, 1); extra.fora.delete(k); if (E.ESPIAVEIS.has(k.slice(k.lastIndexOf('.') + 1))) { _novosDocs.add(k); _agendaDocs(); } }
    else if (!st) { extra.add.delete(k); extra.fora.add(k); if (doc.mapa.delete(k)) doc.sujo = true; }
  }
  if (extra.add.size + extra.fora.size > 50000) varreTudo();   // muita mudança: refaz a lista
}

async function busca(m) {
  const q = m.q || {}, lim = Math.max(1, Math.min(100, m.lim || 30));
  let l = N.buscar(ix, q, extra, lim);
  const cheio = l.cheio || null;
  /* achou pouco: tenta com erro de digitação / sem acento */
  if (l.length < 3 && (q.palavras || []).length) {
    const ja = new Set(l.map((r) => r.caminho));
    for (const r of N.buscarAproximado(ix, q, extra, lim, m.ms || 600)) if (!ja.has(r.caminho)) l.push(r);
  }
  /* data/tamanho só destes (e some quem não existe mais) */
  const comData = [];
  let i = 0;
  const um = async () => {
    while (i < l.length) {
      const r = l[i++];
      try {
        const st = await fs.promises.stat(r.caminho);
        if (q.desde && st.mtimeMs < q.desde) continue;
        if (q.ate && st.mtimeMs >= q.ate) continue;
        const dias = (Date.now() - st.mtimeMs) / 86400000;
        r.pontos += dias < 2 ? 18 : dias < 7 ? 12 : dias < 30 ? 6 : 0;
        r.quando = st.mtimeMs; r.tamanho = st.isFile() ? st.size : 0;
        comData.push(r);
      } catch (_) { extra.fora.add(r.caminho); }
    }
  };
  await Promise.all([um(), um(), um(), um(), um(), um()]);
  comData.sort((a, b) => b.pontos - a.pontos || (b.quando || 0) - (a.quando || 0));
  const top = N.tiraCopias(comData).slice(0, lim);   // cópia igual noutra pasta/disco: só a melhor (C: primeiro)
  for (const r of top) {   // nome com as maiúsculas de verdade
    try { const real = await fs.promises.realpath(r.caminho); r.caminho = real; r.nome = path.basename(real); r.pasta = path.dirname(real); } catch (_) {}
  }
  /* documentos já lidos em segundo plano: procura no texto guardado (rápido) */
  if ((q.palavras || []).length && (m.espiar ? top.length < lim : !top.length)) {
    const ja = new Set(top.map((r) => r.caminho.toLowerCase()));
    for (const r of buscaNoGuardado(q, m.espiar ? 8 : 4)) {
      if (ja.has(r.caminho.toLowerCase()) || top.length >= lim) continue;
      try { r.caminho = await fs.promises.realpath(r.caminho); } catch (_) { continue; }
      r.nome = path.basename(r.caminho); r.pasta = path.dirname(r.caminho);
      top.push(r);
    }
  }
  /* o nome não bastou: uma olhada no texto dos candidatos mais prováveis */
  let lidos = 0;
  if (m.espiar && (q.palavras || []).length && top.length < 3) {
    const conteudo = await espiaConteudo(q, top);
    lidos = conteudo.lidos || 0;
    const ja = new Set(top.map((r) => r.caminho.toLowerCase()));
    for (const r of conteudo) if (!ja.has(r.caminho.toLowerCase()) && top.length < lim) top.push(r);
  }
  manda({ tipo: 'resultado', id: m.id, itens: top, espiados: lidos, cheio, estado: { fase: est.fase, arquivos: est.arquivos, pastas: est.pastas } });
}

/* candidatos para espiar: arquivos de texto/office/pdf (do tipo pedido, se houver), das pastas de sempre primeiro, os mais novos */
async function espiaConteudo(q) {
  if (!ix) return [];
  const pode = [...E.ESPIAVEIS].filter((x) => !q.tipo || q.tipo === 'documento' || (q.tipo.startsWith('.') ? q.tipo.slice(1) === x : (N.TIPOS[q.tipo] || []).includes(x)));
  if (!pode.length) return [];
  const pref = [], outros = [];
  for (const ext of pode) {
    const kb = Buffer.from('.' + ext + '\n');
    let pos = 0;
    while ((pos = ix.nomes.indexOf(kb, pos)) !== -1 && pref.length + outros.length < 20000) {
      const fim = pos + kb.length - 1;
      let lo = 0, hi = ix.fins.length - 1; while (lo < hi) { const md = (lo + hi) >> 1; if (ix.fins[md] < fim) lo = md + 1; else hi = md; }
      if (ix.fins[lo] === fim) { const c = N.pastaDe(ix, ix.dirDe[lo]) + path.sep + N.nomeDe(ix, lo); if (!extra.fora.has(c)) (N.PREFERIDAS.test(c) ? pref : outros).push(c); }
      pos = fim + 1;
    }
  }
  for (const c of extra.add.keys()) if (pode.includes(c.slice(c.lastIndexOf('.') + 1))) pref.unshift(c);
  const olhar = pref.concat(outros).filter((c) => !doc.mapa.has(c)).slice(0, 1500);   // os já lidos foram vistos no guardado
  const comData = [];
  let i = 0;
  const um = async () => { while (i < olhar.length) { const c = olhar[i++]; try { const st = await fs.promises.stat(c); if (st.size > 60 * 1024 * 1024) continue; if (q.desde && st.mtimeMs < q.desde) continue; if (q.ate && st.mtimeMs >= q.ate) continue; comData.push({ caminho: c, quando: st.mtimeMs, tamanho: st.size, pontos: 0 }); } catch (_) {} } };
  await Promise.all([um(), um(), um(), um(), um(), um(), um(), um()]);
  comData.sort((a, b) => (N.PREFERIDAS.test(b.caminho) - N.PREFERIDAS.test(a.caminho)) || b.quando - a.quando);
  const achou = await E.procura(comData, q.palavras, { max: 40, ms: 3000 });
  for (const r of achou) { try { const real = await fs.promises.realpath(r.caminho); r.caminho = real; } catch (_) {} r.nome = path.basename(r.caminho); r.pasta = path.dirname(r.caminho); }
  return achou;
}

/* ---------- texto dos documentos, lido antes de pedir ----------
 * Devagar (um arquivo por vez, com folga entre eles, parando em jogo), só documentos de até 30 MB, no máximo 30 mil,
 * pastas de sempre primeiro. Guarda até 8 mil letras de cada (sem acento, minúsculas) e a data: muda a data → lê de novo. */
const doc = { mapa: new Map(), sujo: false, lendo: false, carregado: false };
const DOC_MAX = 30000, DOC_TXT = 8000, DOC_TAM = 30 * 1024 * 1024;
const _docArq = () => path.join(path.dirname(cfg.arquivo), 'conteudo.json');
const _novosDocs = new Set(); let _novosT = null;
function _agendaDocs() { if (!_novosT) { _novosT = setTimeout(() => { _novosT = null; lerDocumentos(); }, 60000); if (_novosT.unref) _novosT.unref(); } }
function _carregaDocs() {
  if (doc.carregado) return;
  doc.carregado = true;
  try { const o = JSON.parse(fs.readFileSync(_docArq(), 'utf8')); for (const [k, v] of Object.entries(o.d || {})) doc.mapa.set(k, v); } catch (_) {}
}
function _salvaDocs() {
  if (!doc.sujo) return;
  try { const tmp = _docArq() + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ v: 1, d: Object.fromEntries(doc.mapa) })); fs.renameSync(tmp, _docArq()); doc.sujo = false; } catch (_) {}
}
const _dorme = (ms) => new Promise((r) => setTimeout(r, ms));
function _docsDoIndice() {
  const pref = [], outros = [];
  if (!ix) return pref;
  for (const ext of E.ESPIAVEIS) {
    if (!/^(txt|md|docx|xlsx|pptx|odt|ods|odp|pdf|rtf|csv)$/.test(ext)) continue;   // código/config não
    const kb = Buffer.from('.' + ext + '\n');
    let pos = 0;
    while ((pos = ix.nomes.indexOf(kb, pos)) !== -1 && pref.length + outros.length < DOC_MAX * 3) {
      const fim = pos + kb.length - 1;
      let lo = 0, hi = ix.fins.length - 1; while (lo < hi) { const md = (lo + hi) >> 1; if (ix.fins[md] < fim) lo = md + 1; else hi = md; }
      if (ix.fins[lo] === fim) { const c = N.pastaDe(ix, ix.dirDe[lo]) + path.sep + N.nomeDe(ix, lo); if (!extra.fora.has(c)) (N.PREFERIDAS.test(c) ? pref : outros).push(c); }
      pos = fim + 1;
    }
  }
  return pref.concat(outros);
}
async function lerDocumentos() {
  if (doc.lendo || !cfg) return;
  doc.lendo = true;
  try {
    _carregaDocs();
    const lista = [..._novosDocs, ..._docsDoIndice()].slice(0, DOC_MAX);
    _novosDocs.clear();
    const vale = new Set(lista);
    for (const k of doc.mapa.keys()) if (!vale.has(k) && !extra.add.has(k)) { doc.mapa.delete(k); doc.sujo = true; }   // sumiu ou passou do limite
    let n = 0;
    for (const c of lista) {
      await pausa();
      await pausaDocs();
      let st; try { st = await fs.promises.stat(c); } catch (_) { continue; }
      if (!st.isFile() || st.size > DOC_TAM) continue;
      const v = doc.mapa.get(c);
      if (v && v.m === Math.round(st.mtimeMs)) continue;
      let t = '';
      try { t = await E.texto(c); } catch (_) { t = ''; }
      doc.mapa.set(c, { m: Math.round(st.mtimeMs), s: st.size, t: E.tira(String(t || '').replace(/\s+/g, ' ')).slice(0, DOC_TXT) });
      doc.sujo = true;
      if (++n % 200 === 0) _salvaDocs();
      await _dorme(st.size > 2 * 1024 * 1024 ? 120 : 25);   // folga: o PC não sente
    }
    _salvaDocs();
    est.documentos = doc.mapa.size; estado();
  } catch (_) {}
  doc.lendo = false;
}
/* quantos arquivos de cada tipo, no PC todo e só nas pastas pessoais (para decidir o que marcar com IA) */
const CATS = [['imagens', /\.(png|jpe?g|gif|webp|bmp|jfif|heic|avif|tiff?)$/], ['desenhos', /\.(psd|psb|clip|csp|kra|pur|sai2?|xcf)$/], ['videos', /\.(mp4|mkv|mov|avi|webm|wmv|flv|m4v)$/],
  ['audios', /\.(mp3|wav|flac|ogg|m4a|aac|opus|wma)$/], ['documentos', /\.(pdf|docx?|odt|rtf|txt|md|xlsx?|csv|ods|pptx?|odp)$/]];
const PESSOAIS = /[\\/](desktop|área de trabalho|documents|documentos|downloads|pictures|imagens|videos|vídeos|music|músicas|onedrive|drawings)([\\/]|$)/;
function contar(galeria) {
  const naGaleria = new Set(galeria);
  const z = () => ({ total: 0, imagens: 0, desenhos: 0, videos: 0, audios: 0, documentos: 0, outros: 0 });
  const tudo = z(), pessoais = z();
  let imgsGaleria = 0, pastasPessoais = 0;
  if (!ix) return { tudo, pessoais, imgsGaleria, pastasPessoais, pronto: false };
  for (let d = 0; d < ix.dFins.length; d++) if (ix.dirN[d] && PESSOAIS.test(N.pastaDe(ix, d))) pastasPessoais++;   // pastas com arquivo dentro
  for (let i = 0; i < ix.fins.length; i++) {
    const nome = N.nomeDe(ix, i);
    let cat = 'outros';
    for (const [c, re] of CATS) if (re.test(nome)) { cat = c; break; }
    tudo.total++; tudo[cat]++;
    const pasta = N.pastaDe(ix, ix.dirDe[i]);
    if (PESSOAIS.test(pasta)) {
      pessoais.total++; pessoais[cat]++;
      if (cat === 'imagens' && naGaleria.size && naGaleria.has(pasta + path.sep + nome)) imgsGaleria++;
    }
  }
  return { tudo, pessoais, imgsGaleria, pastasPessoais, pronto: true };
}

/* pastas pessoais com o contexto do que tem dentro (para a IA marcar): nomes dos arquivos, subpastas e trechos de texto */
function pastasParaMarcar(max) {
  if (!ix) return [];
  _carregaDocs();
  const subs = new Map(), textos = new Map();
  const nd = ix.dFins.length;
  for (let d = 0; d < nd; d++) {
    const p = N.pastaDe(ix, d), k = p.lastIndexOf(path.sep);
    if (k <= 0) continue;
    const pai = p.slice(0, k);
    if (!PESSOAIS.test(pai)) continue;
    let l = subs.get(pai); if (!l) { l = []; subs.set(pai, l); }
    if (l.length < 30) l.push(p.slice(k + 1));
  }
  for (const [c, v] of doc.mapa) {
    if (!v.t) continue;
    const dir = c.slice(0, c.lastIndexOf(path.sep));
    let l = textos.get(dir); if (!l) { l = []; textos.set(dir, l); }
    if (l.length < 2) l.push(v.t.slice(0, 300));
  }
  const out = [];
  for (let d = 0; d < nd && out.length < max; d++) {
    const p = N.pastaDe(ix, d);
    if (!PESSOAIS.test(p)) continue;
    const n = ix.dirN[d], sb = subs.get(p) || [];
    if (!n && !sb.length) continue;
    const arquivos = [];
    for (let i = ix.dirIni[d], f = ix.dirIni[d] + Math.min(n, 40); i < f; i++) arquivos.push(N.nomeDe(ix, i));
    out.push({ k: p, p, n, subs: sb, arquivos, textos: textos.get(p) || [] });
  }
  return out;
}

/* procura as palavras no texto guardado; devolve com trecho */
function buscaNoGuardado(q, max) {
  _carregaDocs();
  const pal = (q.palavras || []).map(E.tira).filter(Boolean);
  if (!pal.length || !doc.mapa.size) return [];
  const exts = q.tipo ? (q.tipo === 'documento' ? null : q.tipo.startsWith('.') ? [q.tipo.slice(1)] : N.TIPOS[q.tipo] || []) : null;
  const achou = [];
  for (const [c, v] of doc.mapa) {
    if (!v.t || extra.fora.has(c)) continue;
    if (exts && !exts.includes(c.slice(c.lastIndexOf('.') + 1))) continue;
    if (q.desde && v.m < q.desde) continue;
    if (q.ate && v.m >= q.ate) continue;
    const nome = E.tira(c.slice(c.lastIndexOf(path.sep) + 1));
    if (!pal.every((p) => v.t.includes(p) || nome.includes(p))) continue;
    achou.push({ caminho: c, quando: v.m, tamanho: v.s || 0, pontos: N.PREFERIDAS.test(c) ? 5 : 0, trecho: E.trecho(v.t, pal), porConteudo: true });
  }
  achou.sort((a, b) => b.pontos - a.pontos || b.quando - a.quando);
  return achou.slice(0, max);
}

port.on('message', async (e) => {
  const m = (e && e.data) || {};
  try {
    if (m.tipo === 'iniciar') {
      cfg = { arquivo: m.arquivo, raizes: m.raizes || [], ignorar: (m.ignorar || []).map((x) => String(x).toLowerCase()), idadeMax: m.idadeMax || 7 * 86400000 };
      est.fase = 'carregando'; estado();
      try { ix = N.desserializa(fs.readFileSync(cfg.arquivo)); } catch (_) { ix = null; }
      if (ix) { est.arquivos = ix.fins.length; est.pastas = ix.dFins.length; est.quando = ix.quando; est.fase = 'pronto'; estado(); { const t = setTimeout(lerDocumentos, 120000); if (t.unref) t.unref(); } }
      vigia();
      if (!ix || Date.now() - ix.quando > cfg.idadeMax) varreTudo();
    } else if (m.tipo === 'buscar') {
      if (!ix && !extra.add.size) return manda({ tipo: 'resultado', id: m.id, itens: [], estado: { fase: est.fase, arquivos: 0, pastas: est.pastas } });
      await busca(m);
    } else if (m.tipo === 'pausa') {
      pausado = !!m.on;
      if (!pausado) { const l = _soltaPausa; _soltaPausa = []; l.forEach((f) => f()); }
    } else if (m.tipo === 'pausaDocs') {
      pausadoDocs = !!m.on;
      if (!pausadoDocs) { const l = _soltaDocs; _soltaDocs = []; l.forEach((f) => f()); }
    } else if (m.tipo === 'revarrer') varreTudo();
    else if (m.tipo === 'pastasParaMarcar') manda({ tipo: 'resultado', id: m.id, pastas: pastasParaMarcar(m.max || 15000) });
    else if (m.tipo === 'contar') manda({ tipo: 'resultado', id: m.id, contagem: contar(m.galeria || []) });
    else if (m.tipo === 'lerDocumentos') { await lerDocumentos(); manda({ tipo: 'docsLidos', n: doc.mapa.size }); }   // nos testes (normalmente roda sozinho)
  } catch (err) {
    if (m.tipo === 'buscar') manda({ tipo: 'resultado', id: m.id, itens: [], erro: String((err && err.message) || err) });
  }
});
estado();
