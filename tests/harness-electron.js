'use strict';
/* Harness de teste: stubs do Electron e dos stores para carregar os módulos reais do main sem abrir o app. */
const Module = require('module');
const path = require('path');

const calls = { openYtMusic: 0, openSpotify: 0, openLeitor: [], openNotes: 0, funcoes: 0 };
const fakeElectron = {
  app: { getPath: () => path.join(__dirname, '_tmp'), isPackaged: false, getAppPath: () => __dirname, setPath() {} },
  shell: { openExternal: async () => {}, openPath: async () => '' },
  clipboard: { writeText() {} },
  BrowserWindow: class {},
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) },
  nativeTheme: { shouldUseDarkColors: false },
  safeStorage: { isEncryptionAvailable: () => false },
  ipcMain: { handle() {}, on() {}, removeHandler() {}, removeAllListeners() {} },
  Menu: { buildFromTemplate: () => ({ popup() {} }) },
  Notification: class { show() {} },
  globalShortcut: { register() {}, unregisterAll() {} },
  Tray: class {}, nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
  powerMonitor: { getSystemIdleTime: () => 0 }, dialog: {}, desktopCapturer: {}, session: {}
};

const windowsMock = {
  openYtMusic: () => { calls.openYtMusic++; },
  openSpotify: () => { calls.openSpotify++; },
  openLeitor: (s, v) => { calls.openLeitor.push([s, v]); },
  openNotes: () => { calls.openNotes++; },
  openFuncoes: () => { calls.funcoes++; },
  openComandos() {}, openMixer() {}, openAparencia() {}, openDiario() {}, openModos() {},
  broadcast() {}, showCommand() {}, getCommand: () => null, getNotes: () => null
};
const storeMock = { get: (k, d) => d, set() {}, init() {}, flush() {}, clear() {}, onDidChange() {} };
const mockByName = {
  electron: fakeElectron,
  'electron-store': class { constructor() { this.store = {}; } get(k, d) { return d; } set() {} clear() {} onDidChange() {} }
};

const realLoad = Module._load;
Module._load = function (req, parent, ...rest) {
  if (mockByName[req]) return mockByName[req];
  if (parent && /utils[\\/]v1-command-executor\.js$/.test(parent.filename)) {
    if (req === '../windows') return windowsMock;
    if (req === '../config-store' || req === '../state-store') return storeMock;
  }
  return realLoad.call(this, req, parent, ...rest);
};

module.exports = { calls };
