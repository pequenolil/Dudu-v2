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
      box.appendChild(d);
    });
  }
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
      $('rPos').textContent = (pos + 1) + ' / ' + total() + (ini > 0 || fim < total() - 1 ? '  [' + (ini + 1) + '–' + (fim + 1) + ']' : '');
      $('rBarra').value = pos;
      marcaQuadro();
    } finally { desenhando = false; }
  }
  function anda(d) { var n = total(); if (!n) return; pos = pos + d; if (pos > fim) pos = ini; if (pos < ini) pos = fim; desenha(); }
  function passo() {
    if (!tocando) return;
    var it = item(); if (!it) return para();
    var ms = (it.tipo === 'video' ? 1000 / it.fps : it.durs[pos] || 83) / vel;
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
  $('rCebola').onchange = desenha; $('rGrade').onchange = desenha;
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
  window.RefGif = { abrir: abrir, mostra: mostra, visivel: function () { return !$('refPainel').hidden; }, quadroNoTempo: quadroNoTempo, info: function () { var it = item(); return it && it.tipo !== 'video' && it.quadros.length ? { nome: it.nome, w: it.quadros[0].width, h: it.quadros[0].height, durs: it.durs.slice() } : null; }, tem: function () { var it = item(); return !!(it && it.tipo !== 'video'); } };
})();
