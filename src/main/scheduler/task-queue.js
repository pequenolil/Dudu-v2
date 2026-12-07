'use strict';
/**
 * @module task-queue
 * @description Priority task queue with concurrency control.
 *
 * All background work (VRAM checks, window detection, screen capture,
 * periodic AI pings) is funnelled through this queue so that heavy
 * operations never pile up and starve the main process.
 *
 * Features:
 *   - Named priority levels: 'critical' > 'high' > 'normal' > 'low'
 *   - Configurable max concurrency (default 2)
 *   - Deduplication by task name (optional)
 *   - Auto-throttle: pauses low-priority tasks when a game is detected
 *
 * Usage:
 *   const queue = require('./task-queue');
 *   queue.init({ concurrency: 2 });
 *   await queue.enqueue('vram-check', () => vramMonitor.check(), { priority: 'high' });
 */

const PRIORITIES = { critical: 0, high: 1, normal: 2, low: 3 };

/** @typedef {{ name: string, fn: Function, priority: number, resolve: Function, reject: Function, dedupe: boolean }} Job */

/** @type {Job[]} */
let _queue = [];
let _running = 0;
let _maxConcurrency = 2;
let _paused = false;
/** @type {Set<string>} */
const _activeNames = new Set();

/* ---- Internal ---- */

function _drain() {
  while (_running < _maxConcurrency && _queue.length) {
    if (_paused && _queue[0].priority > PRIORITIES.high) break; // only run critical/high when paused
    const job = _queue.shift();
    _running++;
    _activeNames.add(job.name);

    Promise.resolve()
      .then(() => job.fn())
      .then(result => job.resolve(result))
      .catch(err => job.reject(err))
      .finally(() => {
        _running--;
        _activeNames.delete(job.name);
        _drain();
      });
  }
}

function _insertSorted(job) {
  let i = _queue.length;
  while (i > 0 && _queue[i - 1].priority > job.priority) i--;
  _queue.splice(i, 0, job);
}

/* ---- Public API ---- */

/**
 * Initialise queue settings.
 * @param {{ concurrency?: number }} [opts]
 */
function init(opts = {}) {
  _maxConcurrency = opts.concurrency || 2;
}

/**
 * Add a task to the queue.
 * @param {string} name - Unique task name (used for deduplication)
 * @param {() => Promise<any>|any} fn - The work to do
 * @param {{ priority?: 'critical'|'high'|'normal'|'low', dedupe?: boolean }} [opts]
 * @returns {Promise<any>}
 */
function enqueue(name, fn, opts = {}) {
  const priority = PRIORITIES[opts.priority || 'normal'] ?? PRIORITIES.normal;
  const dedupe = opts.dedupe !== false; // default true

  // Dedup: if same-name task is queued or running, return a rejected promise
  if (dedupe) {
    if (_activeNames.has(name)) return Promise.resolve(null);
    if (_queue.some(j => j.name === name)) return Promise.resolve(null);
  }

  return new Promise((resolve, reject) => {
    const job = { name, fn, priority, resolve, reject, dedupe };
    _insertSorted(job);
    _drain();
  });
}

/**
 * Pause low-priority tasks (called when a game is detected).
 */
function pause() { _paused = true; }

/**
 * Resume all tasks.
 */
function resume() { _paused = false; _drain(); }

/**
 * Cancel all pending (not yet running) tasks.
 */
function clear() {
  for (const job of _queue) job.reject(new Error('Queue cleared'));
  _queue = [];
}

/** @returns {boolean} */
function isPaused() { return _paused; }

/** @returns {number} Number of currently running tasks */
function runningCount() { return _running; }

/** @returns {number} Number of queued (waiting) tasks */
function pendingCount() { return _queue.length; }

/** @returns {string[]} Names of currently running tasks */
function activeNames() { return [..._activeNames]; }

module.exports = { init, enqueue, pause, resume, clear, isPaused, runningCount, pendingCount, activeNames };
