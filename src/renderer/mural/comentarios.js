/* Mural › comentários (28/12): botão direito num cartão → Comentar. O cartão mostra uma bolinha com quantos comentários
 * em aberto tem; clicar abre a conversa.
 * 29/12 (Lucas: "não consigo nem apagar e nem editar eles"): cada comentário tem ⋯ (ou botão direito) com Editar, Copiar,
 * Resolver e Apagar, no padrão de shared/acoes.js. Antes só havia um "✓ Resolver", que apagava de vez sem dizer.
 * Resolver agora guarda (fica no fim, apagadinho, e dá para reabrir). O rascunho não se perde ao clicar fora. */
(function () {
  'use strict';
  if (!window.MuralExtras) return;
  var RASC = {};   // rascunho por cartão, enquanto o Mural está aberto
  function quando(t) { var d = new Date(t), z = function (n) { return String(n).padStart(2, '0'); }; return z(d.getDate()) + '/' + z(d.getMonth() + 1) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()); }
  function abertos(c) { return (c.coment || []).filter(function (m) { return !m.ok; }).length; }
  function tira(c, m) { c.coment = (c.coment || []).filter(function (x) { return x !== m && x.id !== m.id; }); if (!c.coment.length) delete c.coment; }
  function devolve(c, m, k) { var L = c.coment = c.coment || []; if (L.some(function (x) { return x.id === m.id; })) return false; L.splice(Math.min(k, L.length), 0, m); return true; }
  function abre(c0, api, perto) {
    api.fechaPops();
    var id = c0.id, U = window.DuAcoes;
    /* pega o cartão de novo a cada ação: o Ctrl+Z do Mural troca todos os cartões por cópias */
    var C = function () { return api.porId(id); };
    var p = api.el('div', 'pop mxCom'); document.body.appendChild(p);
    var r = perto ? perto.getBoundingClientRect() : { right: innerWidth / 2, top: innerHeight / 3 };
    p.style.left = Math.min(r.right + 8, innerWidth - 300) + 'px'; p.style.top = Math.max(8, Math.min(r.top, innerHeight - 360)) + 'px';
    p.appendChild(api.el('h4', null, 'Comentários'));
    var lista = api.el('div', 'mxComL'); p.appendChild(lista);
    function muda(fn) { var c = C(); if (!c) return; api.marcaDesfazer(); fn(c); api.mudou(); mostra(); foca(); }
    /* o foco volta para o campo: solto na página, um Delete apagaria o cartão */
    function foca() { if (p.isConnected) ta.focus(); }
    function doId(c, mid) { return (c.coment || []).filter(function (x) { return x.id === mid; })[0]; }
    function apaga(m) {
      var k = ((C() || {}).coment || []).findIndex(function (x) { return x.id === m.id; }); if (k < 0) return;
      muda(function (c) { tira(c, m); });
      U.apagou('Comentário apagado.', function () { muda(function (c) { devolve(c, m, k); }); });
    }
    function linha(m) {
      if (!m.id) m.id = api.nid('m');
      var it = api.el('div', 'mxComI' + (m.ok ? ' ok' : '')), cab = api.el('div', 'mxComC');
      cab.appendChild(api.el('b', null, m.autor || 'você')); cab.appendChild(api.el('small', null, quando(m.t) + (m.ed ? ' · editado' : '') + (m.ok ? ' · resolvido' : '')));
      it.appendChild(cab);
      var tx = api.el('div', 'mxComT', m.txt); tx.title = 'Clique duas vezes para editar'; it.appendChild(tx);
      var editar = function () { U.edita(tx, m.txt, { varias: true, rotulo: 'Editar comentário', cancela: foca, salva: function (v) { muda(function (c) { var x = doId(c, m.id); if (x) { x.txt = v; x.ed = Date.now(); } }); } }); };
      tx.ondblclick = editar;
      U.liga(it, function () { return [
        { nome: 'Editar', fn: editar },
        { nome: 'Copiar texto', fn: function () { navigator.clipboard.writeText(m.txt).then(function () { api.toast('Copiado.'); }, function () { api.toast('Não consegui copiar.'); }); } },
        { nome: m.ok ? 'Reabrir' : 'Resolver', fn: function () { muda(function (c) { var x = doId(c, m.id); if (x) { if (x.ok) delete x.ok; else x.ok = Date.now(); } }); } },
        { nome: 'Apagar', perigo: true, fn: function () { apaga(m); } }]; }, cab);
      return it;
    }
    function mostra() {
      lista.textContent = '';
      var L = (C() || {}).coment || [];
      if (!L.length) lista.appendChild(api.el('div', 'mxComV', 'Nenhum comentário ainda.'));
      L.filter(function (m) { return !m.ok; }).concat(L.filter(function (m) { return m.ok; })).forEach(function (m) { lista.appendChild(linha(m)); });
    }
    var ta = document.createElement('textarea'); ta.placeholder = 'Escreva e aperte Enter (Shift+Enter quebra a linha)'; ta.maxLength = 2000; ta.value = RASC[id] || ''; p.appendChild(ta);
    ta.addEventListener('input', function () { RASC[id] = ta.value; });
    ta.addEventListener('keydown', function (e) {
      e.stopPropagation(); if (e.isComposing) return;
      if (e.key === 'Escape') { p.remove(); return; }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); var t = ta.value.trim(); if (!t) return; ta.value = ''; delete RASC[id]; muda(function (c) { (c.coment = c.coment || []).push({ id: api.nid('m'), t: Date.now(), txt: t }); }); lista.scrollTop = lista.scrollHeight; }
    });
    mostra(); setTimeout(function () { ta.focus(); }, 0);
    /* clique fora fecha (na captura: a tela do Mural segura o mousedown dela); o que estava sendo editado é salvo antes */
    setTimeout(function () {
      document.addEventListener('mousedown', function fora(ev) {
        if (p.isConnected && (p.contains(ev.target) || U.dentro(ev.target) || ev.target.closest('.mxComB'))) return;
        document.removeEventListener('mousedown', fora, true);
        if (p.contains(document.activeElement)) document.activeElement.blur();
        p.remove();
      }, true);
    }, 0);
  }
  var st = document.createElement('style');
  st.textContent = '.c .mxComB{position:absolute;top:-10px;right:-10px;min-width:22px;height:22px;border-radius:11px;background:#f59e0b;color:#fff;font:700 11px/22px system-ui;text-align:center;padding:0 5px;box-shadow:0 2px 6px rgba(0,0,0,.25);cursor:var(--cur-p,pointer);z-index:3;border:2px solid #fff}' +
    '.mxCom{width:280px;max-height:360px;display:flex;flex-direction:column;gap:6px}.mxComL{overflow:auto;display:flex;flex-direction:column;gap:6px}.mxComV{color:var(--mu);font-size:12px}' +
    '.mxComI{background:rgba(0,0,0,.04);border-radius:8px;padding:6px 8px}.mxComI.ok .mxComT{opacity:.55;text-decoration:line-through}.mxComC{display:flex;gap:6px;align-items:center;font-size:12px}.mxComC small{color:var(--mu);flex:1}' +
    '.mxComT{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;margin-top:2px}.mxCom>textarea{width:100%;box-sizing:border-box;min-height:54px;resize:vertical;border:1px solid var(--bd);border-radius:8px;padding:6px;font:inherit;font-size:13px}';
  document.head.appendChild(st);
  MuralExtras.registra({
    id: 'comentarios', nome: 'Comentários',
    decora: function (c, d, api) {
      var n = abertos(c); if (!n) return;
      var b = api.el('div', 'mxComB', String(n)); b.title = n + (n === 1 ? ' comentário' : ' comentários') + ' — clique para ver';
      b.addEventListener('mousedown', function (e) { e.stopPropagation(); });
      b.addEventListener('click', function (e) { e.stopPropagation(); abre(c, api, d); });
      d.appendChild(b);
    },
    menu: function (c, api) { var n = abertos(c), t = (c.coment || []).length; return [{ nome: t ? 'Comentários' : 'Comentar', desc: n ? n + ' em aberto' : t ? 'todos resolvidos' : 'deixa um recado neste cartão', fn: function () { abre(c, api, api.mundo.querySelector('[data-id="' + c.id + '"]')); } }]; }
  });
  window.__muralComent = { abertos: abertos, tira: tira, devolve: devolve };   // testes
})();
