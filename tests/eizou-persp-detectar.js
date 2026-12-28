'use strict';
/**
 * Detectar perspectiva (28/12): com retas tiradas de uma câmera conhecida, os pontos de fuga e a conta da câmera
 * (lente, horizonte, giro, 3º ponto) voltam aos valores certos. A parte de achar as retas na imagem precisa de um
 * canvas de verdade (foi conferida no navegador com uma cena desenhada: horizonte, lente e giro exatos).
 *   node tests/eizou-persp-detectar.js
 */
const path = require('path'), fs = require('fs'), vm = require('vm');
const B = path.join(__dirname, '..', 'src/renderer/bancada');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { ruim++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const ctx = { console: { warn() {}, log() {} }, setInterval() {}, setTimeout: (f) => f(), localStorage: { getItem: () => null, setItem() {} },
  document: { readyState: 'loading', getElementById: () => null, addEventListener() {} }, addEventListener() {}, Math, Float32Array, Uint8Array };
ctx.window = ctx;
const W = 1200, H = 800, D = { w: W, h: H, quadros: [{ id: 'q', dur: 1 }] };
ctx.EizouAPI = { D: () => D, V: () => ({ z: 1 }), Q: () => 0, desenha() {}, msg() {}, noPapel: () => ({ x: 0, y: 0 }) };
vm.createContext(ctx);
['nucleo.js', 'perspectiva-objetos.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(B, 'extras', f), 'utf8'), ctx));
const P = ctx.PerspObjetos;
let det = null;
const mods = []; const reg = ctx.EizouExtras.registra; ctx.EizouExtras.registra = (m) => { mods.push(m); reg(m); };
vm.runInContext(fs.readFileSync(path.join(B, 'extras', 'perspectiva-detectar.js'), 'utf8'), ctx);
det = mods.find((m) => m.id === 'perspDetecta');
checa('módulo registrado', !!det && !!det._t && !!P);
const T = det._t;

function seg(K, A, Bp) {
  const a = P.proj(K, A), b = P.proj(K, Bp); if (!a || !b) return null;
  const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 20) return null;
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, dx: (b.x - a.x) / L, dy: (b.y - a.y) / L, L };
}
function cena(cam, yaw) {
  const K = P.camDe({ cam }, D), a = yaw * Math.PI / 180, ex = [Math.cos(a), 0, Math.sin(a)], ez = [-Math.sin(a), 0, Math.cos(a)];
  const L = (x, y, z) => [ex[0] * x + ez[0] * z, y, 10 + ex[2] * x + ez[2] * z], S = [];
  [[-6, -2, 3, 3, 6], [-1, 1, 4, 3, 9], [5, -1, 3, 4, 5]].forEach(([x0, z0, w, d, h]) => {
    for (let y = 0; y <= h; y += 1.5) { S.push(seg(K, L(x0, y, z0), L(x0 + w, y, z0))); S.push(seg(K, L(x0, y, z0), L(x0, y, z0 + d))); }
    [[x0, z0], [x0 + w, z0], [x0, z0 + d]].forEach(([x, z]) => S.push(seg(K, L(x, 0, z), L(x, h, z))));
  });
  return S.filter(Boolean);
}
let semente = 11; const rnd = () => { semente = (semente * 16807) % 2147483647; return semente / 2147483647; };
const perto = (a, b, t) => Math.abs(a - b) <= t;

let s = cena({ modo: 'normal', hor: 40, foco: 100, incl: 0, giro: 0, alt: 1.6 }, 30), c = T.camera(T.achaPontos(s, rnd), W, H);
checa('2 pontos: horizonte e lente certos', c && !c.tres && perto(c.hor, 40, 0.5) && perto(c.f, 800, 8), JSON.stringify(c));
s = cena({ modo: 'normal', hor: 45, foco: 120, incl: 0, giro: 6, alt: 1.6 }, 25); c = T.camera(T.achaPontos(s, rnd), W, H);
checa('câmera girada: o giro volta', c && perto(c.giro, 6, 0.3) && perto(c.f, 960, 10) && perto(c.hor, 45, 0.6), JSON.stringify(c));
s = cena({ modo: 'normal', hor: 50, foco: 80, incl: 15, giro: 0, alt: 1.6 }, 35); c = T.camera(T.achaPontos(s, rnd), W, H);
checa('olhando para baixo: acha o 3º ponto e a inclinação', c && c.tres && perto(c.incl, 15, 1) && perto(c.f, 640, 15), JSON.stringify(c));
checa('sem retas: não inventa câmera', T.camera(T.achaPontos([], rnd), W, H) === null);

/* aplicar: monta a câmera e uma caixa na direção certa */
const api = ctx.EizouExtras.api, o = api.opcoes('perspObj', P.PADRAO); o.lista = [];
s = cena({ modo: 'normal', hor: 40, foco: 100, incl: 0, giro: 0, alt: 1.6 }, 30); c = T.camera(T.achaPontos(s, rnd), W, H);
T.aplica(api, c, W, H);
const yaw = o.lista[0] && ((o.lista[0].yaw % 90) + 90) % 90;
checa('aplicar: câmera nos Objetos de perspectiva e caixa alinhada', perto(o.cam.hor, 40, 1) && perto(o.cam.foco, 100, 2) && o.lista.length === 1 && perto(yaw, 30, 2), JSON.stringify({ cam: o.cam, yaw: o.lista[0] && o.lista[0].yaw }));
/* nas réguas por cima da tela: a imagem é um pedaço da tela (o centro da lente vai para o meio do pedaço) */
o.lista = []; T.aplica(api, c, W, H, { x: 300, y: 100, w: 600, h: 400 });
const K2 = P.camDe(o, D), a30 = 30 * Math.PI / 180, vpTela = P.proj(K2, [Math.cos(a30) * 1e6, 1.6, Math.sin(a30) * 1e6]);
checa('pedaço da tela: o ponto de fuga cai no lugar certo da tela', vpTela && perto(vpTela.y, 100 + 320 / 2, 2) && perto(vpTela.x, 300 + (600 + 800 / Math.tan(a30)) / 2, 6), JSON.stringify(vpTela));
const ri = fs.readFileSync(path.join(B, '..', 'reguas', 'index.html'), 'utf8'), rm = fs.readFileSync(path.join(__dirname, '..', 'src/main/features/reguas/index.js'), 'utf8');
checa('réguas: carrega o detectar e tira a foto sem as réguas (proteção de captura)', /perspectiva-detectar\.js/.test(ri) && /setContentProtection\(true\)/.test(rm) && /'reguas:captura'/.test(rm));
const bi = fs.readFileSync(path.join(B, 'index.html'), 'utf8');
checa('carrega no Eizou depois dos objetos', /perspectiva-objetos\.js[\s\S]*perspectiva-detectar\.js/.test(bi) && /compoe: function \(qi, cv, fundo\)/.test(fs.readFileSync(path.join(B, 'bancada.js'), 'utf8')));

console.log('\n' + ok + ' ok, ' + ruim + ' falha(s)');
process.exit(ruim ? 1 : 0);
