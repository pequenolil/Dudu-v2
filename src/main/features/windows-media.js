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
    "$_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation``1'})[0]",
  'function AW($a){$t=$at.MakeGenericMethod($a.GetType().' +
    'GetGenericArguments()[0]).Invoke($null,@($a));$t.Wait();$t.Result}',
  '$mgr=AW([Windows.Media.Control.GlobalSystemMediaTransport' +
    'ControlsSessionManager,Windows.Media.Control,' +
    'ContentType=WindowsRuntime]::RequestAsync())',
  '$s=$mgr.GetCurrentSession()'
].join(';');

/* ---- Get-state script ---- */
const PS_GET = 'try{' + PRE +
  ';if($null -eq $s){Write-Output \'{"st":"nenhum","playing":false}\'}' +
  'else{$i=AW($s.TryGetMediaPropertiesAsync());$pb=$s.GetPlaybackInfo();' +
  '$tl=$s.GetTimelineProperties();$o=@{st="conectado";' +
  'playing=($pb.PlaybackStatus -eq "Playing");' +
  'title=if($i.Title){$i.Title}else{""};' +
  'artist=if($i.Artist){$i.Artist}else{""};' +
  'album=if($i.AlbumTitle){$i.AlbumTitle}else{""};' +
  'art="";pos=[int]$tl.Position.TotalMilliseconds;' +
  'dur=[int]$tl.EndTime.TotalMilliseconds;' +
  'source=if($s.SourceAppUserModelId){$s.SourceAppUserModelId}else{"unknown"}};' +
  'Write-Output(ConvertTo-Json $o -Compress)}}' +
  'catch{Write-Output \'{"st":"erro","playing":false}\'}';

/* ---- Command script builder ---- */
function _psCmd(action) {
  const map = {
    play: 'TryPlayAsync', pause: 'TryPauseAsync',
    next: 'TrySkipNextAsync', prev: 'TrySkipPreviousAsync'
  };
  const m = map[action];
  if (!m) return null;
  return 'try{' + PRE + ';if($null -ne $s){AW($s.' + m +
    '())|Out-Null;Write-Output "ok"}else{Write-Output "no_session"}}' +
    'catch{Write-Output "error"}';
}

/* ---- Polling ---- */
async function _poll() {
  try {
    const raw = await pool.exec(PS_GET, { timeoutMs: 10000 });
    const j = raw.trim();
    if (!j.startsWith('{')) { _last = { st: 'erro', playing: false }; return; }
    _last = JSON.parse(j);
    if (_last.st === 'conectado') _avail = true;
  } catch (_) { _last = { st: 'erro', playing: false }; }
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

module.exports = { init, shutdown, getState, command, isAvailable };

