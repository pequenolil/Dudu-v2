/* Eizou › GIF ref › Rastrear o corpo (28/12, fila do Lucas): para cada quadro do GIF, o Du-Du acha os 17 pontos do
 * corpo de uma pessoa (VitPose, no programa — bancada/pose.js) e desenha o esqueleto por cima: bom para estudar
 * pose, linha de ação e espaçamento. Fica guardado no GIF aberto (it.corpo). Botões: rastrear (de novo), só o
 * esqueleto (esconde a imagem embaixo), e "No papel": põe o esqueleto como camada "Corpo" no projeto, quadro a
 * quadro, encaixado como o GIF. Módulo à parte: apagar a linha <script src="corpo.js"> tira tudo. */
(function () {
  'use strict';
  var G = window.RefGif, B = window.api && window.api.bancada;
  if (!G || !G.atual) return;
  /* ligações do esqueleto (padrão COCO de 17 pontos) e cores por lado: esquerda azul, direita laranja, meio verde */
  var OSSOS = [[15, 13], [13, 11], [16, 14], [14, 12], [11, 12], [5, 11], [6, 12], [5, 6], [5, 7], [6, 8], [7, 9], [8, 10], [1, 2], [0, 1], [0, 2], [1, 3], [2, 4]];
  var COR = function (a, b) { var E = [1, 3, 5, 7, 9, 11, 13, 15], D = [2, 4, 6, 8, 10, 12, 14, 16]; return E.indexOf(a) >= 0 && E.indexOf(b) >= 0 ? '#3b82f6' : D.indexOf(a) >= 0 && D.indexOf(b) >= 0 ? '#f97316' : '#22c55e'; };
  var MIN = 0.2, soEsq = false, rodando = false, escolhendo = false;
  try { var m0 = +localStorage.getItem('eizou.corpo.min'); if (m0 >= 0.05 && m0 <= 0.8) MIN = m0; } catch (e) { /* esperado: sem armazenamento */ }
  function desenhaEsq(g, kp, w, alfa) {
    if (!kp || !kp.length) return;
    var lw = Math.max(2, w / 220);
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round'; g.globalAlpha = alfa == null ? 1 : alfa;
    OSSOS.forEach(function (o) { var a = kp[o[0]], b = kp[o[1]]; if (!a || !b || a[2] < MIN || b[2] < MIN) return; g.strokeStyle = COR(o[0], o[1]); g.lineWidth = lw; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); });
    /* linha de ação: do meio da cabeça ao meio dos quadris (tracejada) */
    var cab = kp[0], q1 = kp[11], q2 = kp[12];
    if (cab && q1 && q2 && cab[2] >= MIN && q1[2] >= MIN && q2[2] >= MIN) { g.setLineDash([lw * 2, lw * 2]); g.strokeStyle = 'rgba(236,72,153,.85)'; g.lineWidth = lw * 0.7; g.beginPath(); g.moveTo(cab[0], cab[1]); g.lineTo((q1[0] + q2[0]) / 2, (q1[1] + q2[1]) / 2); g.stroke(); g.setLineDash([]); }
    kp.forEach(function (p) { if (!p || p[2] < MIN) return; g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = lw * 0.4; g.beginPath(); g.arc(p[0], p[1], lw * 0.9, 0, Math.PI * 2); g.fill(); g.stroke(); });
    g.restore();
  }
  /* chamado pelo ref.js depois de desenhar o quadro */
  function desenha(ctx, it, pos, w) {
    if (!it || !it.corpo) return;
    if (soEsq) { ctx.save(); ctx.globalAlpha = 0.88; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height); ctx.restore(); }
    if (it.corpo[pos - 1] && !soEsq) desenhaEsq(ctx, it.corpo[pos - 1].kp, w, 0.25);   // um rastro leve do quadro anterior
    if (it.corpo[pos]) desenhaEsq(ctx, it.corpo[pos].kp, w, 1);
  }
  function desenhaCaixa(ctx, it, w) {
    var b = caixaTela || (it && it.corpoCaixa); if (!b) return;
    ctx.save(); ctx.setLineDash([w / 120, w / 160]); ctx.strokeStyle = '#ec4899'; ctx.lineWidth = Math.max(1.5, w / 400); ctx.strokeRect(b[0], b[1], b[2], b[3]); ctx.restore();
  }
  /* 28/12 (teste do Lucas: o esqueleto saía torto): o modelo espera UMA pessoa recortada, em pé (3:4). Mandar o quadro
   * inteiro esticado entortava tudo. Agora: recorta em volta do desenho (o que não é a cor do fundo) ou da caixa que
   * você escolheu, aumenta um pouco, completa até 3:4 sem esticar, e os pontos voltam para o lugar certo. */
  function caixaDoDesenho(bm) {
    var esc = Math.min(1, 240 / Math.max(bm.width, bm.height)), w = Math.max(1, Math.round(bm.width * esc)), h = Math.max(1, Math.round(bm.height * esc));
    var c = document.createElement('canvas'); c.width = w; c.height = h; var g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0, w, h);
    var d = g.getImageData(0, 0, w, h).data, F = [d[0], d[1], d[2]], x0 = w, y0 = h, x1 = -1, y1 = -1;
    [[w - 1, 0], [0, h - 1], [w - 1, h - 1]].forEach(function (q) { var k = (q[1] * w + q[0]) * 4; F[0] = (F[0] + d[k]) / 2; F[1] = (F[1] + d[k + 1]) / 2; F[2] = (F[2] + d[k + 2]) / 2; });   // fundo = a cor dos cantos
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var k = (y * w + x) * 4; if (d[k + 3] > 40 && Math.abs(d[k] - F[0]) + Math.abs(d[k + 1] - F[1]) + Math.abs(d[k + 2] - F[2]) > 90) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (x1 < 0 || (x1 - x0) * (y1 - y0) > w * h * 0.92) return null;   // fundo cheio de coisa: usa o quadro todo
    return [x0 / esc, y0 / esc, (x1 - x0 + 1) / esc, (y1 - y0 + 1) / esc];
  }
  function recorte(bm, cx) {
    var b = cx || caixaDoDesenho(bm) || [0, 0, bm.width, bm.height];
    var pad = 0.08, x = b[0] - b[2] * pad, y = b[1] - b[3] * pad, w = b[2] * (1 + 2 * pad), h = b[3] * (1 + 2 * pad);
    if (w / h > 0.75) { var nh = w / 0.75; y -= (nh - h) / 2; h = nh; } else { var nw = h * 0.75; x -= (nw - w) / 2; w = nw; }   // 3:4, completando (sem esticar)
    return [x, y, w, h];
  }
  async function pngDe(bm, r) {
    var lado = Math.min(1, 768 / r[3]), c = document.createElement('canvas'); c.width = Math.max(8, Math.round(r[2] * lado)); c.height = Math.max(8, Math.round(r[3] * lado));
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bm, -r[0] * lado, -r[1] * lado, bm.width * lado, bm.height * lado);
    var b = await new Promise(function (ok) { c.toBlob(ok, 'image/png'); });
    return { bytes: new Uint8Array(await b.arrayBuffer()), k: lado };
  }
  async function rastrear() {
    var a = G.atual(), it = a.it;
    if (!it) { G.msg('Abra um GIF no GIF ref primeiro.'); return; }
    if (it.tipo === 'video') { G.msg('Para rastrear o corpo, separe o vídeo em quadros antes (Vídeo → quadros).'); return; }
    if (!B || !B.pose) { G.msg('Rastrear o corpo só funciona no programa (reinicie com F6 se acabou de atualizar).'); return; }
    if (rodando) return; rodando = true; marca();
    if (B.aoPoseBaixando) B.aoPoseBaixando(function (p) { G.msg('Baixando o modelo do corpo (só na 1ª vez)… ' + p + '%'); });
    var n = it.quadros.length, achou = 0, falhou = '';
    it.corpo = new Array(n).fill(null);
    try {
      for (var i = 0; i < n; i++) {
        G.msg('Achando o corpo… quadro ' + (i + 1) + ' de ' + n);
        var rc = recorte(it.quadros[i], it.corpoCaixa), pg = await pngDe(it.quadros[i], rc);
        var r = await B.pose(pg.bytes);
        if (!r || !r.ok) { falhou = (r && r.msg) || 'falhou'; if (!i) break; continue; }
        r.kp = r.kp.map(function (p) { return [rc[0] + p[0] / pg.k, rc[1] + p[1] / pg.k, p[2]]; });   // do recorte de volta para o quadro
        var bons = r.kp.filter(function (p) { return p[2] >= MIN; }).length;
        it.corpo[i] = { kp: r.kp }; if (bons >= 5) achou++;
        if (i === a.pos || i % 6 === 0) G.redesenha();
      }
    } finally { rodando = false; marca(); }
    if (!achou) { it.corpo = null; G.msg(falhou || 'Não achei uma pessoa nesse GIF (funciona melhor com o corpo inteiro e um personagem só).'); }
    else G.msg('Corpo achado em ' + achou + ' de ' + n + ' quadros. Azul = esquerda, laranja = direita, rosa = linha de ação.');
    G.redesenha();
  }
  /* esqueleto como camada "Corpo" no projeto (quadro a quadro, encaixado como o GIF) */
  function noPapel() {
    var it = G.atual().it; if (!it || !it.corpo) { G.msg('Rastreie o corpo primeiro.'); return; }
    if (!window.bancadaQuadrosDe) return;
    var w = it.quadros[0].width, h = it.quadros[0].height;
    var bms = it.corpo.map(function (c) { var cv = document.createElement('canvas'); cv.width = w; cv.height = h; if (c) desenhaEsq(cv.getContext('2d'), c.kp, w, 1); return cv; });
    var durs = it.durs && it.durs.length === bms.length ? it.durs : bms.map(function () { return 83; });
    Promise.all(bms.map(function (c) { return createImageBitmap(c); })).then(function (L) {
      window.bancadaQuadrosDe('Corpo', L, durs, { camada: 'Corpo', opac: 0.9, msg: 'Esqueleto na camada “Corpo” do projeto, quadro a quadro (Ctrl+Z desfaz).' });
    });
  }
  /* escolher a pessoa (vários personagens, fundo cheio): arrastar uma caixa em volta dela no GIF */
  var cv = document.getElementById('refCv'), arr = null, caixaTela = null;
  function noGif(e) { var r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; }
  if (cv) {
    cv.addEventListener('pointerdown', function (e) { if (!escolhendo) return; e.stopPropagation(); e.preventDefault(); arr = noGif(e); cv.setPointerCapture(e.pointerId); }, true);
    cv.addEventListener('pointermove', function (e) { if (!escolhendo || !arr) return; var p = noGif(e); caixaTela = [Math.min(arr[0], p[0]), Math.min(arr[1], p[1]), Math.abs(p[0] - arr[0]), Math.abs(p[1] - arr[1])]; G.redesenha(); }, true);
    cv.addEventListener('pointerup', function (e) {
      if (!escolhendo || !arr) return; e.stopPropagation(); arr = null; escolhendo = false; cv.style.cursor = '';
      var it = G.atual().it; if (!it) return;
      if (caixaTela && caixaTela[2] > 12 && caixaTela[3] > 12) { it.corpoCaixa = caixaTela; caixaTela = null; rastrear(); } else { caixaTela = null; it.corpoCaixa = null; G.msg('Caixa pequena demais: arraste em volta da pessoa inteira.'); }
      marca(); G.redesenha();
    }, true);
    cv.addEventListener('click', function (e) { if (escolhendo) e.stopPropagation(); }, true);
  }
  /* botões ao lado de "Rastrear ponto" */
  var bR = document.createElement('button'), bS = document.createElement('button'), bP = document.createElement('button'), bE = document.createElement('button');
  var sens = document.createElement('label'); sens.className = 'chk'; sens.title = 'Quanto o modelo precisa ter certeza para mostrar um ponto (desenho e anime costumam precisar de menos)';
  sens.innerHTML = 'Certeza <input type="range" min="5" max="70" step="5" style="width:70px;vertical-align:middle">';
  sens.querySelector('input').value = Math.round(MIN * 100);
  sens.querySelector('input').oninput = function () { MIN = +this.value / 100; try { localStorage.setItem('eizou.corpo.min', String(MIN)); } catch (e) { /* esperado: sem armazenamento */ } G.redesenha(); };
  bE.title = 'Arraste uma caixa em volta de UMA pessoa no GIF (bom com vários personagens ou fundo cheio): rastreia só ela'; bE.textContent = 'Escolher a pessoa';
  bE.onclick = function () { if (rodando) return; escolhendo = !escolhendo; cv.style.cursor = escolhendo ? 'crosshair' : ''; G.msg(escolhendo ? 'Arraste uma caixa em volta da pessoa inteira (da cabeça aos pés).' : ''); marca(); };
  bR.id = 'rCorpo'; bR.title = 'Acha o corpo (cabeça, ombros, braços, quadril, pernas) em cada quadro do GIF e desenha o esqueleto por cima. Na 1ª vez baixa o modelo (~100 MB).';
  bS.title = 'Mostrar só o esqueleto (a imagem fica clarinha embaixo)'; bS.textContent = 'Só esqueleto';
  bP.title = 'Põe o esqueleto no projeto, quadro a quadro (camada Corpo)'; bP.textContent = 'Esqueleto no papel';
  function marca() {
    var it = G.atual().it, tem = !!(it && it.corpo);
    bR.textContent = rodando ? 'Achando o corpo…' : tem ? 'Tirar o corpo' : 'Rastrear o corpo'; bR.classList.toggle('on', tem || rodando);
    bS.hidden = bP.hidden = sens.hidden = !tem; bS.classList.toggle('on', soEsq); bE.classList.toggle('on', escolhendo);
  }
  bR.onclick = function () { var it = G.atual().it; if (rodando) return; if (it && it.corpo) { it.corpo = null; it.corpoCaixa = null; soEsq = false; marca(); G.redesenha(); return; } rastrear(); };
  bS.onclick = function () { soEsq = !soEsq; marca(); G.redesenha(); };
  bP.onclick = noPapel;
  var ref = document.getElementById('rRastro');
  if (ref && ref.parentNode) { [sens, bP, bS, bE, bR].forEach(function (b) { ref.parentNode.insertBefore(b, ref.nextSibling); }); }
  setInterval(function () { if (!rodando) marca(); }, 800);   // trocou de GIF: os botões acompanham
  marca();
  window.RefCorpo = { desenha: function (ctx, it, pos, w) { desenha(ctx, it, pos, w); desenhaCaixa(ctx, it, w); }, _recorte: recorte, _desenhaEsq: desenhaEsq, OSSOS: OSSOS };
})();
