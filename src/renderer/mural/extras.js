/* Mural › módulos (28/12, fila do Lucas: as funções "de Notion/Milanote"). Igual aos extras do Eizou: cada função é um
 * arquivo em mural/ que se registra aqui; o mural.html só chama MuralExtras.decora/depois/vista/menu/tipoDoArquivo e
 * desenha os cartões de MuralTipos. Um módulo que der erro 3 vezes fica desligado até reabrir (o resto continua).
 *
 *   MuralExtras.registra({ id, nome, botoes: [{ ico, nome, title, fn, id? }], decora(c, d, api), depois(api), vista(api),
 *                          menu(c, api) -> [{ nome, desc, fn }], tipoDoArquivo(r) -> 'tipo' | '' })
 *   MuralTipos[tipo] = { w, novo(c), desenha(c, d, api) }   (cartões novos) */
(function () {
  'use strict';
  window.MuralTipos = window.MuralTipos || {};
  var MODS = [], ERR = {};
  function api() { return window.MuralAPI; }
  function prot(m, fn, padrao) {
    if (ERR[m.id] >= 3) return padrao;
    try { return fn(); } catch (e) { ERR[m.id] = (ERR[m.id] || 0) + 1; console.warn('[mural ' + m.id + ']', e && e.message); if (ERR[m.id] === 3 && api()) api().toast('A função “' + m.nome + '” deu erro e ficou desligada até reabrir o mural.'); return padrao; }
  }
  /* 28/12 (remake): ícones de linha para os botões dos módulos (pelo id ou pelo nome); sem ícone aqui, fica o emoji do módulo */
  var ICONES = {"bDesenho": "<path d=\"m15 5 4 4L8 20H4v-4z\"/><path d=\"m13 7 4 4\"/>", "bGrafo": "<circle cx=\"6\" cy=\"6\" r=\"2.5\"/><circle cx=\"18\" cy=\"8\" r=\"2.5\"/><circle cx=\"9\" cy=\"18\" r=\"2.5\"/><path d=\"M8.2 7.2 16 7.6M7 8.5l1.5 7M16.5 10l-5.6 6.4\"/>", "bMapa": "<path d=\"M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z\"/><path d=\"M9 4v14M15 6v14\"/>", "bVisoes": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M9 4v16M15 4v16\"/>", "Página": "<path d=\"M6 3h9l4 4v14H6z\"/><path d=\"M14 3v5h5\"/>", "Tabela": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 10h18M3 15h18M10 4v16\"/>", "mais": "<circle cx=\"5\" cy=\"12\" r=\"1.3\"/><circle cx=\"12\" cy=\"12\" r=\"1.3\"/><circle cx=\"19\" cy=\"12\" r=\"1.3\"/>"};
  var nav = null;
  /* (28/12, o Lucas: a barra da esquerda ganhou barra de rolagem) os botões dos módulos com mais:true vão para um
   * "⋯ Mais" que abre ao lado; só o Desenhar fica direto na barra */
  var mais = null, maisL = [];
  function botao(m, b) {
    var e = document.createElement('button'); if (b.id) e.id = b.id; e.title = b.title || b.nome; e.innerHTML = '<span></span>'; var ic = ICONES[b.id] || ICONES[b.nome];
    if (ic) e.firstChild.innerHTML = '<svg class="ifr" viewBox="0 0 24 24" aria-hidden="true">' + ic + '</svg>'; else e.firstChild.textContent = b.ico; e.appendChild(document.createTextNode(b.nome));
    e.onclick = function (ev) { var p = document.getElementById('mxMais'); if (p) p.remove(); prot(m, function () { b.fn(ev, e); }); };
    return e;
  }
  function abreMais() {
    var v = document.getElementById('mxMais'); if (v) { v.remove(); return; }
    var p = document.createElement('div'); p.id = 'mxMais'; var r = mais.getBoundingClientRect(); p.style.left = (r.right + 6) + 'px'; p.style.top = Math.max(8, Math.min(r.top - 40, innerHeight - 60 - maisL.length * 54)) + 'px';
    maisL.forEach(function (x) { p.appendChild(botao(x.m, x.b)); });
    document.body.appendChild(p);
    setTimeout(function () { document.addEventListener('mousedown', function fora(ev) { if (!p.contains(ev.target) && ev.target !== mais && !mais.contains(ev.target)) { p.remove(); document.removeEventListener('mousedown', fora); } }); }, 0);
  }
  function poeBotoes(m) {
    nav = nav || document.getElementById('ferr'); if (!nav || !m.botoes) return;
    if (!nav.querySelector('hr.mx')) { var hr = document.createElement('hr'); hr.className = 'mx'; nav.appendChild(hr); }
    m.botoes.forEach(function (b) {
      if (!b.mais) { var e = botao(m, b); if (mais) nav.insertBefore(e, mais); else nav.appendChild(e); return; }
      maisL.push({ m: m, b: b });
      if (!mais) { mais = document.createElement('button'); mais.id = 'bMxMais'; mais.title = 'Mais cartões e ferramentas (página, tabela, minimapa…)'; mais.innerHTML = '<span><svg class="ifr" viewBox="0 0 24 24" aria-hidden="true">' + ICONES.mais + '</svg></span>Mais'; mais.onclick = abreMais; nav.appendChild(mais); }
    });
  }
  window.MuralExtras = {
    registra: function (m) { if (!m || !m.id || MODS.some(function (x) { return x.id === m.id; })) return; MODS.push(m); poeBotoes(m); },
    decora: function (c, d) { var a = api(); MODS.forEach(function (m) { if (m.decora) prot(m, function () { m.decora(c, d, a); }); }); },
    depois: function () { var a = api(); if (!a) return; MODS.forEach(function (m) { if (m.depois) prot(m, function () { m.depois(a); }); }); },
    vista: function () { var a = api(); if (!a) return; MODS.forEach(function (m) { if (m.vista) prot(m, function () { m.vista(a); }); }); },
    menu: function (c) { var a = api(), L = []; MODS.forEach(function (m) { if (m.menu) prot(m, function () { (m.menu(c, a) || []).forEach(function (x) { L.push(x); }); }); }); return L; },
    tipoDoArquivo: function (r) { var t = ''; MODS.some(function (m) { if (!m.tipoDoArquivo) return false; t = prot(m, function () { return m.tipoDoArquivo(r); }, '') || ''; return !!t; }); return t; },
    modulos: function () { return MODS.map(function (m) { return m.id; }); }
  };
  /* quando todos os módulos carregaram, redesenha (o mural pode ter aberto antes deles) */
  window.addEventListener('load', function () { var a = api(); if (a && a.M()) a.desenha(); });
  /* estilos comuns dos módulos */
  var st = document.createElement('style');
  st.textContent = 'nav#ferr{scrollbar-width:none}nav#ferr::-webkit-scrollbar{display:none}@media (max-height:780px){nav#ferr{padding-top:60px;gap:1px}nav#ferr button{padding:3px 2px;font-size:9.5px}nav#ferr button span{font-size:17px}}' +
    '#mxMais{position:fixed;z-index:45;display:flex;flex-direction:column;gap:2px;background:var(--pn,#fff);border:1px solid var(--bd);border-radius:12px;padding:5px;box-shadow:0 8px 24px rgba(0,0,0,.18)}#mxMais button{border:0;background:none;border-radius:9px;padding:6px 10px;display:flex;align-items:center;gap:8px;font:inherit;font-size:12.5px;color:var(--tx);cursor:var(--cur-p,pointer);text-align:left}#mxMais button span{font-size:18px;width:22px;text-align:center}#mxMais button:hover,#mxMais button.on{background:color-mix(in srgb,var(--ac) 14%,transparent)}' +
    '#ferr hr.mx{margin:4px 6px}.c .mxbtn{border:1px solid var(--bd);background:var(--pn);border-radius:6px;padding:2px 8px;font:inherit;font-size:12px;cursor:var(--cur-p,pointer)}';
  document.head.appendChild(st);
})();
