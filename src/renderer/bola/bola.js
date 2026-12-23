/* ============================================================
 * bola/bola.js — desenho da bolinha de tênis anti-estresse.
 * A física é do main (features/bola.js): ele move a janela e manda a velocidade ('bola:estado') e as batidas
 * ('bola:bate'). Aqui: as animações do modelo (player do Du-Du 3D) com o "gancho" que aponta o eixo do
 * achatar/esticar (nó direcao + direcao_volta), estica no voo (voando com peso) e gira a costura (nó giro).
 * ============================================================ */
(function () {
  var api = window.api || {}, B = api.bola || {}, S = window.Sons || null;
  var cv = document.getElementById('c'), p = null;
  var est = { vx: 0, vy: 0, rot: 0, mao: false, chao: false }, ang = 0, giro = 0, estica = 0, tVoa = 0, segura = false, hitAgora = false;
  var sfxOn = true, mudoOn = false;
  function som(n, k) { if (S && sfxOn && !mudoOn && !document.hidden) S.toca(n, k); }
  if (api.cmdSfxConfig) Promise.resolve(api.cmdSfxConfig()).then(function (c) { sfxOn = !(c && c.enabled === false); }).catch(function () {});
  if (api.mudoGet) Promise.resolve(api.mudoGet()).then(function (v) { mudoOn = !!v; }).catch(function () {});
  if (api.onMudo) api.onMudo(function (v) { mudoOn = !!v; });

  /* eixo do achatar/esticar: +Y do modelo apontado para (x, y) em coordenadas do mundo (y para cima) */
  function aponta(x, y) { if (x * x + y * y > 1e-6) ang = Math.atan2(-x, y); }
  function qz(r, a) { r[0] = 0; r[1] = 0; r[2] = Math.sin(a / 2); r[3] = Math.cos(a / 2); }

  function gancho(dt, h) {
    var atual = p.atual(), livre = atual === 'parada';
    var s = Math.hypot(est.vx, est.vy);
    /* voo: estica na direção do movimento, mais quanto mais rápido (parada no chão não estica) */
    var alvo = livre && !est.chao && !est.mao ? Math.max(0, Math.min(1, (s - 1) / 6)) : 0;
    estica += (alvo - estica) * (1 - Math.exp(-14 * dt));
    if (livre && s > 0.3 && !est.chao) aponta(est.vx, -est.vy);
    if (estica > 0.01) { tVoa += dt; h.mistura('voando', tVoa, estica); }
    /* segurando e mexendo rápido: balança feito gelatina; parou: volta a amassar na mão */
    if (est.mao) {
      if (s > 2.2 && atual !== 'arrastada') p.toca('arrastada');
      else if (s < 0.25 && atual === 'arrastada') p.toca('segurando');
    }
    var d = h.no('direcao'), v = h.no('direcao_volta'), g = h.no('giro');
    if (d) qz(d.r, ang);
    if (v) qz(v.r, -ang);   // a costura não pula quando o eixo gira
    giro += est.rot * dt;
    if (g) qz(g.r, giro);
  }

  Dudu3D.criar(cv, 'dudu-asset://personagens/' + encodeURIComponent('3d/bola_tenis.glb'), {
    repouso: 'parada', fps: 60, janela: { x0: -0.26, x1: 0.26, y0: -0.26, y1: 0.26 },
    umaVez: { quica_leve: 1, quica: 1, quica_forte: 1, aperta: 1, solta: 1, entra: 1, sai: 1 },
    semFade: { quica_leve: 1, quica: 1, quica_forte: 1, aperta: 1 }
  }).then(function (pl) { p = pl; p.gancho(gancho); p.toca('entra', 'parada'); }).catch(function (e) { console.error('[bola]', e && e.message); });

  if (B.onEstado) B.onEstado(function (e) { if (e) est = e; });
  if (B.onBate) B.onBate(function (b) {
    if (!p || !b) return;
    aponta(b.nx, -b.ny);   // da parede para dentro (y da tela para baixo → mundo para cima)
    p.toca(b.forca > 5 ? 'quica_forte' : b.forca > 2.2 ? 'quica' : 'quica_leve', 'parada');
    som('pok', Math.min(1, b.forca / 6));
  });
  if (B.onSolta) B.onSolta(function () { if (p) { aponta(0, 1); p.toca('solta', 'parada'); } });
  if (B.onSai) B.onSai(function () { if (p) p.toca('sai', 'sai'); });

  /* mouse: só dentro do círculo da bola (o resto da janela deixa o clique passar) */
  function dentro(e) { var r = cv.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); return dx * dx + dy * dy <= Math.pow(r.width * 0.12 / 0.52 + 6, 2); }
  document.addEventListener('mousemove', function (e) { var h = segura || dentro(e); if (h !== hitAgora) { hitAgora = h; if (B.hit) B.hit(h); } });
  document.addEventListener('mouseleave', function () { if (!segura && hitAgora) { hitAgora = false; if (B.hit) B.hit(false); } });
  cv.addEventListener('mousedown', function (e) {
    if (e.button !== 0 || !dentro(e)) return;
    segura = true; document.body.classList.add('pega'); aponta(0, 1);
    if (p) p.toca('aperta', 'segurando');
    som('aperta', 0.6);
    if (B.pega) B.pega();
    e.preventDefault();
  });
  window.addEventListener('mouseup', function () {
    if (!segura) return;
    segura = false; document.body.classList.remove('pega');
    if (p && /^(segurando|arrastada|aperta)$/.test(p.atual())) p.toca('parada');
    if (B.larga) B.larga();
  });
  cv.addEventListener('contextmenu', function (e) { e.preventDefault(); if (B.fechar) B.fechar(); });
})();
