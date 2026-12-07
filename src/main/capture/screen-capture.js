'use strict';
/**
 * @module screen-capture
 * @description High-level screen capture API for Du-Du v2.
 *
 * Wraps Electron's desktopCapturer and offloads heavy pixel work
 * (theme extraction, blur-shot generation) to capture-worker.js
 * via a Node worker_thread, keeping the main process responsive.
 *
 * Public surface:
 *   init()                  — start the worker thread
 *   captureScreen(opts)     — grab screen thumbnail → base64 JPEG
 *   captureTheme(opts)      — grab + extract theme palette + glass shot
 *   shutdown()              — terminate the worker
 */
const { desktopCapturer, screen } = require('electron');
const path = require('path');
const { Worker } = require('worker_threads');

/** @type {Worker|null} */
let _worker = null;
let _reqId = 0;
/** @type {Map<number, {resolve: Function, reject: Function, timer: NodeJS.Timeout}>} */
const _pending = new Map();

const WORKER_PATH = path.join(__dirname, 'capture-worker.js');
const WORKER_TIMEOUT_MS = 5_000;

/* ---- Worker management ---- */

/**
 * Initialise (or re-use) the capture worker thread.
 */
function init() {
  if (_worker) return;
  _worker = new Worker(WORKER_PATH);
  _worker.on('message', (msg) => {
    const p = _pending.get(msg.id);
    if (!p) return;
    clearTimeout(p.timer);
    _pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error));
    else p.resolve(msg.result);
  });
  _worker.on('error', (err) => {
    for (const [id, p] of _pending) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    _pending.clear();
    _worker = null;
  });
  _worker.on('exit', () => { _worker = null; });
}

/**
 * Send a job to the worker and return a promise.
 * @param {string} type
 * @param {object} data
 * @returns {Promise<any>}
 */
function _post(type, data) {
  init();
  const id = ++_reqId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      _pending.delete(id);
      reject(new Error(`capture-worker timeout (${type})`));
    }, WORKER_TIMEOUT_MS);
    _pending.set(id, { resolve, reject, timer });
    _worker.postMessage({ id, type, ...data });
  });
}

/* ---- Screen grab (runs on main thread — desktopCapturer is main-only) ---- */

/* Largura padrão dos prints enviados à IA (E2): 768–960 px bastam para ler a tela e custam bem menos. */
const LARGURA_PADRAO = 960;

let _onCapture = null;   // F2: aviso discreto de captura (tray/companheiro pisca)

/**
 * Monitor da janela (C5): o centro do retângulo vindo do window-detect (pixels físicos)
 * é convertido para DIP e casado com os monitores do Electron. Sem janela: monitor principal.
 * @param {{ rect?: {x,y,w,h}, monitor?: {x,y,w,h} }|null} janela
 */
function displayDaJanela(janela) {
  try {
    const r = janela && (janela.rect || janela.monitor);
    if (r && Number.isFinite(r.x) && r.w > 0 && r.h > 0) {
      let pt = { x: Math.round(r.x + r.w / 2), y: Math.round(r.y + r.h / 2) };
      if (typeof screen.screenToDipPoint === 'function') pt = screen.screenToDipPoint(pt);   // Windows: físico -> DIP
      return screen.getDisplayNearestPoint(pt);
    }
  } catch (_) {}
  return screen.getPrimaryDisplay();
}

/**
 * Capture a display as a JPEG base64 string.
 * @param {{ width?: number, quality?: number, janela?: object, displayId?: number|string }} [opts]
 *   janela: resultado do window-detect (rect/monitor) — captura o monitor ONDE ESTÁ a janela (ex.: o jogo).
 * @returns {Promise<{ b64: string, screenW: number, screenH: number, displayId: string }>}
 */
async function captureScreen(opts = {}) {
  let display = displayDaJanela(opts.janela);
  if (opts.displayId != null) {
    const d = screen.getAllDisplays().find((x) => String(x.id) === String(opts.displayId));
    if (d) display = d;
  }
  const { width: sw, height: sh } = display.size;
  const isGameAnalysis = opts.isGameAnalysis === true;
  const thumbWidth = Math.min(opts.width || LARGURA_PADRAO, 1280);
  const thumbHeight = Math.round(thumbWidth * (sh / sw));

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: thumbWidth, height: thumbHeight }
  });

  if (!sources || !sources.length) {
    throw new Error('desktopCapturer returned no sources');
  }

  // A fonte do monitor certo (display_id); se o Windows não informar, cai na primeira como antes
  const src = sources.find((s) => s.display_id && String(s.display_id) === String(display.id)) || sources[0];
  const quality = isGameAnalysis ? 75 : (opts.quality || 70);
  const b64 = src.thumbnail.toJPEG(quality).toString('base64');
  try { if (_onCapture) _onCapture(); } catch (_) {}
  return { b64, screenW: thumbWidth, screenH: thumbHeight, displayId: String(display.id) };
}

/** F2: registra quem avisa que um print foi tirado (o index.js pisca o tray/companheiro). */
function onCapture(fn) { _onCapture = typeof fn === 'function' ? fn : null; }

/**
 * Capture screen and extract theme data (palette + blurred glass shot).
 * Heavy pixel work is done in the worker thread.
 *
 * @param {{ width?: number, quality?: number, barX?: number, barY?: number, barW?: number, barH?: number }} [opts]
 * @returns {Promise<{ dark: boolean, hue: number, shot: string, sw: number, sh: number }>}
 */
async function captureTheme(opts = {}) {
  const { b64, screenW, screenH } = await captureScreen({
    width: opts.width || Math.round(screen.getPrimaryDisplay().size.width / 4),
    quality: opts.quality || 70
  });

  const result = await _post('extractTheme', {
    jpegB64: b64,
    screenW,
    screenH,
    barX: opts.barX || 0,
    barY: opts.barY || 0,
    barW: opts.barW || screenW,
    barH: opts.barH || screenH
  });

  return result;
}

/**
 * Shut down the worker thread.
 */
function shutdown() {
  if (!_worker) return;
  for (const [, p] of _pending) {
    clearTimeout(p.timer);
    p.reject(new Error('capture shutdown'));
  }
  _pending.clear();
  _worker.terminate();
  _worker = null;
}

module.exports = { init, captureScreen, captureTheme, shutdown, displayDaJanela, onCapture, LARGURA_PADRAO };
