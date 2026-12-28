'use strict';
/* Preload só da janela de escolher o pedaço da tela para gravar (features/gravar-tela). */
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gravarTela', { pronto: (r) => ipcRenderer.invoke('gravarTela:pronto', r) });
