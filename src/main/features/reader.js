'use strict';
/**
 * @module reader
 * @description Text / manga / PDF reader feature for Du-Du v2.
 *
 * Replaces v1's leitor.js (factory-function isolado).
 *
 * Responsibilities:
 *   - Open / manage the reader BrowserWindow (leitor.html)
 *   - Track reading progress per book/manga in userData/biblioteca/
 *   - Provide IPC-ready API for the renderer
 *
 * Public surface:
 *   init()                     — set up paths
 *   open(opts)                 — open reader with { file?, titulo?, tipo? }
 *   close()                    — close reader window
 *   isOpen()                   → boolean
 *   getProgress(titulo)        → { pagina, total, ultimo }
 *   setProgress(titulo, pag, total) — update reading position
 *   listBooks()                → [{ titulo, tipo, pagina, total }]
 *   removeBook(titulo)
 */

const fs   = require('fs');
const path = require('path');
const { app, BrowserWindow, shell } = require('electron');
const { pathToFileURL } = require('url');
const state  = require('../state-store');
const config = require('../config-store');

/* ---- Paths ---- */

function _biblioDir() {
  return path.join(app.getPath('userData'), 'biblioteca');
}

function _progressPath(titulo) {
  const safe = titulo.replace(/[^a-zA-Z0-9_\-À-ÿ ]/g, '_').slice(0, 60);
  return path.join(_biblioDir(), `${safe}.json`);
}

function _ensureDir() {
  const d = _biblioDir();
  try { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); } catch (_) {}
}

/* ---- BrowserWindow ---- */

/** @type {Electron.BrowserWindow|null} */
let _win = null;

function _htmlPath() {
  // Resolved at runtime; falls back to __dirname root
  const base = config.get('paths.root', path.join(__dirname, '..', '..', '..'));
  return path.join(base, 'leitor.html');
}

/* ---- Public API ---- */

function init() {
  _ensureDir();
}

/**
 * Open the reader window.
 * @param {{ file?: string, titulo?: string, tipo?: 'pdf'|'manga'|'txt' }} [opts]
 */
function open(opts = {}) {
  if (_win && !_win.isDestroyed()) {
    _win.focus();
    return;
  }

  const html = _htmlPath();
  _win = new BrowserWindow({
    width:  900,
    height: 700,
    minWidth: 480,
    minHeight: 400,
    title: 'Du-Du Leitor',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, '..', '..', 'preload', 'preload.js')
    }
  });

  _win.loadFile(html);

  _win.once('ready-to-show', () => {
    _win.show();
    if (opts.file) {
      _win.webContents.send('leitor:open', opts);
    }
  });

  _win.on('closed', () => { _win = null; });
}

/** Close the reader window if open. */
function close() {
  if (_win && !_win.isDestroyed()) _win.close();
}

/** @returns {boolean} */
function isOpen() {
  return !!(_win && !_win.isDestroyed() && _win.isVisible());
}

/**
 * Get reading progress for a title.
 * @param {string} titulo
 * @returns {{ pagina: number, total: number, ultimo: number }|null}
 */
function getProgress(titulo) {
  try {
    const raw = fs.readFileSync(_progressPath(titulo), 'utf8');
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

/**
 * Save reading progress.
 * @param {string} titulo
 * @param {number} pagina
 * @param {number} total
 */
function setProgress(titulo, pagina, total) {
  _ensureDir();
  const data = { titulo, pagina, total, ultimo: Date.now() };
  try { fs.writeFileSync(_progressPath(titulo), JSON.stringify(data, null, 2), 'utf8'); } catch (_) {}
}

/**
 * List all tracked books.
 * @returns {Array<{ titulo: string, tipo: string, pagina: number, total: number, ultimo: number }>}
 */
function listBooks() {
  _ensureDir();
  try {
    return fs.readdirSync(_biblioDir())
      .filter(f => f.endsWith('.json'))
      .map(f => {
        try { return JSON.parse(fs.readFileSync(path.join(_biblioDir(), f), 'utf8')); } catch (_) { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => (b.ultimo || 0) - (a.ultimo || 0));
  } catch (_) {
    return [];
  }
}

/**
 * Remove a book from the progress library.
 * @param {string} titulo
 */
function removeBook(titulo) {
  try { fs.unlinkSync(_progressPath(titulo)); } catch (_) {}
}

module.exports = { init, open, close, isOpen, getProgress, setProgress, listBooks, removeBook };
