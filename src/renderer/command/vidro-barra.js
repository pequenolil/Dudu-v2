/* Vidro Líquido da barra (30/12): a parte que desenha. Recebe a foto da tela (main/features/vidro-barra.js), põe na camada
 * .gl no lugar certo e passa pela lente (#lq-lente). Também escolhe letra clara ou escura pelo que está atrás.
 * Sem foto (jogo, Windows antigo, ou enquanto ela não chega), o estilo fica no vidro simples do estilos.css. */
(function (g) {
  'use strict';
  var FOLGA = 24, CURVA = 26, FORCA = 76;   // sobra em volta (para a borda ter o que puxar), largura da curva e força da lente, em px

  /* mapa da lente: no meio nada muda; perto da borda a imagem é puxada para dentro. w×h da barra, r do canto, e = 1/escala */
  function mapa(w, h, r, e) {
    var W = Math.round((w + 2 * FOLGA) / e), H = Math.round((h + 2 * FOLGA) / e), d = new Uint8ClampedArray(W * H * 4);
    r = Math.min(r, h / 2, w / 2);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var px = (x + .5) * e - FOLGA - w / 2, py = (y + .5) * e - FOLGA - h / 2;
      var qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r), ax = Math.max(qx, 0), ay = Math.max(qy, 0), l = Math.sqrt(ax * ax + ay * ay);
      var dist = r - l - Math.min(Math.max(qx, qy), 0), nx = 0, ny = 0;
      if (l > 0) { nx = ax / l * (px < 0 ? -1 : 1); ny = ay / l * (py < 0 ? -1 : 1); }
      else if (qx > qy) nx = px < 0 ? -1 : 1; else ny = py < 0 ? -1 : 1;
      var t = Math.max(0, 1 - Math.max(0, dist) / CURVA), f = t * t * t * 120, k = (y * W + x) * 4;
      d[k] = 128 - nx * f; d[k + 1] = 128 - ny * f; d[k + 2] = 128; d[k + 3] = 255;
    }
    return { d: d, w: W, h: H };
  }
  /* claridade média (0 a 1) de um pedaço da miniatura em cinza */
  function claridade(m, x0, y0, x1, y1) {
    var s = 0, n = 0;
    x0 = Math.max(0, Math.min(m.w - 1, Math.floor(x0))); y0 = Math.max(0, Math.min(m.h - 1, Math.floor(y0)));
    x1 = Math.max(x0 + 1, Math.min(m.w, Math.ceil(x1))); y1 = Math.max(y0 + 1, Math.min(m.h, Math.ceil(y1)));
    for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) { s += m.l[y * m.w + x]; n++; }
    return s / n;
  }
  /* 1 = fundo escuro (letra clara). A folga entre .45 e .55 evita a letra ficar piscando ao arrastar */
  function tom(l, antes) { return antes === 1 ? (l > .55 ? 0 : 1) : antes === 0 ? (l < .45 ? 1 : 0) : (l < .5 ? 1 : 0); }
  g.VidroBarra = { mapa: mapa, claridade: claridade, tom: tom };

  var doc = g.document;
  if (!doc || !doc.getElementById || !g.api || !g.api.vidroBarra) return;
  var R = doc.documentElement, pill = doc.getElementById('pill'), gl = pill && pill.querySelector('.gl'), wrap = doc.getElementById('wrap');
  if (!gl) return;
  var foto = null, jan = null, mini = null, dk = null, medida = '', vez = 0;
  var usa = function () { return R.getAttribute('data-sty') === 'liquido'; };
  var NS = 'http://www.w3.org/2000/svg';
  var svg = doc.createElementNS(NS, 'svg');
  svg.setAttribute('width', 0); svg.setAttribute('height', 0); svg.setAttribute('aria-hidden', 'true'); svg.style.position = 'absolute';
  svg.innerHTML = '<filter id="lq-lente" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB" primitiveUnits="userSpaceOnUse"><feImage x="0" y="0" result="m" preserveAspectRatio="none"/><feGaussianBlur in="SourceGraphic" stdDeviation="4" result="b"/><feDisplacementMap in="b" in2="m" scale="' + FORCA + '" xChannelSelector="R" yChannelSelector="G"/></filter>';
  doc.body.appendChild(svg);
  var im = svg.querySelector('feImage');

  function lente() {
    if (!foto) return;
    var w = pill.clientWidth, h = pill.clientHeight, r = parseFloat(getComputedStyle(pill).borderTopLeftRadius) || 0, k = w + 'x' + h + 'x' + r;
    if (!w || !h || k === medida) return;
    medida = k;
    var m = mapa(w, h, r, 2), c = doc.createElement('canvas'); c.width = m.w; c.height = m.h;
    c.getContext('2d').putImageData(new ImageData(m.d, m.w, m.h), 0, 0);
    im.setAttribute('width', w + 2 * FOLGA); im.setAttribute('height', h + 2 * FOLGA); im.setAttribute('href', c.toDataURL());
  }
  function lugar() {
    if (!foto || !jan) return;
    var x = jan.x + wrap.offsetLeft + pill.offsetLeft + pill.clientLeft - foto.tela.x, y = jan.y + wrap.offsetTop + pill.offsetTop + pill.clientTop - foto.tela.y;
    gl.style.backgroundPosition = (FOLGA - x) + 'px ' + (FOLGA - y) + 'px';
    if (!mini) return;
    var ex = mini.w / foto.tela.width, ey = mini.h / foto.tela.height;
    var n = tom(claridade(mini, x * ex, y * ey, (x + pill.clientWidth) * ex, (y + pill.clientHeight) * ey), dk);
    if (n !== dk) { dk = n; R.style.setProperty('--lqd', n); }
  }
  function tira() {
    vez++; foto = mini = dk = null; medida = '';
    R.classList.remove('lqfoto'); R.style.removeProperty('--lqd');
    gl.style.backgroundImage = gl.style.backgroundSize = gl.style.backgroundPosition = '';
  }
  function recebe(d) {
    if (!d) return tira();
    if (d.janela) jan = d.janela;
    if (!d.url) return lugar();
    var eu = ++vez, i = new Image();
    i.onload = function () {
      if (eu !== vez || !usa()) return;   // fechou, trocou de estilo ou chegou foto mais nova
      var W = 96, H = Math.max(1, Math.round(W * i.height / i.width)), c = doc.createElement('canvas'); c.width = W; c.height = H;
      var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0, W, H);
      var p = x.getImageData(0, 0, W, H).data, l = new Float32Array(W * H);
      for (var k = 0; k < l.length; k++) l[k] = (.2126 * p[k * 4] + .7152 * p[k * 4 + 1] + .0722 * p[k * 4 + 2]) / 255;
      foto = { tela: d.tela }; mini = { w: W, h: H, l: l };
      gl.style.backgroundImage = 'url("' + d.url + '")';
      gl.style.backgroundSize = d.tela.width + 'px ' + d.tela.height + 'px';
      lente(); lugar(); R.classList.add('lqfoto');
    };
    i.src = d.url;
  }
  g.api.vidroBarra.aoChegar(recebe);
  new ResizeObserver(function () { lente(); lugar(); }).observe(pill);
  /* trocou de estilo com a barra aberta */
  var era = usa();
  new MutationObserver(function () { var s = usa(); if (s === era) return; era = s; if (!s) tira(); g.api.vidroBarra.usa(s); }).observe(R, { attributes: true, attributeFilter: ['data-sty'] });
  /* a luz do contorno acompanha o mouse */
  doc.addEventListener('mousemove', function (e) {
    if (!usa()) return;
    var r = pill.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    pill.style.setProperty('--lx', Math.round(x) + 'px'); pill.style.setProperty('--ly', Math.round(Math.max(-20, Math.min(r.height, y))) + 'px');
    pill.style.setProperty('--ang', Math.round(Math.atan2(y - r.height / 2, x - r.width / 2) * 180 / Math.PI + 90) + 'deg');
  }, { passive: true });
})(typeof window !== 'undefined' ? window : globalThis);
