/* Ícones dos PROGRAMAS para as barras novas (28/12, pedido do Lucas: "faça os ícones de programa pras novas
 * barras/rodas"): Autômato e as 10 "Anos 2000". Desenho próprio do Du-Du, só o clima de cada barra (cores, grade,
 * brilhos, selo, tinta, lua, órbita, respingo, neve); nenhum personagem, logo ou nome de série.
 * Módulo à parte: tirar a linha <script src="../shared/icones-kit-2000.js"> da roda e do dock volta aos de antes. */
(function () {
  'use strict';
  var IK = window.IconesKit; if (!IK || !IK.registraKit || !IK.PROG_G) return;
  var G = IK.PROG_G, n = 0;
  var W = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">';
  function id(p) { return p + '2k' + (++n); }
  /* o desenho do programa (24×24) no meio do ícone */
  function glifo(g, cor, larg, esc, cx, cy, estilo) {
    return '<g transform="translate(' + (cx || 24) + ' ' + (cy || 24) + ') scale(' + esc + ') translate(-12 -12)" fill="none" stroke="' + cor + '" stroke-width="' + larg + '" stroke-linecap="round" stroke-linejoin="round"' + (estilo ? ' style="' + estilo + '"' : '') + '>' + (G[g] || (IK.BAR_G || {})[g] || '') + '</g>';
  }
  function brilho(x, y, r, cor, op) {   // estrelinha de 4 pontas
    return '<path d="M' + x + ' ' + (y - r) + 'Q' + x + ' ' + y + ' ' + (x + r) + ' ' + y + 'Q' + x + ' ' + y + ' ' + x + ' ' + (y + r) + 'Q' + x + ' ' + y + ' ' + (x - r) + ' ' + y + 'Q' + x + ' ' + y + ' ' + x + ' ' + (y - r) + 'Z" fill="' + cor + '" opacity="' + (op == null ? 1 : op) + '"/>';
  }
  var K = {
    /* Autômato: placa bege-cinza, cantos retos, colchetes nos cantos e um quadradinho de marcador */
    autom: function (g) {
      var t = '#4e4b42';
      return W + '<rect x="3" y="3" width="42" height="42" fill="#d6d0b8"/><rect x="5.5" y="5.5" width="37" height="37" fill="none" stroke="' + t + '" stroke-opacity=".35" stroke-width=".8"/>' +
        '<path d="M3.5 11V3.5H11M37 3.5h7.5V11M44.5 37v7.5H37M11 44.5H3.5V37" fill="none" stroke="' + t + '" stroke-width="2"/>' +
        '<rect x="38" y="38" width="3" height="3" fill="' + t + '"/><path d="M9 40.5h12" stroke="' + t + '" stroke-opacity=".5" stroke-width="1"/>' +
        glifo(g, t, 1.9, 1.25) + '</svg>';
    },
    /* Rosa Pôster: rosa-choque com grade fina e uma bolinha laranja */
    xprosa: function (g) {
      var a = id('x'), c = id('xc');
      var grade = ''; for (var i = 9; i < 45; i += 6) grade += 'M' + i + ' 3V45M3 ' + i + 'H45';
      return W + '<defs><linearGradient id="' + a + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7fb0"/><stop offset="1" stop-color="#e2306c"/></linearGradient><clipPath id="' + c + '"><rect x="3" y="3" width="42" height="42" rx="10"/></clipPath></defs>' +
        '<rect x="3" y="3" width="42" height="42" rx="10" fill="url(#' + a + ')"/><path d="' + grade + '" stroke="#fff" stroke-opacity=".2" stroke-width=".7" clip-path="url(#' + c + ')"/>' +
        '<path d="M5 6h38v12c-12 4-26 4-38 0z" fill="#fff" opacity=".22" clip-path="url(#' + c + ')"/><circle cx="37.5" cy="10.5" r="4" fill="#ff8a1f" stroke="#fff" stroke-width="1.2"/>' +
        glifo(g, '#fff', 2.2, 1.35, 24, 25, 'filter:drop-shadow(0 1px 0 rgba(120,0,40,.45))') + '</svg>';
    },
    /* Noite de Estrelas: bola lilás com brilhos e bolhas de luz */
    estrela: function (g) {
      var a = id('e');
      return W + '<defs><radialGradient id="' + a + '" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#ece4ff"/><stop offset=".5" stop-color="#a48cec"/><stop offset="1" stop-color="#5f45bb"/></radialGradient></defs>' +
        '<circle cx="24" cy="24" r="21" fill="url(#' + a + ')" stroke="#fff" stroke-opacity=".7" stroke-width="1.2"/>' +
        '<circle cx="12" cy="31" r="3" fill="#fff" opacity=".28"/><circle cx="34" cy="36" r="2" fill="#fff" opacity=".3"/><circle cx="31" cy="9.5" r="1.4" fill="#fff" opacity=".5"/>' +
        glifo(g, '#fff', 2.1, 1.3, 24, 25, 'filter:drop-shadow(0 0 2px rgba(80,40,170,.7))') + brilho(36.5, 12.5, 4.5, '#fff') + brilho(10.5, 15, 2.6, '#fff', .85) + brilho(37, 30, 2, '#fff', .7) + '</svg>';
    },
    /* Riacho: mancha de aquarela verde-água com reflexos */
    riacho: function (g) {
      var a = id('r');
      return W + '<defs><radialGradient id="' + a + '" cx=".42" cy=".35" r=".75"><stop offset="0" stop-color="#d4f7ec"/><stop offset=".55" stop-color="#6fd0b9"/><stop offset="1" stop-color="#2b9a85"/></radialGradient></defs>' +
        '<path d="M24 3.5c7 .3 13.8 2.6 17.2 8.6 3.6 6.2 2.9 13.9-.2 19.9-3.2 6.1-9.6 11.6-17 12.5-7.6.9-14.6-3.3-17.9-9.6C2.7 28.7 2.6 20.6 6 14 9 8 16.5 3.2 24 3.5z" fill="url(#' + a + ')"/>' +
        '<path d="M10 33.5c3 1.4 6 1.4 9 0s6-1.4 9 0 6 1.4 9 0M14 38c2.5 1.1 5 1.1 7.5 0s5-1.1 7.5 0" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.3" stroke-linecap="round"/>' +
        '<ellipse cx="18" cy="11" rx="8" ry="3.5" fill="#fff" opacity=".35" transform="rotate(-18 18 11)"/>' +
        glifo(g, '#fff', 2.2, 1.25, 24, 22, 'filter:drop-shadow(0 1px 1px rgba(10,80,66,.6))') + '</svg>';
    },
    /* Sigilo Azul: preto com anéis de selo azuis e o desenho em azul brilhante */
    sigilo: function (g) {
      var m = '';
      for (var i = 0; i < 12; i++) { var t = i * Math.PI / 6, x1 = 24 + Math.cos(t) * 17.5, y1 = 24 + Math.sin(t) * 17.5, x2 = 24 + Math.cos(t) * 19.5, y2 = 24 + Math.sin(t) * 19.5; m += 'M' + x1.toFixed(1) + ' ' + y1.toFixed(1) + 'L' + x2.toFixed(1) + ' ' + y2.toFixed(1); }
      return W + '<circle cx="24" cy="24" r="21.5" fill="#05070c"/><circle cx="24" cy="24" r="20" fill="none" stroke="#1e8fd6" stroke-width="1.3"/>' +
        '<circle cx="24" cy="24" r="15.5" fill="none" stroke="#5cc3ff" stroke-opacity=".7" stroke-width=".8" stroke-dasharray="2 2.6"/><path d="' + m + '" stroke="#1e8fd6" stroke-width="1"/>' +
        glifo(g, '#7fd2ff', 1.8, 1.05, 24, 24, 'filter:drop-shadow(0 0 2px #1e8fd6)') + '</svg>';
    },
    /* Penas: branco com céu claro, uma pena no canto e bolinhas */
    penas: function (g) {
      var a = id('p');
      return W + '<defs><linearGradient id="' + a + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6f4fb"/><stop offset=".55" stop-color="#ffffff"/></linearGradient></defs>' +
        '<rect x="3.5" y="3.5" width="41" height="41" rx="11" fill="url(#' + a + ')" stroke="#a9d6ea" stroke-width="1.8"/>' +
        '<path d="M44 26c-6 2.5-10 8-11 16.5 6.2-2 10-7.8 11-16.5z" fill="#d3ecf7" stroke="#3d8db3" stroke-width=".9"/><path d="M43.2 27.5c-3.5 4.3-6.3 9.2-8.8 14" fill="none" stroke="#3d8db3" stroke-width=".8"/>' +
        '<circle cx="9.5" cy="10" r="1.6" fill="#8cc7e3"/><circle cx="14" cy="7" r="1" fill="#8cc7e3"/><circle cx="7" cy="15" r=".9" fill="#8cc7e3"/>' +
        glifo(g, '#3d8db3', 2.1, 1.3, 23, 24) + '</svg>';
    },
    /* Nanquim e Rosa: papel com moldura de pincel e uma flor vermelha */
    nanquim: function (g) {
      var f = ''; for (var i = 0; i < 5; i++) { var t = i * Math.PI * 2 / 5 - Math.PI / 2; f += '<circle cx="' + (38 + Math.cos(t) * 3).toFixed(1) + '" cy="' + (10 + Math.sin(t) * 3).toFixed(1) + '" r="2.6"/>'; }
      return W + '<rect x="4" y="4" width="40" height="40" fill="#fbfaf6"/>' +
        '<path d="M5.5 6.8C15 5.2 29 7.2 42.3 5.6c1.3 10.5-.6 24.5.8 36.8-12.8-1.2-25.8 1-37.2-.4C7 31.5 4.7 18.5 5.5 6.8z" fill="none" stroke="#111" stroke-width="2.6" stroke-linejoin="round"/>' +
        '<path d="M7 40c9-1 22 .5 34-.8" fill="none" stroke="#111" stroke-width="1" opacity=".5"/>' +
        '<g fill="#c8102e">' + f + '</g><circle cx="38" cy="10" r="1.5" fill="#fbfaf6"/>' +
        glifo(g, '#111', 2.3, 1.25, 23, 25) + '</svg>';
    },
    /* Lua Índigo: azul-noite e violeta, lua crescente e brilho de vidro */
    indigo: function (g) {
      var a = id('i'), m = id('im');
      return W + '<defs><linearGradient id="' + a + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a70d6"/><stop offset="1" stop-color="#25205e"/></linearGradient>' +
        '<mask id="' + m + '"><rect width="48" height="48" fill="#fff"/><circle cx="37.3" cy="10.3" r="5" fill="#000"/></mask></defs>' +
        '<circle cx="24" cy="24" r="21" fill="url(#' + a + ')" stroke="#b8b2f0" stroke-opacity=".6" stroke-width="1"/>' +
        '<circle cx="34.5" cy="12.5" r="5.5" fill="#fff4cf" mask="url(#' + m + ')"/><circle cx="12" cy="13" r=".9" fill="#fff"/><circle cx="9" cy="24" r=".7" fill="#fff" opacity=".8"/><circle cx="16" cy="8.5" r=".6" fill="#fff"/>' +
        glifo(g, '#fff', 2.1, 1.25, 24, 26) + '<ellipse cx="22" cy="11" rx="13" ry="5.5" fill="#fff" opacity=".16"/></svg>';
    },
    /* Galáxia Pastel: azul-lavanda com uma órbita branca e um planetinha */
    galax: function (g) {
      var a = id('g');
      return W + '<defs><radialGradient id="' + a + '" cx=".42" cy=".35" r=".8"><stop offset="0" stop-color="#e6ebff"/><stop offset=".5" stop-color="#9db2f3"/><stop offset="1" stop-color="#4a61c2"/></radialGradient></defs>' +
        '<circle cx="24" cy="24" r="20" fill="url(#' + a + ')"/>' +
        '<ellipse cx="24" cy="24" rx="23" ry="7.5" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="1.3" transform="rotate(-22 24 24)"/>' +
        '<circle cx="44" cy="16" r="2.6" fill="#fff"/><circle cx="7" cy="33" r="1.2" fill="#fff" opacity=".85"/>' +
        glifo(g, '#fff', 2.1, 1.22, 24, 24, 'filter:drop-shadow(0 1px 1px rgba(40,50,130,.55))') + '</svg>';
    },
    /* Splash Lilás: lavanda clara com respingos roxos */
    lilas: function (g) {
      return W + '<rect x="3.5" y="3.5" width="41" height="41" rx="12" fill="#f1eaf9" stroke="#d2c1ea" stroke-width="1.5"/>' +
        '<g fill="#7a5c9e" opacity=".85"><path d="M5 34c3-2 6.5-1.5 8 1.2 1.6 2.8-.4 6.3-3.6 7.3-2.6.8-4.6-.1-5.4-2"/><circle cx="16" cy="40.5" r="1.6"/><circle cx="15" cy="33" r="1"/><circle cx="40" cy="8.5" r="2.2"/><circle cx="35.5" cy="6.8" r="1"/><circle cx="42.5" cy="13.5" r=".9"/></g>' +
        '<path d="M28 44.5v-5h3v-3h2.5v4H36v-6h3v10" fill="#d9c9ee"/>' +
        glifo(g, '#5a3f7e', 2.2, 1.28, 24, 23) + '</svg>';
    },
    /* Sépia Nevando: foto antiga com borda branca e neve */
    sepia: function (g) {
      var a = id('s'), neve = '';
      [[11, 12, 1], [20, 9, .7], [33, 14, 1.1], [38, 23, .8], [14, 27, .8], [29, 31, .7], [36, 32, 1], [9, 33, .7], [24, 12.5, .6]].forEach(function (p) { neve += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + p[2] + '"/>'; });
      return W + '<defs><linearGradient id="' + a + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6cfa4"/><stop offset="1" stop-color="#9b7146"/></linearGradient></defs>' +
        '<rect x="4" y="4" width="40" height="40" rx="2" fill="#f7f0e2" stroke="#c9b393" stroke-width="1"/><rect x="7.5" y="7.5" width="33" height="28" fill="url(#' + a + ')"/>' +
        '<g fill="#fff" opacity=".85">' + neve + '</g>' +
        glifo(g, '#fff', 2.1, 1.05, 24, 21.5, 'filter:drop-shadow(0 1px 1px rgba(80,45,15,.6))') + '<path d="M10 40.5h28" stroke="#c9b393" stroke-width="1"/></svg>';
    }
  };
  Object.keys(K).forEach(function (k) { IK.registraKit('k2000_' + k, K[k], [k]); if (IK.registraBotoes) IK.registraBotoes('k2000_' + k, K[k], [k]); });   // programas e os botões da barra (mic, mudo, fixar…)
  try { IK.aplicaBarra(document.documentElement.getAttribute('data-sty')); } catch (e) { /* esperado: página sem a barra */ }
  IK.KITS_2000 = K;   // testes e a vitrine
})();
