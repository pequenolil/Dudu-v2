'use strict';
/**
 * @module companion
 * @description Mascote overlay manager for Du-Du v2.
 *
 * Replaces v1's compSay / openComp / avisaComp / compMostra logic.
 *
 * Responsibilities:
 *   - Open / close the companion BrowserWindow (companheiro.html)
 *   - Send sprite expressions, messages and config to the renderer
 *   - Coordinate visibility during games (opacity=0, brief show slots)
 *   - Expose a clean say(msg, humor, err, ms) API used by other features
 *
 * Public surface:
 *   init(compWin)         — register the BrowserWindow; call after window created
 *   open()                — show the companion overlay
 *   close()               — hide the companion overlay
 *   say(msg, humor, err, ms) — display balloon + expression
 *   setGameMode(on)       — em jogo: mascote visível por cima (cliques atravessam) ou escondido, conforme games.companionInGame
 *   showBriefly(ms)       — make visible for N ms (game-safe flash)
 *   syncChar(charPayload) — push sprite/char info to renderer
 *   syncTheme(themePayload) — push theme to renderer
 *   isOpen()              — boolean
 *   setLayout({side,size})— lado da tela e tamanho do mascote
 *   ativo() / caladoNoJogo() / emJogo() / setAutoNosJogos(on) — companheiro automático nos jogos
 */

const path    = require('path');
const fs      = require('fs');
const { pathToFileURL } = require('url');
const { PUSH, SEND } = require('../../preload/channels');
const config  = require('../config-store');
const state   = require('../state-store');
const paths   = require('../utils/paths');
const assetProtocol = require('../utils/asset-protocol');

/** Monta payload de tema com as chaves que estilos.js / companion/renderer.js esperam. */
function _buildThemePayload() {
  return {
    estilo: state.get('barEstilo') || config.get('appearance.style', 'cmin'),
    cor:    require('./capa-cor').cor() || config.get('appearance.cor',   null),
    cor2:   config.get('appearance.cor2',  null),
    dark:   config.get('appearance.dark',  false),
    alpha:  config.get('appearance.alpha', 0)
  };
}

/* ---- Character sprite helpers (port from v1 main.js) ---- */

const CHAR_EXT = /\.(png|gif|webp|jpg|jpeg)$/i;
const ESTADOS  = ['pensando','ok','erro','feliz','sono','dormindo','surpresa',
                  'confuso','animado','triste','bravo','timido','tímido','orgulhoso',
                  // Du-Du vivo: rostos extras usados nas animações (se faltar, usa o mais parecido ou a base)
                  'sonolento','assustado','rindo','carinho','tonto','concentrado','falando','mudo','pisca'];
const ESTADOS_RE = new RegExp(
  '_(' + ESTADOS.join('|') + ')$', 'i'
);

/** List all characters found in assets/personagens/.
 * @returns {{ [nome: string]: { idle: string, [estado: string]: string } }} */
function _listChars() {
  const out = {};
  let files = [];
  try { files = fs.readdirSync(paths.personagensDir()); } catch (_) { return out; }
  for (const f of files) {
    if (!CHAR_EXT.test(f) || f.startsWith('.')) continue;
    const base = f.replace(CHAR_EXT, '');
    const mt   = ESTADOS_RE.exec(base);
    const nome = (mt ? base.slice(0, base.length - mt[0].length) : base)
                   .trim().toLowerCase();
    if (!nome) continue;
    // map estado: 'dormindo' → 'sono'
    const estado = mt
      ? mt[1].toLowerCase().replace('í', 'i').replace('dormindo', 'sono')
      : 'idle';
    const url = assetProtocol.url('personagens', f);   // dudu-asset:// (as janelas não usam mais file://)
    (out[nome] = out[nome] || {})[estado] = url;
  }
  // discard characters without an idle sprite
  for (const k of Object.keys(out)) {
    if (!out[k].idle) delete out[k];
  }
  const c3 = char3d();
  if (c3) out.dudu3d = c3.imgs;
  return out;
}

/* ---- Du-Du 3D (personagens/3d): um .glb por roupa + figurinhas tiradas do próprio modelo para a barra ----
 *   3d/dudu_<roupa>.glb            mascote (o companheiro desenha em WebGL: renderer/companion/dudu3d.js)
 *   3d/sprites/<roupa>/<estado>.webp  rostos da barra (e reserva do mascote se o WebGL falhar)
 * A roupa fica em appearance.roupa3d. */
const ROUPAS_3D = ['marinheiro', 'beisebol', 'praia', 'praia_camisa', 'tenista'];
const NOMES_ROUPA = { marinheiro: 'Marinheiro', beisebol: 'Beisebol', praia: 'Praia', praia_camisa: 'Praia com camisa', tenista: 'Tenista (com raquete)' };
const _dir3d = () => path.join(paths.personagensDir(), '3d');
function roupas3d() {
  try { return ROUPAS_3D.filter((r) => fs.existsSync(path.join(_dir3d(), 'dudu_' + r + '.glb'))); } catch (_) { return []; }
}
function char3d() {
  const rs = roupas3d();
  if (!rs.length) return null;
  let r = String(config.get('appearance.roupa3d', 'marinheiro'));
  if (!rs.includes(r)) r = rs[0];
  const imgs = {};
  try {
    for (const f of fs.readdirSync(path.join(_dir3d(), 'sprites', r))) {
      const m = /^([a-z_]+)\.webp$/i.exec(f);
      if (m) imgs[m[1].toLowerCase()] = assetProtocol.url('personagens', '3d/sprites/' + r + '/' + f);
    }
  } catch (_) {}
  if (!imgs.idle) return null;
  const imgsCabeca = {};   // só a cabeça, para a barra (sprites/<roupa>/cabeca)
  try {
    for (const f of fs.readdirSync(path.join(_dir3d(), 'sprites', r, 'cabeca'))) {
      const m = /^([a-z_]+)\.webp$/i.exec(f);
      if (m) imgsCabeca[m[1].toLowerCase()] = assetProtocol.url('personagens', '3d/sprites/' + r + '/cabeca/' + f);
    }
  } catch (_) {}
  return { imgs, imgsCabeca, modelo: assetProtocol.url('personagens', '3d/dudu_' + r + '.glb'), roupa: r, roupas: rs };
}

/* ---- Guarda-roupa do Du-Du 3D (27/12, no espírito de um editor de avatar): o que a janela mostra e as trocas ---- */
const EXPRESSOES = ['idle', 'feliz', 'animado', 'rindo', 'ok', 'carinho', 'timido', 'surpresa', 'pensando', 'concentrado', 'confuso', 'entediado', 'sonolento', 'sono', 'triste', 'bravo', 'assustado', 'tonto', 'erro'];
function guardaRoupa() {
  const rs = roupas3d();
  const atual0 = String(config.get('appearance.roupa3d', 'marinheiro')), atual = rs.includes(atual0) ? atual0 : (rs[0] || '');
  return {
    roupas: rs.map((r) => ({ id: r, nome: NOMES_ROUPA[r] || r, modelo: assetProtocol.url('personagens', '3d/dudu_' + r + '.glb'), foto: assetProtocol.url('personagens', '3d/sprites/' + r + '/feliz.webp') })),
    atual,
    expressoes: EXPRESSOES.map((e) => ({ id: e, foto: atual ? assetProtocol.url('personagens', '3d/sprites/' + atual + '/' + e + '.webp') : '' })),
    tamanho: state.get('compSize', 'm'), lado: state.get('compSide', 'right'),
    personagem: String(state.get('personagem') || config.get('appearance.character', 'aleatorio')).toLowerCase()
  };
}
/** Veste o Du-Du 3D com a roupa (e passa a usar o Du-Du 3D, se outro personagem estava na tela). */
function vestir(r, windows) {
  if (!roupas3d().includes(r)) return { ok: false, msg: 'Essa roupa não existe.' };
  config.set('appearance.roupa3d', r);
  state.set('personagem', 'dudu3d'); config.set('appearance.character', 'dudu3d');
  try { syncChar(); if (windows) pushCharToCommand(windows); } catch (e) { require('../utils/aviso-erro').avisa('companion:vestir', e); }
  return { ok: true, msg: 'Du-Du vestido de ' + (NOMES_ROUPA[r] || r).toLowerCase() + '.' };
}

let _lastChar = null;
let _nomeAtual = '';   // personagem mostrado agora (o 3D anda mais devagar: velAndar)

/** Pick a character according to the config setting. */
function _pickChar(all, names, mode) {
  if (all[mode]) return mode;
  names = names.filter((n) => n !== 'dudu3d');   // o Du-Du 3D vem desligado: só aparece se for escolhido pelo nome (nunca no sorteio)
  let pool = [];
  if (/[*,]/.test(mode)) {
    const pats = mode.split(',').map(s => s.trim()).filter(Boolean);
    pool = names.filter(n =>
      pats.some(p => p.endsWith('*') ? n.startsWith(p.slice(0, -1)) : n === p)
    );
  }
  if (!pool.length) pool = names;
  const opts = pool.length > 1 ? pool.filter(n => n !== _lastChar) : pool;
  return (_lastChar = opts[Math.floor(Math.random() * opts.length)]);
}

/** Build the char payload to push to the renderer (matches v1 charPayload). */
function _charPayload() {
  const all   = _listChars();
  const names = Object.keys(all);
  const mode  = String(
    state.get('personagem') || config.get('appearance.character', 'aleatorio')
  ).toLowerCase();
  if (!names.length || mode === 'nenhum') return null;
  const nome = _pickChar(all, names, mode);
  const cw   = config.get('appearance.characterSize', 120);
  const w    = (cw >= 60 && cw <= 260) ? cw : 120;
  _nomeAtual = nome;
  if (nome === 'dudu3d') {
    const c3 = char3d();
    if (c3) return { nome, imgs: c3.imgs, width: w, dx: 0, modelo: c3.modelo, roupa: c3.roupa };
  }
  return { nome, imgs: all[nome], width: w, dx: 0 };
}

/** @type {Electron.BrowserWindow|null} */
let _win = null;
let _gameMode = false;
let _showTimer = null;
let _keepTimer = null;   // reaplica o topo a cada 700 ms enquanto há jogo ativo

/* ---- Internal helpers ---- */

function _safe(fn) {
  try { if (_win && !_win.isDestroyed()) fn(_win); } catch (_) {}
}

function _send(channel, payload) {
  _safe(w => w.webContents.send(channel, payload));
}

/* ---- Public API ---- */

/**
 * Register the companion BrowserWindow.
 * Must be called after the window is created (from windows.js or index.js).
 * @param {Electron.BrowserWindow} win
 */
function init(win) { 
  _win = win; 
  console.log("[companion] init() chamado");
  _ligaOlhar();
  { const tv = setTimeout(() => { try { require('./companion-vivo').vigiar(); } catch (_) {} }, 8000); if (tv.unref) tv.unref(); }   // abriu em cima de uma janela (posição salva): confere se ela ainda está lá

  if (!win || win.isDestroyed()) return;
  try { require('../game/game-overlay').register('companion', win, { visivelEmJogo: true }); } catch (_) {}   // janela criada sob demanda também

  const pushInicial = () => {
    if (_win !== win) return;   // janela trocada (recriada) nesse meio-tempo
    // Restore saved position
    const pos = state.get('compPos');
    if (pos && typeof pos.x === 'number') {
      _safe(w => w.setPosition(Math.round(pos.x), Math.round(pos.y)));
      garantirVisivel();   // salvo fora da tela (monitor desligado, versão antiga que deixava sumir): volta para o canto
    }
    // Push initial config (layout: side, cw, free, lite)
    _send(PUSH.COMP_CFG, _buildCfg());
    // Push character sprites so the renderer can display the mascot
    _send(PUSH.COMP_CHAR, _charPayload());
    // Push saved theme so companion renders with the correct style on startup
    _send(PUSH.COMP_THEME, _buildThemePayload());
  };

  // Recarregou (ou ainda vai carregar): empurra de novo.
  win.webContents.on('did-finish-load', () => { console.log('[companion] did-finish-load acionado'); pushInicial(); });
  // A janela é criada no createAll() e o init() só roda depois de alguns awaits do boot: se a página
  // já terminou de carregar, o 'did-finish-load' acima nunca dispararia e o mascote ficaria invisível
  // (o <img> continua com o GIF transparente de 1 px). Mesmo problema que o index.js já trata na barra.
  if (!win.webContents.isLoading()) setTimeout(pushInicial, 50);
}

/* Tamanhos do Du-Du antigo ("companheiro pequeno/médio/grande"). */
const COMP_PX = { p: 92, m: 122, g: 160 };
const _side = () => (state.get('compSide', 'right') === 'left' ? 'left' : 'right');
const _cw = () => COMP_PX[state.get('compSize', '')] || config.get('appearance.characterSize', 120);

function _buildCfg() {
  return {
    side:  _side(),           // padrão: personagem aparece na borda direita da tela
    free:  !!(state.get('compPos') && typeof state.get('compPos').x === 'number'),   // arrastado pelo usuário: fica livre onde soltou (sem "espiar" pela borda)
    lite:  false,             // modo leve (sem animação idle contínua) desligado por padrão
    cw:    _cw(),
    // companionInGame: true por padrão (mascote visível por cima do jogo)
    companionInGame: config.get('games.companionInGame', true),
    volume: config.get('tts.volume', 1.0)
  };
}

/* ---- Companheiro automático nos jogos ----
 * Ao abrir um jogo, o modo companheiro liga sozinho SÓ durante aquele jogo (_autoOn, não vai para o
 * config): ao fechar o jogo volta ao que era. "desligar modo companheiro" durante o jogo esconde o
 * mascote E cala os comentários de jogo até o jogo fechar (_caladoJogo). No próximo jogo ele volta.
 * games.companionAutoOnGame = false ("companheiro nos jogos desligar") desliga o automático. */
let _autoOn = false;
let _caladoJogo = false;

/** true se o modo companheiro está ligado (pelo usuário ou automático no jogo). Guarda única para qualquer show. */
function _ativo() {
  return config.get('compOn', false) === true || _autoOn;
}

const _autoNosJogos = () =>
  config.get('games.companionAutoOnGame', true) !== false && config.get('games.companionInGame', true) !== false;

/**
 * Liga o modo companheiro e mostra o mascote.
 * open() É o ato de ligar: antes ele saía logo no começo quando compOn era false, e como só ele
 * gravava compOn = true, "modo companheiro" (barra, voz e bandeja) nunca conseguia ligar.
 * A trava de compOn continua em say()/showBriefly()/openChat(), que não devem ligar nada sozinhos.
 */
function open() {
  // janela fechada/destruída: recria e registra (antes só a bandeja fazia isso; o comando falhava calado)
  if (!_win || _win.isDestroyed()) {
    try { init(require('../windows').ensureCompanion()); } catch (e) { console.error('[companion] recriar janela:', e && e.message); }
  }
  if (!_win || _win.isDestroyed()) return;
  state.set('compOn', true);
  config.set('compOn', true);
  _caladoJogo = false;   // religou no meio do jogo: volta a comentar
  if (_gameMode) { _aplicaJogo(); return; }   // em jogo: segue a regra de games.companionInGame
  _safe(w => {
    if (!w.isVisible()) w.showInactive();   // sem roubar o foco (como o compMostra original)
    w.setOpacity(1);
  });
}

/**
 * "companheiro esquerdo/direito" e "companheiro pequeno/médio/grande" (o parser já existia, faltava a ação).
 * @param {{ side?: 'left'|'right', size?: 'p'|'m'|'g' }} p
 * @returns {string} mensagem para a barra
 */
function setLayout(p = {}) {
  let msg = '';
  if (p.side) {
    const left = p.side === 'left';
    state.set('compSide', left ? 'left' : 'right');
    state.set('compPos', null);   // volta a ficar preso à borda escolhida
    _safe(w => {
      const { screen } = require('electron');
      const wa = screen.getPrimaryDisplay().workArea, [W, H] = w.getSize();
      w.setPosition(left ? wa.x : wa.x + wa.width - W, wa.y + wa.height - H - 30);
    });
    msg = 'Fiquei no lado ' + (left ? 'esquerdo' : 'direito') + ' da tela.';
  }
  if (p.size) {
    const k = COMP_PX[p.size] ? p.size : 'm';
    state.set('compSize', k);
    msg = 'Tamanho ' + ({ p: 'pequeno', m: 'médio', g: 'grande' })[k] + '.';
  }
  _send(PUSH.COMP_CFG, _buildCfg());
  _send(PUSH.COMP_CHAR, _charPayload());
  return msg || 'Pronto.';
}

/**
 * Desliga o modo companheiro e esconde o mascote.
 * Durante um jogo também cala os comentários de jogo até ele fechar.
 * @returns {{ emJogo: boolean }}
 */
function close() {
  if (_keepTimer) { clearInterval(_keepTimer); _keepTimer = null; }
  if (_showTimer) { clearTimeout(_showTimer); _showTimer = null; }
  _safe(w => {
    w.setOpacity(0);
    w.hide();
  });
  state.set('compOn', false);
  config.set('compOn', false);
  _autoOn = false;
  if (_gameMode) _caladoJogo = true;
  return { emJogo: _gameMode };
}

/**
 * Display a balloon message with an expression.
 * @param {string} msg        — message text (may be empty to only change expression)
 * @param {string} [humor]    — expression key: 'ok'|'erro'|'pensando'|'feliz'|'sono'|
 *                              'animado'|'triste'|'bravo'|'timido'|'orgulhoso'|
 *                              'surpresa'|'confuso'|null
 * @param {boolean} [err]     — true → use error expression
 * @param {number}  [ms]      — auto-hide balloon after ms (0 = no auto-hide)
 */
function say(msg, humor, err, ms) {
  // ✓ Com compOn desligado, nada é mostrado: a resposta fica só na barra (#bubble)
  if (!_ativo()) return;
  /* "companheiro nos jogos" desligado vale só EM JOGO (antes calava o mascote sempre: com essa opção desligada, a
   * voz falava mas o mascote e o balão não apareciam — o mesmo bug do Ctrl+Alt+L) */
  if (_gameMode && !config.get('games.companionInGame', true)) return;
  if (_gameMode) {
    // In game mode: flash visible for the duration of the speech, minimum 1.5 s
    const dur = Math.max(ms || 0, 1500);
    showBriefly(dur);
  } else {
    open();
  }
  _send(PUSH.COMP_SAY, { text: msg, humor: humor || (err ? 'erro' : null), err: !!err, ms: ms || 0 });
}

/**
 * Set game mode: dims overlay to opacity 0 to avoid micro-stutter.
 * While in game mode, say() uses showBriefly() to flash the overlay.
 * @param {boolean} on
 */
function setGameMode(on) {
  const antes = _gameMode;
  _gameMode = !!on;
  if (on && !antes) {
    // jogo começou: liga o companheiro só para este jogo (se o usuário não o deixou ligado de vez)
    _caladoJogo = false;
    /* a janela só existe se foi usada (economia de RAM): o jogo abriu e o companheiro aparece sozinho → cria agora */
    if (!_ativo() && _autoNosJogos() && (!_win || _win.isDestroyed())) {
      try { init(require('../windows').ensureCompanion()); } catch (e) { console.error('[companion] criar no jogo:', e && e.message); }
    }
    if (!_ativo() && _autoNosJogos() && _win && !_win.isDestroyed()) {
      _autoOn = true;
      console.log('[companion] jogo aberto: modo companheiro ligado automaticamente');
    }
  } else if (!on && antes) {
    // jogo fechou: desfaz o automático e libera a fala
    _caladoJogo = false;
    if (_autoOn) {
      _autoOn = false;
      if (!_ativo()) {
        if (_keepTimer) { clearInterval(_keepTimer); _keepTimer = null; }
        _safe(w => { w.setOpacity(0); w.hide(); });
        return;
      }
    }
  }
  _aplicaJogo();
}

/** Aplica a visibilidade de acordo com _gameMode e o modo companheiro. */
function _aplicaJogo() {
  const on = _gameMode;
  if (_keepTimer) { clearInterval(_keepTimer); _keepTimer = null; }
  if (on) {
    if (_visivelEmJogo() && _exclusivo()) {
      _safe(w => w.setOpacity(0));
      _avisaExclusivo();
      _keepTimer = setInterval(() => { if (_gameMode && !_exclusivo()) _aplicaJogo(); }, 5000);   // trocou para sem borda: volta a aparecer
      if (_keepTimer.unref) _keepTimer.unref();
    } else if (_visivelEmJogo()) {
      /* Mascote VISÍVEL por cima do jogo: clique atravessa (Ctrl clica: veja comp:hit) e o topo é reaplicado. */
      _safe(w => {
        w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        if (!w.isVisible()) w.showInactive();
        w.setOpacity(1);
        w.setIgnoreMouseEvents(true, { forward: true });
      });
      _topoJogo();
      /* reafirma o topo a cada 3 s (antes 700 ms: cada reafirmação faz o Windows recompor a tela do jogo) */
      _keepTimer = setInterval(() => { if (!_gameMode) return; if (_exclusivo()) { _aplicaJogo(); return; } _topoJogo(); }, 3000);
      if (_keepTimer.unref) _keepTimer.unref();
    } else {
      _safe(w => w.setOpacity(0));   // companheiro desligado ou "em jogo" desativado: some, como antes
    }
  } else {
    if (state.get('compOn', false)) {
      _safe(w => w.setOpacity(1));
    }
  }
}

/* Jogo em TELA CHEIA EXCLUSIVA (ex.: Rocket League em "Tela cheia"): qualquer janela por cima faz o Windows
 * tirar o jogo do modo exclusivo e devolver — ~1 s de tela travada e teclado/mouse sem resposta.
 * Nesses jogos o mascote não aparece (a voz continua) e o Du-Du avisa uma vez para usar "sem borda". */
function _exclusivo() {
  try { const g = require('../scheduler/game-throttle').currentGame(); return !!(g && g.exclusive); } catch (_) { return false; }
}
function _avisaExclusivo() {
  try {
    const g = require('../scheduler/game-throttle').currentGame();
    require('../game/game-overlay').avisaTelaCheiaExclusiva((g && (g.id || g.processName)) || 'jogo', g && (g.name || g.title), 'exclusiva');
  } catch (_) {}
}
const _visivel = (w) => w.isVisible() && w.getOpacity() > 0;

/** O mascote deve ficar visível durante o jogo? (compOn ligado e games.companionInGame ≠ false) */
function _visivelEmJogo() {
  return _ativo() && config.get('games.companionInGame', true) !== false;
}

/** Acima de jogos Borderless/tela cheia (nível 1 acima do screen-saver) sem roubar o foco. */
function _topoJogo() {
  _safe(w => {
    if (!_visivel(w)) return;   // escondido: não mexe na ordem das janelas
    w.setAlwaysOnTop(true, 'screen-saver', 1);
    try { w.moveTop(); } catch (_) {}
  });
}

/**
 * Make the companion briefly visible (safe during games).
 * Cancels any previous brief-show timer.
 * @param {number} [ms=3000]
 */
function showBriefly(ms = 3000) {
  // ✓ Não exibe o companheiro se o modo companheiro (compOn) estiver desativado
  if (!_ativo()) return;
  if (_gameMode && !config.get('games.companionInGame', true)) return;   // "companheiro nos jogos" desligado vale só em jogo
  if (_showTimer) { clearTimeout(_showTimer); _showTimer = null; }
  if (_gameMode && _exclusivo()) { _avisaExclusivo(); return; }   // tela cheia exclusiva: só a voz (veja _exclusivo)
  let jaVisivel = false; _safe(w => { jaVisivel = _visivel(w); });
  if (!jaVisivel) _safe(w => {
    // acima de jogos em tela cheia / sem borda (League of Legends.exe etc.), sem roubar o foco
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    if (!w.isVisible()) w.showInactive();
    w.setOpacity(1);
    let passa = false; try { passa = require('../game/game-overlay').cliquePassaDireto(); } catch (_) {}
    if (passa) w.setIgnoreMouseEvents(true, { forward: true }); else w.setIgnoreMouseEvents(false);   // sessão gamer: clique vai para o jogo (Ctrl clica)
    try { w.moveTop(); } catch (_) {}
  });
  _showTimer = setTimeout(() => {
    _showTimer = null;
    if (_gameMode && !_visivelEmJogo()) {   // visível em jogo: não some depois da fala
      _safe(w => { w.setOpacity(0); w.setIgnoreMouseEvents(true, { forward: true }); });
    }
  }, ms);
}

/**
 * Push sprite / character info to the companion renderer.
 * When called without arguments, re-builds the payload from config.
 * @param {{ nome: string, imgs: object, width: number, dx: number } | undefined} [payload]
 */
/* Du-Du 3D segue o mouse com o olho: a janela do mascote não recebe o mouse fora dela (o clique passa direto),
 * então o main lê a posição do cursor 10x por segundo e manda para o renderer (só quando mudou, só com o 3D
 * na tela e fora de jogo). Custa uma leitura de cursor; nada de gancho de mouse no sistema. */
let _olharT = null, _olharUlt = '';
function _ligaOlhar() {
  if (_olharT) return;
  _olharT = setInterval(() => {
    try {
      if (_nomeAtual !== 'dudu3d' || _gameMode || !_win || _win.isDestroyed() || !_win.isVisible()) return;
      const { screen } = require('electron');
      const p = screen.getCursorScreenPoint(), b = _win.getBounds();
      const x = p.x - b.x, y = p.y - b.y, k = x + ',' + y;
      if (k === _olharUlt) return;
      _olharUlt = k;
      _win.webContents.send('comp:mouse', { x, y });
    } catch (_) {}
  }, 100);
  if (_olharT.unref) _olharT.unref();
}

/* passo do mascote andando, em px a cada 16 ms. O Du-Du 3D anda no lugar: a janela anda a ~0,42 unidade/s
 * (1 unidade = largura do boneco / 1,5) para o pé não escorregar. Os desenhos 2D continuam no 1,3 de sempre. */
function velAndar() {
  if (_nomeAtual !== 'dudu3d') return 1.3;
  return Math.max(0.3, (_cw() / 1.5) * 0.42 / 62.5);
}

function syncChar(payload) {
  _send(PUSH.COMP_CHAR, payload !== undefined ? payload : _charPayload());
}

/**
 * Push current character to companion (convenience wrapper).
 * Call after changing appearance.character in config.
 */
function pushChar() {
  syncChar();
}

/**
 * Push character sprites to the command bar window (cmd:char).
 * The command bar renders the character in the "stage" / "peek" area.
 * @param {{ broadcast: Function, getCommand: Function }} windows
 */
function pushCharToCommand(windows) {
  try {
    /* a barra mostra o personagem também no modo companheiro (ela abre no lugar de sempre, longe do mascote).
     * Du-Du 3D: na barra vai só a cabeça (como o desenho de sempre do Du-Du); o mascote é que tem o corpo. */
    let payload = _charPayload();
    if (payload && payload.nome === 'dudu3d') {
      const c3 = char3d();
      if (c3 && c3.imgsCabeca.idle) payload = { nome: payload.nome, imgs: c3.imgsCabeca, width: payload.width, dx: 0, roupa: c3.roupa };
    }
    const cmd = windows.getCommand();
    if (cmd && !cmd.isDestroyed()) {
      cmd.webContents.send(PUSH.CMD_CHAR, payload);
    }
  } catch (_) {}
}

/**
 * Push theme info to the companion renderer.
 * @param {{ estilo: string, cor: string, cor2: string, dark: boolean }} payload
 */
function syncTheme(payload) {
  _send(PUSH.COMP_THEME, payload);
}

/** @returns {boolean} */
function isOpen() {
  if (!_win || _win.isDestroyed()) return false;
  return _win.isVisible() && _win.getOpacity() > 0;
}

/**
 * Save companion window position to state (call on 'comp:drop' IPC event).
 * @param {{ x: number, y: number }} pos
 */
function savePosition(pos) {
  state.set('compPos', pos);
}

/* Soltou o mascote depois de arrastar: guarda a posição, escolhe o lado do balão pela metade da tela
 * onde ele ficou e libera o "modo livre" (sem espiar pela borda). Corrige se ele sumiu para fora da tela. */
/* O boneco fica num canto da janela (420×460): à direita com o balão do lado "right", à esquerda com "left".
 * Antes o lado era escolhido pelo meio da JANELA e a janela não mudava de lugar: perto da borda direita com o boneco
 * à esquerda, o lado virava "right" e o boneco ia para a parte da janela fora da tela (sumia; com ele sumia o chat,
 * que é o que o atalho abre no modo companheiro). Agora o lado sai do meio do BONECO, e a janela anda para o boneco
 * ficar exatamente onde estava, sempre inteiro dentro da tela. */
function _bonecoX(x, W, lado) { return lado === 'left' ? x : x + W - _cw(); }
/** Onde o boneco está na tela ({x, y = topo da cabeça, w, h}), para a barra abrir colada nele. */
function caixaBoneco() {
  let cx = null;
  _safe(w => {
    if (!w.isVisible()) return;
    const [x, y] = w.getPosition(); const [W, H] = w.getSize(); const cw = _cw();
    const h = Math.round(cw * (_nomeAtual === 'dudu3d' ? 1.13 : 1.25));
    cx = { x: _bonecoX(x, W, _side()), y: y + H - h, w: cw, h };
  });
  return cx;
}
function aoSoltar() {
  _safe(w => {
    const { screen } = require('electron');
    const [x0, y0] = w.getPosition(); const [W, H] = w.getSize(); const cw = _cw();
    let bx = _bonecoX(x0, W, _side());
    const d = screen.getDisplayNearestPoint({ x: Math.round(bx + cw / 2), y: Math.round(y0 + H - cw / 2) }).workArea;
    bx = Math.min(Math.max(bx, d.x), d.x + d.width - cw);   // boneco inteiro na tela
    const lado = bx + cw / 2 < d.x + d.width / 2 ? 'left' : 'right';
    const x = lado === 'left' ? bx : bx - (W - cw);
    const minY = d.y - H + Math.round(cw * 1.3), maxY = d.y + d.height - H;   // cabeça e pés dentro da tela
    const y = Math.min(Math.max(y0, minY), maxY);
    w.setPosition(Math.round(x), Math.round(y));
    state.set('compSide', lado);
    state.set('compPos', { x: Math.round(x), y: Math.round(y) });
  });
  _send(PUSH.COMP_CFG, _buildCfg());
}
/** O boneco está visível em algum monitor? Se não (sumiu), volta para o canto de baixo à direita. */
function garantirVisivel() {
  let voltou = false;
  _safe(w => {
    const { screen } = require('electron');
    const [x, y] = w.getPosition(); const [W, H] = w.getSize(); const cw = _cw();
    const bx = _bonecoX(x, W, _side()), by = y + H - cw;
    const ve = screen.getAllDisplays().some((dp) => { const a = dp.workArea; return bx + cw * 0.6 > a.x && bx + cw * 0.4 < a.x + a.width && by + cw * 0.6 > a.y && by + cw * 0.4 < a.y + a.height; });
    if (ve) return;
    const a = screen.getPrimaryDisplay().workArea;
    state.set('compSide', 'right'); state.set('compPos', null);
    w.setPosition(a.x + a.width - W, a.y + a.height - H - 30);
    voltou = true;
  });
  if (voltou) { console.log('[companion] o boneco estava fora da tela: voltou para o canto'); _send(PUSH.COMP_CFG, _buildCfg()); }
  return voltou;
}

/**
 * Open chat mode in companion (renderer shows chat input).
 */
/** Abre o chat do mascote. @returns {boolean} false se não deu para abrir (aí quem chamou abre a barra normal) */
function openChat() {
  // ✓ Não exibe o companheiro se o modo companheiro (compOn) estiver desativado
  if (!_ativo()) return false;
  // "companheiro nos jogos" desligado só vale DENTRO do jogo (antes valia sempre: o atalho não abria nada fora do jogo)
  if (_gameMode && !config.get('games.companionInGame', true)) return false;
  if (_gameMode) showBriefly(15000);   // em jogo o companheiro fica escondido: mostra por cima do jogo para o chat
  else open();
  if (!_win || _win.isDestroyed()) return false;
  _send(PUSH.COMP_CHAT, null);
  return true;
}

/** O companheiro está ligado agora (pelo usuário ou automático no jogo)? */
function ativo() { return _ativo(); }

/** O usuário desligou o companheiro durante o jogo atual: comentários de jogo ficam calados até ele fechar. */
function caladoNoJogo() { return _gameMode && _caladoJogo; }

/** Há um jogo aberto agora (do ponto de vista do companheiro)? */
function emJogo() { return _gameMode; }

/**
 * "companheiro nos jogos ligar/desligar": liga/desliga o companheiro automático ao abrir um jogo.
 * @param {boolean} on
 */
function setAutoNosJogos(on) {
  config.set('games.companionAutoOnGame', !!on);
  if (!on && _autoOn) {   // desligou com um jogo aberto: tira o automático já
    _autoOn = false;
    if (!_ativo()) { if (_keepTimer) { clearInterval(_keepTimer); _keepTimer = null; } _safe(w => { w.setOpacity(0); w.hide(); }); }
  } else if (on && _gameMode && !_ativo() && !_caladoJogo && _win && !_win.isDestroyed()) {
    _autoOn = true; _aplicaJogo();
  }
}

module.exports = {
  init,
  ativo,
  caladoNoJogo,
  emJogo,
  setAutoNosJogos,
  open,
  close,
  say,
  setGameMode,
  showBriefly,
  syncChar,
  pushChar,
  pushCharToCommand,
  caixaBoneco,
  velAndar,
  roupas3d,
  NOMES_ROUPA,
  syncTheme,
  savePosition,
  aoSoltar,
  garantirVisivel,
  cw: _cw,
  openChat,
  isOpen,
  setLayout,
  guardaRoupa,
  vestir
};


