'use strict';
/**
 * Partida de tênis (features/tenis.js): os dois Du-Dus nos cantos de baixo, o da direita espelhado; a bola vai em arco
 * exato da raquete de um até a raquete do outro (sem ar: chega onde devia); barra e bandeja; para e limpa tudo.
 *   node tests/tenis.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

const WA = { x: 0, y: 0, width: 1920, height: 1040 };
const janelas = [], enviados = [];
class JanelaFalsa {
  constructor(o) { this.b = { x: o.x, y: o.y, width: o.width, height: o.height }; this.morta = false; this.webContents = { send: (c, p) => enviados.push([c, p]) }; janelas.push(this); }
  setAlwaysOnTop() {} setIgnoreMouseEvents() {} loadFile() { return Promise.resolve(); } once() {} on() {} showInactive() {}
  isDestroyed() { return this.morta; } setPosition(x, y) { this.b.x = x; this.b.y = y; } getBounds() { return Object.assign({}, this.b); } destroy() { this.morta = true; }
}
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { BrowserWindow: JanelaFalsa, screen: { getCursorScreenPoint: () => ({ x: 900, y: 500 }), getDisplayNearestPoint: () => ({ workArea: WA }) } };
  if (/game-overlay$/.test(req)) return { register() {} };
  if (/[\\/]companion$/.test(req)) return { emJogo: () => false };
  return original.call(this, req, parent, ...r);
};
const Tn = require(path.join(RAIZ, 'src/main/features/tenis'));
const B = require(path.join(RAIZ, 'src/main/features/bola'));
checa('começa: dois Du-Dus nos cantos de baixo', Tn.iniciar().ok && Tn.ativo() && janelas.length === 3 /* + a bolinha, preparada escondida */ && janelas[0].b.x < 500 && janelas[1].b.x > 1400 && janelas[0].b.y + janelas[0].b.height === WA.height);
const A = Tn.ponto('esq', 'rebate'), Bp = Tn.ponto('dir', 'rebate');
checa('raquete do da direita espelhada (mesma altura, lado contrário)', Math.abs(A.y - Bp.y) < 0.01 && Math.abs((A.x - janelas[0].b.x) - (janelas[1].b.x + Tn.CW - Bp.x)) < 0.01);
/* arco: a bola sai da raquete da esquerda e chega na da direita em T segundos */
const T = 1.2, v = Tn.arco(A, Bp, T);
B.abrir({ x: A.x, y: A.y, vx: v.vx, vy: v.vy, semAr: true });
for (let i = 0; i < Math.round(T / 0.016); i++) B._passo(0.016);
const st = B._estado();
checa('a bola chega na raquete do outro no tempo certo (arco sem ar)', Math.hypot(st.x - Bp.x, st.y - Bp.y) < 12, JSON.stringify({ x: Math.round(st.x), y: Math.round(st.y), alvo: [Math.round(Bp.x), Math.round(Bp.y)] }));
let topo = Infinity; B.abrir({ x: A.x, y: A.y, vx: v.vx, vy: v.vy, semAr: true });
for (let i = 0; i < 80; i++) { B._passo(0.016); topo = Math.min(topo, B._estado().y); }
checa('o arco não sai pelo alto da tela', topo > WA.y + 40, String(topo));
const r = Tn.parar();
checa('parar: fecha os dois e diz o placar', /×/.test(r.msg) && !Tn.ativo() && janelas[0].morta && janelas[1].morta && !B.aberta());
const barra = fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8');
checa('barra: "tênis", "partida de tênis", "parar o tênis"', /partida de \)\?t\[eê\]nis\$/.test(barra) && /require\('\.\.\/features\/tenis'\)\.parar\(\)/.test(barra));
const rj = fs.readFileSync(path.join(RAIZ, 'src/renderer/tenis/tenis.js'), 'utf8'), rh = fs.readFileSync(path.join(RAIZ, 'src/renderer/tenis/index.html'), 'utf8');
checa('desenho: o da direita espelhado e a bola do modelo escondida', /body\.dir #c\{transform:scaleX\(-1\)\}/.test(rh) && /h\.no\('bola'\)/.test(rj));
checa('bandeja: Partida de tênis', /Partida de tênis/.test(fs.readFileSync(path.join(RAIZ, 'src/main/index.js'), 'utf8')));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
