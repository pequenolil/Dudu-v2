'use strict';
/**
 * @module game-throttle
 * @description Automatic throttling of background work when a game is running.
 *
 * Polls window-detect and, when a game is in the foreground, tells task-queue to
 * pause low-priority work and emits events so other modules can react.
 *
 * Detecção (C1):
 *   1. Nome do PROCESSO exato (sem .exe, sem diferenciar maiúsculas) — lista padrão + games.knownProcesses.
 *   2. Reserva: nome do jogo no TÍTULO como palavra inteira, só se o processo não for de navegador/player/etc.
 *   2b. Executável em steamapps\\common, Epic Games, XboxGames ou Riot Games, com a janela cobrindo o monitor.
 *   3. Jogo fora da lista: janela cobrindo o monitor inteiro (tela cheia ou sem borda) + processo fora da
 *      lista de exclusão + executável dentro de uma pasta de jogos instalados (game-launcher).
 *   Intervalo: ~5 s sem jogo, ~15 s com jogo.
 *
 * Sessão que sobrevive ao alt-tab (C2):
 *   perder o foco emite 'game-blur' (e libera o task-queue); voltar emite 'game-focus'.
 *   'game-stop' só sai quando o PROCESSO do jogo fecha ou fica fora de foco por mais de ~2 min.
 *
 * Usage:
 *   const throttle = require('./game-throttle');
 *   throttle.start();
 *   throttle.on('game-start', ({ processName, title, pid }) => { ... });
 *   throttle.on('game-blur' | 'game-focus', (game) => { ... });
 *   throttle.on('game-stop',  (game) => { ... });
 */
const windowDetect = require('../capture/window-detect');
const taskQueue = require('./task-queue');
const config = require('../config-store');

/* ---- Jogos conhecidos: nome do processo exato (minúsculo, sem .exe) ---- */

const DEFAULT_GAME_PROCESSES = [
  'league of legends', 'rocketleague',
  'monsterhunterwilds', 'mhwilds', 'valorant', 'valorant-win64-shipping', 'cs2', 'csgo',
  'genshinimpact', 'zenlesszonezero', 'starrail',
  'minecraft', 'minecraft.windows', 'overwatch', 'fortnite', 'fortniteclient-win64-shipping',
  'eldenring', 'darksouls', 'darksoulsii', 'darksoulsiii', 'darksoulsremastered', 'cyberpunk2077',
  'baldursgate3', 'bg3', 'bg3_dx11', 'deadlock', 'project8', 'balatro'
  // 'Stremio', 'steam_overkill' e 'EpicGamesLauncher' saíram: não são jogos (falso positivo)
  // 'leagueclientux' (cliente/lobby do LoL) saiu: só a partida (League of Legends.exe) é jogo. A partida do LoL
  // também é detectada pela Live Client Data API no lol-module, sem depender disto.
];

/* javaw é qualquer programa Java: só conta como jogo com "Minecraft" no título */
const PROCESSO_COM_TITULO = { javaw: /\bminecraft\b/i };

/* Reserva pelo título (palavra inteira) */
const DEFAULT_GAME_TITLES = [
  'League of Legends', 'Rocket League', 'VALORANT', 'Counter-Strike 2', 'Genshin Impact',
  'Zenless Zone Zero', 'Honkai: Star Rail', 'Minecraft', 'Overwatch', 'Fortnite', 'ELDEN RING',
  'Cyberpunk 2077', "Baldur's Gate 3", 'Deadlock', 'Balatro', 'Monster Hunter Wilds'
];

/* Nunca são jogos (navegadores, players, chats, lojas, ferramentas, o próprio Du-Du e partes do Windows).
 * Valem para a reserva pelo título e para a detecção de jogo fora da lista. */
const EXCLUIDOS = new Set([
  'chrome', 'msedge', 'firefox', 'opera', 'opera_gx', 'brave', 'vivaldi', 'arc', 'iexplore',
  'explorer', 'applicationframehost', 'shellexperiencehost', 'startmenuexperiencehost', 'searchhost',
  'searchapp', 'textinputhost', 'lockapp', 'systemsettings', 'taskmgr', 'dwm',
  'discord', 'discordptb', 'discordcanary', 'teams', 'ms-teams', 'zoom', 'slack', 'whatsapp', 'telegram',
  'spotify', 'vlc', 'mpv', 'mpc-hc', 'mpc-hc64', 'mpc-be', 'mpc-be64', 'potplayer', 'potplayermini',
  'potplayermini64', 'wmplayer', 'stremio', 'netflix', 'obs64', 'obs32', 'obs',
  'steam', 'steamwebhelper', 'epicgameslauncher', 'riotclientservices', 'riotclientux', 'battle.net',
  'leagueclient', 'leagueclientux', 'leagueclientuxrender',   // cliente do LoL (a janela se chama "League of Legends")
  'eadesktop', 'ubisoftconnect', 'galaxyclient', 'xboxapp', 'gamebar',
  'code', 'devenv', 'idea64', 'pycharm64', 'rider64', 'sublime_text', 'notepad', 'notepad++',
  'winword', 'excel', 'powerpnt', 'acrord32', 'acrobat', 'photoshop', 'mspaint',
  'electron', 'du-du', 'dudu', 'powershell', 'pwsh', 'cmd', 'windowsterminal', 'conhost'
]);

/* Pastas de jogos instalados (o caminho vem do QueryFullProcessImageName do window-detect) */
const RE_PASTA_JOGO = /[\\/](?:steamapps[\\/]common|epic games|xboxgames|riot games)[\\/]/i;
/* ...mas launchers/ajudantes dessas pastas não são o jogo */
const RE_NAO_JOGO = /launcher|crash|helper|setup|redist|unins|install|updater|eac|battleye|anticheat|vc_redist|dxsetup/i;

const POLL_SEM_JOGO_MS = 5_000;
const POLL_COM_JOGO_MS = 15_000;
const BLUR_MAX_MS = 2 * 60_000;   // fora de foco por mais que isso = sessão encerrada

/** @type {Set<string>} */
let _gameProcs = new Set();
/** @type {Array<{ nome: string, re: RegExp }>} */
let _gameTitles = [];
/** @type {Set<string>} processos marcados com "isso não é um jogo" */
let _naoJogos = new Set();
/* Última janela em primeiro plano que NÃO era o Du-Du: ao digitar "isso é um jogo" na barra,
 * a janela da frente é a barra; o jogo é a janela de antes. */
const PROPRIOS = new Set(['electron', 'du-du', 'dudu']);
let _ultExterna = null;   // { processName, title, exePath, fullscreen, exclusive, pid, t }
let _pollTimer = null;
let _running = false;
const _dbg = { ticks: 0, ultTick: 0, ultErro: '', ultFg: null };   // diagnóstico ("status gamer")
let _currentGame = null;   // { processName, title, pid, exePath, since, blurredSince, fullscreen, exclusive, rect, monitor, origem }
/** @type {Map<string, Set<Function>>} */
const _listeners = new Map();

/* ---- Helpers ---- */

const _proc = (p) => String(p || '').toLowerCase().replace(/\.exe$/, '').trim();
const _escape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function _buildPatterns() {
  const custom = config.get('games.knownProcesses', []) || [];
  _gameProcs = new Set([...DEFAULT_GAME_PROCESSES, ...custom].map(_proc).filter(Boolean));
  const titulos = [...DEFAULT_GAME_TITLES];
  // soProcesso: jogo marcado com "isso é um jogo" — vale só pelo processo (um nome curto como "Ori" no título daria falso positivo)
  for (const cg of config.get('games.customGames', []) || []) if (cg && cg.name && !cg.soProcesso) titulos.push(cg.name);
  // "isso não é um jogo": nunca conta como jogo, por nenhum critério
  _naoJogos = new Set((config.get('games.notGames', []) || []).map(_proc).filter(Boolean));
  // palavra inteira: não pode haver letra/número colado antes ou depois do nome
  _gameTitles = titulos.map((nome) => ({ nome, re: new RegExp('(^|[^\\p{L}\\p{N}])' + _escape(nome) + '($|[^\\p{L}\\p{N}])', 'iu') }));
}

function _emit(event, data) {
  const fns = _listeners.get(event);
  if (fns) for (const fn of fns) try { fn(data); } catch (_) {}
}

/**
 * A janela em foco é um jogo? Devolve a origem da detecção ou null.
 * @returns {'processo'|'titulo'|'pasta-jogo'|'tela-cheia'|null}
 */
function _detecta(fg) {
  const p = _proc(fg.processName);
  if (!p) return null;
  if (_naoJogos.has(p)) return null;
  if (_gameProcs.has(p)) return 'processo';
  if (PROCESSO_COM_TITULO[p]) return PROCESSO_COM_TITULO[p].test(fg.title || '') ? 'processo' : null;
  if (EXCLUIDOS.has(p)) return null;
  if (fg.title && _gameTitles.some((t) => t.re.test(fg.title))) return 'titulo';
  /* Executável dentro de uma pasta de jogos instalados (Steam, Epic, Xbox, Riot) em tela cheia / sem borda */
  if ((fg.fullscreen || fg.exclusive) && RE_PASTA_JOGO.test(String(fg.exePath || '')) && !RE_NAO_JOGO.test(p)) return 'pasta-jogo';
  if (fg.fullscreen) {
    try { if (require('../features/game-launcher').ehExeDeJogo(fg.exePath)) return 'tela-cheia'; } catch (_) {}
  }
  return null;
}

function _mesmoJogo(fg, g) {
  if (!fg || !g) return false;
  if (g.pid && fg.pid) return fg.pid === g.pid;
  return _proc(fg.processName) === _proc(g.processName);
}

function _stopGame() {
  const was = _currentGame;
  _currentGame = null;
  taskQueue.resume();
  _emit('game-stop', was);
}

function _startGame(fg, origem, agora) {
  _currentGame = {
    processName: fg.processName, title: fg.title, pid: fg.pid, exePath: fg.exePath,
    since: agora, blurredSince: 0, origem,
    fullscreen: fg.fullscreen, exclusive: fg.exclusive, rect: fg.rect, monitor: fg.monitor
  };
  taskQueue.pause();
  _emit('game-start', _currentGame);
}

async function _tick() {
  let fg;
  try {
    fg = await windowDetect.getForegroundWindow({ timeoutMs: 6_000 });
  } catch (e) {
    _dbg.ultErro = String((e && e.message) || e);
    return;   // detecção falhou — não muda estado
  }
  const agora = Date.now();
  _dbg.ticks++; _dbg.ultTick = agora; _dbg.ultErro = '';
  _dbg.ultFg = { processName: fg.processName, title: fg.title, origem: _detecta(fg) };
  _lembraExterna(fg, agora);

  if (_currentGame) {
    if (_mesmoJogo(fg, _currentGame)) {
      Object.assign(_currentGame, { title: fg.title || _currentGame.title, fullscreen: fg.fullscreen, exclusive: fg.exclusive, rect: fg.rect, monitor: fg.monitor });
      _currentGame.semJanela = 0;
      if (_currentGame.blurredSince) {
        _currentGame.blurredSince = 0;
        taskQueue.pause();
        _emit('game-focus', _currentGame);
      }
      return;
    }
    // outro jogo em foco: troca de sessão
    const origem = _detecta(fg);
    if (origem) {
      _stopGame();
      _startGame(fg, origem, agora);
      return;
    }
    // fora de foco: pausa, e só encerra se o processo fechou ou passou do limite
    if (!_currentGame.blurredSince) {
      _currentGame.blurredSince = agora;
      taskQueue.resume();
      _emit('game-blur', _currentGame);
    }
    let vivo = await windowDetect.isProcessAlive(_currentGame.pid);
    if (!_currentGame) return;
    /* Processo ainda existe (o Rocket League, por exemplo, continua rodando um tempo depois de fechar a janela)
     * ou não deu para saber: se a janela do jogo sumiu em 2 conferências seguidas, conta como fechado.
     * Antes isso levava até 2 min, e as janelas do Du-Du continuavam no modo jogo (clique atravessando). */
    if (vivo !== false && _currentGame.pid) {
      const jan = await windowDetect.janelasVisiveis({ timeoutMs: 6_000 });
      if (!_currentGame) return;
      if (jan && !jan.some((j) => j.pid === _currentGame.pid)) {
        _currentGame.semJanela = (_currentGame.semJanela || 0) + 1;
        if (_currentGame.semJanela >= 2) vivo = false;
      } else if (jan) _currentGame.semJanela = 0;
    }
    if (vivo === false || agora - _currentGame.blurredSince > BLUR_MAX_MS) _stopGame();
    return;
  }

  const origem = _detecta(fg);
  if (origem) _startGame(fg, origem, agora);
}

function _loop() {
  if (!_running) return;
  _tick().catch(() => {}).finally(() => {
    if (!_running) return;
    // jogo fora de foco: confere a cada ~5 s (para perceber logo que ele fechou)
    _pollTimer = setTimeout(_loop, (_currentGame && !_currentGame.blurredSince) ? POLL_COM_JOGO_MS : POLL_SEM_JOGO_MS);
  });
}

/* ---- Public API ---- */

/**
 * Start polling for game processes.
 * (opts.intervalMs antigo é ignorado: o intervalo agora é ~5 s sem jogo e ~15 s com jogo)
 */
function start() {
  if (_running) return;
  _running = true;
  _buildPatterns();
  _loop();
}

/** Stop polling. */
function stop() {
  _running = false;
  if (_pollTimer) { clearTimeout(_pollTimer); _pollTimer = null; }
  if (_currentGame) _stopGame();
}

/**
 * Subscribe to events.
 * @param {'game-start'|'game-stop'|'game-blur'|'game-focus'} event
 * @param {Function} fn
 * @returns {Function} unsubscribe
 */
function on(event, fn) {
  if (!_listeners.has(event)) _listeners.set(event, new Set());
  _listeners.get(event).add(fn);
  return () => _listeners.get(event).delete(fn);
}

/** @returns {object|null} jogo atual (continua valendo durante o alt-tab; veja blurredSince) */
function currentGame() { return _currentGame; }

/** @returns {boolean} */
function isGameActive() { return _currentGame !== null; }

/** @returns {boolean} jogo em foco agora (sessão ativa e sem alt-tab) */
function isGameFocused() { return !!(_currentGame && !_currentGame.blurredSince); }

/** Estado do polling para o comando "status gamer". */
function status() {
  return { rodando: _running, ticks: _dbg.ticks, ultTick: _dbg.ultTick, ultErro: _dbg.ultErro, ultFg: _dbg.ultFg, procsConhecidos: _gameProcs.size };
}

/** Force a re-check of game patterns from config */
function refreshPatterns() { _buildPatterns(); }

function _lembraExterna(fg, agora) {
  const p = _proc(fg && fg.processName);
  if (!p || PROPRIOS.has(p)) return;
  _ultExterna = { processName: fg.processName, title: fg.title || '', exePath: fg.exePath || '', fullscreen: !!fg.fullscreen, exclusive: !!fg.exclusive, pid: fg.pid || 0, rect: fg.rect || null, monitor: fg.monitor || null, t: agora || Date.now() };
}
/** a última janela de fora (sem o Du-Du) vista pelo poll de 5 s, sem consultar de novo (modo desenho "quieto") */
function ultimaJanela() { return _ultExterna || null; }

/**
 * A janela que a pessoa está usando, ignorando o próprio Du-Du (a barra aberta para digitar o comando).
 * Consulta a janela da frente agora; se for o Du-Du, usa a última janela de fora vista há até `maxIdadeMs`.
 * @param {{ maxIdadeMs?: number }} [opts]
 * @returns {Promise<{ processName, title, exePath, fullscreen, exclusive, pid, t }|null>}
 */
async function janelaDoUsuario(opts = {}) {
  const max = opts.maxIdadeMs || 3 * 60_000;
  try { const fg = await windowDetect.getForegroundWindow({ timeoutMs: 6_000 }); if (fg) _lembraExterna(fg, Date.now()); } catch (_) {}
  if (_ultExterna && Date.now() - _ultExterna.t <= max) return Object.assign({}, _ultExterna);
  return null;
}

/** Processo que nunca é jogo (navegador, Discord, Explorer, lojas, o próprio Du-Du…)? */
function ehExcluido(processName) { const p = _proc(processName); return EXCLUIDOS.has(p) || PROPRIOS.has(p); }

/** Encerra a sessão atual se for deste processo ("isso não é um jogo" com ele aberto). */
function encerrarSe(processName) {
  if (_currentGame && _proc(_currentGame.processName) === _proc(processName)) { _stopGame(); return true; }
  return false;
}

module.exports = { start, stop, on, currentGame, isGameActive, isGameFocused, refreshPatterns, status, _detecta, janelaDoUsuario, ultimaJanela, ehExcluido, encerrarSe };
