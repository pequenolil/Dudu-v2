'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module voz-gratis
 * @description Voz gratuita de reserva (voz em português do Windows, via PowerShell). Sem chave, sem internet, sem dependência.
 * Usada quando o provedor pago falha ou recusa a chave. O áudio sai direto no Windows e NUNCA entra no cache.
 *
 * Ordem: 1) voz pt-* do SAPI (System.Speech: "Microsoft Maria Desktop"…); 2) voz pt-* do Windows moderno (OneCore,
 * WinRT: as que vêm no pacote de fala do Windows 10/11, que o SAPI não enxerga); 3) nenhuma: fica em silêncio e
 * avisa uma vez como instalar. Antes pedia "pt-BR" só como preferência: sem voz em português o Windows usava a voz
 * padrão (inglesa) e lia o texto em português com sotaque inglês.
 */
let _atual = null;
let _semVozPt = false, _avisou = false;

/* exit 3 = não há voz em português instalada; exit 4 = a voz do Windows moderno falhou (fica em silêncio) */
const PS = [
  "$ErrorActionPreference='Stop'",
  'Add-Type -AssemblyName System.Speech',
  '$s=New-Object System.Speech.Synthesis.SpeechSynthesizer',
  "$v=$s.GetInstalledVoices()|Where-Object{$_.Enabled -and $_.VoiceInfo.Culture.Name -like 'pt*'}|Select-Object -First 1",
  'if($v){$s.SelectVoice($v.VoiceInfo.Name);$s.Speak($t);exit 0}',
  'try{',
  'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
  "$at=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'})[0]",
  '$ST=[Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]',
  '$SS=[Windows.Media.SpeechSynthesis.SpeechSynthesisStream,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]',
  "$vz=$ST::AllVoices|Where-Object{$_.Language -like 'pt*'}|Select-Object -First 1",
  'if(-not $vz){exit 3}',
  '$w=$ST::new();$w.Voice=$vz',
  '$tk=$at.MakeGenericMethod($SS).Invoke($null,@($w.SynthesizeTextToStreamAsync($t)));$tk.Wait()',
  '$in=[System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($tk.Result)',
  '$ms=New-Object System.IO.MemoryStream;$in.CopyTo($ms);$ms.Position=0',
  '(New-Object System.Media.SoundPlayer($ms)).PlaySync();exit 0',
  '}catch{exit 4}'
].join(';').replace(/try\{;/, 'try{').replace(/;\}catch/, '}catch');

/** Avisa uma vez por sessão que falta a voz em português no Windows. */
function _avisaSemVoz() {
  if (_avisou) return;
  _avisou = true;
  const msg = 'Não achei voz em português no Windows, então fiquei em silêncio. Para ter a voz de reserva: ' +
    'Configurações do Windows → Hora e idioma → Fala → Adicionar vozes → Português (Brasil).';
  console.warn('[voz-gratis] sem voz em português instalada');
  try {
    const { Notification } = require('electron');
    if (Notification && Notification.isSupported()) new Notification({ title: 'Du-Du: falta a voz em português', body: msg }).show();
  } catch (_e) { _avisaErro('voz-gratis:48', _e); }
}

/**
 * Fala o texto com a voz em português do Windows (corta a fala anterior para não sobrepor).
 * Sem voz em português: não fala (nada de sotaque inglês) e avisa uma vez.
 * @returns {Promise<void>} resolve quando terminou de falar (a fila de falas espera por ela).
 */
function falar(msg) {
  return new Promise((pronto) => {
    try {
      const { execFile } = require('child_process');
      const texto = String(msg || '').replace(/'/g, "''").replace(/[\r\n]+/g, ' ').slice(0, 400);
      if (!texto.trim()) return pronto();
      if (_semVozPt) { _avisaSemVoz(); return pronto(); }
      try { if (_atual) _atual.kill(); } catch (_) { /* esperado: o processo já tinha saído */ }
      const p = execFile('powershell', ['-NoProfile', '-NoLogo', '-Command', "$t='" + texto + "';" + PS], { windowsHide: true }, (e) => {
        if (e && e.code === 3) { _semVozPt = true; _avisaSemVoz(); }
        else if (e && e.code === 4) console.warn('[voz-gratis] a voz em português do Windows moderno falhou');
        else if (e && !e.killed) console.warn('[voz-gratis]', e.message);
        if (_atual === p) _atual = null;
        pronto();
      });
      _atual = p;
    } catch (e) { console.warn('[voz-gratis]', e && e.message); pronto(); }
  });
}

/** Para o "status voz": false quando o Windows não tem voz em português. */
function temVozPt() { return !_semVozPt; }

module.exports = { falar, temVozPt };
