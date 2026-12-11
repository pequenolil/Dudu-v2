'use strict';
/**
 * @module windows-media
 * @description Windows SMTC bridge via powershell-pool.
 *
 * Reads and controls any system media player (YouTube Music, etc.).
 * Automatic fallback for spotify-bridge.
 *
 * Public: init() / shutdown() / getState() / command(action) / isAvailable()
 */
const pool = require('../utils/powershell-pool');

const POLL_MS = 4000;
let _timer = null, _last = null, _avail = false, _init = false;

/* ---- PS preamble: WinRT async helper ---- */
const PRE = [
  'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
  "$at=([System.WindowsRuntimeSystemExtensions].GetMethods()|" +
    "Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and " +
    /* um acento grave só: entre aspas simples o PowerShell não trata o ` como escape, e com dois ("``1")
     * o nome nunca batia — a leitura do que está tocando sempre falhava */
    "$_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'})[0]",
  /* o tipo do resultado vai explícito: no PowerShell a operação assíncrona do WinRT é um __ComObject e
   * GetType().GetGenericArguments() volta vazio ("Exceção ao chamar MakeGenericMethod com 1 argumento") */
  'function AW($a,$r){$t=$at.MakeGenericMethod($r).Invoke($null,@($a));$t.Wait();$t.Result}',
  '$TM=[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]',
  '$TP=[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties,Windows.Media.Control,ContentType=WindowsRuntime]',
  '$mgr=AW -a ($TM::RequestAsync()) -r $TM',
  '$s=$mgr.GetCurrentSession()'
].join(';');

/* ---- Get-state script ---- */
const PS_GET = 'try{' + PRE +
  ';if($null -eq $s){Write-Output \'{"st":"nenhum","playing":false}\'}' +
  'else{$i=AW -a ($s.TryGetMediaPropertiesAsync()) -r $TP;$pb=$s.GetPlaybackInfo();' +
  '$tl=$s.GetTimelineProperties();$o=@{st="conectado";' +
  'playing=($pb.PlaybackStatus -eq "Playing");' +
  'title=if($i.Title){$i.Title}else{""};' +
  'artist=if($i.Artist){$i.Artist}else{""};' +
  'album=if($i.AlbumTitle){$i.AlbumTitle}else{""};' +
  'art="";pos=[int]$tl.Position.TotalMilliseconds;' +
  'dur=[int]$tl.EndTime.TotalMilliseconds;' +
  'source=if($s.SourceAppUserModelId){$s.SourceAppUserModelId}else{"unknown"}};' +
  /* acentos viram \\uXXXX: a saída do PowerShell para o Node não é UTF-8 e "Vídeo" chegava como "V¡deo" */
  '$j=ConvertTo-Json $o -Compress;' +
  "Write-Output ([regex]::Replace($j,'[^\\x00-\\x7F]',{param($m)'\\u{0:x4}' -f [int][char]$m.Value}))}}" +
  /* erro: manda a mensagem junto (aparece no mini player do YouTube Music, para dar para saber o que falhou) */
  'catch{$em=[string]$_.Exception.Message;' +
  "Write-Output ('{\"st\":\"erro\",\"playing\":false,\"erro\":' + ([regex]::Replace((ConvertTo-Json $em),'[^\\x00-\\x7F]','?')) + '}')}";

/* ---- Command script builder ---- */
function _psCmd(action) {
  const map = {
    play: 'TryPlayAsync', pause: 'TryPauseAsync',
    next: 'TrySkipNextAsync', prev: 'TrySkipPreviousAsync'
  };
  const m = map[action];
  if (!m) return null;
  return 'try{' + PRE + ';if($null -ne $s){AW -a ($s.' + m +
    '()) -r ([bool])|Out-Null;Write-Output "ok"}else{Write-Output "no_session"}}' +
    'catch{Write-Output "error"}';
}

/* ---- Polling ---- */
let _ultErroLog = '';
function _logErro() {
  const m = _last && _last.erro;
  if (m && m !== _ultErroLog) { _ultErroLog = m; console.error('[windows-media] leitura do player falhou:', m); }
}
async function _poll() {
  try {
    const raw = await pool.exec(PS_GET, { timeoutMs: 10000 });
    const j = raw.trim();
    const ini = j.lastIndexOf('\n{');   // avisos do PowerShell antes do JSON: fica só com a última linha que é JSON
    const linha = j.startsWith('{') ? j.split('\n')[0] : (ini >= 0 ? j.slice(ini + 1).split('\n')[0] : '');
    if (!linha) { _last = { st: 'erro', playing: false, erro: 'saída inesperada: ' + j.slice(0, 160) }; _logErro(); return; }
    _last = JSON.parse(linha);
    if (_last.st === 'conectado') _avail = true;
    else if (_last.st === 'erro') _logErro();
  } catch (e) { _last = { st: 'erro', playing: false, erro: String((e && e.message) || e).slice(0, 160) }; _logErro(); }
}

/* ---- Public API ---- */
async function init() {
  if (_init) return;
  _init = true;
  pool.init({ size: 2 });
  await _poll();
  if (!_timer) _timer = setInterval(() => _poll(), POLL_MS);
}

function shutdown() {
  if (_timer) { clearInterval(_timer); _timer = null; }
  _last = null; _avail = false; _init = false;
}

function getState() { return _last || { st: 'nenhum', playing: false }; }

/** Lê agora (uma vez, sem ligar o polling): o que o Windows está tocando e vai controlar com as teclas de mídia. */
async function ler() {
  pool.init({ size: 2 });   // não faz nada se já estiver iniciado
  await _poll();
  return getState();
}

async function command(action) {
  const sc = _psCmd(action);
  if (!sc) return { ok: false, msg: `Ação SMTC não suportada: ${action}` };
  try {
    const r = (await pool.exec(sc, { timeoutMs: 8000 })).trim();
    if (r === 'ok') {
      if (_last) {
        if (action === 'play')  _last.playing = true;
        if (action === 'pause') _last.playing = false;
      }
      setTimeout(() => _poll(), 500);
      return { ok: true };
    }
    if (r === 'no_session') return { ok: false, msg: 'Nenhum player ativo' };
    return { ok: false, msg: `SMTC: ${r}` };
  } catch (e) { return { ok: false, msg: e.message }; }
}

function isAvailable() { return _avail; }

module.exports = { init, shutdown, getState, ler, command, isAvailable };

