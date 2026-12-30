/* Réguas por cima da tela: depois que os módulos carregaram — pega o estado do Du-Du e liga o modo ajustar/ver. */
(function () {
  'use strict';
  var R = window.reguasApi; if (!R || !window.Reguas) return;
  var ultimo = null, arrastando = false, querendo = null;
  function quero(on) {
    on = !!on; if (on === querendo) return;
    querendo = on; if (R.mouseAlca) R.mouseAlca(on).catch(function () { /* esperado: janela fechando */ });
  }
  function reavalia(ev) {
    if (document.body.classList.contains('edita') || !window.EizouExtras || !window.EizouExtras.ponteiro) { quero(false); return; }
    if (ev) ultimo = { clientX: ev.clientX, clientY: ev.clientY };
    if (!ultimo) { quero(false); return; }
    var sobre = window.EizouExtras.ponteiro('hover', ultimo);
    quero(sobre);
    if (!arrastando) document.documentElement.style.cursor = sobre ? 'grab' : '';
  }
  function modo(m) {
    var on = !!(m && m.editando);
    if (on) { arrastando = false; quero(false); document.documentElement.style.cursor = ''; }
    document.body.classList.toggle('edita', on);
    if (m && typeof m.ligado === 'boolean') window.Reguas.ligado(m.ligado);
    if (window.EizouExtras) { window.EizouExtras.mostraPainel(on, true); if (!on) window.EizouExtras.paraEdicao(); }
    window.Reguas.desenha();
  }
  R.estado().then(function (e) { window.Reguas.aplica(e); setTimeout(function () { modo(e); }, 50); });
  R.aoEstado(function (e) { window.Reguas.aplica(e); });
  R.aoModo(modo);
  if (R.aoDetectar) R.aoDetectar(function () { if (window.PerspDetectar) window.PerspDetectar.detecta(); });   // roda › 🛠️ › Detectar perspectiva da tela
  if (R.aoComando) R.aoComando(function (d) {
    var a = d && d.acao, api = window.EizouExtras && window.EizouExtras.api;
    if (a === 'realinhar' && window.RastreioReguas) window.RastreioReguas.realinhar(api);
    else if (a === 'acompanhar' && window.RastreioReguas) window.RastreioReguas.alternarAcompanhamento(api);
    else if (a === 'pontos' && window.PerspGuias) window.PerspGuias.proximo(api);
    reavalia();
  });
  /* 30/12: com o overlay deixando o clique passar, o mousemove chega pelo forward. Só destrava em cima de um ponto
   * de fuga/alça; ao sair, pede para voltar a atravessar. O arrasto usa o mesmo gancho do Eizou (EizouExtras.ponteiro). */
  document.addEventListener('mousemove', function (ev) {
    if (document.body.classList.contains('edita')) return;
    if (arrastando) { if (window.EizouExtras && window.EizouExtras.ponteiro('move', ev)) { ev.preventDefault(); return; } arrastando = false; quero(false); }
    reavalia(ev);
  }, true);
  document.addEventListener('mousedown', function (ev) {
    if (document.body.classList.contains('edita') || ev.button !== 0) return;
    if (window.EizouExtras && window.EizouExtras.ponteiro('down', ev)) {
      arrastando = true; quero(true); document.documentElement.style.cursor = 'grabbing';
      ev.preventDefault(); ev.stopPropagation(); return;
    }
    quero(false);
  }, true);
  document.addEventListener('mouseup', function (ev) {
    if (!arrastando) return;
    arrastando = false;
    if (window.EizouExtras && window.EizouExtras.ponteiro) window.EizouExtras.ponteiro('up', ev);
    ev.preventDefault(); reavalia(ev);
  }, true);
  document.addEventListener('mouseleave', function () { if (!arrastando) { ultimo = null; quero(false); document.documentElement.style.cursor = ''; } });
  if (window.Reguas && window.Reguas.aplicaT) {
    var aplicaT = window.Reguas.aplicaT;
    window.Reguas.aplicaT = function (t) { var r = aplicaT.apply(this, arguments); reavalia(); return r; };
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('edita')) R.editar(false); });
})();
