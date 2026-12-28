/* Mural › exportar (28/12): o botão Exportar abre a escolha — imagem do que está na tela, imagem do mural inteiro
 * (PNG) ou PDF do mural inteiro. "Inteiro" encaixa todos os cartões, esconde os botões, tira a foto e volta tudo
 * como estava. Salva em Imagens › Du-Du Murais (o PDF precisa do Du-Du reiniciado com F6 na 1ª vez). */
(function () {
  'use strict';
  if (!window.MuralExtras) return;
  var st = document.createElement('style');
  st.textContent = 'body.mxFoto header,body.mxFoto nav#ferr,body.mxFoto #zoom,body.mxFoto #mxMapa,body.mxFoto #msg,body.mxFoto #mxPaleta,body.mxFoto .pop{display:none!important}body.mxFoto #palco{left:0!important;top:0!important;right:0!important;bottom:0!important}body.mxFoto .c .tam,body.mxFoto .c .pega{display:none!important}';
  document.head.appendChild(st);
  var espera = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var quadro = function () { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); };
  async function exporta(fmt, inteiro) {
    var a = window.MuralAPI; if (!a || !a.A || !a.A.exportar) return;
    a.fechaPops(); var sel = Array.from(a.SEL()); a.escolhe([]);
    var V0 = Object.assign({}, a.V());
    if (inteiro) { document.body.classList.add('mxFoto'); await quadro(); a.cabe(); }
    await quadro(); await espera(160);   // imagens e fios no lugar
    var r;
    try { r = await a.A.exportar(a.M().nome, { fmt: fmt }); }
    finally { document.body.classList.remove('mxFoto'); if (inteiro) a.poeVista(V0); a.escolhe(sel); }
    if (r && r.ok && fmt === 'pdf' && !/\.pdf$/i.test(r.arq || '')) { a.toast('Saiu PNG: reinicie o Du-Du (F6) uma vez para o PDF funcionar.'); return; }
    a.toast(r && r.ok ? (fmt === 'pdf' ? 'PDF' : 'Imagem') + ' salvo em Imagens › Du-Du Murais.' : (r && r.msg) || 'Não consegui salvar.');
  }
  function menu() {
    var a = window.MuralAPI, b = document.getElementById('bExp'); if (!a || !b) return;
    a.fechaPops(); var p = a.el('div', 'pop'); var r = b.getBoundingClientRect(); p.style.top = (r.bottom + 6) + 'px'; p.style.right = Math.max(8, innerWidth - r.right) + 'px'; document.body.appendChild(p);
    p.appendChild(a.el('h4', null, 'Exportar o mural'));
    [['🖼️ Mural inteiro (PNG)', 'todos os cartões numa imagem', function () { exporta('png', true); }],
     ['📄 Mural inteiro (PDF)', 'uma página com o mural todo', function () { exporta('pdf', true); }],
     ['🔲 Só o que está na tela (PNG)', 'do jeito que você está vendo agora', function () { exporta('png', false); }]].forEach(function (x) {
      var bt = a.el('button', 'mod'); bt.appendChild(a.el('b', null, x[0])); bt.appendChild(a.el('small', null, x[1])); bt.onclick = function () { a.fechaPops(); x[2](); }; p.appendChild(bt);
    });
    setTimeout(function () { document.addEventListener('mousedown', function fora(e) { if (!p.contains(e.target)) { p.remove(); document.removeEventListener('mousedown', fora); } }); }, 0);
  }
  /* troca o clique do botão Exportar (o de antes tirava só a foto da tela) */
  function liga() { var b = document.getElementById('bExp'); if (b) { b.onclick = menu; b.title = 'Exportar: mural inteiro em PNG ou PDF, ou só o que está na tela'; } }
  liga();
  MuralExtras.registra({ id: 'exportar', nome: 'Exportar PNG/PDF' });
  window.__muralExporta = exporta;
})();
