'use strict';
/**
 * @module features/tenis
 * @description Partida de tênis entre dois Du-Dus tenistas (só para assistir): um em cada canto de baixo da tela, a
 * bolinha de verdade (features/bola) voando em arco de um para o outro. Quem recebe começa o golpe uns 0,55 s antes da
 * bola chegar (o "rebate" bate na bola em 0,55 s: LEIA-ME-TENISTA), e a bola volta. De vez em quando um erra e leva a
 * bolada na testa, o outro comemora e o ponto vai para o placar em cima de cada um. Quem fez o ponto saca.
 *
 * As animações do tenista recebem a bola da direita: o da direita é o mesmo modelo espelhado (renderer/tenis).
 * A conta do arco é exata (a bola vai "sem ar": features/bola semAr): vx = dx/T, vy = (dy - G·T²/2)/T.
 *   iniciar() / parar() / alterna() / ativo()
 * Some (e para) em jogo. Nada é gravado.
 */
const path = require('path');
const bola = require('./bola');
const PRELOAD = path.join(__dirname, '..', '..', 'preload', 'preload.js');
const CW = 150, CH = Math.round(CW * 1.1333), LAB = 28;   // canvas do boneco (mesma proporção do mascote) + faixa do placar
const PONTO = { rebate: [-0.10, 0.47], saque: [-0.16, 1.15] };   // onde a raquete pega a bola (unidades do modelo, a partir dos pés)
const T_REBATE = 0.55, T_SAQUE = 1.02;

let J = { esq: null, dir: null }, _ativo = false, _timers = [], placar = { esq: 0, dir: 0 }, sacador = 'esq', trocas = 0, _rng = Math.random;
const ativo = () => _ativo;
const outro = (l) => (l === 'esq' ? 'dir' : 'esq');
const _ok = (w) => w && !w.isDestroyed();
function _depois(ms, fn) { const t = setTimeout(() => { _timers = _timers.filter((x) => x !== t); if (_ativo) { try { fn(); } catch (e) { console.error('[tenis]', e && e.message); } } }, ms); _timers.push(t); return t; }
function _send(l, c, p) { try { if (_ok(J[l])) J[l].webContents.send(c, p); } catch (_) {} }
const _toca = (l, anim, depois) => _send(l, 'tenis:toca', { anim, depois });
const _emJogo = () => { try { return require('./companion').emJogo(); } catch (_) { return false; } };

/* ponto da raquete na tela (px): o da direita é espelhado */
function ponto(l, qual) {
  const w = J[l]; if (!_ok(w)) return null;
  const b = w.getBounds(), [mx, my] = PONTO[qual], x = l === 'dir' ? -mx : mx;
  return { x: b.x + (x + 0.75) / 1.5 * CW, y: b.y + LAB + CH - (my + 0.1) / 1.7 * CH };
}
/* velocidade para a bola ir de A até B em T segundos com a gravidade da bolinha */
function arco(A, B, T) {
  const G = bola._constantes.G;
  return { vx: (B.x - A.x) / T, vy: (B.y - A.y - 0.5 * G * T * T) / T };
}

function _criaJogador(l, x, y) {
  const { BrowserWindow } = require('electron');
  const w = new BrowserWindow({
    width: CW, height: CH + LAB, x: Math.round(x), y: Math.round(y),
    transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false, focusable: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false }
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  try { require('../game/game-overlay').register('tenis-' + l, w, { visivelEmJogo: false }); } catch (_) {}
  w.loadFile(require('../utils/paths').rendererHtml('tenis', 'index.html'), { query: { lado: l } }).catch((e) => console.error('[tenis] index.html:', e.message));
  w.once('ready-to-show', () => { try { w.showInactive(); } catch (_) {} });
  w.on('closed', () => { if (J[l] === w) { J[l] = null; if (_ativo) parar(); } });
  return w;
}

function iniciar() {
  if (_ativo) return { ok: true, msg: 'A partida já está rolando. Clique com o botão direito num deles para parar.' };
  if (_emJogo()) return { ok: false, msg: 'Em jogo não: a partida atrapalharia a tela.' };
  const { screen } = require('electron');
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const y = wa.y + wa.height - (CH + LAB), margem = Math.round(wa.width * 0.12);
  _ativo = true; placar = { esq: 0, dir: 0 }; sacador = 'esq'; trocas = 0;
  J.esq = _criaJogador('esq', wa.x + margem, y);
  J.dir = _criaJogador('dir', wa.x + wa.width - margem - CW, y);
  try { bola.preparar(); } catch (_) {}   // a bolinha já fica pronta (escondida) para o 1º saque
  _depois(1800, () => { _placar(); saque(sacador); });
  return { ok: true, msg: 'Partida de tênis! Botão direito num dos Du-Dus para parar.' };
}

function parar() {
  if (!_ativo) return { ok: true, msg: 'Não tinha partida rolando.' };
  _ativo = false;
  _timers.forEach(clearTimeout); _timers = [];
  for (const l of ['esq', 'dir']) { const w = J[l]; J[l] = null; try { if (_ok(w)) w.destroy(); } catch (_) {} }
  try { if (bola.aberta()) bola.fechar(); } catch (_) {}
  return { ok: true, msg: 'Fim de jogo: ' + placar.esq + ' × ' + placar.dir + '.' };
}
const alterna = () => (_ativo ? parar() : iniciar());

function _placar() { _send('esq', 'tenis:placar', { eu: placar.esq, outro: placar.dir }); _send('dir', 'tenis:placar', { eu: placar.dir, outro: placar.esq }); }

function saque(l) {
  if (_emJogo()) { parar(); return; }
  trocas = 0;
  _toca(l, 'tenis_parado'); _toca(outro(l), 'tenis_espera');
  _depois(900, () => {
    _toca(l, 'tenis_saque', 'tenis_espera');
    _depois(Math.round(T_SAQUE * 1000), () => lanca(l, 'saque'));
  });
}

/* a bola sai da raquete de `l` e vai para o outro */
function lanca(l, de) {
  const r = outro(l), A = ponto(l, de), B = ponto(r, 'rebate');
  if (!A || !B) { parar(); return; }
  const T = 1.0 + _rng() * 0.3, v = arco(A, B, T);
  bola.abrir({ x: A.x, y: A.y, vx: v.vx, vy: v.vy, semAr: true });
  if (de === 'rebate') try { bola.enviar('bola:bate', { nx: l === 'esq' ? 1 : -1, ny: 0, forca: 3 }); } catch (_) {}   // amassa e faz "pok" na raquete
  recebe(r, T);
}

/* `l` recebe a bola que chega em T segundos: rebate (ou erra, de vez em quando) */
function recebe(l, T) {
  trocas++;
  const erra = trocas > 2 && _rng() < 0.18;   // nunca nas primeiras trocas: dá tempo de ver o rali
  if (erra) {
    _depois(Math.max(0, Math.round((T - 0.9) * 1000)), () => _toca(l, 'tenis_erra', 'tenis_espera'));   // a bola passa por ele (e leva na testa)
    _depois(Math.round((T + 1.0) * 1000), () => {
      const g = outro(l); placar[g]++; _placar();
      _toca(g, 'tenis_comemora');
      _depois(2200, () => { _toca(g, 'tenis_espera'); sacador = g; saque(g); });
    });
    return;
  }
  _depois(Math.max(0, Math.round((T - T_REBATE) * 1000)), () => _toca(l, 'tenis_rebate', 'tenis_espera'));
  _depois(Math.round(T * 1000), () => {
    /* alguém pegou a bola no meio (ou ela não chegou): recomeça o ponto */
    const st = bola._estado(), B = ponto(l, 'rebate');
    if (!st || st.mao || !B || Math.hypot(st.x - B.x, st.y - B.y) > 120) { _depois(2000, () => saque(sacador)); return; }
    lanca(l, 'rebate');
  });
}

module.exports = { iniciar, parar, alterna, ativo, ponto, arco, _set: (o) => { if (o && o.rng) _rng = o.rng; }, _placar: () => placar, CW, CH, LAB };
