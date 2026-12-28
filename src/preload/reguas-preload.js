'use strict';
/* Preload só da janela de réguas por cima da tela (features/reguas). Separado do preload da barra de propósito. */
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('reguasApi', {
  estado: () => ipcRenderer.invoke('reguas:estado'),
  gravar: (a) => ipcRenderer.invoke('reguas:gravar', a),
  salvarPredef: (n, x) => ipcRenderer.invoke('reguas:salvarPredef', n, x),
  apagarPredef: (n) => ipcRenderer.invoke('reguas:apagarPredef', n),
  usarPredef: (i) => ipcRenderer.invoke('reguas:usarPredef', i),
  editar: (on) => ipcRenderer.invoke('reguas:editar', on),
  mostrar: (on) => ipcRenderer.invoke('reguas:mostrar', on),
  auto: (m) => ipcRenderer.invoke('reguas:auto', m),
  capturaTela: (r) => ipcRenderer.invoke('reguas:captura', r),   // Detectar perspectiva na tela (28/12)
  aoEstado: (fn) => { const f = (_e, d) => fn(d); ipcRenderer.on('reguas:estado', f); return () => ipcRenderer.removeListener('reguas:estado', f); },
  aoDetectar: (fn) => { const f = () => fn(); ipcRenderer.on('reguas:detectar', f); return () => ipcRenderer.removeListener('reguas:detectar', f); },
  aoModo: (fn) => { const f = (_e, d) => fn(d); ipcRenderer.on('reguas:modo', f); return () => ipcRenderer.removeListener('reguas:modo', f); }
});
