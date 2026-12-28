/* Extras do Eizou (28/12, pedido do Lucas: "em módulos separados, fácil de desfazer sem quebrar o que já funciona").
 *
 * Cada ferramenta nova (câmera, guias de composição, perspectiva…) é um arquivo em extras/ que se registra aqui.
 * O Eizou (bancada.js) só sabe de duas coisas: chama EizouExtras.desenha() no fim do desenho da tela e guarda
 * D.extras no projeto. Os módulos NUNCA mexem nos desenhos: só desenham por cima (guias) e guardam as próprias
 * opções em D.extras[id].
 *
 * Para desligar um módulo: menu Layout › Módulos (fica guardado). Para tirar de vez: apagar a linha <script> dele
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

  var api = {
    D: function () { return E() && E().D(); },
    V: function () { return E() && E().V(); },
    msg: function (t) { if (E()) E().msg(t); },
    desenha: function () { if (E()) E().desenha(); },
    noPapel: function (ev) { return E().noPapel(ev); },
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
      var t = $('extTampa');
      if (!t) { t = document.createElement('div'); t.id = 'extTampa'; t.style.cssText = 'position:absolute;inset:0;z-index:5;display:none;touch-action:none'; ($('area') || document.body).appendChild(t); }
      t.onpointerdown = t.onpointermove = t.onpointerup = t.ondblclick = t.oncontextmenu = null;
      if (!fn) { t.style.display = 'none'; return; }
      t.style.display = 'block'; t.style.cursor = cursor || 'move';
      var arr = false;
      t.onpointerdown = function (ev) { if (ev.button === 1 || (ev.button === 0 && ev.getModifierState && ev.getModifierState(' '))) return; arr = true; t.setPointerCapture(ev.pointerId); fn('down', api.noPapel(ev), ev); };
      t.onpointermove = function (ev) { fn(arr ? 'move' : 'hover', api.noPapel(ev), ev); };
      t.onpointerup = function (ev) { if (!arr) return; arr = false; fn('up', api.noPapel(ev), ev); };
      t.ondblclick = function (ev) { fn('dbl', api.noPapel(ev), ev); };
      t.oncontextmenu = function (ev) { ev.preventDefault(); fn('ctx', api.noPapel(ev), ev); };
      t.onwheel = function (ev) { var tela = $('tela'); if (tela) tela.dispatchEvent(new WheelEvent('wheel', ev)); ev.preventDefault(); };   // o zoom continua funcionando
    }
  };

  function protegido(m, fn) {
    try { return fn(); }
    catch (e) {
      ERROS[m.id] = (ERROS[m.id] || 0) + 1;
      console.warn('[eizou extras] ' + m.id + ':', e && e.message);
      if (ERROS[m.id] >= 3) { liga(m.id, false); montaUi(); api.msg('O módulo “' + m.nome + '” deu erro e foi desligado (menu Layout › Módulos liga de novo).'); }
    }
  }

  /* ---------- interface: menu "Layout" e um painel "Layout" na direita ---------- */
  var menu = null, painel = null;
  function montaMenu() {
    var nav = $('menu'); if (!nav) return;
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
  var KV = function () { return window.EizouExtrasSemLembrar ? 'visivelTela' : 'visivel'; };   // a janela de réguas tem a chave dela
  var tudoVisivel = function () { return lembra(KV()) !== false; };
  function trocaVisivel() { lembra(KV(), !tudoVisivel()); var o = $('extOlho'); if (o) { o.textContent = tudoVisivel() ? '👁' : '🚫'; o.title = tudoVisivel() ? 'Esconder todas as guias da tela' : 'Mostrar as guias de novo'; } api.tampa(null); montaMenu(); api.desenha(); api.msg(tudoVisivel() ? 'Guias do Layout visíveis.' : 'Guias do Layout escondidas.'); }
  var botao = null;
  function montaPainel() {
    var area = $('area'); if (!area) return;
    if (!painel) {
      painel = document.createElement('section'); painel.className = 'painel'; painel.id = 'extPainel';
      painel.style.cssText = 'position:absolute;z-index:6;width:236px;right:10px;top:10px;box-shadow:0 4px 16px rgba(0,0,0,.28);max-height:calc(100% - 20px)';
      painel.innerHTML = '<div class="ptit" style="cursor:move">Layout<span style="position:absolute;right:4px;top:0;display:flex;gap:2px"><button id="extOlho" style="border:0;background:none;cursor:pointer;font-size:12px"></button><button id="extMin" title="Recolher" style="border:0;background:none;cursor:pointer;font-size:13px;line-height:1">–</button><button id="extFecha" title="Fechar o painel (as guias continuam; o 👁 esconde elas)" style="border:0;background:none;cursor:pointer;font-size:12px">✕</button></span></div><div class="pcorpo" id="extCorpo" style="overflow:auto;max-height:calc(100vh - 220px)"></div>';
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
      $('extOlho').onclick = trocaVisivel; $('extOlho').textContent = tudoVisivel() ? '👁' : '🚫'; $('extOlho').title = tudoVisivel() ? 'Esconder todas as guias da tela' : 'Mostrar as guias de novo';
      $('extMin').onclick = function () { var c = $('extCorpo'), min = c.style.display !== 'none'; c.style.display = min ? 'none' : ''; $('extMin').textContent = min ? '+' : '–'; $('extMin').title = min ? 'Abrir' : 'Recolher'; lembra('painelMin', min); };
      if (lembra('painelMin') === true) { setTimeout(function () { $('extMin').click(); }, 0); }
      /* botão na barra de cima (régua com câmera) */
      var barra = $('barra');
      if (barra) {
        botao = document.createElement('button'); botao.className = 'ic'; botao.id = 'bLayout'; botao.title = 'Layout: câmera, guias de composição e perspectiva';
        botao.innerHTML = '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="1"/><rect x="7" y="8" width="10" height="8" stroke-dasharray="2 1.5"/><path d="M12 10.5v3M10.5 12h3"/></svg>';
        botao.onclick = function () { mostraPainel(!painelAberto()); };
        var ajuda = $('bAjuda'); barra.insertBefore(botao, ajuda || null);
      }
      mostraPainel(window.EizouExtrasSemLembrar ? false : lembra('painelAberto') === true, !!window.EizouExtrasSemLembrar);
    }
    var corpo = $('extCorpo'); corpo.innerHTML = '';
    MODS.forEach(function (m) {
      if (!ligado(m.id) || !m.painel) return;
      var box = document.createElement('div'); box.className = 'extBox'; box.dataset.mod = m.id;
      box.style.cssText = 'border-top:1px solid var(--bd2);padding:4px 0 2px';
      var h = document.createElement('div'); h.textContent = m.nome; h.style.cssText = 'font-weight:600;font-size:11.5px;margin:2px 0'; box.appendChild(h);
      corpo.appendChild(box);
      protegido(m, function () { m.painel(box, api); });
    });
    if (corpo.firstChild) corpo.firstChild.style.borderTop = '0';
  }
  function montaUi() { montaMenu(); montaPainel(); }
  var _pronto = false;
  function quandoPronto() { if (_pronto) return; _pronto = true; montaUi(); }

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
    /* projeto trocou (aba, abrir, novo): os painéis releem as opções */
    projetoMudou: function () { if (_pronto) montaPainel(); },
    modulos: function () { return MODS.map(function (m) { return { id: m.id, nome: m.nome, ligado: ligado(m.id) }; }); },
    mostraPainel: function (on, semLembrar) { if (!painel) montaUi(); mostraPainel(on, semLembrar); },
    paraEdicao: function () { api.tampa(null); MODS.forEach(function (m) { if (m.editar) protegido(m, function () { m.editar(false); }); }); },
    remonta: function () { montaUi(); },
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
