'use strict';
/**
 * @module galeria-app/main
 * @description "Galeria do Du-Du" sozinha: o mesmo código da Galeria (marcação por IA, busca, Explorar, Board, arrastar
 * de qualquer programa, extensão do navegador, Eagle), sem o resto do Du-Du (mascote, conversa, jogos, voz…).
 * Para mandar para um amigo que não quer o Du-Du inteiro.
 *
 *   rodar do código:  npm run galeria   (= electron . --galeria: o index.js do Du-Du passa para cá)
 *   gerar o .exe:     npm run dist:galeria   (electron-builder-galeria.yml → dist-galeria/)
 *
 * Os dados ficam separados do Du-Du: %AppData%\dudu-galeria. Na versão portátil (um .exe só), ficam numa pasta
 * "Galeria do Du-Du - dados" ao lado do .exe — dá para levar tudo num pendrive.
 */
require('dns').setDefaultResultOrder('ipv4first');
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, session } = require('electron');

/* ---- pasta de dados (ANTES de qualquer módulo ler o userData) ---- */
const NOME = 'Galeria do Du-Du';
app.setName(NOME);
const DADOS = process.env.PORTABLE_EXECUTABLE_DIR
  ? path.join(process.env.PORTABLE_EXECUTABLE_DIR, NOME + ' - dados')
  : path.join(app.getPath('appData'), 'dudu-galeria');
try { fs.mkdirSync(DADOS, { recursive: true }); } catch (_) {}
app.setPath('userData', DADOS);
process.env.DUDU_DADOS = DADOS;   // banco da Galeria e modelos de IA: aqui, e não em %AppData%\dudu-v2
if (process.platform === 'win32') { try { app.setAppUserModelId('com.local.dudu.galeria'); } catch (_) {} }

const MAIN = path.join(__dirname, '..', 'main');
try { require(path.join(MAIN, 'utils', 'logger')).instalar(); } catch (_) {}
try { app.commandLine.appendSwitch('lang', 'pt-BR'); } catch (_) {}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const assetProtocol = require(path.join(MAIN, 'utils', 'asset-protocol'));
assetProtocol.registrarEsquema();

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

process.on('uncaughtException', (e) => console.error('[galeria-app] uncaughtException:', e));
process.on('unhandledRejection', (r) => console.error('[galeria-app] unhandledRejection:', r));

let _win = null, _consulta = '', _extra = null;
const paths = require(path.join(MAIN, 'utils', 'paths'));

function abrir() {
  if (_win && !_win.isDestroyed()) { if (_win.isMinimized()) _win.restore(); _win.show(); _win.focus(); return; }
  _win = new BrowserWindow({
    width: 1240, height: 800, minWidth: 760, minHeight: 480, autoHideMenuBar: true, title: NOME, backgroundColor: '#232428',
    icon: (() => { try { return paths.iconeDe('galeria'); } catch (_) { return undefined; } })(),
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#232428', symbolColor: '#e9e9ec', height: 39 } } : {}),
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _win.setMenu(null);
  _win.on('closed', () => { _win = null; app.quit(); });   // fechou a Galeria = fechou o programa
  _win.loadFile(path.join(__dirname, '..', 'renderer', 'galeria.html'));
}

/* o que a Galeria pede da "janela principal" (no Du-Du isso vem de windows.js) */
const janelas = {
  getGaleria: () => (_win && !_win.isDestroyed() ? _win : null),
  galeriaConsultaInicial: () => { const c = _consulta; _consulta = ''; return c; },
  galeriaExtraInicial: () => { const x = _extra; _extra = null; return x; },
  openGaleria: () => abrir()
};

app.on('second-instance', () => abrir());

app.whenReady().then(() => {
  try { assetProtocol.ativar(); } catch (e) { console.error('[galeria-app] protocolo:', e && e.message); }
  /* só microfone/tela cheia, como no Du-Du; o resto negado */
  try {
    const ok = new Set(['media', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(ok.has(p)));
    session.defaultSession.setPermissionCheckHandler((_w, p) => ok.has(p));
  } catch (_) {}
  const config = require(path.join(MAIN, 'config-store'));
  config.init();
  require(path.join(MAIN, 'state-store')).init();
  if (config.get('arrastar.mascote', null) === null) config.set('arrastar.mascote', false);   // aqui não tem mascote
  try { require(path.join(MAIN, 'features', 'galeria', 'ipc')).register(janelas); } catch (e) { console.error('[galeria-app] ipc:', e && e.message); }
  try { require(path.join(MAIN, 'features', 'galeria')).init(); } catch (e) { console.error('[galeria-app] galeria:', e && e.message); }
  try { if (config.get('arrastar.ligado', true) !== false) require(path.join(MAIN, 'features', 'arrastar-universal')).iniciar(); } catch (e) { console.error('[galeria-app] arrastar:', e && e.message); }
  abrir();
  console.log('[galeria-app] pronta. Dados em ' + DADOS);
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  try { require(path.join(MAIN, 'features', 'arrastar-universal')).parar(); } catch (_) {}
  try { require(path.join(MAIN, 'features', 'galeria')).shutdown(); } catch (_) {}
});

module.exports = { _teste: { DADOS, janelas } };
