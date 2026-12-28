'use strict';
/**
 * @module capa-cor
 * @description "Cor da música" (Configurações → Aparência; config appearance.capa). A barra e as janelas no estilo dela
 * usam a cor viva da capa do que está tocando no Spotify. Antes o botão existia mas nada lia o config (27/12, o Lucas
 * achou). Fonte: o estado do Spotify que o spotify-bridge já consulta (a capa vem do scdn.co) e, com o gadget aberto,
 * a cor que ele mesmo calcula (sp:capa). Desligou ou parou de tocar: volta para a cor escolhida.
 */
const { avisa: _avisaErro } = require('../utils/aviso-erro');
const config = () => require('../config-store');

let _cor = null, _arte = '', _t = null, _rodando = false;
const ligado = () => config().get('appearance.capa', false) === true;
/** A cor da capa agora (só com a opção ligada), ou null. */
function cor() { return ligado() ? _cor : null; }

/** Cor viva de uma imagem: agrupa os pixels por matiz e fica com o grupo mais forte (ignora cinza, preto e branco). */
function corDe(bgra, w, h) {
  const grupos = new Array(24).fill(null).map(() => ({ p: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i < w * h; i++) {
    const b = bgra[i * 4], g = bgra[i * 4 + 1], r = bgra[i * 4 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx / 255, s = mx ? (mx - mn) / mx : 0;
    if (s < 0.28 || v < 0.22 || v > 0.98 && s < 0.4) continue;
    let hh = 0; const d = mx - mn;
    if (d) { if (mx === r) hh = ((g - b) / d) % 6; else if (mx === g) hh = (b - r) / d + 2; else hh = (r - g) / d + 4; }
    const k = Math.floor((((hh * 60) + 360) % 360) / 15), peso = s * s * v;
    const G = grupos[k]; G.p += peso; G.r += r * peso; G.g += g * peso; G.b += b * peso;
  }
  const m = grupos.reduce((a, x) => (x.p > a.p ? x : a), { p: 0 });
  if (!m.p) return null;
  const hx = (x) => Math.round(x / m.p).toString(16).padStart(2, '0');
  return '#' + hx(m.r) + hx(m.g) + hx(m.b);
}
function _avisaTudo() {
  try {
    const w = require('../windows'), st = require('../state-store');
    w.broadcast('cmd:theme', require('../utils/bar-look').buildLook(st.get('barEstilo', undefined)));
  } catch (e) { _avisaErro('capa-cor:38', e); }
}
function poe(hex) {
  const novo = /^#[0-9a-f]{6}$/i.test(String(hex || '')) ? String(hex).toLowerCase() : null;
  if (novo === _cor) return;
  _cor = novo; if (ligado()) _avisaTudo();
}
async function _olha() {
  if (_rodando) return; _rodando = true;
  try {
    if (!ligado()) { if (_cor) { _cor = null; _arte = ''; _avisaTudo(); } return; }
    const sp = require('./spotify-bridge');
    if (!sp.conectado || !sp.conectado()) return;
    const e = await Promise.race([sp.getState(), new Promise((ok) => setTimeout(() => ok(null), 3000))]);
    if (!e || e.st !== 'ok' || !e.art) { if (e && e.st === 'ok' && !e.playing && _cor) poe(null); return; }
    if (e.art === _arte) return;
    _arte = e.art;
    const d = await sp.getArtBase64(e.art); if (!d) return;
    const img = require('electron').nativeImage.createFromDataURL(d).resize({ width: 32, height: 32, quality: 'good' });
    const sz = img.getSize();
    poe(corDe(img.toBitmap(), sz.width, sz.height));
  } catch (er) { _avisaErro('capa-cor:59', er); } finally { _rodando = false; }
}
/* 28/12 (Lucas: "desligado por padrão"): o botão não fazia nada até 27/12, então quem tinha clicado nele sem querer
 * viu a barra mudar de cor do nada. Uma vez só, desliga para todo mundo; quem quiser liga de novo. */
function _desligaUmaVez() {
  try { const st = require('../state-store'); if (st.get('capaCor.desligadoUmaVez', false)) return; st.set('capaCor.desligadoUmaVez', true); config().set('appearance.capa', false); } catch (e) { _avisaErro('capa-cor:64', e); }
}
function iniciar() { _desligaUmaVez(); if (_t) return; _t = setInterval(() => { _olha(); }, 5000); _olha(); }
function parar() { if (_t) { clearInterval(_t); _t = null; } }

module.exports = { cor, poe, corDe, iniciar, parar };
