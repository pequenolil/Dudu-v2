'use strict';
/**
 * Arrastar o mascote (src/main/ipc/janelas-send.js, comp:pega / comp:drop), sem Electron de verdade:
 * o main segue o mouse sozinho (o boneco gruda no cursor, sem atraso), calcula a velocidade do arremesso
 * e para de seguir quando solta.   node tests/arraste-mascote.js   (roda também no `npm test`)
 */
const path = require('path');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');

const ouvintes = {};
let mouse = { x: 500, y: 500 };
const jogadas = [];
let parou = 0;
const win = { p: [300, 200], isDestroyed: () => false, getPosition() { return this.p.slice(); }, setPosition(a, b) { this.p = [a, b]; }, webContents: { send() {} } };
const ELECTRON = {
  ipcMain: { on: (c, f) => { ouvintes[c] = f; }, removeAllListeners() {}, handle() {}, removeHandler() {} },
  screen: { getCursorScreenPoint: () => ({ x: mouse.x, y: mouse.y }) },
  Menu: {}, BrowserWindow: {}, app: {}
};
const original = Module._load;
Module._load = function (req, parent, ...r) {
  const base = path.basename(String(req)).replace(/\.js$/, '');
  if (req === 'electron') return ELECTRON;
  if (base === 'state-store') return { get: (k, d) => d, set() {} };
  if (base === 'companion') return { aoSoltar() {} };
  if (base === 'companion-vivo') return { parar: () => { parou++; }, jogar: (vx, vy) => { jogadas.push([vx, vy]); return true; } };
  if (base === 'config-seguro') return { _copiaDiagnostico() {} };
  return original.call(this, req, parent, ...r);
};

let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const manda = (c, ...a) => ouvintes[c]({}, ...a);

(async () => {
  require(path.join(RAIZ, 'src/main/ipc/janelas-send'))._registerSend({ getCompanion: () => win });
  checa('canais comp:pega e comp:drop registrados', typeof ouvintes['comp:pega'] === 'function' && typeof ouvintes['comp:drop'] === 'function');

  manda('comp:pega');
  checa('ao pegar, para de cair/andar', parou === 1);
  mouse = { x: 560, y: 470 }; await espera(40);
  checa('o boneco segue o mouse pelo main, no mesmo ponto onde foi pego', win.p[0] === 360 && win.p[1] === 170, JSON.stringify(win.p));
  for (let i = 1; i <= 6; i++) { mouse = { x: 560 + i * 20, y: 470 }; await espera(16); }
  manda('comp:drop', 0, 0);
  const v = jogadas[0] || [0, 0];
  checa('soltou se mexendo: arremesso com a velocidade medida pelo main (para a direita)', v[0] > 0.3 && Math.abs(v[1]) < 0.2, JSON.stringify(v));
  const pos = win.p.slice(); mouse = { x: 900, y: 900 }; await espera(40);
  checa('depois de soltar, não segue mais o mouse', win.p[0] === pos[0] && win.p[1] === pos[1]);

  manda('comp:pega');
  mouse = { x: 700, y: 600 }; await espera(30);
  await espera(150);   // segurou parado antes de soltar
  manda('comp:drop', 2, 2);
  const v2 = jogadas[1] || [9, 9];
  checa('parado antes de soltar: só cai (velocidade 0, mesmo que o renderer mande outra)', v2[0] === 0 && v2[1] === 0, JSON.stringify(v2));

  manda('comp:drop', 0.5, 0);   // drop sem pega (renderer antigo): usa a velocidade do renderer
  checa('sem comp:pega antes, usa a velocidade que o renderer mandou', jogadas[2] && jogadas[2][0] === 0.5);

  console.log(`\n${ok} ok, ${falhas} falha(s)`);
  process.exit(falhas ? 1 : 0);
})();
