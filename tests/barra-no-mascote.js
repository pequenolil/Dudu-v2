'use strict';
/**
 * Modo companheiro: o atalho e o clique no mascote abrem a barra de verdade no lugar de sempre (fora do jogo); em jogo,
 * o chat do balão. A barra continua com o personagem (Du-Du 3D: só a cabeça).   node tests/barra-no-mascote.js
 */
const path = require('path');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');

const CFG = { compOn: true, 'games.companionInGame': false };
const enviados = [];
function janelaFalsa() {
  const alvo = { webContents: { on() {}, once() {}, send: (c) => enviados.push(c), isLoading: () => false, getURL: () => 'file://x' } };
  return new Proxy(alvo, { get: (t, k) => (k in t ? t[k] : (k === 'isDestroyed' || k === 'isMinimized' ? () => false
    : k === 'getPosition' ? () => [100, 100] : k === 'getSize' || k === 'getBounds' ? () => (k === 'getSize' ? [420, 460] : { x: 100, y: 100, width: 420, height: 460 }) : () => {})) });
}
const original = Module._load;
Module._load = function (req, parent, ...r) {
  const base = path.basename(String(req)).replace(/\.js$/, '');
  if (req === 'electron') return { screen: { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }), getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }), getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }] }, app: { getPath: () => '/tmp' } };
  if (base === 'config-store') return { get: (k, d) => (k in CFG ? CFG[k] : d), set: (k, v) => { CFG[k] = v; } };
  if (base === 'state-store') return { get: (k, d) => d, set() {} };
  if (base === 'game-overlay') return { register() {}, cliquePassaDireto: () => false, isGameMode: () => false };
  if (base === 'asset-protocol') return { url: (p) => 'asset://' + p, toUrl: (p) => 'asset://' + p };
  return original.call(this, req, parent, ...r);
};
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const log = console.log; console.log = (...a) => { if (!/\[companion\]/.test(String(a[0]))) log(...a); };
const C = require(path.join(RAIZ, 'src/main/features/companion'));
const w = janelaFalsa(); w.isVisible = () => true;
C.init(w);
const cx = C.caixaBoneco();
checa('caixa do boneco na tela (para a barra abrir colada nele)', cx && cx.w === 120 && cx.x === 100 + 420 - 120 && cx.y + cx.h === 100 + 460, JSON.stringify(cx));
let enviadoBarra;
const winFalso = { getCommand: () => ({ isDestroyed: () => false, webContents: { send: (c, p) => { enviadoBarra = [c, p]; } } }) };
C.pushCharToCommand(winFalso);
checa('modo companheiro: a barra continua com o personagem dela', enviadoBarra && enviadoBarra[1] !== null && enviadoBarra[1].imgs && enviadoBarra[1].imgs.idle, JSON.stringify(enviadoBarra));
const le = (p) => require('fs').readFileSync(path.join(RAIZ, p), 'utf8');
const win = le('src/main/windows.js');
checa('atalho fora do jogo: barra de verdade no lugar de sempre', /!emJogo && comp\.ativo\(\)[\s\S]{0,300}showCommand\(\);/.test(win));
checa('clique no mascote abre a barra no lugar de sempre (em jogo, o chat)', /'comp:abreBarra'[\s\S]{0,300}isGameMode\(\)[\s\S]{0,120}openChat\(\)[\s\S]{0,80}showCommand\(\)/.test(le('src/main/ipc-registry.js')) && /api\.compAbreBarra\(\)\)/.test(le('src/renderer/companion/renderer.js')));
console.log = log;
console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
