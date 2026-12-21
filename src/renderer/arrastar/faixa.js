/* Faixa de 1 px na borda da tela: uma imagem arrastada de qualquer programa chegou aqui → abre o painel de pastas. */
(function () {
  var api = window.api && window.api.arrastar;
  if (!api) return;
  var ult = 0;
  function temImagem(e) { var t = e.dataTransfer ? Array.prototype.slice.call(e.dataTransfer.types) : []; return t.indexOf('Files') >= 0 || t.indexOf('text/uri-list') >= 0 || t.indexOf('text/html') >= 0; }
  document.addEventListener('dragenter', function (e) { if (!temImagem(e)) return; e.preventDefault(); api.entrou('faixa'); ult = Date.now(); });
  document.addEventListener('dragover', function (e) {
    if (!temImagem(e)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'none';
    if (Date.now() - ult > 400) { ult = Date.now(); api.entrou('faixa'); }
  });
  document.addEventListener('drop', function (e) { e.preventDefault(); });
})();
