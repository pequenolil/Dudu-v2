'use strict';
/* Prova do rastreio-nucleo.js com um desenho inventado (nenhuma arte do Lucas aqui).  node docs/tracking/prova.js */
const N = require('./rastreio-nucleo.js'), W = 1200, H = 760; let sd = 11, ruim = 0;
const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
const checa = (n, c, d) => { if (!c) ruim++; console.log((c ? '  ok   ' : '  FALHA ') + n + (d ? ' — ' + d : '')); };
const L = [];   // traços da folha, em coordenadas da folha
for (let k = 0; k < 60; k++) { let x = rnd() * W, y = rnd() * H, a = rnd() * 6.28; const t = [[x, y]]; for (let i = 0; i < 40; i++) { a += (rnd() - 0.5) * 0.6; x += Math.cos(a) * 6; y += Math.sin(a) * 6; t.push([x, y]); } L.push(t); }
function vista(T, extras, vazio) {   // a janela olhando a folha com a transformação T
  const g = new Float32Array(W * H).fill(150);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = (i - T.x) / T.e, y = (j - T.y) / T.e; if (x >= 0 && y >= 0 && x < W && y < H) g[j * W + i] = 240; g[j * W + i] += (rnd() - 0.5) * 4; }
  const risca = (t) => { for (let k = 1; k < t.length; k++) { const a = N.junta(T, { x: t[k - 1][0], y: t[k - 1][1] }), b = N.junta(T, { x: t[k][0], y: t[k][1] }), n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2) || 1, r = Math.max(0.8, 1.4 * T.e); for (let s = 0; s <= n; s++) { const px = a.x + (b.x - a.x) * s / n, py = a.y + (b.y - a.y) * s / n; for (let v = Math.floor(py - r - 1); v <= py + r + 1; v++) for (let u = Math.floor(px - r - 1); u <= px + r + 1; u++) if (u >= 0 && v >= 0 && u < W && v < H) { const c = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(u - px, v - py))); g[v * W + u] = Math.min(g[v * W + u], 240 - 190 * c); } } } };
  if (!vazio) L.forEach(risca); (extras || []).forEach(risca); return N.preparar(g, W, H);
}
const erro = (r, T) => { let m = 0; [[0, 0], [W, 0], [0, H], [W, H]].forEach(([a, b]) => { const q = N.junta({ e: r.escala, x: r.x, y: r.y }, N.junta(N.inverte(T), { x: a, y: b })); m = Math.max(m, Math.hypot(q.x - a, q.y - b)); }); return m; };
const ref = vista({ e: 1, x: 0, y: 0 });
[['arrastar', { e: 1, x: 130, y: -80 }], ['afastar', { e: 0.6, x: 250, y: 140 }], ['aproximar', { e: 1.7, x: -500, y: -250 }], ['bem de perto', { e: 3, x: -1500, y: -800 }]].forEach(([n, T]) => {
  const lido = T.e * (1 + 0.0015), r = N.acha(ref, vista(T), lido);   // 0,15% de erro na escala, como o arredondamento do título
  checa(n, r.ok && erro(r, T) < 2, 'erro ' + erro(r, T).toFixed(2) + ' px, nota ' + r.nota.toFixed(2));
});
{ const novo = [[[100, 100], [500, 300], [900, 120]], [[200, 600], [700, 500]]], T = { e: 1.2, x: -90, y: -60 }, r = N.acha(ref, vista(T, novo), 1.2); checa('com traços novos', r.ok && erro(r, T) < 2, erro(r, T).toFixed(2) + ' px'); }
{ let U = { x: 0, y: 0 }, pior = 0, f = 0; for (let i = 1; i <= 8; i++) { const T = { e: 1, x: i * 15, y: -i * 8 }, r = N.achaPerto(ref, vista(T), U, 1, 40); if (!r.ok) f++; else { U = r; pior = Math.max(pior, erro(r, T)); } } checa('arrasto seguido (achaPerto)', !f && pior < 1.5, 'pior ' + pior.toFixed(2) + ' px'); }
checa('pulo grande: achaPerto avisa em vez de inventar', !N.achaPerto(ref, vista({ e: 1, x: 300, y: 0 }), { x: 0, y: 0 }, 1, 40).ok);
checa('folha vazia: não inventa posição', !N.acha(vista({ e: 1, x: 0, y: 0 }, null, true), vista({ e: 1, x: 50, y: 0 }, null, true), 1).ok);
const t = N.leTitulo('Illustration 20261229* (5000 x 3000px 300dpi 21.0%)  - CLIP STUDIO PAINT PRO'); checa('título do Clip Studio', t && t.w === 5000 && t.h === 3000 && Math.abs(t.zoom - 0.21) < 1e-9); checa('título sem zoom', N.leTitulo('Sem título - Krita') === null);
console.log(ruim ? ruim + ' falha(s)' : 'tudo ok'); process.exit(ruim ? 1 : 0);
