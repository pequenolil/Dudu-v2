/* Leitor flutuante (27/12, pedido do Lucas): o botão "Flutuar" deixa o Leitor pequeno e sempre por cima, para ver as
 * páginas do livro de animação enquanto anima no Eizou. Os controles têm o visual do estilo da barra (Prata, Oásis…):
 * uma mini barra feita com o próprio estilos.css da barra, isolada num Shadow DOM para não mexer no resto do Leitor.
 * No modo flutuante a mini barra aparece no topo ao passar o mouse e serve para arrastar a janela. */
(function () {
  'use strict';
  var api = window.leitorApi; if (!api || !api.flutuar) return;
  var host = document.createElement('div'); host.id = 'flutHost';
  host.style.cssText = 'position:fixed;z-index:99990;right:12px;bottom:12px';
  document.body.appendChild(host);
  var sh = host.attachShadow({ mode: 'open' });
  sh.innerHTML = '<link rel="stylesheet" href="../shared/estilos.css"><style>' +
    ':host{all:initial}' +
    '.pill{height:34px;display:flex;align-items:center;gap:8px;padding:0 10px;font:12px "Segoe UI",system-ui,sans-serif}' +
    '.pill>.c{position:relative;z-index:3;display:flex;align-items:center;gap:8px;-webkit-app-region:no-drag}' +
    'button{font:inherit;font-size:12px;padding:4px 10px;border-radius:var(--inrad,6px);border:1px solid rgba(0,0,0,.25);background:rgba(255,255,255,.55);color:var(--tx,#111);cursor:var(--cur-p,pointer)}' +
    'button:hover{background:rgba(255,255,255,.85)}input{width:80px}.t{color:var(--tx,#111)}' +
    '.modo-f .so-n,.modo-n .so-f{display:none}' +
    '</style><div class="pill modo-n" id="p"><span class="gl"></span><span class="tn"></span><span class="sw"></span>' +
    '<div class="c"><button class="so-n" id="ligar" title="Deixar o leitor pequeno e sempre por cima (para ver o livro enquanto anima)">📌 Flutuar</button>' +
    '<span class="so-f t">Transparência</span><input class="so-f" id="op" type="range" min="30" max="100" value="100"><button class="so-f" id="voltar">Voltar ao normal</button></div></div>';
  var pill = sh.getElementById('p');
  /* o visual do estilo da barra (o mesmo que o Leitor já usa para as cores) */
  function poeTema(t) { try { if (t && window.estiloApply) window.estiloApply(pill, { estilo: t.estilo, cor: t.cor, cor2: t.cor2, wh: t.wh, ws: t.ws, alpha: 0.92, limpo: true }); } catch (e) { console.warn('[leitor] tema da mini barra:', e && e.message); } }
  if (api.tema) api.tema().then(poeTema).catch(function (e) { console.warn('[leitor] tema:', e && e.message); });
  if (api.onTema) api.onTema(poeTema);
  var css = document.createElement('style');
  css.textContent = '#flutHost{opacity:.6;transition:opacity .15s}#flutHost:hover{opacity:1}' +
    'html.flutuando #flutHost{left:50%;right:auto;top:6px;bottom:auto;transform:translateX(-50%);opacity:0}html.flutuando:hover #flutHost{opacity:1}';
  document.head.appendChild(css);
  function liga(on) {
    api.flutuar({ ligar: on }).then(function (r) {
      var f = !!(r && r.ligado); document.documentElement.classList.toggle('flutuando', f);
      pill.classList.toggle('modo-f', f); pill.classList.toggle('modo-n', !f);
      if (r && r.opac) sh.getElementById('op').value = Math.round(r.opac * 100);
    }).catch(function (e) { console.warn('[leitor] flutuar:', e && e.message); });
  }
  sh.getElementById('ligar').onclick = function () { liga(true); };
  sh.getElementById('voltar').onclick = function () { liga(false); };
  sh.getElementById('op').oninput = function () { api.flutuar({ opac: this.value / 100 }).catch(function (e) { console.warn('[leitor] opacidade:', e && e.message); }); };
  if (api.onFlutuar) api.onFlutuar(function () { liga(true); });
})();
