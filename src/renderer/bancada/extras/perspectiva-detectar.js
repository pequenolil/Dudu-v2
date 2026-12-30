/* Extras do Eizou › Detectar a perspectiva de uma imagem (28/12). Sem IA e sem baixar nada: acha as retas da imagem
 * (bordas finas e compridas), agrupa as que convergem para o mesmo ponto (RANSAC) e, com dois pontos de fuga em
 * ângulo reto, faz a conta da câmera: lente, inclinação (3º ponto) e giro. Depois monta os Objetos de perspectiva:
 * a câmera e uma caixa alinhada com a imagem.
 * Fonte: o quadro aberto no GIF ref (foto de referência) ou, sem ele, o desenho do quadro atual. Nas réguas por cima
 * da tela (Clip Studio e outros): você arrasta um retângulo em volta do desenho e ele tira uma foto daquele pedaço
 * (sem as réguas na foto).
 * Precisa de perspectiva-objetos.js (usa window.PerspObjetos). Módulo à parte: apagar a linha <script> tira. */
(function () {
  'use strict';
  if (!window.EizouExtras) return;
  var LADO = 1000;  // a imagem é reduzida para isto antes de procurar as retas (rápido e suficiente)

  /* ---------- 1. retas da imagem ---------- */
  function cinza(img, w, h) {
    var g = new Float32Array(w * h), d = img.data;
    for (var i = 0, j = 0; i < g.length; i++, j += 4) g[i] = d[j + 3] < 8 ? 255 : 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    /* desfoque leve (caixa 3×3 duas vezes) para o ruído da foto não virar reta */
    for (var r = 0; r < 2; r++) {
      var t = Float32Array.from(g);   // a borda fica como está (antes virava 0 e a moldura da imagem parecia uma reta)
      for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) { var k = y * w + x; t[k] = (g[k - w - 1] + g[k - w] + g[k - w + 1] + g[k - 1] + g[k] + g[k + 1] + g[k + w - 1] + g[k + w] + g[k + w + 1]) / 9; }
      g = t;
    }
    return g;
  }
  function segmentos(g, w, h) {
    var n = w * h, mag = new Float32Array(n), ang = new Float32Array(n), x, y, k;
    for (y = 3; y < h - 3; y++) for (x = 3; x < w - 3; x++) {   // longe da borda da imagem
      k = y * w + x;
      var gx = (g[k - w + 1] + 2 * g[k + 1] + g[k + w + 1]) - (g[k - w - 1] + 2 * g[k - 1] + g[k + w - 1]);
      var gy = (g[k + w - 1] + 2 * g[k + w] + g[k + w + 1]) - (g[k - w - 1] + 2 * g[k - w] + g[k - w + 1]);
      mag[k] = Math.hypot(gx, gy); ang[k] = Math.atan2(gy, gx);
    }
    /* limiar: os 10% de pixels (de todos) com mais contraste, no mínimo 16 (numa imagem lisa quase tudo é zero) */
    var amostra = []; for (k = 0; k < n; k += 5) amostra.push(mag[k]);
    amostra.sort(function (a, b) { return a - b; });
    var thr = Math.max(16, amostra[Math.floor(amostra.length * 0.9)] || 16);
    var ordem = []; for (k = 0; k < n; k++) if (mag[k] > thr) ordem.push(k);
    ordem.sort(function (a, b) { return mag[b] - mag[a]; });
    var visto = new Uint8Array(n), segs = [], diag = Math.hypot(w, h), TOL = 22.5 * Math.PI / 180;
    var difAng = function (a, b) { var d = Math.abs(a - b) % Math.PI; return d > Math.PI / 2 ? Math.PI - d : d; };   // direção sem sentido
    for (var s = 0; s < ordem.length && segs.length < 600; s++) {
      var sem = ordem[s]; if (visto[sem]) continue;
      var fila = [sem], reg = [], c2 = Math.cos(2 * ang[sem]), s2 = Math.sin(2 * ang[sem]); visto[sem] = 1;
      while (fila.length && reg.length < 4000) {
        var p = fila.pop(); reg.push(p);
        var media = Math.atan2(s2, c2) / 2, px = p % w, py = (p / w) | 0;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          var qx = px + dx, qy = py + dy; if (qx < 1 || qy < 1 || qx >= w - 1 || qy >= h - 1) continue;
          var q = qy * w + qx; if (visto[q] || mag[q] < thr * 0.6 || difAng(ang[q], media) > TOL) continue;
          visto[q] = 1; fila.push(q); c2 += Math.cos(2 * ang[q]); s2 += Math.sin(2 * ang[q]);
        }
      }
      if (reg.length < 14) continue;
      /* reta pela região (componentes principais): comprida e fina vira segmento */
      var mx = 0, my = 0, i; for (i = 0; i < reg.length; i++) { mx += reg[i] % w; my += (reg[i] / w) | 0; } mx /= reg.length; my /= reg.length;
      var sxx = 0, syy = 0, sxy = 0; for (i = 0; i < reg.length; i++) { var ex = reg[i] % w - mx, ey = ((reg[i] / w) | 0) - my; sxx += ex * ex; syy += ey * ey; sxy += ex * ey; }
      sxx /= reg.length; syy /= reg.length; sxy /= reg.length;
      var tr = sxx + syy, det = sxx * syy - sxy * sxy, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = tr - l1;
      if (l1 <= 0 || l2 / l1 > 0.02) continue;
      var L = Math.sqrt(12 * l1); if (L < diag * 0.03) continue;
      var vx = sxy, vy = l1 - sxx; if (Math.abs(vx) + Math.abs(vy) < 1e-9) { vx = 1; vy = 0; }
      var nv = Math.hypot(vx, vy); vx /= nv; vy /= nv;
      segs.push({ x1: mx - vx * L / 2, y1: my - vy * L / 2, x2: mx + vx * L / 2, y2: my + vy * L / 2, mx: mx, my: my, dx: vx, dy: vy, L: L });
    }
    return segs;
  }

  /* 28/12 (v2): traço à mão vira vários pedaços tortos — junta os pedaços que estão na mesma reta (mesma direção,
   * encostados, com um vão pequeno) e só depois descarta as retas curtas (hachura, texto, rabisco). */
  function juntaRetas(segs, diag) {
    var S = segs.slice().sort(function (a, b) { return b.L - a.L; }), usado = new Uint8Array(S.length), out = [];
    var TA = Math.cos(2.5 * Math.PI / 180), TD = Math.max(1.5, diag * 0.004), TG = diag * 0.04;
    for (var i = 0; i < S.length; i++) {
      if (usado[i]) continue; usado[i] = 1;
      var s = S[i], dx = s.dx, dy = s.dy, cx = s.mx, cy = s.my, lo = -s.L / 2, hi = s.L / 2, mudou = true;
      while (mudou) {
        mudou = false;
        for (var j = i + 1; j < S.length; j++) {
          if (usado[j]) continue; var t = S[j];
          if (Math.abs(t.dx * dx + t.dy * dy) < TA) continue;
          var d1 = Math.abs((t.x1 - cx) * -dy + (t.y1 - cy) * dx), d2 = Math.abs((t.x2 - cx) * -dy + (t.y2 - cy) * dx);
          if (d1 > TD || d2 > TD) continue;
          var p1 = (t.x1 - cx) * dx + (t.y1 - cy) * dy, p2 = (t.x2 - cx) * dx + (t.y2 - cy) * dy, a = Math.min(p1, p2), b = Math.max(p1, p2);
          if (Math.max(0, a - hi, lo - b) > TG) continue;
          lo = Math.min(lo, a); hi = Math.max(hi, b); usado[j] = 1; mudou = true;
        }
      }
      var L = hi - lo, m = (lo + hi) / 2;
      out.push({ x1: cx + dx * lo, y1: cy + dy * lo, x2: cx + dx * hi, y2: cy + dy * hi, mx: cx + dx * m, my: cy + dy * m, dx: dx, dy: dy, L: L });
    }
    return out;
  }

  /* ---------- 2. pontos de fuga (RANSAC) ---------- */
  function retaH(s) { return [s.y1 - s.y2, s.x2 - s.x1, s.x1 * s.y2 - s.x2 * s.y1]; }
  function cruz(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function erroAng(s, v) {   // ângulo entre o segmento e a reta do meio dele até o ponto v (homogêneo)
    var dx, dy;
    if (Math.abs(v[2]) < 1e-9) { dx = v[0]; dy = v[1]; }
    else { dx = v[0] / v[2] - s.mx; dy = v[1] / v[2] - s.my; }
    var n = Math.hypot(dx, dy); if (n < 1e-9) return 0;
    var c = Math.abs(dx * s.dx + dy * s.dy) / n; return Math.acos(Math.min(1, c));
  }
  /* 29/12: uma aresta nunca passa por cima do próprio ponto de fuga (ele fica no infinito dela). Reta que atravessa o
   * ponto só cruzou ali por acaso e não conta para o grupo. */
  function passaPor(s, v) {
    if (Math.abs(v[2]) < 1e-9) return false;
    return Math.hypot(v[0] / v[2] - s.mx, v[1] / v[2] - s.my) < s.L * 0.5;
  }
  function achaPontos(segs, rnd) {
    var resto = segs.slice().sort(function (a, b) { return b.L - a.L; }), achados = [], TOL = 2 * Math.PI / 180;
    rnd = rnd || Math.random;
    for (var rodada = 0; rodada < 6 && resto.length >= 4; rodada++) {   // v2: até 6 grupos (a escolha do trio vem depois)
      var top = resto.slice(0, 150), melhor = null;
      for (var it = 0; it < 1500; it++) {
        var a = top[(rnd() * top.length) | 0], b = top[(rnd() * top.length) | 0]; if (a === b) continue;
        var v = cruz(retaH(a), retaH(b)), nn = Math.hypot(v[0], v[1], v[2]); if (nn < 1e-12) continue; v = [v[0] / nn, v[1] / nn, v[2] / nn];
        var pont = 0; for (var i = 0; i < resto.length; i++) { var e = erroAng(resto[i], v); if (e < TOL && !passaPor(resto[i], v)) pont += resto[i].L * (1 - e / TOL); }
        if (!melhor || pont > melhor.pont) melhor = { v: v, pont: pont };
      }
      if (!melhor) break;
      var dentro = resto.filter(function (s) { return erroAng(s, melhor.v) < TOL * 1.5 && !passaPor(s, melhor.v); });
      if (dentro.length < 3) break;
      /* refina: o ponto que melhor passa por todas as retas do grupo (mínimos quadrados) */
      var A = [0, 0, 0, 0, 0], ok = true;
      dentro.forEach(function (s) { var l = retaH(s), n = Math.hypot(l[0], l[1]), a1 = l[0] / n, b1 = l[1] / n, c1 = l[2] / n, wgt = s.L; A[0] += wgt * a1 * a1; A[1] += wgt * a1 * b1; A[2] += wgt * b1 * b1; A[3] += -wgt * a1 * c1; A[4] += -wgt * b1 * c1; });
      var dt = A[0] * A[2] - A[1] * A[1], vr = melhor.v;
      if (Math.abs(dt) > 1e-6 && Math.abs(melhor.v[2]) > 1e-6) { var X = (A[3] * A[2] - A[1] * A[4]) / dt, Y = (A[0] * A[4] - A[1] * A[3]) / dt; if (isFinite(X) && isFinite(Y)) vr = [X, Y, 1]; }
      else ok = !!ok;
      var vert = dentro.reduce(function (t, s) { return t + Math.abs(s.dy) * s.L; }, 0) / dentro.reduce(function (t, s) { return t + s.L; }, 0);
      achados.push({ v: vr, segs: dentro, peso: melhor.pont, vertical: vert, soma: dentro.reduce(function (t, s) { return t + s.L; }, 0), id: achados.length });
      resto = resto.filter(function (s) { return dentro.indexOf(s) < 0; });
    }
    return achados;
  }

  /* ---------- 3. a câmera a partir dos pontos de fuga ---------- */
  function finito(p) { return Math.abs(p.v[2]) > 1e-9 ? { x: p.v[0] / p.v[2], y: p.v[1] / p.v[2] } : null; }
  /* v2: a câmera sai de uma COMBINAÇÃO de grupos (2 no horizonte + vertical opcional), e só vale se as direções
   * forem perpendiculares entre si (mundo "Manhattan"): lente plausível e o ponto vertical batendo com o previsto. */
  var ANG = Math.PI / 180;
  /* 29/12: duas retas quaisquer sempre se cruzam, então só a 3ª em diante prova alguma coisa: 4 retas valem 1/2, 6 valem
   * 2/3, 20 valem 9/10. Com 3 (uma prova só, fácil de sair por acaso) vale metade da conta. Antes 3 ou 4 retas compridas
   * sem relação davam "certeza alta". */
  function firmeza(p) { var n = p.segs ? p.segs.length : 0; return !n ? 1 : n === 3 ? 1 / 6 : Math.max(0, (n - 2) / n); }
  function montaCamera(A, B, V, w, h) {
    var cx = w / 2, cy = h / 2, M = Math.max(w, h), a = finito(A), b = B ? finito(B) : null, r = { usados: [A] };
    if (!a && b) { var tt = A; A = B; B = tt; a = b; b = null; r.usados = [A]; }
    if (!a) return null;
    if (B && !b) {   // o 2º grupo é paralelo na imagem (ponto no infinito): 1 ponto, com o horizonte na direção dele
      var gB = Math.atan2(B.v[1], B.v[0]) / ANG; if (gB > 90) gB -= 180; if (gB < -90) gB += 180;
      if (Math.abs(gB) > 30) return null;
      r.hor = a.y / h * 100; r.incl = 0; r.giro = gB; r.f = h; r.um = true; r.dirA = norm([a.x - cx, 0, r.f]); r.usados.push(B);
    } else if (b) {
      r.usados.push(B);
      r.giro = Math.atan2(b.y - a.y, b.x - a.x) / ANG; if (r.giro > 90) r.giro -= 180; if (r.giro < -90) r.giro += 180;
      var vv = V && finito(V);
      if (vv && Math.hypot(vv.x - cx, vv.y - cy) < M * 8) {
        var f2 = -((a.x - cx) * (b.x - cx) + (a.y - cy) * (b.y - cy));
        if (f2 > 1) {
          var f = Math.sqrt(f2), d1 = norm([a.x - cx, -(a.y - cy), f]), d2 = norm([b.x - cx, -(b.y - cy), f]), up = norm(cruz(d1, d2));
          if (up[1] < 0) up = [-up[0], -up[1], -up[2]];
          /* o ponto vertical previsto por essa câmera tem que estar na direção do que foi achado */
          if (Math.abs(up[2]) > 1e-4) {
            var px = cx + f * up[0] / up[2], py = cy - f * up[1] / up[2];
            var c1 = Math.atan2(py - cy, px - cx), c2 = Math.atan2(vv.y - cy, vv.x - cx), dc = Math.abs(((c1 - c2) / ANG + 540) % 360 - 180);
            var r1 = Math.hypot(px - cx, py - cy), r2 = Math.hypot(vv.x - cx, vv.y - cy);
            if (dc < 7 && r1 / r2 < 2.2 && r2 / r1 < 2.2 && f > M * 0.25 && f < M * 8) {
              r.f = f; r.incl = Math.asin(Math.max(-1, Math.min(1, -up[2]))) / ANG; r.giro = Math.atan2(up[0], up[1]) / ANG;
              r.hor = 50; r.dirA = d1; r.tres = true; r.usados.push(V);
            }
          }
        }
      }
      if (r.f == null) {
        var t = (cx - a.x) / ((b.x - a.x) || 1e-9), hy = a.y + (b.y - a.y) * t;
        var da = Math.hypot(a.x - cx, a.y - hy) * Math.sign((a.x - cx) || 1), db = Math.hypot(b.x - cx, b.y - hy) * Math.sign((b.x - cx) || 1);
        var g2 = -da * db; if (g2 <= 1) return null;   // os dois do mesmo lado do meio: não são perpendiculares
        r.f = Math.sqrt(g2); if (r.f < M * 0.25 || r.f > M * 8) return null;
        r.hor = hy / h * 100; r.incl = 0; r.dirA = norm([da, 0, r.f]);
        /* verticais paralelas na imagem: têm que ficar em pé em relação ao horizonte */
        if (V && !(vv && Math.hypot(vv.x - cx, vv.y - cy) < M * 8)) {
          var dv = Math.atan2(V.v[1], V.v[0]) / ANG, dh = Math.atan2(b.y - a.y, b.x - a.x) / ANG;
          if (Math.abs(90 - Math.abs(((dv - dh) % 180 + 180) % 180)) < 5) r.usados.push(V);
        }
      }
    } else {
      r.hor = a.y / h * 100; r.incl = 0; r.giro = 0; r.f = h; r.um = true; r.dirA = norm([a.x - cx, 0, r.f]);
    }
    r.score = r.usados.reduce(function (t, p) { return t + p.soma * firmeza(p); }, 0);
    r.chave = r.usados.map(function (p) { return p.id; }).sort().join('-');
    return r;
  }
  function solucoes(pontos, w, h, totalL) {
    if (!pontos.length) return [];
    /* o papel de cada grupo sai da posição do ponto, não da inclinação das retas (perto do ponto de fuga as retas
     * horizontais ficam quase em pé): vertical = ponto bem acima/abaixo do meio, ou retas paralelas em pé */
    var cx = w / 2, cy = h / 2, ehVert = function (p) {
      var f = finito(p); return f ? Math.abs(f.y - cy) > Math.abs(f.x - cx) * 1.2 && Math.abs(f.y - cy) > h * 0.6 : Math.abs(p.v[1]) > Math.abs(p.v[0]);
    };
    var verts = [null].concat(pontos.filter(ehVert)), hors = pontos.slice().sort(function (a, b) { return b.soma - a.soma; }).slice(0, 5), sols = [], vistos = {};
    verts.forEach(function (V) {
      hors.forEach(function (A, i) {
        if (A === V) return;
        [null].concat(hors.slice(i + 1)).forEach(function (B) { if (B === V) return; var r = montaCamera(A, B, V, w, h); if (r && Math.abs(r.giro) <= 45 && !vistos[r.chave]) { vistos[r.chave] = 1; sols.push(r); } });
      });
    });
    var tot = totalL || pontos.reduce(function (t, p) { return t + p.soma; }, 0) || 1;
    sols.forEach(function (r) { r.conf = Math.min(1, r.score / tot); });
    sols.sort(function (p, q) { return q.score - p.score; });
    /* tira as repetidas (mesma câmera com um grupo a mais ou a menos) */
    var unicas = [];
    sols.forEach(function (r) {
      if (!unicas.some(function (u) { return u.tres === r.tres && u.um === r.um && Math.abs(u.f - r.f) < u.f * 0.04 && Math.abs(u.hor - r.hor) < 1.5 && Math.abs(u.giro - r.giro) < 1 && Math.abs((u.incl || 0) - (r.incl || 0)) < 1; })) unicas.push(r);
    });
    return unicas.slice(0, 4);
  }
  function camera(pontos, w, h) { return solucoes(pontos, w, h)[0] || null; }
  function cameraAntiga(pontos, w, h) {   // a v1 (guardada para comparar nos testes)
    if (!pontos.length) return null;
    var vert = pontos.slice().sort(function (a, b) { return b.vertical - a.vertical; })[0];
    if (vert.vertical < 0.8) vert = null;   // nenhum grupo de retas quase em pé
    var hor = pontos.filter(function (p) { return p !== vert && p.vertical < 0.7; }).sort(function (a, b) { return b.peso - a.peso; }).slice(0, 2);
    if (!hor.length) return null;
    var cx = w / 2, cy = h / 2, r = { pontos: pontos.length };
    var a = finito(hor[0]), b = hor[1] ? finito(hor[1]) : null;
    if (a && b) {
      /* 2 pontos no horizonte: horizonte = reta entre eles; giro = inclinação dela */
      r.giro = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI; if (r.giro > 90) r.giro -= 180; if (r.giro < -90) r.giro += 180;
      var vv = vert && finito(vert);
      if (vv && Math.hypot(vv.x - cx, vv.y - cy) < Math.hypot(w, h) * 8) {
        /* 3 pontos: com o centro da imagem como centro da lente, f² = −(a−c)·(b−c) */
        var f2 = -((a.x - cx) * (b.x - cx) + (a.y - cy) * (b.y - cy));
        if (f2 > 1) {
          r.f = Math.sqrt(f2);
          var d1 = norm([a.x - cx, -(a.y - cy), r.f]), d2 = norm([b.x - cx, -(b.y - cy), r.f]), up = norm(cruz(d1, d2));
          if (up[1] < 0) up = [-up[0], -up[1], -up[2]];
          r.incl = Math.asin(Math.max(-1, Math.min(1, -up[2]))) * 180 / Math.PI; r.giro = Math.atan2(up[0], up[1]) * 180 / Math.PI;
          r.hor = 50; r.dirA = d1; r.tres = true;
        }
      }
      if (r.f == null) {
        /* 2 pontos (verticais paralelas): o centro da lente fica no horizonte, no meio da largura */
        var t = (cx - a.x) / ((b.x - a.x) || 1e-9), hy = a.y + (b.y - a.y) * t;
        var da = Math.hypot(a.x - cx, a.y - hy) * Math.sign((a.x - cx) || 1), db = Math.hypot(b.x - cx, b.y - hy) * Math.sign((b.x - cx) || 1);
        var g2 = -da * db; r.f = g2 > 1 ? Math.sqrt(g2) : Math.max(w, h) * 0.9;
        r.hor = hy / h * 100; r.incl = 0;
        r.dirA = norm([da, 0, r.f]);
      }
    } else if (a) {
      /* 1 ponto: o horizonte passa por ele; a lente fica no padrão */
      r.hor = a.y / h * 100; r.incl = 0; r.giro = 0; r.f = h; r.um = true;
      r.dirA = norm([a.x - cx, 0, r.f]);   // a caixa aponta para o ponto
    } else return null;
    return r;
  }
  function norm(v) { var n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; }

  /* ---------- 4. aplicar nos Objetos de perspectiva e na grade de Perspectiva ---------- */
  var PERSP0 = { on: true, pts: [], linhas: 24, chao: false, cor: '#8a4fd1', opac: 45 };
  function regiaoDe(D, w, h, regiao) {
    if (regiao) return regiao;
    var e0 = Math.min(D.w / w, D.h / h);
    return { x: (D.w - w * e0) / 2, y: (D.h - h * e0) / 2, w: w * e0, h: h * e0 };
  }
  /* 30/12: os pontos achados viram os pontos de fuga da grade (Perspectiva), em coordenadas do papel. */
  function pontosDaGrade(r, w, h, regiao, D) {
    if (!r) return null;
    var reg = regiaoDe(D, w, h, regiao), esc = reg.w / w, us = r.usados || [], A = us[0], B = us[1];
    if (!A) return null;
    var emPapel = function (p) { return { x: reg.x + p.x * esc, y: reg.y + p.y * esc }; };
    var a = finito(A); if (!a) return null;
    var pa = emPapel(a);
    if (!B || r.um) {   // 1 ponto: o 2º fica longe, na direção do horizonte girado (se houver)
      var ang = (r.giro || 0) * Math.PI / 180, L = Math.max(reg.w, reg.h) * 4;
      return [pa, { x: pa.x + Math.cos(ang) * L, y: pa.y + Math.sin(ang) * L }];
    }
    var b = finito(B); if (!b) return [pa];
    var pts = [pa, emPapel(b)];
    if (r.tres && us[2]) { var c = finito(us[2]); if (c) pts.push(emPapel(c)); }
    return pts;
  }
  function aplicaGrade(api, r, w, h, regiao) {
    var D = api.D(), reg = regiaoDe(D, w, h, regiao), pts = pontosDaGrade(r, w, h, reg, D);
    if (!pts || !pts.length) return null;
    var g = api.opcoes('persp', PERSP0);
    g.on = true; g.chao = true; g.pts = pts.map(function (p) { return { x: p.x / D.w, y: p.y / D.h }; });
    return reg;
  }
  /* regiao: onde a imagem fica no papel/tela {x, y, w, h}; sem ela, encaixada no papel (contain).
   * 30/12: não cria mais caixa 3D sozinha; a caixa fica para os botões + Caixa / clique duplo no chão. */
  function aplica(api, r, w, h, regiao, caixaExistente, soGrade) {
    var P = window.PerspObjetos, D = api.D(), reg = regiaoDe(D, w, h, regiao);
    if (!soGrade && !P) { api.msg('Ligue o módulo Objetos de perspectiva (painel Layout › Mais ações e módulos).'); return false; }
    aplicaGrade(api, r, w, h, reg);
    if (soGrade) { api.mudou(); return { caixa: null, regiao: reg, esc: reg.w / w, grade: true }; }
    var o = api.opcoes('perspObj', P.PADRAO), esc = reg.w / w;
    o.on = true; o.segue = false;   // a câmera veio da imagem: não seguir os pontos da Perspectiva
    o.cam.modo = 'normal';
    o.cam.foco = Math.round(Math.max(25, Math.min(400, r.f * esc / D.h * 100)));
    o.cam.hor = Math.round(Math.max(-20, Math.min(120, (reg.y + (r.hor / 100) * h * esc) / D.h * 100)) * 10) / 10;
    o.cam.cx = Math.round((reg.x + reg.w / 2) / D.w * 1000) / 10;   // o centro da lente é o meio do pedaço analisado
    o.cam.incl = Math.round(Math.max(-70, Math.min(70, r.incl || 0)));
    o.cam.giro = Math.round(Math.max(-45, Math.min(45, r.giro || 0)));
    if (caixaExistente) {   // modo assistido com uma caixa já escolhida: só gira a caixa, sem criar outra
      var K = P.camDe(o, D), d = r.dirA || [1, 0, 1], cg = K.cg, sg = K.sg, ux = d[0] * cg - d[1] * sg, uy = d[0] * sg + d[1] * cg;
      var wv = [ux * K.R[0] + uy * K.U[0] + d[2] * K.F[0], ux * K.R[1] + uy * K.U[1] + d[2] * K.F[1], ux * K.R[2] + uy * K.U[2] + d[2] * K.F[2]];
      caixaExistente.yaw = Math.round(Math.atan2(wv[2], wv[0]) * 180 / Math.PI);
    }
    api.mudou(); if (P.lista) P.lista(api);
    return { caixa: caixaExistente || null, regiao: reg, esc: esc, grade: true };
  }

  /* ---------- v2: o que foi achado fica à mostra (retas coloridas por grupo) e dá para trocar de solução ---------- */
  var ultima = null, CORES_G = ['#ff4d4d', '#3d8bff', '#2bc96b'];
  function nivel(c) { return c >= 0.5 ? 'alta' : c >= 0.3 ? 'média' : 'baixa'; }
  function usaSolucao(api, i) {
    var u = ultima; if (!u || !u.sols.length) return;
    u.i = ((i % u.sols.length) + u.sols.length) % u.sols.length;
    var r = u.sols[u.i], res = aplica(api, r, u.w, u.h, u.regiao, null, u.soGrade);
    if (!res) return;
    u.regiaoUsada = res.regiao; u.esc = res.esc; u.mostrar = true;
    api.msg('Perspectiva ' + (u.nome === 'a tela' ? 'da tela' : 'de ' + u.nome) + ': ' + (r.tres ? '3 pontos' : r.um ? '1 ponto' : '2 pontos') + ' — certeza ' + nivel(r.conf) + ' (' + Math.round(r.conf * 100) + '% das retas). ' +
      'Pontos de fuga, horizonte e grade ajustados' + (u.soGrade ? ' (sem mexer na câmera).' : '; a caixa 3D fica para você criar quando quiser.') +
      (u.sols.length > 1 ? ' Solução ' + (u.i + 1) + ' de ' + u.sols.length + ': “Outra solução” troca.' : '') + ' As retas coloridas são as que eu usei.');
    sincPainel();
  }
  function desenhaRetas(tx, api, z) {
    var u = ultima; if (!u || !u.mostrar || !u.regiaoUsada) return;
    var r = u.sols[u.i], R = u.regiaoUsada, e = u.esc, P = function (x, y) { return [R.x + x * e, R.y + y * e]; };
    tx.save(); tx.lineCap = 'round';
    tx.globalAlpha = 0.35; tx.strokeStyle = '#888'; tx.lineWidth = 1 / z; tx.beginPath();
    u.retas.forEach(function (s) { var a = P(s.x1, s.y1), b = P(s.x2, s.y2); tx.moveTo(a[0], a[1]); tx.lineTo(b[0], b[1]); }); tx.stroke();
    tx.globalAlpha = 0.95; tx.lineWidth = 2.5 / z;
    r.usados.forEach(function (g, k) {
      tx.strokeStyle = CORES_G[k % 3]; tx.beginPath();
      g.segs.forEach(function (s) { var a = P(s.x1, s.y1), b = P(s.x2, s.y2); tx.moveTo(a[0], a[1]); tx.lineTo(b[0], b[1]); }); tx.stroke();
    });
    tx.restore();
  }
  var uiP = null;
  function sincPainel() {
    if (!uiP) return; var u = ultima, info = uiP.querySelector('[data-v=info]'), b1 = uiP.querySelector('[data-a=outra]'), b2 = uiP.querySelector('[data-a=retas]');
    if (b1) b1.disabled = !(u && u.sols.length > 1); if (b2) { b2.disabled = !u; b2.textContent = u && u.mostrar ? 'Esconder as retas' : 'Mostrar as retas'; }
    if (info) info.textContent = u ? ((u.sols[u.i].tres ? '3 pontos' : u.sols[u.i].um ? '1 ponto' : '2 pontos') + ' · certeza ' + nivel(u.sols[u.i].conf) + (u.sols.length > 1 ? ' · solução ' + (u.i + 1) + '/' + u.sols.length : '')) : '';
  }

  /* ---------- fonte da imagem ---------- */
  function fonte(api) {
    var G = window.RefGif;
    if (G && G.visivel && G.visivel()) { var a = G.atual(), it = a && a.it; if (it && it.quadros && it.quadros.length) return { img: it.quadros[Math.min(it.quadros.length - 1, a.pos | 0)], nome: 'a referência (GIF ref)' }; }
    var E = window.EizouAPI, D = api.D();
    if (E && E.compoe && D) { var cv = document.createElement('canvas'); cv.width = D.w; cv.height = D.h; E.compoe(E.Q(), cv, true); return { img: cv, nome: 'o desenho deste quadro' }; }
    return null;
  }
  function detectaImagem(api, img, nome, regiao, soGrade) {
    var W = img.width, H = img.height, e = Math.min(1, LADO / Math.max(W, H)), w = Math.max(16, Math.round(W * e)), h = Math.max(16, Math.round(H * e));
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
    var r = analisa(g.getImageData(0, 0, w, h), w, h);
    if (!r.cam) { ultima = null; sincPainel(); api.msg('Não achei retas que se encontram ' + (nome === 'a tela' ? 'na tela' : 'em ' + nome) + ' (' + r.segs + ' retas compridas). Funciona melhor com prédios, móveis, ruas, quartos.'); return; }
    ultima = { sols: r.sols, i: 0, w: w, h: h, regiao: regiao, nome: nome, retas: r.retas, soGrade: !!soGrade, mostrar: true };
    usaSolucao(api, 0);
  }
  function detecta(api, soGrade) {
    if (window.reguasApi && window.reguasApi.capturaTela) { escolheArea(api, soGrade); return; }
    var f = fonte(api);
    if (!f) { api.msg('Abra uma imagem no GIF ref (ou desenhe no quadro) para detectar a perspectiva.'); return; }
    detectaImagem(api, f.img, f.nome, null, soGrade);
  }

  /* ---------- nas réguas por cima da tela: arrastar um retângulo em volta do desenho ---------- */
  var area = null, escolhendo = false;
  function fimArea(api) { escolhendo = false; area = null; api.tampa(null); if (window.EizouExtras.paraEdicao) window.EizouExtras.paraEdicao(); api.desenha(); }
  function escolheArea(api, soGrade) {
    escolhendo = true; area = null;
    api.msg('Arraste um retângulo em volta do desenho (só a tela de desenho, sem os painéis). Esc cancela; um clique usa a tela inteira.');
    api.tampa(function (t, p) {
      if (t === 'down') area = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      else if (t === 'move' && area) { area.x1 = p.x; area.y1 = p.y; api.desenha(); }
      else if (t === 'up' && area) {
        var D = api.D(), r = { x: Math.min(area.x0, area.x1), y: Math.min(area.y0, area.y1), w: Math.abs(area.x1 - area.x0), h: Math.abs(area.y1 - area.y0) };
        if (r.w < 40 || r.h < 40) r = { x: 0, y: 0, w: D.w, h: D.h };
        fimArea(api); tiraFoto(api, r, soGrade);
      }
    }, 'crosshair');
  }
  /* 30/12: escolheArea usa coordenadas da folha; a foto da tela precisa das coordenadas da tela (T), limitadas ao monitor.
   * O papel devolvido é o pedaço da folha que a foto mostra, para as retas achadas voltarem no lugar certo. */
  function regiaoDaFoto(api, r) {
    var D = api.D(), T = (window.Reguas && window.Reguas.T) ? window.Reguas.T() : { e: 1, x: 0, y: 0 };
    var x0 = T.e * r.x + T.x, y0 = T.e * r.y + T.y, w0 = r.w * T.e, h0 = r.h * T.e;
    var xa = Math.max(0, Math.min(D.w, x0)), ya = Math.max(0, Math.min(D.h, y0));
    var xb = Math.max(0, Math.min(D.w, x0 + w0)), yb = Math.max(0, Math.min(D.h, y0 + h0));
    var tela = { x: xa, y: ya, w: Math.max(1, xb - xa), h: Math.max(1, yb - ya) };
    var papel = { x: (tela.x - T.x) / T.e, y: (tela.y - T.y) / T.e, w: tela.w / T.e, h: tela.h / T.e };
    return { tela: tela, papel: papel };
  }
  function tiraFoto(api, r, soGrade) {
    api.msg('Olhando a tela…');
    var q = regiaoDaFoto(api, r);
    window.reguasApi.capturaTela(q.tela).then(function (res) {
      if (!res || !res.ok) { api.msg((res && res.msg) || 'Não consegui tirar a foto da tela.'); return; }
      var im = new Image();
      im.onload = function () { detectaImagem(api, im, 'a tela', q.papel, soGrade); };
      im.onerror = function () { api.msg('A foto da tela veio estragada.'); };
      im.src = res.url;
    }, function (e) { api.msg('Não consegui tirar a foto da tela: ' + (e && e.message)); });
  }
  document.addEventListener('keydown', function (e) { if (escolhendo && e.key === 'Escape') { e.stopPropagation(); fimArea(window.EizouExtras.api); window.EizouExtras.api.msg('Cancelado.'); } }, true);
  function desenhaArea(tx, api, z) {
    if (!escolhendo || !area) return;
    tx.save(); tx.setLineDash([6 / z, 4 / z]); tx.lineWidth = 2 / z; tx.strokeStyle = '#ff3b7f';
    tx.strokeRect(Math.min(area.x0, area.x1), Math.min(area.y0, area.y1), Math.abs(area.x1 - area.x0), Math.abs(area.y1 - area.y0)); tx.restore();
  }
  /* 29/12 (vídeo do Lucas): a moldura do quadrinho virava "perspectiva". Se as bordas do pedaço analisado têm um contorno
   * (retas na horizontal/vertical coladas em pelo menos 2 lados, cobrindo boa parte de cada um), elas saem da conta. */
  function semMoldura(segs, w, h) {
    var lados = { c: [], b: [], e: [], d: [] }, mx = w * 0.05, my = h * 0.08, TA = Math.sin(4 * Math.PI / 180);
    segs.forEach(function (s) {
      if (Math.abs(s.dy) < TA) { if (Math.max(s.y1, s.y2) < my) lados.c.push(s); else if (Math.min(s.y1, s.y2) > h - my) lados.b.push(s); }
      else if (Math.abs(s.dx) < TA) { if (Math.max(s.x1, s.x2) < mx) lados.e.push(s); else if (Math.min(s.x1, s.x2) > w - mx) lados.d.push(s); }
    });
    var tem = Object.keys(lados).filter(function (k) { var t = lados[k].reduce(function (a, s) { return a + s.L; }, 0); return t > (k === 'c' || k === 'b' ? w : h) * 0.3; });
    if (tem.length < 2) return segs;
    var fora = []; tem.forEach(function (k) { fora = fora.concat(lados[k]); });
    return segs.filter(function (s) { return fora.indexOf(s) < 0; });
  }
  function analisa(img, w, h, rnd) {
    var diag = Math.hypot(w, h), brutos = segmentos(cinza(img, w, h), w, h);
    var segs = semMoldura(juntaRetas(brutos, diag).filter(function (s) { return s.L >= diag * 0.04; }), w, h);
    var pontos = achaPontos(segs, rnd), tot = segs.reduce(function (t, s) { return t + s.L; }, 0);
    var sols = solucoes(pontos, w, h, tot);
    return { segs: segs.length, brutos: brutos.length, retas: segs, pontos: pontos, sols: sols, cam: sols[0] || null };
  }

  /* ---------- modo assistido (28/12): você põe 2 pares de linhas em cima de arestas do desenho (e, se quiser, um par
   * nas verticais) e a câmera sai dali, ao vivo enquanto arrasta. É o "Vanishing Lines" do Lazy Nezumi: sempre dá
   * para acertar, mesmo quando a detecção automática erra. ---------- */
  var ASS0 = { pares: null, vert: false }, assistindo = false, assArr = null, assCaixa = null;
  var CORES_P = ['#ff4d4d', '#3d8bff', '#2bc96b'];
  function assOpc(api) { return api.opcoes('perspAssist', ASS0); }
  /* as linhas começam em cima das arestas da caixa atual; sem caixa, usam uma referência só na memória (não criam objeto) */
  function assInicia(api) {
    var P = window.PerspObjetos; if (!P) { api.msg('Ligue o módulo Objetos de perspectiva (painel Layout › Mais ações e módulos).'); return false; }
    var D = api.D(), o = api.opcoes('perspObj', P.PADRAO), a = assOpc(api);
    var cx = o.lista[o.sel] && o.lista[o.sel].tipo === 'caixa' ? o.lista[o.sel] : o.lista.filter(function (b) { return b.tipo === 'caixa'; })[0];
    var ref = cx;
    if (!ref) {
      o.on = true; var K0 = P.camDe(o, D), ch = P.noPlano(K0, D.w / 2, D.h * 0.75, 0) || [0, 0, 6];
      ref = P.novo('caixa', ch[0], ch[2], 0); ref.yaw = 30; ref.guias = true;
    }
    assCaixa = cx || null;
    if (!a.pares) {
      var K = P.camDe(o, D), w2 = ref.w / 2, d2 = ref.d / 2, h = ref.h;
      var pr = function (x, y, z) { var q = P.proj(K, P.local(ref, x, y, z)); return q ? [q.x, q.y] : [D.w / 2, D.h / 2]; };
      a.pares = [
        [[pr(-w2, 0, d2), pr(w2, 0, d2)], [pr(-w2, h, d2), pr(w2, h, d2)]],     // ao longo do x da caixa
        [[pr(w2, 0, -d2), pr(w2, 0, d2)], [pr(w2, h, -d2), pr(w2, h, d2)]],     // ao longo do z
        [[pr(-w2, 0, d2), pr(-w2, h, d2)], [pr(w2, 0, -d2), pr(w2, h, -d2)]]    // verticais
      ];
    }
    return true;
  }
  function interseca(l1, l2) { return cruz(retaH({ x1: l1[0][0], y1: l1[0][1], x2: l1[1][0], y2: l1[1][1] }), retaH({ x1: l2[0][0], y1: l2[0][1], x2: l2[1][0], y2: l2[1][1] })); }
  function assCalcula(api, silencio) {
    var D = api.D(), a = assOpc(api); if (!a.pares) return;
    var g = a.pares.map(function (par, i) { var v = interseca(par[0], par[1]), n = Math.hypot(v[0], v[1], v[2]) || 1; return { v: [v[0] / n, v[1] / n, v[2] / n], soma: 1, segs: [], id: i, vertical: i === 2 ? 1 : 0 }; });
    var r = montaCamera(g[0], g[1], a.vert ? g[2] : null, D.w, D.h);
    if (!r || r.um) { if (!silencio) api.msg('Essas duas direções não podem ser perpendiculares (os pontos de fuga ficaram do mesmo lado). Abra um pouco os pares.'); return; }
    if (a.vert && !r.tres) { if (!silencio) api.msg('As verticais não batem com essa câmera — usei só os dois pares de baixo.'); }
    aplica(api, r, D.w, D.h, { x: 0, y: 0, w: D.w, h: D.h }, assCaixa);
  }
  function assToque(tipo, p, ev, api) {
    var a = assOpc(api), v = api.vista && api.vista(), z = (v && v.z) || api.V().z, lim = 12 / z;
    if (tipo === 'down') {
      assArr = null; var melhor = null;
      a.pares.forEach(function (par, i) { if (i === 2 && !a.vert) return; par.forEach(function (l, j) { l.forEach(function (q, k) { var d = Math.hypot(q[0] - p.x, q[1] - p.y); if (d < lim && (!melhor || d < melhor.d)) melhor = { i: i, j: j, k: k, d: d }; }); }); });
      if (melhor) assArr = melhor;
      else {   // pegou no meio de uma linha: arrasta a linha inteira
        a.pares.forEach(function (par, i) { if (i === 2 && !a.vert) return; par.forEach(function (l, j) {
          var dx = l[1][0] - l[0][0], dy = l[1][1] - l[0][1], L = Math.hypot(dx, dy) || 1, t = ((p.x - l[0][0]) * dx + (p.y - l[0][1]) * dy) / (L * L);
          if (t < 0 || t > 1) return; var d = Math.abs((p.x - l[0][0]) * dy - (p.y - l[0][1]) * dx) / L;
          if (d < lim && (!melhor || d < melhor.d)) melhor = { i: i, j: j, k: -1, d: d, x0: p.x, y0: p.y, orig: [l[0].slice(), l[1].slice()] };
        }); });
        assArr = melhor;
      }
    } else if (tipo === 'move' && assArr) {
      var l = a.pares[assArr.i][assArr.j];
      if (assArr.k >= 0) l[assArr.k] = [p.x, p.y];
      else { var ox = p.x - assArr.x0, oy = p.y - assArr.y0; l[0] = [assArr.orig[0][0] + ox, assArr.orig[0][1] + oy]; l[1] = [assArr.orig[1][0] + ox, assArr.orig[1][1] + oy]; }
      assCalcula(api, true); api.desenha();
    } else if (tipo === 'up' && assArr) { assArr = null; assCalcula(api, false); api.mudou(); }
  }
  function assModo(api, on) {
    if (on && !assInicia(api)) return;
    if (on && window.EizouExtras.paraEdicao) window.EizouExtras.paraEdicao();
    assistindo = on; assArr = null;
    api.tampa(on ? function (t, p, ev) { assToque(t, p, ev, api); } : null, 'crosshair');
    if (on) { assCalcula(api, true); api.msg('Arraste as pontas das linhas para cima de arestas do desenho: vermelhas numa direção, azuis na outra' + (assOpc(api).vert ? ', verdes nas verticais' : '') + '. A câmera muda junto. Esc termina.'); }
    sincAss(); api.mudou();
  }
  function desenhaAss(tx, api, z) {
    if (!assistindo) return; var a = assOpc(api); if (!a.pares) return;
    tx.save(); tx.lineCap = 'round';
    a.pares.forEach(function (par, i) {
      if (i === 2 && !a.vert) return;
      var v = interseca(par[0], par[1]), vp = Math.abs(v[2]) > 1e-9 ? [v[0] / v[2], v[1] / v[2]] : null;
      tx.strokeStyle = CORES_P[i];
      par.forEach(function (l) {
        /* a reta continuada até o ponto de fuga (fininha) e o trecho entre as pontas (grosso) */
        if (vp && Math.hypot(vp[0], vp[1]) < 1e6) { tx.globalAlpha = 0.4; tx.lineWidth = 1 / z; tx.setLineDash([6 / z, 5 / z]); tx.beginPath(); var dA = Math.hypot(l[0][0] - vp[0], l[0][1] - vp[1]), dB = Math.hypot(l[1][0] - vp[0], l[1][1] - vp[1]), far = dA > dB ? l[0] : l[1]; tx.moveTo(far[0], far[1]); tx.lineTo(vp[0], vp[1]); tx.stroke(); tx.setLineDash([]); }
        tx.globalAlpha = 1; tx.lineWidth = 3 / z; tx.beginPath(); tx.moveTo(l[0][0], l[0][1]); tx.lineTo(l[1][0], l[1][1]); tx.stroke();
        l.forEach(function (q) { tx.beginPath(); tx.arc(q[0], q[1], 6 / z, 0, Math.PI * 2); tx.fillStyle = '#fff'; tx.fill(); tx.lineWidth = 2 / z; tx.stroke(); });
      });
      if (vp && Math.hypot(vp[0], vp[1]) < 1e6) { tx.beginPath(); tx.arc(vp[0], vp[1], 7 / z, 0, Math.PI * 2); tx.fillStyle = CORES_P[i]; tx.fill(); }
    });
    tx.restore();
  }
  var uiA = null;
  function sincAss() {
    if (!uiA) return; var b = uiA.querySelector('[data-a=assist]'); if (b) { b.textContent = assistindo ? 'Pronto (Esc)' : 'Ajustar pelas linhas'; b.classList.toggle('on', assistindo); }
    var c = uiA.querySelector('[data-a=vert]'); if (c) c.checked = !!assOpc(window.EizouExtras.api).vert;
  }
  document.addEventListener('keydown', function (e) { if (assistindo && e.key === 'Escape') { e.stopPropagation(); assModo(window.EizouExtras.api, false); } }, true);

  window.PerspDetectar = { detecta: function () { detecta(window.EizouExtras.api); }, grid: function () { detecta(window.EizouExtras.api, true); } };
  window.EizouExtras.registra({
    id: 'perspDetecta', nome: 'Detectar perspectiva', desc: 'Acha o horizonte e os pontos de fuga de uma foto de referência ou do desenho e ajusta a grade e a câmera, sem criar caixa 3D',
    painel: function (el, api) {
      var tela = !!(window.reguasApi && window.reguasApi.capturaTela);
      el.insertAdjacentHTML('beforeend', '<div style="opacity:.8;margin-bottom:4px">' + (tela ? 'Arraste um retângulo em volta do desenho no Clip Studio (ou outro programa) e eu acho os pontos de fuga.' : 'Usa a imagem aberta no GIF ref; sem ela, o desenho do quadro atual.') + '</div>' +
        '<div style="display:flex;gap:4px;flex-wrap:wrap"><button data-a="det">' + (tela ? 'Detectar perspectiva da tela' : 'Detectar perspectiva') + '</button><button data-a="grid" title="Ajusta só os pontos de fuga, o horizonte e a grade; não cria caixa 3D">Ajustar grid pelos traços</button></div>' +
        '<div data-v="info" style="margin:4px 0;opacity:.85"></div><div style="display:flex;gap:4px;flex-wrap:wrap"><button data-a="outra" disabled title="Troca para a próxima combinação de pontos de fuga">Outra solução</button><button data-a="retas" disabled>Esconder as retas</button></div>' +
        '<div style="margin-top:6px;opacity:.8">Ou à mão: ponha pares de linhas em cima de arestas do desenho.</div><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><button data-a="assist">Ajustar pelas linhas</button><label class="chk" title="Um 3º par nas verticais (prédio visto de cima/de baixo)"><input type="checkbox" data-a="vert"> verticais (3 pontos)</label><button data-a="assZera" title="Recomeça as linhas em cima da caixa">Recomeçar</button></div>');
      uiP = el; uiA = el; sincPainel(); sincAss();
      el.addEventListener('change', function (e) { if (e.target.dataset.a === 'vert') { assOpc(api).vert = e.target.checked; if (assistindo) { assCalcula(api, false); api.desenha(); } api.mudou(); } });
      el.addEventListener('click', function (e) {
        var a = e.target.dataset.a;
        if (a === 'det') detecta(api);
        if (a === 'grid') detecta(api, true);
        if (a === 'outra' && ultima) usaSolucao(api, ultima.i + 1);
        if (a === 'retas' && ultima) { ultima.mostrar = !ultima.mostrar; sincPainel(); api.desenha(); }
        if (a === 'assist') assModo(api, !assistindo);
        if (a === 'assZera') { assOpc(api).pares = null; if (assistindo) { assInicia(api); assCalcula(api, true); } api.mudou(); }
      });
    },
    desenha: function (tx, api, z, tocando) { desenhaArea(tx, api, z); if (!tocando) { desenhaRetas(tx, api, z); desenhaAss(tx, api, z); } },
    limpa: function () { ultima = null; sincPainel(); },   // as retas coloridas ficavam na tela depois do Limpar
    editar: function (on) { if (!on && assistindo) assModo(window.EizouExtras.api, false); },
    menu: function (add, api) {
      add('Detectar a perspectiva da imagem', function () { detecta(api); });
      add('Ajustar grid pelos traços', function () { detecta(api, true); });
      add('Ajustar a perspectiva pelas linhas', function () { assModo(api, true); });
      add('Perspectiva detectada: outra solução', function () { if (ultima) usaSolucao(api, ultima.i + 1); else api.msg('Detecte primeiro.'); });
    },
    _t: { semMoldura: semMoldura, firmeza: firmeza, passaPor: passaPor, segmentos: segmentos, cinza: cinza, achaPontos: achaPontos, camera: camera, analisa: analisa, aplica: aplica, aplicaGrade: aplicaGrade, pontosDaGrade: pontosDaGrade, detectaImagem: detectaImagem, juntaRetas: juntaRetas, solucoes: solucoes, montaCamera: montaCamera, cameraAntiga: cameraAntiga, assCalcula: assCalcula, assInicia: assInicia, assOpc: assOpc, ultima: function () { return ultima; } }
  });
})();
