'use strict';
/**
 * Vidro Líquido da barra (30/12): foto da tela atrás da barra, para o vidro borrar e entortar o que está embaixo.
 * A janela transparente do Windows não consegue fazer isso sozinha.
 *
 * - A barra abre na hora, com o vidro simples; a foto chega logo depois e entra com uma transição (command/vidro-barra.js).
 * - A foto existe só na memória: não vai para arquivo, log nem IA, e é descartada quando a barra fecha.
 * - Em jogo, ou no Windows sem suporte, fica o vidro simples.
 * Para tirar: apagar este arquivo, o command/vidro-barra.js e as linhas que chamam os dois.
 */
const _avisaErro = (o, e) => require('../utils/aviso-erro').avisa(o, e);
const ESTILO = 'liquido';
const LARGURA = 1280;      // o vidro borra a imagem: não precisa da resolução inteira
const ESPERA = 80;         // ms para o Windows tirar a barra da foto
const VELHA = 1500;        // ms: foto mais velha que isso é refeita ao voltar para a barra ou ao soltar o arraste
const BUILD_MIN = 19041;   // Windows 10 2004: antes dele a barra sairia como um retângulo preto na foto

let _win = null, _ocupado = false, _denovo = false, _quando = 0, _tela = null, _timer = null, _ligado = false;

const _viva = () => _win && !_win.isDestroyed() && _win.isVisible();
const suporta = (plataforma, versao) => plataforma === 'win32' && (+String(versao || '').split('.')[2] || 0) >= BUILD_MIN;
/** A fonte do monitor pedido; sem certeza de qual é (vários monitores e nenhum bate), nenhuma: melhor sem foto que a do monitor errado. */
function escolheFonte(fontes, id) {
  const l = fontes || [];
  return l.find((f) => String(f.display_id) === String(id)) || (l.length === 1 ? l[0] : null);
}
function _estiloLiquido() {
  try { return require('../utils/bar-look').buildLook(require('../state-store').get('barEstilo', undefined)).estilo === ESTILO; }
  catch (e) { _avisaErro('vidro-barra:29', e); return false; }
}
function _emJogo() {
  try { return !!require('../game/game-overlay').isGameMode(); } catch (e) { _avisaErro('vidro-barra:32', e); return false; }
}
function _manda(d) { try { if (_win && !_win.isDestroyed()) _win.webContents.send('barra:vidro', d); } catch (e) { /* esperado: janela fechando */ } }
const _lugar = () => { const b = _win.getBounds(); return { x: b.x, y: b.y }; };

async function fotografa() {
  if (!_viva() || _emJogo() || !suporta(process.platform, require('os').release())) return;
  if (_ocupado) { _denovo = true; return; }
  _ocupado = true;
  const t0 = Date.now();
  try {
    const { desktopCapturer, screen } = require('electron');
    const d = screen.getDisplayMatching(_win.getBounds());
    const w = Math.min(LARGURA, d.size.width);
    _win.setContentProtection(true);
    await new Promise((ok) => setTimeout(ok, ESPERA));
    if (!_viva()) return;
    const fontes = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: w, height: Math.round(w * d.size.height / d.size.width) } });
    const f = escolheFonte(fontes, d.id);
    if (!f || f.thumbnail.isEmpty() || !_viva()) return;
    const url = 'data:image/jpeg;base64,' + f.thumbnail.toJPEG(84).toString('base64');
    _quando = Date.now(); _tela = d.id;
    _manda({ url, tela: d.bounds, janela: _lugar() });
    console.log('[vidro-barra] foto em ' + (_quando - t0) + ' ms');
  } catch (e) { _avisaErro('vidro-barra:56', e); }
  finally {
    _ocupado = false;
    try { if (_win && !_win.isDestroyed()) _win.setContentProtection(false); } catch (e) { /* esperado: janela fechou */ }
    if (_denovo) { _denovo = false; if (_ligado) setImmediate(fotografa); }
  }
}
function _limpa() { _ligado = false; _denovo = false; _quando = 0; _tela = null; clearTimeout(_timer); _manda(null); }

/** Chamada uma vez, quando a janela da barra é criada (windows.js). */
function liga(win) {
  _win = win;
  /* setImmediate: o showCommand ainda põe a barra no monitor do mouse logo depois do show() */
  win.on('show', () => { if (!_estiloLiquido()) return; _ligado = true; setImmediate(fotografa); });
  win.on('hide', _limpa);
  win.on('focus', () => { if (_ligado && _quando && Date.now() - _quando > VELHA) fotografa(); });
  win.on('move', () => {
    if (!_ligado) return;
    _manda({ janela: _lugar() });
    clearTimeout(_timer);
    _timer = setTimeout(() => {
      if (!_ligado || !_viva()) return;
      const id = require('electron').screen.getDisplayMatching(_win.getBounds()).id;
      if (id !== _tela || Date.now() - _quando > VELHA) fotografa();
    }, 300);
  });
  /* a barra trocou de estilo já aberta: liga ou desliga na hora */
  const { ipcMain } = require('electron');
  ipcMain.removeAllListeners('barra:vidro-usa');
  ipcMain.on('barra:vidro-usa', (e, on) => {
    if (!_win || _win.isDestroyed() || e.sender !== _win.webContents) return;
    if (!on) { if (_ligado) _limpa(); return; }
    if (!_ligado && _viva()) { _ligado = true; fotografa(); }
  });
}
module.exports = { liga, suporta, escolheFonte, ESTILO };
