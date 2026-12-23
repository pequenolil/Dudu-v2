'use strict';
/**
 * @module features/bola
 * @description Bolinha de tênis anti-estresse: uma bola 3D solta na tela para apertar, arrastar e jogar.
 * Quica nas bordas e na barra de tarefas, amassa ao bater, estica no voo e rola no chão.
 *
 * A física fica aqui (sabe a tela): a janela pequena da bola (128 px) anda pela tela como o mascote do
 * companion-vivo. O desenho e as animações ficam em renderer/bola (player do Du-Du 3D + gancho da bola).
 * Medidas do modelo (LEIA-ME da bola): raio 0,12 unidade → aqui 28 px, então 1 unidade = 233 px.
 *
 *   abrir() / fechar() / alterna() / aberta()
 *   pega() / larga() / hit(bool)     (renderer: clique, soltar, mouse em cima da bola)
 * Some em jogo (game-overlay) e não grava nada. criar(cfg) faz outros brinquedos com a mesma física (features/dado.js).
 */
const path = require('path');
const PRELOAD = path.join(__dirname, '..', '..', 'preload', 'preload.js');

/* Um brinquedo solto na tela (a bola, o dado…): mesma física, outra janela, outro desenho.
 * cfg: nome (prefixo dos canais e da janela), pasta (renderer/<pasta>/index.html), R (raio, px), S (lado da janela, px),
 *      U (px por unidade do modelo), E (quique), VMAX (unidades/s), atrito (no chão), cola(f) (s grudado na parede ao bater),
 *      msg { abre, ja, guarda, guardada } */
function criar(cfg) {
const NOME = cfg.nome, R = cfg.R, S = cfg.S, U = cfg.U, G = 7 * U, E = cfg.E, VMAX = cfg.VMAX * U, ATRITO = cfg.atrito, M = cfg.msg;
let win = null, laco = null, st = null, ultT = 0, ultEnvio = '', parado = 0, escondida = false, pronta = false;

function aberta() { return !!(win && !win.isDestroyed()); }
function _send(c, p) { try { if (aberta()) win.webContents.send(c, p); } catch (_) {} }
function _area(x, y) {
  const { screen } = require('electron');
  return screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) }).workArea;
}

/* lanca = { x, y, vx, vy } em px e px/s: a bola sai de um ponto com velocidade (o Du-Du tenista saca a bola dele) */
function abrir(lanca) {
  const L = lanca && isFinite(+lanca.x) && isFinite(+lanca.y) ? lanca : null;
  if (aberta()) {
    if (L && st && !st.mao) { st.x = +L.x; st.y = +L.y; st.vx = +L.vx || 0; st.vy = +L.vy || 0; st.cola = 0; st.rot = -st.vx / R; st.px = null; st.semAr = !!L.semAr; }
    const estavaEscondida = escondida; escondida = false;
    if (estavaEscondida) st.px = null;   // preparada pelo saque: aparece já voando, no ponto da raquete
    ultT = Date.now(); if (!laco) laco = setInterval(_passo, 16);
    try { if (pronta) win.showInactive(); } catch (_) {}
    return { ok: true, msg: M.ja };
  }
  return _cria(L, false);
}
/* o Du-Du tenista vai sacar daqui a pouco: cria a janela da bola escondida para ela aparecer na hora do saque */
function preparar() { if (!aberta()) _cria(null, true); }
function _cria(L, esconder) {
  const { BrowserWindow, screen } = require('electron');
  const cur = L ? { x: +L.x, y: +L.y } : screen.getCursorScreenPoint(), wa = _area(cur.x, cur.y);
  st = { x: Math.min(Math.max(cur.x, wa.x + R), wa.x + wa.width - R), y: L ? Math.min(Math.max(cur.y, wa.y + R), wa.y + wa.height - R) : wa.y + R + 40,
    vx: L ? +L.vx || 0 : 0, vy: L ? +L.vy || 0 : 0, rot: L ? -(+L.vx || 0) / R : 0, mao: false, cola: 0, hit: false, lancada: !!L, semAr: !!(L && L.semAr) };
  win = new BrowserWindow({
    width: S, height: S, x: Math.round(st.x - S / 2), y: Math.round(st.y - S / 2),
    transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false, focusable: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });   // só a bola recebe o clique (hit)
  try { require('../game/game-overlay').register(NOME, win, { visivelEmJogo: false }); } catch (_) {}
  win.loadFile(require('../utils/paths').rendererHtml(cfg.pasta, 'index.html')).catch((e) => console.error('[' + NOME + '] index.html:', e.message));
  escondida = !!esconder; pronta = false;
  win.once('ready-to-show', () => { pronta = true; try { if (!escondida) win.showInactive(); } catch (_) {} });
  win.on('closed', () => { win = null; _para(); });
  ultT = Date.now();
  if (!escondida) laco = setInterval(_passo, 16);
  else setTimeout(() => { if (escondida && aberta()) { try { win.destroy(); } catch (_) {} } }, 15000);   // preparou e não sacou: fecha
  return { ok: true, msg: M.abre };
}

function _para() { if (laco) { clearInterval(laco); laco = null; } }

function fechar() {
  if (!aberta()) return { ok: true, msg: M.guardada };
  _send(NOME + ':sai');
  const w = win; win = null; st = null;   // some já para o resto do app (a janela fecha depois da animação)
  setTimeout(() => { try { if (w && !w.isDestroyed()) w.destroy(); } catch (_) {} }, 380);   // dá tempo da animação "sai"
  _para();
  return { ok: true, msg: M.guarda };
}
const alterna = () => (aberta() && !escondida ? fechar() : abrir());

function pega() {
  if (!st) return;
  st.mao = true; st.vx = st.vy = 0; st.cola = 0; st.semAr = false;
  try { win.setIgnoreMouseEvents(false); } catch (_) {}
}
function larga(opts) {
  if (!st || !st.mao) return;
  st.mao = false;
  const v = Math.hypot(st.vx, st.vy);
  if (v > VMAX) { st.vx *= VMAX / v; st.vy *= VMAX / v; }
  if (cfg.jogaParado && v < U && !(opts && opts.clique)) st.vy -= cfg.jogaParado * U;   // dado solto parado: dá um pulinho para rolar
  if (v < 1.2 * U) _send(NOME + ':solta');   // soltou parada: volta balançando
  _send(NOME + ':larga', { rapido: v >= 1.2 * U });
  if (!st.hit) try { win.setIgnoreMouseEvents(true, { forward: true }); } catch (_) {}
}
function hit(on) {
  if (!st) return;
  st.hit = !!on;
  if (st.mao) return;
  try { win.setIgnoreMouseEvents(!on, { forward: true }); } catch (_) {}
}

/* batida numa parede: normal = da parede para dentro da tela (px, y para baixo); forca em unidades/s */
function _bate(nx, ny, forca) { if (forca >= 0.5) _send(NOME + ':bate', { nx, ny, forca }); }

function _passo(dtTeste) {
  if (!aberta() || !st) { _para(); return; }
  const agora = Date.now(), dt = dtTeste || Math.min(0.05, (agora - ultT) / 1000); ultT = agora;
  if (dt <= 0) return;
  const n = Math.ceil(dt / 0.008), h = dt / n;
  let chao = false;
  for (let i = 0; i < n; i++) {
    const wa = _area(st.x, st.y), x0 = wa.x + R, x1 = wa.x + wa.width - R, y0 = wa.y + R, y1 = wa.y + wa.height - R;
    if (st.mao) {   // segurando: a bola vai atrás do cursor (com um tiquinho de atraso, para "pesar") e mede a velocidade
      const { screen } = require('electron'); const c = screen.getCursorScreenPoint();
      const ax = st.x, ay = st.y, k = 1 - Math.exp(-28 * h);
      st.x = Math.min(Math.max(st.x + (c.x - st.x) * k, x0), x1); st.y = Math.min(Math.max(st.y + (c.y - st.y) * k, y0), y1);
      const kv = 1 - Math.exp(-22 * h);
      st.vx += ((st.x - ax) / h - st.vx) * kv; st.vy += ((st.y - ay) / h - st.vy) * kv; st.rot *= Math.exp(-6 * h);
      continue;
    }
    if (st.cola > 0) { st.cola -= h; continue; }   // grudada um instante na parede enquanto amassa
    st.vy += G * h;
    const ar = st.semAr ? 1 : Math.exp(-0.12 * h); st.vx *= ar; st.vy *= ar;   // semAr: lançada na conta (partida de tênis), chega onde devia
    st.x += st.vx * h; st.y += st.vy * h;
    /* chão (barra de tarefas) */
    if (st.y > y1 || st.y < y0 || st.x < x0 || st.x > x1) st.semAr = false;
    if (st.y > y1) {
      st.y = y1; const f = st.vy / U;
      if (f < 0.45) { st.vy = 0; st.vx *= Math.exp(-ATRITO * h); chao = true; }
      else { _bate(0, -1, f); st.vy = -st.vy * E; st.cola = cfg.cola(f); if (cfg.atritoQuique) st.vx *= cfg.atritoQuique; }
      st.rot = -st.vx / R;   // rolando para a direita = gira no sentido do relógio
    }
    if (st.y < y0) { st.y = y0; const f = -st.vy / U; if (f > 0) { _bate(0, 1, f); st.vy = -st.vy * E; st.rot = st.vx / R; } }
    if (st.x < x0) { st.x = x0; const f = -st.vx / U; if (f > 0) { _bate(1, 0, f); st.vx = -st.vx * E; st.rot = -st.vy / R; } }
    if (st.x > x1) { st.x = x1; const f = st.vx / U; if (f > 0) { _bate(-1, 0, f); st.vx = -st.vx * E; st.rot = st.vy / R; } }
  }
  if (chao && Math.abs(st.vx) < 2) { st.vx = 0; st.rot = 0; }
  const px = Math.round(st.x - S / 2), py = Math.round(st.y - S / 2);
  if (px !== st.px || py !== st.py) { st.px = px; st.py = py; try { win.setPosition(px, py); } catch (_) {} }   // parada: não mexe na janela
  /* estado para o desenho: só quando muda (parada no chão não manda nada) */
  const e = { vx: +(st.vx / U).toFixed(2), vy: +(st.vy / U).toFixed(2), rot: +st.rot.toFixed(2), mao: st.mao, chao };
  const k = JSON.stringify(e);
  if (k !== ultEnvio) { ultEnvio = k; parado = 0; _send(NOME + ':estado', e); }
  else if (++parado > 120 && !st.mao && chao) { /* parada há 2 s: segue o laço (pode ser jogada de novo), mas sem custo */ }
}

return { abrir, preparar, fechar, alterna, aberta: () => aberta() && !escondida, pega, larga, hit, enviar: _send, _passo, _estado: () => st, _constantes: { R, S, U, G, E, VMAX } };
}

/* a bolinha de tênis: raio 0,12 unidade → 28 px (1 unidade = 233 px); quique 0,75 (0,8 no bola.js: quicava ~10 s numa tela inteira) */
const bola = criar({ nome: 'bola', pasta: 'bola', R: 28, S: 128, U: 28 / 0.12, E: 0.75, VMAX: 11, atrito: 0.7,
  cola: (f) => (f > 5 ? 0.07 : f > 2.2 ? 0.045 : 0),
  msg: { abre: 'Toma a bolinha! Aperta, arrasta e joga. Botão direito nela guarda.', ja: 'A bolinha já está na tela. Aperta ela!', guarda: 'Guardei a bolinha.', guardada: 'A bolinha já estava guardada.' } });

module.exports = Object.assign({ criar }, bola);
