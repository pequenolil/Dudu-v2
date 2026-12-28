/* Extras do Eizou › Guias de perspectiva, 28/12.
 * 1, 2 ou 3 pontos de fuga com as linhas saindo deles, a linha do horizonte e uma grade de chão (para o pé do
 * personagem não "flutuar", dica dos manuais de layout). Pontos: botão "Mover pontos" e arrastar; clique duplo põe
 * um ponto novo (até 3); botão direito num ponto tira. Guarda em D.extras.persp. Só desenha por cima (ainda não
 * encaixa o traço nas linhas). */
(function () {
  'use strict';
  if (!window.EizouExtras) return;
  var PADRAO = { on: true, pts: [], linhas: 24, chao: false, cor: '#8a4fd1', opac: 45 };
  var editando = false, arrI = -1;

  function horizonte(o, D) { return o.pts.length ? o.pts[0].y * D.h : D.h / 2; }
  function desenha(tx, api, z, tocando) {
    if (tocando) return;
    var o = api.opcoes('persp', PADRAO); if (!o.on || !o.pts.length) return;
    var D = api.D(), lw = 1 / z, R = Math.hypot(D.w, D.h) * 3;
    tx.save(); tx.beginPath(); tx.rect(0, 0, D.w, D.h); if (!editando) tx.clip();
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
  function perto(o, D, p, z) { var lim = 14 / z; for (var i = 0; i < o.pts.length; i++) if (Math.hypot(o.pts[i].x * D.w - p.x, o.pts[i].y * D.h - p.y) < lim) return i; return -1; }
  function toque(tipo, p, ev, api) {
    var o = api.opcoes('persp', PADRAO), D = api.D(), z = api.V().z;
    if (tipo === 'down') arrI = perto(o, D, p, z);
    else if (tipo === 'move' && arrI >= 0) {
      var q = o.pts[arrI]; q.x = p.x / D.w; q.y = p.y / D.h;
      /* Shift: o ponto fica na mesma altura do 1º (horizonte reto) */
      if (ev.shiftKey && arrI > 0) q.y = o.pts[0].y;
      if (ev.shiftKey && arrI === 0) o.pts.slice(1, 2).forEach(function (r) { r.y = q.y; });
      api.mudou();
    } else if (tipo === 'up') arrI = -1;
    else if (tipo === 'dbl') { if (perto(o, D, p, z) < 0 && o.pts.length < 3) { o.pts.push({ x: p.x / D.w, y: p.y / D.h }); api.mudou(); } }
    else if (tipo === 'ctx') { var i = perto(o, D, p, z); if (i >= 0) { o.pts.splice(i, 1); api.mudou(); } }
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
    if (on) api.msg('Arraste os pontos (Shift deixa na altura do horizonte). Clique duplo põe um ponto; botão direito tira. Esc termina.');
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

  window.EizouExtras.registra({
    id: 'persp', nome: 'Perspectiva', desc: 'Pontos de fuga (1, 2 ou 3), horizonte e grade de chão',
    editar: function (on) { if (editando !== on) modoEditar(window.EizouExtras.api, on); },
    painel: painel, desenha: desenha, _sinc: function () { sinc(window.EizouExtras.api); },
    menu: function (add, api) {
      add('Perspectiva: 1 ponto', function () { preset(api, 1); });
      add('Perspectiva: 2 pontos', function () { preset(api, 2); });
      add('Perspectiva: 3 pontos', function () { preset(api, 3); });
      add('Mover os pontos de fuga', function () { var o = api.opcoes('persp', PADRAO); if (!o.pts.length) preset(api, 1); modoEditar(api, true); });
    }
  });
})();
