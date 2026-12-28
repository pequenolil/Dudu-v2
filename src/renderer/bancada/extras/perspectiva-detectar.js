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
  function achaPontos(segs, rnd) {
    var resto = segs.slice().sort(function (a, b) { return b.L - a.L; }), achados = [], TOL = 2 * Math.PI / 180;
    rnd = rnd || Math.random;
    for (var rodada = 0; rodada < 3 && resto.length >= 4; rodada++) {
      var top = resto.slice(0, 150), melhor = null;
      for (var it = 0; it < 1500; it++) {
        var a = top[(rnd() * top.length) | 0], b = top[(rnd() * top.length) | 0]; if (a === b) continue;
        var v = cruz(retaH(a), retaH(b)), nn = Math.hypot(v[0], v[1], v[2]); if (nn < 1e-12) continue; v = [v[0] / nn, v[1] / nn, v[2] / nn];
        var pont = 0; for (var i = 0; i < resto.length; i++) { var e = erroAng(resto[i], v); if (e < TOL) pont += resto[i].L * (1 - e / TOL); }
        if (!melhor || pont > melhor.pont) melhor = { v: v, pont: pont };
      }
      if (!melhor) break;
      var dentro = resto.filter(function (s) { return erroAng(s, melhor.v) < TOL * 1.5; });
      if (dentro.length < 3) break;
      /* refina: o ponto que melhor passa por todas as retas do grupo (mínimos quadrados) */
      var A = [0, 0, 0, 0, 0], ok = true;
      dentro.forEach(function (s) { var l = retaH(s), n = Math.hypot(l[0], l[1]), a1 = l[0] / n, b1 = l[1] / n, c1 = l[2] / n, wgt = s.L; A[0] += wgt * a1 * a1; A[1] += wgt * a1 * b1; A[2] += wgt * b1 * b1; A[3] += -wgt * a1 * c1; A[4] += -wgt * b1 * c1; });
      var dt = A[0] * A[2] - A[1] * A[1], vr = melhor.v;
      if (Math.abs(dt) > 1e-6 && Math.abs(melhor.v[2]) > 1e-6) { var X = (A[3] * A[2] - A[1] * A[4]) / dt, Y = (A[0] * A[4] - A[1] * A[3]) / dt; if (isFinite(X) && isFinite(Y)) vr = [X, Y, 1]; }
      else ok = !!ok;
      var vert = dentro.reduce(function (t, s) { return t + Math.abs(s.dy) * s.L; }, 0) / dentro.reduce(function (t, s) { return t + s.L; }, 0);
      achados.push({ v: vr, segs: dentro, peso: melhor.pont, vertical: vert });
      resto = resto.filter(function (s) { return dentro.indexOf(s) < 0; });
    }
    return achados;
  }

  /* ---------- 3. a câmera a partir dos pontos de fuga ---------- */
  function finito(p) { return Math.abs(p.v[2]) > 1e-9 ? { x: p.v[0] / p.v[2], y: p.v[1] / p.v[2] } : null; }
  function camera(pontos, w, h) {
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

  /* ---------- 4. aplicar nos Objetos de perspectiva ---------- */
  /* regiao: onde a imagem fica no papel/tela {x, y, w, h}; sem ela, encaixada no papel (contain) */
  function aplica(api, r, w, h, regiao) {
    var P = window.PerspObjetos; if (!P) { api.msg('Ligue o módulo Objetos de perspectiva (Layout › Módulos).'); return false; }
    var D = api.D(), o = api.opcoes('perspObj', P.PADRAO);
    if (!regiao) { var e0 = Math.min(D.w / w, D.h / h); regiao = { x: (D.w - w * e0) / 2, y: (D.h - h * e0) / 2, w: w * e0, h: h * e0 }; }
    var esc = regiao.w / w;
    o.on = true;
    o.cam.modo = 'normal';
    o.cam.foco = Math.round(Math.max(25, Math.min(400, r.f * esc / D.h * 100)));
    o.cam.hor = Math.round(Math.max(-20, Math.min(120, (regiao.y + (r.hor / 100) * h * esc) / D.h * 100)) * 10) / 10;
    o.cam.cx = Math.round((regiao.x + regiao.w / 2) / D.w * 1000) / 10;   // o centro da lente é o meio do pedaço analisado
    o.cam.incl = Math.round(Math.max(-70, Math.min(70, r.incl || 0)));
    o.cam.giro = Math.round(Math.max(-45, Math.min(45, r.giro || 0)));
    /* direção da caixa: a reta do 1º ponto de fuga, levada da câmera para o mundo */
    var K = P.camDe(o, D), d = r.dirA || [1, 0, 1];
    var cg = K.cg, sg = K.sg, ux = d[0] * cg - d[1] * sg, uy = d[0] * sg + d[1] * cg;
    var wv = [ux * K.R[0] + uy * K.U[0] + d[2] * K.F[0], ux * K.R[1] + uy * K.U[1] + d[2] * K.F[1], ux * K.R[2] + uy * K.U[2] + d[2] * K.F[2]];
    var yaw = Math.atan2(wv[2], wv[0]) * 180 / Math.PI;
    /* 28/12 (teste do Lucas: a caixa saía minúscula, lá no horizonte): a caixa vai no meio do pedaço analisado, num
     * tamanho que ocupa ~1/3 da altura dele. Se o chão aparece ali, ela fica apoiada no chão; se não (câmera olhando
     * para cima), fica no ar, no meio da imagem. */
    var cx = P.novo('caixa', 0, 6, o.lista.length); cx.yaw = Math.round(yaw); cx.guias = true;
    var ry = P.raio(K, regiao.x + regiao.w / 2, regiao.y + regiao.h * 0.62), dn = Math.hypot(ry.d[0], ry.d[1], ry.d[2]) || 1, dd = [ry.d[0] / dn, ry.d[1] / dn, ry.d[2] / dn];
    var alvo = regiao.h * 0.35, dist = Math.max(1, Math.min(300, K.f * 2 / alvo)), tg = dd[1] < -1e-4 ? -ry.o[1] / dd[1] : Infinity, s;
    if (tg < dist * 2) { s = Math.max(0.2, Math.min(60, alvo * tg / K.f)); cx.X = ry.o[0] + dd[0] * tg; cx.Z = ry.o[2] + dd[2] * tg; cx.y = 0; }
    else { s = 2; cx.X = ry.o[0] + dd[0] * dist; cx.Z = ry.o[2] + dd[2] * dist; cx.y = Math.round((ry.o[1] + dd[1] * dist - s / 2) * 100) / 100; }
    cx.w = cx.d = cx.h = Math.round(s * 100) / 100;
    o.lista.push(cx); o.sel = o.lista.length - 1;
    api.mudou(); if (P.lista) P.lista(api);
    return true;
  }

  /* ---------- fonte da imagem ---------- */
  function fonte(api) {
    var G = window.RefGif;
    if (G && G.visivel && G.visivel()) { var a = G.atual(), it = a && a.it; if (it && it.quadros && it.quadros.length) return { img: it.quadros[Math.min(it.quadros.length - 1, a.pos | 0)], nome: 'a referência (GIF ref)' }; }
    var E = window.EizouAPI, D = api.D();
    if (E && E.compoe && D) { var cv = document.createElement('canvas'); cv.width = D.w; cv.height = D.h; E.compoe(E.Q(), cv, true); return { img: cv, nome: 'o desenho deste quadro' }; }
    return null;
  }
  function detectaImagem(api, img, nome, regiao) {
    var W = img.width, H = img.height, e = Math.min(1, LADO / Math.max(W, H)), w = Math.max(16, Math.round(W * e)), h = Math.max(16, Math.round(H * e));
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
    var r = analisa(g.getImageData(0, 0, w, h), w, h);
    if (!r.cam) { api.msg('Não achei retas que se encontram em ' + nome + ' (' + r.segs + ' retas). Funciona melhor com prédios, móveis, ruas, quartos.'); return; }
    if (aplica(api, r.cam, w, h, regiao)) api.msg('Perspectiva de ' + nome + ': ' + (r.cam.tres ? '3 pontos' : r.cam.um ? '1 ponto' : '2 pontos') + ' (' + r.segs + ' retas). Pus a câmera e uma caixa alinhada; ajuste em Objetos de perspectiva.');
  }
  function detecta(api) {
    if (window.reguasApi && window.reguasApi.capturaTela) { escolheArea(api); return; }
    var f = fonte(api);
    if (!f) { api.msg('Abra uma imagem no GIF ref (ou desenhe no quadro) para detectar a perspectiva.'); return; }
    detectaImagem(api, f.img, f.nome);
  }

  /* ---------- nas réguas por cima da tela: arrastar um retângulo em volta do desenho ---------- */
  var area = null, escolhendo = false;
  function fimArea(api) { escolhendo = false; area = null; api.tampa(null); if (window.EizouExtras.paraEdicao) window.EizouExtras.paraEdicao(); api.desenha(); }
  function escolheArea(api) {
    escolhendo = true; area = null;
    api.msg('Arraste um retângulo em volta do desenho (só a tela de desenho, sem os painéis). Esc cancela; um clique usa a tela inteira.');
    api.tampa(function (t, p) {
      if (t === 'down') area = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      else if (t === 'move' && area) { area.x1 = p.x; area.y1 = p.y; api.desenha(); }
      else if (t === 'up' && area) {
        var D = api.D(), r = { x: Math.min(area.x0, area.x1), y: Math.min(area.y0, area.y1), w: Math.abs(area.x1 - area.x0), h: Math.abs(area.y1 - area.y0) };
        if (r.w < 40 || r.h < 40) r = { x: 0, y: 0, w: D.w, h: D.h };
        fimArea(api); tiraFoto(api, r);
      }
    }, 'crosshair');
  }
  function tiraFoto(api, r) {
    api.msg('Olhando a tela…');
    window.reguasApi.capturaTela(r).then(function (res) {
      if (!res || !res.ok) { api.msg((res && res.msg) || 'Não consegui tirar a foto da tela.'); return; }
      var im = new Image();
      im.onload = function () { detectaImagem(api, im, 'a tela', r); };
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
  function analisa(img, w, h, rnd) {
    var segs = segmentos(cinza(img, w, h), w, h), pontos = achaPontos(segs, rnd);
    return { segs: segs.length, pontos: pontos, cam: camera(pontos, w, h) };
  }

  window.PerspDetectar = { detecta: function () { detecta(window.EizouExtras.api); } };
  window.EizouExtras.registra({
    id: 'perspDetecta', nome: 'Detectar perspectiva', desc: 'Acha o horizonte e os pontos de fuga de uma foto de referência ou do desenho e monta a câmera',
    painel: function (el, api) {
      var tela = !!(window.reguasApi && window.reguasApi.capturaTela);
      el.insertAdjacentHTML('beforeend', '<div style="opacity:.8;margin-bottom:4px">' + (tela ? 'Arraste um retângulo em volta do desenho no Clip Studio (ou outro programa) e eu acho os pontos de fuga.' : 'Usa a imagem aberta no GIF ref; sem ela, o desenho do quadro atual.') + '</div><button data-a="det">' + (tela ? 'Detectar perspectiva da tela' : 'Detectar perspectiva') + '</button>');
      el.addEventListener('click', function (e) { if (e.target.dataset.a === 'det') detecta(api); });
    },
    desenha: desenhaArea,
    menu: function (add, api) { add('Detectar a perspectiva da imagem', function () { detecta(api); }); },
    _t: { segmentos: segmentos, cinza: cinza, achaPontos: achaPontos, camera: camera, analisa: analisa, aplica: aplica, detectaImagem: detectaImagem }
  });
})();
