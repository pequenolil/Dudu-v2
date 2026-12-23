/* ============================================================
 * tenis/tenis.js — um dos Du-Dus da partida de tênis (features/tenis.js manda as animações e o placar).
 * ?lado=esq|dir. A bola do próprio modelo fica escondida: quem voa é a bolinha de verdade (features/bola).
 * ============================================================ */
(function () {
  var api = window.api || {}, T = api.tenis || {}, S = window.Sons || null;
  var lado = new URLSearchParams(location.search).get('lado') === 'dir' ? 'dir' : 'esq', p = null, pl = document.getElementById('pl');
  document.body.classList.add(lado);
  var sfxOn = true, mudoOn = false, ultEu = 0;
  function som(n, k) { if (S && sfxOn && !mudoOn && !document.hidden) S.toca(n, k); }
  if (api.cmdSfxConfig) Promise.resolve(api.cmdSfxConfig()).then(function (c) { sfxOn = !(c && c.enabled === false); }).catch(function () {});
  if (api.mudoGet) Promise.resolve(api.mudoGet()).then(function (v) { mudoOn = !!v; }).catch(function () {});
  var UMA = { tenis_saque: 1, tenis_arremessa: 1, tenis_rebate: 1, tenis_pega: 1, tenis_erra: 1 };
  Dudu3D.criar(document.getElementById('c'), 'dudu-asset://personagens/' + encodeURIComponent('3d/dudu_tenista.glb'), { repouso: 'tenis_espera', umaVez: UMA })
    .then(function (pl0) {
      p = pl0;
      p.gancho(function (dt, h) { var b = h.no('bola'); if (b) { b.s[0] = b.s[1] = b.s[2] = 0; } });   // a bola dele é a bolinha solta
      p.toca('oi', 'tenis_espera');
    }).catch(function (e) { console.error('[tenis]', e && e.message); });
  if (T.onToca) T.onToca(function (m) {
    if (!p || !m) return;
    p.toca(m.anim, m.depois);
    if (m.anim === 'tenis_erra') setTimeout(function () { som('quique', 0.5); }, 900);
    if (m.anim === 'tenis_comemora') som('carinho');
  });
  if (T.onPlacar) T.onPlacar(function (s) {
    if (!s) return;
    pl.innerHTML = String(s.eu) + '<small>× ' + s.outro + '</small>';
    if (s.eu > ultEu) { pl.classList.remove('ponto'); void pl.offsetWidth; pl.classList.add('ponto'); }
    ultEu = s.eu;
  });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); if (T.parar) T.parar(); });
})();
