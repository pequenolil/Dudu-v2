/* Tracking das réguas › etapas 1, 2 e 3 (30/12/2026): seção "Acompanhar a folha" no painel.
 * - Etapa 1: testa a captura da janela do Clip (UMA foto, mede os tempos, salva e fecha o fluxo).
 * - Etapa 2: "Realinhar com 2 cliques": marca 2 pontos na folha, mexe/zoom no Clip e marca os mesmos 2.
 * - Etapa 3: acompanhamento automático no Clip: marca a área, abre UM fluxo da janela, lê o título/zoom a cada
 *   ~150 ms, tira fotos da área a cada ~100 ms, roda o rastreio-nucleo.js num worker e aplica a transformação T.
 *   A transformação T fica só na memória (app.js); aqui ficam cliques, área, estado e o motor do acompanhamento. */
(function () {
  'use strict';
  var R = window.reguasApi;
  if (!R || !window.EizouExtras || !R.rastreioFonte) return;
  var Nucleo = window.RastreioNucleo || null;
  function leTitulo(t) { return Nucleo && Nucleo.leTitulo ? Nucleo.leTitulo(t) : null; }

  var estado = null, visor = null, botao = null, ocupado = false;
  var alinhaEst = null, btnAlinhar = null, btnNormal = null, apiRef = null;
  var alinha = null;   // { fase: 1 | 2 | 'feito', velhos: [{x,y,sx,sy}], novos: [{x,y,sx,sy}], armado }
  var MIN_PONTOS = 8;  // pixels de tela: mais perto que isso não dá direção certa

  function mostra(texto, cor) {
    if (!estado) return;
    estado.textContent = texto;
    estado.style.color = cor || '';
  }

  function esperaQuadro(v) {
    return new Promise(function (ok, erro) {
      var feito = false;
      var t = setTimeout(function () { if (!feito) { feito = true; erro(new Error('A janela do Clip não entregou imagem em 5 s.')); } }, 5000);
      var fim = function () { if (feito) return; feito = true; clearTimeout(t); ok(); };
      var falha = function () { if (feito) return; feito = true; clearTimeout(t); erro(new Error('O fluxo da janela deu erro.')); };
      if (v.requestVideoFrameCallback) { try { v.requestVideoFrameCallback(fim); } catch (e) { /* esperado: sem requestVideoFrameCallback */ } }
      v.onloadeddata = fim;
      v.onerror = falha;
    });
  }

  function testar() {
    if (ocupado) return;
    ocupado = true;
    if (botao) botao.disabled = true;
    if (visor) { visor.removeAttribute('src'); visor.style.display = 'none'; }
    mostra('Procurando a janela do Clip Studio…');
    var t0 = performance.now(), t1 = 0, t2 = 0, t3 = 0, t4 = 0;
    var fluxo = null, v = null;
    R.rastreioFonte().then(function (f) {
      t1 = performance.now();
      if (!f || !f.ok) throw new Error((f && f.msg) || 'Não achei a janela do Clip Studio aberta.');
      mostra('Abrindo a captura de “' + f.nome + '”…');
      return navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: f.id, maxFrameRate: 30 } }
      }).then(function (s) {
        fluxo = s; t2 = performance.now();
        v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.srcObject = fluxo;
        var tocando = v.play();
        if (tocando && tocando.catch) tocando.catch(function () { /* esperado: se não tocar, o primeiro quadro ainda avisa */ });
        return esperaQuadro(v);
      }).then(function () {
        t3 = performance.now();
        var cv = document.createElement('canvas');
        cv.width = v.videoWidth || v.clientWidth; cv.height = v.videoHeight || v.clientHeight;
        if (!cv.width || !cv.height) throw new Error('A janela do Clip veio sem tamanho.');
        cv.getContext('2d').drawImage(v, 0, 0);
        var url = cv.toDataURL('image/png');
        t4 = performance.now();
        if (fluxo) { fluxo.getTracks().forEach(function (tr) { tr.stop(); }); fluxo = null; }
        return R.rastreioSalvar(url).then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.msg) || 'Não consegui salvar a foto.');
          if (visor) { visor.src = url; visor.style.display = 'block'; }
          var ms = function (a, b) { return Math.round(b - a) + ' ms'; };
          mostra('Foto salva (' + cv.width + '×' + cv.height + '). Tempos: janela ' + ms(t0, t1) + ' · fluxo ' + ms(t1, t2) + ' · 1º quadro ' + ms(t2, t3) + ' · foto ' + ms(t3, t4) + ' · total ' + ms(t0, t4) + '.\n' + r.caminho, 'var(--tx2)');
        });
      });
    }).catch(function (e) {
      mostra('Não deu: ' + ((e && e.message) || e), '#ff7b8a');
    }).then(function () {
      if (fluxo) { try { fluxo.getTracks().forEach(function (tr) { tr.stop(); }); } catch (_) { /* esperado: fluxo já encerrado */ } }
      if (v) { try { v.pause(); v.srcObject = null; } catch (_) { /* esperado: vídeo já descartado */ } }
      ocupado = false;
      if (botao) botao.disabled = false;
    });
  }

  /* ---------- realinhar com 2 cliques (etapa 2) ---------- */
  /* a1, a2 = primeiros cliques em pixels da folha (já sem T); b1, b2 = segundos cliques em pixels da tela.
   * e = distância nova ÷ distância antiga; x = b1.x - e * a1.x (igual para y). */
  function realinha(a1, a2, b1, b2) {
    var da = Math.hypot(a2.x - a1.x, a2.y - a1.y), db = Math.hypot(b2.x - b1.x, b2.y - b1.y);
    if (!(da > 1e-6) || !(db > 1e-6)) return null;
    var e = db / da;
    if (!isFinite(e) || !(e > 0)) return null;
    return { e: e, x: b1.x - e * a1.x, y: b1.y - e * a1.y };
  }

  /* 30/12: avisa quando o "realinhar" deu praticamente o mesmo T de antes
   * (ex.: clicou de novo em cima dos pontinhos antigos, sem o desenho estar ali). */
  function mesmoAlinhamento(a, b) {
    if (!a || !b || !(b.e > 0)) return false;
    return Math.abs(a.e / b.e - 1) < 0.005 && Math.hypot(a.x - b.x, a.y - b.y) < 2;
  }

  function tAtual() { return window.Reguas && window.Reguas.T ? window.Reguas.T() : { e: 1, x: 0, y: 0 }; }

  function formataT(t) {
    var f = function (n) { return (Math.round(n * 100) / 100).toString().replace('.', ','); };
    return 'aumento ' + f(t.e) + '× · deslocamento (' + Math.round(t.x) + ', ' + Math.round(t.y) + ') px';
  }

  function ativo() { return !!alinha && (alinha.fase === 1 || alinha.fase === 2); }

  function sincAlinha() {
    if (btnAlinhar) {
      btnAlinhar.textContent = ativo() ? 'Cancelar realinhamento' : 'Realinhar com 2 cliques';
      btnAlinhar.classList.toggle('on', ativo());
    }
    if (!alinhaEst) return;
    if (alinha && alinha.fase === 1) alinhaEst.textContent = 'Clique o ponto ' + (alinha.velhos.length + 1) + ' de 2 na folha. Esc cancela.';
    else if (alinha && alinha.fase === 2) alinhaEst.textContent = alinha.novos.length
      ? 'Agora clique o mesmo ponto 2 do desenho, onde ele está agora. Esc cancela.'
      : 'No Clip, mova ou dê zoom. Ao voltar para ajustar, clique o mesmo ponto 1 do desenho, onde ele está agora (o amarelo tracejado é só onde ele estava antes). Esc cancela.';
    else if (alinha && alinha.fase === 'feito') alinhaEst.textContent = 'Alinhado: ' + formataT(tAtual()) + '.';
    else {
      var t = tAtual();
      alinhaEst.textContent = (Math.abs(t.e - 1) < 1e-4 && Math.abs(t.x) < 1e-4 && Math.abs(t.y) < 1e-4) ? 'Alinhamento normal (sem transformação).' : 'Alinhado: ' + formataT(t) + '.';
    }
    alinhaEst.style.color = '';
  }

  function desenha(api) { if (api) api.desenha(); }

  function cancelaAlinhar(api, texto) {
    var eraArmado = !!(alinha && alinha.armado);
    alinha = null;
    if (eraArmado && api && api.tampa) api.tampa(null);
    sincAlinha();
    if (api) { desenha(api); if (texto) api.msg(texto); }
  }

  function guardaPrimeiro(api, p, ev) {
    var c = { x: p.x, y: p.y, sx: ev.clientX, sy: ev.clientY };
    alinha.velhos.push(c);
    sincAlinha();
    desenha(api);
  }

  function guardaSegundo(api, p, ev) {
    var c = { x: p.x, y: p.y, sx: ev.clientX, sy: ev.clientY };
    var a1 = alinha.velhos[0], a2 = alinha.velhos[1];
    var novo = realinha({ x: a1.x, y: a1.y }, { x: a2.x, y: a2.y }, { x: alinha.novos[0].sx, y: alinha.novos[0].sy }, { x: c.sx, y: c.sy });
    if (!novo) { api.msg('Não deu para calcular: os pontos estão quase no mesmo lugar. Clique de novo o ponto 2.'); return; }
    if (mesmoAlinhamento(novo, alinha.tAntes)) {
      alinha.novos = [];
      sincAlinha();
      desenha(api);
      api.msg('Nada mudou: os pontos novos ficaram no mesmo lugar dos antigos. Se a folha mudou no Clip, clique os mesmos pontos do desenho onde eles estão agora (não no pontinho amarelo).');
      return;
    }
    alinha.novos.push(c);
    if (!window.Reguas || !window.Reguas.aplicaT || !window.Reguas.aplicaT(novo)) { cancelaAlinhar(api, 'Não deu para aplicar o alinhamento.'); return; }
    alinha.fase = 'feito';
    alinha.armado = false;
    if (api.tampa) api.tampa(null);
    var feito = alinha;
    setTimeout(function () {
      if (alinha === feito) { alinha = null; sincAlinha(); if (apiRef) desenha(apiRef); }   // tira os pontinhos depois de 4 s
    }, 4000);
    sincAlinha();
    desenha(api);
    api.msg('Alinhado: ' + formataT(novo) + '.');
  }

  function clicar(api, p, ev) {
    if (!alinha) return;
    if (alinha.fase === 1) {
      if (!alinha.velhos.length) { guardaPrimeiro(api, p, ev); return; }
      if (Math.hypot(ev.clientX - alinha.velhos[0].sx, ev.clientY - alinha.velhos[0].sy) < MIN_PONTOS) {
        api.msg('Os dois pontos estão muito perto. Clique o ponto 2 mais longe do 1.');
        return;
      }
      guardaPrimeiro(api, p, ev);
      alinha.fase = 2; alinha.novos = []; alinha.armado = false;
      sincAlinha();
      desenha(api);
      api.msg('Pontos 1 e 2 guardados. Mova ou dê zoom no Clip e volte para ajustar (Ctrl+Alt+R duas vezes ou Ctrl+Alt+E) para clicar os mesmos 2 pontos.');
      if (R.editar) R.editar(false);   // devolve o clique para o Clip
      return;
    }
    if (alinha.fase === 2) {
      if (!alinha.novos.length) { alinha.novos.push({ x: p.x, y: p.y, sx: ev.clientX, sy: ev.clientY }); sincAlinha(); desenha(api); return; }
      if (Math.hypot(ev.clientX - alinha.novos[0].sx, ev.clientY - alinha.novos[0].sy) < MIN_PONTOS) {
        api.msg('Os dois pontos estão muito perto. Clique o ponto 2 mais longe do 1.');
        return;
      }
      guardaSegundo(api, p, ev);
    }
  }

  function arma(api) {
    if (!alinha || !api) return;
    alinha.armado = true;
    api.tampa(function (tipo, p, ev) {
      if (tipo !== 'down' || !alinha) return;
      clicar(api, p, ev);
    }, 'crosshair');
  }

  function iniciaAlinhar(api) {
    if (!api) return;
    if (ativo()) { cancelaAlinhar(api, 'Realinhamento cancelado.'); return; }
    if (trLigado) desligaAcompanha(api, true);
    if (trMarcando) cancelaMarcar(api, null);
    alinha = { fase: 1, velhos: [], novos: [], armado: false, tAntes: tAtual() };
    arma(api);
    sincAlinha();
    desenha(api);
    api.msg('Realinhar: clique 2 pontos fáceis de achar na folha e que continuem visíveis depois de mexer no Clip (o 1º agora). Esc cancela.');
  }

  function desenhaMarcas(tx, api, z) {
    if (!alinha || !alinha.velhos || !alinha.velhos.length) return;
    var zz = z || 1, lw = 1 / zz, t = tAtual();
    function ponto(x, y, n, cor, corTexto, raio) {
      tx.save();
      tx.beginPath(); tx.arc(x, y, raio / zz, 0, Math.PI * 2);
      tx.globalAlpha = 0.92; tx.fillStyle = cor; tx.fill();
      tx.globalAlpha = 1; tx.lineWidth = 2 * lw; tx.strokeStyle = '#1b1b24'; tx.stroke();
      tx.fillStyle = corTexto;
      tx.font = '700 ' + (12 / zz) + 'px "Segoe UI",sans-serif';
      tx.textAlign = 'center'; tx.textBaseline = 'middle';
      tx.fillText(String(n), x, y + 0.5 / zz);
      tx.restore();
    }
    function pontoAntigo(x, y, n) {
      tx.save();
      tx.beginPath(); tx.arc(x, y, 11 / zz, 0, Math.PI * 2);
      tx.setLineDash([4 * lw, 3 * lw]);
      tx.globalAlpha = 0.85; tx.lineWidth = 2 * lw; tx.strokeStyle = '#d6aa28'; tx.stroke();
      tx.setLineDash([]); tx.globalAlpha = 1;
      tx.fillStyle = '#1b1b24';
      tx.font = '600 ' + (11 / zz) + 'px "Segoe UI",sans-serif';
      tx.textAlign = 'center'; tx.textBaseline = 'middle';
      tx.fillText(String(n), x, y + 0.5 / zz);
      tx.font = '600 ' + (9 / zz) + 'px "Segoe UI",sans-serif';
      var tw = tx.measureText('antes').width + 8 / zz;
      tx.fillStyle = 'rgba(20,20,28,.78)';
      tx.fillRect(x - tw / 2, y + 15 / zz, tw, 12 / zz);
      tx.fillStyle = '#ffe08a';
      tx.fillText('antes', x, y + 21.5 / zz);
      tx.restore();
    }
    if (alinha.fase === 2) alinha.velhos.forEach(function (c, i) { pontoAntigo(c.x, c.y, i + 1); });
    else if (alinha.fase === 1) alinha.velhos.forEach(function (c, i) { ponto(c.x, c.y, i + 1, '#ffd24a', '#1b1b24', 12); });
    (alinha.novos || []).forEach(function (c, i) {
      var p = { x: (c.sx - t.x) / t.e, y: (c.sy - t.y) / t.e };
      ponto(p.x, p.y, i + 1, '#57a8ff', '#ffffff', 10);
    });
  }

  /* ---------- acompanhamento automático (etapa 3) ---------- */
  /* Contas puras (também usadas nos testes) */
  function compoeT(a, b) {   // a depois de b: a(b(p))
    if (!a || !b) return null;
    return { e: a.e * b.e, x: a.e * b.x + a.x, y: a.e * b.y + a.y };
  }
  function inverteT(t) {
    if (!t || !(t.e > 0) || !isFinite(t.e) || !isFinite(t.x) || !isFinite(t.y)) return null;
    return { e: 1 / t.e, x: -t.x / t.e, y: -t.y / t.e };
  }
  /* r = resultado do núcleo (foto inicial → foto atual, em pixels físicos). ofs = canto da área marcada em
   * pixels físicos desde o canto do monitor. sf = escala do Windows. base = T que valia quando a foto inicial foi tirada. */
  function converteT(r, ofs, sf, base) {
    if (!r || !(r.escala > 0) || !isFinite(r.escala) || !isFinite(r.x) || !isFinite(r.y) || !(sf > 0) || !isFinite(sf)) return null;
    var S = {
      e: r.escala,
      x: (r.x + (ofs && ofs.x ? ofs.x : 0) * (1 - r.escala)) / sf,
      y: (r.y + (ofs && ofs.y ? ofs.y : 0) * (1 - r.escala)) / sf
    };
    return base ? compoeT(S, base) : S;
  }
  function resultadoVale(pedido, atual) {
    return !!(pedido && atual && pedido.sessao === atual.sessao && Math.abs(pedido.zoom - atual.zoom) < 1e-9 && pedido.alvoAtivo === atual.alvoAtivo);
  }
  function contaFalha(n) { var x = (n || 0) + 1; return { n: x, congela: x >= 6 }; }
  function decideConta(e) {
    if (!e) return 'nada';
    if (e.forcarTudo || e.zoomMudou) return 'tudo';
    if (e.mesmoQuadro) return 'nada';
    return 'perto';
  }
  function mudouJanela(a, b) {
    if (!a || !b) return false;
    return Math.abs((a.x || 0) - (b.x || 0)) > 2 || Math.abs((a.y || 0) - (b.y || 0)) > 2 ||
      Math.abs((a.w || 0) - (b.w || 0)) > 2 || Math.abs((a.h || 0) - (b.h || 0)) > 2;
  }
  function nomeDocumento(t) {
    var s = String(t || ''), i = s.search(/\(\s*\d{2,6}\s*[x×]\s*\d{2,6}/i);
    if (i < 0) return '';
    return s.slice(0, i).replace(/\*+\s*$/, '').trim().toLowerCase();
  }
  /* O OCR erra dígitos do nome ("2026122?"), então para saber se é outro documento compara só a
   * primeira palavra com letras ("Illustration", "Capa"...). Número/resto fica para o núcleo. */
  function palavraDocumento(nome) {
    var m = /[a-z]{2,}/i.exec(String(nome || ''));
    return m ? m[0].toLowerCase() : '';
  }
  /* Título nativo (formato exato) ou texto lido pelo OCR do Windows na faixa do título desenhado pelo Clip.
   * O OCR às vezes perde o "px" ou um dos números do tamanho; o zoom (o que importa para o acompanhamento)
   * e o primeiro número (largura da folha) continuam valendo. */
  function leTituloTexto(texto) {
    var s = String(texto || '').replace(/\s+/g, ' ').trim();
    if (!s) return null;
    var nome = nomeDocumento(s);
    var exato = leTitulo(s);
    if (exato) return { w: exato.w, h: exato.h, zoom: exato.zoom, nome: nome };
    var m = /\(\s*(\d{2,6})\s*[x×]\s*(\d{2,6})\b[^)]*?(\d{1,4}(?:[.,]\d+)?)\s*%\s*\)?/i.exec(s);
    var w = 0, zs = '';
    if (m) { w = +m[1]; zs = m[3]; }
    else {
      var m2 = /(?:^|[\s(])(\d{2,6})\s*[x×]\s*\d{2,6}[^)%]{0,40}?(\d{1,4}(?:[.,]\d+)?)\s*%/i.exec(s);
      if (!m2) return null;
      w = +m2[1]; zs = m2[2];
    }
    var z = parseFloat(String(zs).replace(',', '.'));
    if (!(w >= 2) || !(z > 0) || z > 6400) return null;
    return { w: w, h: 0, zoom: z / 100, nome: nome };
  }
  function analisaJanela(info, area, docBase) {
    if (!info || !info.ok) return { frente: 'semLeitura', perdeu: false, doc: null, motivo: 'sem leitura da janela' };
    if (info.ehDuDu) return { frente: 'dudu', perdeu: false, doc: null, motivo: '' };
    if (!info.ehClip) return { frente: 'outro', perdeu: false, doc: null, motivo: 'outro programa está na frente' };
    var doc = leTitulo(info.titulo);
    /* O Clip desenha o título com o zoom por conta própria; o título nativo é só "CLIP STUDIO PAINT".
     * Sem dados no título nativo, quem confere documento/zoom é o OCR da faixa do título (etapa 3). */
    if (!doc) return { frente: 'clip', perdeu: false, doc: null, semTitulo: true, motivo: '' };
    if (docBase && docBase.h > 0 && (doc.w !== docBase.w || doc.h !== docBase.h)) return { frente: 'clip', perdeu: true, doc: doc, motivo: 'o documento ou o tamanho da folha mudou' };
    var nome = nomeDocumento(info.titulo);
    if (docBase && docBase.nome && nome && docBase.nome !== nome) return { frente: 'clip', perdeu: true, doc: doc, motivo: 'o documento mudou' };
    if (area && area.sf && Math.abs((info.sf || 1) - area.sf) > 0.02) return { frente: 'clip', perdeu: true, doc: doc, motivo: 'a escala do Windows mudou' };
    if (area && area.rect && info.rect && mudouJanela(area.rect, info.rect)) return { frente: 'clip', perdeu: true, doc: doc, motivo: 'a janela do Clip mudou de lugar ou de tamanho' };
    if (area && area.monitor && info.monitor && mudouJanela(area.monitor, info.monitor)) return { frente: 'clip', perdeu: true, doc: doc, motivo: 'o Clip foi para outro monitor' };
    return { frente: 'clip', perdeu: false, doc: doc, motivo: '' };
  }
  /* Região a cortar da foto da janela do Clip para pegar a área marcada (pixels da tela -> pixels da captura).
   * cap = { rect, borda:{esq,dir,topo,base}, kx, ky, vw, vh, monitor }; monitor = canto físico do monitor das réguas. */
  function regiaoDaCaptura(area, sf, cap, vw, vh) {
    if (!area || !(sf > 0) || !cap) return null;
    var mon = cap.monitor || { x: 0, y: 0 };
    var ax = mon.x + area.x * sf, ay = mon.y + area.y * sf;
    var sx = Math.round(cap.borda.esq + (ax - cap.rect.x) * cap.kx);
    var sy = Math.round(cap.borda.topo + (ay - cap.rect.y) * cap.ky);
    var w = Math.max(16, Math.round(area.w * sf * cap.kx));
    var h = Math.max(16, Math.round(area.h * sf * cap.ky));
    if (sx < 0 || sy < 0 || sx + w > vw || sy + h > vh) return null;
    return { sx: sx, sy: sy, w: w, h: h };
  }
  function normalizaArea(a) {
    if (!a) return null;
    return {
      x: Math.min(a.x0, a.x1), y: Math.min(a.y0, a.y1),
      w: Math.abs(a.x1 - a.x0), h: Math.abs(a.y1 - a.y0)
    };
  }

  var TR_FALHAS = 6, TR_RAIO = 40, TR_PARADA_MS = 1000, TR_CHECK_MS = 5000, TR_TIMEOUT_MS = 6000;
  /* 30/12 (rápido): depois que o zoom muda, espera a rodinha parar (~80 ms) antes de disparar a busca. */
  var TR_ESTAVEL_MS = 80;
  /* Reserva: ajuste manual em pixels físicos da captura quando não dá para medir a borda/retângulo da janela. */
  var TR_AJUSTE_CAPTURA = { x: 0, y: 0 };

  var trArea = null;           // { x, y, w, h (DIP), sf, rect, monitor, folha, cap }
  var trMonitor = null;        // monitor das réguas (físico, absoluto) para converter DIP em pixels da captura
  var trMarcando = false, trAreaTemp = null;
  var trLigado = false, trFase = 'desligado', trMotivo = '', trPerdido = false, trFrente = 'outro';
  var trSessao = 0, trFluxo = null, trVideo = null, trCanvas = null;
  var trUsaOcr = false, trOcrOcupado = false, trOcrSigFeita = 0, trOcrSeq = 0, trOcrAviso = '', trOcrTent = 0, trOcrUltimoErro = '';
  var trOcrPendente = null, trOcrVerifTent = 0;
  var trTituloCanvas = null, trOcrCanvas = null;
  var trWorker = null, trWorkerPronto = false, trWorkerOcupado = false, trSeq = 0, trTimerWorker = null;
  var trUltimoPedido = null, trEsperaInicio = null, trPedidoTipo = '';
  var trTimerPasso = null, trTimerJanela = null;
  var trBase = { e: 1, x: 0, y: 0 }, trDoc = null, trZoomAtual = 0, trZoomUsado = 0, trZoomMudouEm = 0;
  var trAlvo = 'inicial', trB = { e: 1, x: 0, y: 0 }, trZoomInicial = 0, trZoomRecente = 0;
  var trUltimaRel = { e: 1, x: 0, y: 0 };
  var trFalhas = 0, trUltimaT = null, trUltimoOk = null, trUltimaConta = null;
  var trUltimoMovimento = 0, trUltimoCheckInicial = 0, trPromoveuSig = 0;
  var trUltimaSig = 0, trUltimoW = 0, trUltimoH = 0, trForcarTudo = true;
  var btnArea = null, btnAcomp = null, trEst = null, trInfo = null;
  var trUI = { alvoCanvas: null, badge: null };

  function telaOverlay() {
    if (typeof window === 'undefined') return { x: 0, y: 0, w: 0, h: 0 };
    return { x: window.screenX || 0, y: window.screenY || 0, w: window.innerWidth || 0, h: window.innerHeight || 0 };
  }

  function textoEstadoTr() {
    if (!trLigado) return { t: 'Desligado. Marque a área de desenho no Clip e ligue o acompanhamento.', cor: '' };
    if (trFase === 'perdido') return { t: 'Perdi a folha · ' + (trMotivo || 'congelada.'), cor: '#ff7b8a' };
    if (trFase === 'acompanhando') return { t: 'Acompanhando' + (trMotivo ? ' · ' + trMotivo : ''), cor: '#65d38a' };
    return { t: 'Procurando' + (trMotivo ? ' · ' + trMotivo : ''), cor: '#e6c35c' };
  }

  function textoAreaTr() {
    if (!trArea) return 'Nenhuma área marcada ainda.';
    var s = 'Área marcada: ' + Math.round(trArea.w) + '×' + Math.round(trArea.h) + ' px da tela';
    if (trArea.folha && trArea.folha.w > 0 && trArea.folha.zoom > 0) {
      var pct = Math.round(100 * (trArea.w * trArea.sf) / (trArea.folha.w * trArea.folha.zoom));
      s += ' · ' + pct + '% da largura da folha';
      if (pct < 85 || pct > 115) s += ' (confira a marcação)';
    }
    if (trOcrAviso) s += '\n' + trOcrAviso;
    return s;
  }

  function sincAcompanha() {
    if (btnArea) { btnArea.textContent = trMarcando ? 'Cancelar marcação' : 'Marcar área de desenho'; btnArea.classList.toggle('on', trMarcando); }
    if (btnAcomp) { btnAcomp.textContent = trLigado ? 'Desligar acompanhamento' : 'Ligar acompanhamento'; btnAcomp.classList.toggle('on', trLigado); }
    if (trEst) { var e = textoEstadoTr(); trEst.textContent = e.t; trEst.style.color = e.cor; }
    if (trInfo) trInfo.textContent = textoAreaTr();
    if (trUI.badge) {
      var b = trUI.badge;
      if (!trLigado) { b.style.display = 'none'; }
      else {
        var txt = trFase === 'perdido' ? 'Perdi a folha' : trFase === 'acompanhando' ? 'Acompanhando a folha' : 'Procurando a folha';
        if (trFase === 'acompanhando' && trMotivo) txt += ' · ' + trMotivo;
        b.textContent = txt;
        b.style.display = 'block';
        b.style.color = trFase === 'perdido' ? '#ffb3bc' : trFase === 'acompanhando' ? '#b9f1cb' : '#ffe6a3';
      }
    }
  }

  function garanteBadge() {
    if (typeof document === 'undefined' || !document.body) return;
    if (trUI.badge && trUI.badge.parentNode) return;
    var b = document.createElement('div');
    b.id = 'trBadge';
    b.style.cssText = 'position:fixed;left:12px;bottom:10px;z-index:19;pointer-events:none;background:rgba(20,20,26,.78);padding:4px 9px;border-radius:999px;font:11px "Segoe UI",sans-serif;display:none;white-space:nowrap';
    document.body.appendChild(b);
    trUI.badge = b;
  }

  function mudaEstado(fase, motivo) {
    trFase = fase;
    trMotivo = motivo || '';
    if (trUI.alvoCanvas) trUI.alvoCanvas.style.opacity = fase === 'perdido' ? '0.42' : '';
    sincAcompanha();
  }

  function limpaTimerWorker() { if (trTimerWorker) { clearTimeout(trTimerWorker); trTimerWorker = null; } }

  function destroiWorker() {
    limpaTimerWorker();
    trEsperaInicio = null;
    if (trWorker) { try { trWorker.terminate(); } catch (e) { /* esperado: worker já encerrado */ } trWorker = null; }
    trWorkerPronto = false; trWorkerOcupado = false; trUltimoPedido = null; trPedidoTipo = '';
  }

  function fechaOcr() {
    if (!R.rastreioOcrFim) return;
    try {
      var p = R.rastreioOcrFim();
      if (p && p.catch) p.catch(function () { /* esperado: OCR já fechado */ });
    } catch (e) { /* esperado: OCR já fechado */ }
  }

  function encerraMotor() {
    if (trTimerPasso) { clearTimeout(trTimerPasso); trTimerPasso = null; }
    if (trTimerJanela) { clearTimeout(trTimerJanela); trTimerJanela = null; }
    trOcrSeq++; trOcrOcupado = false; trOcrSigFeita = 0; trOcrTent = 0; trUsaOcr = false; trOcrPendente = null; trOcrVerifTent = 0;
    fechaOcr();
    destroiWorker();
    if (trFluxo) {
      try { trFluxo.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* esperado: fluxo já encerrado */ }
      trFluxo = null;
    }
    if (trVideo) {
      try { trVideo.pause(); trVideo.srcObject = null; } catch (e) { /* esperado: vídeo já descartado */ }
      trVideo = null;
    }
    trCanvas = null; trTituloCanvas = null; trOcrCanvas = null;
  }

  function desligaAcompanha(api, silencioso) {
    trSessao++;
    trLigado = false; trPerdido = false; trFase = 'desligado'; trMotivo = '';
    encerraMotor();
    trDoc = null; trZoomAtual = 0; trZoomUsado = 0; trZoomMudouEm = 0; trUltimoOk = null; trUltimaConta = null; trUltimaT = null;
    trAlvo = 'inicial'; trB = { e: 1, x: 0, y: 0 }; trUltimaRel = { e: 1, x: 0, y: 0 };
    trPromoveuSig = 0; trFrente = 'outro'; trUsaOcr = false; trOcrAviso = ''; trMonitor = null;
    if (trArea) trArea.cap = null;
    if (trUI.alvoCanvas) trUI.alvoCanvas.style.opacity = '';
    sincAcompanha();
    if (!silencioso && api) api.msg('Acompanhamento desligado. As réguas ficaram onde estão.');
  }

  function terminaComErro(api, texto) {
    trSessao++;
    trLigado = false; trPerdido = false; trFase = 'desligado'; trMotivo = '';
    encerraMotor();
    trUsaOcr = false; trOcrAviso = ''; trOcrSigFeita = 0; trMonitor = null;
    if (trArea) trArea.cap = null;
    if (trUI.alvoCanvas) trUI.alvoCanvas.style.opacity = '';
    sincAcompanha();
    if (api) api.msg(texto || 'Não deu para ligar o acompanhamento.');
  }

  function perdeFolha(api, motivo) {
    if (trPerdido) return;
    trPerdido = true; trFalhas = TR_FALHAS;
    encerraMotor();
    mudaEstado('perdido', motivo || 'não achei a folha.');
    if (api) api.msg('Perdi a folha: ' + ((motivo || 'não achei a folha.') + (motivo && /[.!?]$/.test(motivo) ? '' : '.')) + ' As réguas ficaram onde estavam. Marque a área de desenho de novo e ligue outra vez.');
  }

  function falhaConta(api, motivo) {
    var cf = contaFalha(trFalhas);
    trFalhas = cf.n;
    if (cf.congela) { perdeFolha(api, motivo || 'não achei a folha.'); return; }
    mudaEstado('procurando', (motivo || 'não achei a folha.') + ' (tentativa ' + trFalhas + ' de ' + TR_FALHAS + ')');
  }

  function abreFluxo(id) {
    return navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxFrameRate: 30 } }
    }).then(function (s) {
      var v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.srcObject = s;
      var tocando = v.play();
      if (tocando && tocando.catch) tocando.catch(function () { /* esperado: o primeiro quadro ainda avisa */ });
      return esperaQuadro(v).then(function () { return { fluxo: s, video: v }; }, function (e) {
        try { s.getTracks().forEach(function (t) { t.stop(); }); } catch (_) { /* esperado: fluxo já encerrado */ }
        throw e;
      });
    });
  }

  function assinatura(u8) {
    var h = 2166136261 >>> 0, n = u8.length;
    var passo = Math.max(4, (Math.floor(n / 4 / 700) || 1) * 4);
    for (var i = 0; i + 3 < n; i += passo) {
      h ^= u8[i]; h = Math.imul(h, 16777619);
      h ^= u8[i + 1]; h = Math.imul(h, 16777619);
      h ^= u8[i + 2]; h = Math.imul(h, 16777619);
      h ^= u8[i + 3]; h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /* ---------- faixa do título: OCR (o Clip desenha o zoom por conta própria) ---------- */
  function medeBordaCaptura(v) {
    var zero = { esq: 0, dir: 0, topo: 0, base: 0 };
    try {
      if (typeof document === 'undefined' || !document.createElement || !v || !v.videoWidth || !v.videoHeight) return zero;
      var vw = v.videoWidth, vh = v.videoHeight, N = 40;
      var cv = document.createElement('canvas');
      var g = cv.getContext('2d', { willReadFrequently: true });
      if (!g) return zero;
      function conta(linha, deFrente) {
        var vals = [];
        for (var i = 1; i <= 3; i++) {
          if (linha) {
            cv.width = N; cv.height = 1;
            var yy = Math.round(vh * i / 4), xx = deFrente ? 0 : vw - N;
            if (xx < 0) xx = 0;
            g.drawImage(v, xx, yy, N, 1, 0, 0, N, 1);
          } else {
            cv.width = 1; cv.height = N;
            var xx2 = Math.round(vw * i / 4), yy2 = deFrente ? 0 : vh - N;
            if (yy2 < 0) yy2 = 0;
            g.drawImage(v, xx2, yy2, 1, N, 0, 0, 1, N);
          }
          var im = g.getImageData(0, 0, cv.width, cv.height).data, n = im.length / 4, c = 0;
          if (deFrente) {
            for (; c < n; c++) { var k = c * 4; if (im[k] + im[k + 1] + im[k + 2] > 24) break; }
          } else {
            for (; c < n; c++) { var k2 = (n - 1 - c) * 4; if (im[k2] + im[k2 + 1] + im[k2 + 2] > 24) break; }
          }
          vals.push(c);
        }
        vals.sort(function (a, b) { return a - b; });
        return vals[1];
      }
      var b = { esq: conta(true, true), dir: conta(true, false), topo: conta(false, true), base: conta(false, false) };
      if (b.esq + b.dir + 20 >= vw || b.topo + b.base + 20 >= vh) return zero;
      return b;
    } catch (e) { /* esperado: primeiro quadro ainda sem pixels */ return zero; }
  }

  /* Mapeia a área marcada (DIP da tela) para pixels da foto da janela do Clip. A captura da janela
   * costuma trazer uma borda preta (a borda invisível do Windows) em volta do conteúdo visível; o
   * retângulo visível vem do DWM (f.rect) e a borda preta é medida no primeiro quadro. */
  function preparaCaptura(rect, monitor) {
    if (!trVideo || !trVideo.videoWidth || !trVideo.videoHeight) return null;
    var vw = trVideo.videoWidth, vh = trVideo.videoHeight;
    var r = rect && rect.w > 0 && rect.h > 0 ? rect : null;
    if (!r && monitor && monitor.w > 0 && monitor.h > 0) r = { x: monitor.x, y: monitor.y, w: monitor.w, h: monitor.h };
    if (!r) return null;
    var b = medeBordaCaptura(trVideo);
    var cw = vw - b.esq - b.dir, ch = vh - b.topo - b.base;
    if (!(cw > 80) || !(ch > 60)) return null;
    return { rect: { x: r.x, y: r.y, w: r.w, h: r.h }, borda: b, kx: cw / r.w, ky: ch / r.h, vw: vw, vh: vh, monitor: monitor || null };
  }

  /* variante 0 = faixa normal; variante 1 = tira a borda preta de cima e amplia mais (2ª tentativa do OCR). */
  function recortaTitulo(paraOcr, variante) {
    if (typeof document === 'undefined' || !document.createElement || !trVideo || !trVideo.videoWidth || !trVideo.videoHeight) return null;
    var vw = trVideo.videoWidth, vh = trVideo.videoHeight;
    var sf = (trArea && trArea.sf) || 1;
    var larg = Math.min(vw, Math.max(240, Math.round(1000 * sf)));
    var alt = Math.min(vh, Math.max(24, Math.round(34 * sf)));
    var sx = Math.round((vw - larg) / 2), sy = 0;
    if (!paraOcr) {
      if (!trTituloCanvas) trTituloCanvas = document.createElement('canvas');
      if (trTituloCanvas.width !== larg) trTituloCanvas.width = larg;
      if (trTituloCanvas.height !== alt) trTituloCanvas.height = alt;
      var g = trTituloCanvas.getContext('2d', { willReadFrequently: true });
      if (!g) return null;
      g.drawImage(trVideo, sx, sy, larg, alt, 0, 0, larg, alt);
      var im = g.getImageData(0, 0, larg, alt);
      return { sig: assinatura(im.data) };
    }
    var esc = 2.5;
    if (variante === 1) {
      sy = Math.min(vh, Math.max(0, Math.round(6 * sf)));
      alt = Math.min(vh - sy, Math.max(20, Math.round(28 * sf)));
      esc = 3;
    }
    var W = Math.round(larg * esc), H = Math.round(alt * esc);
    if (W > 4200) { esc = 4200 / larg; W = 4200; H = Math.round(alt * esc); }
    if (!trOcrCanvas) trOcrCanvas = document.createElement('canvas');
    trOcrCanvas.width = W; trOcrCanvas.height = H;
    var g2 = trOcrCanvas.getContext('2d');
    if (!g2) return null;
    g2.imageSmoothingEnabled = true;
    g2.imageSmoothingQuality = 'high';   // 30/12: com 'low' o OCR lia 20.2% como "20.270)"
    g2.drawImage(trVideo, sx, sy, larg, alt, 0, 0, W, H);
    return trOcrCanvas.toDataURL('image/png');
  }

  /* Pede o OCR do título; se o texto vier sem zoom (ex.: o "%" saiu errado), tenta a 2ª variante da faixa. */
  function ocrDoTitulo() {
    if (!R.rastreioOcr) { trOcrUltimoErro = 'O OCR do título não está disponível nesta janela.'; return Promise.resolve(null); }
    function tenta(v) {
      var url = recortaTitulo(true, v);
      if (!url) { trOcrUltimoErro = 'A captura ainda não entregou imagem para ler o título.'; return Promise.resolve(null); }
      return R.rastreioOcr(url).then(function (r) {
        var doc = r && r.ok ? leTituloTexto(r.texto) : null;
        if (doc) { trOcrUltimoErro = ''; return doc; }
        trOcrUltimoErro = (r && !r.ok && r.msg) || 'Não consegui ler o zoom no título do Clip pelo OCR.';
        if (v === 0) return tenta(1);
        return null;
      }, function () {
        trOcrUltimoErro = 'O OCR do título não respondeu.';
        return null;
      });
    }
    return tenta(0);
  }

  function mesmoZoomOcr(a, b) {
    return isFinite(a) && isFinite(b) && Math.abs(a - b) <= Math.max(1e-4, Math.abs(a) * 0.002);
  }

  function esperaMs(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

  /* Primeira leitura do título (depois de abrir o fluxo): confirma em DUAS leituras seguidas
   * (um quadro passando podia vir com o zoom sem a vírgula, ex.: 16.2% lido como 162%);
   * até 3 tentativas. */
  function lerDocOcr(s, n) {
    n = n || 0;
    if (!trLigado || s !== trSessao) return Promise.resolve(null);
    return ocrDoTitulo().then(function (a) {
      if (!trLigado || s !== trSessao) return null;
      if (!a) return n >= 2 ? null : esperaMs(150).then(function () { return lerDocOcr(s, n + 1); });
      return ocrDoTitulo().then(function (b) {
        if (!trLigado || s !== trSessao) return null;
        if (b && mesmoZoomOcr(a.zoom, b.zoom)) return b;
        return n >= 2 ? a : esperaMs(120).then(function () { return lerDocOcr(s, n + 1); });
      });
    });
  }

  function aplicaDocTitulo(doc, s) {
    var pa = palavraDocumento(trDoc && trDoc.nome), pb = palavraDocumento(doc.nome);
    if (pa && pb && pa !== pb) {
      perdeFolha(apiRef || (window.EizouExtras && window.EizouExtras.api), 'o documento mudou');
      return;
    }
    if (trArea) {
      if (!trArea.folha) trArea.folha = { w: doc.w, h: doc.h, zoom: doc.zoom };
      else { if (!(trArea.folha.w > 0) && doc.w > 0) trArea.folha.w = doc.w; trArea.folha.zoom = doc.zoom; }
    }
    if (Math.abs(doc.zoom - trZoomAtual) > 1e-9) { trZoomAtual = doc.zoom; trZoomMudouEm = Date.now(); }
    trOcrAviso = '';
    sincAcompanha();
    agendaPasso(s, 0);
  }

  /* Durante o acompanhamento: quando a faixa do título muda (zoom/documento), pede o OCR de novo.
   * Toda leitura nova é confirmada por uma segunda leitura da mesma faixa ~60 ms depois antes de
   * mudar o zoom (evita um quadro passageiro com o zoom errado derrubar a folha).
   * 30/12 (rápido-3): só marca trOcrSigFeita DEPOIS de confirmar e aplicar o zoom. Se a 2ª leitura
   * falhar ou discordar, tenta de novo sem marcar como lido (antes ficava com o zoom velho e a busca
   * não achava a folha 3 vezes → "Perdi a folha").
   * Devolve true enquanto há OCR em andamento ou espera de confirmação (o laço espera e não usa um zoom velho). */
  function checaTituloOcr(s) {
    if (!trUsaOcr || !trLigado || s !== trSessao || trPerdido) return false;
    if (trOcrOcupado) return true;
    var st = recortaTitulo(false);
    if (!st) return !!trOcrPendente;
    if (trOcrPendente && trOcrPendente.sig !== st.sig) { trOcrPendente = null; trOcrVerifTent = 0; trOcrTent = 0; }
    if (st.sig === trOcrSigFeita && !trOcrPendente) return false;
    if (!R.rastreioOcr || typeof document === 'undefined' || !document.createElement) { trOcrSigFeita = st.sig; trOcrPendente = null; return false; }
    if (trOcrPendente && Date.now() < trOcrPendente.verificaEm) return true;
    trOcrOcupado = true;
    var id = ++trOcrSeq, esperado = st.sig;
    ocrDoTitulo().then(function (doc) {
      if (id !== trOcrSeq) return;
      trOcrOcupado = false;
      if (!trLigado || s !== trSessao || trPerdido) return;
      if (doc) {
        var p = trOcrPendente;
        if (p && p.sig === esperado && mesmoZoomOcr(p.zoom, doc.zoom)) {
          trOcrPendente = null; trOcrVerifTent = 0; trOcrTent = 0;
          trOcrSigFeita = esperado;
          aplicaDocTitulo(doc, s);
          return;
        }
        if (p && p.sig === esperado) trOcrVerifTent++; else trOcrVerifTent = 0;
        if (trOcrVerifTent >= 3) {
          trOcrPendente = null; trOcrVerifTent = 0; trOcrTent = 0;
          trOcrAviso = 'Não consegui confirmar o zoom no título do Clip pelo OCR. Tentando de novo…';
          sincAcompanha();
          agendaPasso(s, 150);
          return;
        }
        trOcrPendente = { sig: esperado, zoom: doc.zoom, verificaEm: Date.now() + 60 };
        trOcrTent = 0;
        agendaPasso(s, 60);
        return;
      }
      /* leitura sem zoom (quadro passando, título sumindo...): mantém o candidato e tenta de novo;
       * NÃO marca o título como lido, para não continuar com o zoom velho. */
      trOcrTent++;
      if (trOcrTent >= 3) {
        trOcrTent = 0; trOcrPendente = null; trOcrVerifTent = 0;
        trOcrAviso = (trOcrUltimoErro || 'Não consegui ler o zoom no título do Clip pelo OCR.') + ' Tentando de novo…';
        sincAcompanha();
        agendaPasso(s, 150);
        return;
      }
      agendaPasso(s, 150);
    });
    return true;
  }

  function capturaArea() {
    if (!trVideo || !trVideo.videoWidth || !trVideo.videoHeight) return null;
    if (!trArea) return { erro: 'Nenhuma área marcada.' };
    var sf = trArea.sf || 1, vw = trVideo.videoWidth, vh = trVideo.videoHeight;
    var sx, sy, w, h;
    var cap = trArea.cap && trArea.cap.vw === vw && trArea.cap.vh === vh ? trArea.cap : null;
    if (cap) {
      var reg = regiaoDaCaptura(trArea, sf, cap, vw, vh);
      if (!reg) return { erro: 'A área marcada não coube na captura da janela (' + vw + '×' + vh + '). Marque de novo dentro da janela do Clip.' };
      sx = reg.sx; sy = reg.sy; w = reg.w; h = reg.h;
    } else {
      sx = Math.round(trArea.x * sf) + TR_AJUSTE_CAPTURA.x;
      sy = Math.round(trArea.y * sf) + TR_AJUSTE_CAPTURA.y;
      w = Math.max(16, Math.round(trArea.w * sf)); h = Math.max(16, Math.round(trArea.h * sf));
      if (sx < 0 || sy < 0 || sx + w > vw || sy + h > vh) {
        return { erro: 'A área marcada não coube na captura da janela (' + vw + '×' + vh + '). Marque de novo dentro da janela do Clip.' };
      }
    }
    if (w > 4096 || h > 4096) return { erro: 'A área marcada ficou grande demais.' };
    if (!trCanvas) trCanvas = document.createElement('canvas');
    if (trCanvas.width !== w) trCanvas.width = w;
    if (trCanvas.height !== h) trCanvas.height = h;
    var g = trCanvas.getContext('2d', { willReadFrequently: true });
    if (!g) return { erro: 'Não consegui preparar o canvas da captura.' };
    g.drawImage(trVideo, sx, sy, w, h, 0, 0, w, h);
    var im = g.getImageData(0, 0, w, h);
    return { w: w, h: h, data: im.data };
  }

  function novoWorker(api) {
    if (typeof Worker === 'undefined') throw new Error('Este Electron não deixou criar o worker do acompanhamento.');
    var w = new Worker('rastreio-worker.js');
    w.onmessage = function (ev) { aoRespostaWorker(apiRef || (window.EizouExtras && window.EizouExtras.api), ev && ev.data); };
    w.onerror = function (ev) {
      var msg = (ev && ev.message) || 'erro no worker do acompanhamento';
      quedaWorker(apiRef || (window.EizouExtras && window.EizouExtras.api), trSessao, msg);
    };
    return w;
  }

  function iniciaMotor(api, s) {
    return new Promise(function (ok, erro) {
      try {
        if (!trVideo) throw new Error('A captura não está aberta.');
        if (!trWorker) trWorker = novoWorker(api);
        var cap = capturaArea();
        if (!cap) throw new Error('A captura ainda não entregou imagem.');
        if (cap.erro) throw new Error(cap.erro);
        var id = ++trSeq;
        trWorkerPronto = false; trWorkerOcupado = true; trPedidoTipo = 'iniciar';
        trUltimoPedido = { tipo: 'iniciar', id: id, sessao: s };
        trEsperaInicio = { id: id, ok: ok, erro: erro };
        trTimerWorker = setTimeout(function () { quedaWorker(api, s, 'A preparação da foto inicial demorou demais.'); }, TR_TIMEOUT_MS);
        trWorker.postMessage({ tipo: 'iniciar', id: id, w: cap.w, h: cap.h, rgba: cap.data.buffer }, [cap.data.buffer]);
      } catch (e) { erro(e); }
    });
  }

  function arrancaMotor(api, s) {
    return iniciaMotor(api, s).then(function () {
      if (!trLigado || s !== trSessao || trPerdido) return;
      trWorkerPronto = true; trWorkerOcupado = false;
      trBase = tAtual();
      trAlvo = 'inicial'; trB = { e: 1, x: 0, y: 0 };
      trZoomInicial = trZoomAtual; trZoomRecente = 0; trUltimaRel = { e: 1, x: 0, y: 0 };
      trZoomUsado = 0; trZoomMudouEm = 0; trForcarTudo = true; trPromoveuSig = 0; trUltimaSig = 0; trUltimoW = 0; trUltimoH = 0;
      trUltimoOk = null; trUltimaConta = null; trUltimaT = null;
      trUltimoMovimento = Date.now(); trUltimoCheckInicial = Date.now();
      var motivo = trFrente === 'clip' ? '' : 'Aguardando o Clip Studio ficar na frente…';
      mudaEstado('procurando', motivo);
      agendaPasso(s, 100);
    });
  }

  function enviaConta(api, s, cap, modo, alvo, tipo, sig) {
    if (!trWorker || trWorkerOcupado || !trLigado || s !== trSessao || trPerdido) return false;
    var refZoom = alvo === 'recente' ? trZoomRecente : trZoomInicial;
    if (!(refZoom > 0)) { alvo = 'inicial'; refZoom = trZoomInicial; }
    if (!(refZoom > 0)) return false;
    var id = ++trSeq;
    var ped = {
      tipo: tipo || 'normal', id: id, sessao: s, zoom: trZoomAtual, alvo: alvo,
      alvoAtivo: trAlvo, modo: modo, sig: sig, criado: Date.now()
    };
    trWorkerOcupado = true; trPedidoTipo = 'conta'; trUltimoPedido = ped;
    trZoomUsado = trZoomAtual; trUltimaSig = sig; trUltimoW = cap.w; trUltimoH = cap.h;
    trTimerWorker = setTimeout(function () { quedaWorker(api, s, 'O cálculo demorou demais.'); }, TR_TIMEOUT_MS);
    try {
      trWorker.postMessage({
        tipo: 'conta', id: id, w: cap.w, h: cap.h, rgba: cap.data.buffer, modo: modo,
        escala: trZoomAtual / refZoom, ultima: trUltimaRel, raio: TR_RAIO, alvo: alvo
      }, [cap.data.buffer]);
    } catch (e) {
      limpaTimerWorker(); trWorkerOcupado = false; trForcarTudo = true;
      falhaConta(api, 'Não consegui mandar a foto para a conta: ' + ((e && e.message) || e));
      return false;
    }
    return true;
  }

  function talvezPromover(api, s, cap, sig) {
    var u = trUltimoOk;
    if (!u || !trWorker || trWorkerOcupado || !trLigado || trPerdido) return false;
    var d = u.r;
    if (!(d && d.ok && d.nota > 0.8 && d.escala >= 0.7 && d.escala <= 1.4)) return false;
    if (u.sig !== sig || trPromoveuSig === sig) return false;
    if (!trUltimaConta || !trUltimaConta.ok || trUltimaConta.sig !== sig) return false;
    if (Date.now() - trUltimoMovimento < TR_PARADA_MS) return false;
    var id = ++trSeq;
    var ped = { tipo: 'promover', id: id, sessao: s, zoom: trZoomAtual, alvoAtivo: trAlvo, sig: sig, criado: Date.now() };
    trWorkerOcupado = true; trPedidoTipo = 'promover'; trUltimoPedido = ped;
    trTimerWorker = setTimeout(function () { quedaWorker(api, s, 'A troca da foto recente demorou demais.'); }, TR_TIMEOUT_MS);
    try { trWorker.postMessage({ tipo: 'promover', id: id }); }
    catch (e) {
      limpaTimerWorker(); trWorkerOcupado = false;
      return false;
    }
    return true;
  }

  function aplicaPromocao(ped) {
    var u = trUltimoOk;
    if (!u) return;
    var r = { e: u.r.escala, x: u.r.x, y: u.r.y };
    trB = u.alvo === 'recente' ? compoeT(r, trB) : r;
    trZoomRecente = u.zoom;
    trAlvo = 'recente';
    trUltimaRel = { e: 1, x: 0, y: 0 };
    trPromoveuSig = ped.sig;
    trUltimoCheckInicial = Date.now();
    sincAcompanha();
  }

  function agendaPasso(s, ms) {
    if (trTimerPasso) { clearTimeout(trTimerPasso); trTimerPasso = null; }
    if (!trLigado || s !== trSessao || trPerdido) return;
    trTimerPasso = setTimeout(function () { trTimerPasso = null; passo(s); }, ms == null ? 100 : ms);
  }
  /* Mantém o ritmo de ~100 ms entre contas: desconta o tempo que o worker levou (uma conta por vez). */
  function agendaAposConta(s) {
    var desde = trUltimoPedido && trUltimoPedido.criado ? Date.now() - trUltimoPedido.criado : 100;
    agendaPasso(s, Math.max(0, 100 - desde));
  }

  function passo(s) {
    if (!trLigado || s !== trSessao || trPerdido) return;
    try {
      /* 30/12: o título desenhado pelo Clip é lido por OCR; espera a leitura antes de usar um zoom velho */
      if (checaTituloOcr(s)) { agendaPasso(s, 25); return; }
      if (!trWorkerPronto || !trWorker || trWorkerOcupado || trFrente !== 'clip' || !trDoc || !(trZoomAtual > 0)) {
        agendaPasso(s, 100);
        return;
      }
      /* zoom mudou agora há pouco (rodinha): espera ~80 ms de estabilidade para não enfileirar buscas velhas */
      if (trZoomMudouEm && Date.now() - trZoomMudouEm < TR_ESTAVEL_MS) {
        agendaPasso(s, Math.max(10, TR_ESTAVEL_MS - (Date.now() - trZoomMudouEm)));
        return;
      }
      var cap = capturaArea();
      if (!cap) { agendaPasso(s, 100); return; }
      if (cap.erro) { perdeFolha(apiRef || (window.EizouExtras && window.EizouExtras.api), cap.erro); return; }
      var sig = assinatura(cap.data);
      var mesmo = (sig === trUltimaSig && cap.w === trUltimoW && cap.h === trUltimoH);
      var acao = decideConta({ mesmoQuadro: mesmo, zoomMudou: Math.abs(trZoomAtual - trZoomUsado) > 1e-9, forcarTudo: trForcarTudo });
      if (acao === 'nada') {
        if (talvezPromover(apiRef || (window.EizouExtras && window.EizouExtras.api), s, cap, sig)) return;
        if (trAlvo === 'recente' && (Date.now() - trUltimoCheckInicial >= TR_CHECK_MS) && (Date.now() - trUltimoMovimento >= TR_PARADA_MS)) {
          if (enviaConta(apiRef || (window.EizouExtras && window.EizouExtras.api), s, cap, 'tudo', 'inicial', 'checkInicial', sig)) return;
        }
        agendaPasso(s, 100);
        return;
      }
      var alvo = trAlvo;
      if (alvo === 'recente' && !(trZoomRecente > 0)) alvo = 'inicial';
      if (!enviaConta(apiRef || (window.EizouExtras && window.EizouExtras.api), s, cap, acao, alvo, 'normal', sig)) agendaPasso(s, 100);
    } catch (e) {
      perdeFolha(apiRef || (window.EizouExtras && window.EizouExtras.api), 'erro no acompanhamento: ' + ((e && e.message) || e));
    }
  }

  function trataConta(api, d, ped) {
    var s = trSessao;
    var atual = { sessao: s, zoom: trZoomAtual, alvoAtivo: trAlvo };
    if (!resultadoVale(ped, atual) || trFrente !== 'clip' || trPerdido || !trLigado) {
      if (ped.modo === 'perto' && !trPerdido && trLigado) trForcarTudo = true;
      if (trLigado && ped.sessao === trSessao && !trPerdido) agendaPasso(ped.sessao, 100);
      return;
    }
    /* o título mudou (zoom/documento) enquanto a conta rodava? joga o resultado atrasado fora e relê o zoom */
    if (trUsaOcr) {
      var stAgora = recortaTitulo(false);
      if (stAgora && stAgora.sig !== trOcrSigFeita) { trForcarTudo = true; agendaPasso(s, 0); return; }
    }
    if (!d.ok) {
      if (ped.modo === 'perto') { trForcarTudo = true; agendaPasso(s, 0); return; }
      if (ped.tipo === 'checkInicial') { trUltimoCheckInicial = Date.now(); agendaPasso(s, 100); return; }
      /* falhou: mantém trUltimaT/trUltimaRel/trUltimoOk/trB na última posição boa; só tenta de novo até a 6ª falha */
      trForcarTudo = true;
      falhaConta(api, d.motivo || d.erro || 'não achei a folha');
      agendaAposConta(s);
      return;
    }
    var rel = ped.alvo === 'recente' ? compoeT({ e: d.escala, x: d.x, y: d.y }, trB) : { e: d.escala, x: d.x, y: d.y };
    var capArea = trArea.cap && trVideo && trArea.cap.vw === trVideo.videoWidth && trArea.cap.vh === trVideo.videoHeight ? trArea.cap : null;
    if (capArea && (Math.abs(capArea.kx - 1) > 1e-4 || Math.abs(capArea.ky - 1) > 1e-4)) {
      rel = { e: rel.e, x: rel.x / capArea.kx, y: rel.y / capArea.ky };
    }
    var ofs = { x: trArea.x * trArea.sf, y: trArea.y * trArea.sf };
    /* converteT espera o resultado do núcleo com `escala` (o relativo daqui usa `e`). */
    var total = converteT({ escala: rel.e, x: rel.x, y: rel.y }, ofs, trArea.sf, trBase);
    if (!total || !window.Reguas || !window.Reguas.aplicaT || !window.Reguas.aplicaT(total)) {
      trForcarTudo = true;
      falhaConta(api, 'a transformação calculada não serviu');
      agendaAposConta(s);
      return;
    }
    trFalhas = 0; trForcarTudo = false;
    var antes = trUltimaT; trUltimaT = total;
    if (!antes || Math.abs(total.e - antes.e) > 1e-4 || Math.hypot(total.x - antes.x, total.y - antes.y) > 0.25) trUltimoMovimento = Date.now();
    trUltimaRel = { e: d.escala, x: d.x, y: d.y };
    trUltimoOk = { r: d, alvo: ped.alvo, zoom: ped.zoom, sig: ped.sig };
    if (ped.tipo === 'checkInicial') trAlvo = 'inicial';
    if (ped.alvo === 'inicial' || ped.tipo === 'checkInicial') trUltimoCheckInicial = Date.now();
    mudaEstado('acompanhando', '');
    agendaAposConta(s);
  }

  function aoRespostaWorker(api, d) {
    if (!d || d.tipo !== 'resposta') return;
    var ped = trUltimoPedido;
    if (!ped || d.id !== ped.id) return;
    limpaTimerWorker(); trWorkerOcupado = false;
    if (d.acao === 'iniciar') {
      var esp = trEsperaInicio;
      if (esp && esp.id === d.id) {
        trEsperaInicio = null;
        if (d.ok) esp.ok(); else esp.erro(new Error(d.erro || 'Não consegui preparar a foto inicial.'));
      }
      return;
    }
    if (!trLigado || ped.sessao !== trSessao) return;
    if (d.acao === 'promover') {
      if (trPerdido) return;
      if (!d.ok) { trForcarTudo = true; agendaPasso(ped.sessao, 100); return; }
      aplicaPromocao(ped);
      agendaPasso(ped.sessao, 100);
      return;
    }
    if (d.acao === 'conta') {
      trUltimaConta = { sig: ped.sig, ok: !!d.ok };
      if (trPerdido) return;
      trataConta(api, d, ped);
    }
  }

  function quedaWorker(api, s, motivo) {
    if (!trLigado || s !== trSessao || trPerdido) return;
    limpaTimerWorker();
    var esp = trEsperaInicio;
    if (esp) {
      trEsperaInicio = null;
      destroiWorker();
      esp.erro(new Error(motivo || 'O worker parou.'));
      return;
    }
    destroiWorker();
    var cf = contaFalha(trFalhas); trFalhas = cf.n;
    if (cf.congela) { perdeFolha(api, motivo || 'o worker parou.'); return; }
    mudaEstado('procurando', (motivo || 'o worker parou.') + ' Recomeçando a referência…');
    arrancaMotor(api, s).catch(function (e) {
      if (s === trSessao && trLigado) perdeFolha(api, 'não consegui recomeçar: ' + ((e && e.message) || e));
    });
  }

  function aplicaInfoJanela(api, s, info) {
    if (!trLigado || s !== trSessao || trPerdido) return;
    var a = analisaJanela(info, trArea, trDoc);
    if (a.frente === 'clip' && !a.perdeu && trArea) {
      if (!trArea.rect && info.rect) trArea.rect = { x: info.rect.x, y: info.rect.y, w: info.rect.w, h: info.rect.h };
      if (!trArea.monitor && info.monitor) trArea.monitor = { x: info.monitor.x, y: info.monitor.y, w: info.monitor.w, h: info.monitor.h };
    }
    if (a.perdeu || (a.semTitulo && !trUsaOcr)) {
      trFrente = 'clip';
      if (a.doc) trZoomAtual = a.doc.zoom;
      perdeFolha(api, a.motivo || 'o título da janela não mostra uma folha com zoom');
      return;
    }
    trFrente = a.frente;
    if (a.frente === 'clip') {
      if (a.doc && Math.abs(a.doc.zoom - trZoomAtual) > 1e-9) { trZoomAtual = a.doc.zoom; trZoomMudouEm = Date.now(); }
      if (trMotivo && (trMotivo === 'pausado no ajuste' || /^Aguardando o Clip/.test(trMotivo))) trMotivo = '';
      sincAcompanha();
    } else if (a.frente === 'dudu') {
      if (trFase === 'acompanhando') { trMotivo = 'pausado no ajuste'; sincAcompanha(); }
    } else {
      if (trFase === 'acompanhando') mudaEstado('procurando', a.motivo || 'outro programa está na frente');
      else if (trFase === 'procurando') { trMotivo = a.motivo || 'outro programa está na frente'; sincAcompanha(); }
    }
  }

  function agendaJanela(s) {
    if (trTimerJanela) { clearTimeout(trTimerJanela); trTimerJanela = null; }
    if (!trLigado || s !== trSessao || trPerdido) return;
    trTimerJanela = setTimeout(function () {
      trTimerJanela = null;
      if (!trLigado || s !== trSessao || trPerdido) return;
      var p = R.rastreioJanela ? R.rastreioJanela(telaOverlay()) : Promise.resolve({ ok: false, msg: 'sem leitura da janela' });
      p.then(function (info) {
        if (!trLigado || s !== trSessao || trPerdido) return;
        if (info && info.ocupado) { agendaJanela(s); return; }
        aplicaInfoJanela(apiRef || (window.EizouExtras && window.EizouExtras.api), s, info);
        agendaJanela(s);
      }, function () { /* esperado: janela fechando ou processo principal ocupado */ agendaJanela(s); });
    }, 150);
  }

  function ligaAcompanha(api) {
    if (trLigado) { desligaAcompanha(api, false); return; }
    if (!trArea) { api.msg('Marque primeiro a área de desenho no Clip (botão “Marcar área de desenho”).'); return; }
    if (alinha) cancelaAlinhar(api, null);
    if (trMarcando) cancelaMarcar(api, null);
    if (!leTitulo) { api.msg('O rastreio-nucleo.js não carregou nesta janela.'); return; }
    if (typeof Worker === 'undefined') { api.msg('Este Electron não deixou usar o worker do acompanhamento.'); return; }
    trSessao++;
    var s = trSessao;
    trLigado = true; trPerdido = false; trFalhas = 0; trFase = 'procurando'; trMotivo = 'Abrindo a captura do Clip…'; trFrente = 'outro';
    trDoc = null; trZoomAtual = 0; trZoomUsado = 0; trUltimaSig = 0; trUltimoW = 0; trUltimoH = 0;
    trAlvo = 'inicial'; trB = { e: 1, x: 0, y: 0 }; trUltimaRel = { e: 1, x: 0, y: 0 };
    trUltimoOk = null; trUltimaConta = null; trUltimaT = null; trPromoveuSig = 0;
    trUltimoMovimento = Date.now(); trUltimoCheckInicial = Date.now();
    trBase = tAtual();
    trUsaOcr = false; trOcrOcupado = false; trOcrSigFeita = 0; trOcrAviso = ''; trOcrSeq++; trOcrTent = 0;
    trOcrPendente = null; trOcrVerifTent = 0;
    if (trUI.alvoCanvas) trUI.alvoCanvas.style.opacity = '';
    sincAcompanha();
    api.msg('Acompanhamento: abrindo a janela do Clip…');

    var infoP = R.rastreioJanela ? R.rastreioJanela(telaOverlay()) : Promise.resolve({ ok: false });
    infoP.then(function (info) {
      if (!trLigado || s !== trSessao) return null;
      var sf = info && info.ok && info.sf ? info.sf : (window.devicePixelRatio || 1);
      trArea.sf = sf;
      trMonitor = info && info.ok && info.monitor ? info.monitor : null;
      var tituloClip = info && info.ok && info.ehClip ? info.titulo : undefined;
      return R.rastreioFonte(tituloClip, true).then(function (f) {
        if (!trLigado || s !== trSessao) return null;
        if (!f || !f.ok) throw new Error((f && f.msg) || 'Não achei a janela do Clip aberta.');
        var docNativo = leTitulo(f.nome);
        trUsaOcr = !docNativo;
        trMotivo = 'Abrindo o fluxo de captura da janela…';
        sincAcompanha();
        return abreFluxo(f.id).then(function (r) {
          if (!trLigado || s !== trSessao) {
            try { r.fluxo.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* esperado: fluxo já encerrado */ }
            try { r.video.pause(); r.video.srcObject = null; } catch (e) { /* esperado: vídeo já descartado */ }
            return null;
          }
          trFluxo = r.fluxo; trVideo = r.video;
          trArea.cap = preparaCaptura(f.rect || null, trMonitor);
          var pDoc = docNativo
            ? Promise.resolve({ w: docNativo.w, h: docNativo.h, zoom: docNativo.zoom, nome: nomeDocumento(f.nome) })
            : lerDocOcr(s);
          return pDoc.then(function (doc) {
            if (!trLigado || s !== trSessao) return null;
            if (!doc) {
              throw new Error((!R.rastreioOcr ? 'O OCR do título não está disponível nesta janela. ' : '') +
                'Não consegui ler o tamanho e o zoom no título do Clip. Deixe a barra de título do Clip visível (janela normal ou maximizada).');
            }
            trDoc = { w: doc.w, h: doc.h, nome: doc.nome || nomeDocumento(f.nome) };
            trZoomInicial = doc.zoom; trZoomAtual = doc.zoom;
            trArea.folha = { w: doc.w, h: doc.h, zoom: doc.zoom };
            if (trUsaOcr) { var st = recortaTitulo(false); trOcrSigFeita = st ? st.sig : 0; }
            trMotivo = 'Preparando a foto inicial…';
            sincAcompanha();
            agendaJanela(s);
            return arrancaMotor(api, s);
          });
        });
      });
    }).catch(function (e) {
      if (s !== trSessao) return;
      terminaComErro(api, 'Não deu para ligar o acompanhamento: ' + ((e && e.message) || e));
    });
  }

  function cancelaMarcar(api, texto) {
    if (!trMarcando) return;
    trMarcando = false; trAreaTemp = null;
    if (api && api.tampa) api.tampa(null);
    sincAcompanha();
    if (api) { desenha(api); if (texto) api.msg(texto); }
  }

  function finalizaMarcar(api) {
    var r = normalizaArea(trAreaTemp);
    trAreaTemp = null; trMarcando = false;
    if (api && api.tampa) api.tampa(null);
    if (!r || r.w < 60 || r.h < 60) {
      sincAcompanha();
      desenha(api);
      api.msg('A área ficou pequena demais. Clique em “Marcar área de desenho” e arraste um retângulo maior.');
      return;
    }
    var sf = (window.devicePixelRatio || 1);
    var areaNova = { x: r.x, y: r.y, w: r.w, h: r.h, sf: sf, rect: null, monitor: null, folha: trDoc || null };
    trArea = areaNova;
    trPerdido = false; trFase = 'desligado'; trMotivo = '';
    if (trUI.alvoCanvas) trUI.alvoCanvas.style.opacity = '';
    sincAcompanha();
    desenha(api);
    api.msg('Área marcada (' + Math.round(r.w) + '×' + Math.round(r.h) + ' px). Agora clique em “Ligar acompanhamento”.');
    if (R.rastreioFonte) {
      R.rastreioFonte().then(function (f) {
        if (!f || !f.ok || trArea !== areaNova) return;
        var d = leTitulo(f.nome);
        if (d) { areaNova.folha = d; sincAcompanha(); }
      }, function () { /* esperado: sem Clip aberto ou janela fechando */ });
    }
  }

  function iniciaMarcar(api) {
    if (!api) return;
    if (trMarcando) { cancelaMarcar(api, 'Marcação cancelada.'); return; }
    if (alinha) cancelaAlinhar(api, null);
    if (trLigado) desligaAcompanha(api, true);
    trMarcando = true; trAreaTemp = null;
    api.tampa(function (tipo, p, ev) {
      if (tipo === 'down') {
        trAreaTemp = { x0: ev.clientX, y0: ev.clientY, x1: ev.clientX, y1: ev.clientY };
        sincAcompanha(); desenha(api);
      } else if (tipo === 'move' && trAreaTemp) {
        trAreaTemp.x1 = ev.clientX; trAreaTemp.y1 = ev.clientY;
        desenha(api);
      } else if (tipo === 'up' && trAreaTemp) {
        trAreaTemp.x1 = ev.clientX; trAreaTemp.y1 = ev.clientY;
        finalizaMarcar(api);
      }
    }, 'crosshair');
    sincAcompanha(); desenha(api);
    api.msg('Arraste um retângulo em volta da área de desenho no Clip (sem os painéis). Esc cancela.');
  }

  function desenhaArea(tx, api, z) {
    if (!trMarcando || !trAreaTemp) return;
    var zz = z || 1, t = tAtual();
    var x0 = (Math.min(trAreaTemp.x0, trAreaTemp.x1) - t.x) / t.e;
    var y0 = (Math.min(trAreaTemp.y0, trAreaTemp.y1) - t.y) / t.e;
    var w = Math.abs(trAreaTemp.x1 - trAreaTemp.x0) / t.e;
    var h = Math.abs(trAreaTemp.y1 - trAreaTemp.y0) / t.e;
    tx.save();
    tx.setLineDash([6 / zz, 4 / zz]); tx.lineWidth = 2 / zz; tx.strokeStyle = '#57a8ff';
    tx.strokeRect(x0, y0, w, h);
    tx.restore();
  }

  if (R.aoModo) R.aoModo(function (m) {
    if (m && m.editando) {
      if (alinha && alinha.fase === 2 && !alinha.armado) arma(apiRef || window.EizouExtras.api);
    } else {
      if (trMarcando) cancelaMarcar(apiRef || window.EizouExtras.api, null);
      if (alinha) {
        if (alinha.fase === 1) cancelaAlinhar(null, null);
        else alinha.armado = false;
      }
    }
  });

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && trMarcando) {
        e.stopPropagation();
        cancelaMarcar(apiRef || (window.EizouExtras && window.EizouExtras.api), 'Marcação cancelada.');
        return;
      }
      if (e.key === 'Escape' && ativo() && alinha.armado) cancelaAlinhar(apiRef || (window.EizouExtras && window.EizouExtras.api), 'Realinhamento cancelado.');
    }, true);
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('beforeunload', function () { desligaAcompanha(null, true); });
  }

  window.RastreioReguas = {
    realinha: realinha, mesmoAlinhamento: mesmoAlinhamento,
    compoeT: compoeT, inverteT: inverteT, converteT: converteT,
    resultadoVale: resultadoVale, contaFalha: contaFalha, decideConta: decideConta, analisaJanela: analisaJanela,
    nomeDocumento: nomeDocumento, palavraDocumento: palavraDocumento, leTituloTexto: leTituloTexto, mesmoZoomOcr: mesmoZoomOcr, regiaoDaCaptura: regiaoDaCaptura,
    normalizaArea: normalizaArea
  };

  window.EizouExtras.registra({
    id: 'tracking', nome: 'Acompanhar a folha', desc: 'Acompanhar a folha no Clip, realinhar a folha com 2 cliques e testar a captura da janela do Clip Studio',
    painel: function (el, api) {
      apiRef = api;
      el.insertAdjacentHTML('beforeend',
        '<div style="display:flex;gap:4px;margin:4px 0"><button data-a="teste" style="flex:1">Testar captura da janela do Clip</button></div>' +
        '<div data-est inline style="font-size:10.5px;color:var(--mu);white-space:pre-wrap;word-break:break-word"></div>' +
        '<img data-visor alt="Foto do teste" style="display:none;width:100%;margin-top:4px;border:1px solid var(--bd);border-radius:3px">' +
        '<div style="margin:9px 0 2px;font-weight:600;color:var(--tx2)">Acompanhar a folha no Clip</div>' +
        '<div style="display:flex;gap:4px;margin:4px 0"><button data-a="area" style="flex:1">Marcar área de desenho</button><button data-a="acompanhar" style="flex:1">Ligar acompanhamento</button></div>' +
        '<div data-tr-est style="font-size:10.5px;color:var(--mu);white-space:pre-wrap;word-break:break-word"></div>' +
        '<div data-tr-info style="font-size:10.5px;color:var(--mu);margin-top:2px;white-space:pre-wrap;word-break:break-word"></div>' +
        '<div style="display:flex;gap:4px;margin:8px 0 4px"><button data-a="realinhar" style="flex:1">Realinhar com 2 cliques</button><button data-a="normal" title="Tirar a transformação e voltar as réguas ao lugar salvo">Voltar ao normal</button></div>' +
        '<div data-alin style="font-size:10.5px;color:var(--mu);white-space:pre-wrap;word-break:break-word"></div>');
      estado = el.querySelector('[data-est]');
      visor = el.querySelector('[data-visor]');
      botao = el.querySelector('[data-a="teste"]');
      alinhaEst = el.querySelector('[data-alin]');
      btnAlinhar = el.querySelector('[data-a="realinhar"]');
      btnNormal = el.querySelector('[data-a="normal"]');
      btnArea = el.querySelector('[data-a="area"]');
      btnAcomp = el.querySelector('[data-a="acompanhar"]');
      trEst = el.querySelector('[data-tr-est]');
      trInfo = el.querySelector('[data-tr-info]');
      trUI.alvoCanvas = typeof document !== 'undefined' ? document.getElementById('tela') : null;
      garanteBadge();
      botao.onclick = function () { if (trLigado) desligaAcompanha(apiRef, true); testar(); };
      btnAlinhar.onclick = function () { iniciaAlinhar(apiRef); };
      btnArea.onclick = function () { if (trMarcando) cancelaMarcar(apiRef, 'Marcação cancelada.'); else iniciaMarcar(apiRef); };
      btnAcomp.onclick = function () { ligaAcompanha(apiRef); };
      btnNormal.onclick = function () {
        if (trLigado) desligaAcompanha(apiRef, true);
        if (trMarcando) cancelaMarcar(apiRef, null);
        cancelaAlinhar(apiRef, null);
        if (window.Reguas && window.Reguas.aplicaT) window.Reguas.aplicaT({ e: 1, x: 0, y: 0 });
        sincAlinha();
        if (apiRef) { desenha(apiRef); apiRef.msg('Réguas de volta ao lugar salvo (alinhamento normal).'); }
      };
      sincAlinha();
      sincAcompanha();
      mostra('O teste tira uma foto da janela do Clip. As réguas do Du-Du não devem aparecer.');
    },
    desenha: function (tx, api, z) { desenhaMarcas(tx, api, z); desenhaArea(tx, api, z); },
    editar: function (on) {
      if (!on && trMarcando) cancelaMarcar(apiRef || (window.EizouExtras && window.EizouExtras.api), null);
      if (on || !alinha) return;
      /* outra ferramenta pediu o mouse (ainda estamos no modo ajustar): cancela o realinhamento */
      if (typeof document !== 'undefined' && document.body && document.body.classList && document.body.classList.contains('edita')) {
        cancelaAlinhar(apiRef || window.EizouExtras.api, null);
        return;
      }
      alinha.armado = false;
      if (alinha.fase === 1) cancelaAlinhar(null, null);
    }
  });
})();
