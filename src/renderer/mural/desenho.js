/* Mural › desenho à mão (28/12): botão ✏️ Desenhar. Os traços de uma vez (até sair do modo) viram UM cartão de
 * desenho, que dá para mover, aumentar (o desenho acompanha), ligar com setas e apagar como qualquer cartão.
 * Cor e grossura numa paletinha que aparece enquanto desenha. Ctrl+Z desfaz traço a traço. Esc sai. */
(function () {
  'use strict';
  if (!window.MuralExtras) return;
  var CORES = ['#1f1e1d', '#e5484d', '#3b82f6', '#22a35a', '#d97706', '#8b5cf6', '#ffffff'];
  var LARG = [2, 4, 8, 14];
  var on = false, cor = CORES[0], larg = 4, atual = null, tr = null, tela = null, paleta = null, botao = null;
  function A() { return window.MuralAPI; }
  function suaviza(P) {   // pontos → caminho com curvas pelo meio de cada par (fica liso)
    if (P.length < 2) return 'M' + P[0][0] + ' ' + P[0][1] + 'l0.01 0';
    var d = 'M' + P[0][0].toFixed(1) + ' ' + P[0][1].toFixed(1);
    for (var i = 1; i < P.length - 1; i++) { var mx = (P[i][0] + P[i + 1][0]) / 2, my = (P[i][1] + P[i + 1][1]) / 2; d += 'Q' + P[i][0].toFixed(1) + ' ' + P[i][1].toFixed(1) + ' ' + mx.toFixed(1) + ' ' + my.toFixed(1); }
    var u = P[P.length - 1]; return d + 'L' + u[0].toFixed(1) + ' ' + u[1].toFixed(1);
  }
  window.MuralTipos.traco = {
    w: 200,
    desenha: function (c, d) {
      d.style.minHeight = '0'; d.style.background = 'transparent'; d.style.boxShadow = 'none'; d.style.border = '0';
      var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
      s.setAttribute('viewBox', '0 0 ' + (c.vw || c.w) + ' ' + (c.vh || 100)); s.setAttribute('class', 'trsvg');
      s.style.cssText = 'display:block;width:100%;height:auto;overflow:visible;pointer-events:none';
      (c.tracos || []).forEach(function (t) { var p = document.createElementNS(ns, 'path'); p.setAttribute('d', t.d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', t.cor); p.setAttribute('stroke-width', t.l); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); s.appendChild(p); });
      d.appendChild(s);
    }
  };
  /* o cartão guarda os traços em coordenadas próprias (vw × vh); ao crescer, refaz a caixa */
  function poeTraco(pts) {
    var a = A(), M = a.M(), pad = 12;
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; pts.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    a.marcaDesfazer();
    var c = atual && a.porId(atual);
    if (!c) {
      c = a.novo('traco', x0 - pad, y0 - pad, { tracos: [], vw: 1, vh: 1, ox: x0 - pad, oy: y0 - pad });
      c.w = 1; M.cartoes.push(c); atual = c.id;
    }
    /* tudo em coordenadas do mundo, relativas à origem (ox, oy) do desenho; a escala do cartão é w / vw */
    var k = c.w / (c.vw || 1), ox = c.x, oy = c.y;   // o cartão pode ter sido movido/esticado: converte para o mundo
    var antigos = (c.tracos || []).map(function (t) { return { cor: t.cor, l: t.l * k, P: t.P.map(function (q) { return [ox + q[0] * k, oy + q[1] * k]; }) }; });
    antigos.push({ cor: cor, l: larg, P: pts });
    var X0 = 1e9, Y0 = 1e9, X1 = -1e9, Y1 = -1e9;
    antigos.forEach(function (t) { t.P.forEach(function (q) { X0 = Math.min(X0, q[0]); Y0 = Math.min(Y0, q[1]); X1 = Math.max(X1, q[0]); Y1 = Math.max(Y1, q[1]); }); });
    X0 -= pad; Y0 -= pad; X1 += pad; Y1 += pad;
    c.x = Math.round(X0); c.y = Math.round(Y0); c.vw = Math.max(20, Math.round(X1 - X0)); c.vh = Math.max(20, Math.round(Y1 - Y0)); c.w = c.vw;
    c.tracos = antigos.map(function (t) { var P = t.P.map(function (q) { return [Math.round((q[0] - c.x) * 10) / 10, Math.round((q[1] - c.y) * 10) / 10]; }); return { cor: t.cor, l: Math.round(t.l * 10) / 10, P: P, d: suaviza(P) }; });
    a.mudou();
  }
  function liga(v) {
    on = v; atual = null;
    if (botao) botao.classList.toggle('on', on);
    var a = A(); a.palco.classList.toggle('desenhando', on);
    if (paleta) paleta.hidden = !on;
    if (on) a.toast('Desenhe com o mouse ou a mesa. Esc ou ✏️ de novo termina (os traços viram um cartão).');
  }
  function montaPaleta() {
    paleta = document.createElement('div'); paleta.id = 'mxPaleta'; paleta.hidden = true;
    paleta.innerHTML = CORES.map(function (c) { return '<button data-cor="' + c + '" style="background:' + c + '" title="' + c + '"></button>'; }).join('') + '<span class="sep"></span>' +
      LARG.map(function (l) { return '<button data-l="' + l + '" title="' + l + ' px"><i style="width:' + Math.max(3, l) + 'px;height:' + Math.max(3, l) + 'px"></i></button>'; }).join('') +
      '<span class="sep"></span><button data-novo="1" title="Começar outro cartão de desenho">＋</button>';
    paleta.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    paleta.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; if (b.dataset.cor) cor = b.dataset.cor; if (b.dataset.l) larg = +b.dataset.l; if (b.dataset.novo) { atual = null; A().toast('O próximo traço começa um desenho novo.'); } marca(); });
    document.body.appendChild(paleta); marca();
  }
  function marca() { if (!paleta) return; [].forEach.call(paleta.querySelectorAll('[data-cor]'), function (b) { b.classList.toggle('on', b.dataset.cor === cor); }); [].forEach.call(paleta.querySelectorAll('[data-l]'), function (b) { b.classList.toggle('on', +b.dataset.l === larg); }); }
  var st = document.createElement('style');
  st.textContent = '#palco.desenhando{cursor:var(--cur-c,crosshair)}#palco.desenhando .c{pointer-events:none}' +
    '#mxPaleta{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);display:flex;gap:5px;align-items:center;background:var(--pn,#fff);border:1px solid var(--bd);border-radius:12px;padding:6px 9px;box-shadow:0 6px 20px rgba(0,0,0,.18);z-index:40}' +
    '#mxPaleta button{width:24px;height:24px;border-radius:50%;border:2px solid rgba(0,0,0,.15);cursor:var(--cur-p,pointer);display:grid;place-items:center;background:transparent;padding:0}' +
    '#mxPaleta button.on{outline:2px solid var(--sel,#3b82f6);outline-offset:1px}#mxPaleta button i{display:block;border-radius:50%;background:var(--tx,#222)}#mxPaleta .sep{width:1px;height:18px;background:var(--bd)}' +
    '#mxTela{position:fixed;inset:0;pointer-events:none;z-index:30}';
  document.head.appendChild(st);
  /* desenhar: pega o mouse antes do mural (fase de captura), só com o modo ligado e o botão esquerdo */
  document.addEventListener('mousedown', function (ev) {
    if (!on || ev.button !== 0) return;
    var a = A(); if (!a.palco.contains(ev.target) || ev.target.closest('#zoom')) return;
    ev.preventDefault(); ev.stopPropagation();
    var p = a.noMundo(ev.clientX, ev.clientY); tr = [[p.x, p.y]];
    if (!tela) { tela = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); tela.id = 'mxTela'; document.body.appendChild(tela); }
    tela.innerHTML = '<path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke="' + cor + '" stroke-width="' + (larg * a.V().z) + '"/>';
    tr.tela = [[ev.clientX, ev.clientY]];
  }, true);
  window.addEventListener('mousemove', function (ev) {
    if (!tr) return; var a = A(), p = a.noMundo(ev.clientX, ev.clientY), u = tr[tr.length - 1];
    if (Math.hypot(p.x - u[0], p.y - u[1]) < 1.5 / a.V().z) return;
    tr.push([p.x, p.y]); tr.tela.push([ev.clientX, ev.clientY]);
    tela.firstChild.setAttribute('d', suaviza(tr.tela));
  });
  window.addEventListener('mouseup', function () {
    if (!tr) return; var pts = tr; tr = null; if (tela) tela.innerHTML = '';
    poeTraco(pts);
  });
  document.addEventListener('keydown', function (ev) { if (on && ev.key === 'Escape') { ev.stopPropagation(); liga(false); } }, true);
  MuralExtras.registra({
    id: 'desenho', nome: 'Desenho à mão',
    botoes: [{ ico: '✏️', nome: 'Desenhar', id: 'bDesenho', title: 'Desenhar à mão no mural (Esc termina)', fn: function (ev, b) { botao = b; if (!paleta) montaPaleta(); liga(!on); } }]
  });
  window.__muralDesenho = { poeTraco: poeTraco, liga: liga, suaviza: suaviza };   // testes
})();
