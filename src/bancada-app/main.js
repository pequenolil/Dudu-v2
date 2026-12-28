'use strict';
/**
 * @module bancada-app/main
 * @description "Bancada" sozinha (refeita em 27/12 a partir da Bancada Animação do amigo do Lucas): desenho quadro a
 * quadro, camadas, papel vegetal, GIF ref e exportar GIF/MP4 — o mesmo código que abre dentro do Du-Du, sem o resto.
 *
 *   rodar do código:  npm run bancada   (= electron . --bancada: o index.js do Du-Du passa para cá)
 *   gerar o .exe:     npm run dist:bancada   (electron-builder-bancada.yml → dist-bancada/)
 *
 * Os projetos ficam em Documentos\Bancada Du-Du\Projetos (os mesmos que o Du-Du abre). As preferências em
 * %AppData%\dudu-bancada. Se o Du-Du estiver instalado, ele também enxerga os projetos (mesma pasta).
 */
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, session } = require('electron');

const NOME = 'Eizou';   // 28/12: o nome novo (a pasta das preferências e dos projetos continua a de antes)
app.setName(NOME);
/* portátil: as preferências ficam numa pasta ao lado do .exe (a antiga "Bancada Du-Du - dados", se já existir) */
const _port = process.env.PORTABLE_EXECUTABLE_DIR;
const DADOS = _port ? (fs.existsSync(path.join(_port, 'Bancada Du-Du - dados')) ? path.join(_port, 'Bancada Du-Du - dados') : path.join(_port, 'Eizou - dados')) : path.join(app.getPath('appData'), 'dudu-bancada');
try { fs.mkdirSync(DADOS, { recursive: true }); } catch (e) { /* esperado: já existe */ }
app.setPath('userData', DADOS);
process.env.DUDU_DADOS = DADOS;
if (process.platform === 'win32') { try { app.setAppUserModelId('com.local.dudu.bancada'); } catch (e) { /* esperado: Windows antigo */ } }
const MAIN = path.join(__dirname, '..', 'main');
try { require(path.join(MAIN, 'utils', 'logger')).instalar(); } catch (e) { /* esperado: sem logger */ }
try { app.commandLine.appendSwitch('lang', 'pt-BR'); } catch (e) { /* esperado: sem o switch de idioma */ }
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
process.on('uncaughtException', (e) => console.error('[bancada-app] uncaughtException:', e));
process.on('unhandledRejection', (r) => console.error('[bancada-app] unhandledRejection:', r));

let _win = null;
const refsDaLinha = (argv) => argv.filter((a) => /\.(gif|mp4|webm|mov|mkv|png|jpe?g|webp)$/i.test(a) && fs.existsSync(a));
function abrir(refs) {
  if (_win && !_win.isDestroyed()) { if (_win.isMinimized()) _win.restore(); _win.show(); _win.focus(); if (refs && refs.length) _win.webContents.send('bancada:ref', refs); return; }
  _win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 560, autoHideMenuBar: true, title: NOME, backgroundColor: '#232428',
    icon: (() => { try { return require(path.join(MAIN, 'utils', 'paths')).iconPath(); } catch (e) { return undefined; } })(),
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _win.setMenu(null);
  _win.on('closed', () => { _win = null; app.quit(); });
  _win.loadFile(path.join(__dirname, '..', 'renderer', 'bancada', 'index.html'));
  if (refs && refs.length) _win.webContents.once('did-finish-load', () => _win.webContents.send('bancada:ref', refs));
}
app.on('second-instance', (_e, argv) => abrir(refsDaLinha(argv)));
app.whenReady().then(() => {
  try { const ok = new Set(['fullscreen']); session.defaultSession.setPermissionRequestHandler((_w, p, cb) => cb(ok.has(p))); session.defaultSession.setPermissionCheckHandler((_w, p) => ok.has(p)); } catch (e) { /* esperado: sessão sem permissões para trocar */ }
  try { require(path.join(MAIN, 'config-store')).init(); } catch (e) { console.error('[bancada-app] config:', e && e.message); }
  require(path.join(MAIN, 'features', 'bancada')).register({ dudu: false, getWin: () => _win });
  abrir(refsDaLinha(process.argv));
});
app.on('window-all-closed', () => app.quit());
module.exports = { _teste: { DADOS, refsDaLinha } };
