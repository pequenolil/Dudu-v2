/* Mural › comentários (28/12): botão direito num cartão → 💬 Comentar. O cartão mostra uma bolinha com quantos
 * comentários tem; clicar abre a conversa (com data e hora), onde dá para responder e tirar ("resolver"). */
(function () {
  'use strict';
  if (!window.MuralExtras) return;
  function quando(t) { var d = new Date(t), z = function (n) { return String(n).padStart(2, '0'); }; return z(d.getDate()) + '/' + z(d.getMonth() + 1) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()); }
  function abre(c, api, perto) {
    api.fechaPops();
    var p = api.el('div', 'pop mxCom'); document.body.appendChild(p);
    var r = perto ? perto.getBoundingClientRect() : { right: innerWidth / 2, top: innerHeight / 3 };
    p.style.left = Math.min(r.right + 8, innerWidth - 300) + 'px'; p.style.top = Math.max(8, Math.min(r.top, innerHeight - 360)) + 'px';
    p.appendChild(api.el('h4', null, '💬 Comentários'));
    var lista = api.el('div', 'mxComL'); p.appendChild(lista);
    function mostra() {
      lista.textContent = '';
      var L = c.coment || [];
      if (!L.length) lista.appendChild(api.el('div', 'mxComV', 'Nenhum comentário ainda.'));
      L.forEach(function (m, k) {
        var it = api.el('div', 'mxComI'); var cab = api.el('div', 'mxComC'); cab.appendChild(api.el('b', null, m.autor || 'você')); cab.appendChild(api.el('small', null, quando(m.t)));
        var x = api.el('button', null, '✓'); x.title = 'Resolver (tira o comentário)'; x.onclick = function () { api.marcaDesfazer(); c.coment.splice(k, 1); if (!c.coment.length) delete c.coment; api.mudou(); mostra(); }; cab.appendChild(x);
        it.appendChild(cab); it.appendChild(api.el('div', 'mxComT', m.txt)); lista.appendChild(it);
      });
    }
    var ta = document.createElement('textarea'); ta.placeholder = 'Escreva e aperte Enter (Shift+Enter quebra a linha)'; ta.maxLength = 2000; p.appendChild(ta);
    ta.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') { p.remove(); return; }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); var t = ta.value.trim(); if (!t) return; api.marcaDesfazer(); (c.coment = c.coment || []).push({ id: api.nid('m'), t: Date.now(), txt: t }); ta.value = ''; api.mudou(); mostra(); }
    });
    mostra(); setTimeout(function () { ta.focus(); }, 0);
    setTimeout(function () { document.addEventListener('mousedown', function fora(ev) { if (!p.contains(ev.target) && !ev.target.closest('.mxComB')) { p.remove(); document.removeEventListener('mousedown', fora); } }); }, 0);
  }
  var st = document.createElement('style');
  st.textContent = '.c .mxComB{position:absolute;top:-10px;right:-10px;min-width:22px;height:22px;border-radius:11px;background:#f59e0b;color:#fff;font:700 11px/22px system-ui;text-align:center;padding:0 5px;box-shadow:0 2px 6px rgba(0,0,0,.25);cursor:var(--cur-p,pointer);z-index:3;border:2px solid #fff}' +
    '.mxCom{width:280px;max-height:360px;display:flex;flex-direction:column;gap:6px}.mxComL{overflow:auto;display:flex;flex-direction:column;gap:6px}.mxComV{color:var(--mu);font-size:12px}' +
    '.mxComI{background:rgba(0,0,0,.04);border-radius:8px;padding:6px 8px}.mxComC{display:flex;gap:6px;align-items:baseline;font-size:12px}.mxComC small{color:var(--mu);flex:1}.mxComC button{border:0;background:none;cursor:var(--cur-p,pointer);color:#22a35a;font-weight:700}' +
    '.mxComT{white-space:pre-wrap;font-size:13px;margin-top:2px}.mxCom textarea{width:100%;box-sizing:border-box;min-height:54px;resize:vertical;border:1px solid var(--bd);border-radius:8px;padding:6px;font:inherit;font-size:13px}';
  document.head.appendChild(st);
  MuralExtras.registra({
    id: 'comentarios', nome: 'Comentários',
    decora: function (c, d, api) {
      if (!c.coment || !c.coment.length) return;
      var b = api.el('div', 'mxComB', String(c.coment.length)); b.title = c.coment.length + (c.coment.length === 1 ? ' comentário' : ' comentários') + ' — clique para ver';
      b.addEventListener('mousedown', function (e) { e.stopPropagation(); });
      b.addEventListener('click', function (e) { e.stopPropagation(); abre(c, api, d); });
      d.appendChild(b);
    },
    menu: function (c, api) { return [{ nome: '💬 Comentar', desc: c.coment && c.coment.length ? c.coment.length + ' até agora' : 'deixa um recado neste cartão', fn: function () { abre(c, api, api.mundo.querySelector('[data-id="' + c.id + '"]')); } }]; }
  });
})();
