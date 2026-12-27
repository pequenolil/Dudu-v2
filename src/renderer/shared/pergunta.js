/* Caixinha de texto no lugar do prompt() (o Electron não tem window.prompt: ele não abre nada e devolve null).
 * Uso: window.perguntaTexto('Nome da novo mural:', 'Mural novo').then(function (v) { if (v === null) return; … });
 * Campos extras: window.perguntaTexto(titulo, valor, { dica, campos: [{ rotulo, valor, dica }] }) → array de textos. */
(function () {
  'use strict';
  window.perguntaTexto = function (titulo, valor, opc) {
    opc = opc || {};
    return new Promise(function (ok) {
      var fundo = document.createElement('div');
      fundo.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.35);display:grid;place-items:center;font:13px system-ui,"Segoe UI",sans-serif'; fundo.className = 'pergunta-fundo';   // páginas com texto claro sem painel (a roda) acertam as cores por esta classe
      var cx = document.createElement('div');
      cx.setAttribute('role', 'dialog');
      cx.style.cssText = 'width:min(420px,92vw);padding:16px 18px;border-radius:12px;background:var(--pn,var(--bg,#fff));color:var(--tx,var(--fg,#222));border:1px solid var(--bd,rgba(0,0,0,.15));box-shadow:0 16px 50px rgba(0,0,0,.35)';
      var campos = opc.campos || [{ rotulo: titulo, valor: valor, dica: opc.dica }];
      var ins = campos.map(function (c, i) {
        var lb = document.createElement('label'); lb.style.cssText = 'display:block;margin:' + (i ? '10px' : '0') + ' 0 4px;font-weight:600'; lb.textContent = c.rotulo || '';
        var inp = document.createElement('input'); inp.type = 'text'; inp.value = c.valor || ''; inp.placeholder = c.dica || ''; inp.maxLength = 300;
        inp.style.cssText = 'width:100%;box-sizing:border-box;font:inherit;padding:7px 9px;border-radius:8px;color:inherit;background:transparent;border:1px solid var(--bd,rgba(0,0,0,.25))';
        cx.appendChild(lb); cx.appendChild(inp); return inp;
      });
      if (opc.campos && titulo) { var h = document.createElement('div'); h.textContent = titulo; h.style.cssText = 'font-weight:700;font-size:14px;margin-bottom:10px'; cx.insertBefore(h, cx.firstChild); }
      var bs = document.createElement('div'); bs.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;margin-top:14px';
      function bt(t, pri) { var b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.style.cssText = 'font:inherit;padding:6px 14px;border-radius:8px;cursor:var(--cur-p,pointer);border:1px solid var(--bd,rgba(0,0,0,.25));' + (pri ? 'background:var(--ac,#4a8bf5);color:#fff;border-color:transparent' : 'background:transparent;color:inherit'); bs.appendChild(b); return b; }
      var nao = bt('Cancelar'), sim = bt('OK', true);
      cx.appendChild(bs); fundo.appendChild(cx); document.body.appendChild(fundo);
      function fim(v) { document.removeEventListener('keydown', tecla, true); fundo.remove(); ok(v); }
      function resp() { var v = ins.map(function (i) { return i.value; }); fim(opc.campos ? v : v[0]); }
      function tecla(e) { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); fim(null); } else if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); resp(); } }
      document.addEventListener('keydown', tecla, true);
      nao.onclick = function () { fim(null); }; sim.onclick = resp;
      fundo.addEventListener('mousedown', function (e) { if (e.target === fundo) fim(null); });
      /* com a caixinha aberta, a página de baixo não recebe mouse nem teclado (na roda, apontar mudava a fatia e o OK escolhia um programa) */
      ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel', 'keydown', 'keyup'].forEach(function (t) { fundo.addEventListener(t, function (e) { e.stopPropagation(); }); });
      setTimeout(function () { ins[0].focus(); ins[0].select(); }, 0);
    });
  };
})();
