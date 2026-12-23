'use strict';
/**
 * Partida de vôlei (features/volei.js + renderer/volei): janela larga no pé da tela, centralizada, o clique passa fora
 * dos bonecos; o renderer monta pontos inteiros (dupla contra dupla) com a bola chegando em cada mão no momento do
 * contato e passando por cima da rede; barra, bandeja, IPC e os modelos no lugar.
 *   node tests/volei.js
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

/* ---------- main: a janela ---------- */
const WA = { x: 0, y: 0, width: 1920, height: 1040 };
const janelas = [];
class JanelaFalsa {
  constructor(o) { this.o = o; this.b = { x: o.x, y: o.y, width: o.width, height: o.height }; this.morta = false; this.ignora = []; this.query = null; janelas.push(this); }
  setAlwaysOnTop() {} setIgnoreMouseEvents(v) { this.ignora.push(v); } loadFile(f, o) { this.query = o && o.query; return Promise.resolve(); } once() {} on() {} showInactive() {}
  isDestroyed() { return this.morta; } getBounds() { return Object.assign({}, this.b); } destroy() { this.morta = true; }
}
const original = Module._load;
let emJogo = false;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { BrowserWindow: JanelaFalsa, screen: { getCursorScreenPoint: () => ({ x: 900, y: 500 }), getDisplayNearestPoint: () => ({ workArea: WA }) } };
  if (/game-overlay$/.test(req)) return { register() {} };
  if (/[\\/]companion$/.test(req)) return { emJogo: () => emJogo };
  return original.call(this, req, parent, ...r);
};
const V = require(path.join(RAIZ, 'src/main/features/volei'));
emJogo = true; checa('em jogo não começa', !V.iniciar().ok && !V.ativo()); emJogo = false;
const r1 = V.iniciar(), w = janelas[0];
checa('começa: uma janela no pé da tela, centralizada', r1.ok && V.ativo() && w.b.y + w.b.height === WA.height && Math.abs(w.b.x + w.b.width / 2 - WA.width / 2) <= 1 && w.o.focusable === false && w.o.transparent);
checa('o clique passa até o mouse entrar num boneco', w.ignora[0] === true && (V.hit(true), w.ignora[w.ignora.length - 1] === false) && (V.hit(false), w.ignora[w.ignora.length - 1] === true));
checa('de novo não abre outra', V.iniciar().ok && janelas.length === 1);
checa('parar fecha', V.parar().ok && !V.ativo() && w.morta);
V.iniciar({ praia: true });
checa('vôlei de praia: avisa o renderer', janelas[1].query && janelas[1].query.praia === '1');
V.alterna(); checa('alterna fecha', !V.ativo());

/* ---------- renderer: a partida (sem desenhar) ---------- */
const src = fs.readFileSync(path.join(RAIZ, 'src/renderer/volei/volei.js'), 'utf8');
const glb = fs.readFileSync(path.join(RAIZ, 'assets/personagens/3d/volei/dudu_volei_vermelho.glb'));
const D3 = (function () { const ctx = { window: {}, console, TextDecoder, Blob, ArrayBuffer, DataView, Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array }; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(RAIZ, 'src/renderer/companion/dudu3d.js'), 'utf8'), ctx); return ctx.Dudu3D; })();
const mod = D3._carregaModelo(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength));
const durs = {}; Object.keys(mod.anims).forEach((n) => { durs[n] = mod.anims[n].dur; });
function el() { return { style: {}, className: '', classList: { add() {}, remove() {}, contains: () => false }, appendChild() {}, querySelector: () => null, closest: () => null, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }), clientWidth: 680, clientHeight: 330, innerHTML: '' }; }
const tocados = [];
const fakePlayer = () => ({ animacoes: () => Object.keys(durs), duracao: (n) => durs[n] || 0, toca: (n) => tocados.push(n), gancho() {}, avanca() {} });
const ctx = {
  console, Math, Promise, setTimeout, location: { search: '' },
  document: { getElementById: () => el(), createElement: () => el(), addEventListener() {}, elementFromPoint: () => null, hidden: false },
  requestAnimationFrame() {}, Dudu3D: { criar: () => Promise.resolve(fakePlayer()) }
};
ctx.window = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
(async () => {
  await new Promise((res) => setTimeout(res, 20));
  const W = ctx.__volei;
  checa('a partida monta o primeiro ponto', W && W.estado().voos > 0);
  let semna = 0, errosContato = [], rede = [], pontos = 0, seed = 7;
  W.sorte(() => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; });
  for (let k = 0; k < 120; k++) {
    W.novo(k % 2);
    const d = W.dados();
    for (const t of d.toques.slice(1)) { const p = d.pos(t.t); const e = Math.hypot(p.x - t.p.x, p.y - t.p.y); if (e > 0.02) errosContato.push(t.clip + ' ' + e.toFixed(3)); }
    for (const v of d.voos) if (v.p0.x * v.p1.x < 0 && v.p0.y > d.RAIO + 0.01) {   // atravessa a rede no ar (não o quique no chão)
      const u = v.p0.x / (v.p0.x - v.p1.x), y = v.p0.y + (v.p1.y - v.p0.y) * u + 4 * v.h * u * (1 - u);
      if (y < d.ALTURA_REDE + d.RAIO) rede.push(y.toFixed(2));
    }
    if (d.ganha === 0 || d.ganha === 1) pontos++; else semna++;
  }
  checa('em 120 pontos a bola chega na mão de cada um no momento do contato', !errosContato.length, errosContato.slice(0, 3).join(', '));
  checa('e sempre passa por cima da rede', !rede.length, rede.slice(0, 5).join(', '));
  checa('todo ponto tem quem ganha', pontos === 120 && !semna);
  /* um ponto inteiro andando: o placar sobe e começa outro */
  const antes = W.placar().reduce((a, b) => a + b, 0); W.novo(0); const fim = W.estado().fimT;
  let erro = null; try { for (let t = 0; t < fim + 0.2; t += 0.033) W.passo(0.033); } catch (e) { erro = e.message; }
  checa('um ponto inteiro roda: placar +1 e o próximo começa', !erro && W.placar().reduce((a, b) => a + b, 0) === antes + 1 && W.estado().t < 1, erro || JSON.stringify(W.placar()));
  checa('golpes de verdade (com os _esquerda do time da direita)', tocados.some((n) => /^volei_saque/.test(n)) && tocados.some((n) => /_esquerda$/.test(n)) && tocados.some((n) => /^volei_(manchete|toque|cortada)/.test(n)));
  const glbs = ['dudu_volei_vermelho', 'dudu_volei_azul', 'dudu_volei_praia', 'bola_volei', 'rede_volei'].every((f) => fs.existsSync(path.join(RAIZ, 'assets/personagens/3d/volei', f + '.glb')));
  checa('modelos do vôlei no lugar', glbs);
  const contatoOk = ['volei_saque', 'volei_manchete', 'volei_toque', 'volei_cortada'].every((n) => mod.anims[n] && mod.anims[n + '_esquerda']);
  checa('o modelo tem os golpes e as versões viradas', contatoOk);
  const barra = fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8'), ipc = fs.readFileSync(path.join(RAIZ, 'src/main/ipc-registry.js'), 'utf8'), pre = fs.readFileSync(path.join(RAIZ, 'src/preload/preload.js'), 'utf8');
  checa('barra: "vôlei", "vôlei de praia", "parar o vôlei"', /v\[oô\]lei\(\?:bol\)\?\( de praia\)\?\$/.test(barra) && /require\('\.\.\/features\/volei'\)\.parar\(\)/.test(barra));
  checa('IPC e preload: volei:parar e volei:hit', /'volei:parar'/.test(ipc) && /'volei:hit'/.test(ipc) && /volei: \{/.test(pre));
  checa('bandeja: Partida de vôlei', /Partida de vôlei/.test(fs.readFileSync(path.join(RAIZ, 'src/main/index.js'), 'utf8')));
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
