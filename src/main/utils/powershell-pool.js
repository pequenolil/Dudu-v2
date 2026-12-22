'use strict';
/**
 * @module powershell-pool
 * @description Reusable pool of long-lived PowerShell processes.
 *
 * Instead of spawning a new powershell.exe for every query (200-400 ms startup),
 * this pool keeps N warm processes that accept commands via stdin and return
 * results via stdout, delimited by a unique marker.
 *
 * Usage:
 *   const pool = require('./powershell-pool');
 *   pool.init({ size: 2 });
 *   const result = await pool.exec('Get-Process | Select -First 3');
 *   pool.shutdown();
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const MARKER_PREFIX = '__DUDU_END_';
let IDLE_KILL_MS = 5 * 60_000; // kill idle workers after 5 min
/* o 2º PowerShell só existe enquanto tem trabalho para dois: parado 20 s, fecha (cada um ocupa ~55 MB; antes 1 min) */
let IDLE_EXTRA_MS = 20_000;
const STDERR_LOG_MAX = 512 * 1024; // log de stderr: rotaciona ao passar de 512 KB
let _seq = 0;                       // contador para o marcador ser único por comando

/** @typedef {{ proc: import('child_process').ChildProcess, busy: boolean, dead: boolean, buf: string, marker: string|null, resolve: Function|null, reject: Function|null, timer: NodeJS.Timeout|null, idleTimer: NodeJS.Timeout|null }} Worker */

/** @type {Worker[]} */
let _workers = [];
let _size = 2;
let _timeoutMs = 15_000;
let _queue = []; // pending { cmd, resolve, reject, timeoutMs }

/* ---- Log do stderr (antes era descartado e escondia erros dos scripts) ---- */

let _logFile = null;
function _stderrLogPath() {
  if (_logFile) return _logFile;
  let dir;
  try { dir = path.join(require('electron').app.getPath('userData'), 'logs'); }
  catch (_) { dir = path.join(require('os').tmpdir(), 'dudu-logs'); }
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  _logFile = path.join(dir, 'powershell-stderr.log');
  return _logFile;
}

function _logStderr(text) {
  const t = String(text || '').trim();
  if (!t) return;
  try {
    const f = _stderrLogPath();
    try {
      if (fs.statSync(f).size > STDERR_LOG_MAX) fs.renameSync(f, f + '.1');
    } catch (_) {}
    fs.appendFileSync(f, `[${new Date().toISOString()}] ${t}\n`);
  } catch (_) { /* log nunca pode derrubar o app */ }
}

/* ---- Worker lifecycle ---- */

/**
 * Spawn a single PowerShell worker.
 * @returns {Worker}
 */
function _spawnWorker() {
  const proc = spawn('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-Command', '-'   // read commands from stdin
  ], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  });

  /** @type {Worker} */
  const w = { proc, busy: false, dead: false, buf: '', marker: null, resolve: null, reject: null, timer: null, idleTimer: null, ok: false, tipos: new Set() };

  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    // Sem comando em andamento: saída solta é descartada (não pode vazar pro próximo)
    if (!w.marker) { w.buf = ''; return; }
    w.buf += chunk;
    // Só aceita o marcador EXATO deste comando (antes bastava o prefixo)
    const idx = w.buf.indexOf(w.marker);
    if (idx === -1) {
      if (w.buf.length > 4 * 1024 * 1024) w.buf = w.buf.slice(-1024 * 1024); // proteção de memória
      return;
    }
    const output = w.buf.slice(0, idx)
      .split('\n').filter(l => !l.includes(MARKER_PREFIX)).join('\n')
      .trimEnd();
    w.buf = '';
    w.marker = null;
    _finish(w, null, output);
  });

  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', (chunk) => _logStderr(chunk));

  proc.on('error', (err) => _finish(w, err, ''));
  proc.on('exit', () => {
    w.dead = true;
    w.marker = null;
    _finish(w, new Error('PowerShell process exited unexpectedly'), '');
    _replaceWorker(w);   // sai da lista; um novo só abre quando chegar um comando
  });

  _resetIdleTimer(w);
  return w;
}

function _finish(w, err, output) {
  if (w.timer) { clearTimeout(w.timer); w.timer = null; }
  if (err) w.marker = null;
  const res = w.resolve;
  const rej = w.reject;
  w.resolve = null;
  w.reject = null;
  w.busy = false;
  _resetIdleTimer(w);
  if (err && rej) rej(err);
  else if (res) res(output);
  _drain();
}

function _resetIdleTimer(w) {
  if (w.idleTimer) clearTimeout(w.idleTimer);
  w.idleTimer = null;
  if (w.dead) return;   // worker morto não precisa de timer (e não segura o processo aberto)
  const i = _workers.indexOf(w), extra = i > 0 || (i === -1 && _workers.length > 0);   // o 1º fica mais; os outros saem antes
  w.idleTimer = setTimeout(() => {
    if (!w.busy && w.proc.exitCode === null) {
      try { w.proc.stdin.end(); } catch (_) {}
      try { w.proc.kill(); } catch (_) {}
    }
  }, extra ? IDLE_EXTRA_MS : IDLE_KILL_MS);
  if (w.idleTimer.unref) w.idleTimer.unref();
}

/* Antes trocava o worker morto por um novo na hora, até quando ele tinha sido fechado por estar parado: os dois
 * PowerShell (114 MB juntos) nunca fechavam. Agora o morto só sai da lista, e um novo abre quando houver comando. */
function _replaceWorker(dead) {
  const idx = _workers.indexOf(dead);
  if (idx === -1) return;
  if (dead.idleTimer) clearTimeout(dead.idleTimer);
  _workers.splice(idx, 1);
  _drain();
}

function _alive(w) { return !w.dead && w.proc.exitCode === null; }

function _getIdleWorker() {
  for (const d of _workers.filter((x) => !_alive(x))) { if (d.idleTimer) clearTimeout(d.idleTimer); _workers.splice(_workers.indexOf(d), 1); }
  let w = _workers.find(w => !w.busy && _alive(w));
  if (!w && _workers.length < _size) { w = _spawnWorker(); _workers.push(w); }   // abre outro só quando todos estão ocupados
  return w || null;
}

function _drain() {
  while (_queue.length) {
    const w = _getIdleWorker();
    if (!w) break;
    const job = _queue.shift();
    _execOn(w, job.cmd, job.timeoutMs, job.aquece).then(job.resolve, job.reject);
  }
}

/**
 * Run a command on a specific worker.
 * @param {Worker} w
 * @param {string} cmd
 * @param {number} timeoutMs
 * @returns {Promise<string>}
 */
/* Folga para worker frio: o powershell.exe recém-aberto leva 0,5–3 s para começar a ler, e compilar uma classe C#
 * (Add-Type) leva mais 1–3 s (bem mais com o PC ocupado ou o antivírus olhando). Antes o relógio do timeout já
 * corria nesse tempo: com 6 s, o worker morria no meio da compilação, o novo começava do zero e morria igual — o
 * log tinha quase 2 mil timeouts seguidos da lista de janelas, cada um abrindo um PowerShell e compilando de novo. */
const FOLGA_ABRIR_MS = 15_000, FOLGA_COMPILAR_MS = 15_000;
function _execOn(w, cmd, timeoutMs, aquece) {
  if (!w.ok) timeoutMs += FOLGA_ABRIR_MS;
  if (aquece && !w.tipos.has(aquece)) timeoutMs += FOLGA_COMPILAR_MS;
  return new Promise((resolve0, reject) => {
    const resolve = (v) => { w.ok = true; if (aquece) w.tipos.add(aquece); resolve0(v); };
    if (!_alive(w)) {
      _replaceWorker(w);
      reject(new Error('Worker dead'));
      return;
    }
    w.busy = true;
    w.buf = '';
    w.resolve = resolve;
    w.reject = reject;
    if (w.idleTimer) { clearTimeout(w.idleTimer); w.idleTimer = null; }

    const marker = MARKER_PREFIX + Date.now() + '_' + (++_seq) + '__';
    w.marker = marker;
    w.timer = setTimeout(() => {
      // Timeout: o worker pode cuspir a saída atrasada depois. Em vez de reaproveitar
      // (e entregar essa saída ao próximo comando), mata e cria outro no lugar.
      _logStderr(`timeout de ${timeoutMs}ms; worker recriado. Comando: ${String(cmd).slice(0, 200)}`);
      w.dead = true;
      w.marker = null;
      _finish(w, new Error(`PowerShell timeout (${timeoutMs}ms)`), '');
      try { w.proc.stdin.end(); } catch (_) {}
      try { w.proc.kill(); } catch (_) {}
      _replaceWorker(w);
    }, timeoutMs);

    try {
      // Send command + marker so we know when output ends
      w.proc.stdin.write(`${cmd}\nWrite-Output '${marker}'\n`);
    } catch (err) {
      w.marker = null;
      _finish(w, err, '');
    }
  });
}

/* ---- Public API ---- */

/**
 * Initialise the pool. Safe to call multiple times (no-op if already running).
 * @param {{ size?: number, timeoutMs?: number }} [opts]
 */
function init(opts = {}) {
  if (_workers.length) return;
  _size = opts.size || 2;
  _timeoutMs = opts.timeoutMs || 15_000;
  _workers.push(_spawnWorker());   // começa com um; o segundo abre quando dois comandos chegam juntos
}

/**
 * Execute a PowerShell command and return stdout.
 * If all workers are busy the request is queued.
 * @param {string} cmd - PowerShell command(s) to execute
 * @param {{ timeoutMs?: number, aquece?: string }} [opts] aquece: nome da classe C# que o comando compila na 1ª vez
 *   em cada worker (ganha folga no timeout até ela existir naquele worker)
 * @returns {Promise<string>} stdout trimmed
 */
function exec(cmd, opts = {}) {
  const timeout = opts.timeoutMs || _timeoutMs;
  if (!_workers.length) init();

  const w = _getIdleWorker();
  if (w) return _execOn(w, cmd, timeout, opts.aquece);

  return new Promise((resolve, reject) => {
    _queue.push({ cmd, resolve, reject, timeoutMs: timeout, aquece: opts.aquece });
  });
}

/**
 * Gracefully shut down all workers.
 */
function shutdown() {
  for (const w of _workers) {
    if (w.timer) clearTimeout(w.timer);
    if (w.idleTimer) clearTimeout(w.idleTimer);
    w.resolve = null;
    w.reject = null;
    try { w.proc.stdin.end(); } catch (_) {}
    try { w.proc.kill(); } catch (_) {}
  }
  _workers = [];
  _queue = [];
}

/** @returns {number} Number of currently busy workers */
function busyCount() { return _workers.filter(w => w.busy).length; }

/** @returns {number} Total pool size */
function poolSize() { return _workers.length; }

/** PIDs dos PowerShell abertos (para o "uso de memória"). */
function pids() { return _workers.filter((w) => _alive(w) && w.proc && w.proc.pid).map((w) => w.proc.pid); }

module.exports = { init, exec, shutdown, busyCount, poolSize, pids, _teste: { setOcioso: (um, extra) => { IDLE_KILL_MS = um; IDLE_EXTRA_MS = extra; } } };
