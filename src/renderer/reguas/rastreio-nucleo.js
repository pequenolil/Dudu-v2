/* Tracking das réguas › contas (29/12/2026). Sem Electron e sem tela: só números, para testar com node.
 * Ideia do Lucas: leitura inicial da folha + % de zoom do título. Com a escala já conhecida, sobra achar a POSIÇÃO.
 *   leTitulo(titulo)                  -> { w, h, zoom } da folha (Clip Studio) ou null
 *   preparar(cinza, w, h)             -> a foto pronta para comparar (guarde a inicial)
 *   acha(ref, atual, escala)          -> { ok, x, y, escala, nota, folga }   atual(p) = escala * ref(p) + (x, y)
 *   achaPerto(ref, atual, ultima, escala, raio) -> o mesmo, só em volta da última posição (rápido)
 *   junta(T, p) / inverte(T)          -> aplicar e desfazer { e, x, y }
 * cinza = Float32Array (0..255) só da área da folha, sem painéis e sem as réguas. Rode num worker. */
(function (raiz) {
  'use strict';
  function leTitulo(t) {
    var m = /\(\s*(\d{2,6})\s*[x×]\s*(\d{2,6})\s*px\b[^)]*?(\d{1,4}(?:[.,]\d+)?)\s*%\s*\)/i.exec(String(t || '')); if (!m) return null;
    var z = parseFloat(m[3].replace(',', '.')); return z > 0 ? { w: +m[1], h: +m[2], zoom: z / 100 } : null;
  }
  function junta(T, p) { return { x: T.e * p.x + T.x, y: T.e * p.y + T.y }; }
  function inverte(T) { return { e: 1 / T.e, x: -T.x / T.e, y: -T.y / T.e }; }

  /* ---------- FFT 2D (tamanho potência de 2) ---------- */
  function fft(re, im, n, ini, passo, inv) {
    var i, j = 0, k, t, a, b;
    for (i = 1; i < n; i++) { for (k = n >> 1; j & k; k >>= 1) j ^= k; j ^= k; if (i < j) { a = ini + i * passo; b = ini + j * passo; t = re[a]; re[a] = re[b]; re[b] = t; t = im[a]; im[a] = im[b]; im[b] = t; } }
    for (var L = 2; L <= n; L <<= 1) {
      var ang = 2 * Math.PI / L * (inv ? 1 : -1), wr = Math.cos(ang), wi = Math.sin(ang), H = L >> 1;
      for (i = 0; i < n; i += L) { var cr = 1, ci = 0; for (k = 0; k < H; k++) { a = ini + (i + k) * passo; b = a + H * passo; var xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
    }
  }
  function fft2(re, im, n, inv) { for (var y = 0; y < n; y++) fft(re, im, n, y * n, 1, inv); for (var x = 0; x < n; x++) fft(re, im, n, x, n, inv); }

  /* ---------- imagem ---------- */
  function reduz(g, w, h, f) {   // média de f × f
    if (f === 1) return { d: g, w: w, h: h };
    var W = Math.floor(w / f), H = Math.floor(h / f), o = new Float32Array(W * H);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) { var s = 0; for (var j = 0; j < f; j++) for (var i = 0; i < f; i++) s += g[(y * f + j) * w + x * f + i]; o[y * W + x] = s / (f * f); }
    return { d: o, w: W, h: H };
  }
  function traco(im) {   // quanto cada ponto difere da vizinhança: sobra o traço, somem o papel e o cinza de fundo
    var w = im.w, h = im.h, d = im.d, S = new Float64Array((w + 1) * (h + 1)), o = new Float32Array(w * h), R = 6, x, y;
    for (y = 0; y < h; y++) { var l = 0; for (x = 0; x < w; x++) { l += d[y * w + x]; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + l; } }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var a = Math.max(0, x - R), b = Math.min(w, x + R + 1), c = Math.max(0, y - R), e = Math.min(h, y + R + 1);
      var m = (S[e * (w + 1) + b] - S[c * (w + 1) + b] - S[e * (w + 1) + a] + S[c * (w + 1) + a]) / ((b - a) * (e - c)); o[y * w + x] = Math.max(0, Math.min(60, m - d[y * w + x] - 2));
    }
    return { d: o, w: w, h: h };
  }
  function preparar(g, w, h) { var f = Math.max(1, Math.ceil(Math.max(w, h) / 512)); return { g: g, w: w, h: h, f: f, baixa: traco(reduz(g, w, h, f)), cheia: traco({ d: g, w: w, h: h }) }; }
  function le(im, x, y) { var a = Math.floor(x), b = Math.floor(y); if (a < 0 || b < 0 || a >= im.w - 1 || b >= im.h - 1) return -1; var u = x - a, v = y - b, k = b * im.w + a, d = im.d; return (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + im.w] * (1 - u) + d[k + im.w + 1] * u) * v; }
  /* semelhança (−1..1) do traço nos lugares onde as duas fotos se sobrepõem */
  function parecido(A, B, e, x, y, pts) {
    var n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
    for (var i = 0; i < pts.length; i += 2) { var p = le(A, pts[i], pts[i + 1]), q = le(B, e * pts[i] + x, e * pts[i + 1] + y); if (p < 0 || q < 0) continue; n++; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; }
    if (n < 200) return { r: -1, n: n };
    var va = aa - sa * sa / n, vb = bb - sb * sb / n; return { r: va > 1e-6 && vb > 1e-6 ? (ab - sa * sb / n) / Math.sqrt(va * vb) : -1, n: n };
  }
  function pontos(A, max) {   // metade em cima do traço, metade espalhada (o vazio também precisa bater)
    var L = [], o = [], i, x, y; for (y = 2; y < A.h - 2; y++) for (x = 2; x < A.w - 2; x++) if (A.d[y * A.w + x] > 6) L.push(x, y);
    var pares = L.length / 2, p = Math.max(1, Math.floor(pares / (max / 2))); for (i = 0; i < pares; i += p) o.push(L[2 * i], L[2 * i + 1]);
    var g = Math.max(2, Math.floor(Math.sqrt(A.w * A.h / (max / 2)))); for (y = 2; y < A.h - 2; y += g) for (x = 2; x < A.w - 2; x += g) o.push(x, y);
    return { p: o, traco: pares };
  }
  function fino(ref, atu, escala, x0, y0, max) {
    var F = pontos(ref.cheia, max).p, T = { x: x0, y: y0, e: escala }, best = parecido(ref.cheia, atu.cheia, T.e, T.x, T.y, F).r, passo = atu.f * 1.5, pe = 0.0016;
    var cx = (Math.max(0, -T.x / T.e) + Math.min(ref.w, (atu.w - T.x) / T.e)) / 2, cy = (Math.max(0, -T.y / T.e) + Math.min(ref.h, (atu.h - T.y) / T.e)) / 2;
    while (passo > 0.06) {
      var andou = false;
      [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0], [0, 0, 1], [0, 0, -1]].forEach(function (d) {
        var ne = T.e * (1 + d[2] * pe); if (Math.abs(ne / escala - 1) > 0.006) return;
        var nx = T.x + d[0] * passo + (T.e - ne) * cx, ny = T.y + d[1] * passo + (T.e - ne) * cy, s = parecido(ref.cheia, atu.cheia, ne, nx, ny, F).r;
        if (s > best + 1e-6) { best = s; T = { x: nx, y: ny, e: ne }; andou = true; }
      });
      if (!andou) { passo /= 2; pe /= 2; }
    }
    return { x: T.x, y: T.y, escala: T.e, nota: best };
  }
  /* depois da 1ª vez: procura só em volta da última posição (rápido). Falhou → chame acha() de novo, que olha tudo */
  function achaPerto(ref, atu, T0, escala, raio) {
    var A = ref.baixa, B = atu.baixa, P = pontos(A, 2400), e = escala * ref.f / atu.f, R = Math.ceil((raio || 40) / atu.f), mx = Math.round(T0.x / atu.f), my = Math.round(T0.y / atu.f), M = { r: -1 };
    if (P.traco < 60) return { ok: false, x: T0.x, y: T0.y, escala: escala, nota: 0, motivo: 'pouco traço' };
    for (var y = -R; y <= R; y++) for (var x = -R; x <= R; x++) { var s = parecido(A, B, e, mx + x, my + y, P.p); if (s.r > M.r) M = { r: s.r, x: mx + x, y: my + y, borda: Math.abs(x) === R || Math.abs(y) === R }; }
    if (M.r < 0.3 || M.borda) return { ok: false, x: T0.x, y: T0.y, escala: escala, nota: Math.max(0, M.r), motivo: 'saiu de perto' };
    var f = fino(ref, atu, escala, M.x * atu.f, M.y * atu.f, 3500); return { ok: f.nota > 0.45, x: f.x, y: f.y, escala: f.escala, nota: f.nota };
  }
  function acha(ref, atu, escala) {
    var nao = { ok: false, x: 0, y: 0, escala: escala, nota: 0, folga: 0 }, A = ref.baixa, B = atu.baixa, e = escala * ref.f / atu.f;   // escala entre as reduzidas
    var n = 64; while (n < Math.max(A.w * Math.min(1, e), A.h * Math.min(1, e), B.w, B.h) * 1.3) n <<= 1; n = Math.min(1024, n);
    var P = pontos(A, 6000); if (P.traco < 60) { nao.motivo = 'pouco traço'; return nao; }
    /* 1. correlação pela FFT: todas as posições de uma vez */
    var ar = new Float64Array(n * n), ai = new Float64Array(n * n), br = new Float64Array(n * n), bi = new Float64Array(n * n), x, y, k, i;
    var lw = Math.min(n, Math.floor(A.w * e)), lh = Math.min(n, Math.floor(A.h * e)), ox = Math.max(0, Math.floor((A.w * e - n) / 2)), oy = Math.max(0, Math.floor((A.h * e - n) / 2));
    for (y = 0; y < lh; y++) for (x = 0; x < lw; x++) { var v = le(A, (x + ox) / e, (y + oy) / e); if (v > 0) ar[y * n + x] = v; }
    for (y = 0; y < Math.min(n, B.h); y++) for (x = 0; x < Math.min(n, B.w); x++) br[y * n + x] = B.d[y * B.w + x];
    fft2(ar, ai, n); fft2(br, bi, n);
    for (i = 0; i < n * n; i++) { var r = br[i] * ar[i] + bi[i] * ai[i], m = bi[i] * ar[i] - br[i] * ai[i], q = Math.pow(r * r + m * m, 0.25) || 1; ar[i] = r / q; ai[i] = m / q; }   // meio branqueada: pico fino sem amplificar ruído
    fft2(ar, ai, n, true);
    var cand = [], usa = new Uint8Array(n * n);
    for (k = 0; k < 8; k++) { var mi = -1; for (i = 0; i < n * n; i++) if (!usa[i] && (mi < 0 || ar[i] > ar[mi])) mi = i; if (mi < 0) break; var px = mi % n, py = (mi / n) | 0; for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) usa[((py + dy + n) % n) * n + (px + dx + n) % n] = 1; cand.push([px, py]); }
    /* 2. cada candidato (e as voltas da FFT) conferido na foto reduzida */
    var bons = [];
    cand.forEach(function (c) { [0, -n].forEach(function (vx) { [0, -n].forEach(function (vy) { var tx = c[0] + vx - ox, ty = c[1] + vy - oy, s = parecido(A, B, e, tx, ty, P.p); if (s.r > 0) bons.push({ x: tx, y: ty, r: s.r, n: s.n }); }); }); });
    if (!bons.length) { nao.motivo = 'não achei'; return nao; }
    bons.sort(function (a, b) { return b.r * Math.min(1, b.n / 1500) - a.r * Math.min(1, a.n / 1500); });
    var M = bons[0], rival = bons.filter(function (b) { return Math.hypot(b.x - M.x, b.y - M.y) > 6; })[0], folga = M.r - (rival ? rival.r * Math.min(1, rival.n / 1500) : 0);
    /* 3. acerto fino na foto cheia: posição e a sobra do arredondamento do zoom. A troca de escala gira em volta do meio da sobreposição */
    var f = fino(ref, atu, escala, M.x * atu.f, M.y * atu.f, 9000);
    return { ok: f.nota > 0.45 && folga > 0.12, x: f.x, y: f.y, escala: f.escala, nota: f.nota, folga: folga };
  }
  var X = { leTitulo: leTitulo, preparar: preparar, acha: acha, achaPerto: achaPerto, junta: junta, inverte: inverte };
  if (typeof module !== 'undefined' && module.exports) module.exports = X; else raiz.RastreioNucleo = X;
})(typeof self !== 'undefined' ? self : this);
