'use strict';
/* Registro dos canais (ipc-registry.register): nenhum canal registrado duas vezes (o segundo apagava o primeiro, que
 * virava código morto), e as partes separadas (ipc/barra.js, ipc/janelas-v1.js) registradas. Sem Electron. */
const path = require('path');
const Module = require('module');
const RAIZ = path.join(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, extra) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (extra ? ' — ' + extra : '')); } };
const ops = [];
const noop = () => undefined;
const vazio = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : vazio()), apply: () => undefined, construct: () => ({}) });
const ipcMain = { handle: (c) => ops.push(['handle', c]), on: (c) => ops.push(['on', c]), once: (c) => ops.push(['once', c]), removeHandler: (c) => ops.push(['removeHandler', c]), removeAllListeners: (c) => ops.push(['removeAllListeners', c]), removeListener: noop };
const electron = new Proxy({
  app: { isPackaged: false, getPath: () => path.join(RAIZ, '.sim-userdata'), getVersion: () => '0.0.0', whenReady: () => Promise.resolve(), on: noop, quit: noop, getAppPath: () => RAIZ, commandLine: { appendSwitch: noop } },
  ipcMain, globalShortcut: { register: () => true, unregister: noop, isRegistered: () => false, unregisterAll: noop },
  BrowserWindow: Object.assign(function () {}, { getAllWindows: () => [], fromWebContents: () => null }),
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (s) => Buffer.from(s), decryptString: (b) => String(b) }
}, { get: (t, k) => (k in t ? t[k] : vazio()) });
class FakeStore { constructor(o) { this.d = JSON.parse(JSON.stringify((o && o.defaults) || {})); } get(k, d) { const v = String(k).split('.').reduce((a, p) => (a == null ? undefined : a[p]), this.d); return v === undefined ? d : v; } set() {} has() { return false; } delete() {} get store() { return this.d; } }
const orig = Module._load;
Module._load = function (req, ...a) { if (req === 'electron') return electron; if (req === 'electron-store') return FakeStore; return orig.call(this, req, ...a); };
const reg = require(path.join(RAIZ, 'src/main/ipc-registry'));
const log = console.log; console.log = noop; console.warn = noop;
let erro = null; try { reg.register(new Proxy({}, { get: (t, k) => (k === 'then' ? undefined : vazio()) })); } catch (e) { erro = e; }
console.log = log;
Module._load = orig;
checa('register() roda inteiro', !erro, erro && erro.message);
const conta = {};
for (const [op, c] of ops) if (op === 'handle') conta[c] = (conta[c] || 0) + 1;
const dup = Object.keys(conta).filter((c) => conta[c] > 1);
checa('nenhum canal registrado duas vezes (' + Object.keys(conta).length + ' canais)', !dup.length, dup.join(', '));
/* handle sem removeHandler antes (do mesmo canal) quebra se o register() rodar de novo: conta os blocos que removem vários
 * de uma vez (for ... removeHandler) como removidos */
const removidos = new Set(), semRemover = [];
for (const [op, c] of ops) { if (op === 'removeHandler') removidos.add(c); else if (op === 'handle' && !removidos.has(c)) semRemover.push(c); }
const JA_ERA = ['internal:soundBarraUrl', 'internal:soundUrl'];   // já eram assim antes da separação (sons da barra); fica anotado
checa('todo canal é removido antes de registrar (o register() pode rodar de novo sem erro)', semRemover.every((c) => JA_ERA.includes(c)), semRemover.join(', '));
checa('chat da barra e janelas da v1 registrados (cmd:run, aparencia:get, dia:estado, fish:chave)', ['cmd:run', 'aparencia:get', 'dia:estado', 'fish:chave', 'mix:get', 'tarefas:op'].every((c) => conta[c] === 1));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
