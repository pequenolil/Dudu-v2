/* Escolher o pedaço da tela para gravar (features/gravar-tela): arraste e solte; Esc cancela. */
(function () {
  'use strict';
  var q = new URLSearchParams(location.search), seg = +q.get('s') || 5, fps = +q.get('f') || 12;
  var sel = document.getElementById('sel'), rot = sel.querySelector('span'), ini = null, r = null;
  var cus = document.getElementById('custom');
  var mmss = function (s) { return s < 60 ? s + ' s' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function marca() {
    var fixo = false;
    [].forEach.call(document.querySelectorAll('[data-s]'), function (b) { var on = +b.dataset.s === seg; b.classList.toggle('on', on); if (on) fixo = true; });
    cus.classList.toggle('on', !fixo); if (!fixo) cus.value = seg;
    [].forEach.call(document.querySelectorAll('[data-f]'), function (b) { b.classList.toggle('on', +b.dataset.f === fps); });
  }
  function manda(x) { window.gravarTela.pronto(x ? { x: x.x, y: x.y, w: x.w, h: x.h, segundos: seg, fps: fps } : null); }
  document.getElementById('barra').addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  /* tempo do seu jeito (28/12, pedido do Lucas: cena longa, até 2 min) */
  cus.addEventListener('input', function () { var v = Math.round(+cus.value); if (v >= 1 && v <= 120) { seg = v; marca(); if (r) rot.textContent = Math.round(r.w) + ' × ' + Math.round(r.h) + '  ·  ' + mmss(seg); } });
  cus.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') cus.blur(); });
  document.getElementById('barra').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.s) { seg = +b.dataset.s; cus.value = ''; }
    if (b.dataset.f) fps = +b.dataset.f;
    if (b.id === 'sai') manda(null);
    if (b.id === 'tudo') manda({ x: 0, y: 0, w: innerWidth, h: innerHeight });
    marca();
  });
  document.addEventListener('pointerdown', function (e) { if (e.button !== 0) { manda(null); return; } ini = { x: e.clientX, y: e.clientY }; document.body.classList.add('tem'); sel.style.display = 'block'; desenha(e); });
  document.addEventListener('pointermove', function (e) { if (ini) desenha(e); });
  document.addEventListener('pointerup', function () { if (!ini) return; ini = null; if (r && r.w >= 16 && r.h >= 16) manda(r); else { sel.style.display = 'none'; document.body.classList.remove('tem'); } });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') manda(null); if (e.key === 'Enter' && r) manda(r); });
  function desenha(e) {
    var x = Math.min(ini.x, e.clientX), y = Math.min(ini.y, e.clientY), w = Math.abs(e.clientX - ini.x), h = Math.abs(e.clientY - ini.y);
    r = { x: x, y: y, w: w, h: h };
    sel.style.left = x + 'px'; sel.style.top = y + 'px'; sel.style.width = w + 'px'; sel.style.height = h + 'px';
    rot.textContent = Math.round(w) + ' × ' + Math.round(h) + '  ·  ' + mmss(seg);
  }
  marca();
})();
