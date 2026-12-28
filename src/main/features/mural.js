'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module mural
 * @description Mural do Du-Du (no código: mural; antes "Varal"). Mural visual (Projetos fase 2, 27/12; pedido do amigo W, inspirado no uso do Milanote, com
 * visual próprio). Uma tela infinita de cartões: nota, tarefas, link, imagem, arquivo, cor, coluna, título e
 * mural-dentro-de-mural, com setas entre eles. Fica junto do diário e dos Projetos (plano em claude/plano-projetos.md).
 *
 * Cada mural é um arquivo  <userData>/murais/<id>.json  (gravado pelo dados.js: .tmp → .bak → troca):
 *   { id, nome, dono, cartoes: [{ id, tipo, x, y, w, h, cor, ... }], linhas: [{ id, de, para, cor, rotulo }], atualizado }
 * Imagens e arquivos soltos no mural são COPIADOS para <userData>/murais/arquivos/ (o original fica onde estava).
 * Ids: "geral" (o mural de sempre), "p-<lista>" (mural de um projeto), "visao-<ano>" (quadro de visão do ano),
 * "m-<aleatório>" (mural dentro de mural).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dados = require('../dados');

const TIPOS = ['nota', 'tarefas', 'link', 'imagem', 'arquivo', 'cor', 'coluna', 'titulo', 'mural', 'pureref', 'traco', 'midia', 'pagina', 'tabela'];
/* 28/12: os cartões dos módulos (renderer/mural/: desenho, mídia, página, tabela, comentários, propriedades) eram
 * jogados fora ao gravar (o tipo não estava na lista e os campos novos não passavam): tudo sumia ao reabrir.
 * Campo de módulo passa como JSON simples com limite de tamanho. */
const EXTRAS = { traco: ['tracos', 'vw', 'vh', 'ox', 'oy'], midia: ['kind', 'yt', 'loop', 'url', 'nome', 'tam'], pagina: [], tabela: ['cols', 'linhas', 'ord'] };
const COMUNS = ['coment', 'props'];
function _json(v, max) {
  if (v === undefined || typeof v === 'function') return undefined;
  try { const s = JSON.stringify(v); if (s === undefined || s.length > max) return undefined; return JSON.parse(s); } catch (e) { return undefined; /* esperado: valor que não vira JSON */ }
}
const MAX_CARTOES = 2000, MAX_LINHAS = 4000;
let _base = () => path.join(require('electron').app.getPath('userData'), 'murais');   // testes trocam
let _diario = (tipo, texto) => { try { require('./diary').autoLog(tipo, texto); } catch (e) { _avisaErro('mural:32', e); } };

const pasta = () => { const d = _base(); try { fs.mkdirSync(path.join(d, 'arquivos'), { recursive: true }); } catch (e) { _avisaErro('mural:34', e); } return d; };
const idOk = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id);
const arq = (id) => path.join(pasta(), id + '.json');
const txt = (s, n) => String(s == null ? '' : s).replace(/\u0000/g, '').slice(0, n);
const num = (v, d, a, b) => { v = +v; return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };

function nomePadrao(id) {
  if (id === 'geral') return 'Meu mural';
  let m = /^visao-(\d{4})$/.exec(id);
  if (m) return 'Quadro de visão de ' + m[1];
  m = /^p-(.+)$/.exec(id);
  if (m) {
    try { const l = require('./tarefas').dados().listas.find((x) => x.id === m[1]); if (l) return 'Mural: ' + l.nome; } catch (e) { _avisaErro('mural:46', e); }
    return 'Mural do projeto';
  }
  return 'Mural novo';
}

/** Limpa o que veio da janela: só os campos conhecidos, com tamanhos e números dentro do razoável. */
function _limpaCartao(c) {
  if (!c || typeof c !== 'object' || !TIPOS.includes(c.tipo) || !idOk(String(c.id || ''))) return null;
  const o = { id: String(c.id), tipo: c.tipo, x: num(c.x, 0, -1e6, 1e6), y: num(c.y, 0, -1e6, 1e6), w: num(c.w, 240, 40, 4000), h: num(c.h, 0, 0, 4000) };
  if (typeof c.cor === 'string' && /^#[0-9a-f]{6}$/i.test(c.cor)) o.cor = c.cor;
  if (typeof c.fundo === 'string' && /^#[0-9a-f]{6}$/i.test(c.fundo)) o.fundo = c.fundo;
  if ('texto' in c) o.texto = txt(c.texto, 20000);
  if ('titulo' in c) o.titulo = txt(c.titulo, 200);
  if (c.tipo === 'tarefas') o.itens = (Array.isArray(c.itens) ? c.itens : []).slice(0, 200).map((i) => ({ t: txt(i && i.t, 300), f: !!(i && i.f), prazo: i && /^\d{4}-\d{2}-\d{2}$/.test(String(i.prazo || '')) ? String(i.prazo) : undefined }));
  if (c.tipo === 'link' && /^https?:\/\//i.test(String(c.url || ''))) o.url = txt(c.url, 2000);
  if (c.tipo === 'imagem' || c.tipo === 'arquivo') {
    if (typeof c.src === 'string' && /^(?:file:\/\/|dudu-asset:\/\/gal\/)/.test(c.src)) o.src = txt(c.src, 2000);
    if (typeof c.gal === 'string') o.gal = txt(c.gal, 200);
    if (typeof c.orig === 'string' && /^file:\/\//.test(c.orig)) o.orig = txt(c.orig, 2000);   // a original, quando src é a cópia leve
    if ('nome' in c) o.nome = txt(c.nome, 200);
    if ('tam' in c) o.tam = num(c.tam, 0, 0, 1e13);
  }
  if (c.tipo === 'pureref') {   // cena do PureRef: aponta para o .pur original (não copia) + prévia gerada pelo PureRef
    if (typeof c.orig === 'string' && path.isAbsolute(c.orig) && /\.pur$/i.test(c.orig)) o.orig = txt(c.orig, 1000);
    if (typeof c.src === 'string' && /^file:\/\//.test(c.src)) o.src = txt(c.src, 2000);
    if ('nome' in c) o.nome = txt(c.nome, 200);
  }
  if (c.tipo === 'coluna') o.filhos = (Array.isArray(c.filhos) ? c.filhos : []).map(String).filter(idOk).slice(0, 500);
  if (c.tipo === 'mural' && idOk(String(c.alvo || ''))) o.alvo = String(c.alvo);
  if (c.tipo === 'mural' && typeof c.ico === 'string') o.ico = txt(c.ico, 8);
  if (c.tipo === 'pagina' && 'texto' in c) o.texto = txt(c.texto, 300000);   // página = texto longo
  if (c.tipo === 'midia' && typeof c.src === 'string' && /^file:\/\//.test(c.src)) o.src = txt(c.src, 2000);
  for (const k of (EXTRAS[c.tipo] || []).concat(COMUNS)) { if (k in c && !(k in o)) { const v = _json(c[k], k === 'tracos' ? 2000000 : 400000); if (v !== undefined) o[k] = v; } }
  return o;
}
function _limpaLinha(l, ids) {
  if (!l || !idOk(String(l.id || '')) || !ids.has(String(l.de)) || !ids.has(String(l.para)) || l.de === l.para) return null;
  const o = { id: String(l.id), de: String(l.de), para: String(l.para) };
  if (typeof l.cor === 'string' && /^#[0-9a-f]{6}$/i.test(l.cor)) o.cor = l.cor;
  if (l.rotulo) o.rotulo = txt(l.rotulo, 80);
  return o;
}

/** Tira um mural da lista (vai para <murais>\lixeira, não some do disco). O "Meu mural" (geral) fica. */
function apagar(id) {
  id = String(id || '');
  if (!idOk(id)) return { ok: false, msg: 'Mural inválido.' };   // o geral também: volta vazio como "Meu mural"
  try {
    const lix = path.join(pasta(), 'lixeira');
    fs.mkdirSync(lix, { recursive: true });
    if (fs.existsSync(arq(id))) fs.renameSync(arq(id), path.join(lix, id + '-' + Date.now() + '.json'));
    try { fs.unlinkSync(arq(id) + '.bak'); } catch (e) { /* esperado: sem cópia .bak */ }
    try { require('./obsidian').esqueceMural(id); } catch (e) { _avisaErro('mural:99', e); }
    return { ok: true };
  } catch (e) { _avisaErro('mural:101', e); return { ok: false, msg: 'Não consegui apagar.' }; }
}

function ler(id) {
  id = idOk(String(id || '')) ? String(id) : 'geral';
  const m = dados.ler(arq(id), null);
  if (!m || typeof m !== 'object') return { id, nome: nomePadrao(id), cartoes: [], linhas: [], atualizado: 0, novo: true };
  return { id, nome: txt(m.nome || nomePadrao(id), 120), dono: m.dono || null, cartoes: Array.isArray(m.cartoes) ? m.cartoes : [], linhas: Array.isArray(m.linhas) ? m.linhas : [], atualizado: +m.atualizado || 0 };
}

function gravar(id, m) {
  if (!idOk(String(id || '')) || !m || typeof m !== 'object') return { ok: false, msg: 'Mural inválido.' };
  const antes = ler(id);
  const cartoes = (Array.isArray(m.cartoes) ? m.cartoes : []).slice(0, MAX_CARTOES).map(_limpaCartao).filter(Boolean);
  const ids = new Set(cartoes.map((c) => c.id));
  const linhas = (Array.isArray(m.linhas) ? m.linhas : []).slice(0, MAX_LINHAS).map((l) => _limpaLinha(l, ids)).filter(Boolean);
  const novo = { id, nome: txt(m.nome || antes.nome, 120) || nomePadrao(id), dono: m.dono || antes.dono || null, cartoes, linhas, atualizado: Date.now() };
  dados.gravar(arq(id), novo);
  /* registro do diário: imagens novas no mural */
  const img = (l) => l.filter((c) => c && c.tipo === 'imagem').length;
  const n = img(cartoes) - img(antes.cartoes);
  if (n > 0) _diario('mural', 'pôs ' + (n === 1 ? '1 imagem' : n + ' imagens') + ' no mural “' + novo.nome + '”');
  try { require('./obsidian').agenda('nebulosa'); } catch (e) { _avisaErro('mural:123', e); }   // manda pro Obsidian, se ligado
  return { ok: true, atualizado: novo.atualizado };
}

function lista() {
  let nomes = [];
  try { nomes = fs.readdirSync(pasta()).filter((f) => /\.json$/.test(f) && !/\.(?:tmp|bak)/.test(f)); } catch (e) { _avisaErro('mural:129', e); }
  /* capas: as primeiras imagens (como as pastas do Pinterest), ou a primeira cor/nota se não tiver imagem */
  const capaDe = (m) => {
    const imgs = m.cartoes.filter((c) => c && c.tipo === 'imagem' && typeof c.src === 'string').slice(0, 4).map((c) => c.src);
    const cor = (m.cartoes.find((c) => c && c.tipo === 'cor' && c.cor) || {}).cor || null;
    const nota = (m.cartoes.find((c) => c && (c.tipo === 'nota' || c.tipo === 'titulo') && c.texto) || {}).texto || '';
    return { capas: imgs, cor, nota: String(nota).slice(0, 120), imagens: m.cartoes.filter((c) => c && c.tipo === 'imagem').length };
  };
  return nomes.map((f) => { const m = ler(f.slice(0, -5)); return Object.assign({ id: m.id, nome: m.nome, n: m.cartoes.length, atualizado: m.atualizado }, capaDe(m)); })
    .filter((m) => !/^m-/.test(m.id)).sort((a, b) => b.atualizado - a.atualizado);
}

/** Imagem grande (8K, foto de câmera…): faz uma cópia de até 1600 px só para mostrar no varal, que fica leve.
 * A original continua guardada (para abrir, mandar ao PureRef etc.). GIF fica como está (animação). */
let _miniDe = (dest) => {
  try {
    if (/\.gif$/i.test(dest)) return null;
    const { nativeImage } = require('electron');
    const im = nativeImage.createFromPath(dest);
    if (!im || im.isEmpty()) return null;
    const { width, height } = im.getSize();
    if (Math.max(width, height) <= 1600) return null;
    const mini = dest.replace(/\.[a-z0-9]+$/i, '') + '_v.jpg';
    if (!fs.existsSync(mini)) fs.writeFileSync(mini, (width >= height ? im.resize({ width: 1600, quality: 'good' }) : im.resize({ height: 1600, quality: 'good' })).toJPEG(86));
    return require('url').pathToFileURL(mini).href;
  } catch (e) { _avisaErro('mural:154', e); return null; }
};
/** Copia uma imagem/arquivo solto no mural para a pasta do mural. Devolve { ok, src, nome, tam, imagem }. */
function guardaArquivo(caminho) {
  try {
    if (!caminho || typeof caminho !== 'string' || !path.isAbsolute(caminho)) return { ok: false, msg: 'Arquivo inválido.' };
    const st = fs.statSync(caminho);
    if (!st.isFile()) return { ok: false, msg: 'Só arquivos (não pastas).' };
    if (st.size > 300 * 1024 * 1024) return { ok: false, msg: 'Arquivo grande demais para o mural (máx. 300 MB).' };
    const ext = (path.extname(caminho) || '').toLowerCase().slice(0, 10);
    const h = crypto.createHash('sha1').update(caminho + ':' + st.size + ':' + st.mtimeMs).digest('hex').slice(0, 16);
    const dest = path.join(pasta(), 'arquivos', h + ext);
    if (!fs.existsSync(dest)) fs.copyFileSync(caminho, dest);
    const imagem = /^\.(?:png|jpe?g|gif|webp|bmp|avif|svg)$/.test(ext);
    const orig = require('url').pathToFileURL(dest).href, mini = imagem ? _miniDe(dest) : null;
    return { ok: true, src: mini || orig, orig: mini ? orig : undefined, nome: path.basename(caminho), tam: st.size, imagem };
  } catch (e) { _avisaErro('mural:170', e); return { ok: false, msg: 'Não consegui copiar o arquivo.' }; }
}

/** Imagem arrastada de um site (endereço http/https ou data:image): baixa (só se for imagem de verdade, pelo
 * galeria/baixaImagem) e guarda na pasta do mural. Devolve { ok, src, nome, imagem:true } ou { ok:false, msg }. */
async function guardaUrl(url, referer) {
  try {
    const r = await require('./galeria/baixaImagem').baixar(String(url || ''), referer ? { referer: String(referer) } : undefined);
    if (!r || !r.ok) return { ok: false, msg: (r && r.msg) || 'Não consegui baixar a imagem.' };
    const h = crypto.createHash('sha1').update(r.buf).digest('hex').slice(0, 16);
    const dest = path.join(pasta(), 'arquivos', h + '.' + r.ext);
    if (!fs.existsSync(dest)) fs.writeFileSync(dest, r.buf);
    const orig = require('url').pathToFileURL(dest).href, mini = _miniDe(dest);
    return { ok: true, src: mini || orig, orig: mini ? orig : undefined, nome: r.nome || path.basename(dest), tam: r.buf.length, imagem: true };
  } catch (e) { _avisaErro('mural:184', e); return { ok: false, msg: 'Não consegui baixar a imagem.' }; }
}

/** Abre a janela do mural (cria o arquivo na 1ª vez com o nome certo). */
function abrir(id = 'geral') {
  id = idOk(String(id || '')) ? String(id) : 'geral';
  require('../windows').openMural(id);
  return { ok: true, id, msg: 'Abrindo “' + ler(id).nome + '”.' };
}

const novoIdFilho = () => 'm-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

module.exports = { ler, gravar, lista, apagar, abrir, guardaArquivo, guardaUrl, nomePadrao, novoIdFilho, TIPOS,
  _teste: { base: (f) => { _base = f; }, diario: (f) => { _diario = f; }, mini: (f) => { _miniDe = f; } } };
