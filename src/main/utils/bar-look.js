'use strict';
/**
 * @module utils/bar-look
 * @description Monta o payload de tema que a barra de comando e a janela Aparência esperam.
 * O campo `voz` segue o formato do vozInfo() do Lembretes antigo:
 *   { motor, provedor, on, lang, elevenOk, elevenId, fishId, rate, vol, cred }
 * Sem isso a barra recebia o `tts` cru do config e nunca mostrava os créditos do ElevenLabs.
 */
const config = require('../config-store');

/** Estado da voz no formato que a interface espera. */
function vozInfo() {
  const prov = String(config.get('tts.provider', 'fish') || 'fish');
  const provedor = prov === 'xtts' ? 'local' : prov === 'eleven' ? 'eleven' : 'fish';
  const elevenId = String(config.get('tts.eleven.voiceId', '') || '');
  const fishId = String(config.get('tts.fish.voiceId', '') || '');
  const on = config.get('tts.enabled', true) !== false;
  let elevenOk;
  if (provedor === 'fish') elevenOk = !!(config.get('tts.fish.key') && fishId);
  else if (provedor === 'eleven') elevenOk = !!(config.get('tts.eleven.key') && elevenId);
  else elevenOk = true; // local (XTTS): não depende de chave

  return {
    motor: on ? 'eleven' : 'windows',
    provedor,
    on,
    lang: 'pt',
    elevenOk,
    elevenId,
    fishId,
    rate: +config.get('tts.speed', 1.15) || 1,
    vol: +config.get('tts.volume', 1) || 1,
    elevenUsoMes: 0,
    elevenErro: '',
    cred: null
  };
}

/* Volume dos glitches por estilo (0–200%), como o Mixer de sons grava (state mixer.glitchVol.<estilo>).
 * Antes a barra lia só appearance.gv do config, que ninguém grava: o controle do mixer não fazia nada. */
const GLITCH_ESTILOS = ['cyber', 'cmin', 'capri', 'gameboy', 'vhs'];
function glitchVols() {
  const gv = Object.assign({}, config.get('appearance.gv', {}) || {});
  try {
    const state = require('../state-store');
    for (const k of GLITCH_ESTILOS) { const v = state.get('mixer.glitchVol.' + k, null); if (v != null) gv[k] = +v; }
  } catch (_) {}
  return gv;
}

/**
 * Payload completo de tema (cmd:theme / sincronização do companheiro).
 * @param {string} [estilo]
 */
function buildLook(estilo) {
  return {
    estilo: estilo || config.get('appearance.style', 'cmin'),
    cor: require('../features/capa-cor').cor() || config.get('appearance.cor', null),   // "Cor da música" ligada: a cor da capa
    cor2: config.get('appearance.cor2', null),
    dark: config.get('appearance.dark', false),
    alpha: config.get('appearance.alpha', 0),
    voz: vozInfo(),
    ja: config.get('appearance.ja', false),
    limpo: config.get('appearance.limpo', true),   // barra limpa (sem enfeites empilhados)
    extra: config.get('appearance.extra', null),   // Editor da barra: arredondamento, borda, sombra, fonte
    gv: glitchVols()
  };
}

module.exports = { vozInfo, buildLook, glitchVols };
