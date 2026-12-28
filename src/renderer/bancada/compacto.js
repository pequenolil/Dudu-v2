/* Modo compacto do Eizou (28/12): letras, ícones e espaços menores (no tamanho do Clip Studio), faixa de abas só com
 * 2+ projetos, linha do tempo que recolhe (F8 ou clique duplo no título) e só ocupa a altura das faixas.
 * Liga/desliga em Vista › Modo compacto (guarda em localStorage 'eizou.compacto'; começa ligado).
 * Módulo à parte: apagar as duas linhas (compacto.css e compacto.js) no index.html volta tudo como era. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var guarda = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; /* esperado: sem localStorage */ } };
  var ligado = function () { return guarda('eizou.compacto') !== '0'; };
  function refaz() { if (window.bancadaRedimensiona) setTimeout(window.bancadaRedimensiona, 30); }
  function aplica() {
    document.documentElement.classList.toggle('compacto', ligado());
    document.body.classList.toggle('tiraFechada', ligado() && guarda('eizou.tiraFechada') === '1');
    var b = $('mCompacto'); if (b) b.firstChild.textContent = (ligado() ? '✓ ' : '') + 'Modo compacto';
    refaz();
  }
  function abas() { var n = document.querySelectorAll('#abas .aba').length; document.body.classList.toggle('umaAba', n <= 1); }
  function trocaTira() { if (!ligado()) return; var f = !document.body.classList.contains('tiraFechada'); document.body.classList.toggle('tiraFechada', f); guarda('eizou.tiraFechada', f ? '1' : '0'); refaz(); }
  /* item no menu Vista */
  var vista = [].slice.call(document.querySelectorAll('#menu .mi')).find(function (m) { return /^Vista/.test(m.textContent.trim()); });
  if (vista) {
    var sub = vista.querySelector('.sub'), hr = document.createElement('hr'), b = document.createElement('button');
    b.id = 'mCompacto'; b.innerHTML = '<span></span><kbd></kbd>';
    b.onclick = function () { guarda('eizou.compacto', ligado() ? '0' : '1'); aplica(); vista.classList.remove('abre'); };
    var t = document.createElement('button'); t.innerHTML = '<span>Recolher / abrir a linha do tempo</span><kbd>F8</kbd>'; t.onclick = function () { trocaTira(); vista.classList.remove('abre'); };
    sub.appendChild(hr); sub.appendChild(b); sub.appendChild(t);
  }
  var tit = document.querySelector('#tira>.ptit'); if (tit) tit.addEventListener('dblclick', trocaTira);   // clique simples é o divisor (arrastar muda a altura)
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'F8' || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    e.preventDefault(); trocaTira();
  });
  var ab = $('abas'); if (ab && window.MutationObserver) new MutationObserver(abas).observe(ab, { childList: true, subtree: true });
  abas(); aplica();
})();
