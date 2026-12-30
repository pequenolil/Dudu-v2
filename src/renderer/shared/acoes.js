/* Ações básicas (29/12, pedido do Lucas: "programou os comentários, mas não consigo nem apagar nem editar").
 * O padrão do Du-Du para TUDO que a pessoa cria: dá para editar, apagar e voltar atrás, sempre do mesmo jeito.
 * A regra completa está em docs/padrao-acoes.md. Este arquivo tem as peças; usa as classes du-* do shared/base.css.
 *
 *   DuAcoes.liga(linha, function () { return [               // botão ⋯ + botão direito + tecla de menu / Shift+F10
 *     { nome: 'Editar', fn: … }, { nome: 'Copiar texto', fn: … }, { nome: 'Apagar', perigo: true, fn: … } ]; });
 *   DuAcoes.edita(elemento, texto, { varias: true, salva: function (novo) { … } });   // troca o texto por um campo ali mesmo
 *   DuAcoes.apagou('Comentário apagado.', function () { …põe de volta… });              // aviso com Desfazer
 *   DuAcoes.dentro(alvo)   // o clique foi no menu ou no aviso daqui? (para janelinhas que fecham com clique fora) */
(function () {
  'use strict';
  if (window.DuAcoes) return;
  var menuAberto = null, aviso = null;
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }

  /* ---------- menu ---------- */
  function fecha(volta) {
    if (!menuAberto) return; var m = menuAberto; menuAberto = null;
    document.removeEventListener('mousedown', m.fora, true); window.removeEventListener('blur', m.sai); m.el.remove();
    if (volta && m.foco && m.foco.isConnected) m.foco.focus();
  }
  function menu(x, y, itens, foco) {
    fecha(); itens = (itens || []).filter(Boolean); if (!itens.length) return null;
    /* o que apaga fica sempre por último */
    itens = itens.filter(function (i) { return !i.perigo; }).concat(itens.filter(function (i) { return i.perigo; }));
    var p = el('div', 'du-menu du-acoes'); p.setAttribute('role', 'menu');
    itens.forEach(function (i) {
      var b = el('button', i.perigo ? 'perigo' : '', i.nome); b.type = 'button'; b.setAttribute('role', 'menuitem');
      if (i.tecla) b.appendChild(el('small', null, i.tecla));
      b.onclick = function (e) { e.stopPropagation(); fecha(); i.fn(); }; p.appendChild(b);
    });
    document.body.appendChild(p);
    p.style.left = Math.max(4, Math.min(x, innerWidth - p.offsetWidth - 4)) + 'px'; p.style.top = Math.max(4, Math.min(y, innerHeight - p.offsetHeight - 4)) + 'px';
    p.addEventListener('keydown', function (e) {
      e.stopPropagation();   // Delete, setas e atalhos não chegam na janela de baixo
      var L = [].slice.call(p.children), k = L.indexOf(document.activeElement);
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); fecha(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); L[(k + 1) % L.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); L[(k - 1 + L.length) % L.length].focus(); }
    });
    p.addEventListener('contextmenu', function (e) { e.preventDefault(); e.stopPropagation(); });
    menuAberto = { el: p, foco: foco, fora: function (e) { if (!p.contains(e.target)) fecha(); }, sai: function () { fecha(); } };
    document.addEventListener('mousedown', menuAberto.fora, true); window.addEventListener('blur', menuAberto.sai);
    p.firstChild.focus(); return p;
  }
  /* põe as ações num item: ⋯ sempre visível (apagadinho, acende ao passar o mouse) e o mesmo menu no botão direito */
  function liga(linha, itens, onde) {
    var b = el('button', 'du-mais', '⋯'); b.type = 'button'; b.title = 'Mais ações'; b.setAttribute('aria-label', 'Mais ações'); b.setAttribute('aria-haspopup', 'menu');
    b.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    b.onclick = function (e) { e.stopPropagation(); if (menuAberto) { fecha(true); return; } var r = b.getBoundingClientRect(); menu(r.left, r.bottom + 2, itens(), b); };
    (onde || linha).appendChild(b);
    linha.addEventListener('contextmenu', function (e) {
      if (e.target.closest('input,textarea,[contenteditable=true]')) return;   // dentro de um campo vale o menu do próprio campo
      e.preventDefault(); e.stopPropagation(); var r = b.getBoundingClientRect(), tecla = !e.clientX && !e.clientY;
      menu(tecla ? r.left : e.clientX, tecla ? r.bottom + 2 : e.clientY, itens(), b);
    });
    return b;
  }

  /* ---------- editar ali mesmo ---------- */
  /* Enter salva (com varias, Shift+Enter quebra a linha), Esc volta como estava, clicar fora salva. Vazio não apaga: volta. */
  function edita(alvo, valor, o) {
    o = o || {}; var i = document.createElement(o.varias ? 'textarea' : 'input'); if (!o.varias) i.type = 'text';
    i.className = 'du-campo du-edita'; i.value = valor || ''; i.maxLength = o.max || 2000; i.setAttribute('aria-label', o.rotulo || 'Editar');
    var feito = false, mostrava = alvo.style.display;
    function altura() { if (o.varias) { i.style.height = 'auto'; i.style.height = Math.min(200, i.scrollHeight + 2) + 'px'; } }
    function fim(salva) {
      if (feito) return; feito = true; var v = i.value.trim(); i.remove(); alvo.style.display = mostrava;
      if (salva && v && v !== String(valor || '').trim()) { if (o.salva) o.salva(v); } else if (o.cancela) o.cancela();
    }
    alvo.style.display = 'none'; alvo.parentNode.insertBefore(i, alvo.nextSibling);
    i.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    i.addEventListener('input', altura);
    i.addEventListener('keydown', function (e) {
      e.stopPropagation(); if (e.isComposing) return;   // digitando em japonês, o Enter só confirma a palavra
      if (e.key === 'Escape') { e.preventDefault(); fim(false); } else if (e.key === 'Enter' && !(o.varias && e.shiftKey)) { e.preventDefault(); fim(true); }
    });
    i.addEventListener('blur', function () { fim(true); });
    i.focus(); altura(); if (o.varias) i.setSelectionRange(i.value.length, i.value.length); else i.select();
    return i;
  }

  /* ---------- apagou → Desfazer ---------- */
  function apagou(texto, desfaz, ms) {
    if (aviso) aviso.some();
    var t = el('div', 'du-toast du-desfaz'); t.setAttribute('role', 'status'); t.appendChild(el('span', null, texto));
    var b = el('button', null, 'Desfazer'); b.type = 'button'; t.appendChild(b); document.body.appendChild(t);
    var h = null, eu = { some: function () { clearTimeout(h); t.remove(); if (aviso === eu) aviso = null; } };
    function conta() { clearTimeout(h); h = setTimeout(eu.some, ms || 7000); }
    t.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    t.addEventListener('mouseenter', function () { clearTimeout(h); }); t.addEventListener('mouseleave', conta);   // com o mouse em cima, espera
    b.onclick = function (e) { e.stopPropagation(); eu.some(); desfaz(); };
    aviso = eu; conta(); return eu;
  }
  function dentro(alvo) { return !!(alvo && alvo.closest && alvo.closest('.du-acoes,.du-desfaz')); }

  var st = document.createElement('style'); st.id = 'duAcoes';
  st.textContent = '.du-acoes{position:fixed;z-index:100001;min-width:150px}.du-acoes>button.perigo{color:var(--du-perigo)}.du-acoes>button:focus-visible{outline:none;background:var(--du-sel)}' +
    '.du-mais{flex:none;width:24px;height:22px;padding:0;border:0;border-radius:var(--du-r1);background:none;color:var(--du-txt2);font:700 14px/1 system-ui;cursor:var(--cur-p,pointer);opacity:.6}' +
    '.du-mais:hover,.du-mais:focus-visible{opacity:1;background:var(--du-sel);color:var(--du-txt)}' +
    '.du-edita{width:100%;padding:5px 7px}textarea.du-edita{resize:none;line-height:1.4}' +
    '.du-desfaz{display:flex;align-items:center;gap:12px;z-index:100001}.du-desfaz button{border:0;background:none;color:inherit;font:inherit;font-weight:700;text-decoration:underline;padding:2px 4px;cursor:var(--cur-p,pointer)}';
  document.head.appendChild(st);
  window.DuAcoes = { liga: liga, menu: menu, fecha: fecha, edita: edita, apagou: apagou, dentro: dentro };
})();
