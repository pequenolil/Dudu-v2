/* Mural › funções do Notion (28/12, pedido do Lucas: "adicionar as funções do Notion, num modo separado, que dê só pra
 * deletar caso tenha quebrado o mural"). TUDO fica neste arquivo: apagar a linha <script src="mural/notion.js"> do
 * mural.html tira as funções e o mural continua como antes (as propriedades já gravadas ficam guardadas, sem efeito).
 *
 *  1. Propriedades nos cartões (botão direito › 🏷️ Propriedades): status, data, prioridade e tags. Aparecem como
 *     etiquetas no pé do cartão.
 *  2. Visões (⋯ Mais › 🗂️ Visões): os cartões deste mural como Quadro (colunas por status, arrastar muda o status),
 *     Tabela (clique no título da coluna ordena) e Calendário (pela data; arrastar um cartão sem data para um dia põe a
 *     data). Clique num cartão leva até ele.
 *  3. [[links]]: escreva [[Nome]] num cartão e aparece um atalho para o cartão (ou mural) com esse nome; se não existir,
 *     o atalho cria. Botão direito › ↩ Onde isso aparece: os cartões que citam este.
 *  4. Menu "/": aperte / com o mouse num lugar do mural (fora de um texto) e escolha o que criar ali.
 * Usa os componentes de shared/base.css (du-*). */
(function () {
  'use strict';
  if (!window.MuralExtras) return;
  var STATUS = ['A fazer', 'Fazendo', 'Feito'], CORS = { 'A fazer': '#94a3b8', 'Fazendo': '#f59e0b', 'Feito': '#22c55e' };
  var PRIO = { 1: 'Baixa', 2: 'Média', 3: 'Alta' }, PRIOC = { 1: '#60a5fa', 2: '#f59e0b', 3: '#ef4444' };
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var RE_LINK = /\[\[([^\]\n]{1,80})\]\]/g;
  function A() { return window.MuralAPI; }
  function el(t, cls, txt) { var e = document.createElement(t); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function nome(c) {
    var t = c.titulo || c.texto || c.nome || c.url || '';
    t = String(t).replace(/<[^>]+>/g, ' ').split('\n').map(function (s) { return s.replace(/^[#>*\-\s]+/, '').trim(); }).filter(Boolean)[0] || '';
    return t || ({ tarefas: 'Lista', imagem: 'Imagem', cor: 'Cor', coluna: 'Coluna', tabela: 'Tabela', pagina: 'Página' }[c.tipo] || 'Cartão');
  }
  function textoDe(c) { return [c.titulo, c.texto].concat((c.itens || []).map(function (i) { return i.t; })).filter(Boolean).join('\n'); }
  function hojeK() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function dataCurta(k) { var p = String(k).split('-'); return p.length === 3 ? +p[2] + '/' + +p[1] : k; }
  function cartoes() { var a = A(); return a && a.M() ? a.M().cartoes.filter(function (c) { return c && c.tipo !== 'traco'; }) : []; }
  function vaiAte(c) {
    var a = A(); if (!a || !c) return;
    var pr = a.palco.getBoundingClientRect(), V = a.V(), e = a.mundo.querySelector('[data-id="' + c.id + '"]'), h = e ? e.offsetHeight : 120;
    a.poeVista({ x: pr.width / 2 - ((c.x || 0) + (c.w || 200) / 2) * V.z, y: pr.height / 2 - ((c.y || 0) + h / 2) * V.z });
    a.escolhe([c.id]);
  }
  function fora(p, fn) { setTimeout(function () { document.addEventListener('mousedown', function f(ev) { if (!p.contains(ev.target)) { p.remove(); document.removeEventListener('mousedown', f, true); if (fn) fn(); } }, true); }, 0); }

  /* ---------- 1. propriedades ---------- */
  function abreProps(c, perto) {
    var a = A(); a.fechaPops(); fechaTudo();
    var pr = c.props || {}, p = el('div', 'du-painel nxProps'); document.body.appendChild(p);
    var r = perto ? perto.getBoundingClientRect() : { right: innerWidth / 2, top: innerHeight / 3 };
    p.style.left = Math.min(r.right + 8, innerWidth - 290) + 'px'; p.style.top = Math.max(8, Math.min(r.top, innerHeight - 330)) + 'px';
    var t = el('div', 'du-painel-tit'); t.appendChild(el('span', null, '🏷️ Propriedades')); t.appendChild(el('span', 'du-esp')); p.appendChild(t);
    var corpo = el('div', 'nxPC'); p.appendChild(corpo);
    function linha(rot, campo) { var l = el('label', 'nxL'); l.appendChild(el('span', null, rot)); l.appendChild(campo); corpo.appendChild(l); return campo; }
    var st = el('select', 'du-campo'); [''].concat(STATUS).forEach(function (s) { var o = el('option', null, s || '—'); o.value = s; st.appendChild(o); }); st.value = pr.status || ''; linha('Status', st);
    var dt = el('input', 'du-campo'); dt.type = 'date'; dt.value = pr.data || ''; linha('Data', dt);
    var pi = el('select', 'du-campo'); ['', '1', '2', '3'].forEach(function (s) { var o = el('option', null, s ? PRIO[s] : '—'); o.value = s; pi.appendChild(o); }); pi.value = pr.prio ? String(pr.prio) : ''; linha('Prioridade', pi);
    var tg = el('input', 'du-campo'); tg.placeholder = 'personagem, cliente…'; tg.value = (pr.tags || []).join(', '); linha('Tags', tg);
    var bt = el('div', 'nxBt'); var ok = el('button', 'du-btn pri', 'Pronto'); var lim = el('button', 'du-btn', 'Tirar tudo'); bt.appendChild(lim); bt.appendChild(ok); p.appendChild(bt);
    function grava() {
      var n = { status: st.value || undefined, data: dt.value || undefined, prio: pi.value ? +pi.value : undefined, tags: tg.value.split(',').map(function (s) { return s.trim().replace(/^#/, '').slice(0, 30); }).filter(Boolean).slice(0, 12) };
      if (!n.tags.length) delete n.tags; Object.keys(n).forEach(function (k) { if (n[k] === undefined) delete n[k]; });
      a.marcaDesfazer(); if (Object.keys(n).length) c.props = n; else delete c.props; a.mudou();
    }
    [st, dt, pi].forEach(function (x) { x.addEventListener('change', grava); });
    tg.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { grava(); p.remove(); } if (e.key === 'Escape') p.remove(); });
    tg.addEventListener('change', grava);
    ok.onclick = function () { grava(); p.remove(); };
    lim.onclick = function () { a.marcaDesfazer(); delete c.props; a.mudou(); p.remove(); };
    p.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    fora(p, grava);
  }
  function chipsDe(c) {
    var pr = c.props || {}, L = [];
    if (pr.status) L.push({ t: pr.status, cor: CORS[pr.status] });
    if (pr.data) { var atras = pr.status !== 'Feito' && pr.data < hojeK(); L.push({ t: '📅 ' + dataCurta(pr.data), cor: atras ? '#ef4444' : null }); }
    if (pr.prio) L.push({ t: '● ' + PRIO[pr.prio], cor: PRIOC[pr.prio] });
    (pr.tags || []).forEach(function (t) { L.push({ t: '#' + t }); });
    return L;
  }
  function decora(c, d, api) {
    var L = chipsDe(c), links = [];
    var tx = textoDe(c), m; RE_LINK.lastIndex = 0; while ((m = RE_LINK.exec(tx)) && links.length < 8) links.push(m[1].trim());
    if (!L.length && !links.length) return;
    var pe = el('div', 'nxPe');
    L.forEach(function (x) { var s = el('span', 'du-chip', x.t); if (x.cor) { s.style.background = 'color-mix(in srgb,' + x.cor + ' 20%,transparent)'; s.style.color = 'color-mix(in srgb,' + x.cor + ' 75%,var(--tx))'; } pe.appendChild(s); });
    links.forEach(function (n) {
      var alvo = acha(n, c), s = el('button', 'du-chip nxLk' + (alvo ? '' : ' nxNovo'), (alvo ? '🔗 ' : '＋ ') + n);
      s.title = alvo ? (alvo.mural ? 'Abrir o mural “' + n + '”' : 'Ir até “' + n + '”') : 'Criar um cartão “' + n + '”';
      s.addEventListener('mousedown', function (e) { e.stopPropagation(); });
      s.addEventListener('click', function (e) { e.stopPropagation(); segue(n, c); });
      pe.appendChild(s);
    });
    pe.addEventListener('mousedown', function (e) { if (e.target === pe) return; e.stopPropagation(); });
    d.appendChild(pe);
  }

  /* ---------- 3. [[links]] ---------- */
  var MURAIS = [];
  function carregaMurais() { var a = A(); if (a && a.A && a.A.lista) a.A.lista().then(function (L) { MURAIS = L || []; }).catch(function () { MURAIS = []; /* esperado: sem lista */ }); }
  function acha(n, origem) {
    var k = n.toLowerCase(), c = cartoes().find(function (x) { return x !== origem && nome(x).toLowerCase() === k; });
    if (c) return c;
    var m = MURAIS.find(function (x) { return String(x.nome || '').toLowerCase() === k; });
    return m ? { mural: m.id } : null;
  }
  function segue(n, origem) {
    var a = A(), alvo = acha(n, origem);
    if (alvo && alvo.mural) { a.ir(alvo.mural, []); return; }
    if (alvo) { vaiAte(alvo); return; }
    var c = a.novo('nota', (origem.x || 0) + (origem.w || 260) + 60, origem.y || 0, { texto: n });
    a.marcaDesfazer(); a.M().cartoes.push(c); a.mudou(); vaiAte(c); a.toast('Criei o cartão “' + n + '”.');
  }
  function ondeAparece(c, perto) {
    var a = A(), k = nome(c).toLowerCase(), L = cartoes().filter(function (x) {
      if (x === c) return false; var tx = textoDe(x), m; RE_LINK.lastIndex = 0;
      while ((m = RE_LINK.exec(tx))) if (m[1].trim().toLowerCase() === k) return true; return false;
    });
    a.fechaPops(); fechaTudo();
    var p = el('div', 'du-painel nxOnde'); document.body.appendChild(p);
    var r = perto ? perto.getBoundingClientRect() : { right: innerWidth / 2, top: innerHeight / 3 };
    p.style.left = Math.min(r.right + 8, innerWidth - 300) + 'px'; p.style.top = Math.max(8, Math.min(r.top, innerHeight - 300)) + 'px';
    var t = el('div', 'du-painel-tit'); t.appendChild(el('span', null, '↩ Onde “' + nome(c) + '” aparece')); p.appendChild(t);
    var li = el('div', 'du-lista nxLi'); p.appendChild(li);
    if (!L.length) li.appendChild(el('div', 'du-vazio', 'Nenhum cartão cita este ainda. Escreva [[' + nome(c) + ']] em outro cartão.'));
    L.forEach(function (x) { var it = el('div', 'du-item'); it.appendChild(el('span', null, nome(x))); it.appendChild(el('small', null, x.tipo)); it.onclick = function () { p.remove(); vaiAte(x); }; li.appendChild(it); });
    p.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    fora(p);
  }

  /* ---------- 2. visões ---------- */
  var V = { aba: 'quadro', busca: '', tag: '', ord: { k: 'nome', d: 1 }, mes: null };
  try { var v0 = JSON.parse(localStorage.getItem('mural.notion.visao') || 'null'); if (v0 && v0.aba) V.aba = v0.aba; } catch (e) { /* esperado: sem armazenamento */ }
  var cx = null;
  function fechaTudo() { [].forEach.call(document.querySelectorAll('.nxProps,.nxOnde,.nxBarra'), function (p) { p.remove(); }); }
  function filtrados() {
    var b = V.busca.toLowerCase();
    return cartoes().filter(function (c) {
      if (c.tipo === 'coluna' || c.tipo === 'mural') return false;
      if (b && (nome(c) + ' ' + textoDe(c)).toLowerCase().indexOf(b) < 0) return false;
      if (V.tag && !((c.props || {}).tags || []).includes(V.tag)) return false;
      return true;
    });
  }
  function abreVisoes() {
    if (cx) { cx.remove(); cx = null; return; }
    carregaMurais();
    cx = el('div', 'du-painel nxVis du-calmo'); document.body.appendChild(cx);
    var t = el('div', 'du-painel-tit'); t.appendChild(el('span', null, '🗂️ Visões'));
    var abas = el('div', 'du-abas'); [['quadro', 'Quadro'], ['tabela', 'Tabela'], ['calendario', 'Calendário']].forEach(function (x) {
      var b = el('button', 'du-aba' + (V.aba === x[0] ? ' on' : ''), x[1]); b.onclick = function () { V.aba = x[0]; try { localStorage.setItem('mural.notion.visao', JSON.stringify({ aba: V.aba })); } catch (e) { /* esperado: sem armazenamento */ } [].forEach.call(abas.children, function (y) { y.classList.toggle('on', y === b); }); mostra(); }; abas.appendChild(b);
    });
    t.appendChild(abas);
    var bus = el('input', 'du-campo'); bus.placeholder = 'Procurar…'; bus.value = V.busca; bus.oninput = function () { V.busca = bus.value; mostra(); }; bus.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') abreVisoes(); });
    var tg = el('select', 'du-campo'); t.appendChild(bus); t.appendChild(tg);
    t.appendChild(el('span', 'du-esp'));
    var x = el('button', 'du-btn ico', '✕'); x.title = 'Fechar (Esc)'; x.onclick = abreVisoes; t.appendChild(x);
    cx.appendChild(t);
    var corpo = el('div', 'nxCorpo'); cx.appendChild(corpo);
    function tags() { var S = {}; cartoes().forEach(function (c) { ((c.props || {}).tags || []).forEach(function (k) { S[k] = 1; }); }); tg.innerHTML = ''; var o = el('option', null, 'Todas as tags'); o.value = ''; tg.appendChild(o); Object.keys(S).sort().forEach(function (k) { var oo = el('option', null, '#' + k); oo.value = k; tg.appendChild(oo); }); tg.value = V.tag; }
    tg.onchange = function () { V.tag = tg.value; mostra(); };
    function linhaCartao(c, arrasta) {
      var it = el('div', 'nxCard'); it.appendChild(el('b', null, nome(c)));
      var ch = el('div', 'nxChips'); chipsDe(c).forEach(function (k) { if (k.t === (c.props || {}).status) return; var s = el('span', 'du-chip', k.t); if (k.cor) s.style.color = k.cor; ch.appendChild(s); }); if (ch.children.length) it.appendChild(ch);
      it.onclick = function () { vaiAte(c); };
      if (arrasta) { it.draggable = true; it.ondragstart = function (e) { e.dataTransfer.setData('text/nx', c.id); e.dataTransfer.effectAllowed = 'move'; }; }
      return it;
    }
    function solta(alvo, fn) {
      alvo.ondragover = function (e) { if (e.dataTransfer.types.indexOf('text/nx') >= 0) { e.preventDefault(); alvo.classList.add('nxSobre'); } };
      alvo.ondragleave = function () { alvo.classList.remove('nxSobre'); };
      alvo.ondrop = function (e) { e.preventDefault(); alvo.classList.remove('nxSobre'); var id = e.dataTransfer.getData('text/nx'), c = A().porId(id); if (!c) return; A().marcaDesfazer(); c.props = c.props || {}; fn(c.props); Object.keys(c.props).forEach(function (k) { if (c.props[k] == null || c.props[k] === '') delete c.props[k]; }); if (!Object.keys(c.props).length) delete c.props; A().mudou(); mostra(); };
    }
    function quadro() {
      var L = filtrados(), g = el('div', 'nxQuadro');
      [''].concat(STATUS).forEach(function (s) {
        var col = el('div', 'nxCol'), cab = el('div', 'nxCab'); var bola = el('i'); bola.style.background = CORS[s] || 'var(--du-borda)'; cab.appendChild(bola);
        var meus = L.filter(function (c) { return ((c.props || {}).status || '') === s; });
        cab.appendChild(el('span', null, s || 'Sem status')); cab.appendChild(el('small', null, String(meus.length))); col.appendChild(cab);
        var li = el('div', 'nxColL'); meus.forEach(function (c) { li.appendChild(linhaCartao(c, true)); }); col.appendChild(li);
        solta(col, function (pr) { pr.status = s || undefined; });
        g.appendChild(col);
      });
      return g;
    }
    function tabela() {
      var L = filtrados(), COLS = [['nome', 'Nome'], ['status', 'Status'], ['data', 'Data'], ['prio', 'Prioridade'], ['tags', 'Tags'], ['tipo', 'Tipo']];
      var val = function (c, k) { var pr = c.props || {}; return k === 'nome' ? nome(c).toLowerCase() : k === 'tipo' ? c.tipo : k === 'tags' ? (pr.tags || []).join(',') : k === 'status' ? STATUS.indexOf(pr.status) : (pr[k] == null ? '' : pr[k]); };
      L.sort(function (a, b) { var x = val(a, V.ord.k), y = val(b, V.ord.k); return (x < y ? -1 : x > y ? 1 : 0) * V.ord.d; });
      var tb = el('table', 'nxTab'), tr = el('tr');
      COLS.forEach(function (k) { var th = el('th', null, k[1] + (V.ord.k === k[0] ? (V.ord.d > 0 ? ' ▲' : ' ▼') : '')); th.onclick = function () { V.ord = { k: k[0], d: V.ord.k === k[0] ? -V.ord.d : 1 }; mostra(); }; tr.appendChild(th); });
      tb.appendChild(tr);
      L.forEach(function (c) {
        var pr = c.props || {}, r = el('tr');
        [nome(c), pr.status || '', pr.data ? dataCurta(pr.data) : '', pr.prio ? PRIO[pr.prio] : '', (pr.tags || []).map(function (t) { return '#' + t; }).join(' '), c.tipo].forEach(function (v, i) { var td = el('td', null, v); if (i === 1 && pr.status) td.style.color = CORS[pr.status]; r.appendChild(td); });
        r.onclick = function () { vaiAte(c); }; tb.appendChild(r);
      });
      var w = el('div', 'nxTabW'); w.appendChild(tb); if (!L.length) w.appendChild(el('div', 'du-vazio', 'Nenhum cartão.'));
      return w;
    }
    function calendario() {
      var L = filtrados(), hoje = new Date(); if (!V.mes) V.mes = { a: hoje.getFullYear(), m: hoje.getMonth() };
      var w = el('div', 'nxCal'), top = el('div', 'nxCalT');
      var ant = el('button', 'du-btn ico', '‹'), prox = el('button', 'du-btn ico', '›');
      ant.onclick = function () { V.mes.m--; if (V.mes.m < 0) { V.mes.m = 11; V.mes.a--; } mostra(); }; prox.onclick = function () { V.mes.m++; if (V.mes.m > 11) { V.mes.m = 0; V.mes.a++; } mostra(); };
      top.appendChild(ant); top.appendChild(el('b', null, MESES[V.mes.m] + ' ' + V.mes.a)); top.appendChild(prox); w.appendChild(top);
      var g = el('div', 'nxCalG'); ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].forEach(function (d) { g.appendChild(el('div', 'nxDs', d)); });
      var ini = new Date(V.mes.a, V.mes.m, 1).getDay(), dias = new Date(V.mes.a, V.mes.m + 1, 0).getDate();
      for (var i = 0; i < ini; i++) g.appendChild(el('div', 'nxDia vazio'));
      for (var d = 1; d <= dias; d++) {
        var k = V.mes.a + '-' + String(V.mes.m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        var cel = el('div', 'nxDia' + (k === hojeK() ? ' hoje' : '')); cel.appendChild(el('small', null, String(d)));
        L.filter(function (c) { return (c.props || {}).data === k; }).forEach(function (c) { var it = linhaCartao(c, true); it.classList.add('mini'); cel.appendChild(it); });
        (function (kk) { solta(cel, function (pr) { pr.data = kk; }); })(k);
        g.appendChild(cel);
      }
      w.appendChild(g);
      var sem = L.filter(function (c) { return !(c.props || {}).data; });
      var sd = el('div', 'nxSem'); sd.appendChild(el('small', null, 'Sem data (arraste para um dia): ' + (sem.length ? '' : 'nenhum')));
      sem.slice(0, 40).forEach(function (c) { var it = linhaCartao(c, true); it.classList.add('mini'); sd.appendChild(it); });
      solta(sd, function (pr) { pr.data = undefined; });
      w.appendChild(sd);
      return w;
    }
    function mostra() { tags(); corpo.innerHTML = ''; corpo.appendChild(V.aba === 'tabela' ? tabela() : V.aba === 'calendario' ? calendario() : quadro()); }
    cx.mostra = mostra; mostra();
    cx.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    cx.addEventListener('wheel', function (e) { e.stopPropagation(); });
  }

  /* ---------- 4. menu "/" ---------- */
  var mouse = { x: innerWidth / 2, y: innerHeight / 2 };
  document.addEventListener('mousemove', function (e) { mouse = { x: e.clientX, y: e.clientY }; }, true);
  var OPCOES = [['nota', '📝', 'Nota'], ['tarefas', '☑️', 'Lista de tarefas'], ['titulo', '🔠', 'Título'], ['pagina', '📄', 'Página'], ['tabela', '🗃️', 'Tabela'],
    ['coluna', '🗂️', 'Coluna'], ['link', '🔗', 'Link'], ['cor', '🎨', 'Amostra de cor'], ['#bGal', '🖼️', 'Imagem da Galeria'], ['visoes', '📊', 'Visões (quadro, tabela, calendário)']];
  var ICO_BARRA = {"nota": "<path d=\"M6 3h9l4 4v14H6z\"/><path d=\"M14 3v5h5M9 12h7M9 16h5\"/>", "tarefas": "<rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"3\"/><path d=\"m8 12 3 3 5-6\"/>", "titulo": "<path d=\"M5 6V4h14v2M12 4v16M9 20h6\"/>", "pagina": "<path d=\"M6 3h9l4 4v14H6z\"/><path d=\"M14 3v5h5\"/>", "tabela": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 10h18M3 15h18M10 4v16\"/>", "coluna": "<rect x=\"4\" y=\"4\" width=\"7\" height=\"16\" rx=\"2\"/><rect x=\"13\" y=\"4\" width=\"7\" height=\"10\" rx=\"2\"/>", "link": "<path d=\"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1\"/><path d=\"M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1\"/>", "cor": "<path d=\"M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.9 1.2-1.8-.4-.9.2-1.9 1.2-1.9H17a4 4 0 0 0 4-4c0-5-4-10.3-9-10.3z\"/>", "#bGal": "<rect x=\"3\" y=\"3\" width=\"8\" height=\"8\" rx=\"2\"/><rect x=\"13\" y=\"3\" width=\"8\" height=\"8\" rx=\"2\"/><rect x=\"3\" y=\"13\" width=\"8\" height=\"8\" rx=\"2\"/><rect x=\"13\" y=\"13\" width=\"8\" height=\"8\" rx=\"2\"/>", "visoes": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M9 4v16M15 4v16\"/>"};   // 28/12: ícones de linha (a tela mais calma)
  function menuBarra() {
    var a = A(); if (!a) return; fechaTudo(); a.fechaPops();
    var pos = a.noMundo(mouse.x, mouse.y), p = el('div', 'du-menu nxBarra'); document.body.appendChild(p);
    p.style.left = Math.min(mouse.x, innerWidth - 240) + 'px'; p.style.top = Math.min(mouse.y, innerHeight - 380) + 'px';
    var q = el('input', 'du-campo'); q.placeholder = 'Criar… (digite para filtrar)'; p.appendChild(q);
    var sel = 0, vis = [];
    function lista() {
      [].forEach.call(p.querySelectorAll('button'), function (b) { b.remove(); });
      var t = q.value.toLowerCase(); vis = OPCOES.filter(function (o) { return !t || o[2].toLowerCase().indexOf(t) >= 0; }).filter(function (o) { return o[0][0] === '#' ? !!document.querySelector(o[0]) : (o[0] === 'visoes' || ['nota', 'tarefas', 'titulo', 'coluna', 'link', 'cor'].indexOf(o[0]) >= 0 || (window.MuralTipos && MuralTipos[o[0]])); });
      if (sel >= vis.length) sel = Math.max(0, vis.length - 1);
      vis.forEach(function (o, i) { var b = el('button', i === sel ? 'sel' : ''); var ic = el('span', 'nxIc'); if (ICO_BARRA[o[0]]) ic.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICO_BARRA[o[0]] + '</svg>'; else ic.textContent = o[1]; b.appendChild(ic); b.appendChild(el('span', null, o[2])); b.onmousedown = function (e) { e.preventDefault(); escolhe(o); }; p.appendChild(b); });
    }
    function escolhe(o) {
      p.remove();
      if (o[0] === 'visoes') { abreVisoes(); return; }
      if (o[0][0] === '#') { var b = document.querySelector(o[0]); if (b) b.click(); return; }
      a.adiciona(o[0], pos.x, pos.y);
    }
    q.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') { p.remove(); return; }
      if (e.key === 'ArrowDown') { sel = Math.min(vis.length - 1, sel + 1); lista(); e.preventDefault(); }
      if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); lista(); e.preventDefault(); }
      if (e.key === 'Enter' && vis[sel]) { e.preventDefault(); escolhe(vis[sel]); }
    });
    q.addEventListener('input', function () { sel = 0; lista(); });
    lista(); setTimeout(function () { q.focus(); }, 0); fora(p);
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && cx) { abreVisoes(); return; }
    if (e.key !== '/' || e.ctrlKey || e.altKey || e.metaKey) return;
    var t = e.target; if (t && (t.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(t.tagName))) return;
    if (document.querySelector('.pop,.nxBarra,#mxGrafo:not([hidden])')) return;
    e.preventDefault(); menuBarra();
  });

  /* ---------- estilo ---------- */
  var st = document.createElement('style');
  st.textContent = '.nxPe{display:flex;flex-wrap:wrap;gap:4px;padding:2px 10px 8px}.c.titulo .nxPe{padding-left:6px}.nxLk{border:0;cursor:var(--cur-p,pointer);font:inherit;font-size:11px}.nxLk:hover{filter:brightness(.95);text-decoration:underline}.nxNovo{background:transparent!important;border:1px dashed var(--du-borda)!important}' +
    '.nxProps,.nxOnde{position:fixed;z-index:60;width:270px}.nxPC{display:flex;flex-direction:column;gap:6px;padding:0 12px}.nxL{display:grid;grid-template-columns:78px 1fr;align-items:center;gap:8px;font-size:12px;color:var(--du-txt2)}.nxL .du-campo{width:100%}' +
    '.nxBt{display:flex;justify-content:flex-end;gap:6px;padding:12px}.nxOnde .nxLi{max-height:260px;overflow:auto;padding:0 6px 8px}' +
    '.nxIc{display:inline-grid;place-items:center;width:18px}.nxIc svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.nxBarra{position:fixed;z-index:70;width:230px}.nxBarra .du-campo{margin:2px 2px 4px}' +
    '.nxVis{position:fixed;left:50%;top:56px;transform:translateX(-50%);z-index:55;width:min(1100px,calc(100vw - 120px));height:calc(100vh - 100px);display:flex;flex-direction:column}' +
    '.nxVis>.du-painel-tit{flex-wrap:wrap;border-bottom:1px solid var(--du-borda)}.nxVis .du-abas{flex:none;width:300px}.nxVis .du-campo{width:170px}.nxCorpo{flex:1;min-height:0;overflow:auto;padding:12px}' +
    '.nxQuadro{display:grid;grid-template-columns:repeat(4,minmax(180px,1fr));gap:10px;align-items:start;min-height:100%}.nxCol{background:var(--du-sup2);border-radius:var(--du-r2);padding:8px;min-height:120px}.nxCol.nxSobre,.nxDia.nxSobre,.nxSem.nxSobre{outline:2px dashed var(--du-destaque);outline-offset:-2px}' +
    '.nxCab{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;margin-bottom:8px}.nxCab i{width:8px;height:8px;border-radius:50%}.nxCab small{margin-left:auto;color:var(--du-txt2);font-weight:400}.nxColL{display:flex;flex-direction:column;gap:6px}' +
    '.nxCard{background:var(--du-sup);border:1px solid var(--du-borda);border-radius:var(--du-r1);padding:6px 8px;font-size:12px;cursor:var(--cur-p,pointer);box-shadow:var(--du-sombra1)}.nxCard b{font-weight:500;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nxCard:hover{border-color:var(--du-destaque)}.nxChips{display:flex;flex-wrap:wrap;gap:3px;margin-top:4px}' +
    '.nxCard.mini{padding:2px 5px;font-size:11px;box-shadow:none;margin-top:2px}.nxCard.mini .nxChips{display:none}' +
    '.nxTabW{overflow:auto}.nxTab{width:100%;border-collapse:collapse;font-size:12.5px}.nxTab th{position:sticky;top:0;background:var(--du-sup);text-align:left;font-weight:600;color:var(--du-txt2);padding:6px 8px;border-bottom:1px solid var(--du-borda);cursor:var(--cur-p,pointer);user-select:none}.nxTab td{padding:6px 8px;border-bottom:1px solid color-mix(in srgb,var(--du-borda) 60%,transparent)}.nxTab tr:not(:first-child){cursor:var(--cur-p,pointer)}.nxTab tr:not(:first-child):hover{background:var(--du-sel)}' +
    '.nxCalT{display:flex;align-items:center;gap:8px;margin-bottom:8px}.nxCalT b{min-width:150px;text-align:center;text-transform:capitalize}.nxCalG{display:grid;grid-template-columns:repeat(7,1fr);gap:4px}.nxDs{font-size:11px;color:var(--du-txt2);text-align:center}' +
    '.nxDia{min-height:76px;background:var(--du-sup2);border-radius:var(--du-r1);padding:4px;overflow:hidden}.nxDia.vazio{background:transparent}.nxDia small{color:var(--du-txt2);font-size:11px}.nxDia.hoje{box-shadow:inset 0 0 0 2px var(--du-destaque)}' +
    '.nxSem{margin-top:10px;padding:8px;border:1px dashed var(--du-borda);border-radius:var(--du-r2);display:flex;flex-wrap:wrap;gap:4px;align-items:center}.nxSem>small{width:100%;color:var(--du-txt2)}';
  document.head.appendChild(st);

  MuralExtras.registra({
    id: 'notion', nome: 'Funções do Notion',
    botoes: [{ ico: '🗂️', nome: 'Visões', id: 'bVisoes', mais: true, title: 'Os cartões deste mural como quadro, tabela ou calendário (também: aperte / no mural)', fn: function () { abreVisoes(); } }],
    decora: decora,
    menu: function (c, api) {
      return [{ nome: '🏷️ Propriedades', desc: c.props ? chipsDe(c).map(function (x) { return x.t; }).join(' · ') : 'status, data, prioridade, tags', fn: function () { abreProps(c, api.mundo.querySelector('[data-id="' + c.id + '"]')); } },
        { nome: '↩ Onde isso aparece', desc: 'cartões que citam [[' + nome(c).slice(0, 24) + ']]', fn: function () { ondeAparece(c, api.mundo.querySelector('[data-id="' + c.id + '"]')); } }];
    },
    depois: function () { if (cx && cx.mostra) cx.mostra(); },
  });
  setTimeout(carregaMurais, 500);
  window.MuralNotion = { abreVisoes: abreVisoes, nome: nome, acha: acha, chipsDe: chipsDe, _V: V };
})();
