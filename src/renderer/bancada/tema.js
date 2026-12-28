/* Eizou › tema claro/escuro (28/12, remake da interface). Carregado no <head> para não piscar claro ao abrir.
 * Janela › Tema escuro alterna e fica lembrado (localStorage "eizou.tema"). Todas as cores vêm dos tokens do
 * bancada.css (:root = claro, html[data-tema=escuro] = escuro). Apagar a linha <script> deste arquivo tira o tema
 * escuro (fica o claro de sempre). */
(function () {
  'use strict';
  var html = document.documentElement, CH = 'eizou.tema';
  function aplica(t) { if (t === 'escuro') html.setAttribute('data-tema', 'escuro'); else html.removeAttribute('data-tema'); }
  var t0 = ''; try { t0 = localStorage.getItem(CH) || ''; } catch (e) { /* esperado: sem armazenamento */ }
  aplica(t0);
  function alterna() {
    var novo = html.getAttribute('data-tema') === 'escuro' ? 'claro' : 'escuro';
    aplica(novo); try { localStorage.setItem(CH, novo); } catch (e) { /* esperado: sem armazenamento */ }
    marca();
    try { if (window.EizouAPI && window.EizouAPI.desenha) window.EizouAPI.desenha(); } catch (e) { /* esperado: Eizou ainda carregando */ }
  }
  function marca() { var b = document.querySelector('#menu [data-cmd=tema]'); if (b) b.firstChild.textContent = html.getAttribute('data-tema') === 'escuro' ? 'Tema claro' : 'Tema escuro'; }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('#menu [data-cmd=tema]'); if (b) alterna(); });
  document.addEventListener('DOMContentLoaded', marca);
  window.EizouTema = { alterna: alterna, atual: function () { return html.getAttribute('data-tema') === 'escuro' ? 'escuro' : 'claro'; } };
})();
