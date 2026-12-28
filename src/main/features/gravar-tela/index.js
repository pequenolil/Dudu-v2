'use strict';
const { avisa: _avisaErro } = require('../../utils/aviso-erro');
/**
 * @module gravar-tela
 * @description "Print de vídeo" para o Eizou (28/12, pedido do Lucas: "ao invés de ser só um print, tu printa um
 * vídeo, que manda pro quadros e transforma esse vídeo em um gif imediatamente… 5 sec por exemplo").
 *
 *   1. uma janela transparente por cima da tela: arraste o pedaço (como o Win+Shift+S) e escolha o tempo: 3 s a 2 min,
 *      ou o seu (28/12: "cena longa"); Esc, ou o 🎥 de novo, para antes;
 *   2. uma moldura vermelha POR FORA do pedaço (não sai na gravação) conta 3-2-1 e grava com o ffmpeg (gdigrab);
 *   3. vira GIF (o mesmo recorte do "vídeo → GIF" do Eizou), fica em Documentos\Bancada Du-Du\Gravações e abre no
 *      Eizou, que pergunta como estudar (GIF ref, quadros, por baixo).
 *
 * Módulo à parte: janela, preload (preload/gravar-tela-preload.js) e página (renderer/gravar-tela/) só dele.
 * Funciona no Du-Du e no Eizou sozinho (só precisa do ffmpeg, que o Eizou portátil já leva).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
let _ativo = false;
let _parar = null;   // gravando: para antes do tempo (Esc ou pedir para gravar de novo)
const MAX_SEG = 120;
/* tempo pedido → segundos válidos (1 a 2 min) */
const segundosOk = (s) => { const n = Math.round(+s); return n >= 1 && n <= MAX_SEG ? n : 5; };
/* largura do GIF: clipes longos ficam menores para o Eizou aguentar (mais ou menos o peso de 20 s a 12 fps em 800 px) */
function largDoGif(w, segundos, fps) { const base = Math.min(800, Math.round(w)), q = segundos * fps; return q <= 240 ? base : Math.max(240, Math.round(base * Math.sqrt(240 / q))); }

function pastaGravacoes() {
  const B = require('../bancada');
  const p = path.join(path.dirname(B.raiz()), 'Gravações');
  fs.mkdirSync(p, { recursive: true });
  return p;
}
const _carimbo = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + 'h' + z(d.getMinutes()) + 'm' + z(d.getSeconds()); };

/* 1) escolher o pedaço: resolve { x, y, w, h (DIP, absolutos), segundos, fps } ou null */
function escolherPedaco(o) {
  const { BrowserWindow, screen, ipcMain } = require('electron');
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), b = d.bounds;
  return new Promise((ok) => {
    const w = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: b.height, show: false, frame: false, transparent: true, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, backgroundColor: '#00000000',
      webPreferences: { preload: path.join(__dirname, '..', '..', '..', 'preload', 'gravar-tela-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
    });
    w.setAlwaysOnTop(true, 'screen-saver', 2); w.setMenu(null);
    let feito = false;
    const fim = (r) => { if (feito) return; feito = true; try { ipcMain.removeHandler('gravarTela:pronto'); } catch (e) { /* esperado: já saiu */ } try { if (!w.isDestroyed()) w.close(); } catch (e) { /* esperado: fechando */ } ok(r); };
    try { ipcMain.removeHandler('gravarTela:pronto'); } catch (e) { /* esperado: ainda não tinha */ }
    ipcMain.handle('gravarTela:pronto', (_e, r) => {
      if (!r || !(r.w >= 16 && r.h >= 16)) { fim(null); return { ok: true }; }
      fim({ x: b.x + r.x, y: b.y + r.y, w: r.w, h: r.h, segundos: segundosOk(r.segundos), fps: [12, 24].includes(+r.fps) ? +r.fps : 12 });
      return { ok: true };
    });
    w.on('closed', () => fim(null));
    w.loadFile(require('../../utils/paths').rendererHtml('gravar-tela', 'index.html'), { query: { s: String(o.segundos || 5), f: String(o.fps || 12) } })
      .then(() => { w.show(); w.focus(); }).catch((e) => { _avisaErro('gravar-tela:58', e); fim(null); });
  });
}

/* 2) moldura por fora do pedaço, com a contagem: não pega o mouse e não aparece na gravação */
function moldura(r) {
  const { BrowserWindow } = require('electron'), M = 6;
  const w = new BrowserWindow({ x: Math.round(r.x - M), y: Math.round(r.y - M - 22), width: Math.round(r.w + M * 2), height: Math.round(r.h + M * 2 + 22), show: false, frame: false, transparent: true,
    resizable: false, movable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, backgroundColor: '#00000000', webPreferences: { contextIsolation: true, sandbox: true } });
  w.setAlwaysOnTop(true, 'screen-saver', 2); w.setIgnoreMouseEvents(true);
  const html = '<!DOCTYPE html><html><body style="margin:0;background:transparent;overflow:hidden;font:600 13px Segoe UI,sans-serif">' +
    '<div id="t" style="height:22px;line-height:22px;color:#fff;text-shadow:0 1px 2px #000;padding-left:4px">●</div>' +
    '<div style="position:absolute;left:0;top:22px;right:0;bottom:0;border:' + M + 'px solid rgba(230,40,40,.9);box-sizing:border-box"></div></body></html>';
  w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).then(() => w.showInactive()).catch((e) => _avisaErro('gravar-tela:71', e));
  return { texto: (t) => { try { if (!w.isDestroyed()) w.webContents.executeJavaScript('document.getElementById("t").textContent=' + JSON.stringify(t)); } catch (e) { /* esperado: fechando */ } }, fecha: () => { try { if (!w.isDestroyed()) w.close(); } catch (e) { /* esperado: fechando */ } } };
}

/* argumentos do ffmpeg (separado para dar para testar): pixels físicos, tamanho par, sem o cursor */
function argsGravar(fis, segundos, fps, saida) {
  const W = Math.max(16, fis.width - (fis.width % 2)), H = Math.max(16, fis.height - (fis.height % 2));
  return ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'gdigrab', '-framerate', String(fps), '-draw_mouse', '0',
    '-offset_x', String(Math.round(fis.x)), '-offset_y', String(Math.round(fis.y)), '-video_size', W + 'x' + H,
    '-t', String(segundos), '-i', 'desktop', '-c:v', 'mpeg4', '-q:v', '2', '-pix_fmt', 'yuv420p', saida];
}

/**
 * Grava um pedaço da tela e devolve { ok, arq, nome, bytes } (GIF).
 * o: { segundos, fps, larg, esconder: BrowserWindow (minimiza enquanto grava), abrir(arq) }
 */
async function gravar(o = {}) {
  if (process.platform !== 'win32') return { ok: false, msg: 'Gravar a tela só funciona no Windows.' };
  if (_ativo) { if (_parar) { _parar(); return { ok: false, cancelado: true, msg: 'Parando a gravação…' }; } return { ok: false, msg: 'Já estou gravando.' }; }
  const B = require('../bancada'), ff = B.ffmpeg();
  if (!ff) return { ok: false, msg: 'Não achei o ffmpeg (ele grava a tela).' };
  _ativo = true;
  const esc = o.esconder && !o.esconder.isDestroyed() ? o.esconder : null;
  try {
    if (esc) { esc.minimize(); await new Promise((r) => setTimeout(r, 350)); }
    const r = await escolherPedaco(o);
    if (!r) return { ok: false, cancelado: true, msg: 'Gravação cancelada.' };
    const { screen } = require('electron');
    const fis = screen.dipToScreenRect ? screen.dipToScreenRect(null, { x: r.x, y: r.y, width: r.w, height: r.h }) : { x: r.x, y: r.y, width: r.w, height: r.h };
    const mol = moldura(r);
    for (const n of [3, 2, 1]) { mol.texto(n + '…'); await new Promise((ok) => setTimeout(ok, 700)); }
    mol.texto('● gravando ' + r.segundos + ' s');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eizou-grava-')), mp4 = path.join(tmp, 'tela.mp4');
    let res;
    try {
      const t0 = Date.now(), mm = (s) => s < 60 ? s + ' s' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
      const tick = setInterval(() => { const f = Math.max(0, r.segundos - Math.floor((Date.now() - t0) / 1000)); mol.texto('● gravando… ' + mm(f) + (r.segundos > 10 ? '   (Esc para)' : '')); }, 500);
      const { globalShortcut } = require('electron');
      res = await new Promise((ok) => {
        let err = '', p;
        try { p = spawn(ff, argsGravar(fis, r.segundos, r.fps, mp4), { windowsHide: true }); } catch (e) { ok({ code: -1, err: e.message }); return; }
        /* parar antes: o ffmpeg termina o arquivo direitinho quando recebe "q" */
        _parar = () => { _parar = null; try { p.stdin.write('q'); } catch (e) { /* esperado: já terminou */ } };
        try { globalShortcut.register('Escape', () => { if (_parar) _parar(); }); } catch (e) { /* esperado: outro programa usa o Esc */ }
        p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
        p.on('error', (e) => ok({ code: -1, err: e.message }));
        p.on('close', (code) => ok({ code, err }));
      });
      clearInterval(tick); _parar = null;
      try { globalShortcut.unregister('Escape'); } catch (e) { /* esperado: não estava registrado */ }
      const real = Math.max(1, Math.min(r.segundos, (Date.now() - t0) / 1000));
      mol.texto('transformando em GIF…');
      if (res.code !== 0 || !fs.existsSync(mp4)) return { ok: false, msg: 'O ffmpeg não conseguiu gravar. ' + String(res.err || '').split('\n').filter(Boolean).slice(-1).join(' ').slice(0, 200) };
      const g = await require('../bancada/video').recortar(ff, mp4, 0, real, r.fps, o.larg || largDoGif(r.w, real, r.fps));
      if (!g || !g.ok) return g || { ok: false, msg: 'Não consegui fazer o GIF.' };
      const base = path.join(pastaGravacoes(), 'gravação ' + _carimbo()), arq = base + '.gif';
      fs.writeFileSync(arq, g.bytes);
      if (real > 10) { try { fs.copyFileSync(mp4, base + '.mp4'); } catch (e) { _avisaErro('gravar-tela:128', e); } }   // cena longa: o vídeo (tamanho cheio) fica junto do GIF
      console.log('[gravar-tela] ' + Math.round(real) + ' s a ' + r.fps + ' fps → ' + path.basename(arq) + ' (' + Math.round(g.bytes.length / 1024) + ' KB)');
      /* (28/12, pedido do Lucas) as gravações também vão para a Galeria: a pasta Gravações entra nas pastas dela (uma vez);
       * se já estiver dentro de outra pasta da Galeria, ela vê o arquivo novo sozinha */
      try { const G = require('../galeria'); if (G && G.adicionarPasta) await G.adicionarPasta(path.dirname(arq)); } catch (e) { /* esperado: Eizou sozinho, sem a Galeria */ }
      if (o.abrir) { try { await o.abrir(arq); } catch (e) { _avisaErro('gravar-tela:133', e); } }
      return { ok: true, arq, nome: path.basename(arq), msg: 'Gravei ' + Math.round(real) + ' s: abrindo no Eizou.' };
    } finally {
      mol.fecha();
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* esperado: já foi apagado */ }
    }
  } catch (e) { _avisaErro('gravar-tela:139', e); return { ok: false, msg: 'Não consegui gravar a tela.' }; }
  finally {
    _ativo = false; _parar = null;
    try { require('electron').globalShortcut.unregister('Escape'); } catch (e) { /* esperado: não estava registrado */ }
    if (esc && !esc.isDestroyed()) { esc.restore(); esc.focus(); }
  }
}

module.exports = { gravar, argsGravar, pastaGravacoes, segundosOk, largDoGif };
