/* Extras do Eizou › Câmera (field guide), 28/12.
 * Um retângulo do que a câmera vê, por cima do papel (o papel pode ser maior que a câmera, como na mesa de layout):
 * proporção (16:9, 4:3…), tamanho, posição, área segura de ação (90%) e de título (80%), cruz do centro, escurecer
 * o que fica fora e o rótulo clássico "8 FLD 3W 2N" (12 FLD = a largura inteira do papel; 1 campo = 1/12 dela).
 * Guarda em D.extras.camera. Não mexe no desenho.
 *
 * 28/12 (2ª parte, fila do Lucas):
 *   • giro e câmera "livre" (largura e altura à mão, pelos lados);
 *   • chaves: a câmera guarda posição/tamanho/giro em quadros escolhidos e anda sozinha entre eles (pan, zoom,
 *     giro), suave ou reto. Com alguma chave, mexer na câmera num quadro cria/atualiza a chave dele;
 *   • teclas no "Mover a câmera": setas movem (Shift = mais), + e − zoom, [ e ] giram, K põe chave, Delete tira;
 *   • exportar pela câmera: o Eizou pergunta ao módulo o retângulo de cada quadro (retanguloEm). */
(function () {
  'use strict';
  if (!window.EizouExtras) return;
  var PROP = { papel: 0, '16:9': 16 / 9, '5:3': 5 / 3, '3:2': 3 / 2, '4:3': 4 / 3, '1:1': 1, '9:16': 9 / 16, '2.39:1': 2.39, '1.85:1': 1.85, livre: -1 };
  var PADRAO = { on: false, prop: '16:9', tam: 100, cx: 0.5, cy: 0.5, rot: 0, lw: 0.8, lh: 0.6, seguras: true, centro: true, escurece: 45, rotulo: true, cor: '#e0463c', chaves: [], suave: true };
  var CAMPOS = ['cx', 'cy', 'tam', 'rot', 'lw', 'lh'];
  var editando = false;

  /* ---------- chaves ---------- */
  function quadros(api) { var D = api.D(); return (D && D.quadros) || []; }
  /* tempo de cada quadro (soma das durações antes dele), para andar no ritmo da animação */
  function tempos(api) { var t = 0; return quadros(api).map(function (q) { var a = t; t += Math.max(1, +q.dur || 1); return a; }); }
  function chavesOrdem(api, o) {
    var qs = quadros(api), ix = {}; qs.forEach(function (q, i) { ix[q.id] = i; });
    return (o.chaves || []).filter(function (c) { return c && ix[c.q] != null; }).map(function (c) { return { c: c, i: ix[c.q] }; }).sort(function (a, b) { return a.i - b.i; });
  }
  var suaviza = function (t) { return t * t * (3 - 2 * t); };
  /* o estado da câmera no quadro qi: as chaves em volta, misturadas; sem chaves, o que está nas opções */
  function estado(api, qi) {
    var o = api.opcoes('camera', PADRAO), base = {}; CAMPOS.forEach(function (k) { base[k] = +o[k]; });
    var L = chavesOrdem(api, o); if (!L.length) return base;
    if (qi == null) qi = api.Q();
    var ts = tempos(api), t = ts[qi] != null ? ts[qi] : 0;
    var a = L[0], b = L[L.length - 1];
    for (var k = 0; k < L.length; k++) { if (L[k].i <= qi) a = L[k]; if (L[k].i >= qi) { b = L[k]; break; } }
    if (qi <= L[0].i) a = b = L[0];
    if (qi >= L[L.length - 1].i) a = b = L[L.length - 1];
    var ta = ts[a.i] || 0, tb = ts[b.i] || 0, f = tb > ta ? (t - ta) / (tb - ta) : 0;
    if (o.suave) f = suaviza(f);
    var e = {}; CAMPOS.forEach(function (kk) { var va = a.c[kk] != null ? +a.c[kk] : base[kk], vb = b.c[kk] != null ? +b.c[kk] : base[kk]; e[kk] = va + (vb - va) * f; });
    return e;
  }
  function chaveAqui(api, o) { var q = quadros(api)[api.Q()]; if (!q) return null; return (o.chaves || []).find(function (c) { return c.q === q.id; }) || null; }
  function poeChave(api) {
    var o = api.opcoes('camera', PADRAO), q = quadros(api)[api.Q()]; if (!q) return null;
    var c = chaveAqui(api, o), e = estado(api);
    if (!c) { c = { q: q.id }; o.chaves.push(c); }
    CAMPOS.forEach(function (k) { c[k] = Math.round(e[k] * 10000) / 10000; });
    return c;
  }
  function tiraChave(api) { var o = api.opcoes('camera', PADRAO), c = chaveAqui(api, o); if (!c) return false; o.chaves.splice(o.chaves.indexOf(c), 1); return true; }
  /* onde as mudanças vão: sem chaves, nas opções; com chaves, na chave deste quadro (criada se precisar) */
  function alvo(api) { var o = api.opcoes('camera', PADRAO); return chavesOrdem(api, o).length ? poeChave(api) || o : o; }

  /* ---------- retângulo ---------- */
  function retDe(api, e) {
    var D = api.D(), o = api.opcoes('camera', PADRAO), s = Math.max(0.05, Math.min(1.5, (+e.tam || 100) / 100)), w, h;
    if (o.prop === 'livre') { w = Math.max(0.02, e.lw) * D.w * s; h = Math.max(0.02, e.lh) * D.h * s; }
    else { var ar = PROP[o.prop] || D.w / D.h; w = D.w; h = w / ar; if (h > D.h) { h = D.h; w = h * ar; } w *= s; h *= s; }
    var cx = e.cx * D.w, cy = e.cy * D.h;
    return { x: cx - w / 2, y: cy - h / 2, w: w, h: h, cx: cx, cy: cy, rot: +e.rot || 0 };
  }
  function ret(api) { return retDe(api, estado(api)); }
  function retanguloEm(api, qi) { var o = api.opcoes('camera', PADRAO); if (!o.on) return null; return retDe(api, estado(api, qi)); }
  function fld(api, r) {
    var D = api.D(), campo = D.w / 12, n = Math.round(r.w / campo * 10) / 10;
    var dx = Math.round((r.cx - D.w / 2) / campo * 10) / 10, dy = Math.round((D.h / 2 - r.cy) / campo * 10) / 10;
    return n + ' FLD' + (dx ? ' ' + Math.abs(dx) + (dx > 0 ? 'E' : 'W') : '') + (dy ? ' ' + Math.abs(dy) + (dy > 0 ? 'N' : 'S') : '') + (!dx && !dy ? ' ¢' : '') + (r.rot ? ' ↻' + Math.round(r.rot) + '°' : '');
  }
  /* pontos do retângulo girado: local (x,y em volta do centro) → papel, e o contrário */
  function praPapel(r, x, y) { var a = r.rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return { x: r.cx + x * c - y * s, y: r.cy + x * s + y * c }; }
  function praLocal(r, p) { var a = -r.rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), dx = p.x - r.cx, dy = p.y - r.cy; return { x: dx * c - dy * s, y: dx * s + dy * c }; }
  function alcas(api, r, z) {
    var o = api.opcoes('camera', PADRAO), w2 = r.w / 2, h2 = r.h / 2, L = [];
    [[-w2, -h2], [w2, -h2], [-w2, h2], [w2, h2]].forEach(function (c) { L.push({ k: 'canto', l: c }); });
    if (o.prop === 'livre') { L.push({ k: 'lx', l: [w2, 0] }, { k: 'lx', l: [-w2, 0] }, { k: 'ly', l: [0, h2] }, { k: 'ly', l: [0, -h2] }); }
    L.push({ k: 'giro', l: [0, -h2 - 26 / z] });
    return L;
  }

  function desenha(tx, api, z, tocando) {
    var o = api.opcoes('camera', PADRAO); if (!o.on) return;
    var D = api.D(), r = ret(api), lw = 1 / z;
    if (o.escurece > 0) {   // o que fica fora da câmera, mais escuro (tocando: mostra só o que a câmera vê)
      tx.fillStyle = 'rgba(20,20,26,' + (tocando ? 0.85 : o.escurece / 100) + ')';
      var p = new Path2D(); p.rect(-D.w * 4, -D.h * 4, D.w * 9, D.h * 9);
      if (!r.rot || typeof DOMMatrix === 'undefined' || !p.addPath) p.rect(r.x, r.y, r.w, r.h);
      else { var p2 = new Path2D(); p2.rect(-r.w / 2, -r.h / 2, r.w, r.h); p.addPath(p2, new DOMMatrix().translate(r.cx, r.cy).rotate(r.rot)); }
      tx.fill(p, 'evenodd');
    }
    if (tocando) return;
    /* o caminho da câmera entre as chaves (pontinhos por quadro), quando há movimento */
    var L = chavesOrdem(api, o);
    if (L.length > 1) {
      var n = quadros(api).length; tx.fillStyle = o.cor; tx.globalAlpha = 0.55;
      for (var i = L[0].i; i <= L[L.length - 1].i && i < n; i++) { var e = estado(api, i); tx.beginPath(); tx.arc(e.cx * D.w, e.cy * D.h, 2.2 * lw, 0, Math.PI * 2); tx.fill(); }
      tx.globalAlpha = 1;
      L.forEach(function (k) { var e = estado(api, k.i), x = e.cx * D.w, y = e.cy * D.h, q = 5 * lw; tx.beginPath(); tx.moveTo(x, y - q); tx.lineTo(x + q, y); tx.lineTo(x, y + q); tx.lineTo(x - q, y); tx.closePath(); tx.fill(); });
    }
    tx.save(); tx.translate(r.cx, r.cy); tx.rotate(r.rot * Math.PI / 180);
    var x0 = -r.w / 2, y0 = -r.h / 2;
    tx.strokeStyle = o.cor; tx.lineWidth = 2 * lw; tx.strokeRect(x0, y0, r.w, r.h);
    if (o.seguras) {
      tx.setLineDash([6 * lw, 4 * lw]); tx.lineWidth = 1 * lw;
      [[0.9, 0.75], [0.8, 0.5]].forEach(function (a) { var w = r.w * a[0], h = r.h * a[0]; tx.globalAlpha = a[1]; tx.strokeRect(-w / 2, -h / 2, w, h); });
      tx.globalAlpha = 1; tx.setLineDash([]);
    }
    if (o.centro) {
      var k = Math.min(r.w, r.h) * 0.04;
      tx.lineWidth = 1 * lw; tx.beginPath(); tx.moveTo(-k, 0); tx.lineTo(k, 0); tx.moveTo(0, -k); tx.lineTo(0, k); tx.stroke();
      tx.beginPath(); tx.arc(0, 0, k * 0.45, 0, Math.PI * 2); tx.stroke();
    }
    if (o.rotulo) {
      var fs = 12 / z; tx.font = '600 ' + fs + 'px "Segoe UI",sans-serif'; tx.fillStyle = o.cor; tx.textBaseline = 'top';
      var ch = chaveAqui(api, o);
      tx.fillText((o.prop === 'papel' ? 'papel' : o.prop) + '  ·  ' + fld(api, r) + (L.length ? (ch ? '  ◆ chave' : '  ◇') : ''), x0 + r.w * 0.1 + 4 * lw, y0 + r.h * 0.1 + 4 * lw);
    }
    tx.restore();
    if (editando) {   // alças: arrastar dentro move, canto = tamanho, lados (livre) = largura/altura, bolinha de cima = giro
      var hs = 10 / z;
      alcas(api, r, z).forEach(function (h) {
        var pp = praPapel(r, h.l[0], h.l[1]); tx.fillStyle = '#fff'; tx.strokeStyle = o.cor; tx.lineWidth = 1.5 * lw;
        if (h.k === 'giro') { var tp = praPapel(r, 0, -r.h / 2); tx.beginPath(); tx.moveTo(tp.x, tp.y); tx.lineTo(pp.x, pp.y); tx.stroke(); tx.beginPath(); tx.arc(pp.x, pp.y, hs * 0.6, 0, Math.PI * 2); tx.fill(); tx.stroke(); return; }
        tx.save(); tx.translate(pp.x, pp.y); tx.rotate(r.rot * Math.PI / 180); tx.fillRect(-hs / 2, -hs / 2, hs, hs); tx.strokeRect(-hs / 2, -hs / 2, hs, hs); tx.restore();
      });
    }
  }

  var arr = null;
  function toque(tipo, p, ev, api) {
    var D = api.D(), r = ret(api), z = api.V().z, hs = 12 / z;
    if (tipo === 'down') {
      var pega = null;
      alcas(api, r, z).some(function (h) { var pp = praPapel(r, h.l[0], h.l[1]); if (Math.abs(p.x - pp.x) < hs && Math.abs(p.y - pp.y) < hs) { pega = h; return true; } return false; });
      arr = { h: pega, p0: p, e0: estado(api), d0: Math.hypot(p.x - r.cx, p.y - r.cy) || 1 };
    } else if (tipo === 'move' && arr) {
      var t = alvo(api), e0 = arr.e0, k = arr.h && arr.h.k;
      if (k === 'canto') { var d = Math.hypot(p.x - r.cx, p.y - r.cy); t.tam = Math.round(Math.max(5, Math.min(150, e0.tam * d / arr.d0))); }
      else if (k === 'lx' || k === 'ly') { var lo = praLocal(r, p), s = (e0.tam || 100) / 100; if (k === 'lx') t.lw = Math.max(0.02, Math.abs(lo.x) * 2 / (D.w * s)); else t.lh = Math.max(0.02, Math.abs(lo.y) * 2 / (D.h * s)); }
      else if (k === 'giro') { var a = Math.atan2(p.y - r.cy, p.x - r.cx) * 180 / Math.PI + 90; if (ev.shiftKey) a = Math.round(a / 15) * 15; t.rot = Math.round(((a + 540) % 360 - 180) * 10) / 10; }
      else { t.cx = e0.cx + (p.x - arr.p0.x) / D.w; t.cy = e0.cy + (p.y - arr.p0.y) / D.h; if (ev.shiftKey) { t.cx = Math.round(t.cx * 24) / 24; t.cy = Math.round(t.cy * 24) / 24; } }
      api.mudou();
    } else if (tipo === 'up') arr = null;
    else if (tipo === 'dbl') { var t2 = alvo(api); t2.cx = 0.5; t2.cy = 0.5; t2.rot = 0; api.mudou(); }
  }
  /* teclas no modo "Mover a câmera" */
  function tecla(e, api) {
    var D = api.D(); if (!D) return false;
    var passo = e.shiftKey ? 0.05 : 0.01;
    var mexe = function (fn) { fn(alvo(api)); api.mudou(); return true; };
    switch (e.key) {
      case 'ArrowLeft': return mexe(function (x) { x.cx = +x.cx - passo; });
      case 'ArrowRight': return mexe(function (x) { x.cx = +x.cx + passo; });
      case 'ArrowUp': return mexe(function (x) { x.cy = +x.cy - passo * D.w / D.h; });
      case 'ArrowDown': return mexe(function (x) { x.cy = +x.cy + passo * D.w / D.h; });
      case '+': case '=': return mexe(function (x) { x.tam = Math.max(5, +x.tam - (e.shiftKey ? 10 : 2)); });   // + aproxima (a câmera fica menor no papel)
      case '-': case '_': return mexe(function (x) { x.tam = Math.min(150, +x.tam + (e.shiftKey ? 10 : 2)); });
      case '[': case '{': return mexe(function (x) { x.rot = +x.rot - (e.shiftKey ? 15 : 1); });
      case ']': case '}': return mexe(function (x) { x.rot = +x.rot + (e.shiftKey ? 15 : 1); });
      case 'k': case 'K': poeChave(api); api.mudou(); api.msg('Chave de câmera no quadro ' + (api.Q() + 1) + '.'); return true;
      case 'Delete': if (tiraChave(api)) { api.mudou(); api.msg('Chave tirada.'); } return true;
      case 'PageUp': case ',': api.vaiPara(api.Q() - 1); api.mudou(); return true;
      case 'PageDown': case '.': api.vaiPara(api.Q() + 1); api.mudou(); return true;
    }
    return false;
  }

  var ui = {};
  function painel(el, api) {
    el.insertAdjacentHTML('beforeend',
      '<label class="chk"><input type="checkbox" data-k="on"> Mostrar a câmera</label>' +
      '<label>Proporção <select data-k="prop">' + Object.keys(PROP).map(function (k) { return '<option value="' + k + '">' + (k === 'papel' ? 'a do papel' : k === 'livre' ? 'livre (pelos lados)' : k) + '</option>'; }).join('') + '</select></label>' +
      '<label>Tamanho <input type="range" min="5" max="150" data-k="tam" data-c="1"><span data-v="tam"></span></label>' +
      '<label>Giro <input type="range" min="-180" max="180" step="1" data-k="rot" data-c="1"><span data-v="rot"></span></label>' +
      '<label>Escurecer fora <input type="range" min="0" max="90" data-k="escurece"><span data-v="escurece"></span></label>' +
      '<label class="chk"><input type="checkbox" data-k="seguras"> Áreas seguras (90% e 80%)</label> ' +
      '<label class="chk"><input type="checkbox" data-k="centro"> Centro</label> <label class="chk"><input type="checkbox" data-k="rotulo"> Rótulo FLD</label>' +
      '<div style="display:flex;gap:4px;margin-top:4px"><button data-a="editar" title="Arraste dentro para mover (Shift encaixa), canto = tamanho, bolinha de cima = giro, clique duplo centraliza. Teclas: setas, + −, [ ], K, Delete">Mover a câmera</button><button data-a="centro">Centralizar</button></div>' +
      '<div style="margin-top:6px;font-weight:600;font-size:11px">Movimento (chaves)</div>' +
      '<div style="display:flex;gap:4px;flex-wrap:wrap"><button data-a="chave" title="Guarda onde a câmera está neste quadro (K no Mover a câmera)">◆ Chave aqui</button><button data-a="tira" title="Delete no Mover a câmera">Tirar</button><button data-a="limpa" title="Tira todas as chaves">Limpar</button></div>' +
      '<label class="chk"><input type="checkbox" data-k="suave"> Suave (começa e termina devagar)</label>' +
      '<div data-lista style="font-size:11px;max-height:90px;overflow:auto"></div>');
    ui.el = el; sinc(api);
    el.addEventListener('input', function (e) {
      var k = e.target.dataset.k; if (!k) return; var o = api.opcoes('camera', PADRAO);
      var v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value;
      (e.target.dataset.c ? alvo(api) : o)[k] = v;   // tamanho e giro entram na chave deste quadro, se houver chaves
      api.mudou();
    });
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-a],[data-ir]'); if (!b) return; var o = api.opcoes('camera', PADRAO);
      if (b.dataset.ir != null) { api.vaiPara(+b.dataset.ir); api.mudou(); return; }
      var a = b.dataset.a;
      if (a === 'centro') { var t = alvo(api); t.cx = 0.5; t.cy = 0.5; api.mudou(); }
      if (a === 'editar') modoEditar(api, !editando);
      if (a === 'chave') { o.on = true; poeChave(api); api.mudou(); api.msg('Chave de câmera no quadro ' + (api.Q() + 1) + '. Vá para outro quadro, mexa na câmera e ela anda entre as chaves.'); }
      if (a === 'tira') { if (tiraChave(api)) api.mudou(); }
      if (a === 'limpa') { if (o.chaves.length && confirm('Tirar todas as ' + o.chaves.length + ' chaves da câmera?')) { var e0 = estado(api); CAMPOS.forEach(function (k) { o[k] = e0[k]; }); o.chaves = []; api.mudou(); } }
    });
  }
  function modoEditar(api, on) {
    editando = on;
    if (ui.el) { var b = ui.el.querySelector('[data-a=editar]'); if (b) { b.textContent = on ? 'Pronto (Esc)' : 'Mover a câmera'; b.classList.toggle('on', on); } }
    api.tampa(on ? function (t, p, ev) { toque(t, p, ev, api); } : null, 'move');
    if (on) { api.opcoes('camera', PADRAO).on = true; api.msg('Arraste a câmera; canto = tamanho, bolinha = giro. Setas, + −, [ ], K = chave, vírgula e ponto trocam de quadro. Esc termina.'); }
    api.mudou();
  }
  function sinc(api) {
    if (!ui.el || !api.D()) return; var o = api.opcoes('camera', PADRAO), e = estado(api);
    [].forEach.call(ui.el.querySelectorAll('[data-k]'), function (i) { var v = i.dataset.c ? e[i.dataset.k] : o[i.dataset.k]; if (i.type === 'checkbox') i.checked = !!v; else i.value = typeof v === 'number' ? Math.round(v) : v; });
    [].forEach.call(ui.el.querySelectorAll('[data-v]'), function (s) { var k = s.dataset.v, v = k === 'tam' || k === 'rot' ? e[k] : o[k]; s.textContent = Math.round(v) + (k === 'rot' ? '°' : '%'); });
    var Ls = ui.el.querySelector('[data-lista]'); if (!Ls) return;
    var L = chavesOrdem(api, o), q = api.Q();
    Ls.innerHTML = L.length ? L.map(function (k) { var r = retDe(api, estado(api, k.i)); return '<div data-ir="' + k.i + '" style="cursor:var(--cur-p,pointer);padding:1px 3px;border-radius:3px' + (k.i === q ? ';background:rgba(80,140,255,.2)' : '') + '">◆ quadro ' + (k.i + 1) + ' · ' + fld(api, r) + '</div>'; }).join('')
      : '<div style="color:var(--mu)">Sem chaves: a câmera fica parada. "◆ Chave aqui" num quadro, depois em outro.</div>';
  }
  document.addEventListener('keydown', function (e) {
    if (!editando) return;
    if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === 'Escape') { e.stopPropagation(); modoEditar(window.EizouExtras.api, false); return; }
    if (!e.ctrlKey && !e.altKey && !e.metaKey && tecla(e, window.EizouExtras.api)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  /* trocou de quadro (tocando, clicando na linha do tempo): o painel mostra o tamanho/giro deste quadro */
  var ultQ = -1; setInterval(function () { var api = window.EizouExtras.api; if (!ui.el || !api.D()) return; var q = api.Q(); if (q !== ultQ) { ultQ = q; sinc(api); } }, 300);

  window.EizouExtras.registra({
    id: 'camera', nome: 'Câmera', desc: 'Retângulo do que a câmera vê, com áreas seguras, rótulo FLD, giro e movimento por chaves',
    painel: painel, desenha: desenha, retangulo: ret, retanguloEm: retanguloEm, editar: function (on) { if (editando !== on) modoEditar(window.EizouExtras.api, on); }, _sinc: function () { sinc(window.EizouExtras.api); },
    _t: { estado: estado, poeChave: poeChave, tiraChave: tiraChave, tecla: tecla, retDe: retDe },   // testes
    menu: function (add, api) {
      add('Mostrar/esconder a câmera', function () { var o = api.opcoes('camera', PADRAO); o.on = !o.on; api.mudou(); });
      add('Mover a câmera', function () { modoEditar(api, true); });
      add('Chave de câmera neste quadro', function () { api.opcoes('camera', PADRAO).on = true; poeChave(api); api.mudou(); });
    }
  });
})();
