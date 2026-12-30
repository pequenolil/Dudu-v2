/* Extras do Eizou › Guias de perspectiva, 28/12.
 * 1, 2 ou 3 pontos de fuga com as linhas saindo deles, a linha do horizonte e uma grade de chão (para o pé do
 * personagem não "flutuar", dica dos manuais de layout). Pontos: botão "Mover pontos" e arrastar; clique duplo põe
 * um ponto novo (até 3); botão direito num ponto tira. Guarda em D.extras.persp. Só desenha por cima (ainda não
 * encaixa o traço nas linhas). */
(function () {
  'use strict';
  if (!window.EizouExtras) return;
  var PADRAO = { on: true, pts: [], linhas: 24, chao: false, cor: '#8a4fd1', opac: 45 };
  var editando = false, arrI = -1, puxa = null;

  /* 29/12 (Lucas: "se o ponto está fora da tela eu não consigo mexer nele"): cada ponto de fuga que não aparece ganha uma
   * alça na borda, na direção dele. Arrastar a alça move o ponto de verdade, multiplicado pela distância; dá para puxar
   * várias vezes para levar mais longe. As contas são em pixels da janela, então valem com zoom, giro e no overlay. */
  function mapa(api) {   // papel <-> janela: usa a câmera viva da folha (zoom, arrasto, giro e espelho)
    var v = api.vista && api.vista(); if (!v) return null;
    var q = v.area; if (!q || !(q.width > 80 && q.height > 80)) return null;
    return { q: q,
      papel: function (x, y) { if (x && typeof x === 'object') { y = x.y; x = x.x; } return v.paraPapel(x, y); },
      janela: function (x, y) { if (x && typeof x === 'object') { y = x.y; x = x.x; } return v.paraTela(x, y); } };
  }
  function alcaDe(m, pt, painel) {   // pt e retorno em pixels da janela; null = o ponto já aparece
    var q = m.q, M = 34, sob = function (x, y, f) { return painel && x > painel.left - f && x < painel.right + f && y > painel.top - f && y < painel.bottom + f; };
    var dentro = pt.x > q.left + 6 && pt.x < q.right - 6 && pt.y > q.top + 6 && pt.y < q.bottom - 6;
    if (dentro && !sob(pt.x, pt.y, 0)) return null;
    var cx = q.left + q.width / 2, cy = q.top + q.height / 2, dx = pt.x - cx, dy = pt.y - cy, d = Math.hypot(dx, dy); if (d < 1) return null;
    var t = Math.min(1, (q.width / 2 - M) / (Math.abs(dx) || 1e-9), (q.height / 2 - M) / (Math.abs(dy) || 1e-9));
    for (var i = 0; i < 60 && sob(cx + dx * t, cy + dy * t, 18); i++) t *= 0.95;   // não deixa a alça embaixo do painel Layout
    return { x: cx + dx * t, y: cy + dy * t, k: 1 / t, ux: dx / d, uy: dy / d };
  }
  function alcas(o, D, api) {
    var m = mapa(api); if (!m) return [];
    var pn = document.getElementById('extPainel'), pr = pn && pn.style.display !== 'none' && pn.getBoundingClientRect ? pn.getBoundingClientRect() : null;
    return o.pts.map(function (p) {
      var a = alcaDe(m, m.janela({ x: p.x * D.w, y: p.y * D.h }), pr); if (!a) return null;
      var c = m.papel(a.x, a.y), b = m.papel(a.x + a.ux * 10, a.y + a.uy * 10); return { x: c.x, y: c.y, k: a.k, ux: (b.x - c.x) / 10, uy: (b.y - c.y) / 10 };   // u = 1 pixel da tela na direção do ponto
    });
  }

  function horizonte(o, D) { return o.pts.length ? o.pts[0].y * D.h : D.h / 2; }
  function desenha(tx, api, z, tocando) {
    if (tocando) return;
    var o = api.opcoes('persp', PADRAO); if (!o.on || !o.pts.length) return;
    var D = api.D(), lw = 1 / z, R = Math.hypot(D.w, D.h) * 3;
    /* 30/12: no overlay as réguas podem ter transformação T; o corte em D.w×D.h cortaria no lugar errado */
    tx.save(); tx.beginPath(); tx.rect(0, 0, D.w, D.h); if (!editando && !window.EizouOverlay) tx.clip();
    tx.strokeStyle = o.cor; tx.lineWidth = lw; tx.globalAlpha = (o.opac || 45) / 100;
    var P = o.pts.map(function (p) { return { x: p.x * D.w, y: p.y * D.h }; });
    /* horizonte: pelos dois primeiros pontos (ou reto, com um só) */
    var hy = horizonte(o, D);
    tx.beginPath();
    if (P.length >= 2) { var dx = P[1].x - P[0].x, dy = P[1].y - P[0].y, k = R / (Math.hypot(dx, dy) || 1); tx.moveTo(P[0].x - dx * k, P[0].y - dy * k); tx.lineTo(P[0].x + dx * k, P[0].y + dy * k); }
    else { tx.moveTo(-R, hy); tx.lineTo(R, hy); }
    tx.lineWidth = 2 * lw; tx.stroke(); tx.lineWidth = lw;
    /* linhas de cada ponto */
    var n = Math.max(6, Math.min(72, o.linhas | 0));
    P.forEach(function (p, i) {
      tx.beginPath();
      for (var a = 0; a < n; a++) { var ang = a / n * Math.PI * 2; tx.moveTo(p.x, p.y); tx.lineTo(p.x + Math.cos(ang) * R, p.y + Math.sin(ang) * R); }
      tx.globalAlpha = (o.opac || 45) / 100 * (i === 2 ? 0.7 : 1); tx.stroke();
    });
    /* grade de chão (com o 1º ponto): raias até a borda de baixo e travessas que se apertam perto do horizonte */
    if (o.chao && P.length) {
      var p0 = P[0], base = D.h; tx.globalAlpha = (o.opac || 45) / 100; tx.beginPath();
      for (var i = -12; i <= 12; i++) { var bx = D.w / 2 + i * D.w / 8; tx.moveTo(p0.x, p0.y); tx.lineTo(p0.x + (bx - p0.x) * 3, p0.y + (base - p0.y) * 3); }
      for (var j = 0; j < 14; j++) { var y = p0.y + (base - p0.y) * 1 / (1 + 0.45 * (13 - j)) * 1.0; if (y > p0.y + 1) { tx.moveTo(-R, y); tx.lineTo(R, y); } }
      tx.stroke();
    }
    tx.restore();
    /* os pontos (marcados mesmo fora do papel) */
    tx.globalAlpha = 1;
    P.forEach(function (p, i) {
      var r = (editando ? 9 : 5) / z;
      tx.fillStyle = '#fff'; tx.strokeStyle = o.cor; tx.lineWidth = 2 * lw; tx.beginPath(); tx.arc(p.x, p.y, r, 0, Math.PI * 2); tx.fill(); tx.stroke();
      if (editando) { tx.fillStyle = o.cor; tx.font = '700 ' + (10 / z) + 'px "Segoe UI",sans-serif'; tx.textAlign = 'center'; tx.textBaseline = 'middle'; tx.fillText(String(i + 1), p.x, p.y + 0.5 / z); }
    });
    alcas(o, D, api).forEach(function (h, i) {
      if (!h) return;
      var ux = h.ux, uy = h.uy, vx = -uy, vy = ux;
      if (!editando) {   // 30/12: fora do ajustar, a alça de borda fica discreta e já dá para arrastar direto
        tx.save(); tx.globalAlpha = 0.72; tx.fillStyle = o.cor; tx.strokeStyle = '#fff'; tx.lineWidth = 1.5 * lw;
        tx.beginPath(); tx.moveTo(h.x + ux * 17, h.y + uy * 17); tx.lineTo(h.x + ux * 7 + vx * 6, h.y + uy * 7 + vy * 6); tx.lineTo(h.x + ux * 7 - vx * 6, h.y + uy * 7 - vy * 6); tx.closePath(); tx.fill(); tx.stroke();
        tx.beginPath(); tx.arc(h.x, h.y, 9 / z, 0, Math.PI * 2); tx.fill(); tx.stroke(); tx.restore(); return;
      }
      tx.fillStyle = o.cor; tx.strokeStyle = '#fff'; tx.lineWidth = 2 * lw;
      tx.beginPath(); tx.moveTo(h.x + ux * 24, h.y + uy * 24); tx.lineTo(h.x + ux * 10 + vx * 9, h.y + uy * 10 + vy * 9); tx.lineTo(h.x + ux * 10 - vx * 9, h.y + uy * 10 - vy * 9); tx.closePath(); tx.fill(); tx.stroke();   // seta para o ponto
      tx.beginPath(); tx.arc(h.x, h.y, 13 / z, 0, Math.PI * 2); tx.fill(); tx.stroke();
      tx.fillStyle = '#fff'; tx.font = '700 ' + (12 / z) + 'px "Segoe UI",sans-serif'; tx.textAlign = 'center'; tx.textBaseline = 'middle'; tx.fillText(String(i + 1), h.x, h.y + 0.5 / z);
    });
  }

  /* controles por número (28/12): horizonte, abertura (distância dos pontos 1-2 ao centro = quanto distorce),
   * vertical (3º ponto) e giro do horizonte. Coordenadas em fração do papel, com proporção corrigida no giro. */
  function geoDe(o, D) {
    var P = o.pts, ar = D.w / D.h, g = { hor: 42, abre: 75, vert: 220, giro: 0 };
    if (!P.length) return g;
    if (P.length === 1) { g.hor = Math.round(P[0].y * 100); return g; }
    var cx = (P[0].x + P[1].x) / 2, cy = (P[0].y + P[1].y) / 2, dx = (P[1].x - P[0].x) * ar, dy = P[1].y - P[0].y;
    g.hor = Math.round(cy * 100); g.abre = Math.round(Math.hypot(dx, dy) / 2 / ar * 100); g.giro = Math.round(Math.atan2(dy, dx) * 180 / Math.PI);
    if (P[2]) g.vert = Math.round(Math.hypot((P[2].x - cx) * ar, P[2].y - cy) * 100);
    return g;
  }
  function geometria(api, qual, v) {
    var o = api.opcoes('persp', PADRAO), D = api.D(), ar = D.w / D.h, g = geoDe(o, D); g[qual] = v;
    if (o.pts.length === 1) { o.pts[0].y = g.hor / 100; api.mudou(); return; }
    if (o.pts.length < 2) return;
    var a = g.giro * Math.PI / 180, r = g.abre / 100, cx = 0.5, cy = g.hor / 100;
    var ux = Math.cos(a) * r, uy = Math.sin(a) * r * ar;
    o.pts[0].x = cx - ux; o.pts[0].y = cy - uy; o.pts[1].x = cx + ux; o.pts[1].y = cy + uy;
    if (o.pts[2]) { var vr = g.vert / 100; o.pts[2].x = cx - Math.sin(a) * vr / ar; o.pts[2].y = cy + Math.cos(a) * vr; }
    api.mudou();
  }
  function pertoAlca(o, D, p, z, api) { var L = alcas(o, D, api); for (var i = 0; i < L.length; i++) if (L[i] && Math.hypot(L[i].x - p.x, L[i].y - p.y) < 20 / z) return { i: i, k: L[i].k, p0: p, x0: o.pts[i].x * D.w, y0: o.pts[i].y * D.h }; return null; }
  function perto(o, D, p, z) { var lim = 14 / z; for (var i = 0; i < o.pts.length; i++) if (Math.hypot(o.pts[i].x * D.w - p.x, o.pts[i].y * D.h - p.y) < lim) return i; return -1; }
  function arrastaPonto(o, D, d, p, ev, api) {
    var q = o.pts[d.i]; if (!q) return;
    if (d.puxa) { q.x = (d.puxa.x0 + (p.x - d.puxa.p0.x) * d.puxa.k) / D.w; q.y = (d.puxa.y0 + (p.y - d.puxa.p0.y) * d.puxa.k) / D.h; }
    else { q.x = p.x / D.w; q.y = p.y / D.h; }
    /* Shift: o ponto fica na mesma altura do 1º (horizonte reto) */
    if (ev.shiftKey && d.i > 0) q.y = o.pts[0].y;
    if (ev.shiftKey && d.i === 0) o.pts.slice(1, 2).forEach(function (r) { r.y = q.y; });
    api.mudou();
  }
  function alvoDireto(o, D, p, z, api) {
    var a = pertoAlca(o, D, p, z, api); if (a) return { i: a.i, puxa: a };
    var i = perto(o, D, p, z); return i >= 0 ? { i: i, puxa: null } : null;
  }
  var arrDireto = null;
  /* 30/12: arrastar ponto/alça direto no Eizou e no overlay, sem abrir "Mover pontos". Só pega o clique em cima de
   * uma alça; fora dela devolve false e o Eizou desenha normalmente. O modo ajustar continua usando toque(). */
  function ponteiro(tipo, p, ev, api) {
    if (editando) return false;
    var o = api.opcoes('persp', PADRAO); if (!o.on || !o.pts.length) { arrDireto = null; return false; }
    var D = api.D(), v = api.vista && api.vista(), z = (v && v.z) || api.V().z;
    if (tipo === 'hover') return !!(arrDireto || alvoDireto(o, D, p, z, api));
    if (tipo === 'down') {
      if (ev.button !== 0) return false;
      var a = alvoDireto(o, D, p, z, api); if (!a) return false;
      arrDireto = { i: a.i, puxa: a.puxa }; return true;
    }
    if (!arrDireto) return false;
    if (tipo === 'move') { arrastaPonto(o, D, arrDireto, p, ev, api); return true; }
    if (tipo === 'up') { arrDireto = null; api.desenha(); return true; }
    return false;
  }
  function toque(tipo, p, ev, api) {
    var o = api.opcoes('persp', PADRAO), D = api.D(), v = api.vista && api.vista(), z = (v && v.z) || api.V().z;
    if (tipo === 'down') { puxa = pertoAlca(o, D, p, z, api); arrI = puxa ? puxa.i : perto(o, D, p, z); }
    else if (tipo === 'move' && arrI >= 0) arrastaPonto(o, D, { i: arrI, puxa: puxa }, p, ev, api);
    else if (tipo === 'up') { arrI = -1; puxa = null; api.desenha(); }
    else if (tipo === 'dbl') { if (perto(o, D, p, z) < 0 && !pertoAlca(o, D, p, z, api) && o.pts.length < 3) { o.pts.push({ x: p.x / D.w, y: p.y / D.h }); api.mudou(); } }
    else if (tipo === 'ctx') { var al = pertoAlca(o, D, p, z, api), i = al ? al.i : perto(o, D, p, z); if (i >= 0) { o.pts.splice(i, 1); api.mudou(); } }
  }
  function preset(api, n) {
    var o = api.opcoes('persp', PADRAO); o.on = true;
    o.pts = n === 1 ? [{ x: 0.5, y: 0.42 }] : n === 2 ? [{ x: -0.25, y: 0.42 }, { x: 1.25, y: 0.42 }] : [{ x: -0.25, y: 0.38 }, { x: 1.25, y: 0.38 }, { x: 0.5, y: 2.2 }];
    api.mudou(); api.msg(n + (n === 1 ? ' ponto' : ' pontos') + ' de fuga. “Mover pontos” para arrastar (eles podem ficar fora do papel).');
  }
  function modoEditar(api, on) {
    editando = on;
    if (ui.el) { var b = ui.el.querySelector('[data-a=editar]'); if (b) { b.textContent = on ? 'Pronto (Esc)' : 'Mover pontos'; b.classList.toggle('on', on); } }
    api.tampa(on ? function (t, p, ev) { toque(t, p, ev, api); } : null, 'crosshair');
    if (on) api.msg('Arraste os pontos (Shift deixa na altura do horizonte). Ponto fora da tela: arraste a alça com seta na borda. Clique duplo põe um ponto; botão direito tira. Esc termina.');
    api.mudou();
  }

  var ui = {};
  function painel(el, api) {
    el.insertAdjacentHTML('beforeend',
      '<div style="display:flex;gap:4px;flex-wrap:wrap"><button data-p="1">1 ponto</button><button data-p="2">2 pontos</button><button data-p="3">3 pontos</button><button data-a="limpa" title="Tirar os pontos">Tirar</button></div>' +
      '<label class="chk"><input type="checkbox" data-k="on"> Mostrar</label> <label class="chk"><input type="checkbox" data-k="chao"> Grade de chão</label>' +
      '<label title="Altura da linha do horizonte (onde ficam os pontos 1 e 2)">Horizonte <input type="range" min="-50" max="150" data-g="hor"></label>' +
      '<label title="Quanto os pontos 1 e 2 ficam longe do centro: perto = perspectiva forte (distorce mais), longe = suave">Abertura <input type="range" min="5" max="400" data-g="abre"></label>' +
      '<label title="3º ponto (vertical): perto = prédio bem distorcido, longe = quase reto">Vertical <input type="range" min="60" max="800" data-g="vert"></label>' +
      '<label title="Gira o horizonte (câmera inclinada)">Giro <input type="range" min="-45" max="45" data-g="giro"></label>' +
      '<label>Linhas <input type="range" min="8" max="72" step="4" data-k="linhas"><span data-v="linhas"></span></label>' +
      '<label>Cor <input type="color" data-k="cor"> <input type="range" min="15" max="100" data-k="opac"></label>' +
      '<div style="margin-top:4px"><button data-a="editar">Mover pontos</button></div>');
    ui.el = el; sinc(api);
    el.addEventListener('input', function (e) {
      if (e.target.dataset.g) { geometria(api, e.target.dataset.g, +e.target.value); return; }
      var k = e.target.dataset.k; if (!k) return; var o = api.opcoes('persp', PADRAO);
      o[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value;
      api.mudou();
    });
    el.addEventListener('click', function (e) {
      var t = e.target, o = api.opcoes('persp', PADRAO);
      if (t.dataset.p) preset(api, +t.dataset.p);
      if (t.dataset.a === 'limpa') { o.pts = []; api.mudou(); }
      if (t.dataset.a === 'editar') { if (!o.pts.length) preset(api, 1); modoEditar(api, !editando); }
    });
  }
  function sinc(api) {
    if (!ui.el) return; var o = api.opcoes('persp', PADRAO), g = geoDe(o, api.D());
    [].forEach.call(ui.el.querySelectorAll('[data-g]'), function (i) { i.value = g[i.dataset.g]; i.disabled = (i.dataset.g === 'abre' || i.dataset.g === 'giro') ? o.pts.length < 2 : i.dataset.g === 'vert' ? o.pts.length < 3 : !o.pts.length; });
    [].forEach.call(ui.el.querySelectorAll('[data-k]'), function (i) { var v = o[i.dataset.k]; if (i.type === 'checkbox') i.checked = !!v; else i.value = v; });
    [].forEach.call(ui.el.querySelectorAll('[data-v]'), function (s) { s.textContent = o[s.dataset.v]; });
  }
  document.addEventListener('keydown', function (e) { if (editando && e.key === 'Escape') { e.stopPropagation(); modoEditar(window.EizouExtras.api, false); } }, true);

  window.PerspGuias = { proximo: function (api) {
    var o = api.opcoes('persp', PADRAO), n = (o.pts || []).length, prox = n >= 3 ? 1 : n + 1;
    preset(api, prox); return prox;
  } };
  window.EizouExtras.registra({
    _t: { alcaDe: alcaDe, mapa: mapa, alcas: alcas, pertoAlca: pertoAlca, perto: perto, ponteiro: ponteiro }, id: 'persp', nome: 'Perspectiva', desc: 'Pontos de fuga (1, 2 ou 3), horizonte e grade de chão',
    editar: function (on) { if (editando !== on) modoEditar(window.EizouExtras.api, on); },
    painel: painel, desenha: desenha, ponteiro: ponteiro, _sinc: function () { sinc(window.EizouExtras.api); },
    menu: function (add, api) {
      add('Perspectiva: 1 ponto', function () { preset(api, 1); });
      add('Perspectiva: 2 pontos', function () { preset(api, 2); });
      add('Perspectiva: 3 pontos', function () { preset(api, 3); });
      add('Mover os pontos de fuga', function () { var o = api.opcoes('persp', PADRAO); if (!o.pts.length) preset(api, 1); modoEditar(api, true); });
    }
  });
})();
