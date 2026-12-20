/* Enfeites "de fora" da barra (bolhas, folhas, flores, cristais, raios...) para os estilos da família Aero.
 * Ficam numa camada (#fora) em volta da barra, que não é cortada pela borda dela. A janela ganha FX px de sobra
 * em cada lado só nesses estilos; o espaço transparente deixa o clique passar (command/renderer.js).
 * Os desenhos são SVG no próprio HTML, então as cores seguem a cor escolhida (variáveis --h / --s do estilo).
 *   duduFora.FX               -> sobra em px de cada lado
 *   duduFora.tem(estilo)      -> true se o estilo tem enfeite de fora
 *   duduFora.aplicar(el, estilo, elT) -> desenha os enfeites (frente em el = #fora, fundo em elT = #foraT); '' limpa
 *   duduFora.clique(el, estilo, x, y)  -> resposta pequena no ponto do clique */
(function (g) {
  /* peças em imagem (geradas no ComfyUI e recortadas): shared/barras/<estilo>/<nome>.png, ao lado deste arquivo */
  var BASE = (function () { try { var u = document.currentScript && document.currentScript.src; return u ? u.replace(/[^/]*$/, '') + 'barras/' : '../shared/barras/'; } catch (e) { return '../shared/barras/'; } })();
  function img(estilo, nome, cls) { return '<img class="f-img' + (cls ? ' ' + cls : '') + '" src="' + BASE + estilo + '/' + nome + '.png" alt="" draggable="false">'; }
  var FX = 36;   // sobra em volta da barra (px); o main aceita até 40
  var n = 0;

  function svg(vb, corpo, cls) { return '<svg class="' + cls + '" viewBox="' + vb + '" aria-hidden="true">' + corpo + '</svg>'; }
  function bolha() { return svg('0 0 20 20', '<circle cx="10" cy="10" r="8.6" class="fb"/><path d="M5.2 7.6A5.6 5.6 0 0 1 8.6 4.3" class="fh"/><circle cx="13.6" cy="13.2" r="1.2" class="fw"/>', 'f-bolha'); }
  function folha() { return svg('0 0 40 24', '<path d="M2 13C9 2 27 0 38 6C31 19 13 24 2 13Z" class="fl"/><path d="M5 13C14 11 25 9 35 7" class="fv"/>', 'f-folha'); }
  function flor() { return svg('0 0 20 20', '<g class="fp"><circle cx="10" cy="4.6" r="4"/><circle cx="15.2" cy="8.4" r="4"/><circle cx="13.2" cy="14.6" r="4"/><circle cx="6.8" cy="14.6" r="4"/><circle cx="4.8" cy="8.4" r="4"/></g><circle cx="10" cy="10" r="2.6" class="fc"/>', 'f-flor'); }
  function borboleta() { return svg('0 0 26 22', '<g class="fa"><path d="M13 10C9 1 2 0 2 6C2 10 7 12 13 11Z"/><path d="M13 12C8 12 5 15 6 18C8 21 12 17 13 13Z"/></g><g class="fa fa2"><path d="M13 10C17 1 24 0 24 6C24 10 19 12 13 11Z"/><path d="M13 12C18 12 21 15 20 18C18 21 14 17 13 13Z"/></g><path d="M13 7V17" class="fcorpo"/>', 'f-borb'); }
  function cristal() { return svg('0 0 16 32', '<path d="M8 0L15 11L8 32L1 11Z" class="fk"/><path d="M8 0L8 32L1 11Z" class="fk2"/><path d="M8 0L15 11L8 32L1 11Z" class="fko"/>', 'f-cristal'); }
  function espinho() { return svg('0 0 48 24', '<path d="M0 15L30 0L23 9L48 5L14 24L20 14Z" class="fz"/>', 'f-raio'); }
  function estrela() { return svg('0 0 20 20', '<path d="M10 0L12 8L20 10L12 12L10 20L8 12L0 10L8 8Z" class="fe"/>', 'f-estrela'); }
  function canto() { return svg('0 0 12 12', '<path d="M1.5 11V1.5H11" class="fq"/>', 'f-canto'); }
  function predios() { return svg('0 0 110 30', '<path d="M0 30V18H8V12H14V18H20V6H24V2H26V6H30V30ZM32 30V14H40V9H46V30ZM48 30V4H52V0H54V4H58V30ZM60 30V16H70V11H76V30ZM78 30V8H86V30ZM88 30V18H96V13H104V30Z" class="fpr"/><g class="fjan"><rect x="22" y="10" width="2" height="2"/><rect x="26" y="14" width="2" height="2"/><rect x="50" y="8" width="2" height="2"/><rect x="54" y="14" width="2" height="2"/><rect x="50" y="20" width="2" height="2"/><rect x="81" y="12" width="2" height="2"/><rect x="81" y="18" width="2" height="2"/><rect x="42" y="16" width="2" height="2"/></g>', 'f-predios'); }
  function alvo() { return svg('0 0 40 40', '<circle cx="20" cy="20" r="17" class="fal"/><circle cx="20" cy="20" r="11" class="fal"/><circle cx="20" cy="20" r="5" class="fal fal2"/>', 'f-alvo'); }
  function estrela5() { return svg('0 0 40 40', '<path d="M20 1L25 14L39 15L28 24L32 38L20 30L8 38L12 24L1 15L15 14Z" class="fs1"/><path d="M20 9L23 17L31 17.5L25 22.5L27 30.5L20 26L13 30.5L15 22.5L9 17.5L17 17Z" class="fs2"/>', 'f-estrela5'); }
  function corte() { return svg('0 0 30 30', '<path d="M2 28L14 2L12 18ZM16 28L28 6L22 22Z" class="fct"/>', 'f-corte'); }
  function lasca() { return svg('0 0 80 40', '<path d="M0 24L22 4L18 14L56 0L44 12L80 10L30 40L36 28Z" class="fla"/>', 'f-lasca'); }
  function coroa() { return svg('0 0 40 28', '<path d="M3 26L2 7L12 15L20 2L28 15L38 7L37 26Z" class="fcr"/><circle cx="2" cy="6" r="2.4" class="fcb"/><circle cx="20" cy="2.6" r="2.4" class="fcb"/><circle cx="38" cy="6" r="2.4" class="fcb"/><path d="M5 22H35" class="fcl"/>', 'f-coroa'); }
  function coracao() { return svg('0 0 30 28', '<path d="M15 26C3 17 1 11 2 7C3 2 10 0 15 6C20 0 27 2 28 7C29 11 27 17 15 26Z" class="fco"/><path d="M8 7C9 5 11 5 12 6" class="fh"/>', 'f-coracao'); }
  function castelo() { return svg('0 0 64 32', '<path d="M2 32V18H6V14L8 8L10 14V18H16V10H19L22 2L25 10H28V18H34V12L37 4L40 12V18H46V14L48 8L50 14V18H58V32Z" class="fcs"/><g class="fjan"><rect x="21" y="13" width="2" height="3"/><rect x="36" y="15" width="2" height="3"/><rect x="47" y="20" width="2" height="3"/></g>', 'f-castelo'); }
  function chave() { return svg('0 0 50 46', '<path d="M6 40L32 14" class="fch"/><rect x="28" y="2" width="16" height="16" rx="2" transform="rotate(45 36 10)" class="fcg"/><path d="M10 36L4 30M15 31L10 26" class="fch fch2"/><path d="M40 18C44 24 44 30 40 34" class="fcd"/><circle cx="40" cy="38" r="4" class="fcb"/>', 'f-chave'); }
  function vidrinho() { return '<span class="f-vidro"></span>'; }
  function orbita(id) {
    return svg('0 0 200 60', '<defs><linearGradient id="' + id + '" x1="0" x2="1"><stop offset="0" style="stop-color:#fff;stop-opacity:.1"/><stop offset=".5" style="stop-color:#fff;stop-opacity:.95"/><stop offset="1" style="stop-color:hsl(var(--h) 90% 75%);stop-opacity:.5"/></linearGradient></defs><ellipse cx="100" cy="30" rx="97" ry="22" fill="none" stroke="url(#' + id + ')" stroke-width="2.2" transform="rotate(-5 100 30)"/>', 'f-orbita');
  }
  function cidade() { return svg('0 0 80 34', '<g class="fci"><rect x="2" y="16" width="12" height="18" rx="1"/><rect x="16" y="6" width="10" height="28" rx="1"/><rect x="28" y="12" width="14" height="22" rx="1"/><rect x="44" y="0" width="9" height="34" rx="1"/><rect x="55" y="10" width="12" height="24" rx="1"/><rect x="69" y="18" width="9" height="16" rx="1"/></g><g class="fci2"><rect x="18" y="8" width="2" height="24"/><rect x="46" y="2" width="2" height="30"/><rect x="31" y="14" width="2" height="18"/><rect x="58" y="12" width="2" height="20"/></g>', 'f-cidade'); }
  function peixe() { return svg('0 0 26 14', '<path d="M2 7C6 1 15 1 19 7C15 13 6 13 2 7ZM19 7L25 2V12Z" class="fpe"/><circle cx="7" cy="6" r="1" class="fw"/>', 'f-peixe'); }
  function circuito(d, ex, ey) { return svg('0 0 60 20', '<path d="' + d + '" class="fcc"/><circle cx="' + ex + '" cy="' + ey + '" r="2.2" class="fcn"/>', 'f-circ'); }
  function fita(id, a, b) {
    return svg('0 0 120 40', '<defs><linearGradient id="' + id + '" x1="0" x2="1"><stop offset="0" style="stop-color:' + a + '"/><stop offset="1" style="stop-color:' + b + '"/></linearGradient></defs>' +
      '<path d="M2 26C22 4 44 4 62 20S102 38 118 12C108 34 86 40 62 30S22 20 2 26Z" fill="url(#' + id + ')" class="ffo"/>', 'f-fita');
  }

  /* peças novas, maiores (versão "exagerada") */
  function dolfim() { return svg('0 0 64 34', '<path d="M3 24C11 11 27 4 42 7C48 8 52 11 56 10L62 6L60 13C58 18 53 20 48 20L43 29L40 21C31 25 17 27 3 24Z" class="fdo"/><path d="M27 7L31 0L35 7Z" class="fdo"/><path d="M10 20C20 18 30 19 40 17" class="fdb"/><circle cx="50" cy="13" r="1.3" class="fdk"/>', 'f-dolfim'); }
  function agua(id, c1, c2) {
    return '<svg class="f-agua" viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:' + c1 + '"/><stop offset="1" style="stop-color:' + c2 + '"/></linearGradient></defs>' +
      '<path d="M10 50C8 22 40 12 82 18C140 26 170 4 232 12C300 20 330 32 402 16C462 2 522 6 562 20C592 32 598 46 594 58C588 80 560 90 520 86C460 80 420 98 360 90C300 82 250 98 190 90C130 82 90 96 50 88C20 82 12 70 10 50Z" fill="url(#' + id + ')" class="fag"/>' +
      '<path d="M62 22C140 30 172 10 232 17C300 25 332 36 402 22C450 12 500 12 540 22" class="fagh"/><path d="M80 84C140 80 190 92 260 86" class="fagh fagh2"/></svg>';
  }
  function respingo() { return svg('0 0 40 30', '<path d="M4 28C8 18 14 10 20 2C24 12 30 20 36 28C26 24 14 24 4 28Z" class="fag2"/><circle cx="8" cy="10" r="2.6" class="fag2"/><circle cx="33" cy="9" r="2" class="fag2"/><circle cx="27" cy="2.4" r="1.4" class="fag2"/>', 'f-respingo'); }
  function raiosLuz() { return '<span class="f-raios"></span>'; }
  function sol() { return svg('0 0 60 60', '<circle cx="30" cy="30" r="12" class="fso"/><path d="M30 0V14M30 46V60M0 30H14M46 30H60M9 9L19 19M41 41L51 51M51 9L41 19M19 41L9 51" class="fsr"/>', 'f-sol'); }
  function lamina() { return svg('0 0 120 40', '<path d="M0 30L70 4L58 16L120 0L40 40L52 26Z" class="flm"/><path d="M8 28L64 8" class="flmh"/>', 'f-lamina'); }
  function espinhoMetal() { return svg('0 0 20 40', '<path d="M10 0L16 30L10 40L4 30Z" class="fk"/><path d="M10 0L10 40L4 30Z" class="fk2"/><path d="M10 0L16 30L10 40L4 30Z" class="fko"/>', 'f-espinho'); }
  function coracaoMetal(id) {
    return svg('0 0 44 40', '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:#fff"/><stop offset=".35" style="stop-color:hsl(var(--h) 30% 80%)"/><stop offset=".6" style="stop-color:hsl(var(--h) 45% 38%)"/><stop offset="1" style="stop-color:hsl(var(--h) 30% 85%)"/></linearGradient></defs>' +
      '<path d="M22 38C6 26 2 18 3 11C4 3 14 0 22 9C30 0 40 3 41 11C42 18 38 26 22 38Z" fill="url(#' + id + ')" class="fcm"/><path d="M22 30C12 22 10 17 11 13C12 9 17 8 22 14C27 8 32 9 33 13C34 17 32 22 22 30Z" class="fcm2"/><path d="M9 10C10 7 13 6 15 7" class="fh"/>', 'f-coracaoM');
  }
  function aneis(id, a, b) {
    return '<svg class="f-aneis" viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="' + id + '" x1="0" x2="1"><stop offset="0" style="stop-color:' + a + '"/><stop offset=".5" style="stop-color:#fff"/><stop offset="1" style="stop-color:' + b + '"/></linearGradient></defs>' +
      '<ellipse cx="300" cy="50" rx="292" ry="40" transform="rotate(-4 300 50)" class="fan" stroke="url(#' + id + ')"/><ellipse cx="300" cy="50" rx="270" ry="46" transform="rotate(5 300 50)" class="fan fan2" stroke="url(#' + id + ')"/></svg>';
  }
  function painel() { return '<span class="f-painel"></span>'; }

  /* Frutiger Aero: redoma de vidro com uma cidadezinha verde dentro, nuvens e horizonte de vidro */
  function redoma(id) {
    return svg('0 0 100 90', '<defs><clipPath id="' + id + 'c"><circle cx="50" cy="48" r="40"/></clipPath><radialGradient id="' + id + 'g" cx=".35" cy=".3" r=".75"><stop offset="0" style="stop-color:#fff;stop-opacity:.75"/><stop offset=".45" style="stop-color:#fff;stop-opacity:.08"/><stop offset="1" style="stop-color:hsl(var(--h) 90% 70%);stop-opacity:.45"/></radialGradient></defs>' +
      '<g clip-path="url(#' + id + 'c)"><rect x="0" y="0" width="100" height="90" class="frc"/><rect x="40" y="26" width="8" height="40" class="frp"/><rect x="50" y="18" width="7" height="48" class="frp"/><rect x="59" y="32" width="9" height="34" class="frp"/><rect x="31" y="38" width="7" height="28" class="frp"/>' +
      '<ellipse cx="30" cy="74" rx="34" ry="16" class="frv"/><ellipse cx="74" cy="76" rx="34" ry="14" class="frv2"/><circle cx="22" cy="58" r="8" class="frv"/><circle cx="78" cy="62" r="7" class="frv2"/></g>' +
      '<circle cx="50" cy="48" r="40" fill="url(#' + id + 'g)" class="frb"/><path d="M24 30A30 30 0 0 1 44 16" class="fh"/>', 'f-redoma');
  }
  /* Aero clássico (Vista/XP): colina lisa brilhante, arco de luz e esferas de vidro com reflexo, sem contorno */
  function colina(id) {
    return svg('0 0 300 60', '<defs><linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9f27a"/><stop offset=".35" stop-color="#5fc43a"/><stop offset="1" stop-color="#1f7a2a"/></linearGradient>' +
      '<linearGradient id="' + id + 'h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="M0 60V34C50 10 110 4 170 16C220 26 262 22 300 12V60Z" fill="url(#' + id + 'g)"/>' +
      '<path d="M0 34C50 10 110 4 170 16C220 26 262 22 300 12V20C262 30 220 34 170 24C110 12 50 18 0 42Z" fill="url(#' + id + 'h)"/>', 'f-colina').replace('<svg ', '<svg preserveAspectRatio="none" style="-webkit-mask-image:linear-gradient(90deg,transparent,#000 18%,#000 82%,transparent),linear-gradient(#000 45%,transparent);-webkit-mask-composite:source-in;mask-composite:intersect" ');
  }
  function arco(id) {
    return svg('0 0 300 60', '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff" stop-opacity=".9"/><stop offset=".7" stop-color="#bff4ff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="M0 52C70 6 190 0 300 30" fill="none" stroke="url(#' + id + ')" stroke-width="2.4" stroke-linecap="round"/>' +
      '<path d="M10 58C90 16 200 12 300 40" fill="none" stroke="url(#' + id + ')" stroke-width="1" stroke-linecap="round" opacity=".6"/>', 'f-arco').replace('<svg ', '<svg preserveAspectRatio="none" ');
  }
  function orbe(id) {
    return svg('0 0 40 40', '<defs><radialGradient id="' + id + 'a" cx=".3" cy=".25" r=".85"><stop offset="0" stop-color="#fff"/><stop offset=".1" stop-color="#fff" stop-opacity=".75"/><stop offset=".4" stop-color="#7cecff" stop-opacity=".4"/><stop offset=".75" stop-color="#20aaff" stop-opacity=".14"/><stop offset="1" stop-color="#1aa8dd" stop-opacity=".45"/></radialGradient></defs>' +
      '<circle cx="20" cy="20" r="18" fill="url(#' + id + 'a)" stroke="#dfffff" stroke-opacity=".9" stroke-width="1"/>' +
      '<ellipse cx="12.5" cy="10.5" rx="4.2" ry="2.1" fill="#fff" transform="rotate(-35 12.5 10.5)"/>' +
      '<path d="M29 27A12 12 0 0 1 21 32" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.3" stroke-linecap="round"/>', 'f-orbe').replace('<svg ', '<svg style="filter:drop-shadow(0 0 5px rgba(117,237,255,.75))" ');
  }
  /* cidade de vidro clara (preview do GPT): torres translúcidas com reflexo vertical */
  function cidadeVidro(id) {
    var T = [[0, 26, 12], [14, 14, 10], [26, 4, 14], [42, 18, 9], [53, 0, 11], [66, 12, 14], [82, 22, 10], [94, 8, 12], [108, 20, 10]], r = '';
    for (var k = 0; k < T.length; k++) {
      var t = T[k];
      r += '<rect x="' + t[0] + '" y="' + t[1] + '" width="' + t[2] + '" height="' + (46 - t[1]) + '" rx="1.2" fill="url(#' + id + ')" stroke="#fff" stroke-opacity=".85" stroke-width=".8"/>' +
        '<rect x="' + (t[0] + 2) + '" y="' + (t[1] + 3) + '" width="2" height="' + (40 - t[1]) + '" fill="#fff" fill-opacity=".55"/>';
    }
    return svg('0 0 120 46', '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6ffff" stop-opacity=".95"/><stop offset=".6" stop-color="#9deeff" stop-opacity=".6"/><stop offset="1" stop-color="#9deeff" stop-opacity="0"/></linearGradient></defs>' + r, 'f-cidv');
  }
  function nuvem() { return svg('0 0 80 34', '<path d="M8 32C0 32 0 20 9 19C8 10 20 6 26 13C29 3 46 2 49 13C55 7 67 10 65 19C76 18 80 32 70 32Z" class="fnu"/><path d="M14 26C24 28 50 28 66 26" class="fnu2"/>', 'f-nuvem'); }
  function horizonte() { return svg('0 0 170 46', '<g class="fci"><rect x="0" y="30" width="16" height="16" rx="1"/><rect x="18" y="20" width="12" height="26" rx="1"/><rect x="32" y="8" width="14" height="38" rx="1"/><rect x="48" y="24" width="12" height="22" rx="1"/><rect x="62" y="0" width="12" height="46" rx="1"/><rect x="76" y="14" width="16" height="32" rx="1"/><rect x="94" y="26" width="12" height="20" rx="1"/><rect x="108" y="6" width="11" height="40" rx="1"/><rect x="121" y="18" width="15" height="28" rx="1"/><rect x="138" y="30" width="14" height="16" rx="1"/><rect x="154" y="22" width="14" height="24" rx="1"/></g><g class="fci2"><rect x="35" y="10" width="2" height="34"/><rect x="65" y="2" width="2" height="42"/><rect x="111" y="8" width="2" height="36"/><rect x="80" y="16" width="2" height="28"/></g>', 'f-horiz'); }
  /* JoJo · Morioh (Parte 4): casinhas, diamantes, corações e ドドド */
  function casinhas() { return svg('0 0 160 44', '<path d="M0 44V26L12 14L24 26V44ZM24 44V30L38 18L52 30V44ZM52 44V22L64 10L76 22V44ZM76 44V32L90 20L104 32V44ZM104 44V24L118 12L132 24V44ZM132 44V30L146 18L160 30V44Z" class="fjc"/><g class="fjw"><rect x="8" y="30" width="5" height="5"/><rect x="34" y="32" width="5" height="5"/><rect x="60" y="28" width="5" height="5"/><rect x="86" y="34" width="5" height="5"/><rect x="114" y="30" width="5" height="5"/><rect x="142" y="32" width="5" height="5"/></g>', 'f-casinhas'); }
  function diamante() { return svg('0 0 30 26', '<path d="M7 1H23L29 9L15 25L1 9Z" class="fjd"/><path d="M1 9H29M7 1L11 9L15 25L19 9L23 1M11 9L15 1L19 9" class="fjdl"/>', 'f-diamante'); }
  function dodo(t) { return '<span class="f-dodo">' + (t || 'ドドド') + '</span>'; }
  /* Mononoke: chamas psicodélicas de contorno dourado e olhos vermelhos */
  function chama(c1, c2) {
    return svg('0 0 40 64', '<path d="M20 63C6 56 2 44 8 32C10 40 14 42 14 36C12 26 16 16 22 6C22 16 28 20 28 28C32 24 32 18 30 12C38 22 40 38 34 50C30 58 26 62 20 63Z" class="fmc" style="fill:' + c1 + '"/><path d="M20 59C12 54 12 46 16 40C18 46 22 46 22 40C24 46 28 50 26 56C25 58 23 59 20 59Z" style="fill:' + c2 + '"/>', 'f-chama');
  }
  function olho() { return svg('0 0 40 24', '<path d="M2 12C10 2 30 2 38 12C30 22 10 22 2 12Z" class="fmo"/><g class="fmi"><circle cx="20" cy="12" r="6.4" class="fmr"/><circle cx="20" cy="12" r="2.2" class="fmp"/></g><path d="M2 12C10 2 30 2 38 12" class="fml"/>', 'f-olho'); }
  /* p(peça, posição/tamanho, animação, atraso, atrás?) — "atrás" vai para a camada por trás da barra (#foraT) */
  function p(pc, pos, an, at, tras) { return '<i class="fz-i ' + (an || '') + (tras ? ' tras' : '') + '" style="' + pos + (at ? ';animation-delay:' + at : '') + '">' + pc + '</i>'; }
  function T(pc, pos, an, at) { return p(pc, pos, an, at, true); }

  var ART = {
    jojo4: function () {
      return T(casinhas(), 'left:0;bottom:0;width:190px;height:52px', '') + T(casinhas(), 'right:30px;bottom:0;width:150px;height:42px;transform:scaleX(-1)', '') +
        T(coracao(), 'right:-4px;top:10px;width:64px;height:60px;transform:rotate(14deg)', 'fa-pulso') +
        p(diamante(), 'left:4px;top:0;width:40px;height:34px;transform:rotate(-12deg)', 'fa-brilho') + p(diamante(), 'right:70px;top:0;width:26px;height:22px;transform:rotate(10deg)', 'fa-brilho', '-1.6s') +
        p(diamante(), 'left:44%;bottom:0;width:24px;height:20px;transform:rotate(-6deg)', 'fa-brilho', '-3s') +
        p(dodo(), 'right:100px;top:0;transform:rotate(-8deg)', 'fa-dodo') + p(dodo('ドドド'), 'left:56px;bottom:2px;transform:rotate(6deg) scale(.8)', 'fa-dodo', '-.4s') +
        p(coracao(), 'left:32%;top:2px;width:20px;height:19px;transform:rotate(-10deg)', 'fa-boia', '-1s') + p(coracao(), 'right:16%;bottom:4px;width:16px;height:15px;transform:rotate(12deg)', 'fa-boia', '-2s') +
        p(estrela(), 'left:22%;top:4px;width:14px;height:14px', 'fa-pisca') + p(estrela(), 'right:6px;bottom:6px;width:16px;height:16px', 'fa-pisca', '-1.2s');
    },
    mononoke: function () {
      var C = [['#36d6e0', '#c9fff6'], ['#ff6ec7', '#ffd0ee'], ['#8a4dff', '#d6b8ff'], ['#ff5a2e', '#ffc36b'], ['#7af0b0', '#e6fff2'], ['#e0242b', '#ff9a6b']];
      var out = '';
      for (var k = 0; k < 11; k++) {   // fileira de cima (atrás da barra)
        var c = C[k % C.length], h = 44 + ((k * 37) % 22);
        out += T(chama(c[0], c[1]), 'left:' + (k * 9.2 - 2) + '%;top:' + (60 - h) * .5 + 'px;width:' + Math.round(h * .66) + 'px;height:' + h + 'px;transform:rotate(' + (((k * 53) % 24) - 12) + 'deg)', 'fa-chama', '-' + (k * .37).toFixed(2) + 's');
      }
      for (var j = 0; j < 9; j++) {   // fileira de baixo, virada
        var d = C[(j + 3) % C.length], hb = 34 + ((j * 29) % 16);
        out += T(chama(d[0], d[1]), 'left:' + (j * 11.5 + 2) + '%;bottom:' + (44 - hb) * .4 + 'px;width:' + Math.round(hb * .66) + 'px;height:' + hb + 'px;transform:rotate(' + (180 + ((j * 41) % 20) - 10) + 'deg)', 'fa-chama', '-' + (j * .51).toFixed(2) + 's');
      }
      out += T(chama('#36d6e0', '#c9fff6'), 'left:-8px;top:24px;width:44px;height:70px;transform:rotate(-70deg)', 'fa-chama', '-.3s') +
        T(chama('#ff6ec7', '#ffd0ee'), 'right:-8px;top:22px;width:44px;height:70px;transform:rotate(70deg)', 'fa-chama', '-1.1s');
      return out + p(olho(), 'left:10px;top:2px;width:40px;height:24px;transform:rotate(-14deg)', 'fa-olho') +
        p(olho(), 'right:70px;top:0;width:34px;height:20px;transform:rotate(10deg)', 'fa-olho', '-2.2s') +
        p(olho(), 'left:42%;bottom:0;width:36px;height:22px;transform:rotate(4deg)', 'fa-olho', '-3.6s') +
        p(olho(), 'right:6px;bottom:6px;width:32px;height:19px;transform:rotate(-20deg)', 'fa-olho', '-1.3s') +
        p(olho(), 'left:24%;top:0;width:26px;height:16px;transform:rotate(8deg)', 'fa-olho', '-4.4s');
    },
    aero: function () {
      n++;
      var i = 'fae' + n;
      /* referências: Aero antigo (anel + cidade + bolhas), preview do GPT (cidade de vidro, bolhas com halo) e briefing (bolhas subindo pelas laterais) */
      return T(cidadeVidro(i + 'c'), 'right:40px;top:-14px;width:118px;height:46px', '') +
        p(orbita(i + 'r').replace('<svg ', '<svg preserveAspectRatio="none" '), 'left:1%;top:2px;width:98%;height:calc(100% - 4px)', 'fa-orbita') +
        p(orbe(i + 'o1'), 'left:0;bottom:-2px;width:40px;height:40px', 'fa-boia') +
        p(orbe(i + 'o2'), 'left:42px;bottom:10px;width:16px;height:16px', 'fa-boia', '-1.6s') +
        p(orbe(i + 'o3'), 'right:4px;top:-4px;width:30px;height:30px', 'fa-boia', '-2.8s') +
        p(orbe(i + 'o4'), 'left:30%;bottom:-6px;width:20px;height:20px', 'fa-boia', '-1s') +
        p(orbe(i + 's1'), 'left:14px;top:8px;width:9px;height:9px', 'fa-sobe') +
        p(orbe(i + 's2'), 'left:30px;top:14px;width:6px;height:6px', 'fa-sobe', '-1.7s') +
        p(orbe(i + 's3'), 'right:18px;bottom:6px;width:8px;height:8px', 'fa-sobe', '-.8s') +
        p(orbe(i + 's4'), 'right:36px;bottom:2px;width:6px;height:6px', 'fa-sobe', '-2.4s');
    },
    aqua: function () {
      n++;
      return T(agua('fag' + n, 'hsl(var(--h) 95% 62% /.95)', 'hsl(calc(var(--h) + 18) 90% 34% /.95)'), 'left:4px;right:4px;top:6px;bottom:6px', 'fa-mare') +
        T(raiosLuz(), 'left:18%;top:0;width:60%;height:100%', 'fa-raios') +
        p(dolfim(), 'right:40px;top:-6px;width:70px;height:38px', 'fa-salto') +
        p(bolha(), 'right:0;top:0;width:50px;height:50px', 'fa-boia') + p(bolha(), 'right:118px;top:4px;width:22px;height:22px', 'fa-boia', '-1s') +
        p(bolha(), 'left:0;bottom:0;width:40px;height:40px', 'fa-boia', '-2.4s') + p(bolha(), 'left:10px;top:6px;width:20px;height:20px', 'fa-boia', '-3.1s') +
        p(bolha(), 'left:30%;top:0;width:28px;height:28px', 'fa-boia', '-.4s') + p(bolha(), 'right:26%;bottom:0;width:24px;height:24px', 'fa-boia', '-1.7s') +
        p(bolha(), 'left:16%;bottom:10px;width:10px;height:10px', 'fa-sobe') + p(bolha(), 'left:56%;bottom:8px;width:12px;height:12px', 'fa-sobe', '-1.3s') +
        p(bolha(), 'right:12%;bottom:10px;width:8px;height:8px', 'fa-sobe', '-2.6s') + p(bolha(), 'left:44%;bottom:12px;width:7px;height:7px', 'fa-sobe', '-.6s') +
        p(peixe(), 'left:0;bottom:6px;width:28px;height:15px', 'fa-peixe') + p(peixe(), 'left:0;top:10px;width:20px;height:11px', 'fa-peixe', '-9s');
    },
    eco: function () {
      n++;
      return T(agua('fec' + n, 'hsl(calc(var(--h) - 20) 75% 62% /.75)', 'hsl(calc(var(--h) + 10) 70% 45% /.75)'), 'left:14px;right:14px;top:14px;bottom:14px', 'fa-mare') + T(folha(), 'left:0;top:6px;width:70px;height:42px;transform:rotate(-24deg)', 'fa-balanca') + T(folha(), 'left:20px;bottom:0;width:62px;height:36px;transform:rotate(195deg)', 'fa-balanca', '-2.6s') +
        T(folha(), 'right:0;top:10px;width:70px;height:42px;transform:rotate(30deg)', 'fa-balanca', '-2s') + T(folha(), 'right:10px;bottom:0;width:64px;height:38px;transform:rotate(150deg)', 'fa-balanca', '-1s') +
        p(folha(), 'left:40px;top:0;width:46px;height:28px;transform:rotate(-6deg) scaleX(-1)', 'fa-balanca', '-1.4s') +
        p(folha(), 'right:70px;top:0;width:60px;height:36px;transform:rotate(-10deg)', 'fa-balanca', '-.6s') + p(folha(), 'right:30px;top:2px;width:40px;height:24px;transform:rotate(20deg)', 'fa-balanca', '-1.8s') +
        p(folha(), 'left:0;bottom:4px;width:44px;height:26px;transform:rotate(210deg)', 'fa-balanca', '-2.2s') +
        p(sol(), 'right:2px;top:-4px;width:50px;height:50px', 'fa-sol') +
        p(folha(), 'left:46%;top:0;width:20px;height:12px', 'fa-cai') + p(folha(), 'left:70%;top:0;width:16px;height:10px', 'fa-cai', '-3s') +
        '<i class="fz-i f-polen fa-polen" style="left:30%;top:10px"></i><i class="fz-i f-polen fa-polen" style="left:62%;bottom:8px;animation-delay:-2s"></i><i class="fz-i f-polen fa-polen" style="right:22%;top:14px;animation-delay:-4s"></i><i class="fz-i f-polen fa-polen" style="left:14%;bottom:12px;animation-delay:-1s"></i>';
    },
    dorfic: function () {
      return T(painel(), 'left:0;top:6px;width:120px;height:calc(100% - 26px);transform:skewX(-18deg)', 'fa-painel') + T(painel(), 'right:0;top:20px;width:150px;height:calc(100% - 26px);transform:skewX(-18deg)', 'fa-painel', '-2s') +
        p(canto(), 'left:16px;top:16px;width:18px;height:18px', 'fa-canto') + p(canto(), 'right:16px;top:16px;width:18px;height:18px;transform:scaleX(-1)', 'fa-canto') +
        p(canto(), 'left:16px;bottom:16px;width:18px;height:18px;transform:scaleY(-1)', 'fa-canto') + p(canto(), 'right:16px;bottom:16px;width:18px;height:18px;transform:scale(-1,-1)', 'fa-canto') +
        '<i class="fz-i fa-traco" style="right:40px;bottom:16px;width:120px;height:4px"></i>' +
        '<i class="fz-i f-veloc fa-veloc" style="left:0;top:30%;width:34px;height:3px"></i><i class="fz-i f-veloc fa-veloc" style="left:4px;top:52%;width:24px;height:3px;animation-delay:-.4s"></i><i class="fz-i f-veloc fa-veloc" style="right:0;top:44%;width:30px;height:3px;animation-delay:-.8s"></i>';
    },
    aurora: function () {
      n++;
      return T(aneis('fan' + n, 'hsl(calc(var(--h) + 110) 90% 66%)', 'hsl(calc(var(--h) - 40) 90% 64%)'), 'left:0;right:0;top:0;bottom:0', 'fa-aneis') +
        p(fita('fau' + n + 'a', 'hsl(calc(var(--h) + 110) 80% 66%)', 'hsl(var(--h) 85% 62%)'), 'left:6%;top:0;width:60%;height:40px', 'fa-onda') +
        p(fita('fau' + n + 'b', 'hsl(var(--h) 85% 60%)', 'hsl(calc(var(--h) - 60) 85% 68%)'), 'right:0;bottom:0;width:56%;height:38px;transform:scale(-1,-1)', 'fa-onda', '-3s') +
        p(estrela(), 'left:4px;top:2px;width:24px;height:24px', 'fa-pisca') + p(estrela(), 'right:10px;top:4px;width:20px;height:20px', 'fa-pisca', '-1.1s') +
        p(estrela(), 'left:24%;bottom:2px;width:14px;height:14px', 'fa-pisca', '-2.2s') + p(estrela(), 'right:30%;top:2px;width:12px;height:12px', 'fa-pisca', '-.6s');
    },
    dark: function () {
      return T(lamina(), 'left:-6px;top:0;width:150px;height:50px', 'fa-lamina') + T(lamina(), 'right:-6px;bottom:0;width:170px;height:56px;transform:scale(-1,-1)', 'fa-lamina', '-1.4s') +
        T(lamina(), 'right:60px;top:0;width:110px;height:38px;transform:scaleX(-1)', 'fa-lamina', '-2.2s') +
        p(espinho(), 'left:0;top:6px;width:62px;height:31px;transform:rotate(-8deg)', 'fa-faisca') + p(espinho(), 'right:0;bottom:0;width:70px;height:35px;transform:scale(-1,-1)', 'fa-faisca', '-2.1s') +
        p(circuito('M0 18 H22 L30 10 H52', 52, 10), 'left:18%;top:8px;width:70px;height:24px', 'fa-circ') + p(circuito('M0 2 H18 L26 10 H50', 50, 10), 'right:22%;bottom:8px;width:70px;height:24px', 'fa-circ', '.5s') +
        p(circuito('M0 10 H30 L38 2 H56', 56, 2), 'left:52%;top:8px;width:70px;height:24px', 'fa-circ', '1s') +
        '<i class="fz-i f-scan" style="left:36px;right:36px;top:36px;height:2px"></i>';
    },
    garden: function () {
      n++;
      return T(agua('fgd' + n, 'hsl(var(--h) 90% 86% /.9)', 'hsl(calc(var(--h) + 20) 80% 72% /.9)'), 'left:8px;right:8px;top:10px;bottom:10px', 'fa-mare') +
        p(flor(), 'left:0;bottom:0;width:40px;height:40px', 'fa-gira') + p(flor(), 'left:34px;bottom:14px;width:24px;height:24px', 'fa-gira', '-2s') +
        p(flor(), 'left:6px;top:4px;width:30px;height:30px', 'fa-gira', '-4s') + p(flor(), 'right:60px;bottom:0;width:28px;height:28px', 'fa-gira', '-1s') +
        p(flor(), 'right:4px;bottom:12px;width:22px;height:22px', 'fa-gira', '-3s') + p(flor(), 'left:30%;top:2px;width:18px;height:18px', 'fa-gira', '-2.5s') +
        p(borboleta(), 'right:4px;top:-4px;width:58px;height:50px', 'fa-voa') + p(borboleta(), 'left:40%;bottom:0;width:26px;height:22px', 'fa-voa', '-4s') +
        p(flor(), 'left:52%;top:0;width:12px;height:12px', 'fa-cai') + p(flor(), 'left:76%;top:0;width:10px;height:10px', 'fa-cai', '-3s');
    },
    metal: function () {
      n++;
      var esp = '';
      for (var k = 0; k < 7; k++) esp += T(espinhoMetal(), 'right:' + (10 + k * 22) + 'px;top:' + (k % 2 ? 6 : 0) + 'px;width:' + (14 + (k % 3) * 4) + 'px;height:' + (30 + (k % 3) * 8) + 'px;transform:rotate(' + (12 + k * 3) + 'deg)', 'fa-brilho', '-' + (k * .6) + 's');
      return esp + T(espinhoMetal(), 'right:0;bottom:0;width:18px;height:40px;transform:rotate(130deg)', 'fa-brilho', '-1s') + T(espinhoMetal(), 'right:30px;bottom:0;width:14px;height:30px;transform:rotate(160deg)', 'fa-brilho', '-2s') +
        p(coracaoMetal('fcm' + n), 'left:0;top:14px;width:56px;height:50px', 'fa-pulso') +
        p(cristal(), 'left:56px;top:0;width:14px;height:28px;transform:rotate(-28deg)', 'fa-flutua') + p(cristal(), 'left:4px;bottom:0;width:14px;height:28px;transform:rotate(210deg)', 'fa-flutua', '-1.5s') +
        p(cristal(), 'left:38%;top:0;width:10px;height:20px;transform:rotate(-12deg)', 'fa-flutua', '-3s') + p(cristal(), 'left:60%;bottom:0;width:10px;height:20px;transform:rotate(170deg)', 'fa-flutua', '-2s') +
        p(estrela(), 'right:40px;top:30px;width:14px;height:14px', 'fa-pisca') + p(estrela(), 'left:30%;bottom:6px;width:10px;height:10px', 'fa-pisca', '-1.2s');
    },
    vidro: function () {
      return T(vidrinho(), 'left:0;top:6px;width:70px;height:46px', 'fa-desliza') + T(vidrinho(), 'right:0;bottom:4px;width:90px;height:40px', 'fa-desliza', '-2s') +
        T(vidrinho(), 'right:36%;top:0;width:60px;height:30px', 'fa-desliza', '-4s') +
        p(vidrinho(), 'left:40px;bottom:0;width:34px;height:26px', 'fa-boia', '-2s') + p(vidrinho(), 'right:20px;top:4px;width:30px;height:30px', 'fa-boia', '-1.6s') +
        p(vidrinho(), 'left:22%;top:2px;width:20px;height:16px', 'fa-boia', '-3s') + p(vidrinho(), 'right:24%;bottom:2px;width:24px;height:18px', 'fa-boia', '-.8s');
    },
    p5: function () {
      return T(lasca(), 'left:0;top:12px;width:120px;height:60px;transform:rotate(-6deg)', 'fa-corte') + T(lasca(), 'right:0;bottom:0;width:130px;height:60px;transform:scale(-1,-1) rotate(-4deg)', 'fa-corte', '-1.6s') +
        p(predios(), 'left:70px;top:0;width:160px;height:42px', '') + p(alvo(), 'left:34%;top:0;width:48px;height:48px', 'fa-alvo') +
        p(corte(), 'right:80px;top:0;width:34px;height:34px', 'fa-corte', '-.8s') + p(estrela5(), 'right:0;top:0;width:62px;height:62px;transform:rotate(12deg)', 'fa-gira5') +
        '<i class="fz-i f-pontos" style="right:80px;bottom:6px;width:90px;height:22px"></i>';
    },
    kh: function () {
      n++;
      return T(fita('fkh' + n + 'a', 'hsl(var(--h) 80% 55%)', 'hsl(calc(var(--h) + 40) 70% 70%)'), 'left:30%;top:0;width:56%;height:40px', 'fa-onda') +
        T(fita('fkh' + n + 'b', '#f4c84a', 'hsl(var(--h) 80% 62%)'), 'left:4%;bottom:0;width:80%;height:38px;transform:scale(-1,-1)', 'fa-onda', '-3s') +
        p(coracao(), 'left:0;top:30px;width:42px;height:40px', 'fa-boia') + p(coroa(), 'left:6px;top:0;width:54px;height:38px;transform:rotate(-10deg)', 'fa-balanca') +
        p(castelo(), 'left:16%;top:0;width:90px;height:44px', '') + p(chave(), 'right:0;bottom:0;width:66px;height:60px', 'fa-balanca', '-1s') +
        p(estrela(), 'left:34%;top:4px;width:16px;height:16px', 'fa-pisca') + p(estrela(), 'right:30%;bottom:4px;width:14px;height:14px', 'fa-pisca', '-1s') +
        p(estrela(), 'right:8px;top:8px;width:18px;height:18px', 'fa-pisca', '-1.8s') + p(estrela(), 'left:8px;bottom:6px;width:12px;height:12px', 'fa-pisca', '-.5s');
    }
  };

  /* clique: uma resposta pequena no ponto do clique, do jeito de cada estilo */
  var CLIQUE = {
    aero: function () { return bolha(); }, aqua: function () { return '<span class="f-ondas"></span>'; },
    eco: function () { return folha(); }, dorfic: function () { return '<span class="f-ping"></span>'; },
    aurora: function () { return estrela(); }, dark: function () { return '<span class="f-zap"></span>'; },
    garden: function () { return flor(); }, metal: function () { return cristal() + cristal() + cristal(); },
    vidro: function () { return '<span class="f-vidro"></span>'; }, mononoke: function () { return olho(); }, jojo4: function () { return dodo('ド'); }, p5: function () { return estrela5(); }, kh: function () { return estrela(); }
  };
  g.duduFora = {
    FX: FX,
    clique: function (el, estilo, x, y) {
      var f = CLIQUE[estilo];
      if (!el || !f) return;
      var i = document.createElement('i');
      i.className = 'fz-ck';
      i.setAttribute('data-ck', estilo);
      i.style.left = Math.round(x) + 'px'; i.style.top = Math.round(y) + 'px';
      i.innerHTML = f();
      el.appendChild(i);
      setTimeout(function () { if (i.parentNode) i.parentNode.removeChild(i); }, 900);
    },
    tem: function (estilo) { return !!ART[estilo]; },
    /* el: camada da frente (#fora); elT: camada de trás (#foraT), por trás da barra */
    aplicar: function (el, estilo, elT) {
      if (!el) return;
      var f = ART[estilo];
      el.innerHTML = f ? f() : '';
      el.setAttribute('data-fora', f ? estilo : '');
      if (elT) {
        elT.innerHTML = '';
        elT.setAttribute('data-fora', f ? estilo : '');
        var tr = el.querySelectorAll('.tras');
        for (var k = 0; k < tr.length; k++) elT.appendChild(tr[k]);
      }
    }
  };
})(window);
