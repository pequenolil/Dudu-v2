'use strict';
/**
 * @module voz-gratis
 * @description Voz gratuita de reserva (SAPI pt-BR do Windows, via PowerShell). Sem chave, sem internet, sem dependência.
 * Usada quando o provedor pago falha ou recusa a chave. O áudio sai direto no Windows e NUNCA entra no cache.
 */
let _atual = null;

/**
 * Fala o texto com a voz do Windows (corta a fala anterior para não sobrepor).
 * @returns {Promise<void>} resolve quando terminou de falar (a fila de falas espera por ela).
 */
function falar(msg) {
  return new Promise((pronto) => {
  try {
    const { execFile } = require('child_process');
    const texto = String(msg || '').replace(/'/g, "''").replace(/[\r\n]+/g, ' ').slice(0, 400);
    if (!texto.trim()) return pronto();
    try { if (_atual) _atual.kill(); } catch (_) {}
    const ps = "Add-Type -AssemblyName System.Speech; " +
      "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; " +
      "try { $s.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::NotSet, [System.Speech.Synthesis.VoiceAge]::NotSet, 0, [System.Globalization.CultureInfo]::GetCultureInfo('pt-BR')) } catch {}; " +
      "$s.Speak('" + texto + "')";
    const p = execFile('powershell', ['-NoProfile', '-NoLogo', '-Command', ps], { windowsHide: true }, (e) => {
      if (e && !e.killed) console.warn('[voz-gratis]', e.message);
      if (_atual === p) _atual = null;
      pronto();
    });
    _atual = p;
  } catch (e) { console.warn('[voz-gratis]', e && e.message); pronto(); }
  });
}

module.exports = { falar };
