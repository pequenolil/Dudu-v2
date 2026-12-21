'use strict';
/**
 * @module window-detect
 * @description Detect foreground window and open windows via PowerShell pool.
 *
 * Replaces v1's ad-hoc `espJanela()` and `janelasAbertas()` which spawned
 * a new powershell.exe on every call. Now uses the warm PowerShell pool.
 *
 * Public surface:
 *   getForegroundWindow()   — returns { title, processName, pid, exePath, rect, monitor, fullscreen, exclusive }
 *   isProcessAlive(pid)     — boolean (null se não deu para saber)
 *   getOpenWindows()        — returns [{ title, processName, pid }]
 *   isSensitiveWindow(title, patterns) — regex check against sensitive patterns
 *   podeCapturar()          — { ok, motivo, fg }: filtro único antes de qualquer print (falha FECHADA)
 */
const pool = require('../utils/powershell-pool');

/* ---- PowerShell scripts (kept minimal to reduce startup overhead) ---- */

/* A consulta inteira roda em C# (uma única chamada), sem here-string e sem cmdlets lentos:
 *   - antes o Add-Type vinha num here-string multilinha; pelo stdin do PowerShell ele quebrava
 *     ("using System.Runtime.InteropServices; ... public stru") e o comando estourava o timeout;
 *   - Get-Process custava ~100+ ms por leitura; agora o caminho do .exe vem de QueryFullProcessImageName
 *     (reserva: Process.MainModule.FileName) e a resposta sai em poucos ms depois da 1ª compilação.
 * O código C# fica em UMA linha dentro de aspas simples do PowerShell (não pode ter aspa simples nem quebra de linha).
 *
 * Saída: proc ␟ pid ␟ janela L,T,R,B ␟ monitor L,T,R,B ␟ estado de notificação ␟ caminho do .exe ␟ título
 * (separador [char]31; o título vai por último: pode ter qualquer caractere).
 * Coordenadas em pixels físicos (thread com DPI por monitor) — o screen-capture converte para DIP.
 * Estado de notificação (SHQueryUserNotificationState): 3 = jogo Direct3D em tela cheia EXCLUSIVA. */
const CS_FOREGROUND = [
  'using System; using System.IO; using System.Text; using System.Diagnostics; using System.Runtime.InteropServices;',
  'public class DuduFG {',
  '[StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }',
  '[StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }',
  '[DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();',
  '[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);',
  '[DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);',
  '[DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);',
  '[DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);',
  '[DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);',
  '[DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);',
  '[DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int s);',
  '[DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);',
  '[DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);',
  '[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder s, ref int n);',
  'static string Exe(uint pid) {',
  '  string r = "";',
  '  IntPtr h = OpenProcess(0x1000, false, pid);',
  '  if (h != IntPtr.Zero) { try { StringBuilder sb = new StringBuilder(1024); int n = 1024; if (QueryFullProcessImageName(h, 0, sb, ref n)) r = sb.ToString(); } finally { CloseHandle(h); } }',
  '  if (r.Length == 0) { try { r = Process.GetProcessById((int)pid).MainModule.FileName; } catch (Exception) { } }',
  '  return r;',
  '}',
  'public static string Info() {',
  '  try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (Exception) { }',
  '  IntPtr h = GetForegroundWindow();',
  '  StringBuilder sb = new StringBuilder(512); GetWindowText(h, sb, 512);',
  '  uint pid = 0; GetWindowThreadProcessId(h, out pid);',
  '  string exe = Exe(pid); string proc = "";',
  '  if (exe.Length > 0) proc = Path.GetFileNameWithoutExtension(exe);',
  '  if (proc.Length == 0) { try { proc = Process.GetProcessById((int)pid).ProcessName; } catch (Exception) { } }',
  '  RECT r; GetWindowRect(h, out r);',
  '  MONITORINFO mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));',
  '  GetMonitorInfo(MonitorFromWindow(h, 2), ref mi);',
  '  int q = 0; try { SHQueryUserNotificationState(out q); } catch (Exception) { }',
  '  string S = ((char)31).ToString();',
  '  return proc + S + pid + S + r.L + "," + r.T + "," + r.R + "," + r.B + S + mi.rcMonitor.L + "," + mi.rcMonitor.T + "," + mi.rcMonitor.R + "," + mi.rcMonitor.B + S + q + S + exe + S + sb.ToString();',
  '}',
  '}'
].join(' ');

/* Compila a classe uma vez por worker (se já existir, não faz nada) */
const PS_COMPILA = `if (-not ('DuduFG' -as [type])) { Add-Type -TypeDefinition '${CS_FOREGROUND}' }`;
const PS_FOREGROUND = `try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}; ${PS_COMPILA}; [DuduFG]::Info()`;

/* A 1ª chamada de cada worker compila o C# (1–3 s). Enquanto não houver uma leitura bem-sucedida, o timeout é folgado:
 * antes, o timeout de 6 s matava o worker no meio da compilação e o novo worker repetia o erro para sempre. */
let _quente = false;
const TIMEOUT_FRIO_MS = 25_000;

/* O processo ainda existe? (sessão de jogo só acaba quando o processo fecha) */
const psProcessoVivo = (pid) => `if (Get-Process -Id ${Number(pid) | 0} -ErrorAction SilentlyContinue) { '1' } else { '0' }`;

const PS_OPEN_WINDOWS = `
Get-Process | Where-Object { $_.MainWindowTitle -ne '' } | ForEach-Object {
  "$($_.MainWindowTitle)|$($_.ProcessName)|$($_.Id)"
}
`.trim();

/* ---- Public API ---- */

const _rect = (txt) => {
  const n = String(txt || '').split(',').map((x) => parseInt(x, 10));
  if (n.length !== 4 || n.some((x) => !Number.isFinite(x))) return null;
  return { x: n[0], y: n[1], w: n[2] - n[0], h: n[3] - n[1] };
};

/**
 * Get the currently focused (foreground) window.
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<{ title: string, processName: string, pid: number, exePath: string,
 *   rect: {x,y,w,h}|null, monitor: {x,y,w,h}|null, fullscreen: boolean, exclusive: boolean, quns: number }>}
 *   fullscreen = a janela cobre o monitor inteiro (tela cheia OU janela sem borda);
 *   exclusive  = o Windows diz que há um jogo Direct3D em tela cheia exclusiva (nada aparece por cima).
 */
async function getForegroundWindow(opts = {}) {
  const raw = await pool.exec(PS_FOREGROUND, { timeoutMs: _quente ? (opts.timeoutMs || 8_000) : Math.max(opts.timeoutMs || 0, TIMEOUT_FRIO_MS), aquece: 'DuduFG' });
  _quente = true;
  const parts = raw.replace(/\r?\n$/, '').split(String.fromCharCode(31));
  const rect = _rect(parts[2]), monitor = _rect(parts[3]);
  const quns = parseInt(parts[4], 10) || 0;
  const fullscreen = !!(rect && monitor && monitor.w > 0 && monitor.h > 0 &&
    rect.x <= monitor.x && rect.y <= monitor.y &&
    rect.x + rect.w >= monitor.x + monitor.w && rect.y + rect.h >= monitor.y + monitor.h);
  return {
    title: (parts.slice(6).join(String.fromCharCode(31)) || '').trim(),
    processName: parts[0] || '',
    pid: parseInt(parts[1], 10) || 0,
    exePath: parts[5] || '',
    rect, monitor, fullscreen,
    quns, exclusive: quns === 3
  };
}

/**
 * O processo ainda está aberto?
 * @param {number} pid
 * @returns {Promise<boolean|null>} null = não deu para saber (erro/timeout)
 */
async function isProcessAlive(pid, opts = {}) {
  if (!pid) return false;
  try {
    const out = await pool.exec(psProcessoVivo(pid), { timeoutMs: opts.timeoutMs || 5_000 });
    return out.trim() === '1';
  } catch (_) { return null; }
}

/* Ctrl pressionado AGORA, lido direto do teclado (GetAsyncKeyState), sem depender de qual janela
 * tem o foco. O evento de mouse do companheiro traz o Ctrl só quando a janela dele recebe o teclado:
 * com o LoL (ou outro jogo) em foco, o Ctrl chegava sempre como solto e "Ctrl + clique" não funcionava. */
const CS_TECLAS = 'using System; using System.Runtime.InteropServices; public class DuduKeys { [DllImport("user32.dll")] static extern short GetAsyncKeyState(int k); public static string Ctrl() { return (GetAsyncKeyState(0x11) & 0x8000) != 0 ? "1" : "0"; } }';
const PS_CTRL = `if (-not ('DuduKeys' -as [type])) { Add-Type -TypeDefinition '${CS_TECLAS}' }; [DuduKeys]::Ctrl()`;

/**
 * @returns {Promise<boolean|null>} true/false; null = não deu para saber (erro/timeout)
 */
async function ctrlPressionado(opts = {}) {
  try {
    const out = await pool.exec(PS_CTRL, { timeoutMs: opts.timeoutMs || 4_000 });
    return out.trim().endsWith('1');
  } catch (_) { return null; }
}

/* Todas as janelas visíveis de verdade (EnumWindows), não só a "principal" de cada processo como o Get-Process:
 * o Edge/Chrome têm várias janelas no mesmo processo (ex.: o app do Pinterest da Microsoft Store roda dentro do
 * msedge.exe ao lado das abas normais). Saída: título ␟ processo ␟ pid, uma por linha. */
/* InternalGetWindowText lê o título guardado pelo Windows SEM mandar mensagem para a janela: o GetWindowText (e o
 * MainWindowTitle do Get-Process) trava quando algum programa está "Não respondendo" — no PC do Lucas a lista
 * nunca voltava (21/12/2026). Classe renomeada para DuduWins2 para não reaproveitar a versão antiga. */
const CS_JANELAS = 'using System; using System.Text; using System.Diagnostics; using System.Collections.Generic; using System.Runtime.InteropServices; public class DuduWins2 { delegate bool EW(IntPtr h, IntPtr p); [DllImport("user32.dll")] static extern bool EnumWindows(EW f, IntPtr p); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int InternalGetWindowText(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c); public static string Listar() { var sb = new StringBuilder(); var nomes = new Dictionary<uint, string>(); EnumWindows((h, p) => { if (!IsWindowVisible(h) || GetWindow(h, 4) != IntPtr.Zero) return true; var t = new StringBuilder(512); InternalGetWindowText(h, t, 512); if (t.Length == 0) return true; uint pid; GetWindowThreadProcessId(h, out pid); string n; if (!nomes.TryGetValue(pid, out n)) { try { n = Process.GetProcessById((int)pid).ProcessName; } catch { n = ""; } nomes[pid] = n; } sb.Append(t.ToString().Replace("\n", " ")).Append((char)31).Append(n).Append((char)31).Append(pid).Append("\n"); return true; }, IntPtr.Zero); return sb.ToString(); } }';
const PS_JANELAS = `if (-not ('DuduWins2' -as [type])) { Add-Type -TypeDefinition '${CS_JANELAS}' }; [DuduWins2]::Listar()`;
/* reserva sem C#: só processos com janela principal; sem o título (ler o título é o que trava com janela congelada) */
const PS_PROCS_JANELA = "Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { '' + [char]31 + $_.ProcessName + [char]31 + $_.Id }";

/**
 * @returns {Promise<Array<{ title: string, processName: string, pid: number }>|null>} null = não deu para saber
 */
/* Em alguns PCs a compilação do C# (Add-Type) passa do tempo toda vez: o worker é recriado, compila de novo e
 * nunca termina (no PC do Lucas, a cada 30 s, e os gatilhos nunca viam o Clip Studio abrir). Depois de 2 falhas
 * seguidas o C# fica de lado por 30 min e a lista vem do Get-Process (só as janelas principais, sem compilar). */
const CS_PAUSA_MS = 30 * 60_000;
let _csFalhas = 0, _csPausaAte = 0, _csAvisou = false;
async function janelasVisiveis(opts = {}) {
  const timeoutMs = opts.timeoutMs || 8_000;
  if (Date.now() >= _csPausaAte) {
    try {
      const raw = await pool.exec(PS_JANELAS, { timeoutMs, aquece: 'DuduWins2' });   // 1ª vez em cada worker compila o C#: o pool dá folga
      _csFalhas = 0;
      return String(raw || '').split('\n').map((l) => l.replace(/\r$/, '').split('\x1f'))
        .filter((x) => x.length >= 3 && x[0]).map((x) => ({ title: x[0], processName: x[1] || '', pid: parseInt(x[2], 10) || 0 }));
    } catch (e) {
      if (++_csFalhas >= 2) {
        _csPausaAte = Date.now() + CS_PAUSA_MS; _csFalhas = 0;
        if (!_csAvisou) { _csAvisou = true; console.warn('[janelas] lista completa (C#) falhou 2x (' + ((e && e.message) || e) + '); usando Get-Process por 30 min'); }
      }
    }
  }
  try {   // reserva: só processos com janela principal, sem título (nem compila nem lê títulos)
    const raw = await pool.exec(PS_PROCS_JANELA, { timeoutMs });
    return String(raw || '').split('\n').map((l) => l.replace(/\r$/, '').split('\x1f'))
      .filter((x) => x.length >= 3 && x[1]).map((x) => ({ title: x[0] || '', processName: x[1], pid: parseInt(x[2], 10) || 0 }));
  } catch (_) { return null; }
}

/**
 * Get all windows with a visible title.
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<Array<{ title: string, processName: string, pid: number }>>}
 */
async function getOpenWindows(opts = {}) {
  const raw = await pool.exec(PS_OPEN_WINDOWS, { timeoutMs: opts.timeoutMs || 10_000 });
  if (!raw.trim()) return [];
  return raw.trim().split('\n').map(line => {
    const parts = line.trim().split('|');
    return {
      title: parts[0] || '',
      processName: parts[1] || '',
      pid: parseInt(parts[2], 10) || 0
    };
  }).filter(w => w.title);
}

/**
 * Check if a window title matches any sensitive pattern.
 * @param {string} title
 * @param {string[]} patterns - array of case-insensitive substrings or regex strings
 * @returns {boolean}
 */
function isSensitiveWindow(title, patterns) {
  if (!title || !patterns || !patterns.length) return false;
  const lower = title.toLowerCase();
  for (const p of patterns) {
    try {
      if (lower.includes(p.toLowerCase())) return true;
      if (new RegExp(p, 'i').test(title)) return true;
    } catch (_) {
      // invalid regex — just do substring match
      if (lower.includes(p.toLowerCase())) return true;
    }
  }
  return false;
}

/**
 * Filtro único antes de tirar print da tela (comentários, veja comigo, módulos de jogo).
 * Falha FECHADA: sem título conhecido da janela em foco (erro, timeout, título vazio) não captura;
 * título que bate com screenCapture.sensitivePatterns também não.
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<{ ok: boolean, motivo: ''|'sem-titulo'|'sensivel', fg: { title: string, processName: string, pid: number }|null }>}
 */
async function podeCapturar(opts = {}) {
  let fg = null;
  try { fg = await getForegroundWindow({ timeoutMs: opts.timeoutMs || 5000 }); } catch (_) {}
  const title = fg && fg.title ? String(fg.title).trim() : '';
  if (!title) return { ok: false, motivo: 'sem-titulo', fg };
  let pats = [];
  try { pats = require('../config-store').get('screenCapture.sensitivePatterns', []) || []; } catch (_) {}
  if (isSensitiveWindow(title, pats)) return { ok: false, motivo: 'sensivel', fg };
  return { ok: true, motivo: '', fg };
}

/** Compila a classe nos workers do pool antes da 1ª leitura (chamado no boot). */
async function aquecer() {
  try { await Promise.all([pool.exec(PS_COMPILA, { timeoutMs: TIMEOUT_FRIO_MS, aquece: 'DuduFG' }), pool.exec(PS_COMPILA, { timeoutMs: TIMEOUT_FRIO_MS, aquece: 'DuduFG' })]); } catch (_) {}
}

module.exports = { aquecer, getForegroundWindow, isProcessAlive, getOpenWindows, janelasVisiveis, isSensitiveWindow, podeCapturar, ctrlPressionado };
