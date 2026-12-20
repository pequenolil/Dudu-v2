'use strict';
/**
 * @module paths
 * @description Centralised path resolution for Du-Du v2.
 *
 * Dev mode  → files live under project root (src/, assets/).
 * Packaged  → code inside asar, assets in process.resourcesPath.
 *
 * Every module must call these helpers instead of __dirname gymnastics.
 */
const path = require('path');
const { app } = require('electron');

/* ------------------------------------------------------------------ */
/*  Fundamental roots                                                  */
/* ------------------------------------------------------------------ */

/** True when running from an installed .exe (asar or unpacked) */
const isPackaged = () => app.isPackaged;

/**
 * Root of the source code.
 * - Dev:      <project>/src/main   (this file's dirname parent)
 * - Packaged: <resources>/app.asar/src/main
 */
const srcRoot = () => path.resolve(__dirname, '..');

/**
 * Root for binary / large assets (personagens, sons, cursores, build/).
 * - Dev:      <project>/assets
 * - Packaged: process.resourcesPath  (electron-builder extraResources)
 */
const assetsRoot = () =>
  isPackaged()
    ? process.resourcesPath
    : path.resolve(__dirname, '..', '..', '..', 'assets');

/** User data directory — always writable, survives updates */
const userDataDir = () => app.getPath('userData');

/* ------------------------------------------------------------------ */
/*  Specific asset paths                                               */
/* ------------------------------------------------------------------ */

/** @returns {string} Absolute path to the personagens/ folder */
const personagensDir = () =>
  isPackaged()
    ? path.join(process.resourcesPath, 'personagens')
    : path.join(assetsRoot(), 'personagens');

/** @returns {string} Absolute path to the sons/ folder (ambient sounds) */
const sonsDir = () =>
  isPackaged()
    ? path.join(process.resourcesPath, 'sons')
    : path.join(assetsRoot(), 'sons');

/** @returns {string} Absolute path to the sons-barra/ folder (UI sounds) */
const sonsBarraDir = () =>
  isPackaged()
    ? path.join(process.resourcesPath, 'sons-barra')
    : path.join(assetsRoot(), 'sons-barra');

/** @returns {string} Absolute path to the cursores/ folder */
const cursoresDir = () =>
  isPackaged()
    ? path.join(process.resourcesPath, 'cursores')
    : path.join(assetsRoot(), 'cursores');

/** @returns {string} Absolute path to build/icon.png */
const iconPath = () =>
  isPackaged()
    ? path.join(process.resourcesPath, 'build', 'icon.png')
    : path.join(assetsRoot(), 'build', 'icon.png');

/** Ícone de cada parte do Du-Du (galeria, spotify, ytmusic, leitor, diario, lembrete): build/icones/<nome>.ico.
 * Se não existir, o ícone geral do Du-Du. */
const iconeDe = (nome) => {
  const p = path.join(assetsRoot(), 'build', 'icones', String(nome || '').replace(/[^a-z0-9-]/gi, '') + '.ico');
  try { if (require('fs').existsSync(p)) return p; } catch (_) {}
  return iconPath();
};

/** @returns {string} Absolute path to build/tray.png */
const trayIconPath = () =>
  isPackaged()
    ? path.join(process.resourcesPath, 'build', 'tray.png')
    : path.join(assetsRoot(), 'build', 'tray.png');

/* ------------------------------------------------------------------ */
/*  Renderer HTML files                                                */
/* ------------------------------------------------------------------ */

/**
 * Resolve an HTML file inside src/renderer/<folder>/<file>.
 * @param {string} folder - e.g. 'command'
 * @param {string} file   - e.g. 'command.html'
 * @returns {string} Absolute path
 */
const rendererHtml = (folder, file) =>
  path.join(srcRoot(), '..', 'renderer', folder, file);

/* ------------------------------------------------------------------ */
/*  userData sub-paths (always writable)                                */
/* ------------------------------------------------------------------ */

/** @returns {string} Path to user's voice cache dir */
const voiceCacheDir = () => path.join(userDataDir(), 'voz-cache');

/** @returns {string} Path to user's plugins (dynamic skills) dir */
const pluginsDir = () => path.join(userDataDir(), 'plugins');

/** @returns {string} Path to user's config.json (the one that wins in merge) */
const userConfigPath = () => path.join(userDataDir(), 'config.json');

/** @returns {string} Path to state.json (session state) */
const statePath = () => path.join(userDataDir(), 'state.json');

/** @returns {string} Path to error log */
const errorLogPath = () => path.join(userDataDir(), 'erros.log');

module.exports = {
  isPackaged,
  srcRoot,
  assetsRoot,
  userDataDir,
  personagensDir,
  sonsDir,
  sonsBarraDir,
  cursoresDir,
  iconPath,
  trayIconPath,
  iconeDe,
  rendererHtml,
  voiceCacheDir,
  pluginsDir,
  userConfigPath,
  statePath,
  errorLogPath
};
