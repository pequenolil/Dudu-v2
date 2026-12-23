'use strict';
const { avisa: _avisaErro } = require('./aviso-erro');   // erros que antes sumiam em silêncio vão para o log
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
  try { packaged = require('electron').app.isPackaged === true; } catch (_) { /* esperado: fora do Electron (testes) não há app */ }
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
          let ainda = false; try { ainda = require('../scheduler/game-throttle').isGameActive(); } catch (_e) { _avisaErro('atualizacao:94', _e); }
          if (ainda) return;
          clearInterval(_aguardaJogo); _aguardaJogo = null;
          _perguntaReiniciar(version);
        }, 30_000);
        if (_aguardaJogo.unref) _aguardaJogo.unref();
      }
      return;
    }
  } catch (_e) { _avisaErro('atualizacao:103', _e); }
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
  const diz = (m, h) => { try { dizer(m, h || 'animado'); } catch (_e) { _avisaErro('atualizacao:179', _e); } };
  if (_manualEmAndamento) { diz('Já estou verificando as atualizações, só um instante.'); return; }
  let packaged = false;
  try { packaged = require('electron').app.isPackaged === true; } catch (_) { /* esperado: fora do Electron (testes) não há app */ }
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

/** Compara versões "2.1.10" x "2.1.9" (número a número). */
function _cmpVersao(a, b) {
  const pa = String(a || '').split('.').map((x) => parseInt(x, 10) || 0), pb = String(b || '').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
}

const _GENERICO = /^\s*melhorias e corre[çc][õo]es gerais\.?\s*$/i;
const _MAX_PARTES = 3;   // no máximo 3 versões faladas (o resto vira "e mais ajustes")

/**
 * Monta o resumo falado das mudanças entre a última versão anunciada (exclusive) e a atual (inclusive).
 * Cada versão entra com o seu "resumo" (ou, sem ele, com as 2 primeiras novidades), da mais nova para a mais antiga:
 * quem pulou versões (ex.: 2.1.4 → 2.1.7) ouve o que mudou em todas.
 * Sem `ultima` (não se sabe de qual versão veio): só a versão atual.
 * @returns {{ texto: string, itens: string[] }}
 */
function _resumoMudancas(notas, versao, ultima) {
  const versoes = Object.keys(notas || {})
    .filter((v) => (ultima ? _cmpVersao(v, versao) <= 0 && _cmpVersao(v, ultima) > 0 : _cmpVersao(v, versao) === 0))
    .sort((a, b) => _cmpVersao(b, a));
  const limpa = (t) => String(t || '').trim().replace(/[.;!]+$/, '');
  const partes = [], itens = [];
  for (const v of versoes) {
    const n = notas[v] || {};
    const novs = (Array.isArray(n.novidades) ? n.novidades : []).map(limpa).filter((t) => t && !_GENERICO.test(t));
    itens.push(...novs);
    let p = (n.resumo && !_GENERICO.test(n.resumo)) ? limpa(n.resumo) : novs.slice(0, 2).join('; ');
    if (!p) continue;
    partes.push(v === versao ? p : 'Na ' + v + ': ' + p.charAt(0).toLowerCase() + p.slice(1));
  }
  const ini = 'Atualizei para a versão ' + versao + '!';
  if (!partes.length) return { texto: ini + ' Vieram correções e melhorias gerais.', itens: [] };
  const corpo = partes.slice(0, _MAX_PARTES).map((p) => p + '.').join(' ');
  const resto = partes.length > _MAX_PARTES ? ' E mais ajustes de ' + (partes.length - _MAX_PARTES) + (partes.length - _MAX_PARTES === 1 ? ' versão anterior.' : ' versões anteriores.') : '';
  return { texto: ini + ' ' + corpo + resto, itens };
}

/**
 * Novidades por versão (para a janela "O que mudou"), da mais nova para a mais antiga.
 * Mesma faixa de versões do _resumoMudancas; `max` limita quantas versões entram.
 * @returns {{ versao: string, resumo: string, itens: string[] }[]}
 */
function _grupos(notas, versao, ultima, max) {
  const limpa = (t) => String(t || '').trim().replace(/[.;!]+$/, '');
  return Object.keys(notas || {})
    .filter((v) => (ultima ? _cmpVersao(v, versao) <= 0 && _cmpVersao(v, ultima) > 0 : _cmpVersao(v, versao) === 0))
    .sort((a, b) => _cmpVersao(b, a))
    .slice(0, max || 6)
    .map((v) => {
      const n = notas[v] || {};
      const itens = (Array.isArray(n.novidades) ? n.novidades : []).map(limpa).filter((t) => t && !_GENERICO.test(t));
      const resumo = (n.resumo && !_GENERICO.test(n.resumo)) ? String(n.resumo).trim() : (itens.length ? '' : 'Correções e melhorias gerais.');
      return { versao: v, resumo, itens };
    });
}

/** As `n` versões mais recentes até a atual (comando "novidades" / "o que mudou"). */
function novidadesRecentes(n) {
  try {
    const versao = require('electron').app.getVersion();
    const notas = _lerNotas();
    const ante = Object.keys(notas).filter((v) => _cmpVersao(v, versao) < 0).sort((a, b) => _cmpVersao(b, a));
    const desde = ante[(n || 3) - 1] || '0.0.0';   // a faixa é (desde, versao]: entram as n mais novas
    return _grupos(notas, versao, desde, n || 3);
  } catch (_) { return []; }
}

/**
 * Primeiro boot numa versão nova: devolve o resumo das mudanças (e guarda config.ultimaVersaoAnunciada).
 * Instalação nova (primeira execução) só registra a versão, sem anunciar. Versão sem nota: anuncia só a versão.
 * @param {{ primeiraExecucao?: boolean }} [opts]
 * @returns {{ versao: string, texto: string, itens: string[], grupos: object[] }|null}
 */
function notasDaVersao(opts = {}) {
  try {
    const config = require('../config-store');
    const versao = require('electron').app.getVersion();
    const ultima = config.get('ultimaVersaoAnunciada', '');
    if (ultima === versao) return null;
    config.set('ultimaVersaoAnunciada', versao);
    if (opts.primeiraExecucao) return null;
    /* versão anunciada mais nova que a atual (voltou de versão): fala só a atual */
    const desde = ultima && _cmpVersao(ultima, versao) < 0 ? ultima : '';
    const notas = _lerNotas();
    const r = _resumoMudancas(notas, versao, desde);
    return { versao, texto: r.texto, itens: r.itens, grupos: _grupos(notas, versao, desde, 6) };
  } catch (_) { return null; }
}

module.exports = { init, checkForUpdate, downloadUpdate, quitAndInstall, ehComandoAtualizar, atualizarComNarracao, notasDaVersao, novidadesRecentes, _resumoMudancas };

