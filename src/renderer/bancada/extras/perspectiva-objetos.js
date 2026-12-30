/* Extras do Eizou › Objetos de perspectiva (28/12, pedido do Lucas: "poder adicionar isso à vontade, tendo um objeto
 * de referência claro" — mais pontos de fuga, vários conjuntos, olho de peixe, grades e elipses).
 *
 * Em vez de pontos soltos, uma CÂMERA de verdade e objetos 3D simples no chão: cada caixa tem os próprios pontos de
 * fuga (o par dela, no mesmo horizonte), então dá para ter quantos conjuntos quiser — casa torta, caixa girada —
 * e o objeto mostra claramente a perspectiva que ele representa. A câmera pode ser normal (1, 2 ou 3 pontos: a
 * inclinação faz o 3º), olho de peixe (linhas curvas, 4/5 pontos) ou isométrica (sem fuga).
 *   objetos: caixa · círculo (deitado no chão) · grade (quadriculado no chão) · pessoa (altura de referência, 1,70 m)
 *   ajustar: arrastar o meio move no chão (Shift: sobe/desce), a bolinha da ponta gira, o canto muda o tamanho,
 *            o topo muda a altura; clique duplo no chão põe uma caixa; botão direito no meio apaga.
 * Guarda em D.extras.perspObj. Só desenha por cima (igual aos outros módulos). Módulo à parte: apagar a linha
 * <script> dele tira tudo. Mundo em metros, y para cima; a câmera fica em (0, altura, 0) olhando para +z. */
(function () {
  'use strict';
  if (!window.EizouExtras) return;
  var CORES = ['#e0533d', '#2f8fdd', '#2bb673', '#d9a21b', '#9b59d0', '#e0559b', '#18b5b5', '#7a8a99'];
  var PADRAO = { on: true, cam: { modo: 'normal', hor: 45, foco: 100, incl: 0, giro: 0, alt: 1.6 }, lista: [], sel: -1, guias: true, opac: 70 };
  var TIPOS = { caixa: 'Caixa', cilindro: 'Cilindro', circulo: 'Círculo', grade: 'Grade', pessoa: 'Pessoa' };
  var editando = false, arr = null;
  var R = Math.PI / 180;

  /* ---------- câmera ---------- */
  function camDe(o, D) {
    var c = o.cam || PADRAO.cam, iso = c.modo === 'iso';
    var p = (iso ? 35.264 : +c.incl || 0) * R, g = (+c.giro || 0) * R, yaw = iso ? 45 * R : 0;
    /* base da câmera: direita, cima, frente (com o giro em volta do y para a isométrica) */
    var Rt = [Math.cos(yaw), 0, -Math.sin(yaw)], F0 = [Math.sin(yaw), 0, Math.cos(yaw)];
    var F = [F0[0] * Math.cos(p), -Math.sin(p), F0[2] * Math.cos(p)];
    var U = [F0[0] * Math.sin(p), Math.cos(p), F0[2] * Math.sin(p)];
    var f = Math.max(0.15, (+c.foco || 100) / 100) * D.h;
    return { modo: c.modo || 'normal', R: Rt, U: U, F: F, cg: Math.cos(g), sg: Math.sin(g), f: f, px: D.w * (c.cx != null ? +c.cx : 50) / 100, py: D.h * (+c.hor || 45) / 100,   // cx: centro da lente (28/12, detectar num pedaço da tela)
      pos: iso ? [0, 0, 6] : [0, Math.max(0.05, +c.alt || 1.6), 0], s: f / 8 };
  }
  var dot = function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
  function paraCam(K, P) {   // ponto do mundo -> coordenadas da câmera (já com o giro da tela)
    var d = [P[0] - K.pos[0], P[1] - K.pos[1], P[2] - K.pos[2]];
    var x = dot(d, K.R), y = dot(d, K.U), z = dot(d, K.F);
    return [x * K.cg + y * K.sg, -x * K.sg + y * K.cg, z];
  }
  function projCam(K, c) {   // coordenadas da câmera -> tela (null = atrás / fora)
    if (K.modo === 'iso') return { x: K.px + K.s * c[0], y: K.py - K.s * c[1] };
    if (K.modo === 'olho') {
      var th = Math.atan2(Math.hypot(c[0], c[1]), c[2]); if (th > 3.05) return null;
      var r = K.f * th, ph = Math.atan2(c[1], c[0]); return { x: K.px + r * Math.cos(ph), y: K.py - r * Math.sin(ph) };
    }
    if (c[2] < 1e-3) return null;
    return { x: K.px + K.f * c[0] / c[2], y: K.py - K.f * c[1] / c[2] };
  }
  function proj(K, P) { return projCam(K, paraCam(K, P)); }
  function desgira(K, x, y) { return [x * K.cg - y * K.sg, x * K.sg + y * K.cg]; }
  function doCam(K, x, y, z) { return [x * K.R[0] + y * K.U[0] + z * K.F[0], x * K.R[1] + y * K.U[1] + z * K.F[1], x * K.R[2] + y * K.U[2] + z * K.F[2]]; }
  /* tela -> raio no mundo {o, d} */
  function raio(K, sx, sy) {
    var dx = sx - K.px, dy = -(sy - K.py), c;
    if (K.modo === 'iso') {
      c = desgira(K, dx / K.s, dy / K.s);
      var o = doCam(K, c[0], c[1], 0); return { o: [K.pos[0] + o[0], K.pos[1] + o[1], K.pos[2] + o[2]], d: K.F };
    }
    var cx, cy, cz;
    if (K.modo === 'olho') { var th = Math.hypot(dx, dy) / K.f, ph = Math.atan2(dy, dx); cx = Math.sin(th) * Math.cos(ph); cy = Math.sin(th) * Math.sin(ph); cz = Math.cos(th); }
    else { cx = dx / K.f; cy = dy / K.f; cz = 1; }
    c = desgira(K, cx, cy);
    return { o: K.pos.slice(), d: doCam(K, c[0], c[1], cz) };
  }
  function noPlano(K, sx, sy, h) {   // onde o raio bate no plano y = h
    var r = raio(K, sx, sy); if (Math.abs(r.d[1]) < 1e-6) return null;
    var t = (h - r.o[1]) / r.d[1]; if (t <= 0) return null;
    return [r.o[0] + r.d[0] * t, h, r.o[2] + r.d[2] * t];
  }
  /* altura num eixo vertical que passa por (X, Z): ponto da reta vertical mais perto do raio */
  function naVertical(K, sx, sy, X, Z) {
    var r = raio(K, sx, sy), w = [X - r.o[0], 0 - r.o[1], Z - r.o[2]], d = r.d;
    var b = d[1], c = dot(d, d), dd = w[1], e = dot(d, w), den = c - b * b;
    if (Math.abs(den) < 1e-9) return null;
    return (b * e - c * dd) / den;
  }

  /* ---------- desenho de linhas 3D (retas viram curvas no olho de peixe) ---------- */
  function linha(tx, K, A, B) {
    if (K.modo === 'olho') {
      var n = 24, prim = true;
      for (var i = 0; i <= n; i++) {
        var t = i / n, p = proj(K, [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
        if (!p) { prim = true; continue; }
        if (prim) { tx.moveTo(p.x, p.y); prim = false; } else tx.lineTo(p.x, p.y);
      }
      return;
    }
    var a = paraCam(K, A), b = paraCam(K, B);
    if (K.modo !== 'iso') {   // corta o que fica atrás da câmera
      var near = 0.02;
      if (a[2] < near && b[2] < near) return;
      if (a[2] < near) { var u = (near - a[2]) / (b[2] - a[2]); a = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, near]; }
      else if (b[2] < near) { var v = (near - b[2]) / (a[2] - b[2]); b = [b[0] + (a[0] - b[0]) * v, b[1] + (a[1] - b[1]) * v, near]; }
    }
    var pa = projCam(K, a), pb = projCam(K, b); if (!pa || !pb) return;
    tx.moveTo(pa.x, pa.y); tx.lineTo(pb.x, pb.y);
  }
  /* reta "infinita" por P na direção v: no olho de peixe, amostrada com passos que crescem (chega perto do ponto de fuga) */
  function linhaLonga(tx, K, P, v) {
    if (K.modo !== 'olho') { var L = 4000; linha(tx, K, [P[0] - v[0] * L, P[1] - v[1] * L, P[2] - v[2] * L], [P[0] + v[0] * L, P[1] + v[1] * L, P[2] + v[2] * L]); return; }
    var prim = true;
    for (var i = -40; i <= 40; i++) {
      var t = Math.tan(i / 40 * 1.55) * 3, p = proj(K, [P[0] + v[0] * t, P[1] + v[1] * t, P[2] + v[2] * t]);
      if (!p) { prim = true; continue; }
      if (prim) { tx.moveTo(p.x, p.y); prim = false; } else tx.lineTo(p.x, p.y);
    }
  }
  function pontoFuga(K, v) {   // onde as retas na direção v se encontram (normal); null se no infinito
    if (K.modo === 'iso') return null;
    var c = paraCam(K, [K.pos[0] + v[0], K.pos[1] + v[1], K.pos[2] + v[2]]);
    if (K.modo === 'olho') return projCam(K, c);
    if (Math.abs(c[2]) < 1e-4) return null;
    if (c[2] < 0) c = [-c[0], -c[1], -c[2]];
    return projCam(K, c);
  }

  /* ---------- objetos ---------- */
  /* 28/12 (Lucas: "tiltar os objetos 3D"): além do giro (yaw), cada objeto pode inclinar (ip, em volta do eixo x dele)
   * e tombar (ir, em volta do eixo z dele), girando pela base. local() leva um ponto do objeto para o mundo. */
  function gira(ob, lx, ly, lz) {
    var ir = (+ob.ir || 0) * R, ip = (+ob.ip || 0) * R, a = (+ob.yaw || 0) * R;
    var x1 = lx * Math.cos(ir) - ly * Math.sin(ir), y1 = lx * Math.sin(ir) + ly * Math.cos(ir), z1 = lz;
    var y2 = y1 * Math.cos(ip) - z1 * Math.sin(ip), z2 = y1 * Math.sin(ip) + z1 * Math.cos(ip);
    return [x1 * Math.cos(a) - z2 * Math.sin(a), y2, x1 * Math.sin(a) + z2 * Math.cos(a)];
  }
  function eixos(ob) { return { x: gira(ob, 1, 0, 0), y: gira(ob, 0, 1, 0), z: gira(ob, 0, 0, 1) }; }
  function local(ob, lx, ly, lz) { var v = gira(ob, lx, ly, lz); return [ob.X + v[0], (+ob.y || 0) + v[1], ob.Z + v[2]]; }
  function novo(tipo, X, Z, i) {
    var o = { tipo: tipo, X: X, Z: Z, y: 0, yaw: tipo === 'caixa' ? 30 : 0, cor: CORES[i % CORES.length], on: true, guias: tipo === 'caixa' };
    if (tipo === 'caixa') { o.w = 2; o.d = 2; o.h = 2; }
    if (tipo === 'circulo') { o.r = 1; }
    if (tipo === 'grade') { o.w = 8; o.n = 8; }
    if (tipo === 'pessoa') { o.h = 1.7; }
    if (tipo === 'cilindro') { o.r = 1; o.h = 2; o.deitado = false; }   // 28/12: em pé (eixo vertical) ou deitado (eixo no chão)
    return o;
  }
  function desenhaObjeto(tx, K, ob, lw, guiasOn) {
    var e = eixos(ob), i, c;
    tx.strokeStyle = ob.cor; tx.fillStyle = ob.cor;
    if (ob.tipo === 'caixa') {
      var w = ob.w / 2, d = ob.d / 2, h = ob.h;
      var cs = [[-w, -d], [w, -d], [w, d], [-w, d]];
      /* guias: retas que passam pelas arestas, até os pontos de fuga (mais claras) */
      if (guiasOn && ob.guias) {
        tx.save(); tx.globalAlpha *= 0.35; tx.lineWidth = lw; tx.beginPath();
        for (i = -3; i <= 3; i++) {
          linhaLonga(tx, K, local(ob, 0, 0, i * d), e.x); linhaLonga(tx, K, local(ob, 0, h, i * d), e.x);
          linhaLonga(tx, K, local(ob, i * w, 0, 0), e.z); linhaLonga(tx, K, local(ob, i * w, h, 0), e.z);
        }
        if (K.modo === 'olho' || (K.modo === 'normal' && (Math.abs(K.F[1]) > 0.02 || ob.ip || ob.ir))) cs.forEach(function (q) { linhaLonga(tx, K, local(ob, q[0], 0, q[1]), e.y); });
        tx.stroke(); tx.restore();
      }
      tx.lineWidth = 2 * lw; tx.beginPath();
      for (i = 0; i < 4; i++) {
        var a = cs[i], b = cs[(i + 1) % 4];
        linha(tx, K, local(ob, a[0], 0, a[1]), local(ob, b[0], 0, b[1]));
        linha(tx, K, local(ob, a[0], h, a[1]), local(ob, b[0], h, b[1]));
        linha(tx, K, local(ob, a[0], 0, a[1]), local(ob, a[0], h, a[1]));
      }
      tx.stroke();
      /* a face da frente (lado +z local) levemente pintada, para o objeto ler como sólido */
      tx.save(); tx.globalAlpha *= 0.12; tx.beginPath();
      var fc = [[-w, 0, d], [w, 0, d], [w, h, d], [-w, h, d]].map(function (q) { return proj(K, local(ob, q[0], q[1], q[2])); });
      if (fc.every(Boolean)) { tx.moveTo(fc[0].x, fc[0].y); fc.slice(1).forEach(function (p) { tx.lineTo(p.x, p.y); }); tx.closePath(); tx.fill(); }
      tx.restore();
    } else if (ob.tipo === 'circulo') {
      var r = ob.r, n = 72; tx.lineWidth = 2 * lw; tx.beginPath(); var prim = true;
      for (i = 0; i <= n; i++) { var t = i / n * Math.PI * 2, p = proj(K, local(ob, Math.cos(t) * r, 0, Math.sin(t) * r)); if (!p) { prim = true; continue; } if (prim) { tx.moveTo(p.x, p.y); prim = false; } else tx.lineTo(p.x, p.y); }
      tx.stroke();
      /* o quadrado em volta e a cruz do meio (é assim que se constrói a elipse à mão) */
      tx.save(); tx.globalAlpha *= 0.45; tx.lineWidth = lw; tx.beginPath();
      var q = [[-r, -r], [r, -r], [r, r], [-r, r]];
      for (i = 0; i < 4; i++) linha(tx, K, local(ob, q[i][0], 0, q[i][1]), local(ob, q[(i + 1) % 4][0], 0, q[(i + 1) % 4][1]));
      linha(tx, K, local(ob, -r, 0, 0), local(ob, r, 0, 0)); linha(tx, K, local(ob, 0, 0, -r), local(ob, 0, 0, r));
      linha(tx, K, local(ob, -r, 0, -r), local(ob, r, 0, r)); linha(tx, K, local(ob, -r, 0, r), local(ob, r, 0, -r));
      tx.stroke(); tx.restore();
    } else if (ob.tipo === 'grade') {
      var m = Math.max(1, Math.min(40, ob.n | 0)), W = ob.w / 2; tx.lineWidth = lw; tx.beginPath();
      for (i = 0; i <= m; i++) { c = -W + i * ob.w / m; linha(tx, K, local(ob, c, 0, -W), local(ob, c, 0, W)); linha(tx, K, local(ob, -W, 0, c), local(ob, W, 0, c)); }
      tx.stroke();
      tx.lineWidth = 2 * lw; tx.beginPath(); var g = [[-W, -W], [W, -W], [W, W], [-W, W]];
      for (i = 0; i < 4; i++) linha(tx, K, local(ob, g[i][0], 0, g[i][1]), local(ob, g[(i + 1) % 4][0], 0, g[(i + 1) % 4][1]));
      tx.stroke();
    } else if (ob.tipo === 'cilindro') {
      /* cilindro: as duas bocas (elipses de verdade, da câmera), o meio apagado e as laterais que contornam */
      var rr = +ob.r || 1, hh = +ob.h || 2, deit = !!ob.deitado, n = 64, k;
      var ponto = function (t, ang) { return deit ? local(ob, (t - 0.5) * hh, rr + Math.sin(ang) * rr, Math.cos(ang) * rr) : local(ob, Math.cos(ang) * rr, t * hh, Math.sin(ang) * rr); };
      var boca = function (t) { var prim = true; for (k = 0; k <= n; k++) { var q = proj(K, ponto(t, k / n * Math.PI * 2)); if (!q) { prim = true; continue; } if (prim) { tx.moveTo(q.x, q.y); prim = false; } else tx.lineTo(q.x, q.y); } };
      var A = deit ? e.x : e.y, C0 = deit ? local(ob, -hh / 2, rr, 0) : local(ob, 0, 0, 0), C1 = [C0[0] + A[0] * hh, C0[1] + A[1] * hh, C0[2] + A[2] * hh];
      if (guiasOn && ob.guias) { tx.save(); tx.globalAlpha *= 0.35; tx.lineWidth = lw; tx.beginPath(); linhaLonga(tx, K, C0, A); for (k = 0; k < 4; k++) linhaLonga(tx, K, ponto(0, k * Math.PI / 2), A); tx.stroke(); tx.restore(); }
      tx.lineWidth = 2 * lw; tx.beginPath(); boca(0); boca(1);
      var Vw = K.modo === 'iso' ? [-K.F[0], -K.F[1], -K.F[2]] : [K.pos[0] - (C0[0] + C1[0]) / 2, K.pos[1] - (C0[1] + C1[1]) / 2, K.pos[2] - (C0[2] + C1[2]) / 2];
      var S = [A[1] * Vw[2] - A[2] * Vw[1], A[2] * Vw[0] - A[0] * Vw[2], A[0] * Vw[1] - A[1] * Vw[0]], sn = Math.hypot(S[0], S[1], S[2]) || 1;
      S = [S[0] / sn * rr, S[1] / sn * rr, S[2] / sn * rr];
      linha(tx, K, [C0[0] + S[0], C0[1] + S[1], C0[2] + S[2]], [C1[0] + S[0], C1[1] + S[1], C1[2] + S[2]]);
      linha(tx, K, [C0[0] - S[0], C0[1] - S[1], C0[2] - S[2]], [C1[0] - S[0], C1[1] - S[1], C1[2] - S[2]]);
      tx.stroke();
      tx.save(); tx.globalAlpha *= 0.35; tx.lineWidth = lw; tx.beginPath(); boca(0.5); linha(tx, K, C0, C1); for (k = 0; k < 4; k++) linha(tx, K, ponto(0, k * Math.PI / 2), ponto(1, k * Math.PI / 2)); tx.stroke(); tx.restore();
    } else if (ob.tipo === 'pessoa') {
      var H = ob.h, cab = H / 8;
      tx.lineWidth = 2 * lw; tx.beginPath();
      linha(tx, K, local(ob, 0, 0, 0), local(ob, 0, H - cab, 0));                             // corpo (a cabeça é 1/8 da altura)
      linha(tx, K, local(ob, -H * 0.13, H * 0.8, 0), local(ob, H * 0.13, H * 0.8, 0));       // ombros
      linha(tx, K, local(ob, -H * 0.1, H * 0.5, 0), local(ob, H * 0.1, H * 0.5, 0));         // quadril
      linha(tx, K, local(ob, -H * 0.1, H * 0.5, 0), local(ob, -H * 0.08, 0, 0)); linha(tx, K, local(ob, H * 0.1, H * 0.5, 0), local(ob, H * 0.08, 0, 0));
      tx.stroke();
      /* cabeça: um círculo de frente para a câmera */
      var cc = local(ob, 0, H - cab / 2, 0), pc = proj(K, cc), pt = proj(K, [cc[0], cc[1] + cab / 2, cc[2]]);
      if (pc && pt) { tx.beginPath(); tx.arc(pc.x, pc.y, Math.max(1, Math.hypot(pt.x - pc.x, pt.y - pc.y)), 0, Math.PI * 2); tx.stroke(); }
      /* marca da altura dos olhos: numa câmera na altura dos olhos ela cai no horizonte */
      tx.save(); tx.globalAlpha *= 0.4; tx.beginPath(); linha(tx, K, local(ob, -H * 0.25, H * 0.94, 0), local(ob, H * 0.25, H * 0.94, 0)); tx.stroke(); tx.restore();
    }
  }
  function alcas(K, ob) {   // [{k, p(tela), P(mundo)}]
    var L = [], add = function (k, P) { var p = proj(K, P); if (p) L.push({ k: k, p: p, P: P }); };
    add('mover', local(ob, 0, 0, 0));
    if (ob.tipo === 'caixa') { add('girar', local(ob, ob.w / 2 + 0.6, 0, 0)); add('tam', local(ob, ob.w / 2, 0, ob.d / 2)); add('alt', local(ob, 0, ob.h, 0)); }
    if (ob.tipo === 'circulo') { add('girar', local(ob, ob.r + 0.5, 0, 0)); add('tam', local(ob, ob.r, 0, ob.r)); }
    if (ob.tipo === 'grade') { add('girar', local(ob, ob.w / 2 + 0.6, 0, 0)); add('tam', local(ob, ob.w / 2, 0, ob.w / 2)); }
    if (ob.tipo === 'pessoa') add('alt', local(ob, 0, ob.h, 0));
    if (ob.tipo === 'cilindro') {
      if (ob.deitado) { add('girar', local(ob, ob.h / 2 + 0.6, 0, 0)); add('tam', local(ob, ob.h / 2, 0, ob.r)); }
      else { add('tam', local(ob, ob.r, 0, 0)); add('alt', local(ob, 0, ob.h, 0)); }
    }
    return L;
  }

  function desenha(tx, api, z, tocando) {
    if (tocando) return;
    if (acompanha(api)) setTimeout(function () { sinc(api); }, 0);   // os pontos de fuga mudaram: a câmera muda neste mesmo desenho
    var o = api.opcoes('perspObj', PADRAO); if (!o.on || (!o.lista.length && !editando)) return;
    var D = api.D(), K = camDe(o, D), lw = 1 / z;
    /* 30/12: no overlay as réguas podem ter transformação T; o corte em D.w×D.h cortaria no lugar errado */
    tx.save(); tx.beginPath(); tx.rect(0, 0, D.w, D.h); if (!editando && !window.EizouOverlay) tx.clip();
    tx.globalAlpha = (o.opac || 70) / 100; tx.lineJoin = 'round';
    /* horizonte (as direções na altura dos olhos); no olho de peixe é uma curva */
    if (K.modo !== 'iso') {
      tx.strokeStyle = '#ffffff'; tx.lineWidth = 3 * lw;
      tx.beginPath(); var prim = true;
      for (var a = -88; a <= 88; a += (K.modo === 'olho' ? 4 : 176)) {
        var p = pontoFuga(K, [Math.sin(a * R), 0, Math.cos(a * R)]);
        if (!p) { prim = true; continue; }
        if (prim) { tx.moveTo(p.x, p.y); prim = false; } else tx.lineTo(p.x, p.y);
      }
      if (K.modo !== 'olho') {   // reta: estica até as bordas
        var p1 = pontoFuga(K, [Math.sin(-60 * R), 0, Math.cos(-60 * R)]), p2 = pontoFuga(K, [Math.sin(60 * R), 0, Math.cos(60 * R)]);
        tx.beginPath(); if (p1 && p2) { var dx = p2.x - p1.x, dy = p2.y - p1.y, k = Math.hypot(D.w, D.h) * 3 / (Math.hypot(dx, dy) || 1); tx.moveTo(p1.x - dx * k, p1.y - dy * k); tx.lineTo(p1.x + dx * k, p1.y + dy * k); }
      }
      tx.globalAlpha = (o.opac || 70) / 100 * 0.5; tx.stroke(); tx.strokeStyle = '#3a3a48'; tx.lineWidth = lw; tx.stroke();
      tx.globalAlpha = (o.opac || 70) / 100;
    }
    o.lista.forEach(function (ob, i) { if (ob.on !== false) { tx.save(); if (editando && o.sel >= 0 && o.sel !== i) tx.globalAlpha *= 0.55; desenhaObjeto(tx, K, ob, lw, o.guias !== false); tx.restore(); } });
    tx.restore();
    /* pontos de fuga de cada caixa (fora do papel também) e as alças do objeto escolhido */
    tx.save(); tx.globalAlpha = 1;
    o.lista.forEach(function (ob, i) {
      if (ob.on === false || ob.tipo !== 'caixa' || K.modo === 'iso') return;
      var e = eixos(ob), vs = [e.x, e.z]; if (Math.abs(K.F[1]) > 0.02 || ob.ip || ob.ir) vs.push(e.y);
      vs.forEach(function (v) {
        [v, [-v[0], -v[1], -v[2]]].slice(0, K.modo === 'olho' ? 2 : 1).forEach(function (vv) {
          var p = pontoFuga(K, vv); if (!p || !isFinite(p.x) || Math.abs(p.x) > 1e5 || Math.abs(p.y) > 1e5) return;
          tx.beginPath(); tx.arc(p.x, p.y, (editando ? 6 : 4) / z, 0, Math.PI * 2); tx.fillStyle = '#fff'; tx.fill(); tx.lineWidth = 2 / z; tx.strokeStyle = ob.cor; tx.stroke();
        });
      });
    });
    if (editando && o.lista[o.sel]) alcas(K, o.lista[o.sel]).forEach(function (h) {
      tx.beginPath(); var r = (h.k === 'mover' ? 8 : 6) / z;
      if (h.k === 'girar') tx.arc(h.p.x, h.p.y, r, 0, Math.PI * 2); else tx.rect(h.p.x - r, h.p.y - r, 2 * r, 2 * r);
      tx.fillStyle = h.k === 'mover' ? o.lista[o.sel].cor : '#fff'; tx.fill(); tx.lineWidth = 2 / z; tx.strokeStyle = '#222'; tx.stroke();
    });
    tx.restore();
  }

  /* ---------- ajustar com o mouse ---------- */
  function perto(api, o, p) {
    var D = api.D(), K = camDe(o, D), v = api.vista && api.vista(), z = (v && v.z) || api.V().z, lim = 12 / z, melhor = null;
    if (o.lista[o.sel]) alcas(K, o.lista[o.sel]).forEach(function (h) { var d = Math.hypot(h.p.x - p.x, h.p.y - p.y); if (d < lim && (!melhor || d < melhor.d)) melhor = { i: o.sel, k: h.k, d: d }; });
    if (melhor) return melhor;
    o.lista.forEach(function (ob, i) { var c = proj(K, local(ob, 0, 0, 0)); if (!c) return; var d = Math.hypot(c.x - p.x, c.y - p.y); if (d < lim * 1.6 && (!melhor || d < melhor.d)) melhor = { i: i, k: 'mover', d: d }; });
    return melhor;
  }
  function toque(tipo, p, ev, api) {
    var o = api.opcoes('perspObj', PADRAO), D = api.D(), K = camDe(o, D);
    if (tipo === 'down') {
      var h = perto(api, o, p); arr = null;
      if (h) { o.sel = h.i; var ob = o.lista[h.i], g = noPlano(K, p.x, p.y, +ob.y || 0); arr = { i: h.i, k: h.k, ini: g, X: ob.X, Z: ob.Z, y: +ob.y || 0, sy: p.y }; api.mudou(); }
    } else if (tipo === 'move' && arr) {
      var b = o.lista[arr.i]; if (!b) return;
      if (arr.k === 'mover') {
        if (ev.shiftKey) { var s = naVertical(K, p.x, p.y, b.X, b.Z); if (s != null) b.y = Math.max(-50, Math.min(200, Math.round(s * 20) / 20)); }
        else { var q = noPlano(K, p.x, p.y, +b.y || 0); if (q && arr.ini) { b.X = arr.X + q[0] - arr.ini[0]; b.Z = arr.Z + q[2] - arr.ini[2]; } }
      } else {
        var gp = noPlano(K, p.x, p.y, +b.y || 0);
        if (arr.k === 'girar' && gp) { var ang = Math.atan2(gp[2] - b.Z, gp[0] - b.X) / R; b.yaw = ev.shiftKey ? Math.round(ang / 15) * 15 : Math.round(ang); }
        if (arr.k === 'tam' && gp) {
          var e = eixos(b), lx = (gp[0] - b.X) * e.x[0] + (gp[2] - b.Z) * e.x[2], lz = (gp[0] - b.X) * e.z[0] + (gp[2] - b.Z) * e.z[2];
          if (b.tipo === 'caixa') { b.w = Math.max(0.1, Math.abs(lx) * 2); b.d = ev.shiftKey ? b.w : Math.max(0.1, Math.abs(lz) * 2); }
          else if (b.tipo === 'circulo') b.r = Math.max(0.05, (Math.abs(lx) + Math.abs(lz)) / 2);
          else if (b.tipo === 'grade') b.w = Math.max(0.5, Math.max(Math.abs(lx), Math.abs(lz)) * 2);
          else if (b.tipo === 'cilindro') { if (b.deitado) { b.h = Math.max(0.1, Math.abs(lx) * 2); b.r = Math.max(0.05, Math.abs(lz)); } else b.r = Math.max(0.05, Math.hypot(lx, lz)); }
        }
        if (arr.k === 'alt') { var hy = naVertical(K, p.x, p.y, b.X, b.Z); if (hy != null) b.h = Math.max(0.05, Math.round((hy - (+b.y || 0)) * 20) / 20); }
      }
      api.mudou();
    } else if (tipo === 'up') arr = null;
    else if (tipo === 'dbl') {
      if (perto(api, o, p)) return;
      var c = noPlano(K, p.x, p.y, 0); if (!c) { api.msg('Clique abaixo do horizonte (no chão) para pôr uma caixa.'); return; }
      o.lista.push(novo('caixa', c[0], c[2], o.lista.length)); o.sel = o.lista.length - 1; api.mudou(); lista(api);
    } else if (tipo === 'ctx') {
      var hh = perto(api, o, p); if (!hh || hh.k !== 'mover') return;
      o.lista.splice(hh.i, 1); o.sel = Math.min(o.sel, o.lista.length - 1); api.mudou(); lista(api);
    }
  }
  function modoEditar(api, on) {
    editando = on;
    if (ui.el) { var b = ui.el.querySelector('[data-a=editar]'); if (b) { b.textContent = on ? 'Pronto (Esc)' : 'Ajustar objetos'; b.classList.toggle('on', on); } }
    api.tampa(on ? function (t, p, ev) { toque(t, p, ev, api); } : null, 'crosshair');
    if (on) api.msg('Arraste o meio para mover (Shift sobe), a bolinha gira, o quadradinho do canto muda o tamanho e o de cima a altura. Clique duplo no chão põe uma caixa; botão direito no meio apaga. Esc termina.');
    api.mudou();
  }
  /* 29/12 (vídeo do Lucas): com o chão perto da câmera, a caixa e o cilindro novos nasciam passando do papel. Diminui o
   * objeto novo até ele ocupar no máximo ~40% do papel. Pessoa (escala de verdade) e grade (chão) ficam como são. */
  function cabe(K, D, ob) {
    if (ob.tipo !== 'caixa' && ob.tipo !== 'cilindro' && ob.tipo !== 'circulo') return ob;
    for (var i = 0; i < 12; i++) {
      var h = ob.h || 0, l = ob.w ? ob.w / 2 : ob.r, xs = [], ys = [], fora = false;
      [[-l, 0, -l], [l, 0, -l], [-l, 0, l], [l, 0, l], [-l, h, -l], [l, h, -l], [-l, h, l], [l, h, l]].forEach(function (q) { var p = proj(K, local(ob, q[0], q[1], q[2])); if (!p) { fora = true; return; } xs.push(p.x); ys.push(p.y); });
      var tam = fora ? Infinity : Math.max((Math.max.apply(null, ys) - Math.min.apply(null, ys)) / (D.h * 0.42), (Math.max.apply(null, xs) - Math.min.apply(null, xs)) / (D.w * 0.42));
      if (tam <= 1) break;
      var k = fora ? 0.6 : Math.max(0.4, Math.min(0.95, 1 / tam));
      ['w', 'd', 'h', 'r'].forEach(function (a) { if (ob[a]) ob[a] = Math.max(0.05, Math.round(ob[a] * k * 100) / 100); });
    }
    return ob;
  }
  function adiciona(api, tipo) {
    var o = api.opcoes('perspObj', PADRAO), D = api.D(), K = camDe(o, D);
    var c = noPlano(K, D.w / 2, D.h * 0.8, 0) || [0, 0, 6];
    var ob = cabe(K, D, novo(tipo, c[0], c[2], o.lista.length)); ob.X += (o.lista.length % 3) * 0.3 * (ob.w || ob.r * 2 || 2);
    o.on = true; o.lista.push(ob); o.sel = o.lista.length - 1;
    api.mudou(); lista(api);
    if (!editando) modoEditar(api, true);
  }
  function preset(api, n) {
    var o = api.opcoes('perspObj', PADRAO); o.on = true;
    o.cam.modo = 'normal'; o.cam.incl = n === 3 ? 18 : 0; o.cam.giro = 0;
    if (!o.lista.some(function (b) { return b.tipo === 'caixa'; })) { var D = api.D(), K = camDe(o, D), c = noPlano(K, D.w / 2, D.h * 0.8, 0) || [0, 0, 6]; o.lista.push(cabe(K, D, novo('caixa', c[0], c[2], o.lista.length))); }
    o.lista.forEach(function (b) { if (b.tipo === 'caixa') b.yaw = n === 1 ? 0 : 30; });
    o.sel = o.lista.length - 1; api.mudou(); lista(api);
    api.msg(n === 1 ? '1 ponto: a caixa de frente para a câmera.' : n === 2 ? '2 pontos: a caixa girada.' : '3 pontos: a câmera olhando para baixo (Inclinação).');
  }


  /* 28/12 (Lucas: "não se encaixa nos pontos já estabelecidos"): monta a câmera dos Objetos 3D a partir dos pontos de
   * fuga do módulo Perspectiva, para as caixas caírem nos mesmos pontos. 1 ponto: caixa de frente, a lente no ponto.
   * 2 pontos: horizonte, giro e lente pela distância dos pontos (f² = −da·db em volta do centro). 3 pontos: o centro
   * da lente é o ortocentro do triângulo e a inclinação sai do 3º ponto. */
  var R2G = 180 / Math.PI;
  function nrm(v) { var n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; }
  function cameraDosPontos(pts, D, focoAtual) {
    if (!pts || !pts.length) return null;
    var P = pts.map(function (p) { return { x: p.x * D.w, y: p.y * D.h }; }), a = P[0], b = P[1], c = P[2], cx = D.w / 2;
    var r = { cx: cx, py: a.y, f: focoAtual, incl: 0, giro: 0, dir: [0, 0, 1] };
    if (!b) { r.cx = a.x; return r; }
    r.giro = Math.atan2(b.y - a.y, b.x - a.x) * R2G; if (r.giro > 90) r.giro -= 180; if (r.giro < -90) r.giro += 180;
    if (c) {   // ortocentro: interseção das alturas por a e por b
      var abx = b.x - a.x, aby = b.y - a.y, bcx = c.x - b.x, bcy = c.y - b.y;
      /* (p − a)·(c − b) = 0 e (p − b)·(c − a) = 0 */
      var A1 = bcx, B1 = bcy, C1 = bcx * a.x + bcy * a.y, A2 = c.x - a.x, B2 = c.y - a.y, C2 = A2 * b.x + B2 * b.y, det = A1 * B2 - A2 * B1;
      if (Math.abs(det) > 1e-6) {
        var px = (C1 * B2 - C2 * B1) / det, py = (A1 * C2 - A2 * C1) / det, f2 = -((a.x - px) * (b.x - px) + (a.y - py) * (b.y - py));
        if (f2 > 1) {
          var f = Math.sqrt(f2), d1 = nrm([a.x - px, -(a.y - py), f]), d2 = nrm([b.x - px, -(b.y - py), f]);
          var up = nrm([d1[1] * d2[2] - d1[2] * d2[1], d1[2] * d2[0] - d1[0] * d2[2], d1[0] * d2[1] - d1[1] * d2[0]]);
          if (up[1] < 0) up = [-up[0], -up[1], -up[2]];
          return { cx: px, py: py, f: f, incl: Math.asin(Math.max(-1, Math.min(1, -up[2]))) * R2G, giro: Math.atan2(up[0], up[1]) * R2G, dir: d1, tres: true };
        }
      }
    }
    /* 2 pontos: o pé do centro no horizonte e a distância (com sinal) de cada ponto até ele */
    var L = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
    var t = ((cx - a.x) * ux + (D.h / 2 - a.y) * uy), fx = a.x + ux * t, fy = a.y + uy * t, da = -t, db = L - t;
    if (-da * db <= 1) { t = L / 2; fx = a.x + ux * t; fy = a.y + uy * t; da = -t; db = t; r.meio = true; }   // os dois do mesmo lado: a lente vai para o meio deles
    r.cx = fx; r.py = fy; r.f = Math.sqrt(-da * db); r.dir = nrm([da, 0, r.f]);
    return r;
  }
  function seguePontos(api, avisa) {
    var D = api.D(); if (!D) return false;
    var po = api.opcoes('persp', { pts: [] }), o = api.opcoes('perspObj', PADRAO);
    var r = cameraDosPontos(po.pts, D, Math.max(0.15, (+o.cam.foco || 100) / 100) * D.h);
    if (!r) { if (avisa) api.msg('Ponha os pontos de fuga em Perspectiva (pontos de fuga) primeiro.'); return false; }
    var c = o.cam; c.modo = 'normal';
    c.foco = Math.round(Math.max(15, Math.min(800, r.f / D.h * 100)) * 10) / 10;
    c.cx = Math.round(r.cx / D.w * 1000) / 10; c.hor = Math.round(r.py / D.h * 1000) / 10;
    c.incl = Math.round(Math.max(-80, Math.min(80, r.incl)) * 10) / 10; c.giro = Math.round(Math.max(-60, Math.min(60, r.giro)) * 10) / 10;
    /* direção da caixa: a do 1º ponto, levada da câmera para o mundo */
    var K = camDe(o, D), d = r.dir, ux = d[0] * K.cg - d[1] * K.sg, uy = d[0] * K.sg + d[1] * K.cg;
    var wv = [ux * K.R[0] + uy * K.U[0] + d[2] * K.F[0], ux * K.R[1] + uy * K.U[1] + d[2] * K.F[1], ux * K.R[2] + uy * K.U[2] + d[2] * K.F[2]];
    var yaw = po.pts.length === 1 ? 0 : Math.atan2(wv[2], wv[0]) * R2G;
    o.lista.forEach(function (bx) { if (bx.tipo === 'caixa' || bx.tipo === 'grade') { var k = Math.round(((+bx.yaw || 0) - (o._yawBase || 0)) / 90) * 90; bx.yaw = Math.round((yaw + k) * 10) / 10; } });
    o._yawBase = yaw; o.on = true;
    if (avisa) api.msg('Objetos 3D encaixados nos ' + po.pts.length + ' ponto(s) de fuga' + (r.meio ? ' (os dois pontos estão do mesmo lado: a lente foi para o meio deles).' : '.'));
    return true;
  }
  function segueAgora(api) { var o = api.opcoes('perspObj', PADRAO), po = api.opcoes('persp', { pts: [] }); return o.segue !== false && !!(po.pts && po.pts.length); }
  var ultPts = '';
  /* 29/12: confere a cada desenho (antes só de 250 em 250 ms, e os objetos chegavam depois das linhas). O relógio fica
   * só de reserva, para quando nada redesenha a tela. */
  function acompanha(api) {
    var o = api.opcoes('perspObj', PADRAO); if (o.segue === false) { ultPts = ''; return false; }   // ligado por padrão
    var k = JSON.stringify(api.opcoes('persp', { pts: [] }).pts || []) + api.D().w + 'x' + api.D().h;
    if (k === ultPts) return false; ultPts = k;
    return seguePontos(api, false);
  }
  setInterval(function () {
    var api = window.EizouExtras && window.EizouExtras.api; if (!api || !api.D || !api.D()) return;
    if (acompanha(api)) { api.desenha(); sinc(api); }
  }, 250);

  /* ---------- painel ---------- */
  var ui = {};
  function lista(api) {
    if (!ui.el) return; var o = api.opcoes('perspObj', PADRAO), L = ui.el.querySelector('.poLista');
    L.innerHTML = o.lista.length ? o.lista.map(function (b, i) {
      return '<div data-i="' + i + '" style="display:flex;align-items:center;gap:4px;padding:1px 2px;border-radius:4px;' + (i === o.sel ? 'background:rgba(127,127,127,.22)' : '') + '">' +
        '<input type="color" data-c="' + i + '" value="' + b.cor + '" style="width:18px;height:18px;padding:0;border:0;background:none">' +
        '<span data-s="' + i + '" style="flex:1;cursor:pointer">' + TIPOS[b.tipo] + ' ' + (i + 1) + '</span>' +
        (b.tipo === 'cilindro' ? '<label class="chk" title="Eixo no chão (cano, tronco caído) em vez de em pé"><input type="checkbox" data-dt="' + i + '"' + (b.deitado ? ' checked' : '') + '>deitado</label>' : '') +
        (b.tipo === 'caixa' || b.tipo === 'cilindro' ? '<label class="chk" title="Retas até os pontos de fuga"><input type="checkbox" data-g="' + i + '"' + (b.guias ? ' checked' : '') + '>fuga</label>' : '') +
        '<label class="chk" title="Mostrar"><input type="checkbox" data-o="' + i + '"' + (b.on !== false ? ' checked' : '') + '><svg viewBox="0 0 24 24" style="width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></label>' +
        '<button data-x="' + i + '" title="Apagar" style="padding:0 5px">✕</button></div>';
    }).join('') : '<div style="opacity:.7">Nenhum objeto. Use os botões acima ou o clique duplo no chão (em Ajustar).</div>';
    /* 28/12 (Lucas: subir/descer e tiltar cada objeto): controles do objeto escolhido */
    var b = o.lista[o.sel], box = ui.el.querySelector('.poSel');
    if (!box) { box = document.createElement('div'); box.className = 'poSel'; L.parentNode.insertBefore(box, L.nextSibling); }
    if (!b) { box.innerHTML = ''; return; }
    var lin = function (rot, k, min, max, passo, v, un) { return '<label title="' + rot + ' do objeto escolhido">' + rot + ' <input type="range" min="' + min + '" max="' + max + '" step="' + passo + '" data-ob="' + k + '" value="' + v + '"><span>' + (Math.round(v * 10) / 10) + un + '</span></label>'; };
    box.innerHTML = '<div style="font-size:11px;opacity:.75;margin-top:4px">' + TIPOS[b.tipo] + ' ' + (o.sel + 1) + ' (escolhido)</div>' +
      lin('Altura do chão', 'y', -5, 30, 0.1, +b.y || 0, ' m') + lin('Inclinar', 'ip', -90, 90, 1, +b.ip || 0, '°') + lin('Tombar', 'ir', -90, 90, 1, +b.ir || 0, '°') +
      '<div style="display:flex;gap:4px"><button data-ob0="1" title="Volta para o chão, sem inclinação">No chão, reto</button></div>';
  }
  function painel(el, api) {
    el.insertAdjacentHTML('beforeend',
      '<label class="chk" title="A câmera dos objetos usa os pontos de fuga da seção Perspectiva e acompanha quando eles mudam"><input type="checkbox" data-t="segue"> Usar os pontos de fuga da Perspectiva</label>' +
      '<div class="poPresets" style="display:flex;gap:4px;flex-wrap:wrap"><button data-p="1">1 ponto</button><button data-p="2">2 pontos</button><button data-p="3">3 pontos</button></div>' +
      '<label>Câmera <select data-k="modo"><option value="normal">normal</option><option value="olho">olho de peixe</option><option value="iso">isométrica</option></select></label>' +
      '<label title="Onde fica o horizonte na tela">Horizonte <input type="range" min="-20" max="120" data-k="hor"></label>' +
      '<label title="Lente: menor = grande angular (distorce mais); maior = teleobjetiva (quase sem fuga)">Lente <input type="range" min="25" max="400" data-k="foco"></label>' +
      '<label title="Olhar para baixo (+) ou para cima (−): faz o 3º ponto de fuga">Inclinação <input type="range" min="-70" max="70" data-k="incl"></label>' +
      '<label title="Câmera inclinada para o lado">Giro <input type="range" min="-45" max="45" data-k="giro"></label>' +
      '<label title="Altura da câmera em metros: baixa = visão de minhoca, alta = de pássaro">Altura <input type="range" min="1" max="300" data-k="alt10"><span data-v="alt"></span></label>' +
      '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px"><button data-n="caixa">＋ Caixa</button><button data-n="cilindro">＋ Cilindro</button><button data-n="circulo">＋ Círculo</button><button data-n="grade">＋ Grade</button><button data-n="pessoa">＋ Pessoa</button></div>' +
      '<div class="poLista" style="margin:4px 0;display:flex;flex-direction:column;gap:2px"></div>' +
      '<label class="chk"><input type="checkbox" data-t="on"> Mostrar</label> <label class="chk"><input type="checkbox" data-t="guias"> Retas de fuga</label>' +
      '<label>Força <input type="range" min="15" max="100" data-t="opac"></label>' +
      '<div style="margin-top:4px"><button data-a="editar">Ajustar objetos</button></div>');
    ui.el = el; sinc(api);
    el.addEventListener('input', function (e) {
      var t = e.target, o = api.opcoes('perspObj', PADRAO);
      if (t.dataset.k) { if (t.dataset.k === 'alt10') o.cam.alt = +t.value / 10; else o.cam[t.dataset.k] = t.type === 'range' ? +t.value : t.value; api.mudou(); return; }
      if (t.dataset.t === 'segue') { o.segue = t.checked; ultPts = ''; if (t.checked) seguePontos(api, true); api.mudou(); sinc(api); return; }
      if (t.dataset.t) { o[t.dataset.t] = t.type === 'checkbox' ? t.checked : +t.value; api.mudou(); return; }
      if (t.dataset.c != null) { var b = o.lista[+t.dataset.c]; if (b) { b.cor = t.value; api.desenha(); } }
      if (t.dataset.ob && o.lista[o.sel]) { o.lista[o.sel][t.dataset.ob] = +t.value; var sp = t.nextElementSibling; if (sp) sp.textContent = (Math.round(+t.value * 10) / 10) + (t.dataset.ob === 'y' ? ' m' : '°'); api.mudou(); }
    });
    el.addEventListener('change', function (e) {
      var t = e.target, o = api.opcoes('perspObj', PADRAO);
      if (t.dataset.g != null) { o.lista[+t.dataset.g].guias = t.checked; api.mudou(); }
      if (t.dataset.dt != null) { o.lista[+t.dataset.dt].deitado = t.checked; api.mudou(); }
      if (t.dataset.o != null) { o.lista[+t.dataset.o].on = t.checked; api.mudou(); }
      if (t.dataset.c != null) api.mudou();
    });
    el.addEventListener('click', function (e) {
      var t = e.target, o = api.opcoes('perspObj', PADRAO);
      if (t.dataset.p) preset(api, +t.dataset.p);
      if (t.dataset.n) adiciona(api, t.dataset.n);
      if (t.dataset.s != null) { o.sel = +t.dataset.s; api.mudou(); lista(api); }
      if (t.dataset.x != null) { o.lista.splice(+t.dataset.x, 1); o.sel = Math.min(o.sel, o.lista.length - 1); api.mudou(); lista(api); }
      if (t.dataset.a === 'editar') modoEditar(api, !editando);
      if (t.dataset.ob0 && o.lista[o.sel]) { var s0 = o.lista[o.sel]; s0.y = 0; s0.ip = 0; s0.ir = 0; api.mudou(); lista(api); }
    });
  }
  function sinc(api) {
    if (!ui.el) return; var o = api.opcoes('perspObj', PADRAO), c = o.cam;
    [].forEach.call(ui.el.querySelectorAll('[data-k]'), function (i) { i.value = i.dataset.k === 'alt10' ? Math.round((+c.alt || 1.6) * 10) : c[i.dataset.k]; i.disabled = c.modo === 'iso' && /incl|alt10|foco/.test(i.dataset.k); });
    [].forEach.call(ui.el.querySelectorAll('[data-t]'), function (i) { var v = o[i.dataset.t]; if (i.type === 'checkbox') i.checked = v !== false; else i.value = v; });
    /* seguindo os pontos: a câmera vem deles, então os ajustes dela ficam travados */
    [].forEach.call(ui.el.querySelectorAll('[data-k]'), function (i) { if (segueAgora(api) && /hor|foco|incl|giro|modo/.test(i.dataset.k)) i.disabled = true; });
    var pr = ui.el.querySelector('.poPresets'); if (pr) pr.style.display = segueAgora(api) ? 'none' : 'flex';
    var s = ui.el.querySelector('[data-v=alt]'); if (s) s.textContent = ' ' + (+c.alt || 1.6).toFixed(1) + ' m';
    lista(api);
  }
  document.addEventListener('keydown', function (e) { if (editando && e.key === 'Escape') { e.stopPropagation(); modoEditar(window.EizouExtras.api, false); } }, true);

  /* para o módulo "Detectar perspectiva" montar a câmera e a caixa */
  window.PerspObjetos = { adiciona: function (api, tipo) { adiciona(api, tipo); }, PADRAO: PADRAO, camDe: camDe, noPlano: noPlano, novo: novo, proj: proj, raio: raio, local: local, lista: function (api) { lista(api); } };

  window.EizouExtras.registra({
    id: 'perspObj', nome: 'Objetos de perspectiva', desc: 'Câmera (normal, olho de peixe, isométrica) com caixas, círculos, grades e pessoas — cada caixa com os próprios pontos de fuga',
    editar: function (on) { if (editando !== on) modoEditar(window.EizouExtras.api, on); },
    painel: painel, desenha: desenha, _sinc: function () { sinc(window.EizouExtras.api); },
    menu: function (add, api) {
      add('Perspectiva: pôr uma caixa', function () { adiciona(api, 'caixa'); });
      add('Perspectiva: pôr um cilindro', function () { adiciona(api, 'cilindro'); });
      add('Perspectiva: pôr um círculo no chão', function () { adiciona(api, 'circulo'); });
      add('Perspectiva: pôr uma pessoa (altura)', function () { adiciona(api, 'pessoa'); });
      add('Ajustar os objetos de perspectiva', function () { modoEditar(api, true); });
    },
    _t: { cameraDosPontos: cameraDosPontos, camDe: camDe, proj: proj, raio: raio, noPlano: noPlano, naVertical: naVertical, pontoFuga: pontoFuga, local: local, novo: novo, cabe: cabe, acompanha: acompanha, PADRAO: PADRAO }
  });
})();
