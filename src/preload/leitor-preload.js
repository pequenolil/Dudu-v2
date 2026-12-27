const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('leitorApi', {
  onOpen: (cb) => ipcRenderer.on('open-request', (_e, r) => cb(r)),
  lastFolder: () => ipcRenderer.invoke('lib:last'),
  pickFolder: () => ipcRenderer.invoke('lib:pick'),
  scanFolder: () => ipcRenderer.invoke('lib:scan'),
  readFile: (rel) => ipcRenderer.invoke('lib:read', rel),
  tema: () => ipcRenderer.invoke('tema:get'),
  onTema: (cb) => ipcRenderer.on('tema', (_e, t) => cb(t)),
  flutuar: (o) => ipcRenderer.invoke('leitor:flutuar', o),
  onFlutuar: (cb) => ipcRenderer.on('leitor:flutuarJa', () => cb())
});
