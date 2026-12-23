/* ============================================================
 * volei/volei.js — partida de vôlei, dupla contra dupla, jogada sozinha (só para assistir).
 * Uma janela larga e transparente no pé da tela; cada modelo (4 Du-Dus, a bola e a rede) num canvas próprio, todos no
 * mesmo relógio (player do Du-Du 3D em modo manual: avanca). A lógica do ponto é a do partida.js que veio com os modelos
 * (C:\GodotGames\dudu\volei), sem three.js: o ponto inteiro é montado antes (toques, voos da bola em parábola, quem
 * marca) e cada golpe começa antes para a bola chegar na mão dele no quadro do contato (extras.contato do .glb).
 * Vista de lado, câmera ortográfica: x = quadra (rede em 0), y = altura, z só decide quem fica na frente.
 * ?praia=1: as duas duplas com o uniforme de praia.
 * ============================================================ */
(function () {
  'use strict';
  var api = window.api || {}, V = api.volei || {}, S = window.Sons || null;
  var RAIO = 0.13, ALTURA_REDE = 1.15, G = 4.6, FUNDO = 1.75, FRENTE = 0.62, ATAQUE = 0.80;
  var K = 105;   // px por unidade (o Du-Du fica com ~136 px, como o mascote)
  var palco = document.getElementById('palco'), placarEl = document.getElementById('placar');
  var W = palco.clientWidth || 680, H = palco.clientHeight || 330, CHAO = H - 6, MEIO = W / 2;
  var praia = /[?&]praia=1/.test(location.search);
  var sfxOn = true, mudoOn = false;
  function som(n, k) { if (S && sfxOn && !mudoOn && !document.hidden) S.toca(n, k); }
  if (api.cmdSfxConfig) Promise.resolve(api.cmdSfxConfig()).then(function (c) { sfxOn = !(c && c.enabled === false); }).catch(function () {});
  if (api.mudoGet) Promise.resolve(api.mudoGet()).then(function (v) { mudoOn = !!v; }).catch(function () {});
  var suave = function (u) { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
  var URL3D = function (f) { return 'dudu-asset://personagens/' + encodeURIComponent('3d/volei/' + f); };

  /* ---------- canvases ---------- */
  function cria(cls, w, h) { var c = document.createElement('canvas'); c.className = cls; c.style.width = w + 'px'; c.style.height = h + 'px'; palco.appendChild(c); return c; }
  function poe(c, x, y, wU, y0U, hU, z) {   // modelo com origem (x, y) em unidades; o canvas mostra wU de largura, de y0U até y0U + hU
    c.style.left = Math.round(MEIO + x * K - wU * K / 2) + 'px';
    c.style.top = Math.round(CHAO - (y + y0U + hU) * K) + 'px';
    c.style.zIndex = String(100 + Math.round(z * 100));
  }

  /* ---------- jogadores ---------- */
  var UMA = {};
  ['volei_saque', 'volei_manchete', 'volei_toque', 'volei_cortada', 'volei_bloqueio', 'volei_mergulho', 'volei_pega', 'volei_erra'].forEach(function (n) { UMA[n] = 1; UMA[n + '_esquerda'] = 1; });
  function Jogador(lado, casa, arquivo) {
    this.lado = lado; this.casa = casa; this.x = casa.x; this.z = casa.z; this.suf = lado ? '_esquerda' : '';
    this.roteiro = []; this.passos = []; this.atual = ''; this.golpe = null; this.p = null; this.mostraBola = false;
    this.cv = cria('jog', 1.5 * K, 1.7 * K);
    var self = this;
    this.pronto = Dudu3D.criar(this.cv, URL3D(arquivo), { parado: true, umaVez: UMA, repouso: 'volei_espera' + this.suf }).then(function (pl) {
      self.p = pl; self.anims = pl.animacoes();
      pl.gancho(function (dt, h) { var b = h.no('bola'); if (b && !self.mostraBola) { b.s[0] = b.s[1] = b.s[2] = 0; } });
    });
  }
  Jogador.prototype.nome = function (n) { return this.anims && this.anims.indexOf(n + this.suf) >= 0 ? n + this.suf : n; };
  Jogador.prototype.contato = function (n) { return CONTATO[this.nome(n)]; };
  Jogador.prototype.duracao = function (n) { return this.p ? this.p.duracao(this.nome(n)) : 1.2; };
  Jogador.prototype.toca = function (n, desde) {
    if (!this.p) return;
    var nn = this.nome(n);
    if (this.atual === nn && !UMA[nn] && desde == null) return;
    this.p.toca(nn, UMA[nn] ? nn : undefined, desde);   // golpe: fica no último quadro até a próxima ordem
    this.atual = nn;
  };
  /* contato de cada golpe (extras.contato no .glb; o da esquerda tem o x trocado) */
  var CONTATO = {
    volei_saque: { t: 1.02, bola: [0.047, 1.04, 0.411] }, volei_manchete: { t: 0.5, bola: [0.276, 0.595, 0.231] }, volei_toque: { t: 0.55, bola: [0.283, 0.895, 0.238] },
    volei_cortada: { t: 0.8, bola: [0.045, 1.4, 0.41] }, volei_bloqueio: { t: 0.52, bola: [0.306, 1.31, 0.257] }, volei_mergulho: { t: 0.52, bola: [0.866, 0.79, 0.753] },
    volei_pega: { t: 0.52, bola: [0.23, 0.48, 0.193] }, volei_erra: { t: 0.5, bola: [0.237, 0.985, 0.199] }
  };
  Object.keys(CONTATO).forEach(function (n) { var c = CONTATO[n]; CONTATO[n + '_esquerda'] = { t: c.t, bola: [-c.bola[0], c.bola[1], c.bola[2]] }; });

  /* ---------- partida (partida.js, sem three.js) ---------- */
  var times = praia ? ['dudu_volei_praia.glb', 'dudu_volei_praia.glb'] : ['dudu_volei_vermelho.glb', 'dudu_volei_azul.glb'];
  var J = [0, 1].map(function (l) { return [0, 1].map(function (i) { var s = l ? 1 : -1; return new Jogador(l, { x: s * (i ? FRENTE : FUNDO), z: i ? -0.30 : 0.22 }, times[l]); }); });
  var todos = [J[0][0], J[0][1], J[1][0], J[1][1]];
  var placar = [0, 0], t = 0, voos = [], eventos = [], toques = [], saque = null, ganha = 0, fimT = 0, caiu = 0, ant = null;
  var rnd = Math.random;

  /* bola e rede */
  var bolaCv = cria('bola', 0.44 * K, 0.44 * K), redeCv = cria('rede', 2.9 * K, 1.75 * K), bola = null, rede = null;
  var bAng = 0, bGiro = 0;
  var qz = function (r, a) { r[0] = 0; r[1] = 0; r[2] = Math.sin(a / 2); r[3] = Math.cos(a / 2); };
  var pBola = Dudu3D.criar(bolaCv, URL3D('bola_volei.glb'), { parado: true, repouso: 'parada', janela: { x0: -0.22, x1: 0.22, y0: -0.22, y1: 0.22 },
    umaVez: { quica_leve: 1, quica: 1, quica_forte: 1, entra: 1, sai: 1 }, semFade: { quica_leve: 1, quica: 1, quica_forte: 1 } }).then(function (pl) {
    bola = pl;
    pl.gancho(function (dt, h) { var d = h.no('direcao'), v = h.no('direcao_volta'), g = h.no('giro'); if (d) qz(d.r, bAng); if (v) qz(v.r, -bAng); if (g) qz(g.r, bGiro); });
  });
  var pRede = Dudu3D.criar(redeCv, URL3D('rede_volei.glb'), { parado: true, repouso: 'parada', janela: { x0: -1.45, x1: 1.45, y0: -0.1, y1: 1.65 },
    umaVez: { bate_tras: 1, bate_frente: 1, bate_tras_esquerda: 1, bate_frente_esquerda: 1, bate_tras_direita: 1, bate_frente_direita: 1, fita: 1 } }).then(function (pl) {
    rede = pl;
    /* a rede fica de frente para a câmera: na quadra vista de lado ela divide os lados, então gira ~78° (aparece estreita, como em perspectiva) */
    pl.gancho(function (dt, h) { var n = h.no('rede'); if (n) { var a = 78 * Math.PI / 180; n.r[0] = 0; n.r[1] = Math.sin(a / 2); n.r[2] = 0; n.r[3] = Math.cos(a / 2); } });
  });
  function amassa(n, nx, ny) { if (!bola) return; if (nx * nx + ny * ny > 1e-6) bAng = Math.atan2(-nx, ny); bola.toca(n, 'parada'); som('pok', n === 'quica' ? 0.7 : 0.4); }
  function redeToca(n) { if (rede) rede.toca(n, 'parada'); }

  function onde(j, tt) {
    var x = j.x0, z = j.z0, dx = 0;
    for (var i = 0; i < j.passos.length; i++) { var p = j.passos[i]; if (tt < p.a) continue; var u = suave((tt - p.a) / (p.b - p.a)); x = p.x0 + (p.x - p.x0) * u; z = p.z0 + (p.z - p.z0) * u; dx = tt < p.b - 0.08 ? p.x - p.x0 : 0; }
    return { x: x, z: z, dx: dx };
  }
  function alvo(j, clip, x, z) { var b = j.contato(clip).bola; return { x: x + b[0], y: b[1], z: z + b[2] }; }
  function pos(tt) {
    var v = null; for (var i = 0; i < voos.length; i++) if (tt < voos[i].t1) { v = voos[i]; break; }
    v = v || voos[voos.length - 1];
    var u = Math.min(1, Math.max(0, (tt - v.t0) / (v.t1 - v.t0))), a = v.p0, b = v.p1;
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u + 4 * v.h * u * (1 - u), z: a.z + (b.z - a.z) * u };
  }
  function vel(tt) { var a = pos(tt), b = pos(tt + 0.005); return { x: (b.x - a.x) / 0.005, y: (b.y - a.y) / 0.005 }; }

  function novoPonto(saca) {
    t = 0; voos = []; eventos = []; toques = [];
    todos.forEach(function (j) { j.roteiro = []; j.passos = []; j.x0 = j.x; j.z0 = j.z; j.livre = 0; j.cx = j.x; j.cz = j.z; j.fim = 0; j.golpe = null; });
    var outro = function (l) { return 1 - l; }, sinal = function (l) { return l ? 1 : -1; }, r = rnd;
    var L = saca, tt = 1.6, p, ganhou = null, fimBola = null, trocas = 0;
    function vai(j, x, z, a, b) { var o = onde(j, a); if (Math.hypot(x - o.x, z - o.z) > 0.02) j.passos.push({ a: a, b: Math.max(b, a + 0.1), x0: o.x, z0: o.z, x: x, z: z }); j.cx = x; j.cz = z; }
    function toca(j, clip, quando, x, z) {
      if (x == null) x = j.cx; if (z == null) z = j.cz;
      var c = j.contato(clip), ini = quando - c.t, T = j.duracao(clip);
      vai(j, x, z, Math.max(j.livre, Math.min(ini, quando - 1.3)), quando - 0.12); j.roteiro.push({ t: ini, clip: clip, fim: ini + T }); j.livre = quando + 0.15; j.fim = ini + T;
      var q = { x: x + c.bola[0], y: c.bola[1], z: z + c.bola[2] }; toques.push({ t: quando, p: q, j: j, clip: clip }); return q;
    }
    function voa(p0, t0, p1, t1, h) {
      var d = t1 - t0; if (h == null) h = G * d * d / 8;
      if (p0.x * p1.x < 0) { var u = p0.x / (p0.x - p1.x), y = p0.y + (p1.y - p0.y) * u, f = ALTURA_REDE + RAIO + 0.03 - y; h = Math.max(h, f / (4 * u * (1 - u))); }
      voos.push({ p0: p0, t0: t0, p1: p1, t1: t1, h: h });
    }
    function casa(j, quando) { var a = Math.max(j.fim || 0, quando); vai(j, j.casa.x, j.casa.z, a, a + 0.7); }
    var s = J[L][0]; p = toca(s, 'volei_saque', tt, sinal(L) * 2.15, 0.22); saque = { j: s, t: tt }; casa(s, tt + 0.8);
    L = outro(L);
    function passe(j, clip, dt, x, z) { tt += dt; var n = alvo(j, clip, x, z); voa(p, tt - dt, n, tt); p = toca(j, clip, tt, x, z); }
    passe(J[L][0], 'volei_manchete', 1.05, sinal(L) * (FUNDO - 0.1 + 0.2 * r()), 0.1 + 0.25 * r());
    while (ganhou === null) {
      var Sg = sinal(L), fundo = J[L][0], frente = J[L][1], O = outro(L), of = J[O][0], oa = J[O][1]; trocas++;
      passe(frente, 'volei_toque', 0.85, Sg * (FRENTE + 0.02), -0.30);
      var mergulhou = toques[toques.length - 2].clip === 'volei_mergulho';
      if (mergulhou) { casa(fundo, tt); passe(of, 'volei_manchete', 1.05, -Sg * (FUNDO - 0.1 + 0.2 * r()), 0.1 + 0.2 * r()); L = O; continue; }
      passe(fundo, 'volei_cortada', 1.0, Sg * ATAQUE, 0.16); casa(fundo, tt + 0.75);
      var q = trocas > 5 ? 0.75 + 0.25 * r() : r(), c;
      if (q < 0.30) { passe(of, 'volei_manchete', 0.62, -Sg * FUNDO, 0.15 + 0.2 * r()); L = O; }
      else if (q < 0.48) { passe(of, 'volei_mergulho', 0.72, -Sg * (FUNDO + 0.15), 0.15); L = O; }
      else if (q < 0.68) { passe(oa, 'volei_bloqueio', 0.30, -Sg * 0.36, 0.10); casa(oa, tt + 0.7); c = { x: Sg * (1.0 + 0.5 * r()), y: RAIO, z: 0.5 }; voa(p, tt, c, tt + 0.55); tt += 0.55; p = c; ganhou = O; fimBola = Sg; }
      else if (q < 0.78) {
        var m = { x: Sg * (RAIO + 0.01), y: 0.93, z: 0.35 }; voa(p, tt, m, tt + 0.26, 0.02); tt += 0.26;
        (function (Sx) { eventos.push({ t: tt, f: function () { redeToca(Sx > 0 ? 'bate_frente' : 'bate_tras'); amassa('quica_leve', Sx, 0); } }); })(Sg);
        c = { x: Sg * 0.42, y: RAIO, z: 0.45 }; voa(m, tt, c, tt + 0.5, 0.02); tt += 0.5; p = c; ganhou = O; fimBola = Sg;
      }
      else if (q < 0.88) { passe(of, 'volei_erra', 0.60, -Sg * FUNDO, 0.2); c = { x: -Sg * 0.75, y: RAIO, z: 0.5 }; voa(p, tt, c, tt + 0.75); tt += 0.75; p = c; ganhou = L; fimBola = Sg; }
      else { c = { x: -Sg * (1.3 + 0.3 * r()), y: RAIO, z: 0.55 }; voa(p, tt, c, tt + 0.52); tt += 0.52; p = c; ganhou = L; fimBola = -Sg; }
    }
    caiu = tt;
    [[0.42, 0.5, 0.6], [0.17, 0.3, 0.4], [0.05, 0.15, 0.22]].forEach(function (k) {
      var h = k[0], d = k[1], dt = k[2], a = p, dir = fimBola == null ? 1 : fimBola;
      eventos.push({ t: tt, f: function () { amassa(h > 0.3 ? 'quica' : 'quica_leve', 0, 1); } });
      p = { x: a.x + dir * d * 0.8, y: RAIO, z: a.z + d * 0.1 }; if (p.x * a.x < 0 || Math.abs(p.x) < 0.2) p.x = a.x;
      voa(a, tt, p, tt + dt, h); tt += dt;
    });
    ganha = ganhou;
    eventos.push({ t: caiu, f: function () { placar[ganha]++; mostraPlacar(ganha); } });
    fimT = Math.max.apply(null, [caiu + 2.5].concat(todos.map(function (j) { return j.fim || 0; })));
    eventos.push({ t: fimT - 0.4, f: function () { if (bola) bola.toca('sai', 'sai'); } });
    toques.slice(1).forEach(function (e) { eventos.push({ t: e.t, f: function () { var v = vel(e.t + 0.01); amassa(e.clip === 'volei_cortada' ? 'quica' : 'quica_leve', v.x, v.y); } }); });
    todos.forEach(function (j) { j.roteiro.sort(function (a, b) { return a.t - b.t; }); });
    eventos.sort(function (a, b) { return a.t - b.t; });
    if (bola) bola.toca('parada');
  }

  function mostraPlacar(quem) {
    placarEl.innerHTML = '<b class="t0">' + placar[0] + '</b><i>×</i><b class="t1">' + placar[1] + '</b>';
    if (quem != null) { var el = placarEl.querySelector('.t' + quem); if (el) { el.classList.add('ponto'); setTimeout(function () { el.classList.remove('ponto'); }, 700); } }
  }

  function passo(dt) {
    t += dt;
    if (t >= fimT) { novoPonto(ganha); dt = 0; }
    while (eventos.length && eventos[0].t <= t) { try { eventos.shift().f(); } catch (e) {} }
    todos.forEach(function (j) {
      var o = onde(j, t), ajuste = null; j.x = o.x; j.z = o.z;
      while (j.roteiro.length && j.roteiro[0].t <= t) { var g = j.roteiro.shift(); j.golpe = g; j.toca(g.clip, t - g.t); ajuste = true; }
      if (j.golpe && t >= j.golpe.fim) j.golpe = null;
      if (!j.golpe) {
        var sacando = saque.j === j && t < saque.t, fim = t > caiu + 0.1;
        if (Math.abs(o.dx) > 0.12 && !sacando) { var s = j.suf; j.suf = ''; j.toca(o.dx > 0 ? 'andando' : 'andando_esquerda'); j.suf = s; }
        else j.toca(sacando ? 'volei_parado' : fim ? (j.lado === ganha ? 'volei_comemora' : 'triste') : 'volei_espera');
      }
      j.mostraBola = saque.j === j && t < saque.t;   // a bola solta assume depois do saque
      if (j.p) { j.p.avanca(ajuste ? 0 : dt); poe(j.cv, j.x, 0, 1.5, -0.1, 1.7, j.z); }
    });
    var pb = pos(t);
    bolaCv.style.visibility = t >= saque.t ? 'visible' : 'hidden';
    if (ant) bGiro += -(pb.x - ant.x) / RAIO * 0.5;
    ant = pb;
    if (bola) { bola.avanca(dt); poe(bolaCv, pb.x, pb.y, 0.44, -0.22, 0.44, pb.z); }
    if (rede) rede.avanca(dt);
  }

  /* relógio único, ~30 quadros/s; parado com a janela escondida */
  var ult = 0, pausado = false;
  function quadro(ts) {
    requestAnimationFrame(quadro);
    if (document.hidden || pausado) { ult = 0; return; }
    if (ult && ts - ult < 1000 / 30 - 3) return;
    var dt = ult ? Math.min(0.05, (ts - ult) / 1000) : 0; ult = ts;
    passo(dt);
  }
  Promise.all(todos.map(function (j) { return j.pronto; }).concat([pBola, pRede])).then(function () {
    poe(redeCv, 0, 0, 2.9, -0.1, 1.75, 0);
    mostraPlacar(null);
    novoPonto(rnd() < 0.5 ? 0 : 1);
    requestAnimationFrame(quadro);
  }).catch(function (e) { console.error('[volei]', e && e.message); });

  /* mouse: só em cima de um jogador ou do placar a janela pega o clique (botão direito para a partida) */
  var hit = false;
  document.addEventListener('mousemove', function (e) {
    var el = document.elementFromPoint(e.clientX, e.clientY), h = !!(el && el.closest('#placar'));
    if (!h) todos.forEach(function (j) {   // só o corpo (o meio do canvas), não o quadrado todo: o resto deixa o clique passar
      var r = j.cv.getBoundingClientRect(), u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
      if (u > 0.3 && u < 0.7 && v > 0.15 && v < 0.98) h = true;
    });
    if (h !== hit) { hit = h; if (V.hit) V.hit(h); }
  });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); if (V.parar) V.parar(); });
  window.__volei = { passo: function (dt) { passo(dt); }, placar: function () { return placar.slice(); }, estado: function () { return { t: t, fimT: fimT, caiu: caiu, saque: saque && saque.t, voos: voos.length }; }, sorte: function (f) { rnd = f; }, pausa: function (v) { pausado = !!v; }, novo: function (s) { novoPonto(s || 0); }, saque: function () { return saque && saque.t; }, dados: function () { return { voos: voos, toques: toques, pos: pos, ganha: ganha, caiu: caiu, fimT: fimT, RAIO: RAIO, ALTURA_REDE: ALTURA_REDE }; } };   // testes
})();
