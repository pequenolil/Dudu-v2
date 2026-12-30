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
  ligar: (on) => ipcRenderer.invoke('reguas:ligar', on),   // o olho do painel: liga/desliga sem fechar o painel
  mouseAlca: (on) => ipcRenderer.invoke('reguas:mouseAlca', on),   // 30/12: captura o mouse só em cima de ponto de fuga/alça
  auto: (m) => ipcRenderer.invoke('reguas:auto', m),
  capturaTela: (r) => ipcRenderer.invoke('reguas:captura', r),   // Detectar perspectiva na tela (28/12)
  rastreioFonte: (titulo, comRect) => ipcRenderer.invoke('reguas:rastreio-fonte', titulo, comRect),   // tracking › etapa 1/3: janela do Clip para capturar (e retângulo visível)
  rastreioJanela: (tela) => ipcRenderer.invoke('reguas:rastreio-janela', tela),   // tracking › etapa 3: janela da frente e escala do monitor
  rastreioOcr: (url) => ipcRenderer.invoke('reguas:rastreio-ocr', url),   // tracking › etapa 3: OCR do título desenhado pelo Clip
  rastreioOcrFim: () => ipcRenderer.invoke('reguas:rastreio-ocr-fim'),   // tracking › etapa 3: fecha o OCR
  rastreioSalvar: (url) => ipcRenderer.invoke('reguas:rastreio-salvar', url),   // tracking › etapa 1: salva a foto do teste
  aoEstado: (fn) => { const f = (_e, d) => fn(d); ipcRenderer.on('reguas:estado', f); return () => ipcRenderer.removeListener('reguas:estado', f); },
  aoDetectar: (fn) => { const f = () => fn(); ipcRenderer.on('reguas:detectar', f); return () => ipcRenderer.removeListener('reguas:detectar', f); },
  aoComando: (fn) => { const f = (_e, d) => fn(d); ipcRenderer.on('reguas:comando', f); return () => ipcRenderer.removeListener('reguas:comando', f); },
  aoModo: (fn) => { const f = (_e, d) => fn(d); ipcRenderer.on('reguas:modo', f); return () => ipcRenderer.removeListener('reguas:modo', f); }
});
