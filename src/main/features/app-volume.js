'use strict';
/**
 * @module features/app-volume
 * @description Volume de um programa no mixer do Windows (o mesmo do "Mixer de volume"), via Core Audio
 * (IAudioSessionManager2 / ISimpleAudioVolume) num PowerShell do pool. Usado pelo gadget do YouTube Music para
 * mudar só o volume do navegador, sem mexer no som do jogo, do Discord ou do resto do PC.
 *
 * Observação: o Windows separa o som por programa, não por aba. Muda o volume do navegador inteiro.
 *
 *   get(nomes) -> Promise<{ ok, vol (0–100), mudo }>
 *   set(nomes, vol) -> Promise<{ ok, vol }>
 */
const pool = require('../utils/powershell-pool');

/* Navegadores (nome do processo, sem .exe). Além deles, vale qualquer programa com uma janela "YouTube Music" no título
 * (navegador que não está na lista, o app do YouTube Music para PC). */
const NAVEGADORES = ['chrome', 'msedge', 'brave', 'opera', 'opera_gx', 'vivaldi', 'firefox', 'arc', 'chromium', 'thorium', 'zen', 'floorp', 'librewolf', 'waterfox', 'yandex', 'browser', 'youtube music', 'youtubemusic'];
const TITULO = 'YouTube Music';

/* C# numa linha só (o pool manda os comandos linha a linha). Sem aspas simples: vai dentro de '...' no PowerShell.
 * Procura em TODOS os aparelhos de som ativos (fone, caixa, o aparelho escolhido só para o navegador nas configurações
 * do Windows), não só no padrão: antes, com o som saindo por outro aparelho, a barrinha mexia e o som não mudava. */
const CS = [
  'using System; using System.Runtime.InteropServices; using System.Diagnostics;',
  'namespace DuduAudio2 {',
  '[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection col); [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice dev); }',
  '[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDeviceCollection { [PreserveSig] int GetCount(out uint n); [PreserveSig] int Item(uint i, out IMMDevice dev); }',
  '[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }',
  '[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionManager2 { int NotImpl1(); int NotImpl2(); [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e); }',
  '[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, out IAudioSessionControl2 s); }',
  '[ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionControl2 { int n1(); int n2(); int n3(); int n4(); int n5(); int n6(); int n7(); int n8(); int n9(); int n10(); int n11(); [PreserveSig] int GetProcessId(out uint pid); }',
  '[ComImport, Guid("87CE5498-68D6-44E5-9215-6F7AE7C5BB30"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface ISimpleAudioVolume { [PreserveSig] int SetMasterVolume(float v, ref Guid ctx); [PreserveSig] int GetMasterVolume(out float v); [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx); [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m); }',
  '[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }',
  'public static class Vol {',
  '  static ISimpleAudioVolume[] Achar(string nomes, string titulo) {',
  '    var alvo = "," + nomes.ToLowerInvariant() + ",";',
  '    if (titulo.Length > 0) { foreach (var p in Process.GetProcesses()) { try { if (p.MainWindowTitle.IndexOf(titulo, StringComparison.OrdinalIgnoreCase) >= 0) alvo += p.ProcessName.ToLowerInvariant() + ","; } catch { } } }',
  '    var lista = new System.Collections.Generic.List<ISimpleAudioVolume>();',
  '    var en = (IMMDeviceEnumerator)(new MMDeviceEnumerator()); IMMDeviceCollection col;',
  '    if (en.EnumAudioEndpoints(0, 1, out col) != 0 || col == null) return lista.ToArray();',
  '    uint nd; col.GetCount(out nd);',
  '    for (uint d = 0; d < nd; d++) { IMMDevice dev; if (col.Item(d, out dev) != 0 || dev == null) continue;',
  '      var iid = typeof(IAudioSessionManager2).GUID; object o; if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0 || o == null) continue;',
  '      IAudioSessionEnumerator se; if (((IAudioSessionManager2)o).GetSessionEnumerator(out se) != 0 || se == null) continue;',
  '      int n; se.GetCount(out n);',
  '      for (int i = 0; i < n; i++) { IAudioSessionControl2 c; if (se.GetSession(i, out c) != 0 || c == null) continue; uint pid; c.GetProcessId(out pid); if (pid == 0) continue;',
  '        string nome = ""; try { nome = Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant(); } catch { continue; }',
  '        if (alvo.Contains("," + nome + ",")) lista.Add((ISimpleAudioVolume)c); } }',
  '    return lista.ToArray(); }',
  '  public static string Get(string nomes, string titulo) { var l = Achar(nomes, titulo); if (l.Length == 0) return "nenhum"; float v; bool m; l[0].GetMasterVolume(out v); l[0].GetMute(out m); return ((int)Math.Round(v * 100)).ToString() + (m ? ";mudo" : ""); }',
  '  public static string Set(string nomes, string titulo, int vol) { var l = Achar(nomes, titulo); if (l.Length == 0) return "nenhum"; var g = Guid.Empty; float f = Math.Max(0, Math.Min(100, vol)) / 100f; int ok = 0;',
  '    foreach (var s in l) { if (s.SetMasterVolume(f, ref g) == 0) ok++; if (vol > 0) s.SetMute(false, ref g); } return ok > 0 ? vol.ToString() + ";" + ok : "falhou;" + l.Length; }',
  '} }'
].join(' ');

/* Compila o C# uma vez por PowerShell do pool (o tipo fica carregado no processo). */
const PRE = "if(-not ('DuduAudio2.Vol' -as [type])){Add-Type -TypeDefinition '" + CS.replace(/'/g, "''") + "'}";

function _lista(nomes) {
  return (Array.isArray(nomes) && nomes.length ? nomes : NAVEGADORES)
    .map((s) => String(s).toLowerCase().replace(/\.exe$/, '').replace(/[^a-z0-9_. -]/g, '')).filter(Boolean).join(',');
}

async function _roda(cmd) {
  pool.init({ size: 2 });
  const out = String(await pool.exec('try{' + PRE + ';Write-Output (' + cmd + ')}catch{Write-Output ("erro:" + $_.Exception.Message)}', { timeoutMs: 15000, aquece: 'DuduAudio2' }) || '').trim();
  return out.split(/\r?\n/).filter(Boolean).pop() || '';
}

/** Volume atual do navegador (0–100). */
async function get(nomes) {
  try {
    const r = await _roda("[DuduAudio2.Vol]::Get('" + _lista(nomes) + "','" + TITULO + "')");
    if (r === 'nenhum') return { ok: false, motivo: 'sem-som', msg: 'O navegador não está tocando som agora.' };
    const m = r.match(/^(\d+)(;mudo)?$/);
    if (!m) return { ok: false, msg: r.replace(/^erro:/, '') || 'Não consegui ler o volume.' };
    return { ok: true, vol: +m[1], mudo: !!m[2] };
  } catch (e) { return { ok: false, msg: String((e && e.message) || e) }; }
}

/** Muda o volume do navegador (0–100). */
async function set(nomes, vol) {
  const v = Math.max(0, Math.min(100, Math.round(+vol || 0)));
  try {
    const r = await _roda("[DuduAudio2.Vol]::Set('" + _lista(nomes) + "','" + TITULO + "'," + v + ')');
    if (r === 'nenhum') return { ok: false, motivo: 'sem-som', msg: 'O navegador não está tocando som agora.' };
    if (/^falhou/.test(r)) return { ok: false, msg: 'O Windows não aceitou mudar o volume do navegador.' };
    const m = r.match(/^(\d+)(?:;(\d+))?$/);
    if (!m) return { ok: false, msg: r.replace(/^erro:/, '') || 'Não consegui mudar o volume.' };
    return { ok: true, vol: +m[1], sessoes: m[2] ? +m[2] : 1 };
  } catch (e) { return { ok: false, msg: String((e && e.message) || e) }; }
}

module.exports = { get, set, NAVEGADORES };
