'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');
/**
 * @module icones
 * @description Tela "Ícones" (28/12, plano-icones partes 3–5): trocar qualquer ícone por uma imagem sua, voltar ao do
 * estilo, e mandar/receber um pacote .zip com os ícones trocados (para os amigos).
 *   - programas (roda e coluna de programas): o mesmo lugar de sempre, config roda.icones + AppData\roda-icones;
 *   - botões da barra (mic, fixar, reiniciar, minimizar): config icones.barra + AppData\barra-icones.
 * Só imagens (png, jpg, webp, gif, svg, ico) de até 2 MB; SVG é limpo (sem script, eventos, links de fora).
 *   iniciar()  registra o IPC; o resto é usado por ele.
 */
const fs = require('fs');
const path = require('path');
const config = { get: (...a) => require('../config-store').get(...a), set: (...a) => require('../config-store').set(...a) };   // só quando usa (os testes não têm o Electron)

const PROGRAMAS = [['galeria', 'Galeria'], ['mural', 'Mural'], ['diario', 'Diário'], ['leitor', 'Leitor'], ['lembrete', 'Lembretes'], ['spotify', 'Spotify'], ['ytmusic', 'YT Music'],
  ['bancada', 'Eizou'], ['animatrix', 'Animatrix'], ['guardaroupa', 'Guarda-roupa'], ['aparencia', 'Aparência'], ['reguas', 'Réguas'], ['tarefas', 'Tarefas'], ['config', 'Configurações'], ['editor', 'Editor da barra'], ['modos', 'Modos']]
  .map(([id, nome]) => ({ id, nome }));
const BARRA = [['micb', 'Microfone'], ['pinb', 'Fixar'], ['rstb', 'Reiniciar'], ['minb', 'Minimizar']].map(([id, nome]) => ({ id, nome }));
const EXT = /\.(png|jpe?g|webp|gif|svg|ico)$/i;
const MAX = 2 * 1024 * 1024;
const LUGAR = {
  programa: { chave: 'roda.icones', pasta: 'roda-icones', ids: () => PROGRAMAS.map((x) => x.id) },
  barra: { chave: 'icones.barra', pasta: 'barra-icones', ids: () => BARRA.map((x) => x.id) }
};
const _app = () => require('electron').app;
const _mapa = (l) => Object.assign({}, config.get(LUGAR[l].chave, {}) || {});

/** SVG de fora: tira o que pode rodar código ou buscar coisa na internet */
function limpaSvg(txt) {
  let s = String(txt || '');
  s = s.replace(/<\s*(script|foreignObject|iframe|object|embed)[\s\S]*?<\s*\/\s*\1\s*>/gi, '').replace(/<\s*(script|foreignObject|iframe|object|embed)[^>]*\/?>/gi, '');
  s = s.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/\s+(xlink:)?href\s*=\s*("|')\s*(?!#|data:image\/)[^"']*\2/gi, '');
  s = s.replace(/url\(\s*(['"]?)\s*(?!#|data:image\/)[^)]*\)/gi, 'none');
  s = s.replace(/<\?xml-stylesheet[^>]*>/gi, '');
  return s;
}
function _dataUrl(arq) {
  const ext = path.extname(arq).slice(1).toLowerCase().replace('jpg', 'jpeg');
  const tipo = ext === 'svg' ? 'svg+xml' : ext === 'ico' ? 'x-icon' : ext;
  return 'data:image/' + tipo + ';base64,' + fs.readFileSync(arq).toString('base64');
}
/** grava a imagem (já conferida) no lugar e no config; devolve o caminho */
function _guarda(lugar, id, buf, ext) {
  const L = LUGAR[lugar], dir = path.join(_app().getPath('userData'), L.pasta);
  fs.mkdirSync(dir, { recursive: true });
  if (ext === '.svg') buf = Buffer.from(limpaSvg(buf.toString('utf8')), 'utf8');
  const dest = path.join(dir, id.replace(/[^a-z0-9_-]/gi, '_').slice(0, 80) + '-' + Date.now().toString(36) + ext);
  fs.writeFileSync(dest, buf);
  const m = _mapa(lugar), velho = m[id]; m[id] = dest; config.set(L.chave, m);
  if (velho && velho !== dest && velho.startsWith(dir)) { try { fs.unlinkSync(velho); } catch (e) { /* esperado: já tinha sido apagado */ } }
  return dest;
}
function _confere(nome, buf) {
  const ext = path.extname(String(nome || '')).toLowerCase().replace('.jpeg', '.jpg');
  if (!EXT.test(ext)) return { ok: false, msg: 'Só imagens: png, jpg, webp, gif, svg ou ico.' };
  if (!buf || !buf.length || buf.length > MAX) return { ok: false, msg: 'A imagem precisa ter até 2 MB.' };
  return { ok: true, ext };
}
/* avisa as janelas: roda e dock releem os ícones dos programas; barra e o resto, os botões */
function _avisa() {
  try { require('../windows').rodaIconesMudou(); } catch (e) { _avisaErro('icones:63', e); }
  const t = trocas();
  for (const w of require('electron').BrowserWindow.getAllWindows()) { try { if (!w.isDestroyed()) w.webContents.send('icones:mudou', t); } catch (e) { /* esperado: janela fechando */ } }
}
/** ícones trocados dos botões da barra: { 'barra.micb': dataURL } */
function trocas() {
  const out = {};
  for (const [id, arq] of Object.entries(_mapa('barra'))) { try { out['barra.' + id] = _dataUrl(arq); } catch (e) { /* esperado: imagem apagada fora do Du-Du */ } }
  return out;
}
function estado() {
  const mp = _mapa('programa'), mb = _mapa('barra');
  const um = (l, m) => (x) => { let d = ''; if (m[x.id]) { try { d = _dataUrl(m[x.id]); } catch (e) { /* esperado: imagem apagada fora do Du-Du */ } } return Object.assign({ lugar: l, troca: d }, x); };
  return { programas: PROGRAMAS.map(um('programa', mp)), barra: BARRA.map(um('barra', mb)), estilo: String(require('../state-store').get('barEstilo') || config.get('appearance.style', 'cmin')) };
}
async function trocar(lugar, id, win) {
  if (!LUGAR[lugar] || !LUGAR[lugar].ids().includes(id)) return { ok: false, msg: 'Ícone desconhecido.' };
  const { dialog } = require('electron');
  const r = await dialog.showOpenDialog(win && !win.isDestroyed() ? win : undefined, { title: 'Imagem para o ícone', properties: ['openFile'], filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'ico'] }] });
  if (r.canceled || !r.filePaths.length) return { ok: false, cancelado: true };
  try {
    const src = r.filePaths[0];
    if (fs.statSync(src).size > MAX) return { ok: false, msg: 'A imagem precisa ter até 2 MB.' };
    const buf = fs.readFileSync(src), c = _confere(src, buf); if (!c.ok) return c;
    _guarda(lugar, id, buf, c.ext); _avisa();
    return { ok: true, msg: 'Ícone trocado.' };
  } catch (e) { _avisaErro('icones:89', e); return { ok: false, msg: 'Não consegui usar essa imagem.' }; }
}
function voltar(lugar, id) {
  if (!LUGAR[lugar]) return { ok: false };
  const m = _mapa(lugar), dir = path.join(_app().getPath('userData'), LUGAR[lugar].pasta);
  const ids = id ? [id] : Object.keys(m);
  for (const k of ids) { const a = m[k]; delete m[k]; if (a && a.startsWith(dir)) { try { fs.unlinkSync(a); } catch (e) { /* esperado: já tinha sido apagado */ } } }
  config.set(LUGAR[lugar].chave, m); _avisa();
  return { ok: true, n: ids.length };
}
/** pacote: icones.json + programas/<id>.<ext> + barra/<id>.<ext> */
async function exportar(win) {
  const { dialog } = require('electron'), B = require('./backup');
  const itens = [], indice = { tipo: 'dudu-icones', versao: 1, programas: {}, barra: {} };
  for (const l of ['programa', 'barra']) for (const [id, arq] of Object.entries(_mapa(l))) {
    try { const ext = path.extname(arq).toLowerCase(), nome = (l === 'programa' ? 'programas/' : 'barra/') + id + ext; itens.push({ nome, buf: fs.readFileSync(arq) }); indice[l === 'programa' ? 'programas' : 'barra'][id] = nome; }
    catch (e) { /* esperado: imagem apagada fora do Du-Du */ }
  }
  if (!itens.length) return { ok: false, msg: 'Você ainda não trocou nenhum ícone.' };
  const r = await dialog.showSaveDialog(win && !win.isDestroyed() ? win : undefined, { title: 'Salvar o pacote de ícones', defaultPath: path.join(_app().getPath('documents'), 'Ícones do Du-Du.zip'), filters: [{ name: 'Pacote de ícones', extensions: ['zip'] }] });
  if (r.canceled || !r.filePath) return { ok: false, cancelado: true };
  const destino = /\.zip$/i.test(r.filePath) ? r.filePath : r.filePath + '.zip';
  itens.unshift({ nome: 'icones.json', buf: Buffer.from(JSON.stringify(indice, null, 1), 'utf8') });
  await B._zip(destino, itens);
  return { ok: true, arq: destino, n: itens.length - 1, msg: (itens.length - 1) + ' ícones no pacote.' };
}
async function importar(win, arquivo) {
  const B = require('./backup');
  if (!arquivo) {
    const { dialog } = require('electron');
    const r = await dialog.showOpenDialog(win && !win.isDestroyed() ? win : undefined, { title: 'Abrir um pacote de ícones', properties: ['openFile'], filters: [{ name: 'Pacote de ícones', extensions: ['zip'] }] });
    if (r.canceled || !r.filePaths.length) return { ok: false, cancelado: true };
    arquivo = r.filePaths[0];
  }
  let z;
  try { z = await B._lerZip(arquivo); } catch (e) { return { ok: false, msg: String((e && e.message) || 'Pacote estragado.').replace(/backup/g, 'pacote') }; }
  try {
    const ent = new Map(z.entradas.map((e) => [e.nome, e]));
    const ji = ent.get('icones.json'); if (!ji || ji.tam > 200000) return { ok: false, msg: 'Isso não é um pacote de ícones do Du-Du.' };
    let idx; try { idx = JSON.parse((await z.ler(ji)).toString('utf8')); } catch (_) { return { ok: false, msg: 'Isso não é um pacote de ícones do Du-Du.' }; }
    if (!idx || idx.tipo !== 'dudu-icones') return { ok: false, msg: 'Isso não é um pacote de ícones do Du-Du.' };
    let n = 0, pulou = 0;
    for (const [l, grupo] of [['programa', idx.programas], ['barra', idx.barra]]) {
      for (const [id, nome] of Object.entries(grupo || {})) {
        const ok = LUGAR[l].ids().includes(id) && typeof nome === 'string' && /^(programas|barra)\/[a-z0-9_-]{1,60}\.(png|jpe?g|webp|gif|svg|ico)$/i.test(nome) && ent.has(nome);
        const e = ok && ent.get(nome);
        if (!e || e.tam > MAX) { pulou++; continue; }
        const buf = await z.ler(e), c = _confere(nome, buf);
        if (!c.ok) { pulou++; continue; }
        _guarda(l, id, buf, c.ext); n++;
      }
    }
    if (n) _avisa();
    return { ok: n > 0, n, pulou, msg: n ? n + ' ícones trocados pelo pacote' + (pulou ? ' (' + pulou + ' pulados)' : '') + '.' : 'O pacote não tinha ícones que eu reconheça.' };
  } finally { try { await z.fechar(); } catch (e) { /* esperado: já fechado */ } }
}
function iniciar() {
  const { ipcMain, BrowserWindow } = require('electron');
  const h = (c, fn) => { try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ } ipcMain.handle(c, async (e, ...a) => { try { return await fn(BrowserWindow.fromWebContents(e.sender), ...a); } catch (err) { _avisaErro('icones:147', err); return { ok: false, msg: 'Deu erro nos ícones.' }; } }); };
  h('icones:estado', () => estado());
  h('icones:trocas', () => trocas());
  h('icones:trocar', (w, lugar, id) => trocar(String(lugar || ''), String(id || ''), w));
  h('icones:voltar', (w, lugar, id) => voltar(String(lugar || ''), id ? String(id) : ''));
  h('icones:exportar', (w) => exportar(w));
  h('icones:importar', (w) => importar(w));
  h('icones:abrir', () => { require('../windows').openIcones(); return { ok: true }; });
}
module.exports = { iniciar, estado, trocas, trocar, voltar, exportar, importar, limpaSvg, PROGRAMAS, BARRA };
