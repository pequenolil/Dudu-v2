/* Réguas por cima da tela: depois que os módulos carregaram — pega o estado do Du-Du e liga o modo ajustar/ver. */
(function () {
  'use strict';
  var R = window.reguasApi; if (!R || !window.Reguas) return;
  function modo(m) {
    var on = !!(m && m.editando);
    document.body.classList.toggle('edita', on);
    if (m && typeof m.ligado === 'boolean') window.Reguas.ligado(m.ligado);
    if (window.EizouExtras) { window.EizouExtras.mostraPainel(on, true); if (!on) window.EizouExtras.paraEdicao(); }
    window.Reguas.desenha();
  }
  R.estado().then(function (e) { window.Reguas.aplica(e); setTimeout(function () { modo(e); }, 50); });
  R.aoEstado(function (e) { window.Reguas.aplica(e); });
  R.aoModo(modo);
  if (R.aoDetectar) R.aoDetectar(function () { if (window.PerspDetectar) window.PerspDetectar.detecta(); });   // roda › 🛠️ › Detectar perspectiva da tela
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('edita')) R.editar(false); });
})();
