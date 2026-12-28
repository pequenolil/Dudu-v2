/* Mural › páginas (28/12, o "Notion" do mural): cartão 📄 Página com título e um texto longo. No cartão aparece o
 * começo; clique duas vezes abre a página grande para escrever, com prévia ao lado.
 * Formatação simples: # Título, ## Subtítulo, - lista, [ ] tarefa, [x] feita, **negrito**, *itálico*, `código`,
 * --- linha. Na prévia, clicar na caixinha marca a tarefa. */
(function () {
  'use strict';
  if (!window.MuralExtras) return;
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function inline(t) { return esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>'); }
  /* texto → HTML (só o que está acima; nada de HTML de verdade passa) */
  function html(txt, maxLin) {
    var L = String(txt || '').split('\n'); if (maxLin) L = L.slice(0, maxLin);
    var out = '', lista = false;
    L.forEach(function (l, i) {
      var m;
      var fechaLista = function () { if (lista) { out += '</ul>'; lista = false; } };
      if ((m = l.match(/^\s*\[( |x|X)\]\s?(.*)$/))) { fechaLista(); out += '<label class="pgT' + (m[1] !== ' ' ? ' f' : '') + '"><input type="checkbox" data-lin="' + i + '"' + (m[1] !== ' ' ? ' checked' : '') + '> ' + inline(m[2]) + '</label>'; return; }
      if ((m = l.match(/^\s*[-*•]\s+(.*)$/))) { if (!lista) { out += '<ul>'; lista = true; } out += '<li>' + inline(m[1]) + '</li>'; return; }
      fechaLista();
      if ((m = l.match(/^(#{1,3})\s+(.*)$/))) { out += '<h' + (m[1].length + 1) + '>' + inline(m[2]) + '</h' + (m[1].length + 1) + '>'; return; }
      if (/^\s*---+\s*$/.test(l)) { out += '<hr>'; return; }
      out += l.trim() ? '<p>' + inline(l) + '</p>' : '<p class="pgV"></p>';
    });
    if (lista) out += '</ul>';
    return out;
  }
  function marcaLinha(c, i, on) { var L = String(c.texto || '').split('\n'); if (L[i] == null) return; L[i] = L[i].replace(/^(\s*)\[( |x|X)\]/, '$1[' + (on ? 'x' : ' ') + ']'); c.texto = L.join('\n'); }
  window.MuralTipos.pagina = {
    w: 320,
    novo: function (c) { if (c.titulo == null) c.titulo = 'Página nova'; if (c.texto == null) c.texto = ''; },
    desenha: function (c, d, api) {
      d.appendChild(api.el('div', 'pgCab', '📄 ' + (c.titulo || 'Página')));
      var corpo = api.el('div', 'pgCorpo'); corpo.innerHTML = c.texto ? html(c.texto, 8) : '<p class="pgDica">Clique duas vezes para escrever.</p>';
      corpo.addEventListener('change', function (e) { var cb = e.target; if (cb.dataset.lin == null) return; api.marcaDesfazer(); marcaLinha(c, +cb.dataset.lin, cb.checked); api.mudou(); });
      d.appendChild(corpo);
      var n = String(c.texto || '').split('\n').length; if (n > 8) d.appendChild(api.el('div', 'pgMais', '… mais ' + (n - 8) + ' linhas'));
      d.addEventListener('dblclick', function (e) { if (e.target.closest('input')) return; e.stopPropagation(); abre(c, api); });
    }
  };
  function abre(c, api) {
    var f = api.el('div', 'pgFundo'), j = api.el('div', 'pgJan'); f.appendChild(j);
    var t = document.createElement('input'); t.className = 'pgTit'; t.value = c.titulo || ''; t.placeholder = 'Título da página'; t.maxLength = 160; j.appendChild(t);
    var bar = api.el('div', 'pgBar');
    [['# ', 'Título'], ['## ', 'Subtítulo'], ['- ', '• Lista'], ['[ ] ', '☐ Tarefa'], ['**', 'Negrito'], ['---', 'Linha']].forEach(function (b) { var x = api.el('button', null, b[1]); x.onclick = function () { poe(b[0]); }; bar.appendChild(x); });
    var fecha = api.el('button', 'pgOk', 'Pronto (Esc)'); bar.appendChild(fecha); j.appendChild(bar);
    var lado = api.el('div', 'pgLado'), ta = document.createElement('textarea'); ta.value = c.texto || ''; ta.spellcheck = true; ta.placeholder = 'Escreva aqui…';
    var pv = api.el('div', 'pgPrev'); lado.appendChild(ta); lado.appendChild(pv); j.appendChild(lado);
    var antes = JSON.stringify([c.titulo, c.texto]);
    function prev() { pv.innerHTML = html(ta.value) || '<p class="pgDica">A prévia aparece aqui.</p>'; }
    function poe(m) {
      var a = ta.selectionStart, b = ta.selectionEnd, v = ta.value;
      if (m === '**') { ta.value = v.slice(0, a) + '**' + v.slice(a, b) + '**' + v.slice(b); ta.selectionStart = a + 2; ta.selectionEnd = b + 2; }
      else { var ini = v.lastIndexOf('\n', a - 1) + 1; ta.value = v.slice(0, ini) + m + v.slice(ini); ta.selectionStart = ta.selectionEnd = a + m.length; }
      ta.focus(); prev();
    }
    function sai() {
      var agora = JSON.stringify([t.value.trim() || 'Página', ta.value]);
      if (agora !== antes) { api.marcaDesfazer(); c.titulo = t.value.trim().slice(0, 160) || 'Página'; c.texto = ta.value.slice(0, 200000); api.mudou(); }
      f.remove();
    }
    pv.addEventListener('change', function (e) { var cb = e.target; if (cb.dataset.lin == null) return; var L = ta.value.split('\n'), i = +cb.dataset.lin; L[i] = L[i].replace(/^(\s*)\[( |x|X)\]/, '$1[' + (cb.checked ? 'x' : ' ') + ']'); ta.value = L.join('\n'); prev(); });
    ta.addEventListener('input', prev);
    [t, ta].forEach(function (e) { e.addEventListener('keydown', function (ev) { ev.stopPropagation(); if (ev.key === 'Escape') sai(); }); });
    fecha.onclick = sai;
    f.addEventListener('mousedown', function (e) { if (e.target === f) sai(); });
    document.body.appendChild(f); prev(); setTimeout(function () { ta.focus(); }, 0);
  }
  var st = document.createElement('style');
  st.textContent = '.c.pagina{padding:10px 12px}.pgCab{font-weight:700;font-size:14px;margin-bottom:4px}.pgCorpo{font-size:12.5px;line-height:1.45;max-height:220px;overflow:hidden}.pgCorpo h2,.pgPrev h2{font-size:1.35em;margin:.3em 0}.pgCorpo h3,.pgPrev h3{font-size:1.15em;margin:.3em 0}.pgCorpo h4,.pgPrev h4{font-size:1em;margin:.3em 0}' +
    '.pgCorpo p,.pgPrev p{margin:.15em 0}.pgCorpo ul,.pgPrev ul{margin:.2em 0;padding-left:1.2em}.pgT{display:block}.pgT.f{color:var(--mu);text-decoration:line-through}.pgV{height:.5em}.pgDica{color:var(--mu)}.pgMais{font-size:11px;color:var(--mu);margin-top:4px}' +
    '.pgCorpo code,.pgPrev code{background:rgba(0,0,0,.06);border-radius:4px;padding:0 4px;font-size:.92em}' +
    '.pgFundo{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:80;display:grid;place-items:center}.pgJan{width:min(1100px,92vw);height:min(760px,88vh);background:var(--pn,#fff);border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.35);display:flex;flex-direction:column;padding:16px 18px;gap:8px}' +
    '.pgTit{font-weight:700;font-size:22px;line-height:1.2;font-family:inherit;border:0;border-bottom:1px solid var(--bd);padding:4px 0;background:transparent;color:var(--tx);outline:0}.pgBar{display:flex;gap:6px;flex-wrap:wrap}.pgBar button{border:1px solid var(--bd);background:var(--pn);border-radius:7px;padding:3px 9px;cursor:var(--cur-p,pointer);font:inherit;font-size:12px}' +
    '.pgBar .pgOk{margin-left:auto;background:var(--ac,#d97757);color:#fff;border-color:transparent}.pgLado{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:12px;min-height:0}.pgLado textarea{resize:none;border:1px solid var(--bd);border-radius:10px;padding:10px;font:14px/1.55 ui-monospace,Consolas,monospace;background:transparent;color:var(--tx)}' +
    '.pgPrev{overflow:auto;border:1px solid var(--bd);border-radius:10px;padding:10px 14px;font-size:14px;line-height:1.55}';
  document.head.appendChild(st);
  MuralExtras.registra({ id: 'pagina', nome: 'Páginas', botoes: [{ ico: '📄', nome: 'Página', mais: true, title: 'Página: um texto longo (clique duas vezes para abrir e escrever)', fn: function () { window.MuralAPI.adiciona('pagina'); } }] });
  window.__muralPagina = { html: html };
})();
