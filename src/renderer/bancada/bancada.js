/* Bancada (refeita em 27/12 a partir da Bancada Animação do amigo do Lucas): desenho quadro a quadro.
 * Projeto: D = { nome, w, h, fps, fundo, camadas:[{id,nome,vis,opac}] (0 = a de baixo), quadros:[{id,dur}] }.
 * Cada célula (quadro × camada) é um canvas do tamanho do papel, em CEL ('q|c' → canvas). SUJ guarda o que mudou
 * desde o último salvar. A tela mostra o papel com zoom/giro/espelho, o papel vegetal (cebola) e a seleção. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var A = window.api && window.api.bancada;
  var tela = $('tela'), tx = tela.getContext('2d');
  var D = null, CEL = new Map(), SUJ = new Set(), TH = new Map();
  var Q = 0, C = null;                       // quadro atual (índice) e camada atual (id)
  var V = { x: 0, y: 0, z: 1, flip: false, rot: 0 };
  var U = [], RF = [];                       // desfazer / refazer
  var ferr = 'caneta', ferrAntes = null, DUDU = false;
  var PALETA = ['#1b1b22', '#ffffff', '#7a7a85', '#c8312b', '#ff7a59', '#f5c542', '#4caf50', '#2196f3', '#3f51b5', '#9c27b0', '#e91e63', '#795548', '#ffcdb2', '#a0d2eb', '#b5e48c', '#000000'];
  /* ícones próprios em traço (SVG 24×24) */
  var FERR = [
    ['mao', '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7-2.5 0-4-1.3-5.5-3.6L4 13.5a1.4 1.4 0 0 1 2.3-1.6L8 14"/>', 'Mão (H ou Espaço)'],
    ['zoom', '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5.5 5.5M8 10.5h5M10.5 8v5"/>', 'Lupa (Z): clique aproxima, Alt+clique afasta, arraste para os lados'],
    ['mover', '<path d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>', 'Mover a seleção (V)'],
    ['laco', '<path d="M7 17c-3-1.5-4-4-3-6.5C5.5 6.5 11 5 15.5 6s5.5 4.5 3.5 7-6.5 3.5-10 3"/><path d="M8 16c-1 2 0 4 2 4"/>', 'Laço (L)'],
    ['ret', '<path d="M4 4h3M10 4h4M17 4h3v3M20 10v4M20 17v3h-3M14 20h-4M7 20H4v-3M4 14v-4M4 7V4"/>', 'Seleção retangular (M)'],
    ['varinha', '<path d="M4 20 14.5 9.5"/><path d="M15 3v2.5M15 10.5V13M10 8h2.5M17.5 8H20M11.5 4.5l1.6 1.6M18.5 4.5l-1.6 1.6M18.5 11.5l-1.6-1.6"/>', 'Varinha mágica (W) · Shift soma'],
    '-',
    ['conta', '<path d="M14.5 4.5 19.5 9.5M17 7l-9.5 9.5L5 19l-1-1 2.5-2.5L16 6"/><path d="M15 3.5l5.5 5.5"/>', 'Conta-gotas (I ou Alt)'],
    ['caneta', '<path d="M4 20l1.5-5L15 5.5a2.1 2.1 0 0 1 3 3L8.5 18 4 20z"/><path d="M13.5 7l3.5 3.5"/>', 'Caneta (B)'],
    ['lapis', '<path d="M5 19l1-4L16.5 4.5l3 3L9 18l-4 1z"/><path d="M14.5 6.5l3 3M6 15l3 3"/><path d="M5 19l1.2-1.2"/>', 'Lápis (P)'],
    ['aero', '<path d="M6 14l7-7 4 4-7 7z"/><path d="M13 7l2-2 4 4-2 2"/><circle cx="5" cy="19" r=".6"/><circle cx="8" cy="20" r=".6"/><circle cx="4" cy="16.5" r=".6"/>', 'Aerógrafo (C)'],
    ['borracha', '<path d="M8.5 19H20M4.5 15.5l8-8a2 2 0 0 1 2.8 0l3 3a2 2 0 0 1 0 2.8L13 19H8.5l-4-3.5z"/><path d="M9 11l5 5"/>', 'Borracha (E)'],
    '-',
    ['balde', '<path d="M5 11l7-7 7 7-7 7z"/><path d="M5 11h14"/><path d="M20 15c0 1.5 1 2.5 1 3.5a1 1 0 0 1-2 0c0-1 1-2 1-3.5z"/>', 'Balde (Q)']];
  var NOMEF = {}; FERR.forEach(function (f) { if (f !== '-') NOMEF[f[0]] = f[2].replace(/ \(.*$/, ''); });
  var TECLA = { w: 'varinha', b: 'caneta', p: 'lapis', c: 'aero', e: 'borracha', q: 'balde', g: 'balde', i: 'conta', l: 'laco', m: 'ret', v: 'mover', k: 'mover', h: 'mao', z: 'zoom' };   // as letras do Clip Studio/Photoshop (G balde, K mover, Z lupa) e as antigas

  /* ícones em SVG (os caracteres ▶ ⏸ 👁 viravam emoji azul no Windows) */
  var IC = { play: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>', pausa: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>',
    olho: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>',
    fechado: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3 3.6M6.6 6.7C3.7 8.4 2 12 2 12s3.5 6 10 6a9.6 9.6 0 0 0 4.4-1"/></svg>',
    sobe: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>', desce: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>' };
  var simetria = false;
  function msg(t) { var e = $('msg'); e.textContent = t; e.style.display = 'block'; clearTimeout(msg.t); msg.t = setTimeout(function () { e.style.display = 'none'; }, 3200); }
  window.bancadaMsg = msg;
  var nid = function (p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };
  var chave = function (qi, cid) { return D.quadros[qi].id + '|' + cid; };
  var TEMP = {};
  function tempCv(k) { var c = TEMP[k]; if (!c || c.width !== D.w || c.height !== D.h) c = TEMP[k] = novoCv(); return c; }   // canvas de rascunho reaproveitado (prévia da borracha e do grão)
  function novoCv(w, h) { var c = document.createElement('canvas'); c.width = w || D.w; c.height = h || D.h; return c; }
  /* duração por camada (27/12, como no Clip Studio): numa faixa com "segurar o desenho" (cm.segura), um quadro sem
   * desenho mostra o último desenho daquela faixa, até o próximo desenho ou um "quadro vazio" (cm.paradas = ids).
   * Desenhar num quadro segurado mexe no desenho original (é o mesmo desenho que continua). */
  function qiDe(qi, cid) {
    if (!D.quadros[qi] || CEL.has(chave(qi, cid))) return qi;
    var cm = camada(cid); if (!cm || !cm.segura) return qi;
    var par = cm.paradas || [];
    for (var j = qi; j >= 0; j--) { if (CEL.has(chave(j, cid))) return j; if (par.indexOf(D.quadros[j].id) >= 0) return qi; }
    return qi;
  }
  function chaveDe(qi, cid) { return chave(qiDe(qi, cid), cid); }
  function celula(qi, cid, criar) { var c = CEL.get(chaveDe(qi, cid)); if (!c && criar) { c = novoCv(); CEL.set(chave(qi, cid), c); } return c || null; }
  function camada(cid) { return D.camadas.find(function (c) { return c.id === cid; }); }

  /* ---------- projeto ---------- */
  function novoProjeto(w, h, fps) {
    abaNova();
    D = { nome: '', w: w || 1280, h: h || 720, fps: fps || 12, fundo: '#ffffff', camadas: [{ id: nid('c'), nome: 'Desenho', vis: true, opac: 1 }], quadros: [{ id: nid('q'), dur: 1 }] };
    CEL = new Map(); SUJ = new Set(); TH = new Map(); U = []; RF = []; Q = 0; C = D.camadas[0].id;
    $('fps').value = D.fps; nomeTopo(); cabe(); tudo();
  }
  /* GIF → quadros da linha do tempo (27/12, pedido do Lucas: "abrir o gif e os quadros"): cada quadro do GIF vira um
   * quadro do projeto, na camada "GIF" (embaixo), com a camada "Desenho" por cima para desenhar em cima. O fps sai do
   * quadro mais curto do GIF e a duração de cada um é respeitada. Com mudanças não salvas, pergunta antes. */
  /* GIF vindo da Galeria (27/12): o Lucas quis as duas formas — (1) cada quadro do GIF vira um quadro do projeto
     (camada GIF), ou (2) o GIF fica de referência: no GIF ref (com a fileira de quadros) e "por baixo" do papel,
     andando junto com os seus quadros, e o projeto ganha quadros vazios no mesmo ritmo do GIF para você desenhar. */
  function escolheModoGif(nome) {
    return new Promise(function (ok) {
      var f = document.createElement('div'); f.className = 'modoGif';
      f.innerHTML = '<div class="mgCx"><b>Como estudar “' + String(nome).replace(/[<>&]/g, '') + '”?</b>' +
        /* (27/12) a opção "GIF de referência por baixo" saiu: o Lucas achou redundante com os quadros na linha do tempo */
        '<button data-m="quadros"><span>🎞️ Quadros na linha do tempo</span><small>Cada quadro do GIF vira um quadro do projeto, na camada “GIF”.</small></button>' +
        '<button data-m="" class="mgNao">Só abrir no GIF ref</button></div>';
      f.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b && e.target !== f) return; f.remove(); ok(b ? b.dataset.m || null : null); });
      document.body.appendChild(f);
    });
  }
  /* ---------- vídeo → GIF (27/12): recortar um trecho do episódio pela minutagem e achar as cenas com mais movimento ---------- */
  var VID = null;
  function seg2txt(s) { s = Math.max(0, +s || 0); var m = Math.floor(s / 60); return m + ':' + (s - m * 60).toFixed(2).padStart(5, '0'); }
  function txt2seg(t) { t = String(t || '').trim().replace(',', '.'); var p = t.split(':').map(Number); if (p.some(isNaN)) return NaN; return p.reduce(function (a, v) { return a * 60 + v; }, 0); }
  /* no Du-Du, separar o vídeo em quadros é com o app Quadros (que já faz isso: link ou arquivo → imagens); de lá, "Abrir no Eizou" */
  function videoParaQuadros() { if (A && A.abrirQuadros) A.abrirQuadros().then(function (r) { if (!r || !r.ok) janelaVideo(); else msg('No app Quadros: escolha o vídeo, separe, escolha os quadros (Shift+clique = trecho) e clique em "Abrir no Eizou".'); }); else janelaVideo(); }
  if (A && A.aoQuadros) A.aoQuadros(async function (d) {
    if (!d || !d.caminhos || !d.caminhos.length) return;
    msg('Lendo ' + d.caminhos.length + ' quadros…');
    var l = await A.lerRef(d.caminhos); if (!l || !l.length) { msg('Não consegui ler os quadros.'); return; }
    var como = await escolha('Abrir ' + l.length + ' quadros de “' + d.titulo + '” como…', ['Quadros na linha do tempo', 'Só no GIF ref', 'Cancelar']);
    if (como === 'Só no GIF ref') { await window.RefGif.abrir(l); window.RefGif.mostra(true); return; }
    if (como !== 'Quadros na linha do tempo') return;
    var bms = []; for (var i = 0; i < l.length; i++) bms.push(await createImageBitmap(new Blob([l[i].bytes])));
    var ms = 1000 / (d.fps || 24); quadrosDeBitmaps(d.titulo, bms, bms.map(function () { return ms; }), true);
  });
  function janelaVideo() {
    if (!A || !A.videoEscolher) { msg('Isso só funciona no programa.'); return; }
    var f = $('vidJan'); if (f) { f.hidden = false; return; }
    f = document.createElement('div'); f.id = 'vidJan'; f.className = 'cspFundo';
    f.innerHTML = '<div class="vidCx"><div class="vidTopo"><b>Vídeo → GIF</b><button id="vEsc">Escolher vídeo…</button><span id="vNome" class="mut">Nenhum vídeo</span><button id="vFecha" class="vX" title="Fechar">✕</button></div>' +
      '<div class="vidCorpo"><div class="vidEsq"><video id="vPlayer" controls preload="metadata"></video>' +
      '<div class="vidLin"><label>Começo <input id="vIni" value="0:00.00"></label><button id="vIniAqui" title="O ponto onde o vídeo está">Marcar aqui [</button>' +
      '<label>Fim <input id="vFim" value="0:03.00"></label><button id="vFimAqui">Marcar aqui ]</button><span id="vDur" class="mut"></span></div>' +
      '<div class="vidLin"><button id="vPrevia">Ver o trecho</button><label>FPS <select id="vFps"><option>8</option><option selected>12</option><option>24</option></select></label>' +
      '<label>Largura <select id="vLarg"><option>480</option><option selected>640</option><option>960</option></select></label>' +
      '<span class="esp"></span><button id="vRef" class="cspOk">Abrir no GIF ref</button><button id="vQuad">Quadros na linha do tempo</button></div>' +
      '<div class="mut vidDica">Até 30 s por trecho. Os GIFs dos episódios são para você estudar.</div></div>' +
      '<div class="vidDir"><button id="vCenas">Achar as cenas com mais movimento</button><div id="vAnda" hidden><div class="vBarra"><i></i></div><button id="vParar">Parar</button></div><div id="vLista" class="mut">Escolha um vídeo e clique acima: o Eizou separa os cortes de cena e mostra primeiro onde tem mais animação (lutas, corridas…).</div></div></div></div>';
    document.body.appendChild(f);
    var pl = $('vPlayer');
    pl.onerror = function () { if (VID) msg('Esse formato (ex.: MKV com HEVC) não toca aqui dentro, mas recortar funciona: use a minutagem ou as cenas.'); };
    f.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); $('vFecha').click(); } });
    var dur = function () { var a = txt2seg($('vIni').value), b = txt2seg($('vFim').value); $('vDur').textContent = isNaN(a) || isNaN(b) ? 'minutagem inválida' : (b - a > 30 ? 'passa de 30 s: vou cortar em 30' : (b - a).toFixed(1) + ' s'); };
    $('vIni').oninput = dur; $('vFim').oninput = dur;
    $('vFecha').onclick = function () { pl.pause(); f.hidden = true; };
    $('vEsc').onclick = async function () { var r = await A.videoEscolher(); if (!r) return; VID = r; $('vNome').textContent = r.nome + (r.dur ? ' · ' + seg2txt(r.dur) : ''); pl.src = r.url; $('vIni').value = seg2txt(0); $('vFim').value = seg2txt(Math.min(3, r.dur || 3)); dur(); $('vLista').textContent = 'Clique acima para achar as cenas.'; };
    $('vIniAqui').onclick = function () { $('vIni').value = seg2txt(pl.currentTime); if (txt2seg($('vFim').value) <= pl.currentTime) $('vFim').value = seg2txt(pl.currentTime + 2); dur(); };
    $('vFimAqui').onclick = function () { $('vFim').value = seg2txt(pl.currentTime); dur(); };
    var prevT = 0;
    $('vPrevia').onclick = function () { var a = txt2seg($('vIni').value), b = txt2seg($('vFim').value); if (!(b > a)) return; pl.currentTime = a; pl.play(); clearInterval(prevT); prevT = setInterval(function () { if (pl.paused) { clearInterval(prevT); return; } if (pl.currentTime >= b) pl.currentTime = a; }, 50); };
    var recorta = async function (como) {
      if (!VID) { msg('Escolha um vídeo primeiro.'); return; }
      var a = txt2seg($('vIni').value), b = txt2seg($('vFim').value); if (!(b > a)) { msg('O fim tem que vir depois do começo.'); return; }
      msg('Recortando…'); pl.pause();
      var r = await A.recortar(VID.caminho, a, b, +$('vFps').value, +$('vLarg').value);
      if (!r || !r.ok) { msg((r && r.msg) || 'Não consegui recortar.'); return; }
      f.hidden = true;
      if (como === 'ref') { await window.RefGif.abrir([{ nome: r.nome, bytes: r.bytes }]); window.RefGif.mostra(true); msg('Trecho aberto no GIF ref (' + r.nome + ').'); }
      else gifParaQuadros(r.nome, r.bytes);
    };
    $('vRef').onclick = function () { recorta('ref'); }; $('vQuad').onclick = function () { recorta('quadros'); };
    if (A.aoCenasAndar) A.aoCenasAndar(function (p) { var i = document.querySelector('#vAnda .vBarra i'); if (i) i.style.width = Math.round(p * 100) + '%'; });
    $('vParar').onclick = function () { A.cenasParar(); };
    $('vCenas').onclick = async function () {
      if (!VID) { msg('Escolha um vídeo primeiro.'); return; }
      $('vAnda').hidden = false; $('vCenas').disabled = true; $('vLista').textContent = 'Assistindo o vídeo bem rápido… (num episódio leva uns minutos)';
      var r = await A.cenas(VID.caminho);
      $('vAnda').hidden = true; $('vCenas').disabled = false;
      var box = $('vLista'); box.textContent = '';
      if (!r || !r.ok) { box.textContent = (r && r.msg) || 'Não consegui analisar.'; return; }
      if (!r.cenas.length) { box.textContent = 'Não achei cenas com movimento.'; return; }
      var mx = Math.max.apply(null, r.cenas.map(function (c) { return c.mov; })) || 1;
      var cab = document.createElement('div'); cab.className = 'mut'; cab.textContent = r.cortes + ' cortes de cena · as ' + r.cenas.length + ' com mais movimento:'; box.appendChild(cab);
      r.cenas.forEach(function (c) {
        var it = document.createElement('button'); it.className = 'vCena'; it.title = 'Usar este trecho';
        if (c.mini) { var im = document.createElement('img'); im.src = c.mini; im.alt = ''; it.appendChild(im); }
        var tx2 = document.createElement('div'); tx2.innerHTML = '<b></b><div class="vMov"><i></i></div>'; tx2.querySelector('b').textContent = seg2txt(c.ini) + ' – ' + seg2txt(c.fim); tx2.querySelector('i').style.width = Math.round(c.mov / mx * 100) + '%'; it.appendChild(tx2);
        it.onclick = function () { $('vIni').value = seg2txt(c.ini); $('vFim').value = seg2txt(c.fim); dur(); pl.currentTime = c.ini; [].forEach.call(box.querySelectorAll('.vCena.on'), function (x) { x.classList.remove('on'); }); it.classList.add('on'); };
        box.appendChild(it);
      });
    };
  }
  async function abrirGifComo(nome, bytes) {
    var m = await escolheModoGif(nome);
    if (m === 'quadros') return gifParaQuadros(nome, bytes);
    if (m !== 'ref') return;
    var inf = window.RefGif && window.RefGif.info(); if (!inf) return;
    var vazio = D.quadros.length === 1 && !CEL.size;
    {   // abre numa aba nova (o projeto atual continua aberto na aba dele)
      var fBruto = 1000 / Math.min.apply(null, inf.durs), fps = [6, 8, 10, 12, 15, 24, 25, 30].reduce(function (a, f) { return Math.abs(f - fBruto) < Math.abs(a - fBruto) ? f : a; }, 12);
      novoProjeto(inf.w, inf.h, fps); D.nome = String(nome || '').replace(/\.gif$/i, '').slice(0, 60);
      D.quadros = inf.durs.map(function (d) { return { id: nid('q'), dur: Math.max(1, Math.round(d * fps / 1000)) }; });
      Q = 0; TH.clear(); nomeTopo(); cabe(); tudo(); setTimeout(function () { cabe(); desenha(); }, 120);
    }
    $('gifBaixo').checked = true; desenha();
    msg('GIF por baixo ligado: desenhe por cima. A força fica no controle ao lado de "GIF por baixo".');
  }
  async function gifParaQuadros(nome, bytes) {
    try {
      if (typeof ImageDecoder === 'undefined') { msg('Este Chromium não abre GIF em quadros.'); return; }
      var vazio = D.quadros.length === 1 && !CEL.size;
      var dec = new ImageDecoder({ data: bytes, type: 'image/gif' }); await dec.tracks.ready;
      var n = Math.min(dec.tracks.selectedTrack.frameCount, 3000), bms = [], durs = [];   // até 2 min a 24 fps
      var passo = await passoQuadros(nome, n); if (!passo) { dec.close(); return; }
      if (n > 200) msg('Lendo ' + n + ' quadros…');
      for (var i = 0; i < n; i++) {
        var r = await dec.decode({ frameIndex: i }), du = Math.max(20, (r.image.duration || 100000) / 1000);
        if (i % passo === 0) { bms.push(await createImageBitmap(r.image)); durs.push(du); } else durs[durs.length - 1] += du;   // pulado: o tempo dele vai para o anterior
        r.image.close();
      }
      dec.close();
      if (!bms.length) { msg('Esse GIF não tem quadros.'); return; }
      quadrosDeBitmaps(nome, bms, durs, true);
    } catch (e) { console.warn('[bancada] gif em quadros:', e && e.message); msg('Não consegui abrir esse GIF em quadros.'); }
  }
  /* bitmaps (+ durações em ms) → projeto novo, numa aba: camada GIF clarinha embaixo e Desenho por cima. fecha=true libera os bitmaps. */
  function quadrosDeBitmaps(nome, bms, durs, fecha, extra) {
    /* (27/12, pedido do Lucas: "tudo que eu faço com o gif cria um arquivo novo") com um projeto já em uso, os quadros
     * entram NESTE projeto, numa camada "GIF" (refeita se já existir), encaixados no papel; só um projeto em branco é
     * trocado pelo tamanho e ritmo do GIF. */
    /* (28/12, pedido do Lucas: "abrir no projeto que eu tô mesmo") agora SEMPRE entra no projeto aberto, no tamanho
     * dele, encaixado no papel; um projeto em branco só pega o ritmo (fps) do GIF, para os quadros não esticarem. */
    if (virgem()) {
      var fBruto = 1000 / Math.min.apply(null, durs), fps = [6, 8, 10, 12, 15, 24, 25, 30].reduce(function (a, f) { return Math.abs(f - fBruto) < Math.abs(a - fBruto) ? f : a; }, 12);   // o fps padrão mais perto (80 ms → 12)
      if (extra && extra.fps) fps = extra.fps;
      D.fps = fps; if ($('fps')) $('fps').value = fps;
      if (D.camadas[0]) D.camadas[0].nome = 'Desenho';
    }
    gifNoProjeto(nome, bms, durs, fecha, extra);
  }
  /* muitos quadros (cena longa, 28/12) pesam: cada quadro vira uma camada do tamanho do papel. Acima de ~1,2 GB,
   * pergunta antes de abrir: pular quadros (1 a cada N), abrir todos ou deixar só no GIF ref. Devolve N, ou 0. */
  async function passoQuadros(nome, total) {
    var mb = Math.round(total * D.w * D.h * 4 / 1048576);
    if (mb < 1200) return 1;
    var n = Math.ceil(mb / 1200), um = '1 a cada ' + n + ' (~' + Math.round(mb / n) + ' MB)';
    var r = await escolha('“' + String(nome || 'GIF').replace(/\.gif$/i, '') + '” tem ' + total + ' quadros: no papel de ' + D.w + '×' + D.h + ' isso dá ~' + mb + ' MB de memória.', [um, 'Todos mesmo assim', 'Só no GIF ref']);
    if (r === um) return n;
    if (r === 'Todos mesmo assim') return 1;
    if (r === 'Só no GIF ref' && window.RefGif) window.RefGif.mostra(true);
    return 0;
  }
  function gifNoProjeto(nome, bms, durs, fecha, extra) {
    soltaFlut(); guardaEst();
    var nomeC = (extra && extra.camada) || 'GIF';   // (28/12) o esqueleto do "Rastrear o corpo" vai numa camada "Corpo" à parte
    var cG = D.camadas.find(function (c) { return c.nome === nomeC; });
    if (cG) D.quadros.forEach(function (q) { var k = q.id + '|' + cG.id; if (CEL.has(k)) { CEL.delete(k); SUJ.add(k); } });
    else { cG = { id: nid('c'), nome: nomeC, vis: true, opac: extra && extra.opac != null ? extra.opac : 0.45 }; D.camadas.unshift(cG); }
    while (D.quadros.length < bms.length) { var k0 = D.quadros.length; D.quadros.push({ id: nid('q'), dur: Math.max(1, Math.round((durs[k0] || 83) * D.fps / 1000)) }); }
    var s = Math.min(D.w / bms[0].width, D.h / bms[0].height), w = bms[0].width * s, h = bms[0].height * s, x = (D.w - w) / 2, y = (D.h - h) / 2;
    bms.forEach(function (b, k) { var q = D.quadros[k], c = novoCv(); c.getContext('2d').drawImage(b, x, y, w, h); CEL.set(q.id + '|' + cG.id, c); SUJ.add(q.id + '|' + cG.id); if (fecha) b.close(); });
    if (C === cG.id) { var cd = D.camadas.find(function (c) { return c.id !== cG.id; }); if (cd) C = cd.id; }
    Q = 0; TH.clear(); nomeTopo(); tudo();
    msg((extra && extra.msg) || (bms.length + ' quadros de “' + String(nome || 'GIF').replace(/\.gif$/i, '') + '” na camada GIF deste projeto (Ctrl+Z desfaz).'));
  }
  window.bancadaQuadrosDe = function (nome, bms, durs, extra) { quadrosDeBitmaps(nome, bms, durs, false, extra); };
  function nomeTopo() { document.title = (D.nome || 'Sem nome') + ' (' + D.w + ' × ' + D.h + ') — Eizou'; abasDesenha(); }
  /* ---------- vários projetos abertos em abas (como no Clip Studio) ---------- */
  var DOCS = [], DI = 0;
  function fotoDoc() { return { D: D, CEL: CEL, SUJ: SUJ, TH: TH, THC: THC, Q: Q, C: C, V: Object.assign({}, V), U: U, RF: RF, TRECHO: TRECHO, MESA: MESA }; }
  function poeDoc(o) { D = o.D; CEL = o.CEL; SUJ = o.SUJ; TH = o.TH; THC = o.THC || new Map(); Q = o.Q; C = o.C; Object.assign(V, o.V); U = o.U; RF = o.RF; TRECHO = o.TRECHO || null; MESA = o.MESA || null; }
  function escolha(texto, botoes) {
    return new Promise(function (ok) {
      var f = document.createElement('div'); f.className = 'cspFundo'; var j = document.createElement('div'); j.className = 'cspJan'; j.style.width = 'min(420px,92vw)'; f.appendChild(j);
      var p = document.createElement('p'); p.style.margin = '0 0 12px'; p.textContent = texto; j.appendChild(p);
      var bs = document.createElement('div'); bs.className = 'cspBot'; bs.style.justifyContent = 'flex-end'; j.appendChild(bs);
      var fim = function (v) { f.remove(); document.removeEventListener('keydown', tc, true); ok(v); };
      var tc = function (e) { if (e.key === 'Escape') { e.stopPropagation(); fim(null); } };
      botoes.forEach(function (t, i) { var b = document.createElement('button'); b.textContent = t; if (i === 0) b.className = 'cspOk'; b.onclick = function () { fim(t); }; bs.appendChild(b); });
      document.addEventListener('keydown', tc, true); document.body.appendChild(f); bs.firstChild.focus();
    });
  }
  function virgem() { return !D || (!D.nome && !SUJ.size && !CEL.size && D.quadros.length === 1); }
  var forcaAba = false;
  function abaNova() {   // guarda o projeto atual na aba dele e abre uma aba vazia (a não ser que a atual ainda esteja em branco; o + e o Novo sempre abrem)
    if (!D) { DOCS = [null]; DI = 0; return; }
    if (virgem() && !forcaAba) return;
    forcaAba = false;
    soltaFlut(); sel = null; DOCS[DI] = fotoDoc(); DOCS.push(null); DI = DOCS.length - 1; THC = new Map(); TRECHO = null; MESA = null;
  }
  function trocaDoc(i) {
    if (i === DI || !DOCS[i]) return; if (tocando) para(); soltaFlut(); sel = null;
    DOCS[DI] = fotoDoc(); DI = i; poeDoc(DOCS[i]); DOCS[i] = null;
    $('fps').value = D.fps; nomeTopo(); camadas(); tira(); redimensiona(); desenha();
  }
  async function fechaDoc(i) {
    if (i !== DI) trocaDoc(i);
    if (SUJ.size) { var v = await escolha('“' + (D.nome || 'Sem nome') + '” tem mudanças não salvas.', ['Salvar', 'Não salvar', 'Cancelar']); if (v === 'Cancelar' || v == null) return; if (v === 'Salvar' && !(await salvar())) return; }
    DOCS.splice(DI, 1);
    if (!DOCS.length) { D = null; DOCS = []; novoProjeto(1280, 720, 12); return; }
    DI = Math.min(DI, DOCS.length - 1); poeDoc(DOCS[DI]); DOCS[DI] = null;
    $('fps').value = D.fps; nomeTopo(); camadas(); tira(); redimensiona(); desenha();
  }
  function abasDesenha() {
    var box = $('abas'); if (!box) return; box.textContent = '';
    DOCS.forEach(function (o, i) {
      var d = i === DI ? D : o.D, suj = i === DI ? SUJ.size : o.SUJ.size; if (!d) return;
      var a = document.createElement('div'); a.className = 'aba' + (i === DI ? ' on' : ''); a.title = (d.pasta || d.nome || 'Sem nome');
      var im = document.createElement('img'); im.src = '../dock/bancada.svg'; im.alt = ''; im.width = 16; im.height = 16; a.appendChild(im);
      var nm = document.createElement('span'); nm.className = 'abaNome'; nm.textContent = (d.nome || 'Sem nome') + (suj ? ' •' : ''); a.appendChild(nm);
      if (i === DI) { nm.id = 'nomeProj'; nm.title = 'Nome do projeto (clique para salvar com outro nome)'; nm.onclick = function (e) { e.stopPropagation(); salvar(true); }; var inf = document.createElement('small'); inf.id = 'nomeInfo'; inf.textContent = '(' + d.w + ' × ' + d.h + ' px · ' + d.fps + ' fps)'; a.appendChild(inf); }
      var x = document.createElement('button'); x.className = 'abaX'; x.title = 'Fechar (Ctrl+W)'; x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      x.onclick = function (e) { e.stopPropagation(); fechaDoc(i); }; a.appendChild(x);
      a.onclick = function () { trocaDoc(i); };
      a.onauxclick = function (e) { if (e.button === 1) fechaDoc(i); };
      box.appendChild(a);
    });
    var mais = document.createElement('button'); mais.className = 'abaMais'; mais.title = 'Projeto novo (Ctrl+N)'; mais.textContent = '+'; mais.onclick = function () { $('bNovo').click(); }; box.appendChild(mais);
  }
  /* recentes (Arquivo › Recentes): os 10 últimos salvos/abertos */
  function recentes() { try { return JSON.parse(localStorage.getItem('eizou.recentes') || '[]'); } catch (e) { return []; /* esperado: sem localStorage */ } }
  function lembraRecente() {
    if (!D || !D.nome) return;
    var L = recentes().filter(function (r) { return !(r.nome === D.nome && (r.pasta || '') === (D.pasta || '')); });
    L.unshift({ nome: D.nome, pasta: D.pasta || '', quando: Date.now() });
    try { localStorage.setItem('eizou.recentes', JSON.stringify(L.slice(0, 10))); } catch (e) { /* esperado: sem localStorage */ }
    menuRecentes();
  }
  function menuRecentes() {
    var box = $('recentes'); if (!box) return; box.textContent = '';
    var L = recentes(); if (!L.length) { var v = document.createElement('div'); v.className = 'recVazio'; v.textContent = 'Nenhum recente ainda'; box.appendChild(v); return; }
    L.forEach(function (r, i) { var b = document.createElement('button'); b.textContent = (i + 1) + '  ' + r.nome; b.title = r.pasta || ('Documentos\\Bancada Du-Du\\Projetos\\' + r.nome); b.onclick = function () { fechaMenus(); abrir(r.nome, r.pasta || ''); }; box.appendChild(b); });
  }
  async function abrirDeFora() {
    if (!A || !A.escolherAbrir) return;
    var r = await A.escolherAbrir(); if (!r) return; if (!r.ok) { msg(r.msg); return; }
    var j = DOCS.findIndex(function (o, i) { var d = i === DI ? D : o && o.D; return d && d.pasta && d.pasta === r.pasta; });
    if (j >= 0) { trocaDoc(j); return; }
    await carrega(r, true);
  }
  function sujo(k) { SUJ.add(k); var c = CEL.get(k); if (c) c._v = (c._v || 0) + 1; nomeTopo(); }   // _v: a linha do tempo por camada sabe que a miniatura mudou

  /* ---------- desfazer ---------- */
  function guardaPix(qi, cid) {
    var k = chaveDe(qi, cid), c = CEL.get(k);
    U.push({ t: 'pix', k: k, antes: c ? c.getContext('2d').getImageData(0, 0, D.w, D.h) : null });
    if (U.length > 60) U.shift(); RF = [];
  }
  function fotoEst() { return { camadas: JSON.parse(JSON.stringify(D.camadas)), quadros: JSON.parse(JSON.stringify(D.quadros)), cel: new Map(CEL), q: Q, c: C }; }
  function guardaEst() { U.push({ t: 'est', antes: fotoEst() }); if (U.length > 60) U.shift(); RF = []; }
  function aplica(e, para) {
    if (e.t === 'pix') {
      var c = CEL.get(e.k), agora = c ? c.getContext('2d').getImageData(0, 0, D.w, D.h) : null;
      para.push({ t: 'pix', k: e.k, antes: agora });
      if (!e.antes) CEL.delete(e.k); else { if (!c) { c = novoCv(); CEL.set(e.k, c); } c.getContext('2d').putImageData(e.antes, 0, 0); }
      sujo(e.k);
    } else {
      para.push({ t: 'est', antes: fotoEst() });
      D.camadas = e.antes.camadas; D.quadros = e.antes.quadros; CEL = e.antes.cel; Q = Math.min(e.antes.q, D.quadros.length - 1); C = camada(e.antes.c) ? e.antes.c : D.camadas[0].id;
      D.quadros.forEach(function (q) { D.camadas.forEach(function (cm) { sujo(q.id + '|' + cm.id); }); });
    }
    TH.clear(); tudo();
  }
  function desfaz() { var e = U.pop(); if (!e) return msg('Nada para desfazer.'); aplica(e, RF); }
  function refaz() { var e = RF.pop(); if (!e) return msg('Nada para refazer.'); aplica(e, U); }

  /* ---------- vista ---------- */
  var DPR = 1;
  function redimensiona() { DPR = window.devicePixelRatio || 1; var r = $('area').getBoundingClientRect(); tela.width = Math.max(1, r.width * DPR); tela.height = Math.max(1, r.height * DPR); desenha(); }
  window.bancadaRedimensiona = redimensiona;
  function matriz() { var m = new DOMMatrix(); m.translateSelf(tela.width / 2 + V.x * DPR, tela.height / 2 + V.y * DPR); m.rotateSelf(V.rot); m.scaleSelf(V.z * DPR * (V.flip ? -1 : 1), V.z * DPR); m.translateSelf(-D.w / 2, -D.h / 2); return m; }
  /* 30/12: a mesma matriz do desenho vira papel ↔ tela em pixels da janela. Os módulos de extras/ leem isto a cada
   * quadro e a cada ponteiro; zoom, arrasto, giro e espelho acompanham sem conta paralela nem atraso. */
  function vistaRaw() {
    var r = tela.getBoundingClientRect(), m = matriz(), d = DPR || 1;
    return { fonte: 'eizou', area: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
      a: m.a / d, b: m.b / d, c: m.c / d, d: m.d / d, e: m.e / d + r.left, f: m.f / d + r.top,
      escala: V.z, rot: V.rot, flip: !!V.flip, dpr: d, papel: D ? { w: D.w, h: D.h } : null };
  }
  function noPapel(ev) {
    var v = vistaRaw(), dx = ev.clientX - v.e, dy = ev.clientY - v.f, det = v.a * v.d - v.b * v.c;
    return { x: (v.d * dx - v.c * dy) / det, y: (-v.b * dx + v.a * dy) / det };
  }
  function cabe() { var r = $('area').getBoundingClientRect(); V.z = Math.min((r.width - 40) / D.w, (r.height - 40) / D.h) || 1; V.x = 0; V.y = 0; V.rot = 0; desenha(); }
  /* zoom em volta de um ponto (px a partir do centro da tela; sem ponto, o centro): o ponto debaixo do mouse fica parado,
   * como no Clip Studio/Krita/Photoshop. Os degraus da lupa e do Ctrl +/- seguem a lista dos programas de desenho. */
  var DEGRAUS = [0.05, 0.0625, 0.083, 0.125, 0.167, 0.25, 0.333, 0.5, 0.667, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];
  function zoomEm(f, cx, cy) {
    var z = Math.max(0.05, Math.min(32, V.z * f)); f = z / V.z; cx = cx || 0; cy = cy || 0;
    V.x = cx - (cx - V.x) * f; V.y = cy - (cy - V.y) * f; V.z = z; desenha();
  }
  function zoomDegrau(dir, cx, cy) {
    var alvo = dir > 0 ? DEGRAUS.find(function (d) { return d > V.z * 1.01; }) : DEGRAUS.slice().reverse().find(function (d) { return d < V.z / 1.01; });
    zoomEm((alvo || V.z) / V.z, cx, cy);
  }
  function zoom100() { zoomEm(1 / V.z); }
  function relCentro(ev) { var r = tela.getBoundingClientRect(); return { x: ev.clientX - r.left - r.width / 2, y: ev.clientY - r.top - r.height / 2 }; }
  function mudaTam(dir, quanto) {
    var t = tam(), d = quanto != null ? quanto : Math.max(1, Math.round(t * 0.15)) * dir;
    $('tam').value = Math.max(1, Math.min(200, Math.round(t + d))); $('tam').oninput(); mostraPincel(); }
  /* círculo do pincel debaixo do mouse (como nos programas de desenho): mostra o tamanho de verdade no zoom atual */
  var MOUSE = { on: false, x: 0, y: 0 }, pincelAte = 0;
  function mostraPincel() { pincelAte = Date.now() + 900; desenha(); setTimeout(desenha, 950); }
  function larguraPincel() { return tam(); }
  function desenhaPincel() {
    var temPincel = /^(caneta|lapis|aero|borracha)$/.test(ferr);
    if (!temPincel || (!MOUSE.on && Date.now() > pincelAte) || espaco || (arr && arr.tipo === 'tela')) return;
    var r = Math.max(1.5, larguraPincel() / 2 * V.z * DPR), x = MOUSE.on ? MOUSE.x * DPR : tela.width / 2, y = MOUSE.on ? MOUSE.y * DPR : tela.height / 2;
    if (arr && arr.tipo === 'tamanho') { x = arr.sx * DPR; y = arr.sy * DPR; }
    tx.setTransform(1, 0, 0, 1, 0, 0); tx.lineWidth = 1;
    tx.beginPath(); tx.arc(x, y, r, 0, Math.PI * 2); tx.strokeStyle = 'rgba(255,255,255,.9)'; tx.stroke();
    tx.beginPath(); tx.arc(x, y, r + 1, 0, Math.PI * 2); tx.strokeStyle = 'rgba(0,0,0,.65)'; tx.stroke();
    if (modoCursor() === 'ponto' && r > 4) { tx.fillStyle = 'rgba(0,0,0,.75)'; tx.fillRect(x - 0.5 * DPR, y - 0.5 * DPR, DPR, DPR); }   // pontinho fino no meio (como no Clip Studio)
    if (arr && arr.tipo === 'tamanho') { tx.font = (12 * DPR) + 'px Segoe UI, sans-serif'; tx.fillStyle = '#000'; tx.fillText(tam() + ' px', x + r + 6, y + 4); }
  }

  /* ---------- desenhar a tela ---------- */
  var tmpA = null, tmpB = null;
  function compoe(qi, destino, comFundo) {
    var g = destino.getContext('2d'); g.clearRect(0, 0, destino.width, destino.height);
    var s = destino.width / D.w;
    if (comFundo) { g.fillStyle = D.fundo; g.fillRect(0, 0, destino.width, destino.height); }
    for (var i = 0; i < D.camadas.length; i++) { var cm = D.camadas[i]; if (!cm.vis) continue; var c = celula(qi, cm.id); if (!c) continue;
      g.globalAlpha = cm.opac; if (s === 1) g.drawImage(c, 0, 0); else g.drawImage(c, 0, 0, destino.width, destino.height); }
    g.globalAlpha = 1; return destino;
  }
  /* cor da camada (como o Ctrl+B do Clip Studio): tudo vira tons de uma cor só — o escuro vira azul ou vermelho, o branco
   * continua branco (cinza → tela com a cor). Só na tela, não na exportação. */
  var TINTA = { azul: '#2f6bff', vermelho: '#ff3b30' }, TINTA_ORDEM = ['', 'azul', 'vermelho'];
  function comTinta(c, nome) {
    var cor = TINTA[nome]; if (!cor) return c;
    var t = tempCv('tinta'), g = t.getContext('2d');
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, D.w, D.h); g.filter = 'grayscale(1)'; g.drawImage(c, 0, 0); g.filter = 'none';
    g.globalCompositeOperation = 'screen'; g.fillStyle = cor; g.fillRect(0, 0, D.w, D.h);
    g.globalCompositeOperation = 'destination-in'; g.drawImage(c, 0, 0);
    g.globalCompositeOperation = 'source-over'; return t;
  }
  function tingido(qi, cor) {
    if (!tmpA || tmpA.width !== D.w || tmpA.height !== D.h) { tmpA = novoCv(); tmpB = novoCv(); }
    compoe(qi, tmpA, false); var g = tmpA.getContext('2d'); g.globalCompositeOperation = 'source-in'; g.fillStyle = cor; g.fillRect(0, 0, D.w, D.h); g.globalCompositeOperation = 'source-over';
    return tmpA;
  }
  /* ---------- cebola, mesa de luz, decalcar e folhear (27/12, estudando OpenToonz/Tahoma2D/Pencil2D) ---------- */
  var CORES_CEB = { rv: ['#e0303a', '#21a84a'], al: ['#2f6fdb', '#e8871e'], cz: ['#6b6b6b', '#6b6b6b'], real: [null, null] };
  var MESA = null, DEC = { '-1': { x: 0, y: 0, r: 0 }, '1': { x: 0, y: 0, r: 0 } }, decEdita = false, FOLHA = null;
  function folhearComeca() {
    if (FOLHA || !D || D.quadros.length < 2) return;
    soltaFlut(); var base = Q, seq = [], n = Math.max(1, +$('cebN').value);
    for (var i = Math.max(0, base - n); i <= Math.min(D.quadros.length - 1, base + n); i++) seq.push(i);
    var k = 0, dir = 1;
    FOLHA = { base: base, t: setInterval(function () { Q = seq[k]; desenha(); k += dir; if (k >= seq.length || k < 0) { dir = -dir; k += dir * 2; } }, Math.max(40, 1000 / D.fps)) };
    $('folhear').classList.add('on');
  }
  function folhearPara() { if (!FOLHA) return; clearInterval(FOLHA.t); Q = FOLHA.base; FOLHA = null; $('folhear').classList.remove('on'); desenha(); tira(); }
  var pedido = 0;
  function desenha() { if (pedido) return; pedido = requestAnimationFrame(function () { pedido = 0; desenhaJa(); }); }
  function desenhaJa() {
    if (!D) return;
    tx.setTransform(1, 0, 0, 1, 0, 0); tx.clearRect(0, 0, tela.width, tela.height);
    var m = matriz(); tx.setTransform(m);
    tx.shadowColor = 'rgba(0,0,0,.35)'; tx.shadowBlur = 18; tx.fillStyle = D.fundo; tx.fillRect(0, 0, D.w, D.h); tx.shadowBlur = 0; tx.shadowColor = 'transparent';
    /* mesa de luz: um quadro fixo no fundo de todos (em azul clarinho) */
    var mi = MESA ? D.quadros.findIndex(function (q) { return q.id === MESA; }) : -1;
    if (mi >= 0 && mi !== Q && !tocando) { tx.globalAlpha = 0.28; tx.drawImage(tingido(mi, '#3a7bd5'), 0, 0); tx.globalAlpha = 1; }
    /* GIF por baixo (27/12): o quadro do GIF ref no mesmo instante do quadro atual, clarinho, encaixado no papel */
    if ($('gifBaixo').checked && window.RefGif && window.RefGif.tem()) {
      var tq = 0; for (var qi = 0; qi < Q; qi++) tq += D.quadros[qi].dur || 1;
      var gb = window.RefGif.quadroNoTempo(tq / (D.fps || 12));
      if (gb) { var es = Math.min(D.w / gb.width, D.h / gb.height), gw = gb.width * es, gh = gb.height * es; tx.globalAlpha = (+$('gifBaixoOp').value || 40) / 100; tx.drawImage(gb, (D.w - gw) / 2, (D.h - gh) / 2, gw, gh); tx.globalAlpha = 1; }
    }
    /* cebola: quantos vizinhos, força e cor à escolha; com "Decalcar", o anterior/próximo podem estar movidos e girados */
    if ($('cebola').checked && !tocando && !FOLHA) {
      var n = +$('cebN').value, forca = +$('cebOp').value / 100, cores = CORES_CEB[$('cebCor').value] || CORES_CEB.rv;
      for (var k = n; k >= 1; k--) {
        var a = forca * (1 - (k - 1) / (n + 1));
        [[-k, cores[0]], [k, cores[1]]].forEach(function (par) {
          var qi = window.EizouAnim ? window.EizouAnim.vizinho(Q, par[0]) : Q + par[0]; if (qi < 0 || qi >= D.quadros.length || qi === mi || qi === Q) return;   // só chaves: animacao.js
          var img = par[1] ? tingido(qi, par[1]) : compoe(qi, tempCv(3), false), off = $('decalca').checked && Math.abs(par[0]) === 1 ? DEC[par[0]] : null;
          tx.globalAlpha = a;
          if (off) { tx.save(); tx.translate(D.w / 2 + off.x, D.h / 2 + off.y); tx.rotate(off.r); tx.drawImage(img, -D.w / 2, -D.h / 2); tx.restore(); }
          else tx.drawImage(img, 0, 0);
        });
      }
      tx.globalAlpha = 1;
    }
    for (var i = 0; i < D.camadas.length; i++) {
      var cm = D.camadas[i]; if (!cm.vis) continue;
      var c = celula(Q, cm.id);
      tx.globalAlpha = cm.opac;
      if (cm.id === C && traco && traco.borracha && c) { var tmp = tempCv(1); var tg = tmp.getContext('2d'); tg.clearRect(0, 0, D.w, D.h); tg.drawImage(c, 0, 0); tg.globalAlpha = traco.opac; tg.globalCompositeOperation = 'destination-out'; tg.drawImage(traco.buf, 0, 0); tg.globalCompositeOperation = 'source-over'; tg.globalAlpha = 1; tx.drawImage(tmp, 0, 0); }
      else if (c) tx.drawImage(cm.tinta ? comTinta(c, cm.tinta) : c, 0, 0);
      if (cm.id === C && traco && !traco.borracha) {
        var bb = traco.buf;
        if (traco.pin.grao) { var t2 = tempCv(2); var t2g = t2.getContext('2d'); t2g.clearRect(0, 0, D.w, D.h); t2g.drawImage(traco.buf, 0, 0); bb = window.Pinceis.aplicaGrao(t2, traco.pin.grao); }
        tx.globalAlpha = cm.opac * traco.opac; tx.drawImage(bb, 0, 0);
      }
      if (cm.id === C && flut) { tx.globalAlpha = cm.opac; tx.drawImage(flut.cv, flut.x, flut.y, flut.cv.width * flut.s, flut.cv.height * flut.s); }
    }
    tx.globalAlpha = 1;
    /* seleção */
    if (sel || laco) {
      tx.save(); tx.lineWidth = 1.5 / V.z; tx.setLineDash([6 / V.z, 4 / V.z]); tx.lineDashOffset = -(Date.now() / 60 % 20) / V.z; tx.strokeStyle = '#000';
      var p = laco ? caminhoLaco(laco) : (flut ? retPath(flut.x, flut.y, flut.cv.width * flut.s, flut.cv.height * flut.s) : (sel.borda || sel.path));
      tx.stroke(p); tx.strokeStyle = '#fff'; tx.lineDashOffset += 5 / V.z; tx.stroke(p); tx.restore();
      if (flut) { tx.fillStyle = '#ff7a59'; var hx = flut.x + flut.cv.width * flut.s, hy = flut.y + flut.cv.height * flut.s, hs = 9 / V.z; tx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs); }
      if (!tocando) desenha();   // formigas andando
    }
    if (PN) desenhaPN();
    if (simetria) { tx.save(); tx.lineWidth = 1.5 / V.z; tx.setLineDash([8 / V.z, 6 / V.z]); tx.strokeStyle = 'rgba(60,130,230,.75)'; tx.beginPath(); tx.moveTo(D.w / 2, 0); tx.lineTo(D.w / 2, D.h); tx.stroke(); tx.restore(); }
    if (window.EizouExtras) window.EizouExtras.desenha(tx, V.z, tocando);   // módulos de extras/ (câmera, guias, perspectiva): só desenham por cima, em coordenadas do papel
    desenhaPincel();
    $('info').textContent = Math.round(V.z * 100) + '%' + (V.rot ? ' · ' + Math.round(V.rot) + '°' : '') + (V.flip ? ' · espelhado' : '');
  }
  function retPath(x, y, w, h) { var p = new Path2D(); p.rect(x, y, w, h); return p; }
  function caminhoLaco(pts) { var p = new Path2D(); if (!pts.length) return p; p.moveTo(pts[0].x, pts[0].y); for (var i = 1; i < pts.length; i++) p.lineTo(pts[i].x, pts[i].y); p.closePath(); return p; }

  /* ---------- pincéis ---------- */
  var traco = null, laco = null, sel = null, flut = null, arr = null, espaco = false;
  function cor1() { return $('cor1').value; }
  function tam() { return +$('tam').value; }
  function pressao(ev) { return $('pressao').checked && ev.pointerType === 'pen' ? Math.max(0.05, ev.pressure || 0.5) : 1; }
  function segmento(g, a, b, w) { g.lineWidth = w; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
  function aero(g, p, w, a) {
    var r = Math.max(2, w), gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r), cc = cor1();
    gr.addColorStop(0, hexA(cc, a)); gr.addColorStop(1, hexA(cc, 0)); g.fillStyle = gr; g.fillRect(p.x - r, p.y - r, r * 2, r * 2);
  }
  function hexA(h, a) { var n = parseInt(h.slice(1), 16); return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')'; }
  /* Traço com o motor de pincéis (pinceis.js): carimbos numa curva suave, num canvas à parte (buf) que entra na célula
   * ao soltar — com a opacidade do pincel, o grão de papel e, na borracha, apagando. */
  function comecaTraco(ev) {
    /* auto-quadro (animacao.js): num quadro segurado, o traço vai para um desenho novo neste quadro */
    if (window.EizouAnim && window.EizouAnim.autoQuadro() && qiDe(Q, C) !== Q && CEL.has(chaveDe(Q, C))) { guardaEst(); CEL.set(chave(Q, C), novoCv()); TH.delete(D.quadros[Q].id); }
    var cel = celula(Q, C, true), pin = pincelAtual();
    guardaPix(Q, C);
    traco = { cel: cel, opac: +$('opac').value / 100, buf: novoCv(), pin: pin, borracha: ferr === 'borracha',
      tr: new window.Pinceis.Traco(pin, { tam: tam(), cor: ferr === 'borracha' ? '#000' : cor1(), estab: +$('estab').value }) };
    traco.g = traco.buf.getContext('2d');
    var p0 = noPapel(ev); traco.ini = { x: p0.x, y: p0.y, p: pressao(ev) };
    if (simetria) traco.tr2 = novoTr(+$('estab').value);
    continuaTraco(ev);
  }
  function novoTr(estab) { return new window.Pinceis.Traco(traco.pin, { tam: tam(), cor: ferr === 'borracha' ? '#000' : cor1(), estab: estab }); }
  /* Shift segurado: linha reta do começo do traço até o mouse (régua) */
  function tracoReto(ev) {
    var raw = noPapel(ev), pr = pressao(ev), i = traco.ini; traco.reto = true;
    traco.tr = novoTr(0); traco.tr.poe(i.x, i.y, i.p); traco.tr.poe(raw.x, raw.y, pr);
    traco.g.clearRect(0, 0, D.w, D.h); traco.tr.desenha(traco.g, true);
    if (simetria) { traco.tr2 = novoTr(0); traco.tr2.poe(D.w - i.x, i.y, i.p); traco.tr2.poe(D.w - raw.x, raw.y, pr); traco.tr2.desenha(traco.g, true); }
    desenha();
  }
  function continuaTraco(ev) {
    if (!traco) return;
    if (ev.shiftKey && traco.ini) { tracoReto(ev); return; }
    if (traco.reto) return;
    var lst = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
    if (!lst.length) lst = [ev];
    for (var i = 0; i < lst.length; i++) { var raw = noPapel(lst[i]), pr = pressao(lst[i]); traco.tr.poe(raw.x, raw.y, pr); if (traco.tr2) traco.tr2.poe(D.w - raw.x, raw.y, pr); }
    traco.tr.desenha(traco.g, false); if (traco.tr2) traco.tr2.desenha(traco.g, false);
    desenha();
  }
  function terminaTraco() {
    if (!traco) return;
    var fim = traco.pin.afina || traco.reto;
    if (fim) traco.tr.refaz(traco.buf); else traco.tr.desenha(traco.g, true);   // fecha o traço (e afina o fim)
    if (traco.tr2) { if (fim) { var t3 = novoCv(); traco.tr2.refaz(t3); traco.g.drawImage(t3, 0, 0); } else traco.tr2.desenha(traco.g, true); }   // o lado espelhado
    window.Pinceis.aplicaGrao(traco.buf, traco.pin.grao);
    var g = traco.cel.getContext('2d'); g.save(); g.globalAlpha = traco.opac;
    if (traco.borracha) g.globalCompositeOperation = 'destination-out';
    g.drawImage(traco.buf, 0, 0); g.restore();
    sujo(chaveDe(Q, C)); traco = null; miniatura(Q); camadas(); desenha();
  }

  /* ---------- varinha mágica (W): seleciona a área da mesma cor (olha todas as camadas se "Balde vê todas" estiver ligado) ---------- */
  function varinha(p, soma) {
    var x0 = Math.floor(p.x), y0 = Math.floor(p.y), W = D.w, H = D.h; if (x0 < 0 || y0 < 0 || x0 >= W || y0 >= H) return;
    var ref = $('baldeTudo').checked ? compoe(Q, novoCv(), false) : (celula(Q, C) || novoCv());
    var src = ref.getContext('2d').getImageData(0, 0, W, H).data, i0 = (y0 * W + x0) * 4;
    var r0 = src[i0], g0 = src[i0 + 1], b0 = src[i0 + 2], a0 = src[i0 + 3], tol = 48;
    var igual = function (i) { return Math.abs(src[i] - r0) + Math.abs(src[i + 1] - g0) + Math.abs(src[i + 2] - b0) + Math.abs(src[i + 3] - a0) * 1.5 <= tol; };
    var mk = new Uint8Array(W * H), pilha = [x0, y0];
    while (pilha.length) {
      var y = pilha.pop(), x = pilha.pop(), lx = x;
      while (lx >= 0 && !mk[y * W + lx] && igual((y * W + lx) * 4)) lx--;
      lx++;
      var cima = false, baixo = false;
      for (var xx = lx; xx < W && !mk[y * W + xx] && igual((y * W + xx) * 4); xx++) {
        mk[y * W + xx] = 1;
        if (y > 0) { var c1 = !mk[(y - 1) * W + xx] && igual(((y - 1) * W + xx) * 4); if (c1 && !cima) { pilha.push(xx, y - 1); cima = true; } else if (!c1) cima = false; }
        if (y < H - 1) { var c2 = !mk[(y + 1) * W + xx] && igual(((y + 1) * W + xx) * 4); if (c2 && !baixo) { pilha.push(xx, y + 1); baixo = true; } else if (!c2) baixo = false; }
      }
    }
    if (soma && sel && sel.mk && sel.mk.length === mk.length) for (var k = 0; k < mk.length; k++) if (sel.mk[k]) mk[k] = 1;
    sel = selDeMascara(mk, W, H); desenha();
    if (!sel) msg('Nada para selecionar aí.');
  }
  /* máscara → seleção: o caminho (para recortar) e só a borda (para as formigas) */
  function selDeMascara(mk, W, H) {
    var p = new Path2D(), b = new Path2D(), x1 = W, y1 = H, x2 = -1, y2 = -1, x, y, s;
    for (y = 0; y < H; y++) { x = 0; while (x < W) { if (!mk[y * W + x]) { x++; continue; } s = x; while (x < W && mk[y * W + x]) x++; p.rect(s, y, x - s, 1); if (s < x1) x1 = s; if (x > x2) x2 = x; if (y < y1) y1 = y; y2 = y + 1; } }
    if (x2 < 0) return null;
    var em = function (xx, yy) { return xx >= 0 && yy >= 0 && xx < W && yy < H && mk[yy * W + xx] === 1; };
    for (y = 0; y <= H; y++) { x = 0; while (x < W) { if (em(x, y - 1) === em(x, y)) { x++; continue; } s = x; while (x < W && em(x, y - 1) !== em(x, y)) x++; b.moveTo(s, y); b.lineTo(x, y); } }
    for (x = 0; x <= W; x++) { y = 0; while (y < H) { if (em(x - 1, y) === em(x, y)) { y++; continue; } s = y; while (y < H && em(x - 1, y) !== em(x, y)) y++; b.moveTo(x, s); b.lineTo(x, y); } }
    return { path: p, borda: b, mk: mk, bbox: { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } };
  }

  /* ---------- balde (com folga de 1 px por baixo da linha) e conta-gotas ---------- */
  function balde(p) {
    var x0 = Math.floor(p.x), y0 = Math.floor(p.y); if (x0 < 0 || y0 < 0 || x0 >= D.w || y0 >= D.h) return;
    var ref = $('baldeTudo').checked ? compoe(Q, novoCv(), false) : (celula(Q, C) || novoCv());
    var src = ref.getContext('2d').getImageData(0, 0, D.w, D.h).data, W = D.w, H = D.h, i0 = (y0 * W + x0) * 4;
    var r0 = src[i0], g0 = src[i0 + 1], b0 = src[i0 + 2], a0 = src[i0 + 3], tol = 48;
    var igual = function (i) { return Math.abs(src[i] - r0) + Math.abs(src[i + 1] - g0) + Math.abs(src[i + 2] - b0) + Math.abs(src[i + 3] - a0) * 1.5 <= tol; };
    var mk = new Uint8Array(W * H), pilha = [x0, y0], n = 0;
    while (pilha.length) {
      var y = pilha.pop(), x = pilha.pop(), lx = x;
      while (lx >= 0 && !mk[y * W + lx] && igual((y * W + lx) * 4)) lx--;
      lx++;
      var cima = false, baixo = false;
      for (var xx = lx; xx < W && !mk[y * W + xx] && igual((y * W + xx) * 4); xx++) {
        mk[y * W + xx] = 1; n++;
        if (y > 0) { var c1 = !mk[(y - 1) * W + xx] && igual(((y - 1) * W + xx) * 4); if (c1 && !cima) { pilha.push(xx, y - 1); cima = true; } else if (!c1) cima = false; }
        if (y < H - 1) { var c2 = !mk[(y + 1) * W + xx] && igual(((y + 1) * W + xx) * 4); if (c2 && !baixo) { pilha.push(xx, y + 1); baixo = true; } else if (!c2) baixo = false; }
      }
      if (n > W * H) break;
    }
    if (!n) return;
    guardaPix(Q, C);
    var cel = celula(Q, C, true), g = cel.getContext('2d'), im = g.getImageData(0, 0, W, H), d = im.data, cc = parseInt(cor1().slice(1), 16), op = Math.round(255 * (+$('opac').value / 100));
    var R = cc >> 16 & 255, G = cc >> 8 & 255, B = cc & 255;
    for (var yy = 0; yy < H; yy++) for (var x2 = 0; x2 < W; x2++) {
      var k = yy * W + x2;
      if (!mk[k] && !((x2 > 0 && mk[k - 1]) || (x2 < W - 1 && mk[k + 1]) || (yy > 0 && mk[k - W]) || (yy < H - 1 && mk[k + W]))) continue;   // +1 px
      var j = k * 4, aa = op / 255, ab = d[j + 3] / 255, ao = aa + ab * (1 - aa);
      if (ao <= 0) continue;
      d[j] = (R * aa + d[j] * ab * (1 - aa)) / ao; d[j + 1] = (G * aa + d[j + 1] * ab * (1 - aa)) / ao; d[j + 2] = (B * aa + d[j + 2] * ab * (1 - aa)) / ao; d[j + 3] = ao * 255;
    }
    g.putImageData(im, 0, 0); sujo(chaveDe(Q, C)); miniatura(Q); desenha();
  }
  function contaGotas(p) {
    var c = compoe(Q, novoCv(), true), x = Math.floor(p.x), y = Math.floor(p.y); if (x < 0 || y < 0 || x >= D.w || y >= D.h) return;
    var d = c.getContext('2d').getImageData(x, y, 1, 1).data; $('cor1').value = '#' + [d[0], d[1], d[2]].map(function (v) { return v.toString(16).padStart(2, '0'); }).join(''); corMostra();
  }

  /* ---------- seleção: laço / retângulo / mover (com alça para aumentar) ---------- */
  function soltaFlut() {
    if (!flut) { sel = null; desenha(); return; }
    var c = celula(Q, C, true), g = c.getContext('2d');
    g.drawImage(flut.cv, flut.x, flut.y, flut.cv.width * flut.s, flut.cv.height * flut.s);
    sujo(chaveDe(Q, C)); flut = null; sel = null; miniatura(Q); desenha();
  }
  function levanta() {
    if (flut || !sel) return;
    var c = celula(Q, C, true), b = sel.bbox, x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y)), w = Math.min(D.w, Math.ceil(b.x + b.w)) - x, h = Math.min(D.h, Math.ceil(b.y + b.h)) - y;
    if (w < 1 || h < 1) return;
    guardaPix(Q, C);
    var f = novoCv(w, h), g = f.getContext('2d');
    g.save(); g.translate(-x, -y); g.clip(sel.path); g.drawImage(c, 0, 0); g.restore();
    var gc = c.getContext('2d'); gc.save(); gc.clip(sel.path); gc.clearRect(0, 0, D.w, D.h); gc.restore();
    flut = { cv: f, x: x, y: y, s: 1 };
  }
  function bboxDe(pts) { var a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; pts.forEach(function (p) { a = Math.min(a, p.x); b = Math.min(b, p.y); c = Math.max(c, p.x); d = Math.max(d, p.y); }); return { x: a, y: b, w: c - a, h: d - b }; }
  function dentroSel(p) { if (flut) return p.x >= flut.x && p.y >= flut.y && p.x <= flut.x + flut.cv.width * flut.s && p.y <= flut.y + flut.cv.height * flut.s; return sel && HIT.isPointInPath(sel.path, p.x, p.y); }
  var HIT = document.createElement('canvas').getContext('2d');   // teste de "dentro da seleção" sem o zoom da tela
  function naAlca(p) { if (!flut) return false; var hx = flut.x + flut.cv.width * flut.s, hy = flut.y + flut.cv.height * flut.s, r = 12 / V.z; return Math.abs(p.x - hx) < r && Math.abs(p.y - hy) < r; }
  var CLIP = null;
  function copia() { if (!sel && !flut) return; if (flut) { CLIP = novoCv(flut.cv.width, flut.cv.height); CLIP.getContext('2d').drawImage(flut.cv, 0, 0); CLIP._x = flut.x; CLIP._y = flut.y; msg('Copiado.'); return; }
    var c = celula(Q, C); if (!c) return; var b = sel.bbox, x = Math.floor(b.x), y = Math.floor(b.y); CLIP = novoCv(Math.max(1, Math.ceil(b.w)), Math.max(1, Math.ceil(b.h))); var g = CLIP.getContext('2d'); g.translate(-x, -y); g.clip(sel.path); g.drawImage(c, 0, 0); CLIP._x = x; CLIP._y = y; msg('Copiado.'); }
  function cola() { if (!CLIP) return; soltaFlut(); guardaPix(Q, C); var f = novoCv(CLIP.width, CLIP.height); f.getContext('2d').drawImage(CLIP, 0, 0); flut = { cv: f, x: CLIP._x + 10, y: CLIP._y + 10, s: 1 }; sel = { path: retPath(flut.x, flut.y, f.width, f.height), bbox: { x: flut.x, y: flut.y, w: f.width, h: f.height } }; ferr = 'mover'; marcaFerr(); desenha(); }
  function apagaSel() { if (flut) { flut = null; sel = null; desenha(); return; } if (!sel) return; var c = celula(Q, C); if (!c) return; guardaPix(Q, C); var g = c.getContext('2d'); g.save(); g.clip(sel.path); g.clearRect(0, 0, D.w, D.h); g.restore(); sel = null; sujo(chaveDe(Q, C)); miniatura(Q); desenha(); }

  /* ---------- Editar, no jeito do Clip Studio (27/12, pedido do Lucas): recortar, preencher, apagar fora, transformar,
   * converter brilho em opacidade, trocar para a cor de desenho, mudar a resolução, o tamanho do papel, girar/espelhar o
   * papel, recortar para a seleção e pegar cor da tela. O que mexe no projeto inteiro troca os canvas por novos (o
   * desfazer guarda os velhos). ---------- */
  /* ---------- mudar o tamanho do papel arrastando (como o "Alterar tamanho da tela" do Clip Studio) ----------
   * PN = o retângulo novo em coordenadas do papel; alças nos cantos e nos meios; arrastar dentro move o papel;
   * a janelinha tem largura, altura e o ponto de referência (de onde o papel cresce quando se digita). */
  var PN = null, PNref = [0.5, 0.5];
  var ALCAS = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };
  function abrePapel() {
    if (!D) return; soltaFlut(); sel = null; PN = { x: 0, y: 0, w: D.w, h: D.h };
    var j = $('papelJan'); if (!j) {
      j = document.createElement('div'); j.id = 'papelJan';
      j.innerHTML = '<div class="pjTit">Tamanho do papel</div><div class="pjCorpo"><div class="pjCampos"><label>Largura <input type="number" id="pjW" min="16" max="4096"> px</label><label>Altura <input type="number" id="pjH" min="16" max="4096"> px</label>' +
        '<div class="pjRefT">Ponto de referência</div><div id="pjRef"></div></div><div class="pjBot"><button id="pjOk" class="cspOk">OK</button><button id="pjCan">Cancelar</button><button id="pjVolta">Restaurar</button></div></div>' +
        '<div class="pjDica">Arraste as alças na tela para mudar o tamanho; arraste dentro para mover o desenho.</div>';
      document.body.appendChild(j);
      var rf = $('pjRef'); for (var k = 0; k < 9; k++) (function (k) { var b = document.createElement('button'); b.dataset.k = k; b.onclick = function () { PNref = [(k % 3) / 2, Math.floor(k / 3) / 2]; marcaRef(); }; rf.appendChild(b); })(k);
      var digita = function () { if (!PN) return; var w = Math.max(16, Math.min(4096, +$('pjW').value || PN.w)), h = Math.max(16, Math.min(4096, +$('pjH').value || PN.h)); PN.x += (PN.w - w) * PNref[0]; PN.y += (PN.h - h) * PNref[1]; PN.w = w; PN.h = h; desenha(); };
      $('pjW').oninput = digita; $('pjH').oninput = digita;
      $('pjOk').onclick = aplicaPapel; $('pjCan').onclick = fechaPapel; $('pjVolta').onclick = function () { PN = { x: 0, y: 0, w: D.w, h: D.h }; camposPapel(); desenha(); };
    }
    j.hidden = false; marcaRef(); camposPapel(); cabePN(); desenha();
  }
  function marcaRef() { [].forEach.call(document.querySelectorAll('#pjRef button'), function (b) { var k = +b.dataset.k; b.classList.toggle('on', (k % 3) / 2 === PNref[0] && Math.floor(k / 3) / 2 === PNref[1]); }); }
  function camposPapel() { if (!PN) return; $('pjW').value = Math.round(PN.w); $('pjH').value = Math.round(PN.h); }
  function cabePN() { var z0 = V.z; cabe(); V.z = Math.min(z0, V.z * 0.8); desenha(); }
  function fechaPapel() { PN = null; tela.style.cursor = ''; var j = $('papelJan'); if (j) j.hidden = true; desenha(); }
  function aplicaPapel() {
    if (!PN) return; var x = Math.round(PN.x), y = Math.round(PN.y), w = Math.max(16, Math.min(4096, Math.round(PN.w))), h = Math.max(16, Math.min(4096, Math.round(PN.h)));
    fechaPapel(); if (x === 0 && y === 0 && w === D.w && h === D.h) return;
    todasCelulas(function (c) { var n = novoCv(w, h); n.getContext('2d').drawImage(c, -x, -y); return n; });
    D.w = w; D.h = h; nomeTopo(); cabe(); tudo(); msg('Papel: ' + w + ' × ' + h + ' (Ctrl+Z desfaz)');
  }
  /* alça perto do ponteiro: os quadradinhos (folga grande, para caneta) ou qualquer ponto das bordas */
  function alcaEm(p) {
    if (!PN) return null; var r = 16 / V.z;
    for (var k in ALCAS) { var a = ALCAS[k]; if (Math.abs(p.x - (PN.x + PN.w * a[0])) < r && Math.abs(p.y - (PN.y + PN.h * a[1])) < r) return k; }
    var e = 10 / V.z, dentroX = p.x > PN.x - e && p.x < PN.x + PN.w + e, dentroY = p.y > PN.y - e && p.y < PN.y + PN.h + e;
    var n = dentroX && Math.abs(p.y - PN.y) < e, s = dentroX && Math.abs(p.y - PN.y - PN.h) < e, w = dentroY && Math.abs(p.x - PN.x) < e, l = dentroY && Math.abs(p.x - PN.x - PN.w) < e;
    return (n ? 'n' : s ? 's' : '') + (w ? 'w' : l ? 'e' : '') || null;
  }
  var CUR_ALCA = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize', mover: 'move' };
  function desenhaPN() {
    var big = 1e5; tx.save();
    tx.fillStyle = 'rgba(30,30,30,.45)'; tx.beginPath(); tx.rect(-big, -big, big * 2, big * 2); tx.rect(PN.x, PN.y, PN.w, PN.h); tx.fill('evenodd');
    tx.setLineDash([5 / V.z, 4 / V.z]); tx.strokeStyle = 'rgba(255,255,255,.6)'; tx.lineWidth = 1 / V.z; tx.strokeRect(0, 0, D.w, D.h); tx.setLineDash([]);
    tx.strokeStyle = '#2f7bf0'; tx.lineWidth = 1.5 / V.z; tx.strokeRect(PN.x, PN.y, PN.w, PN.h);
    var s = 10 / V.z; tx.fillStyle = '#fff';
    for (var k in ALCAS) { var a = ALCAS[k], hx = PN.x + PN.w * a[0], hy = PN.y + PN.h * a[1]; tx.fillRect(hx - s / 2, hy - s / 2, s, s); tx.strokeRect(hx - s / 2, hy - s / 2, s, s); }
    tx.restore();
  }
  function todasCelulas(fn) {   // fn(canvasVelho) -> canvasNovo; vale para todos os quadros e camadas
    guardaEst(); soltaFlut(); sel = null;
    var novo = new Map(); CEL.forEach(function (c, k) { novo.set(k, fn(c)); SUJ.add(k); }); CEL = novo; TH.clear();
  }
  function redimensiona2(w, h, modo, ax, ay) {   // modo 'escala' (resolução) ou 'papel' (tamanho do papel, âncora ax/ay 0..1)
    w = Math.max(16, Math.min(4096, Math.round(w))); h = Math.max(16, Math.min(4096, Math.round(h)));
    var W0 = D.w, H0 = D.h;
    todasCelulas(function (c) {
      var n = novoCv(w, h), g = n.getContext('2d'); g.imageSmoothingQuality = 'high';
      if (modo === 'escala') g.drawImage(c, 0, 0, w, h); else g.drawImage(c, Math.round((w - W0) * (ax == null ? 0.5 : ax)), Math.round((h - H0) * (ay == null ? 0.5 : ay)));
      return n;
    });
    D.w = w; D.h = h; nomeTopo(); cabe(); tudo(); msg((modo === 'escala' ? 'Resolução' : 'Papel') + ': ' + w + ' × ' + h);
  }
  function giraPapel(tipo) {   // 'd' 90° direita, 'e' 90° esquerda, '180', 'h' espelha na horizontal, 'v' na vertical
    var gira = tipo === 'd' || tipo === 'e', w = gira ? D.h : D.w, h = gira ? D.w : D.h, W0 = D.w, H0 = D.h;
    todasCelulas(function (c) {
      var n = novoCv(w, h), g = n.getContext('2d'); g.translate(w / 2, h / 2);
      if (tipo === 'd') g.rotate(Math.PI / 2); else if (tipo === 'e') g.rotate(-Math.PI / 2); else if (tipo === '180') g.rotate(Math.PI);
      else if (tipo === 'h') g.scale(-1, 1); else if (tipo === 'v') g.scale(1, -1);
      g.drawImage(c, -W0 / 2, -H0 / 2); g.setTransform(1, 0, 0, 1, 0, 0); return n;   // sem soltar o giro, o próximo traço nesse canvas saía girado
    });
    D.w = w; D.h = h; nomeTopo(); cabe(); tudo();
  }
  function recortaParaSel() {
    if (!sel) return msg('Faça uma seleção primeiro (L ou M).');
    var b = sel.bbox, x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y)), w = Math.min(D.w - x, Math.ceil(b.w)), h = Math.min(D.h - y, Math.ceil(b.h));
    if (w < 4 || h < 4) return;
    todasCelulas(function (c) { var n = novoCv(w, h); n.getContext('2d').drawImage(c, -x, -y); return n; });
    D.w = w; D.h = h; nomeTopo(); cabe(); tudo();
  }
  /* camada atual neste quadro (ou o que está selecionado/flutuando) */
  function naCelula(fn, nome) {
    if (flut) { var f = flut.cv, n = fn(f); flut.cv = n; desenha(); return; }
    var c = celula(Q, C, true); guardaPix(Q, C);
    var g = c.getContext('2d'), m = sel ? sel.path : null;
    var feito = fn(c);
    if (feito !== c) {   // fn devolveu um canvas novo: põe de volta (só dentro da seleção, se houver)
      g.save(); if (m) { g.clip(m); } g.clearRect(0, 0, D.w, D.h); g.drawImage(feito, 0, 0); g.restore();
    }
    sujo(chaveDe(Q, C)); miniatura(Q); desenha(); if (nome) msg(nome);
  }
  function transforma(tipo) {
    naCelula(function (c) {
      var gira = tipo === 'd' || tipo === 'e', w = flut ? (gira ? c.height : c.width) : D.w, h = flut ? (gira ? c.width : c.height) : D.h;
      var n = novoCv(w, h), g = n.getContext('2d'), cx = sel && !flut ? sel.bbox.x + sel.bbox.w / 2 : w / 2, cy = sel && !flut ? sel.bbox.y + sel.bbox.h / 2 : h / 2;
      g.translate(cx, cy);
      if (tipo === 'h') g.scale(-1, 1); else if (tipo === 'v') g.scale(1, -1); else if (tipo === 'd') g.rotate(Math.PI / 2); else if (tipo === 'e') g.rotate(-Math.PI / 2);
      if (flut) g.drawImage(c, -c.width / 2, -c.height / 2); else { g.translate(-cx, -cy); if (sel) g.clip(sel.path); g.drawImage(c, 0, 0); }
      g.setTransform(1, 0, 0, 1, 0, 0); return n;
    });
  }
  function preenche() {   // Alt+Del: a seleção (ou a camada toda) com a cor principal
    naCelula(function (c) { var g = c.getContext('2d'); g.save(); if (sel) g.clip(sel.path); g.fillStyle = cor1(); g.fillRect(0, 0, D.w, D.h); g.restore(); return c; }, 'Preenchido.');
  }
  function apagaFora() {   // Shift+Del
    if (!sel) return msg('Faça uma seleção primeiro.');
    naCelula(function (c) { var g = c.getContext('2d'); g.save(); g.beginPath(); g.rect(0, 0, D.w, D.h); var p = new Path2D(); p.addPath(retPath(0, 0, D.w, D.h)); p.addPath(sel.path); g.clip(p, 'evenodd'); g.clearRect(0, 0, D.w, D.h); g.restore(); return c; }, 'Apagado fora da seleção.');
  }
  function pixels(fn, nome) {   // mexe pixel a pixel na camada atual (dentro da seleção, se houver)
    naCelula(function (c) {
      var n = novoCv(c.width, c.height), g = n.getContext('2d'); g.drawImage(c, 0, 0);
      var im = g.getImageData(0, 0, n.width, n.height), d = im.data; fn(d); g.putImageData(im, 0, 0); return n;
    }, nome);
  }
  function brilhoOpacidade() {   // desenho escaneado/branco vira linha com fundo transparente
    pixels(function (d) { for (var i = 0; i < d.length; i += 4) { var lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255, a = d[i + 3] / 255 * (1 - lum); d[i] = d[i + 1] = d[i + 2] = 0; d[i + 3] = Math.round(a * 255); } }, 'Brilho virou transparência.');
  }
  function paraCorDesenho() {
    var n = parseInt(cor1().slice(1), 16), r = n >> 16 & 255, gg = n >> 8 & 255, b = n & 255;
    pixels(function (d) { for (var i = 0; i < d.length; i += 4) if (d[i + 3]) { d[i] = r; d[i + 1] = gg; d[i + 2] = b; } }, 'Trocado para a cor de desenho.');
  }
  function recorta() { if (!sel && !flut) return; copia(); apagaSel(); }
  function colaNoLugar() { if (!CLIP) return; var x = CLIP._x, y = CLIP._y; cola(); if (flut) { flut.x = x; flut.y = y; sel = { path: retPath(x, y, flut.cv.width, flut.cv.height), bbox: { x: x, y: y, w: flut.cv.width, h: flut.cv.height } }; desenha(); } }
  async function pegaCorTela() {
    if (!window.EyeDropper) return msg('Este Windows não deixa pegar cor fora da janela.');
    try { var r = await new window.EyeDropper().open(); if (r && r.sRGBHex) { $('cor1').value = r.sRGBHex; corMostra(); } } catch (e) { /* esperado: cancelou com Esc */ }
  }
  function pedeTamanho(titulo, nota, cb) {
    window.perguntaTexto(titulo, '', { campos: [{ rotulo: 'Largura × altura (px)', valor: D.w + 'x' + D.h, dica: nota }] }).then(function (v) {
      if (!v) return; var m = String(Array.isArray(v) ? v[0] : v).match(/(\d{2,5})\s*[x×*]\s*(\d{2,5})/); if (!m) return msg('Escreva assim: 1920x1080');
      cb(+m[1], +m[2]);
    });
  }
  function mudaResolucao() {
    window.perguntaTexto('Mudar a resolução da imagem', '', { campos: [{ rotulo: 'Largura × altura (px) ou porcentagem', valor: D.w + 'x' + D.h, dica: 'ex.: 1920x1080 ou 50%. Estica ou encolhe todos os quadros.' }] }).then(function (v) {
      if (!v) return; var s = String(Array.isArray(v) ? v[0] : v), pc = s.match(/^\s*(\d{1,4})\s*%/), m = s.match(/(\d{2,5})\s*[x×*]\s*(\d{2,5})/);
      if (pc) redimensiona2(D.w * pc[1] / 100, D.h * pc[1] / 100, 'escala'); else if (m) redimensiona2(+m[1], +m[2], 'escala'); else msg('Escreva assim: 1920x1080 ou 50%');
    });
  }

  /* ---------- ponteiro na tela ---------- */
  tela.addEventListener('pointerdown', function (ev) {
    /* um campo (FPS, nome da camada...) ficava com o foco depois de clicar na tela, e aí os atalhos não chegavam */
    if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
    if (!D || tocando) return;
    if (ev.pointerType === 'touch' && toqueDown(ev)) return;
    tela.setPointerCapture(ev.pointerId);
    var p = noPapel(ev), rc = relCentro(ev);
    /* 30/12: ponto de fuga/alça de perspectiva pega o clique antes de qualquer ferramenta; fora deles, desenha normal */
    if (ev.button === 0 && !espaco && !ev.ctrlKey && !ev.altKey && window.EizouExtras && window.EizouExtras.ponteiro && window.EizouExtras.ponteiro('down', ev)) { arr = { tipo: 'extra' }; tela.style.cursor = 'grabbing'; return; }
    if (PN && ev.button === 0 && !espaco) { var al = alcaEm(p); arr = { tipo: 'papel', al: al || (p.x > PN.x && p.y > PN.y && p.x < PN.x + PN.w && p.y < PN.y + PN.h ? 'mover' : null), p0: p, r0: Object.assign({}, PN) }; if (!arr.al) arr = null; return; }
    /* Espaço + Ctrl: lupa · Espaço + Shift: gira · Espaço + Alt: afasta (os atalhos do Clip Studio) */
    if (espaco && (ev.ctrlKey || ev.altKey)) { arr = { tipo: 'zoom', x: ev.clientX, c: rc, z: V.z, mexeu: false, fora: ev.altKey }; return; }
    if (espaco && ev.shiftKey) { arr = { tipo: 'gira', a: Math.atan2(rc.y - V.y, rc.x - V.x), rot: V.rot }; return; }
    /* Ctrl+Alt + arrastar para os lados: tamanho do pincel (Clip Studio) */
    if (ev.button === 0 && ev.ctrlKey && ev.altKey) { var b0 = tela.getBoundingClientRect(); arr = { tipo: 'tamanho', x: ev.clientX, t: tam(), sx: ev.clientX - b0.left, sy: ev.clientY - b0.top }; desenha(); return; }
    if (ev.button === 1 || espaco || ferr === 'mao' || (ev.button === 0 && ev.ctrlKey && ev.shiftKey)) { arr = { tipo: 'tela', x: ev.clientX, y: ev.clientY, vx: V.x, vy: V.y }; tela.classList.add('mao'); return; }
    if (ev.button !== 0) return;
    if (ferr === 'zoom') { arr = { tipo: 'zoom', x: ev.clientX, c: rc, z: V.z, mexeu: false, fora: ev.altKey }; return; }
    if (decEdita) { var dk = $('decAlvo').value, o0 = DEC[dk]; arr = { tipo: 'dec', k: dk, p: p, o: { x: o0.x, y: o0.y, r: o0.r }, gira: ev.shiftKey, a0: Math.atan2(p.y - D.h / 2 - o0.y, p.x - D.w / 2 - o0.x) }; return; }
    var f = ev.altKey ? 'conta' : ferr;
    var cm = camada(C);
    if ((f === 'caneta' || f === 'lapis' || f === 'aero' || f === 'borracha' || f === 'balde') && cm && !cm.vis) { msg('A camada está escondida: ligue o olho dela para desenhar.'); return; }
    if (f === 'conta') { contaGotas(p); return; }
    if (f === 'balde') { soltaFlut(); balde(p); return; }
    if (f === 'varinha') { soltaFlut(); varinha(p, ev.shiftKey); return; }
    if (f === 'laco' || f === 'ret' || f === 'mover') {
      if (naAlca(p)) { arr = { tipo: 'escala', p: p, s: flut.s, w: flut.cv.width }; return; }
      if ((sel || flut) && dentroSel(p)) { levanta(); arr = { tipo: 'move', p: p, x: flut ? flut.x : 0, y: flut ? flut.y : 0 }; return; }
      soltaFlut();
      if (f === 'mover') return;
      laco = [p]; arr = { tipo: f, p: p }; return;
    }
    soltaFlut();
    comecaTraco(ev); arr = { tipo: 'traco' };
  });
  tela.addEventListener('pointermove', function (ev) {
    if (ev.pointerType === 'touch' && toqueMove(ev)) return;
    var bx = tela.getBoundingClientRect(); MOUSE.on = true; MOUSE.x = ev.clientX - bx.left; MOUSE.y = ev.clientY - bx.top;
    if (arr && arr.tipo === 'extra') { if (window.EizouExtras && window.EizouExtras.ponteiro) window.EizouExtras.ponteiro('move', ev); return; }
    if (!arr && window.EizouExtras && window.EizouExtras.ponteiro) {
      var sobreExtra = window.EizouExtras.ponteiro('hover', ev);
      if (sobreExtra) { tela.style.cursor = 'grab'; return; }
      if (tela.style.cursor === 'grab' || tela.style.cursor === 'grabbing') tela.style.cursor = '';
    }
    if (!arr && PN) { var pa = noPapel(ev), ka = alcaEm(pa) || (pa.x > PN.x && pa.y > PN.y && pa.x < PN.x + PN.w && pa.y < PN.y + PN.h ? 'mover' : ''); tela.style.cursor = ka ? 'var(--cur-' + (ka === 'mover' ? 'mover' : 'redim') + ',' + CUR_ALCA[ka] + ')' : ''; return; }
    if (!arr) { if (/^(caneta|lapis|aero|borracha)$/.test(ferr)) desenha(); return; }
    if (arr.tipo === 'papel') {
      var pq = noPapel(ev), dx = pq.x - arr.p0.x, dy = pq.y - arr.p0.y, r = arr.r0, n = Object.assign({}, r), k = arr.al;
      if (k === 'mover') { n.x = r.x + dx; n.y = r.y + dy; }
      else { if (/w/.test(k)) { n.x = Math.min(r.x + dx, r.x + r.w - 16); n.w = r.w - (n.x - r.x); } if (/e/.test(k)) n.w = Math.max(16, r.w + dx); if (/^n/.test(k)) { n.y = Math.min(r.y + dy, r.y + r.h - 16); n.h = r.h - (n.y - r.y); } if (/^s/.test(k)) n.h = Math.max(16, r.h + dy); }
      n.x = Math.round(n.x); n.y = Math.round(n.y); n.w = Math.min(4096, Math.round(n.w)); n.h = Math.min(4096, Math.round(n.h));
      PN = n; camposPapel(); desenha(); return;
    }
    if (arr.tipo === 'tela') { V.x = arr.vx + (ev.clientX - arr.x); V.y = arr.vy + (ev.clientY - arr.y); desenha(); return; }
    if (arr.tipo === 'dec') { var pp = noPapel(ev), od = DEC[arr.k]; if (arr.gira) { od.r = arr.o.r + Math.atan2(pp.y - D.h / 2 - arr.o.y, pp.x - D.w / 2 - arr.o.x) - arr.a0; } else { od.x = arr.o.x + pp.x - arr.p.x; od.y = arr.o.y + pp.y - arr.p.y; } desenha(); return; }
    if (arr.tipo === 'zoom') { var dx = ev.clientX - arr.x; if (Math.abs(dx) > 3) arr.mexeu = true; if (arr.mexeu) zoomEm(arr.z * Math.exp(dx / 150) / V.z, arr.c.x, arr.c.y); return; }
    if (arr.tipo === 'gira') { var rc = relCentro(ev), a = Math.atan2(rc.y - V.y, rc.x - V.x); V.rot = ((arr.rot + (a - arr.a) * 180 / Math.PI) % 360 + 360) % 360; if (ev.shiftKey && !espaco) V.rot = Math.round(V.rot / 15) * 15; desenha(); return; }
    if (arr.tipo === 'tamanho') { $('tam').value = Math.max(1, Math.min(200, Math.round(arr.t + (ev.clientX - arr.x) / 2))); $('tam').oninput(); desenha(); return; }
    var p = noPapel(ev);
    if (arr.tipo === 'traco') continuaTraco(ev);
    else if (arr.tipo === 'laco') { laco.push(p); desenha(); }
    else if (arr.tipo === 'ret') { var a = arr.p; laco = [a, { x: p.x, y: a.y }, p, { x: a.x, y: p.y }]; desenha(); }
    else if (arr.tipo === 'move' && flut) { flut.x = arr.x + (p.x - arr.p.x); flut.y = arr.y + (p.y - arr.p.y); desenha(); }
    else if (arr.tipo === 'escala' && flut) { flut.s = Math.max(0.05, arr.s * (1 + (p.x - arr.p.x) / Math.max(10, arr.w * arr.s))); desenha(); }
  });
  function fimPonteiro() {
    if (!arr) return;
    var a = arr; arr = null; tela.classList.toggle('mao', espaco || ferr === 'mao');
    if (a.tipo === 'zoom' && !a.mexeu) zoomDegrau(a.fora ? -1 : 1, a.c.x, a.c.y);   // clique da lupa: um degrau
    if (a.tipo === 'tamanho') mostraPincel();
    if (a.tipo === 'traco') terminaTraco();
    else if ((a.tipo === 'laco' || a.tipo === 'ret') && laco) { var pts = laco; laco = null; if (pts.length > 2) { var b = bboxDe(pts); if (b.w > 2 && b.h > 2) sel = { path: caminhoLaco(pts), bbox: b }; } desenha(); }
  }
  tela.addEventListener('pointerup', function (ev) {
    if (arr && arr.tipo === 'extra') { arr = null; if (window.EizouExtras && window.EizouExtras.ponteiro) { window.EizouExtras.ponteiro('up', ev); tela.style.cursor = window.EizouExtras.ponteiro('hover', ev) ? 'grab' : ''; } return; }
    if (ev.pointerType === 'touch') toqueUp(ev); fimPonteiro();
  });
  tela.addEventListener('pointercancel', function (ev) {
    if (arr && arr.tipo === 'extra') { arr = null; if (window.EizouExtras && window.EizouExtras.ponteiro) window.EizouExtras.ponteiro('up', ev); tela.style.cursor = ''; return; }
    if (ev.pointerType === 'touch') toqueUp(ev); fimPonteiro();
  });
  tela.addEventListener('pointerleave', function () { MOUSE.on = false; if (!arr && (tela.style.cursor === 'grab' || tela.style.cursor === 'grabbing')) tela.style.cursor = ''; desenha(); });
  /* dois cliques com a mão: cabe na tela; com a lupa: 100% (como no Clip Studio) */
  tela.addEventListener('dblclick', function () { if (ferr === 'mao') cabe(); else if (ferr === 'zoom') zoom100(); });
  /* tela de toque: dois dedos movem, aproximam e giram; um dedo desenha */
  var TOQ = new Map(), gesto = null;
  function doisDedos() { var l = Array.from(TOQ.values()), a = l[0], b = l[1], r = tela.getBoundingClientRect(); return { cx: (a.x + b.x) / 2 - r.left - r.width / 2, cy: (a.y + b.y) / 2 - r.top - r.height / 2, d: Math.hypot(b.x - a.x, b.y - a.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x) }; }
  function toqueDown(ev) {
    TOQ.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (TOQ.size < 2) return false;
    if (arr && arr.tipo === 'traco') { arr = null; terminaTraco(); desfaz(); }   // o 1º dedo já tinha começado um traço
    arr = null; var g = doisDedos(); gesto = { g: g, x: V.x, y: V.y, z: V.z, rot: V.rot }; return true;
  }
  function toqueMove(ev) {
    if (TOQ.has(ev.pointerId)) TOQ.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (!gesto || TOQ.size < 2) return !!gesto;
    var g = doisDedos(), f = Math.max(0.05, Math.min(32, gesto.z * g.d / gesto.g.d)) / gesto.z;
    V.z = gesto.z * f; V.x = g.cx - (gesto.g.cx - gesto.x) * f; V.y = g.cy - (gesto.g.cy - gesto.y) * f;
    V.rot = gesto.rot + (g.ang - gesto.g.ang) * 180 / Math.PI; desenha(); return true;
  }
  function toqueUp(ev) { TOQ.delete(ev.pointerId); if (TOQ.size < 2) gesto = null; }
  tela.addEventListener('wheel', function (ev) {
    /* rodinha = zoom no mouse (Clip Studio/Krita); Shift = gira; Alt = tamanho do pincel; Espaço = anda.
     * Pinça do touchpad chega como Ctrl+rodinha; dois dedos de lado no touchpad andam. */
    ev.preventDefault();
    var dy = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaY, c = relCentro(ev);
    if (ev.altKey) { mudaTam(dy < 0 ? 1 : -1); return; }
    if (ev.shiftKey && !ev.ctrlKey) { V.rot = ((V.rot + (dy > 0 ? 15 : -15)) % 360 + 360) % 360; desenha(); return; }
    if (espaco || (!ev.ctrlKey && Math.abs(ev.deltaX) > Math.abs(dy))) { V.x -= ev.deltaX; V.y -= dy; desenha(); return; }
    zoomEm(Math.exp(-Math.max(-300, Math.min(300, dy)) * (ev.ctrlKey && Math.abs(dy) < 50 ? 0.01 : 0.0018)), c.x, c.y);
  }, { passive: false });

  /* ---------- quadros (tira) ---------- */
  function miniatura(qi) {
    if (!D.quadros[qi]) return;
    var id = D.quadros[qi].id, h = 56, w = Math.max(20, Math.round(h * D.w / D.h)), c = TH.get(id);
    if (!c) { c = document.createElement('canvas'); c.width = w; c.height = h; TH.set(id, c); }
    compoe(qi, c, true);
    clearTimeout(miniatura.t); miniatura.t = setTimeout(grade, 120);
  }
  var arrQ = -1;
  function tira() {
    var box = $('quadros'), sc = box.scrollLeft; box.textContent = '';
    D.quadros.forEach(function (q, i) {
      if (!TH.get(q.id)) miniatura(i);
      var d = document.createElement('div'); d.className = 'qd' + (i === Q ? ' on' : ''); d.dataset.i = i; d.draggable = true; d.title = 'Quadro ' + (i + 1) + ' · dura ' + q.dur + ' (arraste para mudar a ordem)';
      var th = TH.get(q.id); th.style.width = Math.round(th.width * (q.dur > 1 ? 1 + Math.min(q.dur - 1, 4) * 0.35 : 1)) + 'px'; th.style.height = th.height + 'px';
      d.appendChild(th);
      var s = document.createElement('small'); s.textContent = (i + 1) + (q.dur > 1 ? ' ×' + q.dur : ''); d.appendChild(s);
      d.onclick = function () { if (tocando) para(); vaiPara(i); };
      d.ondragstart = function (e) { arrQ = i; e.dataTransfer.effectAllowed = 'move'; };
      d.ondragover = function (e) { e.preventDefault(); d.classList.add('alvo'); };
      d.ondragleave = function () { d.classList.remove('alvo'); };
      d.ondrop = function (e) { e.preventDefault(); d.classList.remove('alvo'); if (arrQ < 0 || arrQ === i) return; guardaEst(); var m = D.quadros.splice(arrQ, 1)[0]; D.quadros.splice(i, 0, m); Q = i; arrQ = -1; marcaEst(); };
      box.appendChild(d);
    });
    box.scrollLeft = sc;
    var tot = D.quadros.reduce(function (s, q) { return s + q.dur; }, 0);
    $('tInfo').textContent = 'Quadro ' + (Q + 1) + ' de ' + D.quadros.length + ' · ' + (tot / D.fps).toFixed(2) + ' s · ' + D.w + '×' + D.h;
    var on = box.children[Q]; if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    grade();
    if (window.EizouAnim) window.EizouAnim.decora();   // marcas de chave/quebra/intermediário (animacao.js)
  }
  /* linha do tempo por camada: miniaturas por célula (camada × quadro), refeitas quando a célula muda */
  var THC = new Map();
  function miniCel(q, cm, w, h) {
    var k = q.id + '|' + cm.id, c = THC.get(k), src = CEL.get(k);
    if (!src) return null;
    if (!c || c._v !== src._v || c.width !== w) { c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(src, 0, 0, w, h); c._v = src._v; THC.set(k, c); }
    return c;
  }
  /* linha do tempo em FAIXAS (27/12, como no programa do amigo do Lucas): uma faixa por camada (a de cima cobre),
   * a régua conta o tempo em quadros de verdade (um quadro que dura 3 ocupa 3 colunas), a agulha vermelha marca onde
   * você está, e puxar a borda direita de um desenho muda quanto ele dura. */
  var CW = 22;
  /* menuzinho de clique direito (usado na linha do tempo e no GIF ref) */
  function menuzinho(x, y, itens) {
    var m0 = document.querySelector('.emenu'); if (m0) m0.remove();
    var m = document.createElement('div'); m.className = 'emenu';
    itens.forEach(function (it) {
      if (it === '-') { var s = document.createElement('hr'); m.appendChild(s); return; }
      var b = document.createElement('button'); b.textContent = it[0]; if (it[2]) b.className = 'perigo';
      b.onclick = function () { m.remove(); it[1](); }; m.appendChild(b);
    });
    document.body.appendChild(m);
    var r = m.getBoundingClientRect(); m.style.left = Math.min(x, innerWidth - r.width - 4) + 'px'; m.style.top = Math.min(y, innerHeight - r.height - 4) + 'px';
    setTimeout(function () { document.addEventListener('mousedown', function fora(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', fora, true); } }, true); }, 0);
  }
  window.eizouMenu = menuzinho;
  /* trecho da reprodução (começo e fim em quadros); null = tudo */
  var TRECHO = null;
  function trechoAB() { var n = D.quadros.length; if (!TRECHO) return [0, n - 1]; var a = Math.max(0, Math.min(n - 1, TRECHO[0])), b = Math.max(a, Math.min(n - 1, TRECHO[1])); return [a, b]; }
  function poeTrecho(a, b) { var n = D.quadros.length; if (a == null) TRECHO = null; else { TRECHO = [Math.max(0, a), Math.min(n - 1, b)]; if (TRECHO[0] === 0 && TRECHO[1] === n - 1) TRECHO = null; } grade(); msg(TRECHO ? 'Toca só do desenho ' + (TRECHO[0] + 1) + ' ao ' + (TRECHO[1] + 1) + '.' : 'Toca a animação inteira.'); }
  function tiraParada(cm, qi) { if (!cm.paradas) return; var p = cm.paradas.indexOf(D.quadros[qi].id); if (p >= 0) cm.paradas.splice(p, 1); if (!cm.paradas.length) delete cm.paradas; }
  function menuDesenho(e, i, cm) {
    e.preventDefault(); if (tocando) para(); soltaFlut(); if (cm) C = cm.id; vaiPara(i);
    var ab = trechoAB();
    menuzinho(e.clientX, e.clientY, [
      ['Desenho novo depois deste', function () { novoQuadro(false); }],
      ['Duplicar este desenho', function () { novoQuadro(true); }],
      cm ? ['Desenho novo aqui só nesta faixa', function () { var k = chave(Q, cm.id); if (CEL.has(k)) return msg('Já tem um desenho próprio aqui.'); guardaEst(); CEL.set(k, novoCv()); tiraParada(cm, Q); SUJ.add(k); SUJ.add('_camadas'); TH.clear(); tudo(); msg('Desenho novo na faixa “' + cm.nome + '”: o que você desenhar aqui não mexe no anterior.'); }] : null,
      cm ? [(cm.segura ? '✓ ' : '') + 'Segurar o desenho nesta faixa (dura até o próximo)', function () { guardaEst(); cm.segura = !cm.segura; if (!cm.segura) delete cm.segura; SUJ.add('_camadas'); TH.clear(); tudo(); msg(cm.segura ? 'Faixa “' + cm.nome + '”: cada desenho continua aparecendo até o próximo desenho dela (cada faixa com o seu tempo).' : 'Faixa “' + cm.nome + '”: quadro sem desenho fica vazio de novo.'); }] : null,
      cm && cm.segura ? [((cm.paradas || []).indexOf(D.quadros[i].id) >= 0 ? '✓ ' : '') + 'Quadro vazio aqui (termina o desenho anterior)', function () { var id = D.quadros[i].id; guardaEst(); cm.paradas = cm.paradas || []; var p = cm.paradas.indexOf(id); if (p >= 0) cm.paradas.splice(p, 1); else cm.paradas.push(id); if (!cm.paradas.length) delete cm.paradas; SUJ.add('_camadas'); TH.clear(); tudo(); }] : null,
      cm ? ['Limpar só nesta faixa (' + cm.nome + ')', function () { var k = chave(Q, cm.id); if (!CEL.has(k)) return; guardaEst(); CEL.delete(k); SUJ.add(k); TH.clear(); tudo(); }] : null,
      '-',
      ['Começar a reprodução aqui', function () { poeTrecho(i, Math.max(i, ab[1])); }],
      ['Terminar a reprodução aqui', function () { poeTrecho(Math.min(i, ab[0]), i); }],
      TRECHO ? ['Tocar a animação inteira', function () { poeTrecho(null); }] : null,
      '-',
      ['Apagar este desenho (todas as faixas)', function () { apagaQuadro(); }, true]
    ].filter(Boolean));
  }
  function grade() {
    var box = $('grade'); if (!box || !document.body.classList.contains('porCamada')) return;
    var sc = box.scrollLeft, st = box.scrollTop; box.textContent = '';
    var ini = [], t = 0; D.quadros.forEach(function (q) { ini.push(t); t += q.dur; });
    var tot = t, cols = tot + 24, larg = cols * CW, h = 34, w0 = Math.max(16, Math.round((h - 6) * D.w / D.h));
    var fw = document.createElement('div'); fw.className = 'fw'; fw.style.width = (180 + larg) + 'px';
    /* régua */
    var cab = document.createElement('div'); cab.className = 'fl cab';
    var fn0 = document.createElement('div'); fn0.className = 'fn'; fn0.textContent = 'FAIXAS (a de cima cobre)'; cab.appendChild(fn0);
    var reg = document.createElement('div'); reg.className = 'fr'; reg.style.width = larg + 'px';
    for (var c = 0; c < cols; c++) { var s = document.createElement('span'); s.textContent = c + 1; if (c >= tot) s.className = 'fora'; reg.appendChild(s); }
    var qDaCol = function (e) { var col = Math.floor((e.clientX - reg.getBoundingClientRect().left) / CW), i = 0; while (i < ini.length - 1 && ini[i + 1] <= col) i++; return i; };
    reg.onclick = function (e) { var i = qDaCol(e); if (tocando) para(); vaiPara(i); };
    reg.oncontextmenu = function (e) { menuDesenho(e, qDaCol(e), null); };
    if (TRECHO) { var ab = trechoAB(), tA = ini[ab[0]], tB = ini[ab[1]] + D.quadros[ab[1]].dur;
      var mk = document.createElement('div'); mk.className = 'ftrecho'; mk.style.left = (tA * CW) + 'px'; mk.style.width = ((tB - tA) * CW) + 'px'; mk.title = 'Trecho que toca (clique direito na régua para mudar)'; reg.appendChild(mk); }
    cab.appendChild(reg); fw.appendChild(cab);
    D.camadas.slice().reverse().forEach(function (cm) {   // a de cima primeiro, como no painel de camadas
      var lin = document.createElement('div'); lin.className = 'fl' + (cm.id === C ? ' on' : '');
      var fn = document.createElement('div'); fn.className = 'fn' + (cm.vis ? '' : ' oculta'); fn.title = 'Desenhar nesta camada';
      var olho = document.createElement('button'); olho.className = 'olho'; olho.innerHTML = cm.vis ? IC.olho : IC.fechado; olho.title = cm.vis ? 'Esconder' : 'Mostrar';
      olho.onclick = function (e) { e.stopPropagation(); cm.vis = !cm.vis; camadas(); TH.clear(); tira(); desenha(); };
      var nm = document.createElement('span'); nm.textContent = cm.nome; fn.appendChild(olho); fn.appendChild(nm);
      /* opacidade da faixa direto na linha do tempo (clarear o GIF para desenhar por cima) */
      var op = document.createElement('input'); op.type = 'range'; op.className = 'fop'; op.min = 0; op.max = 100; op.value = Math.round(cm.opac * 100);
      op.title = 'Opacidade da faixa: ' + op.value + '% (arraste para clarear e desenhar por cima)';
      op.onclick = function (e) { e.stopPropagation(); }; op.onpointerdown = function (e) { e.stopPropagation(); };
      op.oninput = function () { cm.opac = op.value / 100; op.title = 'Opacidade da faixa: ' + op.value + '%'; TH.clear(); desenha(); };
      op.onchange = function () { camadas(); tira(); };
      fn.appendChild(op);
      var tb = document.createElement('button'); tb.className = 'ftin' + (cm.tinta ? ' t-' + cm.tinta : '');
      tb.title = 'Cor da faixa: ' + (cm.tinta || 'normal') + ' (clique para trocar: normal → azul → vermelho)';
      tb.onclick = function (e) { e.stopPropagation(); cm.tinta = TINTA_ORDEM[(TINTA_ORDEM.indexOf(cm.tinta || '') + 1) % TINTA_ORDEM.length]; if (!cm.tinta) delete cm.tinta; SUJ.add('_camadas'); nomeTopo(); desenha(); grade(); msg('Faixa “' + cm.nome + '”: ' + (cm.tinta ? 'em ' + cm.tinta + '.' : 'cor normal.')); };
      fn.appendChild(tb);
      fn.onclick = function () { soltaFlut(); C = cm.id; camadas(); grade(); };
      lin.appendChild(fn);
      var ft = document.createElement('div'); ft.className = 'ft'; ft.style.width = larg + 'px';
      D.quadros.forEach(function (q, i) {
        var mini = miniCel(q, cm, w0, h - 6), d = document.createElement('div'), segue = !mini && cm.segura && qiDe(i, cm.id) !== i, parou = !mini && cm.segura && (cm.paradas || []).indexOf(q.id) >= 0;
        d.className = 'fb' + (mini ? '' : ' vazio') + (segue ? ' segue' : '') + (parou ? ' parada' : '') + (i === Q ? ' q' : '') + (i === Q && cm.id === C ? ' on' : '');
        d.dataset.i = i; d.style.left = (ini[i] * CW + 1) + 'px'; d.style.width = (q.dur * CW - 2) + 'px';
        d.title = cm.nome + ' · desenho ' + (i + 1) + ' · dura ' + q.dur + (q.dur > 1 ? ' quadros' : ' quadro') + ' (puxe a borda direita para mudar)';
        if (mini && q.dur * CW - 2 > w0 + 14) { var cv = document.createElement('canvas'); cv.width = w0; cv.height = h - 6; cv.getContext('2d').drawImage(mini, 0, 0); d.appendChild(cv); }
        var nn = document.createElement('small'); nn.textContent = i + 1; d.appendChild(nn);
        var al = document.createElement('i'); al.className = 'fal'; d.appendChild(al);
        al.onpointerdown = function (e) {
          e.stopPropagation(); e.preventDefault(); al.setPointerCapture(e.pointerId); guardaEst();
          var x0 = e.clientX, d0 = q.dur;
          al.onpointermove = function (ev) { var nd = Math.max(1, Math.min(240, d0 + Math.round((ev.clientX - x0) / CW))); if (nd !== q.dur) { q.dur = nd; d.style.width = (nd * CW - 2) + 'px'; } };
          al.onpointerup = function () { al.onpointermove = al.onpointerup = null; if (q.dur !== d0) { nomeTopo(); tira(); msg('Desenho ' + (i + 1) + ' agora dura ' + q.dur + (q.dur > 1 ? ' quadros.' : ' quadro.')); } };
        };
        d.onclick = function () { if (d._arrastou) { d._arrastou = false; return; } if (tocando) para(); soltaFlut(); C = cm.id; vaiPara(i); };
        d.oncontextmenu = function (e) { menuDesenho(e, i, cm); };
        /* arrastar o desenho para outro lugar da faixa (muda a ordem) */
        d.onpointerdown = function (e) {
          if (e.button !== 0 || e.target === al) return;
          var x0 = e.clientX, mexeu = false, alvo = i, linha = null;
          var mv = function (ev) {
            if (!mexeu && Math.abs(ev.clientX - x0) < 6) return;
            if (!mexeu) { mexeu = true; d.classList.add('arrasta'); linha = document.createElement('div'); linha.className = 'falvo'; fw.appendChild(linha); }
            d.style.transform = 'translateX(' + (ev.clientX - x0) + 'px)';
            var col = (ev.clientX - ft.getBoundingClientRect().left) / CW; alvo = D.quadros.length;
            for (var k = 0; k < D.quadros.length; k++) if (col < ini[k] + D.quadros[k].dur / 2) { alvo = k; break; }
            linha.style.left = (180 + (alvo < D.quadros.length ? ini[alvo] : tot) * CW) + 'px';
          };
          var up = function () {
            removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
            if (!mexeu) return;
            d._arrastou = true; if (linha) linha.remove();
            var para2 = alvo > i ? alvo - 1 : alvo;
            if (para2 !== i) { guardaEst(); var m = D.quadros.splice(i, 1)[0]; D.quadros.splice(para2, 0, m); Q = para2; TRECHO = null; marcaEst(); msg('Desenho ' + (i + 1) + ' foi para a posição ' + (para2 + 1) + '.'); }
            else grade();
          };
          addEventListener('pointermove', mv); addEventListener('pointerup', up);
        };
        ft.appendChild(d);
      });
      ft.ondblclick = function (e) { if (e.target !== ft) return; Q = D.quadros.length - 1; novoQuadro(false); };
      lin.appendChild(ft); fw.appendChild(lin);
    });
    var ag = document.createElement('div'); ag.className = 'fag'; ag.style.left = (180 + (ini[Q] || 0) * CW) + 'px'; fw.appendChild(ag);
    box.appendChild(fw);
    box.scrollLeft = sc; box.scrollTop = st;
    var x = (ini[Q] || 0) * CW; if (x < box.scrollLeft || x > box.scrollLeft + box.clientWidth - 160) box.scrollLeft = Math.max(0, x - 120);
    if (window.EizouAnim) window.EizouAnim.decora();
  }
  function marcaEst() { D.quadros.forEach(function (q) { D.camadas.forEach(function (cm) { if (CEL.has(q.id + '|' + cm.id)) SUJ.add(q.id + '|' + cm.id); }); }); nomeTopo(); tudo(); }
  function vaiPara(i) { soltaFlut(); Q = Math.max(0, Math.min(D.quadros.length - 1, i)); tira(); camadas(); desenha(); }
  function novoQuadro(dup) {
    soltaFlut(); guardaEst();
    var q = { id: nid('q'), dur: dup ? D.quadros[Q].dur : 1 };
    D.quadros.splice(Q + 1, 0, q);
    if (dup) D.camadas.forEach(function (cm) { var c = celula(Q, cm.id); if (c) { var n = novoCv(); n.getContext('2d').drawImage(c, 0, 0); CEL.set(q.id + '|' + cm.id, n); SUJ.add(q.id + '|' + cm.id); } });
    Q++; nomeTopo(); tudo();
  }
  function apagaQuadro() {
    if (D.quadros.length < 2) { guardaEst(); D.camadas.forEach(function (cm) { var k = chave(0, cm.id); if (CEL.has(k)) { CEL.delete(k); SUJ.add(k); } }); TH.clear(); tudo(); return; }
    guardaEst(); var q = D.quadros.splice(Q, 1)[0]; D.camadas.forEach(function (cm) { CEL.delete(q.id + '|' + cm.id); }); TH.delete(q.id); Q = Math.min(Q, D.quadros.length - 1); nomeTopo(); tudo();
  }
  function duracao(d) { guardaEst(); var q = D.quadros[Q]; q.dur = Math.max(1, Math.min(240, q.dur + d)); nomeTopo(); tira(); }

  /* ---------- tocar ---------- */
  var tocando = false, tT = 0;
  var focoTempo = false;   // o último clique foi na linha do tempo: Delete apaga o desenho
  document.addEventListener('pointerdown', function (e) { focoTempo = !!(e.target.closest && e.target.closest('#grade, #quadros')); }, true);
  var vaiDir = 1;
  function tocar() {
    if (tocando) return para();
    soltaFlut(); tocando = true; vaiDir = 1; var ab0 = trechoAB(); if (Q < ab0[0] || Q > ab0[1]) Q = ab0[0]; $('tPlay').innerHTML = IC.pausa; $('tPlay').title = 'Parar (Enter)';
    var passo = function () { if (!tocando) return; desenha(); tira();
      tT = setTimeout(function () {
        if ($('vaivem').checked && D.quadros.length > 1) { if (Q + vaiDir < 0 || Q + vaiDir >= D.quadros.length) { if (!$('loop').checked && vaiDir < 0) return para(); vaiDir = -vaiDir; } Q += vaiDir; }
        else { var ab = trechoAB(); if (Q >= ab[1] || Q < ab[0]) { if (Q >= ab[1] && !$('loop').checked) return para(); Q = ab[0]; } else Q++; }
        passo(); }, D.quadros[Q].dur * 1000 / D.fps); };
    passo();
  }
  function para() { tocando = false; clearTimeout(tT); $('tPlay').innerHTML = IC.play; $('tPlay').title = 'Tocar a animação (Enter)'; desenha(); tira(); }

  /* ---------- camadas ---------- */
  function camadas() {
    clearTimeout(miniatura.t); miniatura.t = setTimeout(grade, 60);
    var box = $('camadas'); box.textContent = '';
    D.camadas.slice().reverse().forEach(function (cm) {
      var r = document.createElement('div'); r.className = 'cam' + (cm.id === C ? ' on' : '');
      var olho = document.createElement('button'); olho.className = 'olho'; olho.innerHTML = cm.vis ? IC.olho : IC.fechado; olho.classList.toggle('apagado', !cm.vis); olho.title = cm.vis ? 'Esconder' : 'Mostrar';
      olho.onclick = function (e) { e.stopPropagation(); cm.vis = !cm.vis; camadas(); TH.clear(); tira(); desenha(); };
      var th = document.createElement('canvas'); th.width = 88; th.height = Math.max(8, Math.round(88 * D.h / D.w)); var cc = celula(Q, cm.id); if (cc) th.getContext('2d').drawImage(cc, 0, 0, th.width, th.height);
      var tx2 = document.createElement('div'); tx2.className = 'txt';
      var nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = cm.nome; nm.title = 'Clique duas vezes para renomear';
      var inf = document.createElement('small'); inf.textContent = Math.round(cm.opac * 100) + '% Normal'; tx2.appendChild(inf); tx2.appendChild(nm);
      nm.ondblclick = function () { window.perguntaTexto('Nome da camada:', cm.nome).then(function (v) { if (v) { cm.nome = v.trim().slice(0, 60); camadas(); } }); };
      var op = document.createElement('input'); op.type = 'range'; op.min = 0; op.max = 100; op.value = Math.round(cm.opac * 100); op.title = 'Opacidade da camada';
      op.oninput = function () { cm.opac = op.value / 100; inf.textContent = op.value + '% Normal'; TH.clear(); desenha(); }; op.onchange = function () { tira(); };
      var up = document.createElement('button'); up.className = 'mv'; up.innerHTML = IC.sobe; up.title = 'Subir'; up.onclick = function (e) { e.stopPropagation(); move(cm, 1); };
      var dn = document.createElement('button'); dn.className = 'mv'; dn.innerHTML = IC.desce; dn.title = 'Descer'; dn.onclick = function (e) { e.stopPropagation(); move(cm, -1); };
      r.onclick = function () { soltaFlut(); C = cm.id; camadas(); };
      [olho, th, tx2, op, up, dn].forEach(function (x) { r.appendChild(x); }); box.appendChild(r);
    });
    var pp = document.createElement('div'); pp.className = 'cam papel'; pp.innerHTML = '<span class="olho">' + IC.olho + '</span>'; var pc = document.createElement('canvas'); pc.width = 88; pc.height = Math.max(8, Math.round(88 * D.h / D.w)); var pg2 = pc.getContext('2d'); pg2.fillStyle = D.fundo; pg2.fillRect(0, 0, pc.width, pc.height);
    var pt = document.createElement('div'); pt.className = 'txt'; pt.innerHTML = '<small>fundo</small><span class="nm">Papel</span>'; pp.appendChild(pc); pp.appendChild(pt); box.appendChild(pp);
  }
  function move(cm, d) { var i = D.camadas.indexOf(cm), j = i + d; if (j < 0 || j >= D.camadas.length) return; guardaEst(); D.camadas.splice(i, 1); D.camadas.splice(j, 0, cm); TH.clear(); tudo(); }
  /* painéis da direita: clicar no título recolhe (e lembra) — assim sobra lugar para as camadas */
  [].forEach.call(document.querySelectorAll('#lado>.painel>.ptit'), function (t, i) {
    var pn = t.parentNode, k = 'eizou.dobra.' + i;
    try { if (localStorage.getItem(k) === '1') pn.classList.add('fechado'); } catch (e) { /* esperado: sem localStorage */ }
    t.title = 'Clique para recolher ou abrir';
    t.addEventListener('click', function (ev) { if (ev.target.closest('button')) return; pn.classList.toggle('fechado'); try { localStorage.setItem(k, pn.classList.contains('fechado') ? '1' : '0'); } catch (e) { /* esperado: sem localStorage */ } });
  });
  if ($('bSim')) $('bSim').onclick = trocaSimetria;
  /* ---------- painéis que mudam de tamanho e de lugar (27/12, como no Clip Studio) ----------
   * divisórias para puxar: GIF ref | painéis da direita | linha do tempo; arrastar o título de um painel da direita
   * muda a ordem; o GIF ref pode ir para o outro lado da tela. Tudo lembrado em localStorage 'eizou.layout'. */
  var LAY = (function () { try { return JSON.parse(localStorage.getItem('eizou.layout') || '{}'); } catch (e) { return {}; /* esperado: sem localStorage */ } })();
  function guardaLay() { try { localStorage.setItem('eizou.layout', JSON.stringify(LAY)); } catch (e) { /* esperado: sem localStorage */ } }
  function divisor(antesDe, eixo, aplica, pega) {
    var d = document.createElement('div'); d.className = 'divisor ' + eixo; antesDe.parentNode.insertBefore(d, antesDe);
    d.addEventListener('pointerdown', function (e) {
      e.preventDefault(); d.setPointerCapture(e.pointerId); d.classList.add('on'); var x0 = e.clientX, y0 = e.clientY, v0 = pega();
      var mv = function (ev) { aplica(v0, ev.clientX - x0, ev.clientY - y0); redimensiona(); };
      var up = function () { d.removeEventListener('pointermove', mv); d.removeEventListener('pointerup', up); d.classList.remove('on'); guardaLay(); };
      d.addEventListener('pointermove', mv); d.addEventListener('pointerup', up);
    });
    return d;
  }
  var lim = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  function poeLay() {
    if (LAY.lado) $('lado').style.width = LAY.lado + 'px';
    if (LAY.ref) $('refPainel').style.width = LAY.ref + 'px';
    if (LAY.tempo) { $('grade').style.height = LAY.tempo + 'px'; $('quadros').style.minHeight = Math.max(60, LAY.tempo - 40) + 'px'; }
    if (LAY.refEsq) $('meio').insertBefore($('refPainel'), $('area')); else $('meio').insertBefore($('refPainel'), $('lado'));
    var dr = $('divRef'); if (dr) $('meio').insertBefore(dr, LAY.refEsq ? $('area') : $('refPainel'));
    if (Array.isArray(LAY.ordem)) LAY.ordem.forEach(function (t) { var p = [].filter.call($('lado').children, function (s) { var h = s.querySelector('.ptit'); return h && h.firstChild && h.firstChild.textContent.trim() === t; })[0]; if (p) $('lado').appendChild(p); });
  }
  divisor($('lado'), 'v', function (v0, dx) { LAY.lado = lim(v0 - dx, 180, 520); $('lado').style.width = LAY.lado + 'px'; }, function () { return $('lado').getBoundingClientRect().width; });
  divisor($('refPainel'), 'v', function (v0, dx) { LAY.ref = lim(v0 + (LAY.refEsq ? dx : -dx), 220, 900); $('refPainel').style.width = LAY.ref + 'px'; }, function () { return $('refPainel').getBoundingClientRect().width; }).id = 'divRef';
  divisor($('tira').firstElementChild, 'h', function (v0, dx, dy) { LAY.tempo = lim(v0 - dy, 60, 520); $('grade').style.height = LAY.tempo + 'px'; $('quadros').style.minHeight = Math.max(60, LAY.tempo - 40) + 'px'; }, function () { return $('grade').getBoundingClientRect().height || 134; });
  /* GIF ref para o outro lado: botão no título */
  (function () { var a = document.querySelector('#refPainel .ptit .acoes'); if (!a) return; var b = document.createElement('button'); b.title = 'Levar o GIF ref para o outro lado da tela'; b.textContent = '⇆'; b.onclick = function () { LAY.refEsq = !LAY.refEsq; guardaLay(); poeLay(); redimensiona(); }; a.insertBefore(b, a.firstChild); })();
  /* arrastar o título de um painel da direita para mudar a ordem */
  [].forEach.call(document.querySelectorAll('#lado>.painel'), function (p) {
    var t = p.querySelector('.ptit'); if (!t) return; t.draggable = true;
    t.addEventListener('dragstart', function (e) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'painel'); window._painelArr = p; p.classList.add('arrastando'); });
    t.addEventListener('dragend', function () { p.classList.remove('arrastando'); window._painelArr = null; [].forEach.call(document.querySelectorAll('#lado>.painel'), function (x) { x.classList.remove('alvoCima', 'alvoBaixo'); }); });
    p.addEventListener('dragover', function (e) { var q = window._painelArr; if (!q || q === p || p.classList.contains('solto')) return; e.preventDefault(); var r = p.getBoundingClientRect(), cima = e.clientY < r.top + r.height / 2; p.classList.toggle('alvoCima', cima); p.classList.toggle('alvoBaixo', !cima); });
    p.addEventListener('dragleave', function () { p.classList.remove('alvoCima', 'alvoBaixo'); });
    p.addEventListener('drop', function (e) { var q = window._painelArr; if (!q || q === p || p.classList.contains('solto')) return; e.preventDefault(); var r = p.getBoundingClientRect(); $('lado').insertBefore(q, e.clientY < r.top + r.height / 2 ? p : p.nextSibling); p.classList.remove('alvoCima', 'alvoBaixo');
      LAY.ordem = [].map.call($('lado').children, function (s) { var h = s.querySelector('.ptit'); return h && h.firstChild ? h.firstChild.textContent.trim() : ''; }).filter(Boolean); guardaLay(); });
  });
  /* soltar um painel da direita numa janela flutuante (⧉ no título; ⧉ de novo devolve para o lugar). Arrasta pelo título,
   * muda o tamanho pelo canto. Fica lembrado em LAY.soltos (posição e tamanho por painel). */
  LAY.soltos = LAY.soltos || {};
  function tituloDe(p) { var h = p.querySelector('.ptit'); return h && h.firstChild ? h.firstChild.textContent.trim() : ''; }
  var zSolto = 60;
  function soltaPainel(p, pos) {
    var t = tituloDe(p), r = p.getBoundingClientRect();
    pos = Object.assign({ x: r.left - Math.max(240, r.width) - 16, y: r.top, w: Math.max(220, r.width), h: Math.max(140, Math.min(r.height || 300, 460)) }, pos || {});
    pos.w = lim(pos.w, 180, innerWidth); pos.h = lim(pos.h, 80, innerHeight); pos.x = lim(pos.x, 0, Math.max(0, innerWidth - 120)); pos.y = lim(pos.y, 0, Math.max(0, innerHeight - 40));
    var ph = document.createElement('div'); ph.className = 'pnLugar'; ph.dataset.t = t; ph.hidden = true; p.parentNode.insertBefore(ph, p);
    p.classList.add('solto'); p.style.left = pos.x + 'px'; p.style.top = pos.y + 'px'; p.style.width = pos.w + 'px'; p.style.height = pos.h + 'px'; p.style.zIndex = ++zSolto;
    document.body.appendChild(p); p.querySelector('.ptit').draggable = false;
    var b = p.querySelector('.btSolta'); if (b) { b.textContent = '⧈'; b.title = 'Devolver para o lado direito'; }
    LAY.soltos[t] = pos; guardaLay(); redimensiona();
  }
  function encaixaPainel(p) {
    var t = tituloDe(p), ph = [].filter.call($('lado').querySelectorAll('.pnLugar'), function (x) { return x.dataset.t === t; })[0];
    p.classList.remove('solto'); ['left', 'top', 'width', 'height', 'zIndex'].forEach(function (k) { p.style[k] = ''; });
    if (ph) { $('lado').insertBefore(p, ph); ph.remove(); } else $('lado').appendChild(p);
    p.querySelector('.ptit').draggable = true;
    var b = p.querySelector('.btSolta'); if (b) { b.textContent = '⧉'; b.title = 'Soltar numa janela flutuante'; }
    delete LAY.soltos[t]; guardaLay(); redimensiona();
  }
  [].forEach.call(document.querySelectorAll('#lado>.painel'), function (p) {
    var t = p.querySelector('.ptit'); if (!t) return;
    var ac = t.querySelector('.acoes'); if (!ac) { ac = document.createElement('span'); ac.className = 'acoes'; t.appendChild(ac); }
    var b = document.createElement('button'); b.className = 'btSolta'; b.textContent = '⧉'; b.title = 'Soltar numa janela flutuante';
    b.onclick = function (e) { e.stopPropagation(); if (p.classList.contains('solto')) encaixaPainel(p); else soltaPainel(p); };
    ac.appendChild(b);
    var movido = false;
    t.addEventListener('click', function (e) { if (movido) { e.stopImmediatePropagation(); movido = false; } }, true);   // arrastar a janela não recolhe o painel
    t.addEventListener('pointerdown', function (e) {
      if (!p.classList.contains('solto') || e.button !== 0 || e.target.closest('button')) return;
      p.style.zIndex = ++zSolto; movido = false;
      var x0 = e.clientX, y0 = e.clientY, l0 = p.offsetLeft, t0 = p.offsetTop; t.setPointerCapture(e.pointerId);
      var mv = function (ev) { var dx = ev.clientX - x0, dy = ev.clientY - y0; if (Math.abs(dx) + Math.abs(dy) > 3) movido = true;
        p.style.left = lim(l0 + dx, -p.offsetWidth + 60, innerWidth - 60) + 'px'; p.style.top = lim(t0 + dy, 0, innerHeight - 24) + 'px'; };
      var up = function () { t.removeEventListener('pointermove', mv); t.removeEventListener('pointerup', up);
        var k = tituloDe(p); if (LAY.soltos[k]) { LAY.soltos[k].x = p.offsetLeft; LAY.soltos[k].y = p.offsetTop; guardaLay(); } };
      t.addEventListener('pointermove', mv); t.addEventListener('pointerup', up);
    });
    p.addEventListener('pointerdown', function () { if (p.classList.contains('solto')) p.style.zIndex = ++zSolto; });
    if (window.ResizeObserver) { var tmr = 0; new ResizeObserver(function () { if (!p.classList.contains('solto')) return; clearTimeout(tmr); tmr = setTimeout(function () { var k = tituloDe(p); if (LAY.soltos[k]) { LAY.soltos[k].w = p.offsetWidth; LAY.soltos[k].h = p.offsetHeight; guardaLay(); } }, 300); }).observe(p); }
  });
  poeLay();
  Object.keys(LAY.soltos).forEach(function (k) { var p = [].filter.call($('lado').children, function (s) { return s.classList.contains('painel') && tituloDe(s) === k; })[0]; if (p) soltaPainel(p, LAY.soltos[k]); else delete LAY.soltos[k]; });
  $('cNova').onclick = function () { guardaEst(); var cm = { id: nid('c'), nome: 'Camada ' + (D.camadas.length + 1), vis: true, opac: 1 }, i = D.camadas.findIndex(function (c) { return c.id === C; }); D.camadas.splice(i + 1, 0, cm); C = cm.id; tudo(); };
  $('cDup').onclick = function () { guardaEst(); var o = camada(C), cm = { id: nid('c'), nome: o.nome + ' (cópia)', vis: true, opac: o.opac }, i = D.camadas.indexOf(o);
    D.quadros.forEach(function (q, qi) { var c = celula(qi, o.id); if (c) { var n = novoCv(); n.getContext('2d').drawImage(c, 0, 0); CEL.set(q.id + '|' + cm.id, n); SUJ.add(q.id + '|' + cm.id); } });
    D.camadas.splice(i + 1, 0, cm); C = cm.id; nomeTopo(); tudo(); };
  $('cDel').onclick = function () { if (D.camadas.length < 2) return msg('Precisa ter pelo menos uma camada.'); var o = camada(C); if (!confirm('Apagar a camada “' + o.nome + '” em todos os quadros?')) return;
    guardaEst(); D.quadros.forEach(function (q) { CEL.delete(q.id + '|' + o.id); }); var i = D.camadas.indexOf(o); D.camadas.splice(i, 1); C = D.camadas[Math.max(0, i - 1)].id; TH.clear(); nomeTopo(); tudo(); };

  function tudo() { camadas(); tira(); desenha(); animUI(); }
  /* ---------- várias animações num projeto (27/12, como as várias linhas do tempo do Clip Studio) ----------
   * D.anims = [{ id, nome, quadros }]: as camadas são as mesmas; cada animação tem os seus quadros (e as células
   * de cada quadro). D.quadros é sempre o da animação aberta (D.animAtual). Projeto com uma só fica sem D.anims. */
  function animCur() { if (!D.anims) return null; return D.anims.find(function (a) { return a.id === D.animAtual; }) || D.anims[0]; }
  function animSync() { var a = animCur(); if (a) a.quadros = D.quadros; }
  function nomeExp() { var a = animCur(); return (D.nome || 'animacao') + (a && D.anims.length > 1 ? ' - ' + a.nome : ''); }
  function animTroca(id) {
    var a = D.anims && D.anims.find(function (x) { return x.id === id; }); if (!a || a.id === D.animAtual) return;
    if (tocando) para(); soltaFlut(); animSync();
    D.animAtual = a.id; D.quadros = a.quadros; Q = 0; TRECHO = null; U = []; RF = []; TH.clear(); THC = new Map();
    SUJ.add('_camadas'); nomeTopo(); tudo(); msg('Animação “' + a.nome + '” (' + a.quadros.length + ' desenhos). Desfazer começa de novo a partir daqui.');
  }
  function animNova() {
    window.perguntaTexto('Nome da animação nova:', 'Animação ' + ((D.anims ? D.anims.length : 1) + 1)).then(function (n) {
      if (n === null) return; n = String(n).trim().slice(0, 60) || 'Animação';
      if (!D.anims) { D.anims = [{ id: nid('a'), nome: 'Animação 1', quadros: D.quadros }]; D.animAtual = D.anims[0].id; }
      var a = { id: nid('a'), nome: n, quadros: [{ id: nid('q'), dur: 1 }] }; D.anims.push(a); animTroca(a.id);
    });
  }
  function animRenomeia() { var a = animCur(); if (!a) return; window.perguntaTexto('Nome da animação:', a.nome).then(function (n) { if (n && n.trim()) { a.nome = n.trim().slice(0, 60); SUJ.add('_camadas'); nomeTopo(); animUI(); } }); }
  function animApaga() {
    var a = animCur(); if (!a || D.anims.length < 2) return msg('O projeto precisa ter pelo menos uma animação.');
    if (!confirm('Apagar a animação “' + a.nome + '” (' + a.quadros.length + ' desenhos)? As camadas continuam nas outras.')) return;
    a.quadros.forEach(function (q) { D.camadas.forEach(function (cm) { CEL.delete(q.id + '|' + cm.id); }); });
    var i = D.anims.indexOf(a); D.anims.splice(i, 1); var prox = D.anims[Math.max(0, i - 1)];
    D.animAtual = ''; D.quadros = prox.quadros; animTrocaForcada(prox);
    if (D.anims.length === 1) { delete D.anims; delete D.animAtual; }
    SUJ.add('_camadas'); nomeTopo(); tudo();
  }
  function animTrocaForcada(a) { D.animAtual = a.id; D.quadros = a.quadros; Q = 0; TRECHO = null; U = []; RF = []; TH.clear(); THC = new Map(); }
  function animUI() {
    var s = $('animSel'); if (!s) return;
    var L = D.anims || [{ id: '', nome: 'Animação' }];
    s.textContent = '';
    L.forEach(function (a) { var o = document.createElement('option'); o.value = a.id; o.textContent = a.nome; if (!D.anims || a.id === D.animAtual) o.selected = true; s.appendChild(o); });
    [['__nova', '＋ Animação nova…'], ['__ren', 'Renomear esta…'], ['__del', 'Apagar esta…']].forEach(function (x) { if (x[0] !== '__nova' && !D.anims) return; var o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; s.appendChild(o); });
  }
  if ($('animSel')) $('animSel').onchange = function () {
    var v = this.value; animUI();
    if (v === '__nova') animNova(); else if (v === '__ren') animRenomeia(); else if (v === '__del') animApaga(); else animTroca(v);
  };

  /* ---------- salvar / abrir / exportar ---------- */
  function bytesDe(cv) { return new Promise(function (ok) { cv.toBlob(function (b) { if (!b) return ok(null); b.arrayBuffer().then(function (ab) { ok(new Uint8Array(ab)); }); }, 'image/png'); }); }
  function vazia(cv) { var d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; for (var i = 3; i < d.length; i += 4) if (d[i]) return false; return true; }
  async function salvar(comoNovo) {
    if (!A) return msg('Salvar só funciona no programa.');
    soltaFlut();
    if (!D.nome || comoNovo) {
      if (A.escolherSalvar) { var es = await A.escolherSalvar(D.nome || 'Minha animação'); if (!es) return false; if (!es.ok) { msg(es.msg); return false; } D.nome = es.nome; D.pasta = es.pasta; }
      else { var n = await window.perguntaTexto('Nome do projeto:', D.nome || 'Minha animação'); if (n === null || !n.trim()) return false; D.nome = n.trim(); D.pasta = ''; }
      animSync(); (D.anims ? D.anims.reduce(function (t, a) { return t.concat(a.quadros); }, []) : D.quadros).forEach(function (q) { D.camadas.forEach(function (cm) { if (CEL.has(q.id + '|' + cm.id)) SUJ.add(q.id + '|' + cm.id); }); }); }
    animSync();
    var mud = {};
    for (var k of SUJ) { var c = CEL.get(k); mud[k] = c && !vazia(c) ? await bytesDe(c) : null; }
    var capa = novoCv(320, Math.round(320 * D.h / D.w)); compoe(0, capa, true);
    var r = await A.salvar(D.nome, D, mud, await bytesDe(capa), D.pasta || '');
    if (r && r.ok) { D.nome = r.nome; D.pasta = r.pasta || D.pasta; SUJ.clear(); lembraRecente(); nomeTopo(); msg('Salvo.'); return true; }
    msg((r && r.msg) || 'Não consegui salvar.'); return false;
  }
  async function abrir(nome, pasta) {
    var j = DOCS.findIndex(function (o, i) { var d = i === DI ? D : o && o.D; return d && d.nome === nome && (!pasta || !d.pasta || d.pasta === pasta); });
    if (j >= 0) { trocaDoc(j); $('abrirPop').hidden = true; return; }   // já está aberto numa aba
    return carrega(await A.abrir(nome, pasta), true);
  }
  async function carrega(r, emAba) {
    if (!r || !r.ok) return msg((r && r.msg) || 'Não consegui abrir.');
    if (emAba) abaNova();
    var p = r.projeto;
    D = { nome: r.nome, pasta: r.pasta || '', w: p.w, h: p.h, fps: p.fps, fundo: p.fundo || '#ffffff', camadas: p.camadas, quadros: p.quadros };
    if (p.extras && typeof p.extras === 'object') D.extras = p.extras;   // o que os módulos de extras/ guardam no projeto
    if (Array.isArray(p.anims) && p.anims.length > 1) {   // várias animações: a aberta é a que estava aberta ao salvar
      D.anims = p.anims.map(function (a) { return { id: a.id, nome: a.nome, quadros: a.id === p.animAtual ? p.quadros : (a.quadros && a.quadros.length ? a.quadros : [{ id: nid('q'), dur: 1 }]) }; });
      D.animAtual = D.anims.some(function (a) { return a.id === p.animAtual; }) ? p.animAtual : D.anims[0].id; D.quadros = animCur().quadros;
    }
    if (!D.camadas.length) D.camadas = [{ id: nid('c'), nome: 'Desenho', vis: true, opac: 1 }];
    if (!D.quadros.length) D.quadros = [{ id: nid('q'), dur: 1 }];
    CEL = new Map(); SUJ = new Set(); TH = new Map(); U = []; RF = []; Q = 0; C = D.camadas[D.camadas.length - 1].id;
    for (var k in r.celulas) { var bmp = await createImageBitmap(new Blob([r.celulas[k]], { type: 'image/png' })); var c = novoCv(); c.getContext('2d').drawImage(bmp, 0, 0); CEL.set(k, c); }
    $('fps').value = D.fps; lembraRecente(); nomeTopo(); cabe(); tudo(); $('abrirPop').hidden = true; msg('Aberto: ' + D.nome);
  }
  async function listaProjetos() {
    if (!A) return;
    var L = await A.lista(), box = $('projLista'); box.textContent = '';
    if (!L.length) { box.textContent = 'Nenhum projeto ainda. Os projetos ficam em Documentos\\Bancada Du-Du\\Projetos.'; }
    L.forEach(function (p) { var b = document.createElement('button'); b.className = 'proj';
      if (p.capa) { var im = document.createElement('img'); im.src = p.capa; im.alt = ''; b.appendChild(im); } else { var s = document.createElement('div'); s.className = 'semcapa'; s.textContent = '🎞️'; b.appendChild(s); }
      var t = document.createElement('b'); t.textContent = p.nome; b.appendChild(t); var sm = document.createElement('small'); sm.textContent = p.quadros + ' quadros · ' + new Date(p.quando).toLocaleDateString('pt-BR'); b.appendChild(sm);
      b.onclick = function () { abrir(p.nome); }; box.appendChild(b); });
    $('abrirPop').hidden = false;
  }
  /* cópias de segurança: o Eizou guarda uma a cada salvar (no máximo uma a cada 5 min, as 15 mais novas) */
  async function janelaCopias() {
    if (!A || !A.copias) return;
    if (!D.nome) { msg('Salve o projeto uma vez: as cópias de segurança começam a partir daí.'); return; }
    var L = await A.copias(D.nome);
    var fundo = document.createElement('div'); fundo.className = 'cspFundo';
    var jan = document.createElement('div'); jan.className = 'cspJan'; fundo.appendChild(jan);
    var h = document.createElement('h3'); h.textContent = 'Cópias de segurança de “' + D.nome + '”'; jan.appendChild(h);
    var nota = document.createElement('p'); nota.className = 'cspNota'; nota.textContent = 'Toda vez que você salva, o Eizou guarda uma cópia (no máximo uma a cada 5 minutos, as 15 mais novas). Voltar para uma cópia não apaga nada: o projeto de agora vira uma cópia também.'; jan.appendChild(nota);
    var lista = document.createElement('div'); lista.className = 'cspLista'; jan.appendChild(lista);
    if (!L.length) { var v = document.createElement('div'); v.className = 'cspItem'; v.textContent = 'Nenhuma cópia ainda: ela aparece quando você salvar de novo.'; lista.appendChild(v); }
    L.forEach(function (c) {
      var it = document.createElement('div'); it.className = 'cspItem copiaItem';
      if (c.capa) { var im = document.createElement('img'); im.src = c.capa; im.alt = ''; it.appendChild(im); }
      var t = document.createElement('span'); t.textContent = new Date(c.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); it.appendChild(t);
      var sm = document.createElement('small'); sm.textContent = c.quadros + ' quadros'; it.appendChild(sm);
      it.title = 'Clique para voltar para esta cópia';
      it.onclick = async function () {
        if (SUJ.size && !confirm('As mudanças que você não salvou se perdem. Voltar para a cópia de ' + t.textContent + '?')) return;
        fundo.remove(); var r = await A.restaurarCopia(D.nome, c.id, D.pasta || ''); await carrega(r); if (r && r.ok) msg('Voltei para a cópia de ' + t.textContent + '.');
      };
      lista.appendChild(it);
    });
    var bot = document.createElement('div'); bot.className = 'cspBot';
    var fecha = document.createElement('button'); fecha.textContent = 'Fechar'; fecha.onclick = function () { fundo.remove(); }; bot.appendChild(fecha); jan.appendChild(bot);
    fundo.addEventListener('mousedown', function (e) { if (e.target === fundo) fundo.remove(); });
    document.body.appendChild(fundo);
  }
  function trocaSimetria() { simetria = !simetria; var b = $('bSim'); if (b) b.classList.toggle('on', simetria); desenha(); msg(simetria ? 'Simetria ligada: o que você desenha de um lado aparece espelhado do outro.' : 'Simetria desligada.'); }
  async function pedeSalvar() { if (!SUJ.size) return true; var v = confirm('Salvar as mudanças de “' + (D.nome || 'Sem nome') + '” antes?\nOK salva, Cancelar descarta.'); if (!v) return true; return await salvar(); }
  /* Exportar: formato, tamanho, fundo transparente, só o trecho marcado, ida e volta, folha de sprites.
   * As escolhas ficam lembradas (localStorage eizou.exportar). */
  var EXP_PADRAO = { fmt: 'gif', escala: 1, transp: false, trecho: false, vaivem: false, colunas: 0, camera: false };
  var EXP = (function () { try { return Object.assign({}, EXP_PADRAO, JSON.parse(localStorage.getItem('eizou.exportar') || '{}')); } catch (e) { return Object.assign({}, EXP_PADRAO); } })();
  var EXP_FMT = [['gif', 'GIF'], ['mp4', 'Vídeo MP4'], ['webm', 'Vídeo WebM (aceita transparência)'], ['apng', 'PNG animado (APNG)'], ['png', 'Sequência de PNG'], ['sheet', 'Folha de sprites (PNG)']];
  var SEM_TRANSP = { mp4: 1 };
  function quadrosParaExportar(o) {
    var ab = o.trecho && TRECHO ? trechoAB() : [0, D.quadros.length - 1], ids = [];
    for (var i = ab[0]; i <= ab[1]; i++) ids.push(i);
    if (o.vaivem && ids.length > 2) ids = ids.concat(ids.slice(1, -1).reverse());   // ida e volta (sem repetir as pontas)
    return ids;
  }
  function janelaExportar(formato) {
    soltaFlut(); $('popExp').classList.remove('on');
    if (formato) EXP.fmt = formato;
    var f = document.createElement('div'); f.className = 'cspFundo'; var j = document.createElement('div'); j.className = 'cspJan expJan'; f.appendChild(j);
    var h = document.createElement('h3'); h.textContent = 'Exportar “' + (D.nome || 'Sem nome') + '”'; j.appendChild(h);
    function linha(rot, el) { var l = document.createElement('label'); l.className = 'expLin'; var s = document.createElement('span'); s.textContent = rot; l.appendChild(s); l.appendChild(el); j.appendChild(l); return l; }
    function sel(ops, v) { var s = document.createElement('select'); ops.forEach(function (o) { var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; if (String(o[0]) === String(v)) op.selected = true; s.appendChild(op); }); return s; }
    function chk(v) { var c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!v; return c; }
    var sF = sel(EXP_FMT, EXP.fmt); linha('Formato', sF);
    var sE = sel([[0.25, '25%'], [0.5, '50%'], [1, '100%'], [2, '200%'], [3, '300%'], [4, '400%']], EXP.escala); var lE = linha('Tamanho', sE);
    var cT = chk(EXP.transp); var lT = linha('Fundo transparente', cT);
    var cR = chk(EXP.trecho && TRECHO); cR.disabled = !TRECHO; var lR = linha(TRECHO ? 'Só o trecho marcado (' + (trechoAB()[0] + 1) + '–' + (trechoAB()[1] + 1) + ')' : 'Só o trecho marcado (marque um trecho na linha do tempo)', cR);
    var cV = chk(EXP.vaivem); var lV = linha('Ida e volta (toca de trás pra frente no fim)', cV);
    /* pela câmera (28/12): só o que a câmera do Layout vê, com os movimentos dela (chaves) */
    var temCam = !!(window.EizouExtras && window.EizouExtras.cameraEm && window.EizouExtras.cameraEm(Q));
    var cCam = chk(EXP.camera && temCam); cCam.disabled = !temCam; linha(temCam ? 'Pela câmera (o que ela vê, com os movimentos)' : 'Pela câmera (ligue a câmera no Layout)', cCam);
    var sC = sel([[0, 'Automático'], [1, '1 (uma coluna)'], [4, '4'], [8, '8'], [9999, 'Tudo numa linha']], EXP.colunas); var lC = linha('Colunas da folha', sC);
    var info = document.createElement('p'); info.className = 'cspNota'; j.appendChild(info);
    function atualiza() {
      var o = le(), n = quadrosParaExportar(o).length, tm = tamExp(o), w = tm[0], hh = tm[1];
      lT.hidden = !!SEM_TRANSP[o.fmt]; lC.hidden = o.fmt !== 'sheet'; lV.hidden = o.fmt === 'sheet';
      info.textContent = n + ' quadros · ' + w + '×' + hh + ' px · ' + D.fps + ' fps' + (o.fmt === 'sheet' ? '' : ' · ' + (quadrosDur(o) / D.fps).toFixed(2).replace('.', ',') + ' s');
    }
    function le() { return { fmt: sF.value, escala: +sE.value, transp: cT.checked && !SEM_TRANSP[sF.value], trecho: cR.checked && !!TRECHO, vaivem: cV.checked && sF.value !== 'sheet', colunas: +sC.value, camera: cCam.checked && temCam }; }
    [sF, sE, cT, cR, cV, sC, cCam].forEach(function (el) { el.onchange = atualiza; });
    var bot = document.createElement('div'); bot.className = 'cspBot'; var esp = document.createElement('span'); esp.style.flex = '1'; bot.appendChild(esp);
    var bC = document.createElement('button'); bC.textContent = 'Cancelar'; bC.onclick = function () { f.remove(); }; bot.appendChild(bC);
    var bOk = document.createElement('button'); bOk.className = 'cspOk'; bOk.textContent = 'Exportar…'; bOk.onclick = function () { var o = le(); EXP = o; try { localStorage.setItem('eizou.exportar', JSON.stringify(o)); } catch (e) { /* esperado: sem localStorage */ } f.remove(); exportar(o); }; bot.appendChild(bOk);
    j.appendChild(bot);
    f.addEventListener('mousedown', function (e) { if (e.target === f) f.remove(); });
    f.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); f.remove(); } if (e.key === 'Enter') { e.preventDefault(); bOk.click(); } });
    document.body.appendChild(f); atualiza(); bOk.focus();
  }
  /* tamanho da saída: o papel, ou (pela câmera) a maior câmera do trecho na proporção da primeira */
  function camsExp(o) { if (!o.camera || !window.EizouExtras || !window.EizouExtras.cameraEm) return null; var ids = quadrosParaExportar(o), m = {}; ids.forEach(function (i) { if (!m[i]) m[i] = window.EizouExtras.cameraEm(i); }); return m[ids[0]] ? m : null; }
  function tamExp(o, cams) {
    cams = cams === undefined ? camsExp(o) : cams;
    if (!cams) return [Math.max(1, Math.round(D.w * o.escala)), Math.max(1, Math.round(D.h * o.escala))];
    var ids = quadrosParaExportar(o), r0 = cams[ids[0]], mw = 0; ids.forEach(function (i) { mw = Math.max(mw, cams[i].w); });
    var w = Math.max(2, Math.round(Math.min(mw, 4096) * o.escala)); w -= w % 2; var h = Math.max(2, Math.round(w * r0.h / r0.w)); h -= h % 2; return [w, h];
  }
  function quadrosDur(o) { return quadrosParaExportar(o).reduce(function (s, i) { return s + Math.max(1, +D.quadros[i].dur || 1); }, 0); }
  async function exportar(o) {
    if (!A) return; soltaFlut(); $('popExp').classList.remove('on');
    if (typeof o === 'string') o = Object.assign({}, EXP_PADRAO, { fmt: o });
    msg('Preparando…');
    var ids = quadrosParaExportar(o), cams = camsExp(o), tm = tamExp(o, cams), w = tm[0], h = tm[1], cheio = null;
    function cvDe(i) {
      var c = document.createElement('canvas'); c.width = w; c.height = h; var g = c.getContext('2d');
      if (!cams) { g.imageSmoothingEnabled = o.escala < 1; return compoe(i, c, !o.transp); }
      /* pela câmera: o quadro inteiro no tamanho do papel, depois recortado/girado/aproximado como a câmera vê */
      if (!cheio) { cheio = document.createElement('canvas'); cheio.width = D.w; cheio.height = D.h; }
      compoe(i, cheio, !o.transp);
      var r = cams[i], k = w / r.w;
      if (!o.transp) { g.fillStyle = D.fundo; g.fillRect(0, 0, w, h); }
      g.imageSmoothingQuality = 'high'; g.translate(w / 2, h / 2); g.scale(k, k); g.rotate(-(r.rot || 0) * Math.PI / 180); g.translate(-r.cx, -r.cy); g.drawImage(cheio, 0, 0);
      return c;
    }
    var qs = [];
    if (o.fmt === 'sheet') {
      var n = ids.length, col = o.colunas > 0 ? Math.min(o.colunas, n) : Math.ceil(Math.sqrt(n)), lin = Math.ceil(n / col);
      var fl = document.createElement('canvas'); fl.width = w * col; fl.height = h * lin; var gf = fl.getContext('2d');
      if (!o.transp) { gf.fillStyle = D.fundo; gf.fillRect(0, 0, fl.width, fl.height); }
      ids.forEach(function (qi, k) { gf.drawImage(cvDe(qi), (k % col) * w, Math.floor(k / col) * h); });
      qs.push({ png: await bytesDe(fl), dur: 1 });
      var rs = await A.exportar('sheet', nomeExp(), qs, D.fps, fl.width, fl.height);
      if (rs && (rs.ok || rs.msg)) msg(rs.ok ? 'Folha salva: ' + col + ' colunas × ' + lin + ' linhas, quadros de ' + w + '×' + h + ' px.' : rs.msg);
      return;
    }
    for (var k = 0; k < ids.length; k++) qs.push({ png: await bytesDe(cvDe(ids[k])), dur: D.quadros[ids[k]].dur });
    var r = await A.exportar(o.fmt, nomeExp(), qs, D.fps, w, h, { transp: !!o.transp });
    if (r && (r.ok || r.msg)) msg(r.msg || 'Pronto.');
  }

  /* ---------- barra de cima, lado, tira ---------- */
  /* ---------- sub-ferramentas (pincéis prontos), como no Clip Studio: cada ferramenta tem a sua lista, e cada pincel
   * lembra o tamanho e a opacidade (localStorage bancada.pinceis). Apertar a tecla da ferramenta de novo troca de pincel. */
  var PIN = (function () { try { return JSON.parse(localStorage.getItem('bancada.pinceis') || '{}'); } catch (e) { return {}; } })();
  PIN.atual = PIN.atual || {}; PIN.ajuste = PIN.ajuste || {};
  function guardaPin() { try { localStorage.setItem('bancada.pinceis', JSON.stringify(PIN)); } catch (e) { /* esperado: armazenamento cheio ou bloqueado */ } }
  function temPincel(f) { return /^(caneta|lapis|aero|borracha)$/.test(f); }
  function pincelAtual() {
    var lista = window.Pinceis.daFerr(ferr), p = window.Pinceis.porId(PIN.atual[ferr]) || lista[0] || window.Pinceis.LISTA[0];
    return p;
  }
  function usaPincel(p) {
    PIN.atual[p.ferr] = p.id; var aj = PIN.ajuste[p.id] || {};
    $('tam').value = aj.tam || p.tam; $('opac').value = aj.opac || p.opac;
    $('tamV').textContent = $('tam').value; $('opacV').textContent = $('opac').value + '%';
    $('nomeFerr').textContent = p.nome; guardaPin(); listaSubs();
  }
  function lembraAjuste() { if (!temPincel(ferr)) return; var p = pincelAtual(); PIN.ajuste[p.id] = { tam: +$('tam').value, opac: +$('opac').value }; guardaPin(); }
  function listaSubs() {
    var box = $('subs'); if (!box) return; box.textContent = '';
    if (!temPincel(ferr)) { var v = document.createElement('p'); v.className = 'subVazio'; v.textContent = 'Esta ferramenta não tem pincéis.'; box.appendChild(v); return; }
    var at = pincelAtual();
    window.Pinceis.daFerr(ferr).forEach(function (p) {
      var b = document.createElement('button'); b.className = 'subf' + (p.id === at.id ? ' on' : ''); b.title = p.d;
      var cv = document.createElement('canvas'); cv.width = 92; cv.height = 26; window.Pinceis.previa(p, cv, ferr === 'borracha' ? '#8a8f98' : '#1b1b22');
      var s = document.createElement('span'); s.textContent = p.nome;
      b.appendChild(s); b.appendChild(cv); b.onclick = function () { usaPincel(p); };
      if (p.csp) { b.title = p.d + ' · botão direito: tirar'; b.oncontextmenu = function (e) { e.preventDefault(); if (!A || !A.pincelApagar) return; A.pincelApagar(p.id).then(function () { window.Pinceis.tira(p.id); if (PIN.atual[ferr] === p.id) delete PIN.atual[ferr]; marcaFerr(); msg('Pincel tirado.'); }); }; }
      box.appendChild(b);
    });
    if (A && A.cspProcurar) { var imp = document.createElement('button'); imp.className = 'subImp'; imp.textContent = '＋ Importar do Clip Studio…'; imp.onclick = janelaCsp; box.appendChild(imp); }
  }
  /* janela "Importar do Clip Studio": acha sozinho os .sut (pasta do CSP, Downloads, Área de trabalho) e deixa marcar */
  function janelaCsp() {
    var fundo = document.createElement('div'); fundo.className = 'cspFundo';
    fundo.innerHTML = '<div class="cspJan"><h3>Importar pincéis do Clip Studio</h3><p class="cspNota">Procurando os pincéis (.sut) do Clip Studio no seu PC…</p><div class="cspLista"></div><div class="cspBot"><button data-a="todos">Marcar todos</button><button data-a="arquivo">Escolher arquivos…</button><span style="flex:1"></span><button data-a="fechar">Fechar</button><button data-a="ok" class="cspOk">Importar</button></div></div>';
    document.body.appendChild(fundo);
    var lista = fundo.querySelector('.cspLista'), nota = fundo.querySelector('.cspNota');
    var fecha = function () { fundo.remove(); };
    var importa = function (caminhos) {
      if (!caminhos.length) return msg('Marque pelo menos um pincel.');
      nota.textContent = 'Importando…';
      A.cspImportar(caminhos).then(function (r) {
        window.Pinceis.registra((r && r.novos) || []).then(function () { msg((r && r.msg) || 'Pronto.'); fecha(); if (r && r.novos && r.novos[0]) { ferr = r.novos[0].ferr; PIN.atual[ferr] = r.novos[0].id; } marcaFerr(); });
      });
    };
    fundo.onclick = function (e) {
      var a = e.target.dataset && e.target.dataset.a; if (e.target === fundo || a === 'fechar') return fecha();
      if (a === 'todos') [].forEach.call(lista.querySelectorAll('input'), function (i) { i.checked = true; });
      if (a === 'arquivo') A.cspEscolher().then(function (l) { if (l && l.length) importa(l); });
      if (a === 'ok') importa([].filter.call(lista.querySelectorAll('input'), function (i) { return i.checked; }).map(function (i) { return i.value; }));
    };
    A.cspProcurar().then(function (l) {
      l = Array.isArray(l) ? l : [];
      nota.textContent = l.length ? 'Achei ' + l.length + ' pincel(is). Marque os que quer trazer — entram parecidos (tamanho, opacidade, espaço, dureza e a ponta), não idênticos.' : 'Não achei pincéis do Clip Studio nas pastas de sempre. Use "Escolher arquivos…" para apontar os .sut.';
      l.forEach(function (x) {
        var r = document.createElement('label'); r.className = 'cspItem';
        var c = document.createElement('input'); c.type = 'checkbox'; c.value = x.caminho;
        var t = document.createElement('span'); t.textContent = x.nome; var s = document.createElement('small'); s.textContent = x.pasta; s.title = x.caminho;
        r.appendChild(c); r.appendChild(t); r.appendChild(s); lista.appendChild(r);
      });
    });
  }
  /* cursor do pincel (como nas opções do Clip Studio): 'ponto' = contorno + pontinho (padrão), 'nada' = só o contorno, 'cruz' = a cruz de antes */
  function modoCursor() { try { return localStorage.getItem('eizou.cursor') || 'ponto'; } catch (e) { return 'ponto'; /* esperado: sem localStorage */ } }
  function aplicaCursor() { tela.classList.toggle('semCruz', /^(caneta|lapis|aero|borracha)$/.test(ferr) && modoCursor() !== 'cruz'); }
  function trocaCursor(m) { try { localStorage.setItem('eizou.cursor', m); } catch (e) { /* esperado: sem localStorage */ } aplicaCursor(); desenha(); msg({ ponto: 'Cursor do pincel: contorno com um pontinho no meio.', nada: 'Cursor do pincel: só o contorno.', cruz: 'Cursor do pincel: cruz.' }[m]); }
  function marcaFerr() {
    aplicaCursor();
    [].forEach.call($('ferr').querySelectorAll('button'), function (b) { b.classList.toggle('on', b.dataset.f === ferr); }); tela.classList.toggle('mao', ferr === 'mao');
    if (temPincel(ferr)) usaPincel(pincelAtual()); else { $('nomeFerr').textContent = NOMEF[ferr] || ''; listaSubs(); }
  }
  function proximoPincel() { var l = window.Pinceis.daFerr(ferr); if (l.length < 2) return; var i = l.indexOf(pincelAtual()); usaPincel(l[(i + 1) % l.length]); msg(pincelAtual().nome); }
  FERR.forEach(function (f) {
    if (f === '-') { var sp = document.createElement('div'); sp.className = 'sepF'; $('ferr').appendChild(sp); return; }
    var b = document.createElement('button'); b.dataset.f = f[0]; b.title = f[2];
    b.innerHTML = '<svg viewBox="0 0 24 24">' + f[1] + '</svg>';
    b.onclick = function () { if (f[0] !== 'mover' && f[0] !== 'laco' && f[0] !== 'ret') soltaFlut(); ferr = f[0]; marcaFerr(); }; $('ferr').appendChild(b); });
  var corF = document.createElement('div'); corF.className = 'corF'; corF.title = 'Cor principal e de trás (X troca)'; corF.innerHTML = '<i class="c1"></i><i class="c2"></i>'; corF.onclick = function () { $('troca').click(); }; $('ferr').appendChild(corF);
  function corMostra() { corF.querySelector('.c1').style.background = $('cor1').value; corF.querySelector('.c2').style.background = $('cor2').value; $('corHex').textContent = $('cor1').value.toUpperCase(); rodaCor(); }
  PALETA.forEach(function (c) { var b = document.createElement('button'); b.style.background = c; b.title = c + ' (clique: principal · botão direito: de trás)'; b.onclick = function () { $('cor1').value = c; corMostra(); }; b.oncontextmenu = function (e) { e.preventDefault(); $('cor2').value = c; corMostra(); }; $('paleta').appendChild(b); });
  $('troca').onclick = function () { var a = $('cor1').value; $('cor1').value = $('cor2').value; $('cor2').value = a; corMostra(); };
  $('cor1').oninput = corMostra; $('cor2').oninput = corMostra;
  $('estab').oninput = function () { $('estabV').textContent = this.value; };
  /* roda de cor: anel do matiz + quadrado de saturação/brilho (desenhados aqui, sem imagem) */
  var RC = $('roda'), rc = RC.getContext('2d'), HSV = [0, 0, 0.1];
  function hsv2hex(h, s2, v) { var f = function (n) { var k = (n + h / 60) % 6; return v - v * s2 * Math.max(0, Math.min(k, 4 - k, 1)); }; return '#' + [f(5), f(3), f(1)].map(function (x) { return Math.round(x * 255).toString(16).padStart(2, '0'); }).join(''); }
  function hex2hsv(hx) { var n = parseInt(hx.slice(1), 16), r2 = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255, mx = Math.max(r2, g, b), mn = Math.min(r2, g, b), d = mx - mn, h = 0;
    if (d) { h = mx === r2 ? ((g - b) / d) % 6 : mx === g ? (b - r2) / d + 2 : (r2 - g) / d + 4; h *= 60; if (h < 0) h += 360; } return [h, mx ? d / mx : 0, mx]; }
  var RW = 200, RO = 98, RI = 80, QL = RI * 1.3;
  function rodaCor() {
    var cur = hex2hsv($('cor1').value); if (cur[1] > 0.02 && cur[2] > 0.02) HSV[0] = cur[0]; HSV[1] = cur[1]; HSV[2] = cur[2];
    rc.clearRect(0, 0, RW, RW);
    for (var a = 0; a < 360; a += 1) { rc.beginPath(); rc.strokeStyle = 'hsl(' + a + ',100%,50%)'; rc.lineWidth = RO - RI; rc.arc(100, 100, (RO + RI) / 2, (a - 90.6) * Math.PI / 180, (a - 89.2) * Math.PI / 180); rc.stroke(); }
    var x0 = 100 - QL / 2, y0 = 100 - QL / 2, gh = rc.createLinearGradient(x0, 0, x0 + QL, 0); gh.addColorStop(0, '#fff'); gh.addColorStop(1, 'hsl(' + HSV[0] + ',100%,50%)');
    rc.fillStyle = gh; rc.fillRect(x0, y0, QL, QL); var gv = rc.createLinearGradient(0, y0, 0, y0 + QL); gv.addColorStop(0, 'rgba(0,0,0,0)'); gv.addColorStop(1, '#000'); rc.fillStyle = gv; rc.fillRect(x0, y0, QL, QL);
    rc.lineWidth = 2; rc.strokeStyle = '#fff'; rc.beginPath(); var ha = (HSV[0] - 90) * Math.PI / 180; rc.arc(100 + Math.cos(ha) * (RO + RI) / 2, 100 + Math.sin(ha) * (RO + RI) / 2, (RO - RI) / 2 - 1, 0, 7); rc.stroke();
    rc.strokeStyle = HSV[2] > 0.55 ? '#000' : '#fff'; rc.beginPath(); rc.arc(x0 + HSV[1] * QL, y0 + (1 - HSV[2]) * QL, 5, 0, 7); rc.stroke();
  }
  var rodaArr = null;
  function rodaPega(ev) {
    var r2 = RC.getBoundingClientRect(), x = (ev.clientX - r2.left) * RW / r2.width, y = (ev.clientY - r2.top) * RW / r2.height, dx = x - 100, dy = y - 100, d = Math.hypot(dx, dy);
    if (!rodaArr) rodaArr = d >= RI - 2 ? 'anel' : 'quad';
    if (rodaArr === 'anel') { HSV[0] = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360; if (HSV[1] < 0.05) HSV[1] = 1; if (HSV[2] < 0.05) HSV[2] = 1; }
    else { HSV[1] = Math.max(0, Math.min(1, (x - (100 - QL / 2)) / QL)); HSV[2] = Math.max(0, Math.min(1, 1 - (y - (100 - QL / 2)) / QL)); }
    $('cor1').value = hsv2hex(HSV[0], HSV[1], HSV[2]); var h0 = HSV[0]; corMostra(); HSV[0] = h0; rodaCor2();
  }
  function rodaCor2() { var keep = HSV.slice(); rodaCor(); HSV = keep; }
  RC.addEventListener('pointerdown', function (ev) { RC.setPointerCapture(ev.pointerId); rodaArr = null; rodaPega(ev); });
  RC.addEventListener('pointermove', function (ev) { if (ev.buttons & 1) rodaPega(ev); });
  RC.addEventListener('pointerup', function () { rodaArr = null; });
  /* "Por camada" na linha do tempo (lembra a escolha) */
  try { if (localStorage.getItem('bancada.porCamada') !== '0') { $('porCamada').checked = true; document.body.classList.add('porCamada'); } } catch (e) { /* esperado: sem armazenamento */ }
  $('porCamada').onchange = function () { document.body.classList.toggle('porCamada', this.checked); try { localStorage.setItem('bancada.porCamada', this.checked ? '1' : '0'); } catch (e) { /* esperado: sem armazenamento */ } redimensiona(); grade(); };
  $('tam').oninput = function () { $('tamV').textContent = this.value; lembraAjuste(); };
  $('opac').oninput = function () { $('opacV').textContent = this.value + '%'; lembraAjuste(); };
  $('bNovo').onclick = function () { Promise.resolve(true).then(function (ok) { if (!ok) return; window.perguntaTexto('Projeto novo', '', { campos: [{ rotulo: 'Largura × altura do papel', valor: '1280x720', dica: 'ex.: 1920x1080' }, { rotulo: 'Quadros por segundo', valor: '12' }] }).then(function (v) {
    if (!v) return; var m = String(v[0]).match(/(\d{2,5})\s*[x×*]\s*(\d{2,5})/); var w = m ? Math.min(4096, +m[1]) : 1280, h = m ? Math.min(4096, +m[2]) : 720; forcaAba = true; if ($('gifBaixo')) $('gifBaixo').checked = false; novoProjeto(w, h, Math.max(1, Math.min(60, +v[1] || 12))); }); }); };
  $('bAbrir').onclick = listaProjetos;
  $('bSalvar').onclick = function () { salvar(); };
  $('bExp').onclick = function (e) { e.stopPropagation(); $('popExp').classList.toggle('on'); };
  [].forEach.call(document.querySelectorAll('[data-exp]'), function (b) { b.onclick = function () { janelaExportar(b.dataset.exp); }; });
  document.addEventListener('click', function () { $('popExp').classList.remove('on'); });
  /* (o nome do projeto agora fica na aba: clique nele = Salvar como…) */
  $('bDesf').onclick = desfaz; $('bRef').onclick = refaz;
  if ($('rVideo')) $('rVideo').onclick = videoParaQuadros;
  $('bGif').onclick = function () { window.RefGif.mostra(!window.RefGif.visivel()); };
  $('bAjuda').onclick = function () { $('ajudaPop').hidden = false; }; $('ajFecha').onclick = function () { $('ajudaPop').hidden = true; };
  $('abFecha').onclick = function () { $('abrirPop').hidden = true; }; $('abPasta').onclick = function () { if (A) A.pasta(''); };
  $('bNeb').onclick = async function () { if (!A) return; var r = await A.mandarNebulosa(D.nome, await bytesDe(compoe(Q, novoCv(), true))); msg((r && r.msg) || 'Pronto.'); };
  $('tPlay').onclick = tocar;
  $('fps').onchange = function () { D.fps = Math.max(1, Math.min(60, +this.value || 12)); this.value = D.fps; nomeTopo(); tira(); };
  $('cebola').onchange = desenha; $('cebN').onchange = desenha; $('cebOp').oninput = desenha; $('cebCor').onchange = desenha;
  $('gifBaixo').onchange = function () { desenha(); }; $('gifBaixoOp').oninput = function () { desenha(); };
  window.bancadaRefMudou = function () { if ($('gifBaixo').checked) desenha(); };
  $('mesa').onclick = function () { var id = D.quadros[Q].id; MESA = MESA === id ? null : id; this.classList.toggle('on', !!MESA); msg(MESA ? 'Quadro ' + (Q + 1) + ' na mesa de luz.' : 'Mesa de luz solta.'); desenha(); };
  $('decalca').onchange = function () { if (!this.checked) { decEdita = false; $('decMexe').classList.remove('on'); } else if (!$('cebola').checked) { $('cebola').checked = true; } desenha(); };
  $('decMexe').onclick = function () { decEdita = !decEdita; if (decEdita) { $('decalca').checked = true; $('cebola').checked = true; } this.classList.toggle('on', decEdita); msg(decEdita ? 'Arraste para mover o desenho da cebola; Shift + arrastar gira. Clique em ✋ de novo para voltar a desenhar.' : 'Pronto: desenhe o intermediário.'); desenha(); };
  $('decZera').onclick = function () { DEC = { '-1': { x: 0, y: 0, r: 0 }, '1': { x: 0, y: 0, r: 0 } }; desenha(); };
  $('folhear').addEventListener('pointerdown', function (e) { e.preventDefault(); folhearComeca(); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { $('folhear').addEventListener(ev, folhearPara); });
  $('qNovo').onclick = function () { novoQuadro(false); }; $('qDup').onclick = function () { novoQuadro(true); }; $('qDel').onclick = apagaQuadro;
  $('qMenos').onclick = function () { duracao(-1); }; $('qMais').onclick = function () { duracao(1); };

  /* ---------- teclado ---------- */
  document.addEventListener('keydown', function (e) {
    if (PN && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); if (e.key === 'Enter') aplicaPapel(); else fechaPapel(); return; }
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
    if (!$('abrirPop').hidden || !$('ajudaPop').hidden) { if (e.key === 'Escape') { $('abrirPop').hidden = true; $('ajudaPop').hidden = true; } return; }
    var k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'F9') { e.preventDefault(); if (!e.repeat) folhearComeca(); return; }   // segurar F9: folhear
    if (k === ' ' && !espaco) { espaco = true; tela.classList.add('mao'); e.preventDefault(); return; }
    if (ctrl && k === 'z') { e.preventDefault(); if (e.shiftKey) refaz(); else desfaz(); return; }
    if (ctrl && k === 'y') { e.preventDefault(); refaz(); return; }
    if (ctrl && k === 's') { e.preventDefault(); salvar(e.shiftKey); return; }
    if (ctrl && k === 'o') { e.preventDefault(); listaProjetos(); return; }
    if (ctrl && k === 'w') { e.preventDefault(); fechaDoc(DI); return; }
    if (ctrl && e.key === 'Tab' && DOCS.length > 1) { e.preventDefault(); trocaDoc((DI + (e.shiftKey ? DOCS.length - 1 : 1)) % DOCS.length); return; }
    if (ctrl && !e.shiftKey && k === 'n') { e.preventDefault(); $('bNovo').click(); return; }
    if (ctrl && k === 'c') { e.preventDefault(); copia(); return; }
    if (ctrl && e.shiftKey && k === 'v') { e.preventDefault(); colaNoLugar(); return; }
    if (ctrl && k === 'v') { e.preventDefault(); cola(); return; }
    if (ctrl && k === 't') { e.preventDefault(); CMD.mover(); return; }
    if (ctrl && e.altKey && (k === '0' || e.code === 'Digit0')) { e.preventDefault(); zoom100(); return; }   // 100% (Clip Studio)
    if (ctrl && (k === '0' || e.code === 'Digit0' || e.code === 'Numpad0')) { e.preventDefault(); cabe(); return; }
    if (ctrl && (k === '1' || e.code === 'Digit1' || e.code === 'Numpad1')) { e.preventDefault(); zoom100(); return; }
    if (ctrl && (k === '+' || k === '=' || k === ';' || e.code === 'NumpadAdd' || e.code === 'Equal')) { e.preventDefault(); zoomDegrau(1); return; }
    if (ctrl && (k === '-' || k === '_' || e.code === 'NumpadSubtract' || e.code === 'Minus')) { e.preventDefault(); zoomDegrau(-1); return; }
    if (ctrl && k === 'a') { e.preventDefault(); soltaFlut(); sel = { path: retPath(0, 0, D.w, D.h), bbox: { x: 0, y: 0, w: D.w, h: D.h } }; desenha(); return; }
    if (ctrl && k === 'd') { e.preventDefault(); if (flut) soltaFlut(); sel = null; desenha(); return; }
    if (ctrl && k === 'x') { e.preventDefault(); copia(); apagaSel(); return; }
    if (ctrl && e.shiftKey && k === 'n') { e.preventDefault(); $('cNova').click(); return; }
    if (ctrl && e.shiftKey && k === 'g') { e.preventDefault(); $('bGif').click(); return; }
    if (ctrl) return;
    if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); duracao(1); return; }
    if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); duracao(-1); return; }
    if (e.key === 'Enter') { if (sel || flut) soltaFlut(); else tocar(); e.preventDefault(); return; }
    if (e.key === 'Escape') { if (flut) soltaFlut(); else { sel = null; desenha(); } return; }
    if (e.key === 'Delete' && e.shiftKey) { apagaFora(); return; }
    if (e.key === 'Delete' && e.altKey) { e.preventDefault(); preenche(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !sel && !flut && focoTempo) { apagaQuadro(); msg('Desenho apagado (Ctrl+Z desfaz).'); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { apagaSel(); return; }
    if (k === ',') { vaiPara(Q - 1); return; } if (k === '.') { vaiPara(Q + 1); return; }
    if (e.shiftKey && k === 'n') { novoQuadro(false); return; }
    if (e.shiftKey && k === 'd') { novoQuadro(true); return; }
    if (e.shiftKey && k === 'r') { V.rot = 0; desenha(); return; }
    /* tamanho do pincel: [ e ] (no teclado ABNT2 a tecla do acento ´, ao lado, também diminui) · Alt+[ / Alt+] troca de camada */
    var menos = k === '[' || k === '{' || (k === 'dead' && e.code === 'BracketLeft'), mais = k === ']' || k === '}';
    if (e.altKey && (menos || mais)) { e.preventDefault(); var ic = D.camadas.findIndex(function (c) { return c.id === C; }), nc = D.camadas[ic + (mais ? 1 : -1)]; if (nc) { soltaFlut(); C = nc.id; camadas(); msg('Camada: ' + nc.nome); } return; }
    if (menos) { e.preventDefault(); mudaTam(-1); return; }
    if (mais) { e.preventDefault(); mudaTam(1); return; }
    /* sem Ctrl: + e - também aproximam e afastam (Krita/SAI); ← → andam pelos quadros; Home/End vão ao primeiro/último */
    if (k === '+' || k === '=' || e.code === 'NumpadAdd') { zoomDegrau(1); return; }
    if (k === '-' || e.code === 'NumpadSubtract') { zoomDegrau(-1); return; }
    if (e.key === 'ArrowLeft' && !flut) { e.preventDefault(); vaiPara(Q - 1); return; }
    if (e.key === 'ArrowRight' && !flut) { e.preventDefault(); vaiPara(Q + 1); return; }
    if (e.key === 'Home') { vaiPara(0); return; } if (e.key === 'End') { vaiPara(D.quadros.length - 1); return; }
    if (e.key === 'Tab') { e.preventDefault(); document.body.classList.toggle('soTela'); redimensiona(); return; }   // esconde os painéis (Clip Studio)
    if (k === 'x') { $('troca').click(); return; }
    if (k === 'o') { $('cebola').checked = !$('cebola').checked; desenha(); return; }
    if (k === 'f') { V.flip = !V.flip; desenha(); return; }
    if (k === 'r') { V.rot = (V.rot + 15) % 360; desenha(); return; }
    if (k === 'alt') { e.preventDefault(); return; }
    if (TECLA[k]) { if (TECLA[k] === ferr && temPincel(ferr)) { proximoPincel(); return; } if (TECLA[k] !== 'mover' && TECLA[k] !== 'laco' && TECLA[k] !== 'ret') soltaFlut(); ferr = TECLA[k]; marcaFerr(); }
  });
  /* ---------- atalhos trocáveis (27/12, pedido do Lucas: "alterar todos os atalhos do Eizou") ----------
   * Cada ação tem um atalho padrão (os de antes, quase todos do Clip Studio). A pessoa troca em Ajuda › Atalhos…; o
   * Eizou traduz a tecla nova para a padrão e manda para o mesmo código de sempre, e a tecla padrão antiga para de
   * valer (a não ser que outra ação use). Guardado em localStorage 'eizou.atalhos' { id: 'ctrl+k' | '' }. */
  var ATALHOS = [
    ['Ferramentas', [['caneta', 'Caneta', 'b'], ['lapis', 'Lápis', 'p'], ['aero', 'Aerógrafo', 'c'], ['borracha', 'Borracha', 'e'], ['balde', 'Balde', 'g'], ['conta', 'Conta-gotas', 'i'],
      ['laco', 'Laço', 'l'], ['ret', 'Seleção retangular', 'm'], ['varinha', 'Varinha mágica', 'w'], ['mover', 'Mover', 'v'], ['mao', 'Mão', 'h'], ['zoom', 'Lupa', 'z'],
      ['tamMenos', 'Pincel menor', '['], ['tamMais', 'Pincel maior', ']'], ['troca', 'Trocar as cores', 'x']]],
    ['Arquivo', [['novo', 'Projeto novo', 'ctrl+n'], ['abrir', 'Abrir', 'ctrl+o'], ['salvar', 'Salvar', 'ctrl+s'], ['salvarComo', 'Salvar como', 'ctrl+shift+s'], ['fechaAba', 'Fechar o projeto', 'ctrl+w'], ['proxAba', 'Próxima aba', 'ctrl+tab']]],
    ['Editar', [['desfaz', 'Desfazer', 'ctrl+z'], ['refaz', 'Refazer', 'ctrl+y'], ['recorta', 'Recortar', 'ctrl+x'], ['copia', 'Copiar', 'ctrl+c'], ['cola', 'Colar', 'ctrl+v'], ['colaNoLugar', 'Colar no mesmo lugar', 'ctrl+shift+v'],
      ['apagaSel', 'Apagar', 'delete'], ['apagaFora', 'Apagar fora da seleção', 'shift+delete'], ['preenche', 'Preencher com a cor', 'alt+delete'], ['tudo', 'Selecionar tudo', 'ctrl+a'], ['semSel', 'Tirar a seleção', 'ctrl+d'], ['transforma', 'Mudar tamanho e lugar', 'ctrl+t'], ['camadaNova', 'Camada nova', 'ctrl+shift+n']]],
    ['Animação', [['tocar', 'Tocar / parar', 'enter'], ['ant', 'Desenho anterior', ','], ['prox', 'Próximo desenho', '.'], ['qNovo', 'Desenho novo', 'shift+n'], ['qDup', 'Duplicar desenho', 'shift+d'],
      ['durMais', 'Durar um quadro a mais', 'alt+arrowup'], ['durMenos', 'Durar um quadro a menos', 'alt+arrowdown'], ['cebola', 'Papel vegetal (cebola)', 'o'], ['gif', 'GIF ref', 'ctrl+shift+g']]],
    ['Vista', [['cabe', 'Caber na tela', 'ctrl+0'], ['z100', 'Tamanho real (100%)', 'ctrl+1'], ['espelha', 'Espelhar', 'f'], ['gira', 'Girar 15°', 'r'], ['giraZero', 'Voltar o giro', 'shift+r'], ['soTela', 'Só a tela (esconde os painéis)', 'tab']]]];
  var AT_PADRAO = {}, AT_NOME = {}; ATALHOS.forEach(function (g) { g[1].forEach(function (a) { AT_PADRAO[a[0]] = a[2]; AT_NOME[a[0]] = a[1]; }); });
  function atMeus() { try { return JSON.parse(localStorage.getItem('eizou.atalhos') || '{}'); } catch (e) { return {}; /* esperado: sem localStorage */ } }
  function atDe(id) { var m = atMeus(); return id in m ? m[id] : AT_PADRAO[id]; }
  function comboDe(e) {
    var k = (e.key || '').toLowerCase(); if (k === ' ') k = 'space'; if (k === 'dead' && e.code === 'BracketLeft') k = '[';
    if (/^(control|shift|alt|meta)$/.test(k)) return '';
    return (e.ctrlKey || e.metaKey ? 'ctrl+' : '') + (e.shiftKey && k.length > 1 ? 'shift+' : e.shiftKey && /[a-z0-9]/.test(k) ? 'shift+' : '') + (e.altKey ? 'alt+' : '') + k;
  }
  function comboTxt(c) { if (!c) return '—'; return c.split('+').map(function (p) { return { ctrl: 'Ctrl', shift: 'Shift', alt: 'Alt', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', enter: 'Enter', delete: 'Del', tab: 'Tab', space: 'Espaço', escape: 'Esc' }[p] || (p.length === 1 ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1)); }).join('+'); }
  function eventoDe(c) {   // a tecla padrão como um evento de teclado, para o código de sempre tratar
    var p = c.split('+'), k = p.pop(), key = { enter: 'Enter', delete: 'Delete', tab: 'Tab', arrowup: 'ArrowUp', arrowdown: 'ArrowDown', space: ' ' }[k] || k;
    var code = /^[a-z]$/.test(k) ? 'Key' + k.toUpperCase() : /^[0-9]$/.test(k) ? 'Digit' + k : '';
    if (p.indexOf('shift') >= 0 && /^[a-z]$/.test(key)) key = key.toUpperCase();
    return new KeyboardEvent('keydown', { key: key, code: code, ctrlKey: p.indexOf('ctrl') >= 0, shiftKey: p.indexOf('shift') >= 0, altKey: p.indexOf('alt') >= 0, bubbles: true, cancelable: true });
  }
  var traduzindo = false;
  document.addEventListener('keydown', function (e) {
    if (traduzindo || $('atJan') && !$('atJan').hidden) return;
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
    var m = atMeus(); if (!Object.keys(m).length) return;
    var c = comboDe(e); if (!c) return;
    var id = Object.keys(m).filter(function (k) { return m[k] === c; })[0];
    if (id && AT_PADRAO[id] && AT_PADRAO[id] !== c) { e.preventDefault(); e.stopImmediatePropagation(); traduzindo = true; try { document.dispatchEvent(eventoDe(AT_PADRAO[id])); } finally { traduzindo = false; } return; }
    var dono = Object.keys(AT_PADRAO).filter(function (k) { return AT_PADRAO[k] === c; })[0];
    if (dono && dono in m && m[dono] !== c && !id) { e.preventDefault(); e.stopImmediatePropagation(); }   // a tecla padrão de uma ação que mudou de tecla não vale mais
  }, true);
  function atualizaKbd() {
    var porCmd = { novo: 'novo', abrir: 'abrir', salvar: 'salvar', salvarComo: 'salvarComo', fechaAba: 'fechaAba', desfaz: 'desfaz', refaz: 'refaz', recorta: 'recorta', copia: 'copia', cola: 'cola', colaNoLugar: 'colaNoLugar', apagaSel: 'apagaSel', apagaFora: 'apagaFora', preenche: 'preenche', transforma: 'mover', qNovo: 'qNovo', qDup: 'qDup', durMais: 'qMais', durMenos: 'qMenos', tocar: 'tocar', cebola: 'cebola', cabe: 'cabe', z100: 'zoom100', espelha: 'espelha', gira: 'gira', giraZero: 'giraZero', gif: 'gif' };
    Object.keys(porCmd).forEach(function (id) { var b = document.querySelector('#menu [data-cmd="' + porCmd[id] + '"] kbd'); if (b) b.textContent = comboTxt(atDe(id)); });
    [].forEach.call(document.querySelectorAll('#ferr button'), function (b) { var f = b.dataset.f; if (AT_PADRAO[f]) b.title = (NOMEF[f] || f) + ' (' + comboTxt(atDe(f)) + ')'; });
  }
  function janelaAtalhos() {
    var f = $('atJan');
    if (!f) {
      f = document.createElement('div'); f.id = 'atJan'; f.className = 'cspFundo';
      f.innerHTML = '<div class="cspJan atCx"><h3>Atalhos do Eizou</h3><p class="cspNota">Clique no atalho e aperte a tecla nova. Esc cancela; Backspace deixa sem atalho.</p><input id="atBusca" placeholder="Procurar ação…"><div id="atLista" class="cspLista"></div><div class="cspBot"><button id="atPadrao">Voltar todos ao padrão</button><span style="flex:1"></span><button id="atOk" class="cspOk">Fechar</button></div></div>';
      document.body.appendChild(f);
      $('atOk').onclick = function () { f.hidden = true; };
      $('atPadrao').onclick = function () { try { localStorage.removeItem('eizou.atalhos'); } catch (e) { /* esperado: sem localStorage */ } listaAt(); atualizaKbd(); msg('Atalhos de volta ao padrão.'); };
      $('atBusca').oninput = listaAt;
    }
    f.hidden = false; $('atBusca').value = ''; listaAt(); setTimeout(function () { $('atBusca').focus(); }, 0);
  }
  function listaAt() {
    var box = $('atLista'), q = ($('atBusca').value || '').toLowerCase(); box.textContent = '';
    ATALHOS.forEach(function (g) {
      var itens = g[1].filter(function (a) { return !q || a[1].toLowerCase().indexOf(q) >= 0; }); if (!itens.length) return;
      var h = document.createElement('div'); h.className = 'atGrupo'; h.textContent = g[0]; box.appendChild(h);
      itens.forEach(function (a) {
        var lin = document.createElement('div'); lin.className = 'atLin';
        var nm = document.createElement('span'); nm.textContent = a[1]; lin.appendChild(nm);
        var b = document.createElement('button'); b.className = 'atTecla' + (atDe(a[0]) !== a[2] ? ' mudou' : ''); b.textContent = comboTxt(atDe(a[0]));
        b.onclick = function () { pegaTecla(a[0], b); }; lin.appendChild(b);
        var v = document.createElement('button'); v.className = 'atVolta'; v.title = 'Voltar ao padrão (' + comboTxt(a[2]) + ')'; v.textContent = '↺'; v.hidden = atDe(a[0]) === a[2];
        v.onclick = function () { var m = atMeus(); delete m[a[0]]; gravaAt(m); listaAt(); }; lin.appendChild(v);
        box.appendChild(lin);
      });
    });
  }
  function gravaAt(m) { try { localStorage.setItem('eizou.atalhos', JSON.stringify(m)); } catch (e) { /* esperado: sem localStorage */ } atualizaKbd(); }
  function pegaTecla(id, b) {
    b.textContent = 'Aperte a tecla…'; b.classList.add('ouvindo');
    var ouve = function (e) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.key === 'Escape') { fim(); listaAt(); return; }
      var c = e.key === 'Backspace' ? '' : comboDe(e); if (c === null || (e.key !== 'Backspace' && !c)) return;
      var m = atMeus(), outro = c && Object.keys(AT_PADRAO).filter(function (k) { return k !== id && atDe(k) === c; })[0];
      if (outro) { m[outro] = ''; msg('“' + comboTxt(c) + '” era de “' + AT_NOME[outro] + '”: agora é de “' + AT_NOME[id] + '” (a outra ficou sem atalho).'); }
      if (c === AT_PADRAO[id]) delete m[id]; else m[id] = c;
      gravaAt(m); fim(); listaAt();
    };
    var fim = function () { document.removeEventListener('keydown', ouve, true); };
    document.addEventListener('keydown', ouve, true);
  }
  document.addEventListener('keyup', function (e) { if (e.key === 'F9') folhearPara(); if (e.key === ' ') { espaco = false; tela.classList.toggle('mao', ferr === 'mao'); } if (e.key === 'Alt') e.preventDefault(); });
  window.addEventListener('resize', redimensiona);
  window.addEventListener('beforeunload', function (e) { if (SUJ.size && D.nome && A) { salvar(); } });
  setInterval(function () { if (SUJ.size && D.nome && A && !traco && !arr) salvar(); }, 3 * 60 * 1000);   // salva sozinho a cada 3 min (projeto com nome)

  /* ---------- começo ---------- */
  /* menu de cima: clique abre, passar o mouse troca entre os menus enquanto um está aberto */
  var menuAberto = false;
  [].forEach.call(document.querySelectorAll('#menu .mi'), function (mi) {
    mi.querySelector('span').onclick = function (e) { e.stopPropagation(); var on = !mi.classList.contains('abre'); fechaMenus(); if (on) { mi.classList.add('abre'); menuAberto = true; } };
    mi.onmouseenter = function () { if (menuAberto) { fechaMenus(); mi.classList.add('abre'); menuAberto = true; } };
  });
  function fechaMenus() { menuAberto = false; [].forEach.call(document.querySelectorAll('#menu .mi'), function (m) { m.classList.remove('abre'); }); }
  document.addEventListener('mousedown', function (e) { if (!e.target.closest('#menu')) fechaMenus(); });
  var CMD = { leitorFlut: function () { if (A && A.leitorFlutuante) A.leitorFlutuante(); }, video: videoParaQuadros, cenasVideo: janelaVideo, curPonto: function () { trocaCursor('ponto'); }, curNada: function () { trocaCursor('nada'); }, curCruz: function () { trocaCursor('cruz'); }, abrirFora: abrirDeFora, fechaAba: function () { fechaDoc(DI); }, recorta: recorta, colaNoLugar: colaNoLugar, copias: janelaCopias, simetria: trocaSimetria,
    mover: function () { if (!sel && !flut) sel = { path: retPath(0, 0, D.w, D.h), bbox: { x: 0, y: 0, w: D.w, h: D.h } }; levanta(); ferr = 'mover'; marcaFerr(); desenha(); msg('Arraste para mover; a alça do canto muda o tamanho. Enter solta.'); }, preenche: preenche, apagaFora: apagaFora,
    trH: function () { transforma('h'); }, trV: function () { transforma('v'); }, trD: function () { transforma('d'); }, trE: function () { transforma('e'); },
    brilhoOp: brilhoOpacidade, corDesenho: paraCorDesenho, resolucao: mudaResolucao,
    papel: function () { abrePapel(); },
    recortaSel: recortaParaSel, pD: function () { giraPapel('d'); }, pE: function () { giraPapel('e'); }, p180: function () { giraPapel('180'); }, pH: function () { giraPapel('h'); }, pV: function () { giraPapel('v'); },
    limpaHist: function () { U = []; RF = []; msg('Histórico de desfazer limpo.'); }, tamMenos: function () { mudaTam(-1); }, tamMais: function () { mudaTam(1); }, corTela: pegaCorTela, novo: function () { $('bNovo').click(); }, abrir: listaProjetos, salvar: function () { salvar(); }, salvarComo: function () { salvar(true); },
    'exp-gif': function () { janelaExportar('gif'); }, 'exp-mp4': function () { janelaExportar('mp4'); }, 'exp-png': function () { janelaExportar('png'); }, 'exp-mais': function () { janelaExportar(); }, pasta: function () { if (A) A.pasta(''); },
    desfaz: desfaz, refaz: refaz, copia: copia, cola: cola, apagaSel: apagaSel, qNovo: function () { novoQuadro(false); }, qDup: function () { novoQuadro(true); }, qDel: apagaQuadro,
    qMais: function () { duracao(1); }, qMenos: function () { duracao(-1); }, tocar: tocar, cebola: function () { $('cebola').checked = !$('cebola').checked; desenha(); },
    cNova: function () { $('cNova').click(); }, cDup: function () { $('cDup').click(); }, cDel: function () { $('cDel').click(); }, solta: soltaFlut, semSel: function () { flut ? soltaFlut() : (sel = null, desenha()); },
    cabe: cabe, zoomMais: function () { zoomDegrau(1); }, zoomMenos: function () { zoomDegrau(-1); }, zoom100: zoom100,
    espelha: function () { V.flip = !V.flip; desenha(); }, gira: function () { V.rot = (V.rot + 15) % 360; desenha(); }, giraZero: function () { V.rot = 0; desenha(); },
    /* "print de vídeo" (28/12): grava um pedaço da tela, vira GIF e volta pelo mesmo caminho do GIF da Galeria (aoRef) */
    gravarTela: function () { if (!A || !A.gravarTela) { msg('Gravar a tela só funciona no programa.'); return; } msg('Escolha o pedaço da tela…'); A.gravarTela({ segundos: 5 }).then(function (r) { if (r && !r.ok && !r.cancelado) msg(r.msg || 'Não consegui gravar.'); else if (r && r.ok) msg('Gravado: ' + r.nome); }); },
    gifQuadros: function () { if (!A || !A.escolherRef) return; A.escolherRef().then(function (l) { var g = (l || []).find(function (x) { return /\.gif$/i.test(x.nome); }); if (g) gifParaQuadros(g.nome, g.bytes); else if (l && l.length) msg('Escolha um arquivo .gif.'); }); },
    gif: function () { $('bGif').click(); }, nebulosa: function () { $('bNeb').click(); }, ajuda: function () { $('ajudaPop').hidden = false; }, atalhos: janelaAtalhos };
  [].forEach.call(document.querySelectorAll('#menu [data-cmd]'), function (b) { b.onclick = function () { fechaMenus(); var f = CMD[b.dataset.cmd]; if (f) f(); }; });
  /* roda do Du-Du aberta em cima da Bancada (27/12): ferramentas e comandos daqui (windows.js RODA_ACOES.bancada) */
  if (window.api && window.api.roda && window.api.roda.aoAcao) window.api.roda.aoAcao(function (a) {
    if (NOMEF[a]) { ferr = a; marcaFerr(); msg(NOMEF[a]); return; }
    var f = CMD[a]; if (f) f();
  });
  novoProjeto(1280, 720, 12); menuRecentes(); marcaFerr(); atualizaKbd(); corMostra(); redimensiona();
  if (A) {
    A.info().then(function (i) { DUDU = !!(i && i.dudu); document.body.classList.toggle('dudu', DUDU); }).catch(function () { /* esperado: versão antiga */ });
    if (A.pinceis) A.pinceis().then(function (l) { return window.Pinceis.registra(Array.isArray(l) ? l : []); }).then(function () { if (temPincel(ferr)) listaSubs(); }).catch(function () { /* esperado: sem pincéis importados */ });   // pincéis do Clip Studio já importados
    A.aoRef(function (arqs) { A.lerRef(arqs).then(async function (l) { if (!l || !l.length) return; await window.RefGif.abrir(l); if (l.length === 1 && /\.gif$/i.test(l[0].nome)) abrirGifComo(l[0].nome, l[0].bytes); }); });   // GIF vindo da Galeria: abre no GIF ref e pergunta como estudar
  }
  /* ponte para os módulos de extras/ (28/12): eles leem o projeto e a vista, mas não mexem no desenho */
  window.EizouAPI = { D: function () { return D; }, V: function () { return V; }, Q: function () { return Q; }, vaiPara: function (i) { vaiPara(i); }, desenha: desenha, noPapel: noPapel, vista: vistaRaw,
    gestoFolha: function (ev) { return !!(ev && (ev.button === 1 || (ev.button === 0 && (espaco || (ev.getModifierState && ev.getModifierState(' ')))))); },
    moveVista: function (dx, dy) { V.x += +dx || 0; V.y += +dy || 0; desenha(); },
    compoe: function (qi, cv, fundo) { return compoe(qi, cv, fundo); }, msg: msg, tocando: function () { return tocando; },
    guardaEst: guardaEst, marcaEst: marcaEst, nid: nid, trecho: function () { return TRECHO ? trechoAB() : null; } };
  window.__bancada = { celula: function () { return celula(Q, C); }, estado: function () { return { D: D, Q: Q, C: C, cel: CEL.size, suj: SUJ.size }; }, novoProjeto: novoProjeto, novoQuadro: novoQuadro, balde: balde };   // testes
})();
