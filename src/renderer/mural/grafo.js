/* Mural › grafo (28/12, Lucas: "cada tópico no mural fosse uma bolinha do Obsidian… uma bolinha grande chamada Mural, e
 * dai as subdivisões de cada mural, e dentro dessas subdivisões os tópicos dentro do mural como bolinhas também").
 * Botão 🕸️ Grafo: abre por cima do mural uma vista como o grafo do Obsidian. A bolinha grande "Mural" no meio, os
 * murais em volta, os murais de dentro deles (cartões 🧩) e os cartões de cada um como bolinhas menores. As setas entre
 * cartões viram fios tracejados. Arraste as bolinhas, roda do mouse dá zoom, passar o mouse acende os vizinhos.
 * Clique num cartão: vai para o mural dele, com o cartão no meio. Clique num mural: abre esse mural. Esc fecha.
 * Só lê os murais (A.lista / A.ler); não muda nada. Apagar a linha <script> dele no mural.html tira só ele. */
(function () {
  'use strict';
  if (!window.MuralExtras) return;
  var MAX_NOS = 1600, MAX_PROF = 8;

  function txtDe(c) {
    var t = c.titulo || c.texto || c.nome || c.url || '';
    if (!t && c.tipo === 'tarefas') t = 'Lista';
    if (!t && c.tipo === 'imagem') t = 'Imagem';
    if (!t && c.tipo === 'cor') t = c.cor || 'Cor';
    t = String(t).replace(/<[^>]+>/g, ' ').split('\n').map(function (s) { return s.trim(); }).filter(Boolean)[0] || c.tipo || '';
    return t.length > 30 ? t.slice(0, 29) + '…' : t;
  }

  /* monta os nós e os fios lendo os murais. Mural de dentro = o cartão 🧩 vira o próprio mural (não duas bolinhas). */
  async function monta(A) {
    var nos = [], arestas = [], porMural = {}, vistos = {};
    var raiz = { id: 'raiz', k: 'raiz', nome: 'Mural', r: 22 }; nos.push(raiz);
    var lista = [];
    try { lista = (await A.lista()) || []; } catch (e) { lista = []; /* esperado: sem murais ainda */ }
    if (!lista.some(function (m) { return m.id === 'geral'; })) lista.unshift({ id: 'geral', nome: 'Mural geral' });
    async function poeMural(id, pai, prof, pilha, nomeDado, corDada) {
      if (vistos[id] || nos.length > MAX_NOS) return null;
      vistos[id] = true;
      var m = null;
      try { m = await A.ler(id); } catch (e) { m = null; /* esperado: mural apagado */ }
      if (!m) return null;
      var cs = Array.isArray(m.cartoes) ? m.cartoes : [];
      var no = { id: 'm:' + id, k: 'mural', mural: id, nome: m.nome || nomeDado || 'Mural', cor: corDada || null, pilha: pilha, r: Math.min(15, 8 + Math.sqrt(cs.length)) };
      nos.push(no); porMural[id] = no;
      arestas.push({ a: pai.id, b: no.id, k: 'arvore' });
      var porCartao = {}, filhos = {};
      cs.forEach(function (c) { if (c && c.tipo === 'coluna') (c.filhos || []).forEach(function (f) { filhos[f] = c.id; }); });
      var subs = [];
      cs.forEach(function (c) {
        if (!c || !c.id || c.tipo === 'traco' || nos.length > MAX_NOS) return;
        if (c.tipo === 'mural' && c.alvo) { subs.push(c); return; }
        var n = { id: 'c:' + id + ':' + c.id, k: 'cartao', mural: id, cartao: c.id, tipo: c.tipo, nome: txtDe(c), cor: c.tipo === 'nota' ? c.fundo || null : (c.tipo === 'cor' ? c.cor : null), src: c.tipo === 'imagem' ? c.src || '' : '', pilha: pilha.concat([{ id: id, nome: no.nome }]), r: c.tipo === 'titulo' ? 7 : (c.tipo === 'coluna' ? 6.5 : (c.tipo === 'imagem' ? 6 : 4.5)) };
        nos.push(n); porCartao[c.id] = n;
      });
      cs.forEach(function (c) {
        var n = c && porCartao[c.id]; if (!n) return;
        var p = filhos[c.id] && porCartao[filhos[c.id]];
        arestas.push({ a: p ? p.id : no.id, b: n.id, k: 'cartao' });
      });
      (m.linhas || []).forEach(function (l) { var a = porCartao[l.de], b = porCartao[l.para]; if (a && b) arestas.push({ a: a.id, b: b.id, k: 'seta' }); });
      if (prof < MAX_PROF) for (var i = 0; i < subs.length; i++) {
        var s = subs[i], pai2 = filhos[s.id] && porCartao[filhos[s.id]] ? porCartao[filhos[s.id]] : no;
        var sn = await poeMural(s.alvo, pai2, prof + 1, pilha.concat([{ id: id, nome: no.nome }]), s.titulo, s.cor);
        if (sn) { porCartao[s.id] = sn; }
      }
      (m.linhas || []).forEach(function (l) {   // setas que chegam/saem de um cartão 🧩
        var a = porCartao[l.de], b = porCartao[l.para]; if (!a || !b || (a.k === 'cartao' && b.k === 'cartao')) return;
        arestas.push({ a: a.id, b: b.id, k: 'seta' });
      });
      return no;
    }
    for (var i = 0; i < lista.length; i++) await poeMural(lista[i].id, raiz, 0, [], lista[i].nome);
    return { nos: nos, arestas: arestas, cortado: nos.length > MAX_NOS };
  }

  /* ---------- simulação (forças) ---------- */
  var G = null, cv = null, cx = null, caixa = null, vista = { x: 0, y: 0, z: 1 }, alpha = 1, anima = 0, sobre = null, arr = null, viz = null, imgs = {}, soCartoes = true;
  function prepara(d) {
    var porId = {};
    d.nos.forEach(function (n, i) { porId[n.id] = n; var a = i * 2.39996, r = 30 * Math.sqrt(i); n.x = Math.cos(a) * r; n.y = Math.sin(a) * r; n.vx = 0; n.vy = 0; n.viz = []; });
    d.raizNo = porId.raiz; d.raizNo.fx = 0; d.raizNo.fy = 0;
    d.arestas = d.arestas.filter(function (e) { e.A = porId[e.a]; e.B = porId[e.b]; if (!e.A || !e.B) return false; e.A.viz.push(e.B); e.B.viz.push(e.A); return true; });
    /* começa como uma árvore em círculos (a raiz no meio, cada mural com a sua fatia): assim os fios já nascem sem
     * se cruzar e a simulação só acomoda */
    var filhos = {};
    d.arestas.forEach(function (e) { if (e.k !== 'seta') (filhos[e.a] = filhos[e.a] || []).push(e.B); });
    var folhas = function (n) { if (n._f) return n._f; var f = filhos[n.id] || []; n._f = f.length ? f.reduce(function (s, c) { return s + folhas(c); }, 0) : 1; return n._f; };
    var poe = function (n, a0, a1, prof) {
      var am = (a0 + a1) / 2, R = prof === 0 ? 0 : 150 + (prof - 1) * 120 + (n.k === 'cartao' ? -40 : 0);
      n.x = Math.cos(am) * R; n.y = Math.sin(am) * R;
      var f = filhos[n.id] || [], tot = folhas(n), a = a0;
      f.forEach(function (c) { var fat = (a1 - a0) * folhas(c) / tot; poe(c, a, a + fat, prof + 1); a += fat; });
    };
    poe(porId.raiz, 0, Math.PI * 2, 0);
    d.porId = porId;
    return d;
  }
  function passo() {
    var N = G.nos.filter(function (n) { return soCartoes || n.k !== 'cartao'; }), i, j, a, b, dx, dy, d2, f;
    var k = alpha;
    /* repulsão: grade de 120 px para não comparar todo mundo com todo mundo */
    var cel = 120, grade = {};
    N.forEach(function (n) { var key = Math.floor(n.x / cel) + ',' + Math.floor(n.y / cel); (grade[key] = grade[key] || []).push(n); });
    N.forEach(function (n) {
      var gx = Math.floor(n.x / cel), gy = Math.floor(n.y / cel);
      for (var ox = -2; ox <= 2; ox++) for (var oy = -2; oy <= 2; oy++) {
        var L = grade[(gx + ox) + ',' + (gy + oy)]; if (!L) continue;
        for (j = 0; j < L.length; j++) {
          b = L[j]; if (b === n) continue;
          dx = n.x - b.x; dy = n.y - b.y; d2 = dx * dx + dy * dy + 0.01; if (d2 > 90000) continue;
          f = (n.k === 'cartao' && b.k === 'cartao' ? 900 : 3200) * k / d2;
          n.vx += dx * f; n.vy += dy * f;
        }
      }
    });
    /* molas */
    G.arestas.forEach(function (e) {
      a = e.A; b = e.B; if (!soCartoes && (a.k === 'cartao' || b.k === 'cartao')) return;
      var L0 = e.k === 'arvore' ? (a.k === 'raiz' ? 170 : 120) : (e.k === 'seta' ? 70 : 42);
      dx = b.x - a.x; dy = b.y - a.y; var d = Math.sqrt(dx * dx + dy * dy) || 1;
      f = (d - L0) / d * (e.k === 'seta' ? 0.04 : 0.09) * k;
      var wa = b.viz.length / (a.viz.length + b.viz.length), wb = 1 - wa;
      a.vx += dx * f * wa; a.vy += dy * f * wa; b.vx -= dx * f * wb; b.vy -= dy * f * wb;
    });
    N.forEach(function (n) {
      n.vx -= n.x * 0.002 * k; n.vy -= n.y * 0.002 * k;   // puxa um pouco para o meio
      if (n.fx != null) { n.x = n.fx; n.y = n.fy; n.vx = n.vy = 0; return; }
      n.vx *= 0.6; n.vy *= 0.6;
      var v = Math.hypot(n.vx, n.vy); if (v > 40) { n.vx *= 40 / v; n.vy *= 40 / v; }
      n.x += n.vx; n.y += n.vy;
    });
    alpha *= 0.985;
  }
  function cores() {
    var s = getComputedStyle(document.documentElement), g = function (v, p) { return (s.getPropertyValue(v) || '').trim() || p; };
    return { bg: g('--bg', '#1f1e1c'), tx: g('--tx', '#ecebe6'), mu: g('--mu', '#a29f98'), ac: g('--ac', '#d97757'), bd: g('--bd', 'rgba(0,0,0,.2)') };
  }
  function img(src) {
    if (!src) return null;
    if (imgs[src]) return imgs[src].complete && imgs[src].naturalWidth ? imgs[src] : null;
    var im = new Image(); im.decoding = 'async'; im.onload = function () { pede(); }; im.src = src; imgs[src] = im; return null;
  }
  function desenha() {
    anima = 0;
    if (!G || !caixa || caixa.hidden) return;
    if (alpha > 0.004 && !caixa.hidden) { for (var t = 0; t < 2; t++) passo(); }
    var W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    var C = cores(), z = vista.z, aqui = window.MuralAPI ? window.MuralAPI.ID() : '';
    cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, W, H);
    cx.translate(W / 2 + vista.x, H / 2 + vista.y); cx.scale(z, z);
    var foco = sobre || arr && arr.no, perto = null;
    if (foco) { perto = {}; perto[foco.id] = 1; foco.viz.forEach(function (n) { perto[n.id] = 1; }); }
    var mostra = function (n) { return soCartoes || n.k !== 'cartao'; };
    /* fios */
    G.arestas.forEach(function (e) {
      if (!mostra(e.A) || !mostra(e.B)) return;
      var aceso = perto && (e.A === foco || e.B === foco);
      cx.globalAlpha = perto ? (aceso ? 0.9 : 0.08) : (e.k === 'cartao' ? 0.35 : 0.55);
      cx.strokeStyle = aceso ? C.ac : C.mu; cx.lineWidth = (e.k === 'arvore' ? 1.6 : 1) / Math.sqrt(z);
      if (e.k === 'seta') cx.setLineDash([5 / z, 4 / z]); else cx.setLineDash([]);
      cx.beginPath(); cx.moveTo(e.A.x, e.A.y); cx.lineTo(e.B.x, e.B.y); cx.stroke();
    });
    cx.setLineDash([]);
    /* bolinhas */
    G.nos.forEach(function (n) {
      if (!mostra(n)) return;
      cx.globalAlpha = perto && !perto[n.id] ? 0.15 : 1;
      var r = n.r, im = n.src && z * r > 5 ? img(n.src) : null;
      cx.beginPath(); cx.arc(n.x, n.y, r, 0, Math.PI * 2);
      if (im) {
        cx.save(); cx.clip(); var s = Math.max(2 * r / im.naturalWidth, 2 * r / im.naturalHeight);
        cx.drawImage(im, n.x - im.naturalWidth * s / 2, n.y - im.naturalHeight * s / 2, im.naturalWidth * s, im.naturalHeight * s); cx.restore();
      } else {
        cx.fillStyle = n === foco ? C.ac : (n.k === 'raiz' ? C.ac : (n.k === 'mural' ? (n.cor || '#8b5cf6') : (n.cor || C.mu))); cx.fill();
      }
      if (n.k === 'mural' && n.mural === aqui) { cx.lineWidth = 2.5 / z; cx.strokeStyle = C.ac; cx.beginPath(); cx.arc(n.x, n.y, r + 4 / z, 0, Math.PI * 2); cx.stroke(); }
    });
    /* nomes: como no Obsidian, somem quando o zoom afasta (murais e o que está aceso ficam sempre) */
    cx.textAlign = 'center'; cx.textBaseline = 'top';
    G.nos.forEach(function (n) {
      if (!mostra(n)) return;
      var vis = n.k !== 'cartao' ? 1 : Math.max(0, Math.min(1, (z - 0.7) / 0.5));
      if (perto) vis = perto[n.id] ? 1 : 0;
      if (vis <= 0.02) return;
      cx.globalAlpha = vis;
      var fs = (n.k === 'raiz' ? 15 : (n.k === 'mural' ? 12.5 : 11)) / Math.max(0.6, Math.min(1.6, z));
      cx.font = (n.k === 'cartao' ? '' : '600 ') + fs + 'px system-ui,"Segoe UI",sans-serif';
      cx.fillStyle = C.tx; cx.fillText(n.nome, n.x, n.y + n.r + 4 / z);
    });
    cx.globalAlpha = 1;
    if (alpha > 0.004 || arr) pede();
  }
  function pede() { if (!anima) anima = requestAnimationFrame(desenha); }
  function noMundo(e) { var r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left - r.width / 2 - vista.x) / vista.z, y: (e.clientY - r.top - r.height / 2 - vista.y) / vista.z }; }
  function acha(p) {
    var melhor = null, md = Infinity;
    G.nos.forEach(function (n) { if (!soCartoes && n.k === 'cartao') return; var d = Math.hypot(n.x - p.x, n.y - p.y); if (d < Math.max(n.r + 3, 9 / vista.z) && d < md) { md = d; melhor = n; } });
    return melhor;
  }
  /* vai para o mural (com a trilha certa) e põe o cartão no meio, escolhido */
  function vai(n) {
    var a = window.MuralAPI; if (!a || n.k === 'raiz') return;
    fecha();
    var p = a.ir(n.mural, n.k === 'mural' ? n.pilha : n.pilha.slice(0, -1));
    if (n.k !== 'cartao') return;
    Promise.resolve(p).then(function () {
      setTimeout(function () {
        var c = a.porId(n.cartao); if (!c) return;
        var pr = a.palco.getBoundingClientRect(), V = a.V(), e = a.mundo.querySelector('[data-id="' + n.cartao + '"]'), h = e ? e.offsetHeight : 120;
        a.poeVista({ x: pr.width / 2 - (c.x + (c.w || 200) / 2) * V.z, y: pr.height / 2 - (c.y + h / 2) * V.z });
        a.escolhe([n.cartao]);
      }, 120);
    });
  }
  function monta_ui() {
    caixa = document.createElement('div'); caixa.id = 'mxGrafo'; caixa.hidden = true;
    caixa.innerHTML = '<canvas></canvas><div class="gtopo"><b>🕸️ Grafo dos murais</b><label title="Mostrar os cartões de cada mural (desligado: só os murais)"><input type="checkbox" checked> cartões</label><button data-g="cabe" title="Mostrar tudo">⤢</button><button data-g="fecha" title="Fechar (Esc)">✕</button></div><div class="gdica">Arraste as bolinhas · roda do mouse dá zoom · clique num cartão para ir até ele</div>';
    document.body.appendChild(caixa);
    cv = caixa.querySelector('canvas'); cx = cv.getContext('2d');
    caixa.querySelector('input').onchange = function (e) { soCartoes = e.target.checked; alpha = Math.max(alpha, 0.6); pede(); };
    caixa.querySelector('[data-g=fecha]').onclick = fecha;
    caixa.querySelector('[data-g=cabe]').onclick = cabe;
    cv.addEventListener('wheel', function (e) {
      e.preventDefault(); var f = e.deltaY < 0 ? 1.15 : 1 / 1.15, nz = Math.max(0.08, Math.min(5, vista.z * f)), r = cv.getBoundingClientRect();
      var mx = e.clientX - r.left - r.width / 2, my = e.clientY - r.top - r.height / 2;
      vista.x = mx - (mx - vista.x) * nz / vista.z; vista.y = my - (my - vista.y) * nz / vista.z; vista.z = nz; pede();
    }, { passive: false });
    cv.addEventListener('mousedown', function (e) {
      var p = noMundo(e), n = acha(p);
      arr = n ? { no: n, x0: e.clientX, y0: e.clientY, moveu: false } : { x0: e.clientX, y0: e.clientY, vx: vista.x, vy: vista.y, moveu: false };
      if (n) { n.fx = n.x; n.fy = n.y; }
      pede();
    });
    window.addEventListener('mousemove', function (e) {
      if (!caixa || caixa.hidden) return;
      if (arr) {
        if (Math.hypot(e.clientX - arr.x0, e.clientY - arr.y0) > 3) arr.moveu = true;
        if (arr.no) { var p = noMundo(e); arr.no.fx = p.x; arr.no.fy = p.y; alpha = Math.max(alpha, 0.3); }
        else { vista.x = arr.vx + e.clientX - arr.x0; vista.y = arr.vy + e.clientY - arr.y0; }
        pede(); return;
      }
      if (e.target !== cv) return;
      var n2 = acha(noMundo(e)); if (n2 !== sobre) { sobre = n2; cv.style.cursor = n2 ? 'pointer' : 'grab'; cv.title = n2 ? (n2.k === 'cartao' ? n2.nome + ' — clique para ir até ele' : (n2.k === 'mural' ? n2.nome + ' — clique para abrir' : '')) : ''; pede(); }
    });
    window.addEventListener('mouseup', function () {
      if (!arr) return; var a = arr; arr = null;
      if (a.no) { if (a.no.k !== 'raiz') { a.no.fx = null; a.no.fy = null; } if (!a.moveu) vai(a.no); }
      pede();
    });
    document.addEventListener('keydown', function (e) { if (caixa && !caixa.hidden && e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); fecha(); } }, true);
    window.addEventListener('resize', pede);
  }
  function cabe() {
    if (!G) return; var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    G.nos.forEach(function (n) { if (!soCartoes && n.k === 'cartao') return; x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); });
    var W = cv.clientWidth, H = cv.clientHeight, z = Math.max(0.08, Math.min(1.6, Math.min((W - 120) / (x1 - x0 || 1), (H - 140) / (y1 - y0 || 1))));
    vista = { z: z, x: -(x0 + x1) / 2 * z, y: -(y0 + y1) / 2 * z + 10 }; pede();
  }
  async function abre() {
    var a = window.MuralAPI; if (!a || !a.A) { if (a) a.toast('O grafo precisa do Du-Du aberto.'); return; }
    if (!caixa) monta_ui();
    caixa.hidden = false; sobre = null;
    if (a.salva) try { a.salva(); } catch (e) { /* esperado: nada para salvar */ }
    var d = await monta(a.A);
    G = prepara(d); alpha = 1;
    for (var i = 0; i < 160; i++) passo();   // assenta antes de mostrar
    cabe();
    if (d.cortado) a.toast('Muitos cartões: o grafo mostra os primeiros ' + MAX_NOS + '.');
  }
  function fecha() { if (caixa) caixa.hidden = true; arr = null; sobre = null; }

  var st = document.createElement('style');
  st.textContent = '#mxGrafo{position:fixed;inset:0;z-index:60;background:var(--bg)}#mxGrafo canvas{width:100%;height:100%;display:block;cursor:grab}' +
    '#mxGrafo .gtopo{position:absolute;top:10px;left:50%;transform:translateX(-50%);display:flex;gap:10px;align-items:center;background:var(--pn);border:1px solid var(--bd);border-radius:10px;padding:6px 10px;box-shadow:0 4px 14px rgba(0,0,0,.14)}' +
    '#mxGrafo .gtopo button{border:0;background:transparent;color:var(--tx);font-size:15px;cursor:pointer;padding:2px 6px;border-radius:6px}#mxGrafo .gtopo button:hover{background:var(--grade)}' +
    '#mxGrafo .gtopo label{display:flex;gap:4px;align-items:center;color:var(--mu);font-size:13px}' +
    '#mxGrafo .gdica{position:absolute;bottom:12px;left:50%;transform:translateX(-50%);color:var(--mu);font-size:12px;pointer-events:none}';
  document.head.appendChild(st);
  MuralExtras.registra({
    id: 'grafo', nome: 'Grafo',
    botoes: [{ ico: '🕸️', nome: 'Grafo', id: 'bGrafo', mais: true, title: 'Ver todos os murais e cartões como bolinhas ligadas (como o grafo do Obsidian)', fn: function () { abre(); } }]
  });
  window.MuralGrafo = { abre: abre, fecha: fecha, _monta: monta, _prepara: function (d) { G = prepara(d); alpha = 1; return G; }, _passo: passo, _G: function () { return G; } };
})();
