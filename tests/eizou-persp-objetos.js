'use strict';
/**
 * Objetos de perspectiva (28/12): câmera normal/olho de peixe/isométrica, ida e volta tela↔chão, pontos de fuga das
 * caixas, e o desenho sem erro em todos os modos.
 *   node tests/eizou-persp-objetos.js
 */
const path = require('path'), fs = require('fs'), vm = require('vm');
const B = path.join(__dirname, '..', 'src/renderer/bancada');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { ruim++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const ctx = { console: { warn() {}, log() {} }, setInterval() {}, setTimeout: (f) => f(), localStorage: { getItem: () => null, setItem() {} },
  document: { readyState: 'loading', getElementById: () => null, addEventListener() {} }, addEventListener() {}, Math };
ctx.window = ctx;
const D = { w: 1600, h: 900, quadros: [{ id: 'q0', dur: 1 }] };
ctx.EizouAPI = { D: () => D, V: () => ({ z: 1 }), Q: () => 0, desenha() {}, msg() {}, noPapel: () => ({ x: 0, y: 0 }) };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(B, 'extras', 'nucleo.js'), 'utf8'), ctx);
let mod = null; const reg = ctx.EizouExtras.registra; ctx.EizouExtras.registra = (m) => { if (m.id === 'perspObj') mod = m; reg(m); };
vm.runInContext(fs.readFileSync(path.join(B, 'extras', 'perspectiva-objetos.js'), 'utf8'), ctx);
checa('módulo registrado', !!mod && !!mod._t);
const T = mod._t, api = ctx.EizouExtras.api, o = api.opcoes('perspObj', T.PADRAO);

const perto = (a, b, e) => Math.abs(a - b) < (e || 1e-3);
['normal', 'olho', 'iso'].forEach((modo) => {
  o.cam.modo = modo; o.cam.incl = modo === 'normal' ? 15 : 0; o.cam.giro = 7;
  const K = T.camDe(o, D), P = [1.3, 0, 7.2], s = T.proj(K, P), g = s && T.noPlano(K, s.x, s.y, 0);
  checa(modo + ': tela → chão volta no mesmo ponto', g && perto(g[0], P[0]) && perto(g[2], P[2]), JSON.stringify(g));
  const Q = [1.3, 2.5, 7.2], sq = T.proj(K, Q), h = sq && T.naVertical(K, sq.x, sq.y, 1.3, 7.2);
  checa(modo + ': altura pela reta vertical', h != null && perto(h, 2.5), h);
});

/* normal, sem inclinação nem giro: horizonte em hor%, retas paralelas ao chão se encontram no horizonte */
o.cam = { modo: 'normal', hor: 40, foco: 100, incl: 0, giro: 0, alt: 1.6 };
let K = T.camDe(o, D);
const vp = T.pontoFuga(K, [Math.cos(0.5), 0, Math.sin(0.5)]);
checa('ponto de fuga de uma direção do chão fica no horizonte', vp && perto(vp.y, 900 * 0.4), vp && vp.y);
const a1 = T.proj(K, [0, 0, 5]), a2 = T.proj(K, [Math.cos(0.5) * 1e6, 0, 5 + Math.sin(0.5) * 1e6]);
checa('reta muito longa chega no ponto de fuga', a2 && Math.hypot(a2.x - vp.x, a2.y - vp.y) < 1, a2 && (a2.x - vp.x));
checa('olhar reto: verticais sem ponto de fuga (2 pontos)', T.pontoFuga(K, [0, 1, 0]) === null);
o.cam.incl = 20; K = T.camDe(o, D);
const v3 = T.pontoFuga(K, [0, 1, 0]);
checa('inclinado para baixo: o 3º ponto aparece embaixo', v3 && v3.y > 900, v3 && v3.y);
checa('olho de peixe: o meio da tela não se mexe', (() => { o.cam = { modo: 'olho', hor: 50, foco: 100, incl: 0, giro: 0, alt: 1.6 }; const k = T.camDe(o, D), p = T.proj(k, [0, 1.6, 10]); return p && perto(p.x, 800) && perto(p.y, 450); })());
checa('ponto atrás da câmera não aparece (normal)', (() => { o.cam.modo = 'normal'; return T.proj(T.camDe(o, D), [0, 0, -3]) === null; })());

/* desenho em todos os modos, com todos os tipos, num canvas de mentira */
const chamadas = { linhas: 0, arcos: 0 };
const fake = new Proxy({}, { get: (t, k) => {
  if (k === 'lineTo') return () => { chamadas.linhas++; };
  if (k === 'arc') return () => { chamadas.arcos++; };
  if (k in t) return t[k];
  return () => {};
}, set: (t, k, v) => { t[k] = v; return true; } });
o.lista = ['caixa', 'circulo', 'grade', 'pessoa'].map((t, i) => T.novo(t, -2 + i * 1.5, 7, i));
let erro = null;
['normal', 'olho', 'iso'].forEach((modo) => { o.cam.modo = modo; o.cam.incl = 10; try { mod.desenha(fake, api, 1, false); } catch (e) { erro = modo + ': ' + e.message; } });
checa('desenha caixa, círculo, grade e pessoa nos 3 modos sem erro', !erro && chamadas.linhas > 200 && chamadas.arcos > 3, erro || JSON.stringify(chamadas));
const bi = fs.readFileSync(path.join(B, 'index.html'), 'utf8'), ri = fs.readFileSync(path.join(B, '..', 'reguas', 'index.html'), 'utf8');
checa('carrega no Eizou e nas réguas por cima da tela', /extras\/perspectiva-objetos\.js/.test(bi) && /extras\/perspectiva-objetos\.js/.test(ri));

/* 28/12: inclinar/tombar e subir cada objeto */
{
  const ob = { X: 1, Z: 5, y: 2, yaw: 0, ip: 90, ir: 0 };
  const p = T.local(ob, 0, 1, 0);
  checa('inclinar 90°: o topo vai para a frente, e a altura do chão soma', Math.abs(p[0] - 1) < 1e-9 && Math.abs(p[1] - 2) < 1e-9 && Math.abs(p[2] - 6) < 1e-9);
  const q = T.local({ X: 0, Z: 0, y: 0, yaw: 0, ir: 90 }, 0, 1, 0);
  checa('tombar 90°: o topo deita para o lado', Math.abs(q[0] + 1) < 1e-9 && Math.abs(q[1]) < 1e-9);
}
/* 28/12: câmera dos Objetos 3D a partir dos pontos de fuga da Perspectiva */
{
  const Dp = { w: 1000, h: 500 };
  const c2 = T.cameraDosPontos([{ x: -0.2, y: 0.4 }, { x: 1.2, y: 0.4 }], Dp, 500);
  checa('2 pontos simétricos: lente no meio e f = metade da distância', Math.abs(c2.cx - 500) < 1e-6 && Math.abs(c2.f - 700) < 1e-6 && Math.abs(c2.py - 200) < 1e-6 && Math.abs(c2.giro) < 1e-9);
  const c1 = T.cameraDosPontos([{ x: 0.3, y: 0.5 }], Dp, 400);
  checa('1 ponto: a lente vai para o ponto', c1.cx === 300 && c1.py === 250 && c1.f === 400);
  const c3 = T.cameraDosPontos([{ x: -0.2, y: 0.3 }, { x: 1.2, y: 0.3 }, { x: 0.5, y: 3 }], Dp, 400);
  checa('3 pontos: lente no ortocentro, olhando para baixo', c3 && c3.tres && Math.abs(c3.cx - 500) < 1e-6 && c3.incl > 0);
}
/* 29/12: objeto novo cabe no papel; e a câmera segue os pontos de fuga no mesmo desenho */
{
  ['caixa', 'cilindro'].forEach((t) => {
    o.cam = { modo: 'normal', hor: 42, foco: 80, incl: 0, giro: 0, alt: 1.6 }; const k = T.camDe(o, D), g = T.noPlano(k, D.w / 2, D.h * 0.8, 0), ob = T.cabe(k, D, T.novo(t, g[0], g[2], 0));
    const l = ob.w ? ob.w / 2 : ob.r, ys = [[-l, 0], [l, 0], [-l, ob.h], [l, ob.h]].flatMap(([x, y]) => [-l, l].map((zz) => T.proj(k, T.local(ob, x, y, zz)).y));
    checa(t + ' nova cabe no papel', Math.min(...ys) > 0 && Math.max(...ys) < D.h && Math.max(...ys) - Math.min(...ys) < D.h * 0.45 && ob.h > 0.05, JSON.stringify(ob));
  });
  const pe = T.cabe(T.camDe(o, D), D, T.novo('pessoa', 0, 2, 0)); checa('a pessoa continua com 1,70 m (escala)', pe.h === 1.7);
  o.segue = true; o.on = true; const po = api.opcoes('persp', { pts: [] }); po.pts = [{ x: -0.2, y: 0.3 }, { x: 1.2, y: 0.3 }]; mod.desenha(fake, api, 1, false);
  const antes = o.cam.hor; po.pts.forEach((p) => { p.y = 0.6; }); mod.desenha(fake, api, 1, false);
  checa('mexeu nos pontos de fuga: a câmera muda no mesmo desenho', Math.round(antes) === 30 && Math.round(o.cam.hor) === 60, antes + ' → ' + o.cam.hor);
}
console.log('\n' + ok + ' ok, ' + ruim + ' falha(s)');
process.exit(ruim ? 1 : 0);
