/* Bancada — GIF ref (refeito em 27/12): referência ao lado do desenho. GIF (decodificado quadro a quadro com o
 * ImageDecoder do Chromium), vídeo (andando de 1/24 s) ou várias imagens. Tocar, quadro a quadro, trecho [ ],
 * cebola (quadro anterior por cima) e grade. Vários arquivos ficam numa listinha embaixo. */
(function () {
  'use strict';
  var IC_PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>', IC_PAUSA = '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>';
  var $ = function (id) { return document.getElementById(id); };
  var cv = $('refCv'), ctx = cv.getContext('2d');
  var R = { itens: [], atual: -1 };   // item: { nome, tipo:'gif'|'video'|'imgs', quadros:[ImageBitmap], durs:[ms], video, fps }
  var pos = 0, ini = 0, fim = 0, tocando = false, tT = 0, vel = 1;

  function msg(t) { if (window.bancadaMsg) window.bancadaMsg(t); }
  function item() { return R.itens[R.atual] || null; }
  function total(it) { it = it || item(); if (!it) return 0; return it.tipo === 'video' ? Math.max(1, Math.floor((it.video.duration || 0) * it.fps)) : it.quadros.length; }

  async function deGif(nome, buf) {
    if (typeof ImageDecoder === 'undefined') throw new Error('sem ImageDecoder');
    var dec = new ImageDecoder({ data: buf, type: 'image/gif' });
    await dec.tracks.ready;
    var n = dec.tracks.selectedTrack.frameCount, q = [], d = [];
    for (var i = 0; i < n && i < 2000; i++) {
      var r = await dec.decode({ frameIndex: i });
      q.push(await createImageBitmap(r.image)); d.push(Math.max(20, (r.image.duration || 100000) / 1000)); r.image.close();
    }
    dec.close();
    return { nome: nome, tipo: 'gif', quadros: q, durs: d };
  }
  function deVideo(nome, blob) {
    return new Promise(function (ok, erro) {
      var v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = URL.createObjectURL(blob);
      v.onloadedmetadata = function () { ok({ nome: nome, tipo: 'video', video: v, fps: 24, quadros: [], durs: [] }); };
      v.onerror = function () { erro(new Error('vídeo que o Chromium não lê')); };
    });
  }
  async function deImagens(lista) {
    var q = [];
    for (var i = 0; i < lista.length; i++) q.push(await createImageBitmap(lista[i].blob));
    return { nome: lista.length > 1 ? lista.length + ' imagens' : lista[0].nome, tipo: 'imgs', quadros: q, durs: q.map(function () { return 1000 / 12; }) };
  }
  /* arqs: [{ nome, bytes (Uint8Array) }] ou File[] */
  async function abrir(arqs) {
    var imgs = [], novos = [];
    for (var i = 0; i < arqs.length; i++) {
      var a = arqs[i], nome = a.nome || a.name || 'arquivo', blob = a instanceof Blob ? a : new Blob([a.bytes]);
      var ext = (nome.split('.').pop() || '').toLowerCase();
      try {
        if (ext === 'gif') novos.push(await deGif(nome, await blob.arrayBuffer()));
        else if (/^(mp4|webm|mov|mkv|m4v)$/.test(ext)) novos.push(await deVideo(nome, blob));
        else if (/^(png|jpe?g|webp|bmp)$/.test(ext)) imgs.push({ nome: nome, blob: blob });
      } catch (e) { msg('Não consegui abrir ' + nome + ' (' + e.message + ').'); }
    }
    if (imgs.length) novos.push(await deImagens(imgs));
    if (!novos.length) return;
    R.itens = R.itens.concat(novos).slice(-12);
    escolhe(R.itens.length - 1);
    mostra(true);
    if (window.bancadaRefMudou) window.bancadaRefMudou();
  }
  function escolhe(i) {
    para(); R.atual = i; pos = 0; ini = 0; fim = Math.max(0, total() - 1);
    var b = $('rBarra'); b.max = Math.max(0, total() - 1); b.value = 0;
    $('refVazio').style.display = item() ? 'none' : '';
    rastreando = false; cv.style.cursor = ''; rotuloRastro();
    lista(); tiraQuadros(); desenha();
    if (window.bancadaRefMudou) window.bancadaRefMudou();
  }
  function lista() {
    var box = $('refLista'); box.textContent = '';
    R.itens.forEach(function (it, i) { var b = document.createElement('button'); b.textContent = it.nome; b.title = it.nome; if (i === R.atual) b.className = 'on'; b.onclick = function () { escolhe(i); }; box.appendChild(b); });
  }
  async function quadro(it, i) {
    if (it.tipo !== 'video') return it.quadros[i];
    var v = it.video, t = Math.min(v.duration - 0.001, i / it.fps);
    if (Math.abs(v.currentTime - t) > 0.0005) await new Promise(function (ok) { v.onseeked = function () { v.onseeked = null; ok(); }; v.currentTime = t; });
    return v;
  }
  /* fileira de quadros (como no PureRef) */
  function tiraQuadros() {
    var box = $('refQuadros'); box.textContent = '';
    var it = item(); if (!it || it.tipo === 'video') { box.hidden = true; return; }
    box.hidden = !$('rTiraBt').classList.contains('on');
    it.quadros.slice(0, 600).forEach(function (bm, i) {
      var d = document.createElement('div'); d.className = 'rq'; d.dataset.i = i;
      var c = document.createElement('canvas'), h = 46, w = Math.max(20, Math.round(bm.width * h / bm.height));
      c.width = w * 2; c.height = h * 2; c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
      var n = document.createElement('b'); n.textContent = i + 1;
      d.appendChild(c); d.appendChild(n);
      d.onclick = function () { para(); pos = i; desenha(); };
      d.oncontextmenu = function (e) { e.preventDefault(); para(); pos = i; desenha(); if (!window.eizouMenu) return;
        var n = it.quadros.length, itens = [
          ['Apagar este quadro', function () { corta(it, function (k) { return k !== i; }); }, true],
          ['Apagar do começo até aqui', function () { corta(it, function (k) { return k > i; }); }, true],
          ['Apagar daqui até o fim', function () { corta(it, function (k) { return k < i; }); }, true]];
        itens.push('-', ['Soltar numa janelinha', function () { soltar(it); }]);
        itens.push('-', ['Keyframes → linha do tempo', function () { mandaKeys(false); }], ['Só os desenhos, sem repetidos → linha do tempo', function () { mandaKeys(true); }]);
        if (ini > 0 || fim < n - 1) itens.push('-', ['Ficar só com o trecho [' + (ini + 1) + '–' + (fim + 1) + ']', function () { var a = ini, b = fim; corta(it, function (k) { return k >= a && k <= b; }); }, true]);
        window.eizouMenu(e.clientX, e.clientY, itens); };
      box.appendChild(d);
    });
    if ($('rKey') && $('rKey').classList.contains('on')) setTimeout(marcaKeys, 0);
  }
  /* tira quadros do GIF ref (só aqui no Eizou; o arquivo original não muda) */
  function corta(it, fica) {
    var q = [], d = [];
    it.quadros.forEach(function (bm, k) { if (fica(k)) { q.push(bm); d.push(it.durs[k]); } });
    if (!q.length) { if (window.bancadaMsg) window.bancadaMsg('Tem que sobrar pelo menos um quadro.'); return; }
    var tirou = it.quadros.length - q.length; it.quadros = q; it.durs = d; it.kf = null; it.rastro = null; it.cz = null; rotuloRastro();
    pos = Math.min(pos, q.length - 1); ini = 0; fim = q.length - 1;
    var b = $('rBarra'); b.max = Math.max(0, q.length - 1); b.value = pos;
    tiraQuadros(); desenha(); if (window.bancadaRefMudou) window.bancadaRefMudou();
    if (window.bancadaMsg) window.bancadaMsg('Tirei ' + tirou + (tirou > 1 ? ' quadros' : ' quadro') + ' do GIF ref (o arquivo original não muda).');
  }
  /* ---- keyframes (27/12, pedido do Lucas): 1) quadros iguais seguidos = o mesmo desenho segurado (animação "em 2"/"em 3");
   * 2) entre os desenhos, é chave onde o movimento muda de direção (o caminho dobra), onde ele quase para (extremo,
   * fim do "slow in") ou onde o desenho fica parado 3 quadros ou mais (pose). O primeiro e o último sempre são chave.
   * É uma sugestão: a pessoa vê marcado na fileira e decide. */
  function miniCinza(bm, nitido) {
    /* pequeno e borrado: assim a diferença cresce junto com a distância do movimento (sem borrar, duas posições sem sobrepor dão sempre a mesma diferença) */
    var L = nitido ? 64 : 24, w = L, h = Math.max(6, Math.round(L * bm.height / bm.width)), c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.filter = nitido ? 'none' : 'blur(1.5px)'; g.drawImage(bm, 0, 0, w, h); g.filter = 'none';
    var d = g.getImageData(0, 0, w, h).data, o = new Float32Array(w * h);
    for (var i = 0, j = 0; i < d.length; i += 4, j++) o[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return o;
  }
  function dif(a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length / 255; }
  function analisaKeys(it) {
    if (it.kf) return it.kf;
    var N = it.quadros.map(function (b) { return miniCinza(b, true); }), M = it.quadros.map(function (b) { return miniCinza(b, false); }), grupos = [];   // N: igual ou não (nítido) · M: quanto mexeu (borrado)
    for (var i = 0; i < N.length; i++) { var g = grupos[grupos.length - 1]; if (g && dif(N[g.i], N[i]) < 0.006) g.n++; else grupos.push({ i: i, n: 1 }); }
    var U = grupos.map(function (g) { return M[g.i]; }), m = U.map(function (u, k) { return k ? dif(U[k - 1], u) : 0; }), chave = new Set();
    grupos.forEach(function (g, k) {
      if (k === 0 || k === grupos.length - 1 || g.n >= 3) { chave.add(k); return; }
      var s = m[k] + m[k + 1], dac = dif(U[k - 1], U[k + 1]);
      if (s > 0.01 && dac / s < 0.55) chave.add(k);                                                  // dobrou / voltou
      else if (k > 1 && k < grupos.length - 2 && m[k] < m[k - 1] * 0.6 && m[k + 1] > m[k] * 1.6) chave.add(k);   // quase parou
    });
    it.kf = { grupos: grupos, chave: chave, rep: new Set() };
    grupos.forEach(function (g) { for (var q = g.i + 1; q < g.i + g.n; q++) it.kf.rep.add(q); });
    return it.kf;
  }
  /* (28/12, pedido do Lucas) com Keyframes ligado, a fileira mostra só as chaves e o GIF toca só elas: cada chave fica na
   * tela o tempo até a próxima (o ritmo do original). */
  function soKeys(it) { it = it || item(); return !!(it && it.tipo !== 'video' && $('rKey') && $('rKey').classList.contains('on') && it.kf); }
  function listaKeys(it) { var kf = it.kf, L = []; kf.grupos.forEach(function (g, k) { if (kf.chave.has(k)) L.push(g.i); }); return L; }
  function keyDe(it, q) { var L = listaKeys(it), a = L[0]; L.forEach(function (k) { if (k <= q) a = k; }); return a; }
  function durKey(it, q) { var L = listaKeys(it), i = L.indexOf(q), fimK = i >= 0 && i + 1 < L.length ? L[i + 1] : it.quadros.length, s = 0; for (var x = q; x < fimK; x++) s += it.durs[x] || 83; return s || 83; }
  function marcaKeys() {
    var it = item(), on = $('rKey').classList.contains('on') && it && it.tipo !== 'video';
    $('rKeyMandar').hidden = !on;
    var box = $('refQuadros'); [].forEach.call(box.children, function (d) { d.classList.remove('key', 'rep', 'kOculta'); });
    if (!on) { desenha(); return; }
    var kf = analisaKeys(it);
    kf.grupos.forEach(function (g, k) { var el = box.children[g.i]; if (el && kf.chave.has(k)) el.classList.add('key'); });
    kf.rep.forEach(function (q) { var el = box.children[q]; if (el) el.classList.add('rep'); });
    [].forEach.call(box.children, function (d, q) { if (!d.classList.contains('key')) d.classList.add('kOculta'); });   // só as chaves na fileira
    pos = keyDe(it, pos); desenha();
    if (window.bancadaMsg) window.bancadaMsg(kf.chave.size + ' keyframes em ' + kf.grupos.length + ' desenhos (' + it.quadros.length + ' quadros; os apagadinhos são repetidos).');
  }
  function mandaKeys(soDesenhos) {
    var it = item(); if (!it || it.tipo === 'video' || !window.bancadaQuadrosDe) return;
    var kf = analisaKeys(it), idx = [];
    kf.grupos.forEach(function (g, k) { if (soDesenhos || kf.chave.has(k)) idx.push(g.i); });
    var durs = idx.map(function (q, n) { var fim = n + 1 < idx.length ? idx[n + 1] : it.quadros.length, s = 0; for (var x = q; x < fim; x++) s += it.durs[x] || 83; return s; });   // cada chave dura até a próxima (o tempo original)
    var fps = Math.max(1, Math.min(30, Math.round(1000 / (Math.min.apply(null, it.durs) || 83))));
    window.bancadaQuadrosDe(it.nome.replace(/\.\w+$/, '') + (soDesenhos ? ' (desenhos)' : ' (keyframes)'), idx.map(function (q) { return it.quadros[q]; }), durs,
      { fps: [6, 8, 10, 12, 15, 24, 25, 30].reduce(function (a, f) { return Math.abs(f - fps) < Math.abs(a - fps) ? f : a; }, 12), msg: idx.length + (soDesenhos ? ' desenhos (sem os repetidos)' : ' keyframes') + ' na linha do tempo, cada um com o tempo que tinha no GIF.' });
  }
  /* ---------- rastrear um ponto (27/12): clica num ponto do GIF e o Eizou segue ele quadro a quadro (casamento de
   * pedacinho em tons de cinza, procurando perto de onde ele estava indo). Desenha o caminho por cima — bom para
   * estudar arcos, espaçamento e easing. Só GIF e imagens (vídeo: separe em quadros antes). */
  var rastreando = false;
  function cinzaDe(it, i) {
    it.cz = it.cz || {}; if (it.cz[i]) return it.cz[i];
    var bm = it.quadros[i], esc = Math.min(1, 480 / Math.max(bm.width, bm.height)), w = Math.max(1, Math.round(bm.width * esc)), h = Math.max(1, Math.round(bm.height * esc));
    var c = document.createElement('canvas'); c.width = w; c.height = h; var g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(bm, 0, 0, w, h);
    var d = g.getImageData(0, 0, w, h).data, a = new Float32Array(w * h);
    for (var k = 0; k < a.length; k++) a[k] = d[k * 4] * 0.3 + d[k * 4 + 1] * 0.59 + d[k * 4 + 2] * 0.11;
    /* compara pelas BORDAS (força do contorno), não pela cor: num desenho a bola pintada e a bola só no traço têm o mesmo
     * contorno, e a cor chapada some. Depois um borrão leve para tolerar o traço tremido de quadro para quadro. */
    var g = new Float32Array(w * h), b2 = new Float32Array(w * h), x, y;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      var o = y * w + x, gx = a[o - w + 1] + 2 * a[o + 1] + a[o + w + 1] - a[o - w - 1] - 2 * a[o - 1] - a[o + w - 1], gy = a[o + w - 1] + 2 * a[o + w] + a[o + w + 1] - a[o - w - 1] - 2 * a[o - w] - a[o - w + 1];
      g[o] = Math.min(255, Math.sqrt(gx * gx + gy * gy) * 0.5);
    }
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) { var s = 0; for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) s += g[(y + dy) * w + x + dx]; b2[y * w + x] = s / 9; }
    return (it.cz[i] = { a: b2, w: w, h: h, esc: esc });
  }
  /* pedaço (2r+1)² em volta de (x,y) */
  function pedaco(A, x, y, r) { var n = 2 * r + 1, p = new Float32Array(n * n), k = 0; for (var j = -r; j <= r; j++) for (var i = -r; i <= r; i++) p[k++] = A.a[(y + j) * A.w + x + i]; return p; }
  function media(p) { var m = 0; for (var i = 0; i < p.length; i++) m += p[i]; return m / p.length; }
  function variancia(p) { var m = 0, v = 0, i; for (i = 0; i < p.length; i++) m += p[i]; m /= p.length; for (i = 0; i < p.length; i++) v += (p[i] - m) * (p[i] - m); return v / p.length; }
  /* acha em B o lugar mais parecido com o pedaço do quadro anterior (Tp) E com o do clique (T0), perto de (px,py).
   * Comparar também com o do clique segura o ponto quando o desenho vai mudando (não escorrega para outro traço).
   * Devolve [x, y, erro com o anterior, erro com o do clique] (erro médio por pixel). */
  function casa(B, Tp, T0, px, py, r, S) {
    var melhor = Infinity, bx = px, by = py, e1 = 0, e0 = 0, w = B.w, h = B.h, n = 2 * r + 1, nn = n * n;
    for (var dy = -S; dy <= S; dy++) for (var dx = -S; dx <= S; dx++) {
      var cx = px + dx, cy = py + dy; if (cx - r < 0 || cy - r < 0 || cx + r >= w || cy + r >= h) continue;
      var s1 = 0, s0 = 0, k = 0, pen = (dx * dx + dy * dy) * 0.05 * nn;   // leve preferência por ficar perto do previsto
      for (var j = -r; j <= r && s1 + 0.3 * s0 + pen < melhor; j++) { var ib = (cy + j) * w + cx; for (var i = -r; i <= r; i++, k++) { var b = B.a[ib + i], a = Tp[k] - b, c = T0[k] - b; s1 += a * a; s0 += c * c; } }
      var s = s1 + 0.3 * s0 + pen;
      if (s < melhor && k === nn) { melhor = s; bx = cx; by = cy; e1 = s1 / nn; e0 = s0 / nn; }
    }
    return [bx, by, e1, e0];
  }
  function rastreia(it, q0, fx, fy, soFrente) {
    var n = it.quadros.length, pts = soFrente && it.rastro ? it.rastro.slice() : new Array(n).fill(null), C0 = cinzaDe(it, q0), r = 10, S = 32;
    var cx0 = Math.round(fx * C0.esc), cy0 = Math.round(fy * C0.esc), x0, y0;
    var poe = function () { x0 = Math.max(r, Math.min(C0.w - r - 1, cx0)); y0 = Math.max(r, Math.min(C0.h - r - 1, cy0)); };
    poe();
    /* clicou num lugar liso (o meio vazio de uma bola de contorno, o céu): o pedaço cresce até pegar traço, senão ele
     * "acha" o mesmo vazio no mesmo lugar em todo quadro e não sai do lugar (Lucas, 27/12) */
    while (r < 30 && variancia(pedaco(C0, x0, y0, r)) < 300) { r += 4; poe(); }
    var T0 = pedaco(C0, x0, y0, r), v0 = Math.max(150, variancia(T0));   // v0: quanto o pedaço "tem desenho"
    pts[q0] = [x0 / C0.esc, y0 / C0.esc];
    var pouco = variancia(T0) < 150, e0 = media(T0); it.rastroPouco = pouco;
    if (soFrente) for (var z = q0 + 1; z < n; z++) pts[z] = null;   // corrigindo: refaz daqui para frente
    (soFrente ? [1] : [1, -1]).forEach(function (dir) {
      var x = x0, y = y0, vx = 0, vy = 0, Tp = T0, perdeu = 0;
      for (var q = q0 + dir; q >= ini && q <= fim && q >= 0 && q < n; q += dir) {
        var B = cinzaDe(it, q), m = casa(B, Tp, T0, Math.round(x + vx), Math.round(y + vy), r, perdeu ? Math.min(60, S * 2) : S);   // perdeu o ponto: procura numa área maior
        /* perdeu o ponto: nem parece com o anterior, nem com o do clique (virou, sumiu atrás de algo, corte de cena) */
        /* não parece nem com o anterior nem com o do clique (virou, mudou de desenho, sumiu atrás de algo): segue pela
         * velocidade até 4 quadros, tentando achar de novo; passou disso, para (em vez de inventar caminho) */
        /* SEMPRE segue (como a 1ª versão, que o Lucas achou melhor): fica com o lugar mais parecido. Quando não parece
         * nem com o anterior nem com o do clique, o ponto entra como "dúvida" (bolinha laranja vazada) — dá para
         * corrigir com Shift+clique. Só não anda para um lugar vazio (sem traço): aí segue pela velocidade. */
        var Pm = pedaco(B, m[0], m[1], r), vazio = media(Pm) < e0 * 0.25, duvida = vazio || (m[2] > v0 * 1.1 && m[3] > v0 * 1.6);
        if (vazio) {
          if (++perdeu > 8) break;
          x = Math.max(r, Math.min(B.w - r - 1, Math.round(x + vx))); y = Math.max(r, Math.min(B.h - r - 1, Math.round(y + vy)));
          pts[q] = [x / B.esc, y / B.esc, 1]; continue;
        }
        perdeu = duvida ? perdeu + 1 : 0;
        vx = (m[0] - x) * 0.6 + vx * 0.4; vy = (m[1] - y) * 0.6 + vy * 0.4; x = m[0]; y = m[1]; Tp = Pm;
        pts[q] = duvida ? [x / B.esc, y / B.esc, 1] : [x / B.esc, y / B.esc];
      }
    });

    it.rastro = pts; return pts.filter(Boolean).length;
  }
  function desenhaRastro(it, w) {
    var pts = it.rastro; if (!pts) return;
    var lw = Math.max(1.5, w / 400), seg = [];
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,200,255,.85)'; ctx.lineWidth = lw; ctx.beginPath();
    var tem = false; pts.forEach(function (p) { if (!p) { tem = false; return; } if (tem) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); tem = true; }); ctx.stroke();
    pts.forEach(function (p, i) { if (!p) return; if (p[2] && i !== pos) { ctx.strokeStyle = '#ff9f1a'; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(p[0], p[1], lw * 2.2, 0, Math.PI * 2); ctx.stroke(); return; } ctx.fillStyle = i === pos ? '#ff3b6b' : 'rgba(0,200,255,.95)'; ctx.beginPath(); ctx.arc(p[0], p[1], i === pos ? lw * 3 : lw * 1.6, 0, Math.PI * 2); ctx.fill(); });
    ctx.restore();
  }
  function rotuloRastro() { var b = $('rRastro'), it = item(); if (!b) return; var tem = !!(it && it.rastro); b.classList.toggle('on', tem); b.textContent = tem ? 'Tirar rastro' : 'Rastrear ponto'; }
  function trocaRastro() {
    var it = item(), b = $('rRastro'); if (!it) return;
    if (it.rastro) { it.rastro = null; rastreando = false; b.classList.remove('on'); b.textContent = 'Rastrear ponto'; desenha(); return; }
    if (it.tipo === 'video') { msg('Para rastrear, separe o vídeo em quadros antes (Vídeo → quadros).'); return; }
    rastreando = !rastreando; b.classList.toggle('on', rastreando); cv.style.cursor = rastreando ? 'crosshair' : '';
    msg(rastreando ? 'Clique no ponto do GIF que você quer seguir (um olho, a ponta da mão…).' : '');
  }
  cv.addEventListener('click', function (e) {
    var it = item(); if (!it || it.tipo === 'video') return;
    var r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * cv.width / r.width, y = (e.clientY - r.top) * cv.height / r.height;
    if (!rastreando && it.rastro && e.shiftKey) {   // Shift+clique com rastro: o ponto certo neste quadro; refaz daqui para frente
      var nn = rastreia(it, pos, x, y, true); desenha(); msg('Corrigido a partir do quadro ' + (pos + 1) + ' (' + nn + ' quadros com ponto).'); return;
    }
    if (!rastreando) return;
    rastreando = false; cv.style.cursor = ''; msg('Seguindo o ponto…');
    setTimeout(function () { var n = rastreia(it, pos, x, y); var b = $('rRastro'); b.classList.add('on'); b.textContent = 'Tirar rastro'; desenha();
      var P = (it.rastro || []).filter(Boolean), parado = P.length > 2 && P.every(function (p) { return Math.abs(p[0] - P[0][0]) + Math.abs(p[1] - P[0][1]) < 2; });
      if (parado || it.rastroPouco) { msg(parado ? 'O ponto ficou parado o tempo todo. Se essa parte se mexe no GIF, clique bem em cima de um traço (a linha da bola, um olho) e tente de novo.' : 'Ali tem pouco desenho em volta: o rastro pode escorregar. Clique num traço ou num canto.'); return; }
      var nd = (it.rastro || []).filter(function (p) { return p && p[2]; }).length;
      msg('Ponto seguido em ' + n + ' de ' + total() + ' quadros' + (ini > 0 || fim < total() - 1 ? ' do trecho' : '') + (nd ? ' (' + nd + ' com dúvida, em laranja)' : '') + '. Se errar, vá até o quadro e dê Shift+clique no lugar certo: ele refaz dali para frente.'); }, 30);
  });
  function marcaQuadro() {
    var box = $('refQuadros'); if (box.hidden) return;
    var on = box.querySelector('.rq.on'); if (on) on.classList.remove('on');
    var el = box.children[pos]; if (!el) return;
    el.classList.add('on');
    var a = el.offsetLeft - box.offsetLeft, b = a + el.offsetWidth;   // rola só a fileira (não a janela)
    if (a < box.scrollLeft) box.scrollLeft = a - 6; else if (b > box.scrollLeft + box.clientWidth) box.scrollLeft = b - box.clientWidth + 6;
  }
  /* o quadro do GIF num instante (s), dando a volta: para o "GIF por baixo" da tela de desenho */
  function quadroNoTempo(seg) {
    var it = item(); if (!it || it.tipo === 'video' || !it.quadros.length) return null;
    var tot = it.durs.reduce(function (a, b) { return a + b; }, 0) || 1, t = ((seg * 1000) % tot + tot) % tot, acc = 0;
    for (var i = 0; i < it.quadros.length; i++) { acc += it.durs[i]; if (t < acc) return it.quadros[i]; }
    return it.quadros[it.quadros.length - 1];
  }
  var desenhando = false;
  async function desenha() {
    var it = item(); if (!it || desenhando) return;
    desenhando = true;
    try {
      var img = await quadro(it, pos), w = img.width || img.videoWidth, h = img.height || img.videoHeight;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      ctx.globalAlpha = 1; ctx.clearRect(0, 0, w, h);
      if ($('rCebola').checked && pos > 0 && it.tipo !== 'video') { ctx.globalAlpha = 0.35; ctx.drawImage(it.quadros[pos - 1], 0, 0); ctx.globalAlpha = 0.75; }
      ctx.drawImage(img, 0, 0, w, h); ctx.globalAlpha = 1;
      if ($('rGrade').checked) { ctx.strokeStyle = 'rgba(255,80,80,.7)'; ctx.lineWidth = Math.max(1, w / 600); ctx.beginPath();
        for (var k = 1; k < 4; k++) { ctx.moveTo(w * k / 4, 0); ctx.lineTo(w * k / 4, h); ctx.moveTo(0, h * k / 4); ctx.lineTo(w, h * k / 4); } ctx.stroke(); }
      desenhaRastro(it, w);
      if (window.RefCorpo) { try { window.RefCorpo.desenha(ctx, it, pos, w); } catch (e) { console.warn('[ref] corpo:', e && e.message); } }   // Rastrear o corpo (corpo.js, 28/12)
      $('rPos').textContent = (pos + 1) + ' / ' + total() + (ini > 0 || fim < total() - 1 ? '  [' + (ini + 1) + '–' + (fim + 1) + ']' : '');
      $('rBarra').value = pos;
      marcaQuadro();
    } finally { desenhando = false; }
  }
  function anda(d) {
    var n = total(); if (!n) return;
    var it = item();
    if (soKeys(it)) {   // só as chaves (dentro do trecho [ ])
      var L = listaKeys(it).filter(function (k) { return k >= ini && k <= fim; }); if (!L.length) L = listaKeys(it);
      var i = L.indexOf(keyDe(it, pos)); if (i < 0) i = 0; i = (i + d + L.length) % L.length; pos = L[i]; desenha(); return;
    }
    pos = pos + d; if (pos > fim) pos = ini; if (pos < ini) pos = fim; desenha();
  }
  function passo() {
    if (!tocando) return;
    var it = item(); if (!it) return para();
    var ms = (it.tipo === 'video' ? 1000 / it.fps : soKeys(it) ? durKey(it, pos) : it.durs[pos] || 83) / vel;
    tT = setTimeout(function () { anda(1); passo(); }, ms);
  }
  function toca() { if (!item()) return; tocando = !tocando; $('rPlay').innerHTML = tocando ? IC_PAUSA : IC_PLAY; clearTimeout(tT); if (tocando) passo(); }
  function para() { tocando = false; clearTimeout(tT); $('rPlay').innerHTML = IC_PLAY; }
  function mostra(on) { $('refPainel').hidden = !on; $('bGif').classList.toggle('on', on); if (window.bancadaRedimensiona) setTimeout(window.bancadaRedimensiona, 0); }

  $('rPlay').onclick = toca;
  $('rPrev').onclick = function () { para(); anda(-1); };
  $('rProx').onclick = function () { para(); anda(1); };
  $('rBarra').oninput = function () { para(); pos = +this.value; desenha(); };
  $('rIni').onclick = function () { ini = Math.min(pos, fim); desenha(); };
  $('rFim').onclick = function () { fim = Math.max(pos, ini); desenha(); };
  $('rKey').onclick = function () { this.classList.toggle('on'); marcaKeys(); };
  $('rKeyMandar').onclick = function () { mandaKeys(false); };
  $('rRastro').onclick = trocaRastro;
  $('rCebola').onchange = desenha; $('rGrade').onchange = desenha;
  /* ---- GIF solto (27/12, pedido do Lucas): cada GIF pode virar uma janelinha flutuante por cima do Eizou, para
   * ver vários ao mesmo tempo. Arrasta pelo título, muda o tamanho pelo canto, toca/pausa, transparência e fechar.
   * A rodinha do mouse anda quadro a quadro. ---- */
  var nSolto = 0;
  function soltar(it) {
    if (!it || !it.quadros || !it.quadros.length) { msg('Só dá para soltar GIF ou imagens (vídeo fica no painel).'); return; }
    var j = document.createElement('div'); j.className = 'gifSolto'; nSolto++;
    var w0 = Math.min(360, it.quadros[0].width), h0 = Math.round(w0 * it.quadros[0].height / it.quadros[0].width);
    j.style.left = (120 + (nSolto % 6) * 30) + 'px'; j.style.top = (110 + (nSolto % 6) * 30) + 'px'; j.style.width = w0 + 'px';
    j.innerHTML = '<div class="gsTit"><span></span><button class="gsPlay" title="Tocar / pausar">⏸</button><input type="range" min="20" max="100" value="100" title="Transparência"><button class="gsX" title="Fechar">✕</button></div><canvas></canvas>';
    j.querySelector('span').textContent = it.nome;
    document.body.appendChild(j);
    var cv = j.querySelector('canvas'), g = cv.getContext('2d'), k = 0, toca = true, t = 0;
    cv.width = it.quadros[0].width; cv.height = it.quadros[0].height; cv.style.aspectRatio = cv.width + '/' + cv.height;
    var mostra = function () { g.clearRect(0, 0, cv.width, cv.height); g.drawImage(it.quadros[k], 0, 0); };
    var passo = function () { if (!toca || !j.isConnected) return; mostra(); t = setTimeout(function () { k = (k + 1) % it.quadros.length; passo(); }, it.durs[k] || 83); };
    passo();
    var pl = j.querySelector('.gsPlay'), IC = { p: '▶', s: '⏸' };
    pl.textContent = ''; pl.innerHTML = '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>';
    pl.onclick = function () { toca = !toca; clearTimeout(t); pl.innerHTML = toca ? '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>'; if (toca) passo(); };
    j.querySelector('input').oninput = function () { j.style.opacity = this.value / 100; };
    j.querySelector('.gsX').onclick = function () { clearTimeout(t); j.remove(); };
    cv.addEventListener('wheel', function (e) { e.preventDefault(); if (toca) pl.onclick(); k = (k + (e.deltaY > 0 ? 1 : -1) + it.quadros.length) % it.quadros.length; mostra(); }, { passive: false });
    var tit = j.querySelector('.gsTit');
    tit.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button,input')) return; e.preventDefault(); j.style.zIndex = 70 + (++nSolto); tit.setPointerCapture(e.pointerId);   // vem para a frente
      var x0 = e.clientX - j.offsetLeft, y0 = e.clientY - j.offsetTop;
      var mv = function (ev) { j.style.left = Math.max(0, ev.clientX - x0) + 'px'; j.style.top = Math.max(0, ev.clientY - y0) + 'px'; };
      var up = function () { tit.removeEventListener('pointermove', mv); tit.removeEventListener('pointerup', up); };
      tit.addEventListener('pointermove', mv); tit.addEventListener('pointerup', up);
    });
  }
  $('rSoltar').onclick = function () { soltar(item()); };
  /* ---------- Internet: procurar GIFs e imagens (27/12). Sakugabooru = cortes de animação (GIF/MP4) para estudar;
   * Safebooru = ilustração de anime; Openverse e Wikimedia = fotos e arte com licença aberta. Só conteúdo para todos.
   * Abrir baixa para Documentos\Bancada Du-Du\GIFs da internet (fica guardado) e abre no GIF ref. */
  var WEB = { fonte: (function () { try { return localStorage.getItem('eizou.webFonte') || 'sakuga'; } catch (e) { return 'sakuga'; } })(), texto: '', pag: 1 };
  function janelaWeb() {
    var B = window.api && window.api.bancada; if (!B || !B.webBuscar) { msg('Isso só funciona no programa.'); return; }
    var f = document.createElement('div'); f.className = 'cspFundo'; var j = document.createElement('div'); j.className = 'cspJan webJan'; f.appendChild(j);
    j.innerHTML = '<h3>Procurar na internet</h3><div class="webBar"><select id="wFonte"><option value="todos">Todos (os 4 sites)</option><option value="sakuga">Sakugabooru (animação)</option><option value="safebooru">Safebooru (anime)</option><option value="openverse">Openverse (imagens livres)</option><option value="wikimedia">Wikimedia Commons</option></select>' +
      '<input id="wTexto" placeholder="ex.: running, hair, kick, explosion" spellcheck="false"><button id="wIr" class="cspOk">Procurar</button></div>' +
      '<p class="cspNota" id="wNota">Sakugabooru e Safebooru procuram por tags em inglês (running, sword, smoke…). Clique num resultado para abrir no GIF ref; ele fica guardado.</p>' +
      '<div id="wGrade" class="webGrade"></div><div class="cspBot"><button id="wPasta">Abrir a pasta dos guardados</button><span style="flex:1"></span><button id="wMais" hidden>Mais resultados</button><button id="wFecha">Fechar</button></div>';
    document.body.appendChild(f);
    var $j = function (id) { return j.querySelector('#' + id); }, grade = $j('wGrade'), nota = $j('wNota');
    $j('wFonte').value = WEB.fonte; $j('wTexto').value = WEB.texto;
    var fecha = function () { f.remove(); };
    $j('wFecha').onclick = fecha; f.addEventListener('mousedown', function (e) { if (e.target === f) fecha(); });
    f.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') fecha(); if (e.key === 'Enter' && e.target.id === 'wTexto') vai(1); });
    $j('wPasta').onclick = function () { B.webPasta(); };
    $j('wFonte').onchange = function () { WEB.fonte = this.value; try { localStorage.setItem('eizou.webFonte', WEB.fonte); } catch (e) { /* esperado: sem localStorage */ } if ($j('wTexto').value.trim()) vai(1); };
    $j('wIr').onclick = function () { vai(1); }; $j('wMais').onclick = function () { vai(WEB.pag + 1); };
    var ocupado = false;
    function vai(pag) {
      if (ocupado) return; WEB.texto = $j('wTexto').value.trim(); WEB.pag = pag;
      if (pag === 1) grade.textContent = '';
      ocupado = true; nota.textContent = 'Procurando…'; $j('wMais').hidden = true;
      B.webBuscar(WEB.fonte, WEB.texto, pag).then(function (r) {
        ocupado = false; r = r || {};
        nota.textContent = r.msg || ((r.itens || []).length + (pag > 1 ? ' a mais.' : ' resultados.') + ' Clique para abrir no GIF ref.');
        (r.itens || []).forEach(function (it) {
          var b = document.createElement('button'); b.className = 'webIt'; b.title = (it.titulo || '') + (it.autor ? ' · ' + it.autor : '') + (it.licenca ? ' · ' + it.licenca : '') + (it.w ? ' · ' + it.w + '×' + it.h : '');
          if (it.miniData) { var im = document.createElement('img'); im.src = it.miniData; im.alt = ''; b.appendChild(im); } else { var sp = document.createElement('span'); sp.textContent = it.titulo || '(sem miniatura)'; b.appendChild(sp); }
          if (it.tipo !== 'imagem') { var tg = document.createElement('i'); tg.textContent = it.tipo === 'gif' ? 'GIF' : 'vídeo'; b.appendChild(tg); }
          if (it.tipo !== 'imagem' && B.webPrevia) {   // prévia: com o mouse parado em cima, o vídeo/GIF toca na miniatura
            var tPv = 0, pv = null;
            b.addEventListener('mouseenter', function () { tPv = setTimeout(function () {
              b.classList.add('carregando');
              B.webPrevia(it).then(function (x) {
                b.classList.remove('carregando'); if (!x || !x.ok || !b.matches(':hover')) return;
                if (pv) { pv.hidden = false; if (pv.play) pv.play(); return; }
                if (it.tipo === 'video') { pv = document.createElement('video'); pv.muted = true; pv.loop = true; pv.autoplay = true; pv.playsInline = true; }
                else pv = document.createElement('img');
                pv.className = 'webPv'; pv.src = x.url; b.appendChild(pv);
              });
            }, 350); });
            b.addEventListener('mouseleave', function () { clearTimeout(tPv); b.classList.remove('carregando'); if (pv) { pv.hidden = true; if (pv.pause) pv.pause(); } });
          }
          b.onclick = function () {
            if (b.classList.contains('baixando')) return; b.classList.add('baixando', 'carregando'); nota.textContent = 'Baixando “' + (it.titulo || 'arquivo') + '”…';
            var est = b.querySelector('.webEst') || b.appendChild(Object.assign(document.createElement('em'), { className: 'webEst' })); est.textContent = 'baixando…';
            B.webAbrir(it).then(function (x) {
              b.classList.remove('baixando', 'carregando');
              if (!x || !x.ok) { est.textContent = 'não deu'; est.classList.add('erro'); nota.textContent = (x && x.msg) || 'Não consegui baixar.'; return; }
              est.textContent = 'aberto ✓'; b.classList.add('feito'); nota.textContent = 'Guardado e aberto no GIF ref. Feche esta janela para ver.';
              abrir([{ nome: x.nome, bytes: x.bytes }]).then(function () { fecha(); msg('“' + (it.titulo || x.nome) + '” aberto no GIF ref (guardado em GIFs da internet).'); }, function (er) { est.textContent = 'não abriu'; est.classList.add('erro'); nota.textContent = 'Baixou, mas não consegui abrir: ' + (er && er.message); });
            }, function (er) { b.classList.remove('baixando', 'carregando'); est.textContent = 'não deu'; est.classList.add('erro'); nota.textContent = 'Erro: ' + (er && er.message); });
          };
          grade.appendChild(b);
        });
        $j('wMais').hidden = !r.mais;
      }, function () { ocupado = false; nota.textContent = 'Não consegui procurar agora.'; });
    }
    $j('wTexto').focus();
  }
  $('rWeb').onclick = janelaWeb;
  $('rTiraBt').onclick = function () { this.classList.toggle('on'); tiraQuadros(); marcaQuadro(); if (window.bancadaRedimensiona) setTimeout(window.bancadaRedimensiona, 0); };
  $('rVel').onchange = function () { vel = +this.value || 1; };
  $('rFecha').onclick = function () { para(); mostra(false); };
  $('rAbrir').onclick = function () { if (window.api && window.api.bancada) window.api.bancada.escolherRef().then(function (l) { if (l && l.length) abrir(l); }); };
  var tela = $('refTela');
  tela.addEventListener('dragover', function (e) { e.preventDefault(); tela.classList.add('solta'); });
  tela.addEventListener('dragleave', function () { tela.classList.remove('solta'); });
  tela.addEventListener('drop', function (e) { e.preventDefault(); tela.classList.remove('solta'); if (e.dataTransfer.files && e.dataTransfer.files.length) abrir([].slice.call(e.dataTransfer.files)); });
  /* teclas valem com o mouse em cima do painel */
  var dentro = false;
  $('refPainel').addEventListener('mouseenter', function () { dentro = true; });
  $('refPainel').addEventListener('mouseleave', function () { dentro = false; });
  document.addEventListener('keydown', function (e) {
    if (!dentro || $('refPainel').hidden || /INPUT|SELECT/.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') { para(); anda(-1); } else if (e.key === 'ArrowRight') { para(); anda(1); }
    else if (e.key === ' ') toca(); else if (e.key === '[') $('rIni').click(); else if (e.key === ']') $('rFim').click();
    else if (e.key.toLowerCase() === 'c') { $('rCebola').checked = !$('rCebola').checked; desenha(); }
    else if (e.key.toLowerCase() === 'g') { $('rGrade').checked = !$('rGrade').checked; desenha(); }
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  window.RefGif = { atual: function () { return { it: item(), pos: pos }; }, redesenha: function () { desenha(); }, msg: function (t) { msg(t); }, abrir: abrir, mostra: mostra, visivel: function () { return !$('refPainel').hidden; }, quadroNoTempo: quadroNoTempo, info: function () { var it = item(); return it && it.tipo !== 'video' && it.quadros.length ? { nome: it.nome, w: it.quadros[0].width, h: it.quadros[0].height, durs: it.durs.slice() } : null; }, tem: function () { var it = item(); return !!(it && it.tipo !== 'video'); } };
})();
