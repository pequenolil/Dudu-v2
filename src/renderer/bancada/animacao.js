/* Eizou › ferramentas de animação (28/12, pesquisa: Toon Boom, Krita, TVPaint, Animation Paper). Tudo neste arquivo;
 * apagar a linha <script src="animacao.js"> do index.html tira as funções (o resto do Eizou não depende delas).
 *
 *  - Tipos de quadro: Chave / Quebra / Intermediário (Animação › Marcar, ou Shift+K, Shift+J, Shift+I). Aparecem com
 *    uma faixinha de cor na linha do tempo. Shift+← / Shift+→ pulam de chave em chave.
 *  - Cebola só nas chaves: com "só chaves" ligado, o papel vegetal mostra as chaves vizinhas em vez dos quadros vizinhos.
 *  - Régua de espaçamento: depois de uma chave, cria os intermediários vazios já marcados, com a posição de cada um
 *    (iguais, sai devagar, chega devagar, devagar nos dois), como o "spacing chart" do papel.
 *  - Timing rápido: todos os quadros (ou o trecho que toca) de 1 em 1, 2 em 2 ou 3 em 3.
 *  - Auto-quadro: desenhar num quadro "segurado" cria um desenho novo nele, em vez de mexer no desenho de antes.
 * Guarda no projeto: q.tipo ('chave'|'quebra'|'entre') e q.esp (0–1, posição do intermediário). */
(function () {
  'use strict';
  var TIPOS = { chave: 'Chave', quebra: 'Quebra', entre: 'Intermediário' };
  var CURVAS = { iguais: 'Iguais', sai: 'Sai devagar da chave', chega: 'Chega devagar na próxima', dois: 'Devagar nos dois' };
  function E() { return window.EizouAPI; }
  function $(id) { return document.getElementById(id); }
  var opc = { soChaves: false, auto: false };
  try { var o0 = JSON.parse(localStorage.getItem('eizou.anim') || '{}'); opc.soChaves = !!o0.soChaves; opc.auto = !!o0.auto; } catch (e) { /* esperado: sem armazenamento */ }
  function grava() { try { localStorage.setItem('eizou.anim', JSON.stringify(opc)); } catch (e) { /* esperado: sem armazenamento */ } }

  /* posição (0–1) do i-ésimo de n intermediários, pela curva */
  function espacos(n, curva) {
    var L = [];
    for (var i = 1; i <= n; i++) {
      var u = i / (n + 1);
      if (curva === 'sai') u = u * u; else if (curva === 'chega') u = 1 - (1 - u) * (1 - u); else if (curva === 'dois') u = 0.5 - 0.5 * Math.cos(Math.PI * u);
      L.push(Math.round(u * 1000) / 1000);
    }
    return L;
  }
  function chaves() { var D = E().D(); return D.quadros.map(function (q, i) { return q.tipo === 'chave' ? i : -1; }).filter(function (i) { return i >= 0; }); }
  /* cebola: o k-ésimo vizinho (k<0 antes, k>0 depois); com "só chaves", conta só as chaves */
  function vizinho(Q, k) {
    if (!opc.soChaves) return Q + k;
    var K = chaves(); if (!K.length) return Q + k;
    if (k < 0) { var a = K.filter(function (i) { return i < Q; }); return a.length >= -k ? a[a.length + k] : -1; }
    var d = K.filter(function (i) { return i > Q; }); return d.length >= k ? d[k - 1] : -1;
  }
  function marca(tipo) {
    var a = E(), D = a.D(), q = D.quadros[a.Q()]; if (!q) return;
    a.guardaEst();
    if (tipo && q.tipo !== tipo) { q.tipo = tipo; if (tipo !== 'entre') delete q.esp; } else { delete q.tipo; delete q.esp; }
    a.marcaEst(); a.msg('Quadro ' + (a.Q() + 1) + (q.tipo ? ': ' + TIPOS[q.tipo] + '.' : ': sem marca.'));
  }
  function pulaChave(dir) {
    var a = E(), Q = a.Q(), K = chaves();
    if (!K.length) { a.msg('Nenhuma chave marcada ainda (Shift+K marca o quadro como chave).'); return; }
    var alvo = dir < 0 ? K.filter(function (i) { return i < Q; }).pop() : K.filter(function (i) { return i > Q; })[0];
    if (alvo == null) { a.msg(dir < 0 ? 'Essa é a primeira chave.' : 'Essa é a última chave.'); return; }
    a.vaiPara(alvo);
  }
  function timing(n) {
    var a = E(), D = a.D(), tr = a.trecho ? a.trecho() : null;
    a.guardaEst();
    D.quadros.forEach(function (q, i) { if (!tr || (i >= tr[0] && i <= tr[1])) q.dur = n; });
    a.marcaEst(); a.msg((tr ? 'O trecho' : 'Todos os quadros') + ' agora de ' + n + ' em ' + n + '.');
  }
  /* janelinha da régua de espaçamento */
  function regua() {
    var a = E(), D = a.D(), Q = a.Q();
    var f = document.createElement('div'); f.className = 'cspFundo';
    var j = document.createElement('div'); j.className = 'cspJan'; j.style.width = 'min(420px,92vw)'; f.appendChild(j);
    j.innerHTML = '<h3>Régua de espaçamento</h3><p class="cspNota">Cria os intermediários vazios logo depois do quadro ' + (Q + 1) + ' (que vira chave), já marcados com a posição de cada um entre as duas chaves.</p>';
    var l1 = document.createElement('label'); l1.className = 'expLin'; l1.innerHTML = '<span>Quantos intermediários</span>';
    var n = document.createElement('input'); n.type = 'number'; n.min = 1; n.max = 15; n.value = 3; n.style.width = '64px'; l1.appendChild(n); j.appendChild(l1);
    var l2 = document.createElement('label'); l2.className = 'expLin'; l2.innerHTML = '<span>Espaçamento</span>';
    var cv = document.createElement('select'); Object.keys(CURVAS).forEach(function (k) { var o = document.createElement('option'); o.value = k; o.textContent = CURVAS[k]; cv.appendChild(o); }); l2.appendChild(cv); j.appendChild(l2);
    var pre = document.createElement('canvas'); pre.width = 380; pre.height = 54; pre.style.cssText = 'display:block;width:100%;margin:8px 0;background:var(--pn3);border:1px solid var(--bd)'; j.appendChild(pre);
    function desenhaPre() {
      var g = pre.getContext('2d'), W = pre.width, H = pre.height, x0 = 20, x1 = W - 20, y = H / 2;
      g.clearRect(0, 0, W, H); g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--tx') || '#222'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
      [[x0, 16], [x1, 16]].forEach(function (p) { g.fillStyle = '#e5484d'; g.fillRect(p[0] - 2, y - p[1] / 2, 4, p[1]); });
      espacos(Math.max(1, Math.min(15, +n.value || 1)), cv.value).forEach(function (u) { var x = x0 + (x1 - x0) * u; g.fillStyle = '#3b82f6'; g.fillRect(x - 1, y - 7, 2, 14); });
    }
    n.oninput = desenhaPre; cv.onchange = desenhaPre; desenhaPre();
    var bt = document.createElement('div'); bt.className = 'cspBot'; bt.style.justifyContent = 'flex-end';
    var no = document.createElement('button'); no.textContent = 'Cancelar'; var ok = document.createElement('button'); ok.textContent = 'Criar'; ok.className = 'cspOk';
    bt.appendChild(no); bt.appendChild(ok); j.appendChild(bt);
    no.onclick = function () { f.remove(); };
    ok.onclick = function () {
      var qn = Math.max(1, Math.min(15, +n.value || 1)), es = espacos(qn, cv.value);
      a.guardaEst();
      var q = D.quadros[Q]; q.tipo = 'chave'; delete q.esp;
      var novos = es.map(function (u) { return { id: a.nid('q'), dur: q.dur || 1, tipo: 'entre', esp: u }; });
      Array.prototype.splice.apply(D.quadros, [Q + 1, 0].concat(novos));
      a.marcaEst(); f.remove(); a.vaiPara(Q + 1);
      a.msg(qn + (qn > 1 ? ' intermediários criados' : ' intermediário criado') + ' (' + CURVAS[cv.value].toLowerCase() + '). Desenhe a próxima chave depois deles.');
    };
    f.addEventListener('mousedown', function (e) { if (e.target === f) f.remove(); });
    document.body.appendChild(f); n.focus(); n.select();
  }

  /* marcas na linha do tempo (chamado pelo bancada.js depois de redesenhar os quadros e as faixas) */
  function decora() {
    var a = E(); if (!a || !a.D()) return; var D = a.D();
    [].forEach.call(document.querySelectorAll('.qd[data-i],.fb[data-i]'), function (el) {
      var q = D.quadros[+el.dataset.i]; el.classList.remove('tk-chave', 'tk-quebra', 'tk-entre');
      var old = el.querySelector('.tkEsp'); if (old) old.remove();
      if (!q || !q.tipo) return;
      el.classList.add('tk-' + q.tipo);
      if (q.tipo === 'entre' && q.esp != null) el.title = (el.title || '').replace(/ · intermediário.*$/, '') + ' · intermediário a ' + Math.round(q.esp * 100) + '% do caminho';
      if (q.tipo === 'entre' && q.esp != null && el.classList.contains('qd')) { var s = document.createElement('b'); s.className = 'tkEsp'; s.textContent = Math.round(q.esp * 100) + '%'; s.title = 'Intermediário a ' + Math.round(q.esp * 100) + '% do caminho entre as chaves'; el.appendChild(s); }
    });
    var q = D.quadros[a.Q()], ti = $('tInfo');
    if (ti) ti.textContent = ti.textContent.replace(/ · (Chave|Quebra|Intermediário).*$/, '');
    if (ti && q && q.tipo) ti.textContent += ' · ' + TIPOS[q.tipo] + (q.tipo === 'entre' && q.esp != null ? ' a ' + Math.round(q.esp * 100) + '%' : '');
  }

  /* menu Animação e a opção na linha do tempo */
  function monta() {
    var sub = document.querySelector('#menu .mi:nth-child(3) .sub'); if (!sub) return;
    var html = '<hr><button data-an="chave">Marcar como chave<kbd>Shift+K</kbd></button><button data-an="quebra">Marcar como quebra<kbd>Shift+J</kbd></button><button data-an="entre">Marcar como intermediário<kbd>Shift+I</kbd></button>' +
      '<button data-an="ant">Ir para a chave anterior<kbd>Shift+←</kbd></button><button data-an="prox">Ir para a próxima chave<kbd>Shift+→</kbd></button><hr>' +
      '<button data-an="regua">Régua de espaçamento…</button><button data-an="t1">Timing: tudo de 1 em 1</button><button data-an="t2">Timing: tudo de 2 em 2</button><button data-an="t3">Timing: tudo de 3 em 3</button><hr>' +
      '<button data-an="auto">Auto-quadro (desenhar num quadro segurado cria desenho novo)<kbd></kbd></button>';
    sub.insertAdjacentHTML('beforeend', html);
    sub.addEventListener('click', function (e) {
      var b = e.target.closest('[data-an]'); if (!b) return;
      var k = b.dataset.an; document.querySelectorAll('.mi.abre').forEach(function (m) { m.classList.remove('abre'); });
      if (TIPOS[k]) marca(k); else if (k === 'ant') pulaChave(-1); else if (k === 'prox') pulaChave(1); else if (k === 'regua') regua();
      else if (k[0] === 't') timing(+k[1]); else if (k === 'auto') { opc.auto = !opc.auto; grava(); marcaAuto(); E().msg(opc.auto ? 'Auto-quadro ligado: desenhar num quadro segurado cria um desenho novo.' : 'Auto-quadro desligado.'); }
    });
    marcaAuto();
    var ceb = $('cebola'); if (ceb && ceb.parentNode) {
      var l = document.createElement('label'); l.className = 'chk'; l.title = 'Papel vegetal só nas chaves (marque quadros como chave com Shift+K)';
      l.innerHTML = '<input type="checkbox" id="cebChaves"' + (opc.soChaves ? ' checked' : '') + '> só chaves';
      ceb.parentNode.parentNode.insertBefore(l, ceb.parentNode.nextSibling);
      $('cebChaves').onchange = function () { opc.soChaves = this.checked; grava(); E().desenha(); };
    }
  }
  function marcaAuto() { var b = document.querySelector('[data-an=auto] kbd'); if (b) b.textContent = opc.auto ? '✓' : ''; }
  document.addEventListener('keydown', function (e) {
    if (!e.shiftKey || e.ctrlKey || e.altKey || !E() || !E().D()) return;
    var t = e.target; if (t && (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable)) return;
    var k = e.key.toLowerCase();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); pulaChave(e.key === 'ArrowLeft' ? -1 : 1); return; }
    var m = { k: 'chave', j: 'quebra', i: 'entre' }[k]; if (m) { e.preventDefault(); e.stopImmediatePropagation(); marca(m); }
  }, true);
  var st = document.createElement('style');
  st.textContent = '.qd.tk-chave,.fb.tk-chave{box-shadow:inset 0 -4px 0 #e5484d}.qd.tk-quebra,.fb.tk-quebra{box-shadow:inset 0 -4px 0 #3b82f6}.qd.tk-entre,.fb.tk-entre{box-shadow:inset 0 -4px 0 #9ca3af}' +
    '.qd.on.tk-chave{box-shadow:inset 0 -4px 0 #e5484d,0 0 0 2px var(--sel)}.qd{position:relative}.tkEsp{position:absolute;right:2px;top:1px;font:700 9px/12px system-ui;color:#fff;background:rgba(59,130,246,.85);border-radius:3px;padding:0 3px;pointer-events:none}';
  document.head.appendChild(st);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', monta); else monta();
  window.EizouAnim = { vizinho: vizinho, decora: decora, autoQuadro: function () { return opc.auto; }, espacos: espacos, marca: marca, pulaChave: pulaChave, timing: timing, _opc: opc };
})();
