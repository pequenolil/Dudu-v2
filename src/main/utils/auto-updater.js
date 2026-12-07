'use strict';
/**
 * @module auto-updater
 * @description GitHub Releases auto-updater for Du-Du v2.
 *
 * Uses electron-updater (from electron-builder) with:
 *   - Checagem e download silenciosos no boot (só no .exe instalado: app.isPackaged)
 *   - Ao terminar o download, pergunta com carinho se pode reiniciar agora
 *     ("Depois" instala sozinho quando o Du-Du for fechado)
 *   - userData preserved across updates (electron-builder handles this)
 *   - Manual check via cfg:checkUpdate IPC handler
 *
 * Repositório: GitHub Releases pequenolil/Dudu-v2 (publish no electron-builder.yml).
 * electron-updater está em dependencies; se faltar (npm install não rodado), o app segue sem update.
 */

let _autoUpdater = null;
let _windows = null;
let _perguntou = false;   // pergunta de reiniciar só uma vez por versão baixada
let _aguardaJogo = null;          // timer que espera o fim da partida para perguntar
let _manualEmAndamento = false;   // "atualize-se" rodando: ele mesmo narra e reinicia, sem a janela de pergunta

function _getUpdater() {
  if (_autoUpdater) return _autoUpdater;
  try {
    // electron-updater is a devDependency in production builds;
    // gracefully skip if not installed (pure-dev mode without electron-builder pack)
    _autoUpdater = require('electron-updater').autoUpdater;
    _autoUpdater.autoDownload = true;          // baixa em segundo plano; pergunta só na hora de reiniciar
    _autoUpdater.autoInstallOnAppQuit = true;  // "Depois" = instala ao fechar o Du-Du
  } catch (_) {
    _autoUpdater = null;
  }
  return _autoUpdater;
}

/**
 * Initialise the updater, wire event listeners and do a silent background check.
 * @param {{ broadcast: Function }} wins - windows module for push notifications
 */
function init(wins) {
  _windows = wins;
  // Em dev (npm start) não há app-update.yml e a checagem só geraria erro no console.
  let packaged = false;
  try { packaged = require('electron').app.isPackaged === true; } catch (_) {}
  if (!packaged) return;
  const au = _getUpdater();
  if (!au) return; // electron-updater not available

  au.on('checking-for-update', () => {
    console.log('[auto-updater] Checking for update…');
  });

  au.on('update-available', info => {
    console.log('[auto-updater] Update available:', info.version);
    if (_windows) {
      _windows.broadcast('updater:available', { version: info.version });
    }
  });

  au.on('update-not-available', () => {
    console.log('[auto-updater] Up to date.');
  });

  au.on('download-progress', p => {
    if (_windows) _windows.broadcast('updater:progress', { percent: Math.round(p.percent) });
  });

  au.on('update-downloaded', info => {
    console.log('[auto-updater] Update downloaded:', info.version);
    if (_windows) _windows.broadcast('updater:downloaded', { version: info.version });
    if (!_manualEmAndamento) _perguntaReiniciar(info && info.version);
  });

  au.on('error', err => {
    console.error('[auto-updater] Error:', err.message);
  });

  // Silent background check 10 s after startup
  setTimeout(() => {
    au.checkForUpdates().catch(e => console.error('[auto-updater] check error:', e.message));
  }, 10_000);
}

/** Prompt amigável: reiniciar agora ou deixar para quando o Du-Du fechar. */
async function _perguntaReiniciar(version) {
  if (_perguntou) return;
  /* Em partida não aparece janela por cima do jogo: espera o jogo acabar (confere a cada 30 s) */
  try {
    if (require('../scheduler/game-throttle').isGameActive()) {
      if (!_aguardaJogo) {
        _aguardaJogo = setInterval(() => {
          let ainda = false; try { ainda = require('../scheduler/game-throttle').isGameActive(); } catch (_) {}
          if (ainda) return;
          clearInterval(_aguardaJogo); _aguardaJogo = null;
          _perguntaReiniciar(version);
        }, 30_000);
        if (_aguardaJogo.unref) _aguardaJogo.unref();
      }
      return;
    }
  } catch (_) {}
  _perguntou = true;
  try {
    const { dialog } = require('electron');
    const v = version ? ' (' + version + ')' : '';
    const r = await dialog.showMessageBox({
      type: 'info',
      title: 'Du-Du atualizado',
      message: 'Baixei uma versão nova do Du-Du' + v + '!',
      detail: 'Quer reiniciar agora para usar? Se escolher "Depois", eu instalo sozinho quando você fechar o Du-Du.',
      buttons: ['Reiniciar agora', 'Depois'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    });
    if (r.response === 0) quitAndInstall();
  } catch (e) {
    console.error('[auto-updater] prompt error:', e.message);
  }
}

/**
 * Trigger a manual update check (called from cfg:checkUpdate IPC handler).
 * @returns {Promise<{ hasUpdate: boolean, version?: string }>}
 */
async function checkForUpdate() {
  const au = _getUpdater();
  if (!au) return { hasUpdate: false, error: 'electron-updater not available' };
  try {
    const result = await au.checkForUpdates();
    if (!result || !result.updateInfo) return { hasUpdate: false };
    const { version } = result.updateInfo;
    // Compare to current version
    const { app } = require('electron');
    const hasUpdate = version !== app.getVersion();
    return { hasUpdate, version };
  } catch (e) {
    return { hasUpdate: false, error: e.message };
  }
}

/**
 * Trigger download of an available update.
 * @returns {Promise<void>}
 */
async function downloadUpdate() {
  const au = _getUpdater();
  if (!au) return;
  await au.downloadUpdate();
}

/**
 * Quit and install the downloaded update.
 */
function quitAndInstall() {
  const au = _getUpdater();
  if (au) au.quitAndInstall(false, true);
}

/* ---- Comando "atualize-se" / "verificar atualização": narra cada etapa ---- */

const RE_ATUALIZAR = /^(?:atualize[ -]?se|atualiza[ -]?te|atualizar(?: o)?(?: du-?du| app| aplicativo| programa)?|(?:verificar|verifica|verifique|checar|checa|procurar|procura|buscar)(?: as| por| se ha| se tem)?(?: novas?)? atualizac(?:ao|oes)(?: do du-?du)?)$/;

/** O texto é o comando de atualizar? (aceita texto digitado e frase falada, com ou sem acento/pontuação) */
function ehComandoAtualizar(texto) {
  const n = String(texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[.!?,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
  return RE_ATUALIZAR.test(n);
}

/**
 * Procura, baixa e instala a atualização narrando cada passo.
 * @param {(msg: string, humor?: string) => void} dizer  fala/mostra a mensagem (falar() do tts)
 * @returns {Promise<void>} nunca rejeita
 */
async function atualizarComNarracao(dizer) {
  const diz = (m, h) => { try { dizer(m, h || 'animado'); } catch (_) {} };
  if (_manualEmAndamento) { diz('Já estou verificando as atualizações, só um instante.'); return; }
  let packaged = false;
  try { packaged = require('electron').app.isPackaged === true; } catch (_) {}
  if (!packaged) { diz('Só consigo me atualizar na versão instalada (o .exe). Aqui no modo de desenvolvimento não tem atualização.', 'ok'); return; }
  const au = _getUpdater();
  if (!au) { diz('Não encontrei o módulo de atualização. Rode npm install e tente de novo.', 'timido'); return; }
  _manualEmAndamento = true;
  try {
    diz('Verificando atualizações…');
    const r = await au.checkForUpdates();
    const atual = require('electron').app.getVersion();
    const nova = r && r.updateInfo && r.updateInfo.version;
    if (!r || !nova || r.isUpdateAvailable === false || nova === atual) { diz('Você já está na versão mais recente!', 'feliz'); return; }
    diz('Baixando versão ' + nova + '…');
    if (r.downloadPromise) await r.downloadPromise; else await au.downloadUpdate();
    diz('Atualização pronta, reiniciando…', 'feliz');
    _perguntou = true;
    setTimeout(() => { quitAndInstall(); }, 3500);   // folga para a fala terminar
  } catch (e) {
    console.error('[auto-updater] atualize-se:', e && e.message);
    diz('Não consegui atualizar agora (' + String((e && e.message) || 'erro').slice(0, 80) + '). Tento de novo mais tarde?', 'timido');
  } finally { _manualEmAndamento = false; }
}

/* ---- Notas de versão pós-update ---- */

/** Lê o release-notes.json empacotado (src/release-notes.json). */
function _lerNotas() {
  try { return JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'release-notes.json'), 'utf8')); }
  catch (_) { return {}; }
}

/**
 * Primeiro boot numa versão nova: devolve o resumo curto das novidades (e guarda config.ultimaVersaoAnunciada).
 * Instalação nova (primeira execução) só registra a versão, sem anunciar. Versão sem nota: registra e fica quieto.
 * @param {{ primeiraExecucao?: boolean }} [opts]
 * @returns {{ versao: string, texto: string }|null}
 */
function notasDaVersao(opts = {}) {
  try {
    const config = require('../config-store');
    const versao = require('electron').app.getVersion();
    const ultima = config.get('ultimaVersaoAnunciada', '');
    if (ultima === versao) return null;
    config.set('ultimaVersaoAnunciada', versao);
    if (opts.primeiraExecucao) return null;
    const n = _lerNotas()[versao];
    if (!n) return null;
    const itens = (Array.isArray(n.novidades) ? n.novidades : []).slice(0, 4);
    const texto = 'Atualizei para a versão ' + versao + '! ' + (n.resumo || (itens.length ? 'Novidades: ' + itens.join('; ') + '.' : ''));
    return { versao, texto: texto.trim(), itens };
  } catch (_) { return null; }
}

module.exports = { init, checkForUpdate, downloadUpdate, quitAndInstall, ehComandoAtualizar, atualizarComNarracao, notasDaVersao };

