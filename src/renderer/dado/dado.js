/* ============================================================
 * dado/dado.js — desenho do D20 solto na tela.
 * A física é do main (features/dado.js, mesma da bolinha): move a janela e manda a velocidade ('dado:estado') e as
 * batidas ('dado:bate'). Aqui: sorteia o número, gira o dado no ar (nó giro), troca a face escondida no meio do giro
 * (face_N, uns 0,1–0,2 s depois de começar) e, quando ele assenta no chão, vira devagar até o número ficar de frente.
 * 20 comemora, 1 murcha. Clique duplo rola no lugar.
 * ============================================================ */
(function () {
  var api = window.api || {}, B = api.dado || {}, S = window.Sons || null;
  var cv = document.getElementById('c'), p = null;
  var est = { vx: 0, vy: 0, rot: 0, mao: false, chao: false }, ang = 0, estica = 0, tVoa = 0, segura = false, hitAgora = false;
  var numero = 20, prox = 20, trocaT = 0, rolando = false, noLugar = false, comecou = false, w3 = [0, 0, 0], q = [0, 0, 0, 1], assenta = null, tempo = 0;
  var sfxOn = true, mudoOn = false, pegouEm = 0, clique = false;
  function som(n, k) { if (S && sfxOn && !mudoOn && !document.hidden) S.toca(n, k); }
  if (api.cmdSfxConfig) Promise.resolve(api.cmdSfxConfig()).then(function (c) { sfxOn = !(c && c.enabled === false); }).catch(function () {});
  if (api.mudoGet) Promise.resolve(api.mudoGet()).then(function (v) { mudoOn = !!v; }).catch(function () {});
  if (api.onMudo) api.onMudo(function (v) { mudoOn = !!v; });

  /* 1 a 20, todos com a mesma chance */
  function sorteia() { var b = new Uint8Array(1); do { crypto.getRandomValues(b); } while (b[0] >= 240); return b[0] % 20 + 1; }
  function aponta(x, y) { if (x * x + y * y > 1e-6) ang = Math.atan2(-x, y); }
  function qz(r, a) { r[0] = 0; r[1] = 0; r[2] = Math.sin(a / 2); r[3] = Math.cos(a / 2); }
  function mul(a, b) { return [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2], a[3]) || 1; return [a[0] / l, a[1] / l, a[2] / l, a[3] / l]; }
  function slerp(a, b, t) {
    var d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1; if (d < 0) { d = -d; s = -1; }
    if (d > 0.9995) return norm([a[0] + (b[0] * s - a[0]) * t, a[1] + (b[1] * s - a[1]) * t, a[2] + (b[2] * s - a[2]) * t, a[3] + (b[3] * s - a[3]) * t]);
    var th = Math.acos(d), sn = Math.sin(th), k0 = Math.sin((1 - t) * th) / sn, k1 = Math.sin(t * th) / sn * s;
    return [a[0] * k0 + b[0] * k1, a[1] * k0 + b[1] * k1, a[2] * k0 + b[2] * k1, a[3] * k0 + b[3] * k1];
  }

  /* jogado: gira na direção do voo (igual ao d20.js do modelo) e cai no número sorteado */
  function lanca() {
    var vx = est.vx, vy = -est.vy, l = Math.hypot(vx, vy) || 1, s = Math.max(9, Math.min(26, Math.hypot(vx, vy) * 3));
    var a = [-vy / l, vx / l, -Math.sign(vx || 1) * 0.8], al = Math.hypot(a[0], a[1], a[2]) || 1;
    w3 = [a[0] / al * s, a[1] / al * s, a[2] / al * s];
    rolando = true; noLugar = false; prox = sorteia(); trocaT = 0.1; tempo = 0; assenta = null;
    if (p) p.toca('parada');
  }
  function rolaNoLugar() {
    if (!p || segura) return;
    rolando = true; noLugar = true; comecou = false; prox = sorteia(); trocaT = 0.2; q = [0, 0, 0, 1]; w3 = [0, 0, 0]; assenta = null; aponta(0, 1);
    p.toca('rola', 'parada'); som('toc', 0.7);
  }
  function caiu() {
    rolando = false; noLugar = false; q = [0, 0, 0, 1]; w3 = [0, 0, 0];
    if (B.resultado) B.resultado(numero);
    if (!p) return;
    aponta(0, 1);
    if (numero === 20) { p.toca('critico', 'parada'); som('carinho'); }
    else if (numero === 1) { p.toca('falha', 'parada'); som('suspiro'); }
  }

  function gancho(dt, h) {
    if (trocaT > 0 && (trocaT -= dt) <= 0) numero = prox;   // troca girando rápido: não dá para ver
    h.mistura('face_' + numero, 0, 1);
    var atual = p.atual(), s = Math.hypot(est.vx, est.vy);
    /* voo: estica na direção do movimento (como a bolinha) */
    var alvo = atual === 'parada' && !est.chao && !est.mao && !noLugar ? Math.max(0, Math.min(1, (s - 1) / 6)) : 0;
    estica += (alvo - estica) * (1 - Math.exp(-14 * dt));
    if (atual === 'parada' && !noLugar && s > 0.3 && !est.chao) aponta(est.vx, -est.vy);
    if (estica > 0.01) { tVoa += dt; h.mistura('voando', tVoa, estica); }
    /* rolando no lugar: acabou a animação "rola" → caiu */
    if (noLugar) { if (atual === 'rola') comecou = true; else if (comecou) caiu(); }
    /* jogado: gira até assentar no chão, depois vira devagar até o número ficar de frente */
    if (rolando && !noLugar && !est.mao) {
      tempo += dt;
      if (est.chao) { var k = Math.exp(-2 * dt); w3 = [w3[0] * k, w3[1] * k, w3[2] * k]; }
      if (trocaT <= 0 && ((est.chao && Math.abs(est.vx) < 1.6) || tempo > 9) && !assenta) assenta = { t: 0, de: q.slice() };
    }
    if (assenta) {
      assenta.t += dt / 0.38; var u = Math.min(assenta.t, 1);
      q = slerp(assenta.de, [0, 0, 0, 1], 1 - Math.pow(1 - u, 3));
      if (u >= 1) { assenta = null; caiu(); }
    } else if (rolando && !noLugar && !est.mao) {
      var w = Math.hypot(w3[0], w3[1], w3[2]);
      if (w > 1e-3) { var ha = w * dt / 2, sn = Math.sin(ha) / w; q = norm(mul([w3[0] * sn, w3[1] * sn, w3[2] * sn, Math.cos(ha)], q)); }
    }
    var d = h.no('direcao'), v = h.no('direcao_volta'), g = h.no('giro');
    if (d) qz(d.r, ang);
    if (v) qz(v.r, -ang);
    if (g) { g.r[0] = q[0]; g.r[1] = q[1]; g.r[2] = q[2]; g.r[3] = q[3]; }
  }

  Dudu3D.criar(cv, 'dudu-asset://personagens/' + encodeURIComponent('3d/d20.glb'), {
    repouso: 'parada', fps: 60, janela: { x0: -0.34, x1: 0.34, y0: -0.34, y1: 0.34 },
    umaVez: { quica_leve: 1, quica: 1, quica_forte: 1, aperta: 1, solta: 1, entra: 1, sai: 1, critico: 1, falha: 1, rola: 1, rola_rapido: 1 },
    semFade: { quica_leve: 1, quica: 1, quica_forte: 1, aperta: 1 }
  }).then(function (pl) {
    p = pl; p.gancho(gancho); p.toca('entra', 'parada');
    if (B.pronto) Promise.resolve(B.pronto()).then(function (r) { if (r) setTimeout(rolaNoLugar, 650); }).catch(function () {});
  }).catch(function (e) { console.error('[dado]', e && e.message); });

  if (B.onEstado) B.onEstado(function (e) { if (e) est = e; });
  if (B.onBate) B.onBate(function (b) {
    if (!p || !b) return;
    aponta(b.nx, -b.ny);
    if (!assenta) p.toca(b.forca > 5 ? 'quica_forte' : b.forca > 2.2 ? 'quica' : 'quica_leve', 'parada');
    som('toc', Math.min(1, b.forca / 6));
  });
  if (B.onLarga) B.onLarga(function () { if (!clique) lanca(); });
  if (B.onRola) B.onRola(function () { rolaNoLugar(); });
  if (B.onSai) B.onSai(function () { if (p) p.toca('sai', 'sai'); });

  function dentro(e) { var r = cv.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); return dx * dx + dy * dy <= Math.pow(r.width * 0.16 / 0.68 + 8, 2); }
  document.addEventListener('mousemove', function (e) { var h = segura || dentro(e); if (h !== hitAgora) { hitAgora = h; if (B.hit) B.hit(h); } });
  document.addEventListener('mouseleave', function () { if (!segura && hitAgora) { hitAgora = false; if (B.hit) B.hit(false); } });
  cv.addEventListener('mousedown', function (e) {
    if (e.button !== 0 || !dentro(e)) return;
    segura = true; pegouEm = Date.now(); rolando = false; noLugar = false; assenta = null; q = [0, 0, 0, 1]; document.body.classList.add('pega'); aponta(0, 1);
    if (p) p.toca('aperta', 'sacudindo');
    som('aperta', 0.4);
    if (B.pega) B.pega();
    e.preventDefault();
  });
  window.addEventListener('mouseup', function () {
    if (!segura) return;
    segura = false; document.body.classList.remove('pega');
    /* clique rápido parado (ou o 1º clique do duplo): não joga; segurou/arrastou: o main responde 'dado:larga' já voando e aí sorteia e gira */
    clique = Date.now() - pegouEm < 250 && Math.hypot(est.vx, est.vy) < 1;
    if (clique && p) p.toca('solta', 'parada');
    if (B.larga) B.larga({ clique: clique });
  });
  cv.addEventListener('dblclick', function (e) { if (dentro(e)) rolaNoLugar(); });
  cv.addEventListener('contextmenu', function (e) { e.preventDefault(); if (B.fechar) B.fechar(); });
})();
