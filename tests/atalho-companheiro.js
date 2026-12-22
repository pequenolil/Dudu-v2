'use strict';
/**
 * Atalho da barra (Ctrl+Alt+L) no modo companheiro: abre o chat do mascote. O "companheiro nos jogos" desligado só
 * vale dentro do jogo (antes travava o atalho sempre e ele não abria nada).   node tests/atalho-companheiro.js
 */
const path = require('path');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');

const CFG = { compOn: true, 'games.companionInGame': false };
const enviados = [];
function janelaFalsa() {
  const alvo = { webContents: { on() {}, once() {}, send: (c) => enviados.push(c), isLoading: () => false, getURL: () => 'file://x' } };
  return new Proxy(alvo, { get: (t, k) => (k in t ? t[k] : (k === 'isDestroyed' || k === 'isVisible' || k === 'isMinimized' ? () => false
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
C.init(janelaFalsa());
const r1 = C.openChat();
checa('fora do jogo, com "companheiro nos jogos" desligado: o atalho abre o chat do mascote', r1 === true && enviados.includes('comp:chat'), JSON.stringify({ r1, enviados }));
enviados.length = 0; C.say('oi, tô aqui', 'feliz');
checa('fora do jogo, com "companheiro nos jogos" desligado: quando fala, o mascote e o balão aparecem (antes só a voz)', enviados.includes('comp:say'), JSON.stringify(enviados));
CFG.compOn = false;
checa('modo companheiro desligado: openChat diz que não abriu (aí a barra normal abre)', C.openChat() === false);
const fonte = require('fs').readFileSync(path.join(RAIZ, 'src/main/windows.js'), 'utf8');
checa('o atalho cai na barra normal quando o chat não abre', /openChat\(\) !== false\) return;/.test(fonte));
console.log = log;
console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
