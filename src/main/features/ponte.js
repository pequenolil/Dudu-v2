'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');
/**
 * @module ponte
 * @description "Mandar para…": os programas do Du-Du conversam entre si (pedido do Lucas, 27/12).
 * Qualquer janela manda um item (imagem da Galeria, texto, link, tarefa, cartão do Mural) para outra:
 *   - Mural: vira cartão (se o mural estiver aberto na janela, a própria janela põe o cartão, para não brigar com o salvamento dela);
 *   - Tarefas: vira tarefa numa lista (o resto — link, nome da imagem — vai na nota da tarefa);
 *   - Diário: entra na anotação rápida de hoje, com o horário.
 * Depois avisa as janelas abertas ('ponte:chegou') para atualizarem.
 *
 * Item: { tipo: 'imagem'|'texto'|'link'|'tarefa', texto?, titulo?, url?, gal? (id da Galeria), src? (dudu-asset://… ou file://), nome?, origem? }
 * Destino: 'nebulosa' | 'nebulosa:<id>' | 'nebulosa:aberto' (o mural que está aberto na janela; sem janela, o principal) | 'tarefas' | 'tarefas:<idLista>' | 'diario'
 */

const txt = (s, n) => String(s == null ? '' : s).replace(/\u0000/g, '').trim().slice(0, n);
const ORIGENS = { galeria: 'Galeria', tarefas: 'Tarefas', nebulosa: 'Mural', diario: 'Diário', leitor: 'Leitor' };
let _muralNaJanela = null;   // qual mural a janela do Mural está mostrando (janelas-v1 avisa a cada mural:ler)

function muralAberto(id) { _muralNaJanela = id ? String(id) : null; }
/** O mural da janela do Mural, se ela estiver aberta (28/12: a Galeria manda para o mural que está aberto). */
function _idAberto() {
  try { const w = require('../windows').getMural(); if (w && !w.isDestroyed() && w.isVisible() && _muralNaJanela) return _muralNaJanela; } catch (e) { /* esperado: janela fechada */ }
  return null;
}

function _limpaItem(it) {
  it = it && typeof it === 'object' ? it : {};
  const tipo = ['imagem', 'texto', 'link', 'tarefa'].includes(it.tipo) ? it.tipo : 'texto';
  const o = { tipo, texto: txt(it.texto, 20000), titulo: txt(it.titulo, 200), nome: txt(it.nome, 200), origem: ORIGENS[it.origem] ? it.origem : '' };
  if (/^https?:\/\/\S+$/i.test(String(it.url || '').trim())) o.url = txt(it.url, 2000);
  if (typeof it.gal === 'string' && /^[\w.:-]{1,200}$/.test(it.gal)) o.gal = it.gal;
  if (typeof it.src === 'string' && /^(?:file:\/\/|dudu-asset:\/\/gal\/)/.test(it.src)) o.src = txt(it.src, 2000);
  if (tipo === 'imagem' && !o.src && o.gal) o.src = 'dudu-asset://gal/o/' + encodeURIComponent(o.gal);
  return o;
}
/** O texto curto que representa o item (título da tarefa, linha do diário). */
function _resumo(o) {
  if (o.tipo === 'imagem') return 'Imagem' + (o.nome ? ' “' + o.nome + '”' : '') + (o.origem ? ' (da ' + ORIGENS[o.origem] + ')' : '');
  if (o.tipo === 'link') return (o.titulo || o.url || 'Link');
  return o.titulo || o.texto.split('\n')[0] || 'Sem título';
}

/** Lugares para onde dá para mandar: o mural principal + as mais recentes, as listas de tarefas, o diário. */
function destinos(origem) {
  const L = [];
  if (origem !== 'nebulosa') {
    try {
      const ms = require('./mural').lista();
      const geral = ms.find((m) => m.id === 'geral'), ab = _idAberto(), mab = ab && ms.find((m) => m.id === ab);
      if (ab) L.push({ id: 'nebulosa:aberto', grupo: 'Mural', nome: 'Mural aberto: ' + (mab ? mab.nome : 'Mural'), ico: '📌' });
      L.push({ id: 'nebulosa:geral', grupo: 'Mural', nome: geral ? geral.nome : 'Meu mural', ico: '✨' });
      for (const m of ms.filter((x) => x.id !== 'geral').slice(0, 5)) L.push({ id: 'nebulosa:' + m.id, grupo: 'Mural', nome: m.nome, ico: '✨' });
    } catch (e) { _avisaErro('ponte:54', e); }
  }
  if (origem !== 'tarefas') {
    try { for (const l of require('./tarefas').dados().listas.filter((x) => x.status !== 'arquivado').slice(0, 6)) L.push({ id: 'tarefas:' + l.id, grupo: 'Tarefas', nome: l.nome, ico: l.ico || '✅' }); } catch (e) { _avisaErro('ponte:57', e); }
  }
  if (origem !== 'diario') L.push({ id: 'diario', grupo: 'Diário', nome: 'Anotação de hoje', ico: '📔' });
  L.push({ id: 'bancada', grupo: 'Eizou', nome: 'Abrir no GIF ref (só imagens)', ico: '🎬' });
  return L;
}

/** Cartão do Mural feito a partir do item (posição fica para quem põe). */
function cartaoDe(o) {
  const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  if (o.tipo === 'imagem' && o.src) return { id, tipo: 'imagem', w: 280, h: 0, src: o.src, gal: o.gal, nome: o.nome };
  if (o.tipo === 'link' && o.url) return { id, tipo: 'link', w: 300, h: 0, url: o.url, titulo: o.titulo || o.url.replace(/^https?:\/\/(?:www\.)?/i, '').split('/')[0] };
  if (o.tipo === 'tarefa') return { id, tipo: 'tarefas', w: 260, h: 0, titulo: '', itens: [{ t: txt(o.texto || o.titulo, 300), f: false }] };
  return { id, tipo: 'nota', w: 260, h: 0, texto: o.texto || o.titulo };
}
/** Embaixo de tudo que já está no mural, alinhado à esquerda (não cobre nada). */
function _posLivre(cartoes) {
  if (!cartoes.length) return { x: 80, y: 60 };
  let x = Infinity, y = -Infinity;
  for (const c of cartoes) { x = Math.min(x, +c.x || 0); y = Math.max(y, (+c.y || 0) + ((+c.h || 0) > 0 ? +c.h : 220)); }
  return { x: Math.round(x), y: Math.round(y + 40) };
}

function _avisaJanelas(destino) {
  try {
    const { BrowserWindow } = require('electron');
    for (const w of BrowserWindow.getAllWindows()) { try { if (!w.isDestroyed()) w.webContents.send('ponte:chegou', { destino }); } catch (e) { /* esperado: janela fechando */ } }
  } catch (e) { _avisaErro('ponte:84', e); }
}

function _paraNebulosa(idM, o) {
  const M = require('./mural');
  const c = cartaoDe(o);
  let win = null;
  try { win = require('../windows').getMural(); } catch (e) { win = null; }
  if (win && !win.isDestroyed() && _muralNaJanela === idM) {   // a janela está com este mural: ela põe (e salva) o cartão
    win.webContents.send('mural:recebe', { id: idM, cartao: c });
    return { ok: true, msg: 'Mandei para o mural aberto.' };
  }
  const m = M.ler(idM);
  Object.assign(c, _posLivre(m.cartoes));
  const r = M.gravar(idM, { nome: m.nome, dono: m.dono, cartoes: m.cartoes.concat([c]), linhas: m.linhas });
  return r && r.ok ? { ok: true, msg: 'Mandei para “' + m.nome + '”.' } : { ok: false, msg: (r && r.msg) || 'Não consegui pôr no mural.' };
}

function _paraTarefas(idL, o) {
  const T = require('./tarefas');
  const listas = T.dados().listas;
  const l = listas.find((x) => x.id === idL) || listas[0];
  if (!l) return { ok: false, msg: 'Não achei nenhuma lista de tarefas.' };
  const titulo = txt(_resumo(o), 120);
  const antes = new Set(T.dados().tarefas.map((t) => t.id));
  T.op({ op: 'add', lista: l.id, texto: titulo });
  const nova = T.dados().tarefas.find((t) => !antes.has(t.id));
  const nota = [o.tipo !== 'link' && o.texto && o.texto !== titulo ? o.texto : '', o.url || '', o.tipo === 'imagem' && o.gal ? 'Galeria: ' + (o.nome || o.gal) : '', o.origem ? 'Veio da ' + ORIGENS[o.origem] + '.' : ''].filter(Boolean).join('\n');
  if (nova && nota) T.op({ op: 'nota', id: nova.id, v: nota });
  return { ok: true, msg: 'Virou tarefa em “' + l.nome + '”.' };
}

/** Bancada (a refeita, features/bancada): a imagem abre no GIF ref dela. */
function _paraBancada(o) {
  if (o.tipo !== 'imagem') return { ok: false, msg: 'Para o Eizou só vão imagens (abrem no GIF ref).' };
  let arq = '';
  if (o.gal) { try { arq = require('./galeria').arquivo(o.gal) || ''; } catch (e) { arq = ''; } }
  if (!arq && /^file:\/\//.test(o.src || '')) { try { arq = require('url').fileURLToPath(o.src); } catch (e) { arq = ''; } }
  if (!arq) return { ok: false, msg: 'Não achei o arquivo dessa imagem no PC.' };
  require('../windows').openBancada([arq]);   // a Bancada refeita (27/12): abre (ou traz pra frente) com a imagem no GIF ref
  return { ok: true, msg: 'Abrindo no Eizou (GIF ref).' };
}
function _paraDiario(o) {
  const linha = (o.origem ? '[' + ORIGENS[o.origem] + '] ' : '') + _resumo(o) + (o.url ? ' — ' + o.url : '') + (o.tipo === 'texto' && o.texto && o.texto !== _resumo(o) ? '\n' + o.texto : '');
  const e = require('./diary').anotarRapido(linha);
  return e ? { ok: true, msg: 'Anotei no diário de hoje.' } : { ok: false, msg: 'Não consegui anotar no diário.' };
}

/** Manda o item para o destino. Devolve { ok, msg }. */
function mandar(destino, item) {
  const d = String(destino || '');
  const o = _limpaItem(item);
  if (!o.texto && !o.titulo && !o.url && !o.src && !o.nome) return { ok: false, msg: 'Não tem nada para mandar.' };
  let r;
  try {
    if (/^nebulosa(?::|$)/.test(d)) {
      let id = d.split(':')[1] || 'geral';
      if (id === 'aberto') id = _idAberto() || 'geral';
      if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)) return { ok: false, msg: 'Mural inválido.' };
      r = _paraNebulosa(id, o);
    } else if (/^tarefas(?::|$)/.test(d)) r = _paraTarefas(d.split(':')[1] || '', o);
    else if (d === 'diario') r = _paraDiario(o);
    else if (d === 'bancada') r = _paraBancada(o);
    else return { ok: false, msg: 'Não conheço esse destino.' };
  } catch (e) { _avisaErro('ponte:148', e); return { ok: false, msg: 'Não deu para mandar agora.' }; }
  if (r.ok) {
    _avisaJanelas(d.split(':')[0]);
    try { require('./diary').autoLog('ponte', 'mandou ' + (o.tipo === 'imagem' ? 'uma imagem' : o.tipo === 'link' ? 'um link' : 'um texto') + ' para ' + d.split(':')[0]); } catch (e) { /* esperado: diário desligado */ }
  }
  return r;
}

module.exports = { destinos, mandar, muralAberto, cartaoDe, _limpaItem, _posLivre };
