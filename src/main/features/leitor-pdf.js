'use strict';
/**
 * @module features/leitor-pdf
 * @description Leitor de mangá / PDF do Du-Du v2 (migrado de leitor.js do protótipo).
 *
 * - Biblioteca: guarda a pasta escolhida em userData/biblioteca.json e lê os arquivos
 *   direto do disco (PDF vira volume; pasta só com imagens vira um volume).
 * - Leitura segura: só lê PDF/imagem que esteja DENTRO da pasta da biblioteca.
 * - Estilo: lê o tema da barra (appData/DuDu/tema.json) e repassa à janela do leitor.
 * - Migra a pasta escolhida no app antigo ("leitor-manga" / "Leitor de Manga") na 1ª vez.
 *
 * Public surface:
 *   init()                — carrega biblioteca, migra, registra canais lib:* e tema:get
 *   abrir(serie, vol)     — normaliza o pedido { serie, vol } (a janela é de windows.js)
 *   setWindow(win)        — janela do leitor (para empurrar o tema)
 *   getTema()             — { estilo, cor, wh, ws } atual da barra
 */
const fs   = require('fs');
const path = require('path');
const { app, ipcMain, dialog } = require('electron');

const PDFRE = /\.pdf$/i;
const IMGRE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
const nat   = new Intl.Collator('pt', { numeric: true, sensitivity: 'base' });

let _libRoot = null;   // pasta escolhida pelo usuário
let _temaRaw = '';
let _tema    = null;
let _win     = null;   // janela do leitor (injetada por windows.js)
let _temaTimer = null;

const libFile  = () => path.join(app.getPath('userData'), 'biblioteca.json');
const temaFile = () => path.join(app.getPath('appData'), 'DuDu', 'tema.json');

function loadLib() {
  const j = require('../dados').ler(libFile(), null);
  if (j && typeof j.path === 'string') _libRoot = j.path;
}
function saveLib() {
  require('../dados').gravar(libFile(), { path: _libRoot });
}
/* Migra a pasta do app antigo (Leitor de Manga) na primeira vez. */
function migra() {
  if (_libRoot) return;
  for (const n of ['leitor-manga', 'Leitor de Manga']) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(app.getPath('appData'), n, 'biblioteca.json'), 'utf8'));
      if (j && typeof j.path === 'string') { _libRoot = j.path; saveLib(); return; }
    } catch (_) {}
  }
}
const libInfo = () => (_libRoot && fs.existsSync(_libRoot)
  ? { name: path.basename(_libRoot) || _libRoot, path: _libRoot } : null);

/* PDFs viram volumes; pasta só com imagens (sem PDF) vira um volume, em ordem de nome. */
function scanLib(root) {
  const out = [];
  (function walk(abs, rel) {
    let ents; try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch (_) { return; }
    const imgs = []; let hasPdf = false;
    for (const d of ents) {
      if (d.isDirectory()) walk(path.join(abs, d.name), rel + d.name + '/');
      else if (d.isFile()) {
        if (PDFRE.test(d.name)) { hasPdf = true; out.push({ name: d.name, dir: rel, rel: rel + d.name }); }
        else if (IMGRE.test(d.name)) imgs.push(d.name);
      }
    }
    if (imgs.length && !hasPdf) {
      imgs.sort(nat.compare);
      const segs = rel.split('/').filter(Boolean);
      out.push({
        name: segs.length ? segs[segs.length - 1] : (path.basename(root) || root),
        dir: segs.length > 1 ? segs.slice(0, -1).join('/') + '/' : '',
        images: imgs.map((n) => rel + n)
      });
    }
  })(root, '');
  return out;
}

/* Só lê arquivo que esteja dentro da pasta da biblioteca (evita sair dela com ../). */
function safeAbs(root, rel) {
  if (!root || typeof rel !== 'string' || !(PDFRE.test(rel) || IMGRE.test(rel))) return null;
  const base = path.resolve(root), abs = path.resolve(base, rel);
  return abs.startsWith(base + path.sep) ? abs : null;
}


/* Tema da barra: o Lembretes grava em %APPDATA%\DuDu\tema.json; lemos e repassamos ao leitor. */
function lerTema() {
  try {
    const raw = fs.readFileSync(temaFile(), 'utf8');
    if (raw === _temaRaw) return false;
    const j = JSON.parse(raw);
    if (!j || typeof j.estilo !== 'string') return false;
    _temaRaw = raw;
    _tema = {
      estilo: j.estilo.slice(0, 20),
      cor: typeof j.cor === 'string' ? j.cor.slice(0, 9) : null,
      wh: typeof j.wh === 'number' ? j.wh : null,
      ws: typeof j.ws === 'number' ? j.ws : null
    };
    return true;
  } catch (_) { return false; }
}
function ligaTema() {
  if (_temaTimer) return;
  _temaTimer = setInterval(() => {
    if (lerTema() && _win && !_win.isDestroyed()) _win.webContents.send('tema', _tema);
  }, 1500);
}
function desligaTema() {
  if (_temaTimer) { clearInterval(_temaTimer); _temaTimer = null; }
}

/* Canais do leitor (lib:* e tema:get). Registrados uma vez em init(). */
function registerIpc() {
  for (const ch of ['lib:last', 'lib:pick', 'lib:scan', 'lib:read', 'tema:get', 'leitor:flutuar']) {
    try { ipcMain.removeHandler(ch); } catch (_) {}
  }
  ipcMain.handle('lib:last', () => libInfo());
  ipcMain.handle('lib:pick', async () => {
    const r = await dialog.showOpenDialog(_win && !_win.isDestroyed() ? _win : undefined, {
      properties: ['openDirectory'], title: 'Escolha a pasta dos seus mangás'
    });
    if (r.canceled || !r.filePaths[0]) return null;
    _libRoot = r.filePaths[0]; saveLib();
    return libInfo();
  });
  ipcMain.handle('lib:scan', () => (_libRoot ? scanLib(_libRoot) : []));
  ipcMain.handle('lib:read', async (_e, rel) => {
    const abs = safeAbs(_libRoot, rel);
    if (!abs) throw new Error('caminho inválido');
    return fs.promises.readFile(abs);
  });
  ipcMain.handle('tema:get', () => _tema);
  /* Leitor flutuante (27/12, pedido do Lucas): janelinha sempre por cima, para ver o livro de animação enquanto anima no Eizou.
   * o: { ligar: true|false, opac: 0.3..1 } → devolve o estado. Guarda o tamanho de antes para voltar. */
  ipcMain.handle('leitor:flutuar', (e, o) => {
    const { BrowserWindow, screen } = require('electron'); const w = BrowserWindow.fromWebContents(e.sender); if (!w || w.isDestroyed()) return { ligado: false };
    o = o || {};
    if (typeof o.opac === 'number') w.setOpacity(Math.max(0.3, Math.min(1, o.opac)));
    if (o.ligar === true && !w._flutua) {
      w._flutua = { b: w.getBounds(), max: w.isMaximized() };
      if (w.isMaximized()) w.unmaximize();
      const ar = screen.getDisplayMatching(w.getBounds()).workArea;
      w.setAlwaysOnTop(true, 'floating'); w.setBounds({ x: ar.x + ar.width - 500, y: ar.y + 40, width: 480, height: Math.min(720, ar.height - 80) });
    } else if (o.ligar === false && w._flutua) {
      const f = w._flutua; w._flutua = null; w.setAlwaysOnTop(false); w.setOpacity(1); w.setBounds(f.b); if (f.max) w.maximize();
    }
    return { ligado: !!w._flutua, opac: w.getOpacity() };
  });
}

/**
 * Registra o leitor: carrega a biblioteca, migra a pasta antiga e liga os canais.
 * Chamado uma vez em ipc-registry.register().
 */
function init() {
  loadLib();
  migra();
  registerIpc();
  lerTema();
}

/**
 * Normaliza o pedido de abertura (série e volume). A janela é criada por windows.openLeitor.
 * @param {string} serie
 * @param {number|null} vol
 * @returns {{ serie: string, vol: number|null }}
 */
function abrir(serie, vol) {
  const s = String(serie || '').trim().slice(0, 120);
  const v = parseInt(vol, 10);
  lerTema();
  return { serie: s, vol: v >= 1 && v <= 9999 ? v : null };
}

/* Nomes da biblioteca (pastas e arquivos, sem extensão), para a barra saber se "abrir X" é um mangá seu.
 * Fica em cache por 60 s para não varrer a pasta a cada comando. */
let _nomes = null, _nomesEm = 0;
const _n = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\.(?:pdf|cbz|cbr)$/i, '').replace(/[^a-z0-9]+/g, ' ').trim();
function nomesBiblioteca() {
  if (_nomes && Date.now() - _nomesEm < 60000) return _nomes;
  const set = new Set();
  try {
    if (_libRoot && fs.existsSync(_libRoot)) {
      for (const it of scanLib(_libRoot).slice(0, 5000)) {
        set.add(_n(it.name));
        for (const seg of String(it.dir || '').split('/')) if (seg) set.add(_n(seg));
      }
    }
  } catch (_) {}
  set.delete('');
  _nomes = set; _nomesEm = Date.now();
  return set;
}
/** true se a série pedida aparece no nome de alguma pasta/arquivo da biblioteca. */
function temSerie(serie) {
  const q = _n(serie);
  if (!q || q.length < 2) return false;
  for (const n of nomesBiblioteca()) if (n.includes(q)) return true;
  return false;
}

/** Janela do leitor (empurra o tema enquanto estiver aberta). */
function setWindow(win) {
  _win = win || null;
  if (_win) ligaTema(); else desligaTema();
}

function getTema() { lerTema(); return _tema; }

module.exports = { init, abrir, setWindow, getTema, temSerie, nomesBiblioteca };   // nomesBiblioteca: o cérebro usa (cerebro:197 falhava a cada 30 min)
