'use strict';
/**
 * @module features/volei
 * @description Partida de vôlei, dupla contra dupla, só para assistir: uma janela larga e transparente no pé da tela,
 * centralizada, com a rede no meio, o time vermelho na esquerda e o azul na direita (ou os quatro de praia).
 * O jogo todo roda no renderer (renderer/volei): o ponto é montado antes, cada golpe começa antes para a bola chegar
 * na mão no quadro do contato (extras.contato dos .glb), e a bola voa em parábola. Aqui só a janela: abrir, fechar,
 * deixar o clique passar fora dos bonecos, e sumir em jogo.
 *   iniciar({praia}) / parar() / alterna() / ativo()
 * Nada é gravado.
 */
const path = require('path');
const PRELOAD = path.join(__dirname, '..', '..', 'preload', 'preload.js');
const W = 680, H = 330;

let _win = null, _hit = false, _praia = false;
const _ok = (w) => w && !w.isDestroyed();
const ativo = () => _ok(_win);
const _emJogo = () => { try { return require('./companion').emJogo(); } catch (_) { return false; } };

function iniciar(opts) {
  if (ativo()) return { ok: true, msg: 'O vôlei já está rolando. Clique com o botão direito num deles para parar.' };
  if (_emJogo()) return { ok: false, msg: 'Em jogo não: a partida atrapalharia a tela.' };
  const { BrowserWindow, screen } = require('electron');
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const w = Math.min(W, wa.width), x = wa.x + Math.round((wa.width - w) / 2), y = wa.y + wa.height - H;
  _praia = !!(opts && opts.praia); _hit = false;
  const win = new BrowserWindow({
    width: w, height: H, x, y,
    transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false, focusable: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false }
  });
  _win = win;
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });   // só os bonecos e o placar pegam o clique (renderer manda volei:hit)
  try { require('../game/game-overlay').register('volei', win, { visivelEmJogo: false }); } catch (_) {}
  win.loadFile(require('../utils/paths').rendererHtml('volei', 'index.html'), { query: _praia ? { praia: '1' } : {} }).catch((e) => console.error('[volei] index.html:', e.message));
  win.once('ready-to-show', () => { try { win.showInactive(); } catch (_) {} });
  win.on('closed', () => { if (_win === win) _win = null; });
  return { ok: true, msg: (_praia ? 'Vôlei de praia!' : 'Vôlei: vermelho × azul!') + ' Botão direito num dos Du-Dus para parar.' };
}

function parar() {
  if (!ativo()) { _win = null; return { ok: true, msg: 'Não tinha vôlei rolando.' }; }
  const w = _win; _win = null;
  try { w.destroy(); } catch (_) {}
  return { ok: true, msg: 'Fim do vôlei.' };
}
const alterna = (opts) => (ativo() ? parar() : iniciar(opts));

/* o renderer avisa quando o mouse entra/sai de um boneco (ou do placar) */
function hit(on) {
  on = !!on; if (on === _hit || !ativo()) return; _hit = on;
  try { _win.setIgnoreMouseEvents(!on, { forward: true }); } catch (_) {}
}

module.exports = { iniciar, parar, alterna, ativo, hit, W, H };
