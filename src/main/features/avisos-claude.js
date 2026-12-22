'use strict';
/**
 * @module features/avisos-claude
 * @description O Du-Du avisa quando o Claude (que mexe no código pelo app do Claude) termina alguma coisa.
 *
 * Só rodando pelo código (não no instalador): o Claude grava um .json em `<pasta do projeto>/.avisos-claude/`
 * ({ "msg": "Terminei X. Quer continuar?", "titulo"?: "..." }) e o Du-Du mostra na barra, no companheiro e numa
 * notificação do Windows (com som), e apaga o arquivo. A pasta fica fora do git e do instalador.
 *
 *   iniciar() / parar() / _teste.ler(arquivo)
 */
const fs = require('fs');
const path = require('path');

let _w = null, _pasta = '', _t = null;
const _vistos = new Map();   // arquivo → mtime já mostrado (o fs.watch avisa duas vezes)

function _mostra(msg, titulo) {
  msg = String(msg || '').trim().slice(0, 300);
  if (!msg) return;
  console.log('[avisos-claude] ' + msg);
  try {
    const windows = require('../windows');
    windows.showCommand();
    const c = windows.getCommand && windows.getCommand();
    if (c && !c.isDestroyed()) {
      const manda = () => { try { if (!c.isDestroyed()) c.webContents.send('cmd:greet', msg, 'feliz'); } catch (_) {} };
      if (c.webContents.isLoading()) c.webContents.once('did-finish-load', () => setTimeout(manda, 800)); else manda();
    }
  } catch (_) {}
  try { require('./companion').say(msg, 'feliz', false, 12000); } catch (_) {}
  try {
    const { Notification } = require('electron');
    if (Notification && Notification.isSupported()) new Notification({ title: String(titulo || 'Du-Du · Claude terminou'), body: msg, silent: false }).show();
  } catch (_) {}
}

/** lê um aviso; devolve a mensagem (ou '' se não for um aviso válido) */
function ler(arq) {
  try {
    const st = fs.statSync(arq);
    if (!st.isFile() || st.size > 8192 || !/\.json$/i.test(arq)) return null;
    if (_vistos.get(arq) === st.mtimeMs) return null;
    _vistos.set(arq, st.mtimeMs);
    const j = JSON.parse(fs.readFileSync(arq, 'utf8').replace(/^\uFEFF/, ''));
    return { msg: String((j && j.msg) || '').trim(), titulo: j && j.titulo };
  } catch (_) { return null; }
}

function _varre() {
  let nomes = [];
  try { nomes = fs.readdirSync(_pasta); } catch (_) { return; }
  for (const n of nomes.sort()) {
    const arq = path.join(_pasta, n);
    const a = ler(arq);
    if (!a) continue;
    if (a.msg) _mostra(a.msg, a.titulo);
    try { fs.unlinkSync(arq); } catch (_) {}   // só os avisos que o próprio Du-Du já mostrou
  }
}

function iniciar() {
  let app = null;
  try { app = require('electron').app; } catch (_) {}
  if (!app || app.isPackaged) return false;   // instalado: não tem Claude mexendo no código
  _pasta = path.join(app.getAppPath(), '.avisos-claude');
  try { fs.mkdirSync(_pasta, { recursive: true }); } catch (_) { return false; }
  _varre();   // aviso que chegou com o Du-Du fechado
  try {
    _w = fs.watch(_pasta, () => { clearTimeout(_t); _t = setTimeout(_varre, 400); });   // espera o arquivo terminar de chegar
  } catch (_) { _w = null; }
  return true;
}
function parar() { try { if (_w) _w.close(); } catch (_) {} _w = null; clearTimeout(_t); }

module.exports = { iniciar, parar, _teste: { ler, varre: _varre, setPasta: (p) => { _pasta = p; }, mostra: (f) => { _mostra = f; } } };
