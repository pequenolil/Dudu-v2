'use strict';
/**
 * @module vram-monitor
 * @description GPU VRAM monitoring via nvidia-smi.
 *
 * Replaces v1's ad-hoc `vramSmi()` / `vramProcessos()` / `xttsVramTick()`
 * with a single module that:
 *   - Calls nvidia-smi (not PowerShell Get-Counter, which inflates values)
 *   - Caches results for a configurable TTL (default 10s)
 *   - Provides per-process VRAM breakdown
 *   - Exposes a simple "is there room for N MB?" check
 *
 * Usage:
 *   const vram = require('./vram-monitor');
 *   const info = await vram.query();
 *   // info = { totalMB, usedMB, freeMB, processes: [{ pid, name, mb }] }
 *   if (vram.hasFreeRoom(4096)) { ... }
 */
const { execFile } = require('child_process');

const NVIDIA_SMI = 'nvidia-smi';

/** @typedef {{ totalMB: number, usedMB: number, freeMB: number, processes: Array<{ pid: number, name: string, mb: number }>, timestamp: number }} VramInfo */

/** @type {VramInfo|null} */
let _cache = null;
let _cacheTTL = 10_000;
let _queryInFlight = null;

/* ---- nvidia-smi parsing ---- */

/**
 * Run nvidia-smi and parse output.
 * @param {number} timeoutMs
 * @returns {Promise<VramInfo>}
 */
function _queryNvidiaSmi(timeoutMs) {
  return new Promise((resolve, reject) => {
    // Query memory info + per-process usage in one call
    execFile(NVIDIA_SMI, [
      '--query-gpu=memory.total,memory.used,memory.free',
      '--format=csv,noheader,nounits'
    ], { timeout: timeoutMs, windowsHide: true }, (err, stdout) => {
      if (err) return reject(err);
      const parts = stdout.trim().split(',').map(s => parseInt(s.trim(), 10));
      const totalMB = parts[0] || 0;
      const usedMB = parts[1] || 0;
      const freeMB = parts[2] || 0;

      // Now query per-process
      execFile(NVIDIA_SMI, [
        '--query-compute-apps=pid,process_name,used_gpu_memory',
        '--format=csv,noheader,nounits'
      ], { timeout: timeoutMs, windowsHide: true }, (err2, stdout2) => {
        const processes = [];
        if (!err2 && stdout2.trim()) {
          for (const line of stdout2.trim().split('\n')) {
            const cols = line.split(',').map(s => s.trim());
            if (cols.length >= 3) {
              processes.push({
                pid: parseInt(cols[0], 10) || 0,
                name: cols[1] || '',
                mb: parseInt(cols[2], 10) || 0
              });
            }
          }
        }

        const info = { totalMB, usedMB, freeMB, processes, timestamp: Date.now() };
        _cache = info;
        resolve(info);
      });
    });
  });
}

/* ---- Public API ---- */

/**
 * Query VRAM status. Returns cached result if within TTL.
 * @param {{ timeoutMs?: number, force?: boolean }} [opts]
 * @returns {Promise<VramInfo>}
 */
async function query(opts = {}) {
  const force = opts.force || false;
  const timeoutMs = opts.timeoutMs || 12_000;

  // Return cache if fresh
  if (!force && _cache && (Date.now() - _cache.timestamp) < _cacheTTL) {
    return _cache;
  }

  // Dedup concurrent calls
  if (_queryInFlight) return _queryInFlight;

  _queryInFlight = _queryNvidiaSmi(timeoutMs).finally(() => { _queryInFlight = null; });
  return _queryInFlight;
}

/**
 * Check if at least `mb` megabytes of VRAM are free.
 * Uses cached data (non-blocking). Returns null if no data yet.
 * @param {number} mb
 * @returns {boolean|null}
 */
function hasFreeRoom(mb) {
  if (!_cache) return null;
  return _cache.freeMB >= mb;
}

/**
 * Get VRAM used by processes other than a given set of PIDs.
 * Useful to check how much VRAM "other apps" are using.
 * @param {number[]} excludePids
 * @returns {number} MB used by other processes
 */
function usedByOthers(excludePids = []) {
  if (!_cache) return 0;
  const exclude = new Set(excludePids);
  return _cache.processes
    .filter(p => !exclude.has(p.pid))
    .reduce((sum, p) => sum + p.mb, 0);
}

/**
 * Find a process by name pattern in cached VRAM data.
 * @param {string|RegExp} pattern
 * @returns {Array<{ pid: number, name: string, mb: number }>}
 */
function findProcess(pattern) {
  if (!_cache) return [];
  const re = pattern instanceof RegExp ? pattern : new RegExp(pattern, 'i');
  return _cache.processes.filter(p => re.test(p.name));
}

/** @returns {VramInfo|null} Last cached result (may be stale) */
function cached() { return _cache; }

/**
 * Set cache TTL.
 * @param {number} ms
 */
function setCacheTTL(ms) { _cacheTTL = ms; }

/** Clear cache */
function clearCache() { _cache = null; }

module.exports = { query, hasFreeRoom, usedByOthers, findProcess, cached, setCacheTTL, clearCache };
