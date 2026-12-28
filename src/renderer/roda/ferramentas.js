/* Roda › anel de ferramentas (28/12, pedidos do Lucas: "numa rodela secundária de ferramentas" e depois "veja como
 * programas de roda fazem essa interface secundária, pq tá meio feinha").
 * Como fazem os menus de pizza (Kando/Fly-Pie, a paleta do Krita, os pies do Blender): a parte secundária é um anel
 * POR FORA, grudado na roda, no mesmo material e com fatias, não botões soltos. Aqui: uma aba pequena no canto de cima
 * à esquerda (🛠️); ao passar o mouse ela abre em fatias por fora da roda (gravar a tela, réguas, predefinições), com
 * o nome da fatia apontada. Escolher chama api.roda.escolher (o mesmo caminho da roda, que fecha a roda).
 * Módulo à parte: apagar a linha <script src="ferramentas.js"> no index.html da roda tira o anel. */
(function () {
  'use strict';
  var R = window.api && window.api.roda; if (!R) return;
  /* 28/12 (o Lucas: "continuamos com o problema de design"): a aba ficava em cima do anel de sites da fatia 8 (que abre
   * de R2+10 a R2+64 da roda). Agora: um botão redondo POR FORA desse anel, e as ferramentas abrem na MESMA faixa do
   * anel de sites (a roda esconde o dela), então elas parecem o anel de uma fatia. */
  var C = 210, R1 = 196, R2 = 250, MEIO = 225, PASSO = 21, RB = 272, BOT = 15;   // espaço da roda (420×420); 225° = cima-esquerda; RB/BOT: o botão
  var NS = 'http://www.w3.org/2000/svg';
  var st = document.createElement('style');
  st.textContent =
    '#ferrSom{position:absolute;inset:-70px;filter:drop-shadow(0 3px 7px rgba(0,0,0,.38));pointer-events:none;z-index:4}' +
    '#ferrSom .pill.mat{pointer-events:none}' +
    '#ferrSom svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}' +
    '#ferrSom .ff{fill:url(#gfF);stroke:var(--rb,rgba(0,0,0,.55));stroke-width:var(--rbw,1.3);pointer-events:auto;cursor:var(--cur-p,pointer);transition:fill .1s}' +
    '#ferrSom .ff.on{fill:url(#gfFOn)}' +
    '#ferrSom .fa{opacity:1;transition:opacity .12s}' +
    '#ferrSom.abre .fa .ff{fill:url(#gfFOn)}' +
    '#ferrSom .fs{opacity:0;transition:opacity .14s;pointer-events:none}#ferrSom .fs .ff{pointer-events:none}' +
    '#ferrSom.abre .fs{opacity:1}#ferrSom.abre .fs .ff{pointer-events:auto}' +
    '#ferrSom .fi{font:17px/1 system-ui;text-anchor:middle;dominant-baseline:central;pointer-events:none;filter:drop-shadow(0 1px 1px rgba(0,0,0,.5))}' +
    '#ferrSom .fn{font:600 11px/1 var(--fonte,system-ui);fill:var(--lt,#fff);paint-order:stroke;stroke:var(--lo,rgba(0,0,0,.7));stroke-width:3px;pointer-events:none;opacity:0;transition:opacity .1s}' +
    '#ferrSom .fn.on{opacity:1}' +
    '#ferrSom .fl{fill:none;stroke:var(--ac);stroke-width:4;stroke-linecap:round;filter:drop-shadow(0 0 3px var(--ac));opacity:0;transition:opacity .1s;pointer-events:none}' +
    '#ferrSom .fl.on{opacity:1}' +
    'html.reto #ferrSom .ff{stroke-linejoin:miter}';
  document.head.appendChild(st);
  var caixa = document.createElement('div'); caixa.id = 'ferrSom';
  /* o material da barra (o mesmo .pill.mat da roda e do anel de sites), recortado no formato da aba ou das fatias */
  var mat = document.createElement('div'); mat.className = 'pill mat'; mat.innerHTML = '<i class="gl"></i><i class="tn"></i><i class="sw"></i>'; caixa.appendChild(mat);
  var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '-70 -70 560 560'); caixa.appendChild(svg);
  (document.getElementById('r') || document.body).appendChild(caixa);
  var formaAba = '', formaAberta = '';
  function recorta(forma) { var u = 'url("data:image/svg+xml,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='-70 -70 560 560'><path d='" + forma + "' fill='#000'/></svg>") + '")'; mat.style.webkitMaskImage = u; mat.style.maskImage = u; }

  var P = function (r, a) { var t = a * Math.PI / 180; return [C + Math.cos(t) * r, C + Math.sin(t) * r]; };
  function fatia(a0, a1, r1, r2) {   // anel entre a0 e a1 graus, raios r1..r2, com um respiro entre as fatias
    var g = 0.9, p1 = P(r2, a0 + g), p2 = P(r2, a1 - g), p3 = P(r1, a1 - g), p4 = P(r1, a0 + g), lg = (a1 - a0) > 180 ? 1 : 0;
    return 'M' + p1 + 'A' + r2 + ',' + r2 + ' 0 ' + lg + ' 1 ' + p2 + 'L' + p3 + 'A' + r1 + ',' + r1 + ' 0 ' + lg + ' 0 ' + p4 + 'Z';
  }
  function el(nome, at, pai) { var e = document.createElementNS(NS, nome); for (var k in at) e.setAttribute(k, at[k]); (pai || svg).appendChild(e); return e; }

  var itens = [], tFecha = null;
  function abre(on) { clearTimeout(tFecha); caixa.classList.toggle('abre', on); recorta(on ? formaAberta + formaAba : formaAba); if (!on) marca(-1); else if (window.__rodaMarca) window.__rodaMarca(-1); }   // abrir apaga a fatia da roda que estava apontada
  /* o nome da ferramenta apontada aparece no miolo da roda, como o das fatias */
  var nome = document.getElementById('nome'), antes = null;
  function marca(i) {
    ['.fs .ff', '.fs .fl'].forEach(function (s) { [].forEach.call(svg.querySelectorAll(s), function (f, k) { f.classList.toggle('on', k === i); }); });
    if (!nome) return;
    if (i >= 0 && itens[i]) { if (antes === null) antes = nome.textContent; nome.textContent = itens[i].nome; }
    else if (antes !== null) { nome.textContent = antes; antes = null; }
  }
  function monta() {
    svg.textContent = '';
    /* profundidade por cima do material, como nas fatias da roda: mais escuro perto da roda, luz na borda */
    var defs = el('defs', {});
    [['gfF', [['#000', .22], ['#000', .06], ['#fff', .1]]], ['gfFOn', [['var(--ac)', .55], ['var(--ac)', .3], ['#fff', .22]]]].forEach(function (d) {
      var g0 = el('radialGradient', { id: d[0], gradientUnits: 'userSpaceOnUse', cx: C, cy: C, r: R2 }, defs);
      [R1 / R2, (R1 / R2 + 1) / 2, 1].forEach(function (of, k) { el('stop', { offset: of, style: 'stop-color:' + d[1][k][0] + ';stop-opacity:' + d[1][k][1] }, g0); });
    });
    /* a aba (fechada): uma fatia curta com o 🛠️ */
    var ga = el('g', { 'class': 'fa' });
    var pb = P(RB, MEIO); formaAba = 'M' + (pb[0] - BOT) + ',' + pb[1] + 'a' + BOT + ',' + BOT + ' 0 1,0 ' + (2 * BOT) + ',0a' + BOT + ',' + BOT + ' 0 1,0 ' + (-2 * BOT) + ',0Z'; formaAberta = '';
    var aba = el('path', { d: formaAba, 'class': 'ff' }, ga);
    el('text', { x: pb[0], y: pb[1], 'class': 'fi' }, ga).textContent = '🛠️';
    ga.addEventListener('mouseleave', function () { clearTimeout(tFecha); tFecha = setTimeout(function () { abre(false); }, 350); });
    aba.addEventListener('mouseenter', function () { abre(true); });
    aba.addEventListener('click', function (e) { e.stopPropagation(); abre(true); });
    /* as fatias (abertas): centradas no canto, uma por ferramenta */
    var gs = el('g', { 'class': 'fs' }), n = itens.length, a0 = MEIO - n * PASSO / 2;
    itens.forEach(function (it, i) {
      var ai = a0 + i * PASSO, af = ai + PASSO, am = (ai + af) / 2;
      var df = fatia(ai, af, R1, R2); formaAberta += df + ' ';
      var f = el('path', { d: df, 'class': 'ff' }, gs);
      el('path', { d: 'M' + P(R2 + 3, ai + 2) + 'A' + (R2 + 3) + ',' + (R2 + 3) + ' 0 0 1 ' + P(R2 + 3, af - 2), 'class': 'fl' }, gs);
      var c = P((R1 + R2) / 2, am); el('text', { x: c[0], y: c[1], 'class': 'fi' }, gs).textContent = it.ico || '•';
      f.addEventListener('mouseenter', function () { clearTimeout(tFecha); if (window.__rodaMarca) window.__rodaMarca(-1); marca(i); });
      f.addEventListener('click', function (e) { e.stopPropagation(); abre(false); R.escolher(it.id); });
    });
    /* fora das fatias: fecha devagar (dá tempo de ir da aba até a fatia) */
    gs.addEventListener('mouseleave', function () { clearTimeout(tFecha); tFecha = setTimeout(function () { abre(false); }, 350); });
    gs.addEventListener('mouseenter', function () { clearTimeout(tFecha); });
  }
  function carrega() {
    R.itens().then(function (d) {
      var sd = (d && d.subDudu) || {};
      var s = (sd.gravar || [{ id: 'sub:gt:5', nome: 'Gravar a tela → Eizou (até 2 min)', ico: '🎥' }])
        .concat(sd.reguas || [{ id: 'sub:rg:ajustar', nome: 'Ajustar as réguas', ico: '✏️' }, { id: 'sub:rg:mostrar', nome: 'Mostrar / esconder réguas', ico: '👁️' }]);
      itens = s.slice(0, 8).map(function (x) { return { id: x.id, nome: (/^sub:rg:p/.test(x.id) ? 'Réguas: ' : '') + x.nome, ico: x.ico }; });
      monta(); recorta(caixa.classList.contains('abre') ? formaAberta + formaAba : formaAba);
    }).catch(function () { /* esperado: roda ainda carregando */ });
  }
  /* a roda escolhe pela direção do mouse: em cima do anel de ferramentas ela não deve escolher nada */
  ['pointerdown', 'pointerup', 'pointermove', 'mousemove', 'click', 'mousedown', 'mouseup'].forEach(function (t) { svg.addEventListener(t, function (e) { if (e.target.closest && e.target.closest('.ff')) e.stopPropagation(); }); });
  /* soltar a tecla da roda com uma ferramenta apontada escolhe a ferramenta (e não a fatia da roda) */
  /* 28/12 (vídeo do Lucas): o botão fica na direção da fatia Aparência, e a roda escolhe pela DIREÇÃO do mouse — no
   * caminho até o 🛠️ e no vão entre o botão e as fatias ela marcava a Aparência (o miolo mostrava "Aparência" e as
   * ferramentas fechavam). zona(x, y) diz se o mouse está na área das ferramentas (no espaço da roda, 420×420): lá a
   * roda não marca nada e o anel não fecha. */
  var dentro = false;
  function zona(x, y) {
    var dx = x - C, dy = y - C, r = Math.sqrt(dx * dx + dy * dy), pb = P(RB, MEIO), aberto = caixa.classList.contains('abre'), z;
    var nb = Math.hypot(x - pb[0], y - pb[1]) < BOT + 10;
    if (aberto) {
      var a = Math.atan2(dy, dx) * 180 / Math.PI; a = ((a % 360) + 360) % 360;
      var meia = itens.length * PASSO / 2 + 4;
      z = nb || (r > R1 - 8 && r < RB + BOT + 10 && Math.abs(((a - MEIO + 540) % 360) - 180) < meia);
    } else z = nb;
    if (z && aberto) clearTimeout(tFecha);
    if (dentro && !z && aberto) { clearTimeout(tFecha); tFecha = setTimeout(function () { abre(false); }, 350); }
    dentro = z;
    return z;
  }
  window.RodaFerr = { zona: zona, solta: function () { var on = svg.querySelector('.fs .ff.on'); if (!on || !caixa.classList.contains('abre')) return false; var k = [].indexOf.call(svg.querySelectorAll('.fs .ff'), on); var it = itens[k]; if (!it) return false; abre(false); R.escolher(it.id); return true; } };
  if (R.aoAbrir) R.aoAbrir(function () { abre(false); carrega(); });
  carrega();
})();
