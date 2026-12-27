/* Motor de pincéis da Bancada (27/12, pedido do Lucas: "a qualidade da linha tá meio chumbus" e "não sei onde estão
 * os outros brushs"). Em vez de ligar pontos com lineTo (que deixava a linha cheia de calombos e quinas), o traço é
 * feito como nos programas de desenho: carimbos redondos bem juntinhos (espaçamento em % do raio), passando por uma
 * curva suave entre os pontos, com a pressão interpolada de carimbo em carimbo, estabilizador por média e pontas
 * afinadas (começo na hora, fim refeito ao soltar). Cada ferramenta tem várias "sub-ferramentas" (pincéis prontos),
 * como no Clip Studio, e cada uma lembra o seu tamanho e opacidade.
 *
 * Pincel = { id, ferr, nome, tam, opac, dureza (0 macio … 1 duro), espaco (× raio), pTam (quanto a pressão mexe no
 *            tamanho), pOpac (… na opacidade), fluxo (opacidade de cada carimbo), afina (px de ponta, × tamanho),
 *            grao (0…1, textura de papel), minimo (tamanho mínimo com pressão zero, × tamanho) } */
(function (g) {
  'use strict';
  var LISTA = [
    { id: 'canetaG', ferr: 'caneta', nome: 'Caneta G', d: 'Nanquim com pontas finas', tam: 5, opac: 100, dureza: 1, espaco: 0.12, pTam: 0.85, pOpac: 0, fluxo: 1, afina: 3, grao: 0, minimo: 0.12 },
    { id: 'canetaR', ferr: 'caneta', nome: 'Caneta redonda', d: 'Traço uniforme e limpo', tam: 4, opac: 100, dureza: 1, espaco: 0.12, pTam: 0.35, pOpac: 0, fluxo: 1, afina: 0, grao: 0, minimo: 0.5 },
    { id: 'tinta', ferr: 'caneta', nome: 'Pincel de tinta', d: 'Grosso e fino com a força', tam: 12, opac: 100, dureza: 0.95, espaco: 0.08, pTam: 1, pOpac: 0, fluxo: 1, afina: 4, grao: 0, minimo: 0.05 },
    { id: 'marcador', ferr: 'caneta', nome: 'Marcador', d: 'Largura fixa, um pouco transparente', tam: 14, opac: 75, dureza: 0.9, espaco: 0.1, pTam: 0, pOpac: 0, fluxo: 1, afina: 0, grao: 0, minimo: 1 },
    { id: 'lapis', ferr: 'lapis', nome: 'Lápis', d: 'Grafite com grão de papel', tam: 3, opac: 85, dureza: 0.85, espaco: 0.15, pTam: 0.4, pOpac: 0.6, fluxo: 0.9, afina: 1.5, grao: 0.45, minimo: 0.4 },
    { id: 'rascunho', ferr: 'lapis', nome: 'Lápis de rascunho', d: 'Macio e clarinho, para esboçar', tam: 6, opac: 45, dureza: 0.6, espaco: 0.15, pTam: 0.5, pOpac: 0.7, fluxo: 0.8, afina: 1, grao: 0.55, minimo: 0.3 },
    { id: 'giz', ferr: 'lapis', nome: 'Giz de cera', d: 'Grosso, com muita textura', tam: 14, opac: 95, dureza: 0.8, espaco: 0.12, pTam: 0.3, pOpac: 0.4, fluxo: 0.95, afina: 0, grao: 0.75, minimo: 0.6 },
    { id: 'aero', ferr: 'aero', nome: 'Aerógrafo', d: 'Bem macio, para sombra e luz', tam: 40, opac: 100, dureza: 0, espaco: 0.08, pTam: 0.2, pOpac: 1, fluxo: 0.06, afina: 0, grao: 0, minimo: 0.6 },
    { id: 'macio', ferr: 'aero', nome: 'Pincel macio', d: 'Borda suave, cobre bem', tam: 18, opac: 100, dureza: 0.45, espaco: 0.1, pTam: 0.6, pOpac: 0.5, fluxo: 0.35, afina: 1, grao: 0, minimo: 0.3 },
    { id: 'aquarela', ferr: 'aero', nome: 'Aquarela', d: 'Transparente, junta cor ao passar', tam: 24, opac: 60, dureza: 0.3, espaco: 0.1, pTam: 0.4, pOpac: 0.6, fluxo: 0.18, afina: 0, grao: 0.25, minimo: 0.5 },
    { id: 'borrachaD', ferr: 'borracha', nome: 'Borracha dura', d: 'Apaga com borda firme', tam: 12, opac: 100, dureza: 1, espaco: 0.12, pTam: 0.4, pOpac: 0, fluxo: 1, afina: 0, grao: 0, minimo: 0.5 },
    { id: 'borrachaM', ferr: 'borracha', nome: 'Borracha macia', d: 'Apaga aos poucos, borda suave', tam: 30, opac: 100, dureza: 0.2, espaco: 0.1, pTam: 0.3, pOpac: 0.5, fluxo: 0.3, afina: 0, grao: 0, minimo: 0.5 }
  ];
  var POR_ID = {}; LISTA.forEach(function (p) { POR_ID[p.id] = p; });
  function daFerr(f) { return LISTA.filter(function (p) { return p.ferr === f; }); }

  /* carimbo macio: um degradê radial em escala de cinza (alfa) num canvas, pintado com a cor por source-in; cache por
   * dureza+cor. Duro (dureza ≥ .97): arc() mesmo, que o canvas já suaviza a borda. */
  var STAMP = {};
  function carimbo(dureza, cor) {
    var k = Math.round(dureza * 20) + '|' + cor;
    if (STAMP[k]) return STAMP[k];
    var n = 128, c = document.createElement('canvas'); c.width = c.height = n;
    var x = c.getContext('2d'), gr = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2), h = Math.min(0.97, Math.max(0, dureza));
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(h, 'rgba(0,0,0,1)');
    gr.addColorStop(Math.min(1, h + (1 - h) * 0.5), 'rgba(0,0,0,' + (0.35 + h * 0.3) + ')'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, n, n); x.globalCompositeOperation = 'source-in'; x.fillStyle = cor; x.fillRect(0, 0, n, n);
    var ks = Object.keys(STAMP); if (ks.length > 40) delete STAMP[ks[0]];
    return (STAMP[k] = c);
  }
  /* grão de papel: ruído fixo, repetido; tirado do traço com destination-out (lápis, giz, aquarela) */
  var GRAO = null;
  function grao() {
    if (GRAO) return GRAO;
    var n = 256, c = document.createElement('canvas'); c.width = c.height = n;
    var x = c.getContext('2d'), im = x.createImageData(n, n), d = im.data, s = 1234567;
    for (var i = 0; i < n * n; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      var r = (s >> 8) / 8388608, v = Math.pow(r, 2.2);   // muitos pontos claros, poucos fortes: parece papel
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 0; d[i * 4 + 3] = Math.round(v * 255);
    }
    x.putImageData(im, 0, 0);
    return (GRAO = c);
  }
  function aplicaGrao(buf, forca) {
    if (!forca) return buf;
    var x = buf.getContext('2d');
    x.save(); x.globalCompositeOperation = 'destination-out'; x.globalAlpha = Math.min(1, forca);
    x.fillStyle = x.createPattern(grao(), 'repeat'); x.fillRect(0, 0, buf.width, buf.height); x.restore();
    return buf;
  }

  /* um carimbo */
  function pinga(x, gg, px, py, r, alfa, pin, cor) {
    if (r < 0.25 || alfa <= 0) return;
    x.globalAlpha = Math.min(1, alfa);
    if (pin.mascara) { var tm = pontaTingida(pin, cor); x.drawImage(tm, px - r, py - r, r * 2, r * 2); return; }   // pincel com imagem de ponta (importado do Clip Studio)
    if (pin.dureza >= 0.97) { x.fillStyle = cor; x.beginPath(); x.arc(px, py, r, 0, 6.2832); x.fill(); }
    else { var st = carimbo(pin.dureza, cor), rr = r * 1.05; x.drawImage(st, px - rr, py - rr, rr * 2, rr * 2); }
  }

  /* Traço em andamento: guarda os pontos (já estabilizados) e desenha só o que falta. */
  function Traco(pin, opc) {
    this.pin = pin; this.tam = opc.tam; this.cor = opc.cor; this.estab = opc.estab || 0;
    this.pts = []; this.crus = []; this.feito = 0; this.resto = 0; this.dist = 0; this.ultD = null;
  }
  Traco.prototype.raio = function (pr, dAteAqui, dTotal) {
    var pin = this.pin, t = this.tam, prs = Math.max(0, Math.min(1, pr));
    var w = t * (1 - pin.pTam * (1 - prs)); w = Math.max(t * pin.minimo * (pin.pTam ? 1 : 0), w);
    if (pin.afina) {
      var L = Math.max(4, pin.afina * t + 6);
      if (dAteAqui < L) w *= 0.15 + 0.85 * Math.sin(Math.min(1, dAteAqui / L) * Math.PI / 2);
      if (dTotal != null && dTotal - dAteAqui < L) w *= 0.15 + 0.85 * Math.sin(Math.max(0, (dTotal - dAteAqui) / L) * Math.PI / 2);
    }
    return Math.max(0.3, w / 2);
  };
  Traco.prototype.alfa = function (pr) { var pin = this.pin; return pin.fluxo * (1 - pin.pOpac * (1 - Math.max(0, Math.min(1, pr)))); };
  /* estabilizador: média dos últimos N pontos crus (N cresce com o "Estabilizar"), e a pressão também suavizada */
  Traco.prototype.poe = function (x, y, pr) {
    this.crus.push({ x: x, y: y, p: pr });
    var n = 1 + Math.round(this.estab / 7), ini = Math.max(0, this.crus.length - n), sx = 0, sy = 0, sp = 0, k = 0;
    for (var i = ini; i < this.crus.length; i++) { sx += this.crus[i].x; sy += this.crus[i].y; sp += this.crus[i].p; k++; }
    var p = { x: sx / k, y: sy / k, p: sp / k };
    var u = this.pts[this.pts.length - 1];
    if (u && Math.hypot(p.x - u.x, p.y - u.y) < 0.35) { u.p = Math.max(u.p, p.p); return; }   // parado: não empilha carimbo
    this.pts.push(p);
  };
  /* desenha a curva (quadrática pelos pontos médios) do ponto `de` até o fim, em carimbos espaçados */
  Traco.prototype.desenha = function (ctx, ateFim, dTotal) {
    var P = this.pts, n = P.length, pin = this.pin, cor = this.cor;
    if (!n) return;
    if (n === 1 && ateFim) { var r1 = this.raio(P[0].p, pin.afina ? 9999 : 0, null); pinga(ctx, null, P[0].x, P[0].y, r1, this.alfa(P[0].p), pin, cor); return; }
    var seg = ateFim ? n - 1 : n - 2;   // o último trecho espera o próximo ponto para saber a curva (menos no fim)
    for (var i = Math.max(1, this.feito); i <= seg; i++) {
      var a = i === 1 ? P[0] : { x: (P[i - 2].x + P[i - 1].x) / 2, y: (P[i - 2].y + P[i - 1].y) / 2, p: (P[i - 2].p + P[i - 1].p) / 2 };
      var c = P[i - 1];
      var b = i === n - 1 && ateFim ? P[i] : { x: (P[i - 1].x + P[i].x) / 2, y: (P[i - 1].y + P[i].y) / 2, p: (P[i - 1].p + P[i].p) / 2 };
      var L = Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y), passos = Math.max(1, Math.ceil(L * 2));
      var px = a.x, py = a.y;
      for (var s = 1; s <= passos; s++) {
        var t = s / passos, mt = 1 - t;
        var qx = mt * mt * a.x + 2 * mt * t * c.x + t * t * b.x, qy = mt * mt * a.y + 2 * mt * t * c.y + t * t * b.y;
        var d = Math.hypot(qx - px, qy - py); px = qx; py = qy;
        this.dist += d; this.resto += d;
        var pr = a.p + (b.p - a.p) * t, r = this.raio(pr, this.dist, dTotal), passo = Math.max(0.35, r * 2 * pin.espaco);
        if (this.ultD === null || this.resto >= passo) { this.resto = 0; this.ultD = this.dist; pinga(ctx, null, qx, qy, r, this.alfa(pr), pin, cor); }
      }
    }
    this.feito = seg + 1;
  };
  /* comprimento total (para afinar o fim) */
  Traco.prototype.comprimento = function () { var P = this.pts, L = 0; for (var i = 1; i < P.length; i++) L += Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y); return L; };
  /* refaz tudo do zero num canvas (no soltar, com a ponta do fim afinada) */
  Traco.prototype.refaz = function (buf) {
    var x = buf.getContext('2d'); x.clearRect(0, 0, buf.width, buf.height);
    this.feito = 0; this.resto = 0; this.dist = 0; this.ultD = null;
    this.desenha(x, true, this.pin.afina ? this.comprimento() : null);
  };

  /* prévia de um pincel (para a lista): um S com pressão subindo e descendo */
  function previa(pin, cv, cor) {
    var x = cv.getContext('2d'), w = cv.width, h = cv.height; x.clearRect(0, 0, w, h);
    var tm = Math.min(h * 0.42, Math.max(2, pin.tam)), tr = new Traco(pin, { tam: tm, cor: cor || '#222', estab: 0 });
    for (var i = 0; i <= 40; i++) { var t = i / 40; tr.pts.push({ x: 8 + t * (w - 16), y: h / 2 + Math.sin(t * Math.PI * 2) * h * 0.22, p: Math.sin(t * Math.PI) }); }
    var b = document.createElement('canvas'); b.width = w; b.height = h;
    tr.desenha(b.getContext('2d'), true, tr.comprimento());
    aplicaGrao(b, pin.grao);
    x.globalAlpha = pin.opac / 100; x.drawImage(b, 0, 0); x.globalAlpha = 1;
  }

  /* pincéis importados (Clip Studio): a imagem da ponta vira uma máscara (preto = tinta; ou o alfa, se a imagem já tiver
   * transparência), pintada com a cor do traço na hora */
  var TINT = {};
  function pontaTingida(pin, cor) {
    var k = pin.id + '|' + cor; if (TINT[k]) return TINT[k];
    var m = pin.mascara, c = document.createElement('canvas'); c.width = m.width; c.height = m.height;
    var x = c.getContext('2d'); x.drawImage(m, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = cor; x.fillRect(0, 0, c.width, c.height);
    var ks = Object.keys(TINT); if (ks.length > 30) delete TINT[ks[0]];
    return (TINT[k] = c);
  }
  function mascaraDe(img) {
    var n = Math.min(256, Math.max(img.naturalWidth, img.naturalHeight)) || 64, c = document.createElement('canvas'); c.width = c.height = n;
    var x = c.getContext('2d'), s = n / Math.max(img.naturalWidth, img.naturalHeight), w = img.naturalWidth * s, h = img.naturalHeight * s;
    x.drawImage(img, (n - w) / 2, (n - h) / 2, w, h);
    var im = x.getImageData(0, 0, n, n), d = im.data, opacos = 0;
    for (var i = 3; i < d.length; i += 4) if (d[i] > 245) opacos++;
    var porLuz = opacos > d.length / 4 * 0.9;   // quase tudo opaco: a tinta é o escuro
    for (var j = 0; j < d.length; j += 4) {
      var a = porLuz ? 255 - (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) : d[j + 3];
      d[j] = d[j + 1] = d[j + 2] = 0; d[j + 3] = a;
    }
    x.putImageData(im, 0, 0); return c;
  }
  /* põe/atualiza pincéis vindos de fora; devolve uma promessa que resolve quando as pontas carregaram */
  function registra(lista) {
    var esperas = [];
    (lista || []).forEach(function (p) {
      if (!p || !p.id || !p.ferr) return;
      var i = LISTA.findIndex(function (x) { return x.id === p.id; }); if (i >= 0) LISTA.splice(i, 1);
      LISTA.push(p); POR_ID[p.id] = p;
      if (p.ponta && !p.mascara) esperas.push(new Promise(function (ok) { var im = new Image(); im.onload = function () { try { p.mascara = mascaraDe(im); } catch (e) { /* esperado: imagem estranha, fica redondo */ } ok(); }; im.onerror = function () { ok(); }; im.src = p.ponta; }));
    });
    return Promise.all(esperas);
  }
  function tira(id) { var i = LISTA.findIndex(function (x) { return x.id === id; }); if (i >= 0) LISTA.splice(i, 1); delete POR_ID[id]; }

  g.Pinceis = { registra: registra, tira: tira, LISTA: LISTA, porId: function (id) { return POR_ID[id] || null; }, daFerr: daFerr, Traco: Traco, aplicaGrao: aplicaGrao, previa: previa };
})(window);
