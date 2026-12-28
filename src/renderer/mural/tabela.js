/* Mural › tabela (28/12, o "banco de dados" do Notion, simples): cartão 🗃️ Tabela com colunas de tipos diferentes —
 * texto, caixinha, opção (com cores), data e número — e linhas. Clicar no nome da coluna ordena; botão direito no
 * nome renomeia, troca o tipo ou tira a coluna. ＋ embaixo põe linha, ＋ no canto põe coluna. */
(function () {
  'use strict';
  if (!window.MuralExtras) return;
  var TIPOS = { texto: 'Texto', check: 'Caixinha', opcao: 'Opção', data: 'Data', numero: 'Número' };
  var CORES_OP = ['#fde68a', '#bfdbfe', '#bbf7d0', '#fbcfe8', '#ddd6fe', '#fed7aa', '#e5e7eb'];
  function ordem(c) {
    var L = (c.linhas || []).slice(); if (!c.ord || !c.ord.col) return L;
    var col = (c.cols || []).find(function (x) { return x.id === c.ord.col; }); if (!col) return L;
    var k = function (r) { var v = r.v[col.id]; if (col.tipo === 'numero') return v === '' || v == null ? -Infinity : +v; if (col.tipo === 'check') return v ? 1 : 0; if (col.tipo === 'opcao') return (col.ops || []).indexOf(v); return String(v == null ? '' : v).toLowerCase(); };
    L.sort(function (a, b) { var x = k(a), y = k(b); return (x < y ? -1 : x > y ? 1 : 0) * (c.ord.dir || 1); });
    return L;
  }
  function corOp(col, v) { var i = (col.ops || []).indexOf(v); return CORES_OP[(i < 0 ? 0 : i) % CORES_OP.length]; }
  window.MuralTipos.tabela = {
    w: 560,
    novo: function (c) {
      if (c.cols) return;
      var a = 'k' + Math.random().toString(36).slice(2, 7), b = 'k' + Math.random().toString(36).slice(2, 7), d = 'k' + Math.random().toString(36).slice(2, 7);
      c.titulo = 'Tabela'; c.cols = [{ id: a, nome: 'Nome', tipo: 'texto' }, { id: b, nome: 'Situação', tipo: 'opcao', ops: ['A fazer', 'Fazendo', 'Feito'] }, { id: d, nome: 'Data', tipo: 'data' }];
      c.linhas = [{ id: 'r1', v: {} }, { id: 'r2', v: {} }];
    },
    desenha: function (c, d, api) {
      d.appendChild(api.editavel(api.el('div', 'h tbTit'), c.titulo, 'Tabela', function (v) { c.titulo = v; }));
      var tb = document.createElement('table'); tb.className = 'tb';
      var th = document.createElement('tr');
      (c.cols || []).forEach(function (col) {
        var h = document.createElement('th'); h.textContent = col.nome + (c.ord && c.ord.col === col.id ? (c.ord.dir > 0 ? ' ▲' : ' ▼') : ''); h.title = TIPOS[col.tipo] + ' — clique ordena, botão direito muda';
        h.onclick = function () { c.ord = c.ord && c.ord.col === col.id ? (c.ord.dir > 0 ? { col: col.id, dir: -1 } : null) : { col: col.id, dir: 1 }; if (!c.ord) delete c.ord; api.mudou(); };
        h.oncontextmenu = function (e) { e.preventDefault(); e.stopPropagation(); menuCol(c, col, api, h); };
        th.appendChild(h);
      });
      var mais = document.createElement('th'); mais.className = 'tbMais'; mais.textContent = '＋'; mais.title = 'Pôr uma coluna'; mais.onclick = function () { novaCol(c, api, mais); }; th.appendChild(mais);
      tb.appendChild(th);
      ordem(c).forEach(function (r) {
        var tr = document.createElement('tr');
        (c.cols || []).forEach(function (col) {
          var td = document.createElement('td'), v = r.v[col.id];
          var muda = function (nv, redesenha) { api.marcaDesfazer(); if (nv === '' || nv == null || nv === false) delete r.v[col.id]; else r.v[col.id] = nv; if (redesenha) api.mudou(); else api.salva(); };
          if (col.tipo === 'check') { var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!v; cb.onchange = function () { muda(cb.checked, true); }; td.appendChild(cb); td.className = 'tbC'; }
          else if (col.tipo === 'data') { var dt = document.createElement('input'); dt.type = 'date'; dt.value = v || ''; dt.onchange = function () { muda(dt.value, false); }; td.appendChild(dt); }
          else if (col.tipo === 'numero') { var nu = document.createElement('input'); nu.type = 'number'; nu.value = v == null ? '' : v; nu.onchange = function () { muda(nu.value === '' ? '' : +nu.value, false); }; nu.onkeydown = function (e) { e.stopPropagation(); }; td.appendChild(nu); }
          else if (col.tipo === 'opcao') {
            var s = document.createElement('select'); s.innerHTML = '<option value="">—</option>' + (col.ops || []).map(function (o) { return '<option>' + o.replace(/[<>&]/g, '') + '</option>'; }).join(''); s.value = v || '';
            if (v) s.style.background = corOp(col, v);
            s.onchange = function () { muda(s.value, true); }; td.appendChild(s);
          } else td.appendChild(api.editavel(api.el('div', 'tbTx'), v || '', '', function (nv) { if (nv.trim()) r.v[col.id] = nv.slice(0, 2000); else delete r.v[col.id]; }));
          tr.appendChild(td);
        });
        var x = document.createElement('td'); x.className = 'tbX'; x.textContent = '✕'; x.title = 'Tirar a linha'; x.onclick = function () { api.marcaDesfazer(); c.linhas = c.linhas.filter(function (q) { return q !== r; }); api.mudou(); }; tr.appendChild(x);
        tb.appendChild(tr);
      });
      d.appendChild(tb);
      var nl = api.el('button', 'mxbtn tbNova', '＋ linha'); nl.onclick = function () { api.marcaDesfazer(); (c.linhas = c.linhas || []).push({ id: api.nid('r'), v: {} }); api.mudou(); };
      d.appendChild(nl);
      d.appendChild(api.el('span', 'tbQt', (c.linhas || []).length + ' linhas'));
      tb.addEventListener('mousedown', function (e) { if (e.target.closest('th,td')) e.stopPropagation(); });   // mexer na tabela não arrasta o cartão
    }
  };
  function pop(api, perto) { api.fechaPops(); var p = api.el('div', 'pop'); var r = perto.getBoundingClientRect(); p.style.left = Math.min(r.left, innerWidth - 240) + 'px'; p.style.top = (r.bottom + 4) + 'px'; document.body.appendChild(p); setTimeout(function () { document.addEventListener('mousedown', function fora(e) { if (!p.contains(e.target)) { p.remove(); document.removeEventListener('mousedown', fora); } }); }, 0); return p; }
  function botao(p, api, txt, fn) { var b = api.el('button', 'mod'); b.appendChild(api.el('b', null, txt)); b.onclick = function () { api.fechaPops(); fn(); }; p.appendChild(b); }
  function novaCol(c, api, perto) {
    var p = pop(api, perto); p.appendChild(api.el('h4', null, 'Coluna nova de…'));
    Object.keys(TIPOS).forEach(function (t) { botao(p, api, TIPOS[t], function () { window.perguntaTexto('Nome da coluna:', TIPOS[t]).then(function (n) { if (n === null) return; api.marcaDesfazer(); var col = { id: api.nid('k'), nome: n.trim().slice(0, 40) || TIPOS[t], tipo: t }; if (t === 'opcao') col.ops = ['Sim', 'Não']; c.cols.push(col); api.mudou(); }); }); });
  }
  function menuCol(c, col, api, perto) {
    var p = pop(api, perto); p.appendChild(api.el('h4', null, col.nome + ' · ' + TIPOS[col.tipo]));
    botao(p, api, 'Renomear', function () { window.perguntaTexto('Nome da coluna:', col.nome).then(function (n) { if (n === null) return; api.marcaDesfazer(); col.nome = n.trim().slice(0, 40) || col.nome; api.mudou(); }); });
    if (col.tipo === 'opcao') botao(p, api, 'Opções…', function () { window.perguntaTexto('Opções, separadas por vírgula:', (col.ops || []).join(', ')).then(function (n) { if (n === null) return; api.marcaDesfazer(); col.ops = n.split(',').map(function (s) { return s.trim().slice(0, 40); }).filter(Boolean).slice(0, 20); api.mudou(); }); });
    Object.keys(TIPOS).forEach(function (t) { if (t !== col.tipo) botao(p, api, 'Virar ' + TIPOS[t], function () { api.marcaDesfazer(); col.tipo = t; if (t === 'opcao' && !col.ops) { var vs = {}; c.linhas.forEach(function (r) { if (r.v[col.id] != null && r.v[col.id] !== '') vs[String(r.v[col.id])] = 1; }); col.ops = Object.keys(vs).slice(0, 20); if (!col.ops.length) col.ops = ['Sim', 'Não']; } api.mudou(); }); });
    if (c.cols.length > 1) botao(p, api, '🗑 Tirar a coluna', function () { api.marcaDesfazer(); c.cols = c.cols.filter(function (x) { return x !== col; }); c.linhas.forEach(function (r) { delete r.v[col.id]; }); if (c.ord && c.ord.col === col.id) delete c.ord; api.mudou(); });
  }
  var st = document.createElement('style');
  st.textContent = '.c.tabela{padding:10px 12px}.tbTit{font-weight:700;margin-bottom:6px}.tb{width:100%;border-collapse:collapse;font-size:12.5px}.tb th{text-align:left;font-weight:600;color:var(--mu);border-bottom:1px solid var(--bd);padding:4px 6px;cursor:var(--cur-p,pointer);white-space:nowrap;user-select:none}' +
    '.tb td{border-bottom:1px solid var(--bd);padding:3px 6px;vertical-align:middle}.tb td input[type=date],.tb td input[type=number],.tb td select{border:0;background:transparent;font:inherit;color:var(--tx);width:100%;border-radius:5px;padding:1px 3px}.tb td select{appearance:none;cursor:var(--cur-p,pointer)}' +
    '.tbTx{min-height:18px;outline:0}.tbC{text-align:center}.tbX{width:14px;color:var(--mu);opacity:0;cursor:var(--cur-p,pointer)}.tb tr:hover .tbX{opacity:.7}.tbMais{width:16px;color:var(--mu)}.tbNova{margin-top:6px}.tbQt{font-size:11px;color:var(--mu);margin-left:8px}';
  document.head.appendChild(st);
  MuralExtras.registra({ id: 'tabela', nome: 'Tabelas', botoes: [{ ico: '🗃️', nome: 'Tabela', mais: true, title: 'Tabela com colunas (texto, caixinha, opção, data, número)', fn: function () { window.MuralAPI.adiciona('tabela'); } }] });
  window.__muralTabela = { ordem: ordem };
})();
