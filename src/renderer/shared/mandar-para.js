/* "Mandar para…" (features/ponte.js): menuzinho para mandar um item deste programa para outro do Du-Du
 * (Mural, Tarefas, Diário). Uso: window.mandarPara(item, x, y, origem, aviso)
 *   item = { tipo: 'imagem'|'texto'|'link'|'tarefa', texto?, titulo?, url?, gal?, src?, nome? }
 *   aviso = função que mostra a mensagem de volta (toast da janela); sem ela, usa um balãozinho próprio. */
(function () {
  'use strict';
  var menu = null;
  function fecha() { if (menu) { menu.remove(); menu = null; } document.removeEventListener('mousedown', fora, true); document.removeEventListener('keydown', esc, true); }
  function fora(e) { if (menu && !menu.contains(e.target)) fecha(); }
  function esc(e) { if (e.key === 'Escape') { e.stopPropagation(); fecha(); } }
  function balao(msg) {
    var b = document.createElement('div');
    b.textContent = msg;
    b.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:99999;padding:8px 14px;border-radius:10px;font:13px system-ui,"Segoe UI",sans-serif;background:rgba(20,22,26,.92);color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.3);pointer-events:none';
    document.body.appendChild(b); setTimeout(function () { b.remove(); }, 2800);
  }
  window.mandarPara = function (item, x, y, origem, aviso) {
    var api = window.api && window.api.ponte;
    var diz = typeof aviso === 'function' ? aviso : balao;
    if (!api) { diz('Esta versão ainda não manda para outros programas.'); return; }
    fecha();
    api.destinos(origem || '').then(function (L) {
      menu = document.createElement('div');
      menu.setAttribute('role', 'menu');
      menu.style.cssText = 'position:fixed;z-index:99998;min-width:210px;max-width:280px;max-height:70vh;overflow:auto;padding:6px;border-radius:10px;font:13px system-ui,"Segoe UI",sans-serif;' +
        'background:var(--pn,var(--bg,#fff));color:var(--tx,var(--fg,#222));border:1px solid var(--bd,rgba(0,0,0,.15));box-shadow:0 10px 30px rgba(0,0,0,.28)';
      var h = document.createElement('div'); h.textContent = 'Mandar para…'; h.style.cssText = 'font-weight:700;padding:4px 8px 6px;opacity:.8'; menu.appendChild(h);
      var grupo = '';
      (L || []).forEach(function (d) {
        if (d.grupo !== grupo) { grupo = d.grupo; var g = document.createElement('div'); g.textContent = d.ico + ' ' + d.grupo; g.style.cssText = 'font-size:11px;font-weight:700;opacity:.6;padding:6px 8px 2px'; menu.appendChild(g); }
        var b = document.createElement('button'); b.type = 'button'; b.textContent = d.nome; b.setAttribute('role', 'menuitem');
        b.style.cssText = 'display:block;width:100%;text-align:left;border:0;background:none;color:inherit;font:inherit;padding:6px 10px 6px 22px;border-radius:7px;cursor:var(--cur-p,pointer);white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
        b.onmouseenter = function () { b.style.background = 'color-mix(in srgb,var(--ac,#4a8bf5) 22%,transparent)'; };
        b.onmouseleave = function () { b.style.background = 'none'; };
        b.onclick = function () { fecha(); api.mandar(d.id, item).then(function (r) { diz((r && r.msg) || 'Pronto.'); }).catch(function () { diz('Não deu para mandar agora.'); }); };
        menu.appendChild(b);
      });
      document.body.appendChild(menu);
      var r = menu.getBoundingClientRect();
      menu.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px';
      menu.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
      var b1 = menu.querySelector('button'); if (b1) b1.focus();
      setTimeout(function () { document.addEventListener('mousedown', fora, true); document.addEventListener('keydown', esc, true); }, 0);
    }).catch(function () { diz('Não deu para abrir o menu.'); });
  };
})();
