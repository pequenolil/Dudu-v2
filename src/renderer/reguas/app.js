/* Réguas por cima da tela (28/12): faz de conta que a tela inteira é o "papel" do Eizou, para os mesmos módulos de
 * extras/ (câmera, guias, perspectiva, réguas) desenharem aqui. Coordenadas = pixels da tela, zoom 1.
 * Este arquivo carrega antes dos módulos: cria o "Eizou de mentira" e o bloco de predefinições (o menu tipo
 * Lazy Nezumi: lista, salvar, um atalho Ctrl+Alt+1…9 para cada). */
(function () {
  'use strict';
  window.EizouExtrasSemLembrar = true;   // o painel daqui não mexe no "painel aberto" do Eizou
  var R = window.reguasApi, tela = document.getElementById('tela'), tx = tela.getContext('2d');
  var D = { w: innerWidth, h: innerHeight, extras: {} }, V = { x: 0, y: 0, z: 1, rot: 0, flip: false }, pedido = 0, ultimo = '';
  var T = { e: 1, x: 0, y: 0 };   // 30/12: tracking › etapa 2 — só na memória, nunca em D.extras/reguas.atual
  var EST = { predef: [], auto: 'clip', atalhos: {} };
  function msg(t) { var e = document.getElementById('msg'); e.textContent = t; e.style.display = 'block'; clearTimeout(msg.t); msg.t = setTimeout(function () { e.style.display = 'none'; }, 3500); }
  function desenhaJa() {
    pedido = 0;
    var dpr = window.devicePixelRatio || 1;
    D.w = innerWidth; D.h = innerHeight;
    if (tela.width !== Math.round(D.w * dpr) || tela.height !== Math.round(D.h * dpr)) { tela.width = Math.round(D.w * dpr); tela.height = Math.round(D.h * dpr); }
    tx.setTransform(1, 0, 0, 1, 0, 0); tx.clearRect(0, 0, tela.width, tela.height); tx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tx.transform(T.e, 0, 0, T.e, T.x, T.y); V.z = T.e;
    if (window.EizouExtras) window.EizouExtras.desenha(tx, T.e, false);
    /* guarda o que mudou (meio segundo depois de parar de mexer) */
    var s = JSON.stringify(D.extras || {});
    if (s !== ultimo) { ultimo = s; clearTimeout(desenhaJa.g); desenhaJa.g = setTimeout(function () { if (R) R.gravar(D.extras); }, 500); }
  }
  function desenha() { if (!pedido) pedido = requestAnimationFrame(desenhaJa); }
  window.addEventListener('resize', desenha);
  function vistaOverlay() {
    var q = tela.getBoundingClientRect ? tela.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    return { fonte: 'reguas', area: { left: q.left, top: q.top, right: q.left + q.width, bottom: q.top + q.height, width: q.width, height: q.height },
      a: T.e, b: 0, c: 0, d: T.e, e: T.x, f: T.y, escala: T.e, rot: 0, flip: false, dpr: window.devicePixelRatio || 1, papel: { w: D.w, h: D.h } };
  }
  window.EizouAPI = { D: function () { return D; }, V: function () { return V; }, Q: function () { return 0; }, desenha: desenha, msg: msg, vista: vistaOverlay,
    noPapel: function (ev) { return { x: (ev.clientX - T.x) / T.e, y: (ev.clientY - T.y) / T.e }; }, tocando: function () { return false; } };
  /* 29/12: o olho do painel Layout, aqui, é o liga/desliga do overlay (o nucleo.js pergunta por este objeto) */
  var LIG = true;
  window.EizouOverlay = { ligado: function () { return LIG; },
    troca: function () { var v = !LIG; window.Reguas.ligado(v); if (R && R.ligar) R.ligar(v); msg(v ? 'Overlay ligado.' : 'Overlay desligado. O olho liga de novo.'); } };
  window.Reguas = {
    ligado: function (v) { LIG = v; if (window.EizouExtras) window.EizouExtras.pintaOlho(); desenha(); },
    aplica: function (e) { EST = e || EST; D.extras = (e && e.atual) || {}; ultimo = JSON.stringify(D.extras); if (window.EizouExtras) window.EizouExtras.remonta(); desenha(); },
    estado: function () { return EST; }, D: D, desenha: desenha, msg: msg,
    /* 30/12: tracking › etapa 2 — ler e trocar a transformação da folha (mantém as réguas no lugar salvo) */
    T: function () { return { e: T.e, x: T.x, y: T.y }; },
    aplicaT: function (t) {
      if (!t || !(t.e > 0.02) || !isFinite(t.e) || !isFinite(t.x) || !isFinite(t.y)) return false;
      T.e = t.e; T.x = t.x; T.y = t.y; V.z = T.e; desenha(); return true;
    }
  };

  /* bloco de predefinições (fica em cima no painel) */
  var ui = {};
  function lista() {
    if (!ui.el) return;
    var L = ui.el.querySelector('.predefs');
    L.innerHTML = (EST.predef || []).map(function (p, i) { return '<button data-u="' + i + '" title="' + (i < 9 ? 'Ctrl+Alt+' + (i + 1) : '') + ' · botão direito apaga">' + (i < 9 ? '<b>' + (i + 1) + '</b> · ' : '') + p.nome.replace(/[<>&]/g, '') + '</button>'; }).join('') || '<small style="color:var(--mu)">Nenhuma ainda. Ajuste as guias e salve.</small>';
    var a = ui.el.querySelector('[data-auto]'); if (a) a.value = EST.auto || 'clip';
  }
  window.EizouExtras.registra({
    id: 'predef', nome: 'Predefinições', desc: 'Guardar e trocar conjuntos de réguas (Ctrl+Alt+1…9)',
    painel: function (el) {
      el.insertAdjacentHTML('beforeend', '<div class="predefs"></div>' +
        '<div style="display:flex;gap:4px;margin:4px 0"><button data-a="salvar">Salvar como…</button><button data-a="limpar" title="Tira todas as guias e réguas da tela">Limpar</button></div>' +
        '<label title="Quando as réguas aparecem">Aparecer <select data-auto><option value="clip">só com o Clip Studio na frente</option><option value="desenho">com qualquer programa de desenho</option><option value="sempre">sempre</option></select></label>' +
        '<div style="display:flex;gap:4px;margin-top:4px"><button data-a="pronto" style="flex:1;font-weight:600">Pronto (deixar o clique passar)</button></div>');
      ui.el = el; lista();
      el.addEventListener('click', function (e) {
        var t = e.target.closest('button'); if (!t) return;
        if (t.dataset.u) R.usarPredef(+t.dataset.u).then(function () { return R.estado(); }).then(window.Reguas.aplica);
        if (t.dataset.a === 'salvar') window.perguntaNome('Nome da predefinição (ex.: Clip — corte 12):').then(function (n) { if (!n) return; R.salvarPredef(n, D.extras).then(function (r) { if (r && r.ok) { EST.predef = r.predef; lista(); msg('Guardado. ' + (r.predef.length <= 9 ? 'Atalho: Ctrl+Alt+' + r.predef.length : '')); } }); });
        if (t.dataset.a === 'limpar') { D.extras = { camera: { on: false }, guias: {}, persp: { on: true, pts: [] }, reguas: { on: true, lista: [] } }; window.EizouExtras.limpa(); window.EizouExtras.remonta(); desenha(); }
        if (t.dataset.a === 'pronto') R.editar(false);
      });
      el.addEventListener('contextmenu', function (e) { var t = e.target.closest('[data-u]'); if (!t) return; e.preventDefault(); var p = EST.predef[+t.dataset.u]; if (p && confirmaSimples('Apagar “' + p.nome + '”?')) R.apagarPredef(p.nome).then(function (r) { EST.predef = r.predef; lista(); }); });
      el.addEventListener('change', function (e) { if (e.target.dataset.auto != null) R.auto(e.target.value).then(function (s) { EST.auto = s.auto; }); });
    },
    _sinc: lista
  });
  /* perguntas sem prompt()/confirm() (no Electron não existem / travam a janela): um campinho dentro do painel */
  window.perguntaNome = function (titulo) {
    return new Promise(function (ok) {
      var box = document.createElement('div'); box.style.cssText = 'margin:4px 0;display:flex;gap:4px';
      box.innerHTML = '<input style="flex:1;min-width:0" placeholder="' + titulo.replace(/"/g, '') + '"><button>OK</button>';
      ui.el.appendChild(box); var i = box.querySelector('input'); i.focus();
      var fim = function (v) { box.remove(); ok(v); };
      box.querySelector('button').onclick = function () { fim(i.value.trim()); };
      i.onkeydown = function (e) { e.stopPropagation(); if (e.key === 'Enter') fim(i.value.trim()); if (e.key === 'Escape') fim(''); };
    });
  };
  var _arma = null;
  function confirmaSimples(t) { if (_arma === t) { _arma = null; return true; } _arma = t; msg(t + ' (botão direito de novo para confirmar)'); setTimeout(function () { _arma = null; }, 3000); return false; }
})();
