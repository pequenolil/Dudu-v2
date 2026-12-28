'use strict';
/**
 * Câmera do Eizou (28/12): chaves (anda entre elas no ritmo dos quadros), teclas, giro e exportar pela câmera.
 *   node tests/eizou-camera.js
 */
const path = require('path'), fs = require('fs'), vm = require('vm');
const B = path.join(__dirname, '..', 'src/renderer/bancada');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) ok++; else { ruim++; console.log('FALHA', n, d || ''); } };
const ctx = { console: { warn() {}, log() {} }, setInterval() {}, setTimeout: (f) => f(), localStorage: { getItem: () => null, setItem() {} }, confirm: () => true,
  document: { readyState: 'loading', getElementById: () => null, addEventListener() {} }, addEventListener() {} };
ctx.window = ctx;
const D = { w: 1200, h: 600, quadros: Array.from({ length: 11 }, (_, i) => ({ id: 'q' + i, dur: 1 })) };
let Q = 0;
ctx.EizouAPI = { D: () => D, V: () => ({ z: 1 }), Q: () => Q, vaiPara: (i) => { Q = Math.max(0, Math.min(10, i)); }, desenha() {}, msg() {}, noPapel: () => ({ x: 0, y: 0 }) };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(B, 'extras', 'nucleo.js'), 'utf8'), ctx);
let cam = null; const reg = ctx.EizouExtras.registra; ctx.EizouExtras.registra = (m) => { if (m.id === 'camera') cam = m; reg(m); };
vm.runInContext(fs.readFileSync(path.join(B, 'extras', 'camera.js'), 'utf8'), ctx);
const X = ctx.EizouExtras, api = X.api, o = api.opcoes('camera', {}), T = cam._t;
o.on = true; o.suave = false;
checa('sem chaves: câmera parada no meio', Math.abs(X.cameraEm(5).cx - 600) < 1e-6);
Q = 0; o.cx = 0.25; T.poeChave(api);
Q = 10; T.poeChave(api); o.chaves[1].cx = 0.75; o.chaves[1].tam = 50; o.chaves[1].rot = 20;
const m = X.cameraEm(5);
checa('no meio do caminho: posição, tamanho e giro pela metade', Math.abs(m.cx - 600) < 1e-6 && Math.abs(m.w - 600 * 16 / 9 * 0.75) < 1e-6 && Math.abs(m.rot - 10) < 1e-6, JSON.stringify(m));
checa('antes da 1ª chave e depois da última: fica na chave', Math.abs(X.cameraEm(0).cx - 300) < 1e-6 && Math.abs(X.cameraEm(10).cx - 900) < 1e-6);
o.suave = true; const s = X.cameraEm(2);
checa('suave: começa devagar', s.cx - 300 < (600 - 300) * 0.4 && s.cx > 300);
D.quadros[0].dur = 5;   // o 1º quadro dura mais: o caminho segue o tempo, não o número do quadro
o.suave = false; const t1 = X.cameraEm(1);
checa('anda no ritmo das durações', Math.abs(t1.cx - (300 + 600 * 5 / 14)) < 1e-6, t1.cx);
D.quadros[0].dur = 1;
Q = 5; const n0 = o.chaves.length; T.tecla({ key: 'ArrowRight', shiftKey: false }, api);
checa('tecla num quadro sem chave cria a chave dele', o.chaves.length === n0 + 1 && Math.abs(X.cameraEm(5).cx - 612) < 1e-6);
T.tecla({ key: ']', shiftKey: true }, api); checa('] com Shift gira 15°', Math.abs(X.cameraEm(5).rot - 25) < 1e-6);
T.tecla({ key: 'Delete' }, api); checa('Delete tira a chave do quadro', o.chaves.length === n0);
o.on = false; checa('câmera desligada: exportar não usa câmera', X.cameraEm(3) === null);
const bj = fs.readFileSync(path.join(B, 'bancada.js'), 'utf8');
checa('Eizou: exportar tem "Pela câmera" e o vaiPara para os módulos', /Pela câmera \(o que ela vê/.test(bj) && /vaiPara: function \(i\) \{ vaiPara\(i\); \}/.test(bj));
console.log(ok + ' ok, ' + ruim + ' falha(s)');
process.exit(ruim ? 1 : 0);
