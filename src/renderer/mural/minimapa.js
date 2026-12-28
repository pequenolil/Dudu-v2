/* Mural › minimapa (28/12): um mapinha no canto de baixo à direita com todos os cartões e o pedaço que está na tela.
 * Clicar ou arrastar no mapa leva a tela para lá. Botão 🗺️ na esquerda liga/desliga (fica lembrado). */
(function () {
  'use strict';
  if (!window.MuralExtras) return;
  var W = 200, H = 130, cx = null, box = null, ligado = true, pedido = 0, caixaMundo = null;
  try { ligado = localStorage.getItem('mural.minimapa') !== '0'; } catch (e) { /* esperado: sem armazenamento */ }
  var CORES = { nota: '#fde68a', tarefas: '#bfdbfe', titulo: '#9ca3af', imagem: '#a78bfa', coluna: '#d1d5db', link: '#93c5fd', arquivo: '#e5e7eb', cor: '#fca5a5', mural: '#c4b5fd', traco: '#6b7280', midia: '#f87171', pagina: '#86efac', tabela: '#67e8f9' };
  function monta() {
    box = document.createElement('div'); box.id = 'mxMapa'; box.title = 'Minimapa: clique ou arraste para ir até lá';
    box.innerHTML = '<canvas width="' + W * 2 + '" height="' + H * 2 + '"></canvas>';
    cx = box.firstChild; document.body.appendChild(box);
    var arr = false;
    var vai = function (e) {
      var a = window.MuralAPI, b = caixaMundo; if (!a || !b) return;
      var r = cx.getBoundingClientRect(), mx = b.x0 + (e.clientX - r.left - b.ox) / b.s, my = b.y0 + (e.clientY - r.top - b.oy) / b.s;
      var pr = a.palco.getBoundingClientRect(), V = a.V();
      a.poeVista({ x: pr.width / 2 - mx * V.z, y: pr.height / 2 - my * V.z });
    };
    box.addEventListener('mousedown', function (e) { e.stopPropagation(); e.preventDefault(); arr = true; vai(e); });
    window.addEventListener('mousemove', function (e) { if (arr) vai(e); });
    window.addEventListener('mouseup', function () { arr = false; });
    box.addEventListener('wheel', function (e) { e.preventDefault(); e.stopPropagation(); var a = window.MuralAPI; if (a) a.zoomEm(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
  }
  function desenha() {
    pedido = 0;
    var a = window.MuralAPI; if (!a || !a.M()) return;
    if (!ligado) { if (box) box.hidden = true; return; }
    if (!box) monta(); box.hidden = false;
    var M = a.M(), V = a.V(), pr = a.palco.getBoundingClientRect();
    var vis = { x: -V.x / V.z, y: -V.y / V.z, w: pr.width / V.z, h: pr.height / V.z };
    var L = M.cartoes.filter(function (c) { return !a.paiDe(c.id); }).map(function (c) {
      var e = a.mundo.querySelector(':scope > [data-id="' + c.id + '"]'); return { c: c, x: c.x, y: c.y, w: c.w || 200, h: e ? e.offsetHeight : (c.h || 120) };
    });
    var x0 = vis.x, y0 = vis.y, x1 = vis.x + vis.w, y1 = vis.y + vis.h;
    L.forEach(function (b) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); });
    var pad = 40; x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    var s = Math.min(W / (x1 - x0), H / (y1 - y0)), ox = (W - (x1 - x0) * s) / 2, oy = (H - (y1 - y0) * s) / 2;
    caixaMundo = { x0: x0, y0: y0, s: s, ox: ox, oy: oy };
    var g = cx.getContext('2d'); g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, W, H);
    L.forEach(function (b) {
      g.fillStyle = (b.c.tipo === 'nota' && b.c.fundo) || CORES[b.c.tipo] || '#d4d4d8';
      g.fillRect(ox + (b.x - x0) * s, oy + (b.y - y0) * s, Math.max(2, b.w * s), Math.max(2, b.h * s));
    });
    g.strokeStyle = '#3b82f6'; g.lineWidth = 1.5; g.fillStyle = 'rgba(59,130,246,.12)';
    g.fillRect(ox + (vis.x - x0) * s, oy + (vis.y - y0) * s, vis.w * s, vis.h * s);
    g.strokeRect(ox + (vis.x - x0) * s, oy + (vis.y - y0) * s, vis.w * s, vis.h * s);
  }
  function pede() { if (!pedido) pedido = requestAnimationFrame(desenha); }
  var st = document.createElement('style');
  st.textContent = '#mxMapa{position:fixed;right:14px;bottom:56px;width:' + W + 'px;height:' + H + 'px;background:var(--pn,#fff);border:1px solid var(--bd);border-radius:10px;box-shadow:0 4px 14px rgba(0,0,0,.14);z-index:30;overflow:hidden;cursor:var(--cur-p,pointer)}#mxMapa canvas{width:100%;height:100%;display:block}';
  document.head.appendChild(st);
  MuralExtras.registra({
    id: 'minimapa', nome: 'Minimapa',
    botoes: [{ ico: '🗺️', nome: 'Mapa', id: 'bMapa', mais: true, title: 'Mostrar/esconder o minimapa', fn: function (ev, b) { ligado = !ligado; try { localStorage.setItem('mural.minimapa', ligado ? '1' : '0'); } catch (e) { /* esperado: sem armazenamento */ } b.classList.toggle('on', ligado); desenha(); } }],
    depois: pede, vista: pede
  });
  window.addEventListener('resize', pede);
  setTimeout(function () { var b = document.getElementById('bMapa'); if (b) b.classList.toggle('on', ligado); }, 0);
})();
