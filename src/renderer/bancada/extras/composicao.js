/* Extras do Eizou › Guias de composição, 28/12.
 * Terços, centro, diagonais, proporção áurea e grade, desenhados dentro da câmera (ou do papel, sem o módulo câmera).
 * Guarda em D.extras.guias. Só desenha por cima. */
(function () {
  'use strict';
  if (!window.EizouExtras) return;
  var PADRAO = { tercos: false, centro: false, diagonais: false, aurea: false, grade: 0, cor: '#2f7fd8', opac: 55 };
  var PHI = 0.618;

  function desenha(tx, api, z, tocando) {
    if (tocando) return;
    var o = api.opcoes('guias', PADRAO);
    if (!o.tercos && !o.centro && !o.diagonais && !o.aurea && !o.grade) return;
    var r = api.camera(), lw = 1 / z, L = function (x1, y1, x2, y2) { tx.moveTo(x1, y1); tx.lineTo(x2, y2); };
    tx.strokeStyle = o.cor; tx.globalAlpha = (o.opac || 55) / 100; tx.lineWidth = lw;
    tx.save(); tx.beginPath(); tx.rect(r.x, r.y, r.w, r.h); tx.clip();
    tx.beginPath();
    if (o.tercos) [1 / 3, 2 / 3].forEach(function (f) { L(r.x + r.w * f, r.y, r.x + r.w * f, r.y + r.h); L(r.x, r.y + r.h * f, r.x + r.w, r.y + r.h * f); });
    if (o.centro) { L(r.x + r.w / 2, r.y, r.x + r.w / 2, r.y + r.h); L(r.x, r.y + r.h / 2, r.x + r.w, r.y + r.h / 2); }
    if (o.diagonais) { L(r.x, r.y, r.x + r.w, r.y + r.h); L(r.x + r.w, r.y, r.x, r.y + r.h); }
    if (o.grade > 1) for (var i = 1; i < o.grade; i++) { var f = i / o.grade; L(r.x + r.w * f, r.y, r.x + r.w * f, r.y + r.h); L(r.x, r.y + r.h * f, r.x + r.w, r.y + r.h * f); }
    tx.stroke();
    if (o.aurea) {   // grade áurea (0,382 / 0,618) e a espiral em quartos de círculo
      tx.setLineDash([5 * lw, 4 * lw]); tx.beginPath();
      [1 - PHI, PHI].forEach(function (f) { L(r.x + r.w * f, r.y, r.x + r.w * f, r.y + r.h); L(r.x, r.y + r.h * f, r.x + r.w, r.y + r.h * f); });
      tx.stroke(); tx.setLineDash([]);
      /* espiral: tira um quadrado de cada vez (esquerda, cima, direita, baixo) e desenha um quarto de círculo nele */
      var x = r.x, y = r.y, w = r.w, h = r.h, s0 = Math.min(w, h); tx.beginPath(); tx.moveTo(x, y + s0);
      for (var k = 0; k < 10; k++) {
        var s = Math.min(w, h); if (s < 2) break;
        if (k % 4 === 0) { tx.arc(x + s, y + s, s, Math.PI, Math.PI * 1.5); x += s; w -= s; }
        else if (k % 4 === 1) { tx.arc(x, y + s, s, -Math.PI / 2, 0); y += s; h -= s; }
        else if (k % 4 === 2) { tx.arc(x + w - s, y, s, 0, Math.PI / 2); w -= s; }
        else { tx.arc(x + s, y + h - s, s, Math.PI / 2, Math.PI); h -= s; }
      }
      tx.stroke();
    }
    tx.restore();
  }

  var ui = {};
  function painel(el, api) {
    el.insertAdjacentHTML('beforeend',
      '<label class="chk"><input type="checkbox" data-k="tercos"> Terços</label> <label class="chk"><input type="checkbox" data-k="centro"> Centro</label> ' +
      '<label class="chk"><input type="checkbox" data-k="diagonais"> Diagonais</label> <label class="chk"><input type="checkbox" data-k="aurea"> Áurea</label>' +
      '<label>Grade <select data-k="grade"><option value="0">sem</option><option value="4">4×4</option><option value="6">6×6</option><option value="8">8×8</option><option value="12">12×12</option></select></label>' +
      '<label>Cor <input type="color" data-k="cor"> <input type="range" min="15" max="100" data-k="opac"></label>');
    ui.el = el; sinc(api);
    el.addEventListener('input', function (e) {
      var k = e.target.dataset.k; if (!k) return; var o = api.opcoes('guias', PADRAO);
      o[k] = e.target.type === 'checkbox' ? e.target.checked : (e.target.type === 'range' || k === 'grade') ? +e.target.value : e.target.value;
      api.mudou();
    });
  }
  function sinc(api) {
    if (!ui.el) return; var o = api.opcoes('guias', PADRAO);
    [].forEach.call(ui.el.querySelectorAll('[data-k]'), function (i) { var v = o[i.dataset.k]; if (i.type === 'checkbox') i.checked = !!v; else i.value = v; });
  }
  window.EizouExtras.registra({
    id: 'guias', nome: 'Guias de composição', desc: 'Terços, centro, diagonais, proporção áurea e grade dentro da câmera',
    painel: painel, desenha: desenha, _sinc: function () { sinc(window.EizouExtras.api); },
    menu: function (add, api) {
      add('Guias: terços', function () { var o = api.opcoes('guias', PADRAO); o.tercos = !o.tercos; api.mudou(); });
      add('Esconder todas as guias', function () { var o = api.opcoes('guias', PADRAO); o.tercos = o.centro = o.diagonais = o.aurea = false; o.grade = 0; api.mudou(); });
    }
  });
})();
