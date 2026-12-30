/* Extras do Eizou (28/12, pedido do Lucas: "em módulos separados, fácil de desfazer sem quebrar o que já funciona").
 *
 * Cada ferramenta nova (câmera, guias de composição, perspectiva…) é um arquivo em extras/ que se registra aqui.
 * O Eizou (bancada.js) só sabe de duas coisas: chama EizouExtras.desenha() no fim do desenho da tela e guarda
 * D.extras no projeto. Os módulos NUNCA mexem nos desenhos: só desenham por cima (guias) e guardam as próprias
 * opções em D.extras[id].
 *
 * Para desligar um módulo: painel Layout › Mais ações e módulos (fica guardado). Para tirar de vez: apagar a linha <script> dele
 * no index.html. Um módulo que der erro 3 vezes se desliga sozinho e avisa — o resto continua funcionando.
 *
 *   EizouExtras.registra({ id, nome, desc, painel(el, api), menu(add), desenha(tx, api, z, tocando), toque? })
 *   api (para os módulos): D(), V(), opcoes(id) -> D.extras[id] (cria), mudou(), desenha(), msg(t), noPapel(ev),
 *                           camera() -> retângulo da câmera no papel {x,y,w,h} (o papel inteiro sem o módulo câmera),
 *                           tampa(fn|null) -> liga/desliga a camada que pega o mouse por cima da tela (modo editar)
 */
(function () {
  'use strict';
  var MODS = [], ERROS = {};
  var $ = function (id) { return document.getElementById(id); };
  var ligado = function (id) { try { return localStorage.getItem('eizou.ext.' + id) !== '0'; } catch (e) { return true; /* esperado: sem localStorage */ } };
  var liga = function (id, on) { try { localStorage.setItem('eizou.ext.' + id, on ? '1' : '0'); } catch (e) { /* esperado: sem localStorage */ } };
  var E = function () { return window.EizouAPI; };

  /* Câmera única da folha (30/12): o módulo recebe uma conta só para papel ↔ tela, com a mesma matriz do desenho.
   * A conta é refeita a cada desenho e a cada ponteiro: nada de posição guardada de um quadro para outro. */
  function criaVista(cam) {
    if (!cam) return null;
    var a = +cam.a, b = +cam.b, c = +cam.c, d = +cam.d, e = +cam.e, f = +cam.f, det = a * d - b * c;
    if (![a, b, c, d, e, f].every(isFinite) || Math.abs(det) < 1e-12) return null;
    var q = cam.area || {}, left = isFinite(+q.left) ? +q.left : 0, top = isFinite(+q.top) ? +q.top : 0;
    var width = isFinite(+q.width) ? +q.width : 0, height = isFinite(+q.height) ? +q.height : 0;
    var right = isFinite(+q.right) ? +q.right : left + width, bottom = isFinite(+q.bottom) ? +q.bottom : top + height;
    function paraTela(x, y) { return { x: e + a * x + c * y, y: f + b * x + d * y }; }
    function paraPapel(x, y) { var dx = x - e, dy = y - f; return { x: (d * dx - c * dy) / det, y: (-b * dx + a * dy) / det }; }
    function visivel() {
      var ps = [paraPapel(left, top), paraPapel(right, top), paraPapel(right, bottom), paraPapel(left, bottom)];
      var xs = ps.map(function (p) { return p.x; }), ys = ps.map(function (p) { return p.y; });
      var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    var z = +cam.escala > 0 ? +cam.escala : Math.sqrt(Math.abs(det));
    return {
      fonte: cam.fonte || '', area: { left: left, top: top, right: right, bottom: bottom, width: width, height: height },
      a: a, b: b, c: c, d: d, e: e, f: f, z: z, rot: isFinite(+cam.rot) ? +cam.rot : Math.atan2(b, a) * 180 / Math.PI,
      flip: !!cam.flip, dpr: +cam.dpr > 0 ? +cam.dpr : 1, papel: cam.papel || null, revisao: +cam.revisao || 0,
      paraTela: paraTela, paraPapel: paraPapel, eventoParaPapel: function (ev) { return paraPapel(ev.clientX, ev.clientY); }, visivel: visivel
    };
  }
  function vistaDe() {
    var E0 = E(), raw = E0 && E0.vista ? E0.vista() : null, v = raw ? criaVista(raw) : null;
    if (v) return v;
    if (!E0 || !E0.noPapel) return null;
    var a = $('area'); if (!a || !a.getBoundingClientRect) return null;
    var q = a.getBoundingClientRect(); if (!(q.width > 80 && q.height > 80)) return null;
    var f = function (x, y) { return E0.noPapel({ clientX: x, clientY: y }); };
    var o = f(q.left, q.top), u = f(q.left + 100, q.top), w = f(q.left, q.top + 100);
    var ax = (u.x - o.x) / 100, ay = (u.y - o.y) / 100, bx = (w.x - o.x) / 100, by = (w.y - o.y) / 100, dt = ax * by - ay * bx;
    if (!isFinite(dt) || Math.abs(dt) < 1e-12) return null;
    return criaVista({ fonte: 'fallback', area: q, a: by / dt, b: -ay / dt, c: -bx / dt, d: ax / dt,
      e: q.left - (by * o.x - bx * o.y) / dt, f: q.top - (-ay * o.x + ax * o.y) / dt });
  }

  var api = {
    D: function () { return E() && E().D(); },
    V: function () { return E() && E().V(); },
    vista: vistaDe,
    msg: function (t) { if (E()) E().msg(t); },
    desenha: function () { if (E()) E().desenha(); },
    noPapel: function (ev) { var v = vistaDe(); return v ? v.eventoParaPapel(ev) : E().noPapel(ev); },
    podeArrastarFolha: function (ev) { var E0 = E(); return !!(E0 && E0.gestoFolha && E0.gestoFolha(ev) && E0.moveVista); },
    moveVista: function (dx, dy) { var E0 = E(); if (!E0 || !E0.moveVista) return false; E0.moveVista(dx, dy); return true; },
    /* quadro atual e ir para um quadro (28/12, chaves de câmera); na janela de réguas não há quadros */
    Q: function () { return E() && E().Q ? E().Q() : 0; },
    vaiPara: function (i) { if (E() && E().vaiPara) E().vaiPara(i); },
    opcoes: function (id, padrao) {
      var D = api.D(); if (!D) return Object.assign({}, padrao || {});
      if (!D.extras || typeof D.extras !== 'object') D.extras = {};
      if (!D.extras[id] || typeof D.extras[id] !== 'object') D.extras[id] = JSON.parse(JSON.stringify(padrao || {}));
      else if (padrao) for (var k in padrao) if (!(k in D.extras[id])) D.extras[id][k] = JSON.parse(JSON.stringify(padrao[k]));
      return D.extras[id];
    },
    /* projeto mudou (as opções vão no próximo salvar; o Eizou salva sozinho a cada 3 min) */
    mudou: function () { api.desenha(); MODS.forEach(function (m) { if (m._sinc && ligado(m.id)) protegido(m, function () { m._sinc(); }); }); },
    camera: function () {
      var D = api.D(); if (!D) return { x: 0, y: 0, w: 1, h: 1 };
      var cam = MODS.find(function (m) { return m.id === 'camera'; });
      if (cam && ligado('camera') && cam.retangulo) { try { var r = cam.retangulo(api); if (r) return r; } catch (e) { /* esperado: câmera ainda sem projeto */ } }
      return { x: 0, y: 0, w: D.w, h: D.h };
    },
    tampa: function (fn, cursor) {
      /* 28/12: um modo de ajuste por vez — abrir outro fecha os que estavam abertos (antes ficavam dois "Pronto (Esc)") */
      if (fn && tampaAtiva && !_trocando) { _trocando = true; MODS.forEach(function (m) { if (m.id !== ultimoDono && m.editar) protegido(m, function () { m.editar(false); }); }); _trocando = false; }
      tampaAtiva = !!fn;
      var t = $('extTampa');
      if (!t) { t = document.createElement('div'); t.id = 'extTampa'; t.style.cssText = 'position:absolute;inset:0;z-index:5;display:none;touch-action:none'; ($('area') || document.body).appendChild(t); }
      t.onpointerdown = t.onpointermove = t.onpointerup = t.onpointercancel = t.ondblclick = t.oncontextmenu = null;
      if (!fn) { t.style.display = 'none'; return; }
      t.style.display = 'block'; t.style.cursor = cursor || 'move';
      var arr = false, pan = null;
      var ponto = function (ev) { var v = api.vista(); return v ? v.eventoParaPapel(ev) : api.noPapel(ev); };
      t.onpointerdown = function (ev) {
        /* 30/12: com o ajuste aberto, o arrasto da folha (botão do meio ou Espaço+arrastar) continua andando junto */
        if (api.podeArrastarFolha(ev)) { pan = { x: ev.clientX, y: ev.clientY }; arr = false; t.setPointerCapture(ev.pointerId); t.style.cursor = 'grabbing'; ev.preventDefault(); return; }
        if (ev.button === 1 || (ev.button === 0 && ev.getModifierState && ev.getModifierState(' '))) return;
        arr = true; t.setPointerCapture(ev.pointerId); fn('down', ponto(ev), ev);
      };
      t.onpointermove = function (ev) {
        if (pan) { var dx = ev.clientX - pan.x, dy = ev.clientY - pan.y; pan.x = ev.clientX; pan.y = ev.clientY; api.moveVista(dx, dy); return; }
        fn(arr ? 'move' : 'hover', ponto(ev), ev);
      };
      t.onpointerup = function (ev) { if (pan) { pan = null; t.style.cursor = cursor || 'move'; return; } if (!arr) return; arr = false; fn('up', ponto(ev), ev); };
      t.onpointercancel = function () { arr = false; pan = null; t.style.cursor = cursor || 'move'; };
      t.ondblclick = function (ev) { fn('dbl', ponto(ev), ev); };
      t.oncontextmenu = function (ev) { ev.preventDefault(); fn('ctx', ponto(ev), ev); };
      t.onwheel = function (ev) { var tela = $('tela'); if (tela) tela.dispatchEvent(new WheelEvent('wheel', ev)); ev.preventDefault(); };   // o zoom continua funcionando
    }
  };

  function protegido(m, fn) {
    try { return fn(); }
    catch (e) {
      ERROS[m.id] = (ERROS[m.id] || 0) + 1;
      console.warn('[eizou extras] ' + m.id + ':', e && e.message);
      if (ERROS[m.id] >= 3) { liga(m.id, false); montaUi(); api.msg('O módulo “' + m.nome + '” deu erro e foi desligado (painel Layout › Mais ações e módulos liga de novo).'); }
    }
  }

  /* ---------- interface: menu "Layout" e um painel "Layout" na direita ---------- */
  var menu = null, painel = null;
  /* 28/12 (pedido do Lucas: "era uma janela à parte, não um menu ali em cima"): o Layout fica só no painel flutuante.
   * As ações que estavam no menu e o ligar/desligar dos módulos vão para o fim do painel ("Mais ações e módulos").
   * Para voltar o menu de cima, troque MENU_EM_CIMA para true. */
  var MENU_EM_CIMA = false;
  function montaMenu() {
    var nav = $('menu'); if (!nav) return;
    if (!MENU_EM_CIMA) return montaAcoes();
    if (!menu) {
      menu = document.createElement('div'); menu.className = 'mi'; menu.id = 'extMenu';
      menu.innerHTML = '<span>Layout</span><div class="sub"></div>';
      var ajuda = [].slice.call(nav.querySelectorAll('.mi')).pop();
      nav.insertBefore(menu, ajuda && /Ajuda/.test(ajuda.textContent) ? ajuda : null);
    }
    var sub = menu.querySelector('.sub'); sub.innerHTML = '';
    var fecha = function () { menu.classList.remove('abre'); };
    var add = function (txt, fn, kbd) { var b = document.createElement('button'); b.innerHTML = '<span></span>' + (kbd ? '<kbd>' + kbd + '</kbd>' : ''); b.firstChild.textContent = txt; b.onclick = function () { fecha(); fn(); }; sub.appendChild(b); return b; };
    MODS.forEach(function (m) { if (ligado(m.id) && m.menu) protegido(m, function () { m.menu(add, api); }); });
    add('Painel do Layout', function () { mostraPainel(!painelAberto()); });
    add(tudoVisivel() ? 'Esconder todas as guias' : 'Mostrar as guias', trocaVisivel);
    if (sub.children.length) sub.appendChild(document.createElement('hr'));
    var tit = document.createElement('div'); tit.className = 'recTit'; tit.textContent = 'Módulos (ligar/desligar)'; tit.style.cssText = 'font-size:11px;color:var(--mu);padding:4px 10px 2px'; sub.appendChild(tit);
    MODS.forEach(function (m) {
      var b = add((ligado(m.id) ? '✓ ' : '   ') + m.nome, function () { liga(m.id, !ligado(m.id)); ERROS[m.id] = 0; montaUi(); api.tampa(null); api.desenha(); api.msg(m.nome + (ligado(m.id) ? ' ligado.' : ' desligado.')); });
      b.title = m.desc || '';
    });
    /* o menu de cima do Eizou abre com clique e troca ao passar o mouse; este segue o mesmo jeito */
    var sp = menu.querySelector('span');
    sp.onclick = function (e) { e.stopPropagation(); var on = !menu.classList.contains('abre'); [].forEach.call(nav.querySelectorAll('.mi'), function (x) { x.classList.remove('abre'); }); if (on) menu.classList.add('abre'); };
  }
  /* painel flutuante por cima da tela (a coluna da direita já está cheia): arrasta pelo título, lembra onde ficou */
  var lembra = function (k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem('eizou.ext.' + k) || 'null'); localStorage.setItem('eizou.ext.' + k, JSON.stringify(v)); } catch (e) { return null; /* esperado: sem localStorage */ } };
  /* .painel tem display:flex no CSS do Eizou, que passa por cima do atributo hidden: esconde pelo style (28/12, o ✕ não fechava) */
  function mostraPainel(on, semLembrar) { if (!painel) return; painel.hidden = !on; painel.style.display = on ? '' : 'none'; if (!semLembrar) lembra('painelAberto', on); if (botao) botao.classList.toggle('on', on); }
  function painelAberto() { return !!painel && painel.style.display !== 'none'; }
  /* chave geral: esconde todas as guias da tela sem mexer nas opções de cada uma */
  var KV = function () { return 'visivel'; };
  var tudoVisivel = function () { return window.EizouOverlay ? window.EizouOverlay.ligado() : lembra(KV()) !== false; };
  /* 28/12 (remake): olho de linha no lugar de 👁/🚫 */
  var OLHO = '<svg viewBox="0 0 24 24" style="width:14px;height:14px;display:block;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>', OLHO_F = '<svg viewBox="0 0 24 24" style="width:14px;height:14px;display:block;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round"><path d="M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7c1.8 0 3.4-.5 4.7-1.3M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  /* 29/12: na janela de réguas o olho liga/desliga o overlay inteiro (window.EizouOverlay, em reguas/app.js) */
  function pintaOlho() { var o = $('extOlho'), v = tudoVisivel(), ov = window.EizouOverlay; if (!o) return; o.innerHTML = v ? OLHO : OLHO_F; o.title = ov ? (v ? 'Desligar o overlay' : 'Ligar o overlay') : v ? 'Esconder todas as guias da tela' : 'Mostrar as guias de novo'; o.setAttribute('aria-label', o.title); o.setAttribute('aria-pressed', v ? 'true' : 'false'); }
  function trocaVisivel() {
    if (window.EizouOverlay) { fechaAjustes(); window.EizouOverlay.troca(); return; }
    lembra(KV(), !tudoVisivel()); pintaOlho(); fechaAjustes(); montaMenu(); api.desenha(); api.msg(tudoVisivel() ? 'Guias do Layout visíveis.' : 'Guias do Layout escondidas.');
  }
  var botao = null;
  function montaPainel() {
    var area = $('area'); if (!area) return;
    if (!painel) {
      painel = document.createElement('section'); painel.className = 'painel'; painel.id = 'extPainel';
      painel.style.cssText = 'position:absolute;z-index:6;width:236px;right:10px;top:10px;box-shadow:0 4px 16px rgba(0,0,0,.28);max-height:calc(100% - 20px)';
      painel.innerHTML = '<div class="ptit" style="cursor:move">Layout<span style="position:absolute;right:4px;top:0;display:flex;gap:2px"><button id="extOlho" style="border:0;background:none;cursor:pointer;font-size:12px"></button><button id="extMin" title="Recolher" style="border:0;background:none;cursor:pointer;padding:0"><svg viewBox="0 0 24 24"><path d="M6 12h12"/></svg></button><button id="extFecha" title="Fechar o painel (as guias continuam; o olho esconde elas)" style="border:0;background:none;cursor:pointer;padding:0"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg></button></span></div><div class="pcorpo" id="extCorpo" style="overflow:auto;max-height:calc(100vh - 220px)"></div>';
      area.appendChild(painel);
      var pos = lembra('painelPos'); if (pos) { painel.style.left = pos[0] + 'px'; painel.style.top = pos[1] + 'px'; painel.style.right = 'auto'; }
      var t = painel.querySelector('.ptit');
      t.addEventListener('pointerdown', function (ev) {
        if (ev.target.closest('button')) return;
        var r = painel.getBoundingClientRect(), ra = area.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
        t.setPointerCapture(ev.pointerId);
        t.onpointermove = function (e) { var x = Math.max(0, Math.min(ra.width - 60, e.clientX - ra.left - dx)), y = Math.max(0, Math.min(ra.height - 24, e.clientY - ra.top - dy)); painel.style.left = x + 'px'; painel.style.top = y + 'px'; painel.style.right = 'auto'; };
        t.onpointerup = function () { t.onpointermove = t.onpointerup = null; lembra('painelPos', [parseInt(painel.style.left, 10) || 0, parseInt(painel.style.top, 10) || 0]); };
      });
      $('extFecha').onclick = function () { mostraPainel(false); };
      $('extOlho').onclick = trocaVisivel; pintaOlho();
      $('extMin').onclick = function () { var c = $('extCorpo'), min = c.style.display !== 'none'; c.style.display = min ? 'none' : ''; $('extMin').innerHTML = min ? '<svg viewBox="0 0 24 24"><path d="M6 12h12M12 6v12"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M6 12h12"/></svg>'; $('extMin').title = min ? 'Abrir' : 'Recolher'; lembra('painelMin', min); };
      if (lembra('painelMin') === true) { setTimeout(function () { $('extMin').click(); }, 0); }
      /* botão na barra de cima (régua com câmera) */
      var barra = $('barra');
      if (barra) {
        botao = document.createElement('button'); botao.className = 'ic'; botao.id = 'bLayout'; botao.title = 'Layout: câmera, guias de composição e perspectiva';
        botao.innerHTML = '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="1"/><rect x="7" y="8" width="10" height="8" stroke-dasharray="2 1.5"/><path d="M12 10.5v3M10.5 12h3"/></svg>';
        botao.onclick = function () { mostraPainel(!painelAberto()); };
        var ajuda = $('bAjuda'); barra.insertBefore(botao, ajuda || null);
      }
      mostraPainel(window.EizouExtrasSemLembrar ? false : lembra('painelAberto') !== false, !!window.EizouExtrasSemLembrar);
    }
    var corpo = $('extCorpo'); corpo.innerHTML = ''; OLHOS = [];
    MODS.forEach(function (m) {
      if (!ligado(m.id) || !m.painel) return;
      /* 28/12 (organização do Layout): cada módulo é uma seção que abre/fecha (lembra), com o "Mostrar" virando um olho no título */
      var box = document.createElement('div'); box.className = 'extBox'; box.dataset.mod = m.id;
      var h = document.createElement('div'); h.className = 'extSec';
      h.innerHTML = '<span class="extSeta"></span><span class="extNome"></span><button type="button" class="extOlhoSec" hidden></button>';
      h.querySelector('.extNome').textContent = NOME_SEC[m.id] || m.nome;
      var corpoMod = document.createElement('div'); corpoMod.className = 'extMod';
      box.appendChild(h); box.appendChild(corpoMod); corpo.appendChild(box);
      var ab = lembra('sec.' + m.id); if (ab == null) ab = m.id === 'camera' || m.id === 'predef';
      box.classList.toggle('fechada', !ab);
      h.onclick = function (e) { if (e.target.closest('.extOlhoSec')) return; var f = !box.classList.contains('fechada'); box.classList.toggle('fechada', f); lembra('sec.' + m.id, !f); };
      protegido(m, function () { m.painel(corpoMod, api); });
      arruma(m.id, corpoMod, h);
    });
  }
  /* nomes curtos das seções (o nome do módulo continua o mesmo em Módulos) */
  var NOME_SEC = { guias: 'Composição', persp: 'Perspectiva (pontos de fuga)', perspObj: 'Objetos 3D', perspDetecta: 'Detectar perspectiva', reguas: 'Réguas' };
  /* limpa o que se repete dentro do painel, sem mexer no código de cada módulo */
  function arruma(id, el, h) {
    /* "Mostrar" / "Mostrar a câmera" → olho no título da seção */
    var mostra = [].filter.call(el.querySelectorAll('label.chk'), function (l) { return /^\s*Mostrar( a câmera)?\s*$/.test(l.textContent); })[0];
    var cb = mostra && mostra.querySelector('input[type=checkbox]');
    if (cb) {
      mostra.style.display = 'none';
      var olho = h.querySelector('.extOlhoSec'); olho.hidden = false;
      var pinta = function () { olho.innerHTML = cb.checked ? OLHO : OLHO_F; olho.classList.toggle('off', !cb.checked); olho.title = cb.checked ? 'Esconder da tela' : 'Mostrar na tela'; };
      olho.onclick = function () { cb.click(); pinta(); };
      cb.addEventListener('change', pinta); pinta();
      OLHOS.push(pinta);
    }
    /* nomes que se confundiam com outra seção */
    [].forEach.call(el.querySelectorAll('label.chk'), function (l) {
      var t = l.lastChild; if (!t || t.nodeType !== 3) return;
      if (id === 'camera' && /^\s*Centro\s*$/.test(t.textContent)) t.textContent = ' Mira do centro';
      if (id === 'guias' && /^\s*Centro\s*$/.test(t.textContent)) t.textContent = ' Cruz do meio';
    });
    /* réguas: caixa/cilindro já estão em Objetos 3D */
    if (id === 'reguas' && ligado('perspObj')) [].forEach.call(el.querySelectorAll('[data-s3]'), function (b) { var p = b.parentNode; b.remove(); if (p && !p.children.length) p.remove(); });
  }
  var OLHOS = [];
  setInterval(function () { OLHOS.forEach(function (f) { try { f(); } catch (e) { /* esperado: seção refeita */ } }); }, 600);
  /* 28/12: as ações do antigo menu de cima já são botões nas seções; aqui fica só ligar/desligar módulos (seção fechada no fim) */
  function montaAcoes() {
    var corpo = $('extCorpo'); if (!corpo) return;
    var velho = $('extAcoes'); if (velho) velho.remove();
    var box = document.createElement('div'); box.className = 'extBox extModulos'; box.id = 'extAcoes';
    box.innerHTML = '<div class="extSec"><span class="extSeta"></span><span class="extNome">Módulos</span></div><div class="extMod"><div class="extDica">Desligar tira a seção e as guias dela.</div></div>';
    var ab = lembra('sec.modulos') === true; box.classList.toggle('fechada', !ab);
    box.firstChild.onclick = function () { var f = !box.classList.contains('fechada'); box.classList.toggle('fechada', f); lembra('sec.modulos', !f); };
    var lista = box.lastChild;
    MODS.forEach(function (m) {
      var l = document.createElement('label'); l.className = 'chk'; l.title = m.desc || '';
      l.innerHTML = '<input type="checkbox"' + (ligado(m.id) ? ' checked' : '') + '> <span></span>'; l.lastChild.textContent = m.nome;
      l.firstChild.onchange = function () { liga(m.id, this.checked); ERROS[m.id] = 0; montaUi(); api.tampa(null); api.desenha(); api.msg(m.nome + (ligado(m.id) ? ' ligado.' : ' desligado.')); };
      lista.appendChild(l);
    });
    corpo.appendChild(box);
  }
  /* visual do painel (28/12): seções que abrem/fecham, linhas alinhadas, nada passando da borda */
  (function () {
    if (typeof document.createElement !== 'function' || !document.head) return;   // testes sem página
    var st = document.createElement('style'); st.id = 'extEstilo';
    st.textContent = '#extPainel,html.compacto #extPainel{width:300px!important;overflow:hidden}' +
      '#extCorpo{scrollbar-width:thin}#extCorpo::-webkit-scrollbar{width:6px}#extCorpo::-webkit-scrollbar-track{background:transparent}#extCorpo::-webkit-scrollbar-thumb{background:var(--bd);border-radius:3px}#extCorpo::-webkit-scrollbar-thumb:hover{background:var(--mu)}#extCorpo::-webkit-scrollbar-button{display:none;height:0}' +
      '#extPainel .ptit{justify-content:flex-start;padding:3px 8px;font-weight:600;color:var(--tx)}' +
      '#extPainel .ptit button{color:var(--mu);width:20px;height:18px;display:grid;place-items:center;border-radius:3px}#extPainel .ptit button:hover{background:var(--hov);color:var(--tx)}' +
      '#extPainel .ptit svg{width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
      '#extCorpo{padding:0!important;overflow-x:hidden!important}' +
      '#extPainel .extBox{border-top:1px solid var(--bd2)}#extPainel .extBox:first-child{border-top:0}' +
      '#extPainel .extSec{display:flex;align-items:center;gap:6px;padding:5px 8px;cursor:var(--cur-p,pointer);user-select:none;font-weight:600;font-size:11.5px}' +
      '#extPainel .extSec:hover{background:var(--hov)}' +
      '#extPainel .extSeta{width:5px;height:5px;border-right:1.5px solid var(--mu);border-bottom:1.5px solid var(--mu);transform:rotate(45deg);margin:0 2px 2px}' +
      '#extPainel .fechada .extSeta{transform:rotate(-45deg);margin-bottom:0}' +
      '#extPainel .extNome{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '#extPainel .extOlhoSec{border:0;background:none;color:var(--tx2);width:22px;height:18px;display:grid;place-items:center;border-radius:3px;padding:0;cursor:var(--cur-p,pointer)}#extPainel .extOlhoSec.off{color:var(--mu2)}#extPainel .extOlhoSec:hover{background:var(--sel)}' +
      '#extPainel .fechada>.extMod{display:none}' +
      '#extPainel .extMod{padding:0 8px 8px 20px;min-width:0}' +
      '#extPainel .extMod label:not(.chk){display:grid;grid-template-columns:92px minmax(0,1fr) auto;align-items:center;gap:6px;margin:3px 0}' +
      '#extPainel .extMod label:not(.chk) input[type=range],#extPainel .extMod label:not(.chk) select,#extPainel .extMod label:not(.chk) input[type=number]{width:100%;min-width:0;box-sizing:border-box}' +
      '#extPainel .extMod label:not(.chk) input[type=color]{width:34px;height:18px;padding:0;justify-self:start}' +
      '#extPainel .extMod label:not(.chk):has(input[type=color]){grid-template-columns:92px 34px minmax(0,1fr)}' +
      '#extPainel .extMod label:not(.chk)>span{min-width:30px;text-align:right;color:var(--mu);font-variant-numeric:tabular-nums}' +
      '#extPainel .extMod label.chk{display:flex;margin:3px 0}' +
      '#extPainel .extMod>div[style*="flex"]{gap:3px!important;margin:4px 0}' +
      '#extPainel .extMod button{flex:1 1 auto}#extPainel .extMod .poLista button{flex:none}' +
      '#extPainel .extMod button.on{background:var(--sel);border-color:var(--hovb)}' +
      '#extPainel .extMod>div[style*="font-weight:600"]{margin-top:8px!important;color:var(--tx2)}' +
      '#extPainel .extMod [data-lista]{color:var(--mu)}' +
      '#extPainel [data-mod=guias]:not(.fechada) .extMod{display:grid;grid-template-columns:1fr 1fr;column-gap:6px}#extPainel [data-mod=guias] .extMod>:not(label.chk){grid-column:1/-1}' +
      '#extPainel .extDica{font-size:10.5px;color:var(--mu);margin:2px 0 4px}' +
      '#extPainel .extModulos label.chk span{white-space:nowrap}';
    document.head.appendChild(st);
  })();
  function montaUi() { montaPainel(); montaMenu(); }
  /* Janela › Layout abre/fecha o painel */
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('#menu [data-cmd=layoutPainel]'); if (b) mostraPainel(!painelAberto()); });
  var _pronto = false;
  function quandoPronto() { if (_pronto) return; _pronto = true; montaUi(); }

  /* modos de ajuste (28/12, Lucas: "é estranho voltar a desenhar, preciso clicar no olhinho duas vezes"):
   * Esc fecha todos de uma vez, escolher uma ferramenta na barra da esquerda também, e só um fica aberto por vez. */
  var tampaAtiva = false, _trocando = false, ultimoDono = null;
  function fechaAjustes() { api.tampa(null); MODS.forEach(function (m) { if (m.editar) protegido(m, function () { m.editar(false); }); }); api.desenha(); }
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('pointerdown', function (e) { var b = e.target.closest && e.target.closest('#extPainel .extBox'); if (b) ultimoDono = b.dataset.mod; }, true);
    window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && tampaAtiva) { e.stopPropagation(); e.preventDefault(); fechaAjustes(); api.msg('Pronto: de volta ao desenho.'); } }, true);
    document.addEventListener('click', function (e) { if (tampaAtiva && e.target.closest && e.target.closest('#ferr button, #ferr .ic, #ferr [data-f]')) fechaAjustes(); }, true);
  }
  window.EizouExtras = {
    api: api,
    registra: function (m) {
      if (!m || !m.id || MODS.some(function (x) { return x.id === m.id; })) return;
      MODS.push(m);
      if (_pronto) montaUi();
    },
    /* chamado pelo Eizou no fim de cada desenho da tela, com a matriz do papel já aplicada */
    desenha: function (tx, z, tocando) {
      if (!api.D() || !tudoVisivel()) return;
      MODS.forEach(function (m) {
        if (!ligado(m.id) || !m.desenha) return;
        tx.save();
        protegido(m, function () { m.desenha(tx, api, z || 1, !!tocando); });
        tx.restore();
      });
    },
    /* 30/12: ponteiro direto nas guias (sem abrir "Mover pontos"). O módulo que pegar o clique ganha o arrasto;
     * se ninguém pegar, o Eizou segue com a ferramenta normal. A tampa do modo ajustar continua tendo prioridade. */
    ponteiro: function (tipo, ev) {
      if (!api.D() || !tudoVisivel() || tampaAtiva) return false;
      var v = vistaDe(), p = v ? v.eventoParaPapel(ev) : api.noPapel(ev);
      for (var i = 0; i < MODS.length; i++) {
        var m = MODS[i]; if (!ligado(m.id) || !m.ponteiro) continue;
        var pegou = false;
        protegido(m, function () { pegou = !!m.ponteiro(tipo, p, ev, api); });
        if (pegou) return true;
      }
      return false;
    },
    /* projeto trocou (aba, abrir, novo): os painéis releem as opções */
    projetoMudou: function () { if (_pronto) { montaPainel(); montaMenu(); } },
    modulos: function () { return MODS.map(function (m) { return { id: m.id, nome: m.nome, ligado: ligado(m.id) }; }); },
    mostraPainel: function (on, semLembrar) { if (!painel) montaUi(); mostraPainel(on, semLembrar); },
    paraEdicao: function () { fechaAjustes(); },
    remonta: function () { montaUi(); },
    pintaOlho: function () { pintaOlho(); },
    /* "Limpar" (29/12): cada módulo joga fora o que guarda fora do D.extras (ex.: as retas do Detectar perspectiva) */
    limpa: function () { fechaAjustes(); MODS.forEach(function (m) { if (m.limpa) protegido(m, function () { m.limpa(api); }); }); },
    /* exportar pela câmera (28/12): o retângulo da câmera em cada quadro, com os movimentos; null sem câmera ligada */
    cameraEm: function (qi) { var cam = MODS.find(function (m) { return m.id === 'camera'; }); if (!cam || !ligado('camera') || !cam.retanguloEm) return null; var r = null; protegido(cam, function () { r = cam.retanguloEm(api, qi); }); return r; }
  };
  /* os módulos carregam logo depois deste arquivo; a interface monta quando a página termina de carregar */
  if (document.readyState === 'complete') setTimeout(quandoPronto, 0);
  else window.addEventListener('load', quandoPronto);
  /* troca de projeto: o Eizou não avisa, então olhamos se o D mudou (barato: só compara a referência) */
  var ultimoD = null;
  setInterval(function () { var D = api.D(); if (D && D !== ultimoD) { ultimoD = D; window.EizouExtras.projetoMudou(); } }, 700);
})();
