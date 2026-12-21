'use strict';
/**
 * @module ipc/wrap
 * @description h(): handler com resposta { ok, data } | { ok:false, error }; on(): ouvinte que nunca derruba o app.
 * Separado do ipc-registry.js em 21/12/2026 (mesmo código, só mudou de arquivo).
 */
const { ipcMain } = require('electron');

/* ---- Safe handler wrappers ---- */

function h(channel, fn) {
  try { ipcMain.removeHandler(channel); } catch (_) {}
  ipcMain.handle(channel, async (_event, ...args) => {
    try { return { ok: true, data: await fn(...args) }; }
    catch (e) { return { ok: false, error: e.message, user: !!e.user }; }
  });
}

function on(channel, fn) {
  ipcMain.removeAllListeners(channel);
  ipcMain.on(channel, (_event, ...args) => {
    try { fn(...args); } catch (e) { console.error(`[ipc] ${channel}:`, e.message); }
  });
}

module.exports = { h, on };
