/* Painel de pastas do arrastar universal: soltar uma imagem (arquivo, imagem de site ou endereço) numa pasta salva lá.
 * Zona grande = última pasta usada; blocos = usadas por último; lista em árvore (segurar em cima abre as de dentro). */
(function () {
  var api = window.api && window.api.arrastar;
  if (!api) return;
  var $ = function (id) { return document.getElementById(id); };
  var lista = $('lista'), rolagem = $('rolagem'), msg = $('msg');
  var dentro = 0, rolar = 0, rolarT = null, ultVivo = 0, salvando = false, abrirT = null, abrirEl = null;
  var arvore = [];   // [{ d, filhos: [...] }]
  var MINI = function (id) { return 'dudu-asset://gal/t/' + encodeURIComponent(id); };

  /* ---------- sons (os mesmos da extensão; sintetizados, nenhum arquivo) ---------- */
  var sons = true, _ac = null;
  function ac() {
    if (!sons) return null;
    try { if (!_ac) _ac = new (window.AudioContext || window.webkitAudioContext)(); if (_ac.state === 'suspended') _ac.resume(); return _ac; } catch (_) { return null; }
  }
  function nota(c, freq, ini, dur, vol, tipo, freqFim) {
    var o = c.createOscillator(), g = c.createGain();
    o.type = tipo || 'sine';
    o.frequency.setValueAtTime(freq, ini);
    if (freqFim) o.frequency.exponentialRampToValueAtTime(freqFim, ini + dur);
    g.gain.setValueAtTime(0.0001, ini);
    g.gain.exponentialRampToValueAtTime(vol, ini + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, ini + dur);
    o.connect(g).connect(c.destination);
    o.start(ini); o.stop(ini + dur + 0.02);
  }
  function ruido(c, ini, dur, vol, de, ate) {
    var n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = b; f.type = 'bandpass'; f.Q.value = 0.9;
    f.frequency.setValueAtTime(de, ini); f.frequency.exponentialRampToValueAtTime(ate, ini + dur);
    g.gain.setValueAtTime(vol, ini); g.gain.exponentialRampToValueAtTime(0.0001, ini + dur);
    s.connect(f).connect(g).connect(c.destination);
    s.start(ini);
  }
  var SOM = {
    abre: function () { var c = ac(); if (c) ruido(c, c.currentTime, 0.22, 0.05, 500, 2400); },          // painel entrando
    tic: function () { var c = ac(); if (c) nota(c, 2100, c.currentTime, 0.035, 0.025, 'sine'); },       // passou por cima de uma pasta
    abrePasta: function () { var c = ac(); if (c) { nota(c, 1400, c.currentTime, 0.05, 0.03, 'sine'); nota(c, 1870, c.currentTime + 0.05, 0.06, 0.03, 'sine'); } },
    ok: function () {                                                                                    // salvou: pop + duas notas subindo
      var c = ac(); if (!c) return; var t = c.currentTime;
      nota(c, 300, t, 0.09, 0.09, 'sine', 140);
      nota(c, 880, t + 0.02, 0.22, 0.10, 'triangle');
      nota(c, 1318.5, t + 0.10, 0.34, 0.09, 'triangle');
      nota(c, 2637, t + 0.10, 0.20, 0.015, 'sine');
    },
    erro: function () { var c = ac(); if (!c) return; var t = c.currentTime; nota(c, 220, t, 0.16, 0.07, 'triangle', 170); nota(c, 165, t + 0.12, 0.2, 0.06, 'triangle', 130); }
  };

  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function fmt(n) { return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',') + ' mil' : String(n); }

  function montaArvore(pastas) {
    var raiz = [], pilha = [];
    pastas.forEach(function (d) {
      var no = { d: d, filhos: [] }, nv = d.nivel || 0;
      while (pilha.length && pilha[pilha.length - 1].nv >= nv) pilha.pop();
      (pilha.length ? pilha[pilha.length - 1].no.filhos : raiz).push(no);
      pilha.push({ nv: nv, no: no });
    });
    return raiz;
  }
  function linha(no, nivel) {
    var d = no.d, b = el('div', 'p');
    b.dataset.id = d.id; b.title = d.nome + (d.n ? ' · ' + d.n + ' imagens' : '');
    b.style.paddingLeft = (8 + 16 * nivel) + 'px';
    var seta = el('span', 'seta', no.filhos.length ? '▶' : '');
    var capa = el('span', 'capa', d.capa ? '' : '▦');
    if (d.capa) capa.style.backgroundImage = 'url("' + MINI(d.capa) + '")';
    b.append(seta, capa, el('span', 'nome', d.nome), el('span', 'qtd', d.n ? fmt(d.n) : ''));
    b._no = no; b._nivel = nivel;
    return b;
  }
  function abre(b, forca) {
    var no = b._no; if (!no || !no.filhos.length) return;
    var prox = b.nextElementSibling;
    var aberta = prox && prox.classList.contains('filhos') && prox._de === b;
    if (aberta && !forca) { prox.remove(); b.classList.remove('aberta'); return; }
    if (aberta) return;
    var box = el('div', 'filhos'); box._de = b;
    no.filhos.forEach(function (f) { box.append(linha(f, b._nivel + 1)); });
    b.after(box); b.classList.add('aberta');
  }
  function tile(d) {
    var t = el('div', 'tile'); t.dataset.id = d.id; t.title = d.nome;
    if (d.capa) { var im = el('img'); im.src = MINI(d.capa); im.alt = ''; im.draggable = false; t.append(im); }
    t.append(el('span', null, d.nome));
    return t;
  }
  /* painel abrindo: zona, recentes e pastas de cima entram uma depois da outra */
  var cascataT = 0;
  function cascata() {
    var els = document.querySelectorAll('.zona:not([hidden]), #recentes .tile, #lista>.p, #listaEagle>.p');
    for (var i = 0; i < els.length; i++) els[i].style.setProperty('--i', Math.min(i, 14));
    document.body.classList.remove('entra'); void document.body.offsetWidth; document.body.classList.add('entra');
    clearTimeout(cascataT); cascataT = setTimeout(function () { document.body.classList.remove('entra'); }, 700);
  }
  function carrega() {
    return api.destinos().then(function (r) {
      r = r || { pastas: [], recentes: [] };
      sons = r.sons !== false;
      lista.replaceChildren();
      arvore = montaArvore(r.pastas);
      if (!r.pastas.length) { lista.append(el('div', 'vazio', 'Adicione uma pasta na Galeria primeiro (Galeria → Minhas pastas → ＋).')); }
      arvore.forEach(function (no) { lista.append(linha(no, 0)); });
      /* com uma pasta só no topo (ex.: "Galeria Dudu"), já mostra as de dentro */
      if (arvore.length <= 2) Array.prototype.forEach.call(lista.querySelectorAll('.p'), function (b) { abre(b, true); });
      var rec = r.recentes || [];
      $('rapido').hidden = !rec.length;
      if (rec.length) { $('rapido').dataset.id = rec[0].id; $('rapNome').textContent = 'vai para ' + rec[0].nome; }
      $('recentesBox').hidden = rec.length < 2;
      $('recentes').replaceChildren.apply($('recentes'), rec.slice(0, 4).map(tile));
      /* Eagle aberto: as pastas dele também */
      var eg = r.eagle || {};
      $('eagleBox').hidden = !(eg.online && eg.pastas && eg.pastas.length);
      var le = $('listaEagle'); le.replaceChildren();
      if (eg.online) montaArvore(eg.pastas || []).forEach(function (no) { le.append(linha(no, 0)); });
    }).catch(function () {});
  }
  /* modo faixa: a mesma janela, com 1 px na borda da tela; uma imagem chegando aqui pede o painel (era o faixa.js) */
  var faixa = false, ultFaixa = 0;
  function temImagem(e) { var t = e.dataTransfer ? Array.prototype.slice.call(e.dataTransfer.types) : []; return t.indexOf('Files') >= 0 || t.indexOf('text/uri-list') >= 0 || t.indexOf('text/html') >= 0; }
  function poeFaixa(on) { faixa = !!on; document.documentElement.classList.toggle('faixa', faixa); if (faixa) { document.body.classList.remove('on'); msg.className = ''; dentro = 0; marca(null); paraRolar(); paraAbrir(); } }
  if (api.onModo) api.onModo(function (o) { poeFaixa(o && o.faixa); });
  /* no estilo da barra (mesmo canal das janelas de menu): data-sty + variáveis do tema; desligado = visual padrão */
  if (window.api && window.api.onNoteTheme && window.estiloApply) window.api.onNoteTheme(function (p) {
    var r = document.documentElement;
    if (!p || !p.menus) { r.classList.remove('tema'); r.removeAttribute('data-sty'); return; }
    try { window.estiloApply(r, { estilo: p.estilo, cor: p.cor, cor2: p.cor2, wh: p.wh, ws: p.ws }); r.classList.add('tema'); } catch (_) {}
  });

  api.onMostra(function (o) {
    o = o || {};
    poeFaixa(false);
    msg.className = ''; salvando = false;
    document.documentElement.style.setProperty('--de', o.lado === 'esquerda' ? '-24px' : '24px');
    if (o.novo) { document.body.classList.remove('on'); rolagem.scrollTop = 0; SOM.abre(); }
    carrega().then(function () { if (o.novo) cascata(); requestAnimationFrame(function () { document.body.classList.add('on'); }); });
  });
  carrega();

  /* rolar sozinho perto do topo/pé da lista (a rodinha não funciona durante o arraste) */
  function paraRolar() { rolar = 0; if (rolarT) { clearInterval(rolarT); rolarT = null; } }
  function paraAbrir() { if (abrirT) { clearTimeout(abrirT); abrirT = null; } if (abrirEl) abrirEl.classList.remove('abrindo'); abrirEl = null; }
  function vivo() { if (Date.now() - ultVivo > 300) { ultVivo = Date.now(); api.vivo(); } }
  function marca(alvo) { var a = document.querySelectorAll('.alvo'); for (var i = 0; i < a.length; i++) if (a[i] !== alvo) a[i].classList.remove('alvo'); if (alvo && !alvo.classList.contains('alvo')) { alvo.classList.add('alvo'); SOM.tic(); } }
  function alvoDe(t) { return t && t.closest ? t.closest('.p, .tile, .zona') : null; }

  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('.p'); if (b) abre(b); });
  document.addEventListener('dragenter', function (e) {
    if (faixa) { if (temImagem(e)) { e.preventDefault(); ultFaixa = Date.now(); api.entrou('faixa'); } return; }
    e.preventDefault(); dentro++; vivo();
  });
  document.addEventListener('dragleave', function () { if (faixa) return; dentro = Math.max(0, dentro - 1); if (!dentro) { marca(null); paraRolar(); paraAbrir(); api.fecha(900); } });
  document.addEventListener('dragover', function (e) {
    if (faixa) {
      if (!temImagem(e)) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'none';
      if (Date.now() - ultFaixa > 400) { ultFaixa = Date.now(); api.entrou('faixa'); }
      return;
    }
    e.preventDefault(); vivo();
    var a = alvoDe(e.target);
    e.dataTransfer.dropEffect = a && a.dataset.id ? 'copy' : 'none';
    marca(a && a.dataset.id ? a : null);
    /* segurou em cima de uma pasta com subpastas: abre (como no Explorer) */
    if (a && a.classList.contains('p') && a._no && a._no.filhos.length && !a.classList.contains('aberta')) {
      if (abrirEl !== a) { paraAbrir(); abrirEl = a; a.classList.add('abrindo'); abrirT = setTimeout(function () { abre(a, true); SOM.abrePasta(); paraAbrir(); }, 550); }
    } else if (abrirEl && abrirEl !== a) paraAbrir();
    var r = rolagem.getBoundingClientRect(), y = e.clientY, dentroLista = e.clientX >= r.left && e.clientX <= r.right && y >= r.top - 10 && y <= r.bottom + 10;
    var v = dentroLista ? (y < r.top + 30 ? -1 : y > r.bottom - 30 ? 1 : 0) : 0;
    if (v !== rolar) { paraRolar(); rolar = v; if (v) rolarT = setInterval(function () { rolagem.scrollTop += rolar * 12; }, 25); }
  });

  function urlDoArraste(dt) {
    try {
      var html = dt.getData('text/html') || '';
      var m = /<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/i.exec(html);
      if (m) { var u = m[1].replace(/&amp;/g, '&'); if (/^(https?:|data:image\/)/i.test(u)) return u; }
      var ul = (dt.getData('text/uri-list') || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(function (x) { return x && x.charAt(0) !== '#'; })[0];
      if (ul && /^(https?:|data:image\/)/i.test(ul)) return ul;
      var tx = (dt.getData('text/plain') || '').trim();
      if (/^https?:\/\/\S+$/i.test(tx)) return tx;
    } catch (_) {}
    return '';
  }
  function mostra(t, tipo, ms) {
    $('msgT').textContent = t; $('msgI').textContent = tipo === 'ok' ? '✓' : tipo === 'er' ? '!' : '';
    msg.className = 'on ' + tipo; api.fecha(ms);
  }

  document.addEventListener('drop', function (e) {
    if (faixa) { e.preventDefault(); return; }
    e.preventDefault(); paraRolar(); paraAbrir(); dentro = 0;
    var a = alvoDe(e.target);
    marca(null);
    if (!a || !a.dataset.id || salvando) { api.fecha(300); return; }
    a.classList.remove('caiu'); void a.offsetWidth; a.classList.add('caiu');   // a pasta "engole" a imagem
    setTimeout(function () { a.classList.remove('caiu'); }, 520);
    var dt = e.dataTransfer;
    /* tudo que vem do arraste precisa ser lido agora (depois do primeiro await o navegador apaga) */
    var arquivos = Array.prototype.slice.call(dt.files || []);
    var url = urlDoArraste(dt);
    var meta = {}; try { meta = { html: dt.getData('text/html') || '', uriList: dt.getData('text/uri-list') || '', texto: dt.getData('text/plain') || '' }; } catch (_) {}
    var nomeDestino = (a.querySelector('.nome, span') || a).textContent || '';
    salvando = true;
    var svT = setTimeout(function () { if (salvando) mostra('Salvando…', 'sv', 30000); }, 260);   // deixa ver a pasta engolir antes
    Promise.all(arquivos.map(function (f) {
      var c = api.caminhoDe(f);
      if (c) return { caminho: c };
      return f.arrayBuffer().then(function (ab) { return { bytes: new Uint8Array(ab), nome: f.name || '' }; });
    })).then(function (itens) {
      if (!itens.length && url) itens = [{ url: url }];
      return api.salvar({ destino: a.dataset.id, itens: itens, meta: meta, nomeDestino: nomeDestino });
    }).then(function (r) {
      salvando = false; clearTimeout(svT);
      if (r && r.ok) { SOM.ok(); mostra(r.msg, 'ok', 1200); } else { SOM.erro(); mostra((r && r.msg) || 'Não consegui salvar.', 'er', 2600); }
    }).catch(function () { salvando = false; clearTimeout(svT); SOM.erro(); mostra('Não consegui salvar.', 'er', 2600); });
  });
})();
