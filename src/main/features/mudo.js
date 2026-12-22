'use strict';
/**
 * @module features/mudo
 * @description Botão de mudo da barra (e "cala a boca" / "pode falar"): com o Du-Du no mudo
 *  - nada de voz;
 *  - nada de balão de comentário automático (tela, jogo, música, avisos proativos);
 *  - o que VOCÊ pede continua aparecendo escrito na barra.
 * Guardado em config 'dudu.mudo'. Ao ligar, corta na hora o que estiver falando.
 *   get() / set(on) / alterna()
 */
const config = require('../config-store');

const get = () => config.get('dudu.mudo', false) === true;

function set(on) {
  on = !!on;
  config.set('dudu.mudo', on);
  if (on) { try { require('../tts/fila-fala').parar(); } catch (_) {} }
  /* avisa as janelas (o botão da barra acompanha, mesmo quando foi por comando ou pela voz) */
  try {
    const { BrowserWindow } = require('electron');
    for (const w of BrowserWindow.getAllWindows()) { try { if (!w.isDestroyed()) w.webContents.send('dudu:mudo', on); } catch (_) {} }
  } catch (_) {}
  return { ok: true, mudo: on, msg: on ? 'Fico quieto. (o botão de som na barra volta)' : 'Voltei a falar.' };
}
const alterna = () => set(!get());

module.exports = { get, set, alterna };
