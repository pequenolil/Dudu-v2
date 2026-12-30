/* Extras do Eizou › Réguas, 28/12 (pedido do Lucas: "as réguas com overlay do Lazy Nezumi", sem a estabilização).
 * Réguas que só aparecem por cima (não prendem o traço): reta, paralelas, elipse (com anéis) e radial.
 * Funciona dentro do Eizou e na janela de réguas por cima da tela (renderer/reguas). Guarda em D.extras.reguas.
 * Editar: botão "Mover réguas" — arraste as bolinhas (centro move; as outras mudam ângulo/tamanho); botão direito
 * numa bolinha apaga a régua. */
(function () {
  'use strict';
  if (!window.EizouExtras) return;
  var PADRAO = { on: true, lista: [], cor: '#13a37a', opac: 70 };
  var TIPOS = { reta: 'Reta', paralelas: 'Paralelas', elipse: 'Elipse', radial: 'Radial' };
  var editando = false, arr = null;

  function nova(tipo, D) {
    var cx = 0.5, cy = 0.5;
    if (tipo === 'reta') return { tipo: tipo, a: [0.3, 0.5], b: [0.7, 0.4] };
    if (tipo === 'paralelas') return { tipo: tipo, c: [cx, cy], ang: -20, esp: 40 };
    if (tipo === 'elipse') return { tipo: tipo, c: [cx, cy], rx: 0.18, ry: 0.08, ang: 0, aneis: 1 };
    return { tipo: 'radial', c: [cx, cy], n: 24 };
  }
  /* coordenadas guardadas em fração do papel (x pela largura, y pela altura; raios pela largura) */
  function px(D, p) { return { x: p[0] * D.w, y: p[1] * D.h }; }
  function alcas(r, D) {
    var c;
    if (r.tipo === 'reta') return [{ k: 'a', p: px(D, r.a) }, { k: 'b', p: px(D, r.b) }];
    c = px(D, r.c);
    if (r.tipo === 'paralelas') { var a = r.ang * Math.PI / 180, L = 70; return [{ k: 'c', p: c }, { k: 'ang', p: { x: c.x + Math.cos(a) * L, y: c.y + Math.sin(a) * L } }, { k: 'esp', p: { x: c.x - Math.sin(a) * r.esp, y: c.y + Math.cos(a) * r.esp } }]; }
    if (r.tipo === 'elipse') { var e = r.ang * Math.PI / 180, rx = r.rx * D.w, ry = r.ry * D.w; return [{ k: 'c', p: c }, { k: 'rx', p: { x: c.x + Math.cos(e) * rx, y: c.y + Math.sin(e) * rx } }, { k: 'ry', p: { x: c.x - Math.sin(e) * ry, y: c.y + Math.cos(e) * ry } }, { k: 'g', p: { x: c.x + Math.cos(e) * (rx + 34), y: c.y + Math.sin(e) * (rx + 34) } }]; }   // elipse (28/12, o Lucas se perdeu: uma bolinha fazia duas coisas): largura, altura e o losango que só gira
    return [{ k: 'c', p: c }];
  }

  function desenha(tx, api, z, tocando) {
    if (tocando) return;
    var o = api.opcoes('reguas', PADRAO); if (!o.on || !o.lista.length) return;
    var D = api.D(), lw = 1 / z, R = Math.hypot(D.w, D.h) * 2;
    tx.strokeStyle = o.cor; tx.globalAlpha = (o.opac || 70) / 100; tx.lineWidth = 1.5 * lw;
    o.lista.forEach(function (r) {
      tx.beginPath();
      if (r.tipo === 'reta') {
        var a = px(D, r.a), b = px(D, r.b), dx = b.x - a.x, dy = b.y - a.y, k = R / (Math.hypot(dx, dy) || 1);
        tx.moveTo(a.x - dx * k, a.y - dy * k); tx.lineTo(a.x + dx * k, a.y + dy * k);
      } else if (r.tipo === 'paralelas') {
        var c = px(D, r.c), an = r.ang * Math.PI / 180, ux = Math.cos(an), uy = Math.sin(an), nx = -uy, ny = ux, esp = Math.max(4, r.esp);
        var n = Math.ceil(R / esp);
        for (var i = -n; i <= n; i++) { var ox = c.x + nx * esp * i, oy = c.y + ny * esp * i; tx.moveTo(ox - ux * R, oy - uy * R); tx.lineTo(ox + ux * R, oy + uy * R); }
      } else if (r.tipo === 'elipse') {
        var ce = px(D, r.c), ea = r.ang * Math.PI / 180, an2 = Math.max(1, Math.min(12, r.aneis | 0));
        for (var j = 1; j <= an2; j++) { var f = j / an2; tx.moveTo(ce.x + Math.cos(ea) * r.rx * D.w * f, ce.y + Math.sin(ea) * r.rx * D.w * f); tx.ellipse(ce.x, ce.y, Math.max(1, r.rx * D.w * f), Math.max(1, r.ry * D.w * f), ea, 0, Math.PI * 2); }
        /* eixos, clarinhos */
        tx.stroke(); tx.beginPath(); tx.globalAlpha = (o.opac || 70) / 250;
        tx.moveTo(ce.x - Math.cos(ea) * r.rx * D.w, ce.y - Math.sin(ea) * r.rx * D.w); tx.lineTo(ce.x + Math.cos(ea) * r.rx * D.w, ce.y + Math.sin(ea) * r.rx * D.w);
        tx.moveTo(ce.x + Math.sin(ea) * r.ry * D.w, ce.y - Math.cos(ea) * r.ry * D.w); tx.lineTo(ce.x - Math.sin(ea) * r.ry * D.w, ce.y + Math.cos(ea) * r.ry * D.w);
        tx.stroke(); tx.globalAlpha = (o.opac || 70) / 100; tx.beginPath();
      } else {
        var cr = px(D, r.c), nn = Math.max(4, Math.min(120, r.n | 0));
        for (var q = 0; q < nn; q++) { var t = q / nn * Math.PI * 2; tx.moveTo(cr.x, cr.y); tx.lineTo(cr.x + Math.cos(t) * R, cr.y + Math.sin(t) * R); }
      }
      tx.stroke();
    });
    if (editando) {
      tx.globalAlpha = 1;
      o.lista.forEach(function (r) {
        alcas(r, D).forEach(function (h) {
          if (h.k === 'g') {   // girar: um losango fora da elipse, ligado à bolinha da largura por um tracinho
            var e = r.ang * Math.PI / 180, q = 6 / z, b0 = { x: h.p.x - Math.cos(e) * 34, y: h.p.y - Math.sin(e) * 34 };
            tx.strokeStyle = o.cor; tx.lineWidth = lw; tx.setLineDash([3 / z, 3 / z]); tx.beginPath(); tx.moveTo(b0.x, b0.y); tx.lineTo(h.p.x, h.p.y); tx.stroke(); tx.setLineDash([]);
            tx.fillStyle = '#fff'; tx.lineWidth = 2 * lw; tx.beginPath(); tx.moveTo(h.p.x, h.p.y - q); tx.lineTo(h.p.x + q, h.p.y); tx.lineTo(h.p.x, h.p.y + q); tx.lineTo(h.p.x - q, h.p.y); tx.closePath(); tx.fill(); tx.stroke(); return;
          }
          var s = (h.k === 'c' || h.k === 'a' || h.k === 'b' ? 7 : 5) / z; tx.fillStyle = h.k === 'c' ? o.cor : '#fff'; tx.strokeStyle = o.cor; tx.lineWidth = 2 * lw; tx.beginPath(); tx.arc(h.p.x, h.p.y, s, 0, Math.PI * 2); tx.fill(); tx.stroke(); });
      });
    }
  }

  function acha(o, D, p, z) {
    var lim = 12 / z;
    for (var i = o.lista.length - 1; i >= 0; i--) { var hs = alcas(o.lista[i], D); for (var j = 0; j < hs.length; j++) if (Math.hypot(hs[j].p.x - p.x, hs[j].p.y - p.y) < lim) return { i: i, k: hs[j].k }; }
    return null;
  }
  function toque(tipo, p, ev, api) {
    var o = api.opcoes('reguas', PADRAO), D = api.D(), v = api.vista && api.vista(), z = (v && v.z) || api.V().z;
    if (tipo === 'down') { arr = acha(o, D, p, z); if (arr) arr.p0 = p; return; }
    if (tipo === 'up') { arr = null; return; }
    if (tipo === 'ctx') { var h = acha(o, D, p, z); if (h) { o.lista.splice(h.i, 1); api.mudou(); } return; }
    if (tipo !== 'move' || !arr) return;
    var r = o.lista[arr.i], f = [p.x / D.w, p.y / D.h];
    var angDe = function (c) { var a = Math.atan2(p.y - c.y, p.x - c.x) * 180 / Math.PI; return ev.shiftKey ? Math.round(a / 15) * 15 : a; };
    if (arr.k === 'a' || arr.k === 'b') r[arr.k] = f;
    else if (arr.k === 'c') { var dx = f[0] - r.c[0], dy = f[1] - r.c[1]; r.c = f; void dx; void dy; }
    else if (arr.k === 'ang') r.ang = angDe(px(D, r.c));
    else if (arr.k === 'esp') { var c = px(D, r.c), a = r.ang * Math.PI / 180; r.esp = Math.max(4, Math.abs(-(p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a))); }
    /* elipse: largura e altura só esticam no próprio eixo (o mouse é projetado nele); o losango só gira */
    else if (arr.k === 'rx' || arr.k === 'ry') {
      var ce = px(D, r.c), ea = r.ang * Math.PI / 180, vx = p.x - ce.x, vy = p.y - ce.y;
      var v = arr.k === 'rx' ? vx * Math.cos(ea) + vy * Math.sin(ea) : -vx * Math.sin(ea) + vy * Math.cos(ea);
      r[arr.k] = Math.max(3, Math.abs(v)) / D.w;
      if (ev.shiftKey) { if (arr.k === 'rx') r.ry = r.rx; else r.rx = r.ry; }   // Shift: círculo
    }
    else if (arr.k === 'g') r.ang = angDe(px(D, r.c));
    api.mudou();
  }
  function modoEditar(api, on) {
    editando = on;
    if (ui.el) { var b = ui.el.querySelector('[data-a=editar]'); if (b) { b.textContent = on ? 'Pronto (Esc)' : 'Mover réguas'; b.classList.toggle('on', on); } }
    api.tampa(on ? function (t, p, ev) { toque(t, p, ev, api); } : null, 'crosshair');
    if (on) api.msg('Arraste as bolinhas: a cheia move. Elipse: a do lado é a largura, a de baixo a altura, o losango gira (Shift: círculo / de 15 em 15°). Botão direito apaga. Esc termina.');
    api.mudou();
  }

  var ui = {};
  function painel(el, api) {
    el.insertAdjacentHTML('beforeend',
      '<div style="display:flex;gap:4px;flex-wrap:wrap">' + Object.keys(TIPOS).map(function (k) { return '<button data-n="' + k + '">+ ' + TIPOS[k] + '</button>'; }).join('') + '</div>' +
      /* 28/12 (Lucas: "adicionar esses quadrados/cilindros na régua normal também"): sólidos em perspectiva — entram nos
       * Objetos de perspectiva (seguem a câmera de lá: horizonte, lente, inclinação) */
      (window.PerspObjetos ? '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px"><button data-s3="caixa" title="Caixa em perspectiva (Objetos de perspectiva)">+ Caixa 3D</button><button data-s3="cilindro" title="Cilindro em perspectiva (Objetos de perspectiva)">+ Cilindro</button></div>' : '') +
      '<div data-lista style="margin:4px 0"></div>' +
      '<label class="chk"><input type="checkbox" data-k="on"> Mostrar</label>' +
      '<label>Cor <input type="color" data-k="cor"> <input type="range" min="15" max="100" data-k="opac"></label>' +
      '<div style="margin-top:4px"><button data-a="editar">Mover réguas</button></div>');
    ui.el = el; sinc(api);
    el.addEventListener('input', function (e) {
      var t = e.target, o = api.opcoes('reguas', PADRAO);
      if (t.dataset.k) { o[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.type === 'range' ? +t.value : t.value; api.mudou(); return; }
      if (t.dataset.i != null) { var r = o.lista[+t.dataset.i]; if (r) { r[t.dataset.c] = +t.value; api.desenha(); } }
    });
    el.addEventListener('click', function (e) {
      var t = e.target, o = api.opcoes('reguas', PADRAO);
      if (t.dataset.n) { o.lista.push(nova(t.dataset.n, api.D())); o.on = true; api.mudou(); if (!editando) modoEditar(api, true); }
      if (t.dataset.s3 && window.PerspObjetos) { if (editando) modoEditar(api, false); window.PerspObjetos.adiciona(api, t.dataset.s3); }
      if (t.dataset.x != null) { o.lista.splice(+t.dataset.x, 1); api.mudou(); }
      if (t.dataset.a === 'editar') modoEditar(api, !editando);
    });
  }
  function sinc(api) {
    if (!ui.el) return; var o = api.opcoes('reguas', PADRAO);
    [].forEach.call(ui.el.querySelectorAll('[data-k]'), function (i) { var v = o[i.dataset.k]; if (i.type === 'checkbox') i.checked = !!v; else i.value = v; });
    var L = ui.el.querySelector('[data-lista]'); if (!L) return;
    L.innerHTML = o.lista.map(function (r, i) {
      var extra = r.tipo === 'elipse' ? ' <input type="range" min="1" max="8" value="' + (r.aneis || 1) + '" data-i="' + i + '" data-c="aneis" title="Anéis" style="width:70px">'
        : r.tipo === 'radial' ? ' <input type="range" min="8" max="96" step="4" value="' + r.n + '" data-i="' + i + '" data-c="n" title="Linhas" style="width:70px">' : '';
      return '<div style="display:flex;align-items:center;gap:4px;margin:2px 0"><span style="flex:1">' + (i + 1) + '. ' + TIPOS[r.tipo] + '</span>' + extra + '<button data-x="' + i + '" title="Tirar esta régua">✕</button></div>';
    }).join('') || '<small style="color:var(--mu)">Nenhuma régua. Use os botões “+”.</small>';
  }
  document.addEventListener('keydown', function (e) { if (editando && e.key === 'Escape') { e.stopPropagation(); modoEditar(window.EizouExtras.api, false); } }, true);

  window.EizouExtras.registra({
    id: 'reguas', nome: 'Réguas', desc: 'Reta, paralelas, elipse e radial (só aparecem por cima, não prendem o traço)',
    painel: painel, desenha: desenha, _sinc: function () { sinc(window.EizouExtras.api); },
    editar: function (on) { if (editando !== on) modoEditar(window.EizouExtras.api, on); },
    menu: function (add, api) {
      add('Régua: elipse', function () { var o = api.opcoes('reguas', PADRAO); o.lista.push(nova('elipse')); o.on = true; api.mudou(); });
      add('Mover as réguas', function () { modoEditar(api, true); });
    }
  });
})();
