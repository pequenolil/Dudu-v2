'use strict';
const { avisa: _avisaErro } = require('./utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log (bloco 2, 27/12)
/**
 * @module windows
 * @description BrowserWindow factory + manager for Du-Du v2.
 *
 * Windows: command, companion (transparent + alwaysOnTop 'screen-saver'),
 *          settings, onboarding.
 */
const path = require('path');
const { BrowserWindow, screen, nativeTheme } = require('electron');
const paths = require('./utils/paths');
const state = require('./state-store');
const config = require('./config-store');

let _command = null;
let _companion = null;
let _settings = null;
let _onboarding = null;

let _aparencia = null;
let _shortcut = null;
let _comandos = null;
let _config = null;
let _diario = null;
let _folga = null;
let _mixer = null;
let _modos = null;
let _tarefas = null;
let _texto = null;   // janela Texto (texto da tela, traduzir, corrigir inglês)
let _correcoes = null;   // aba "Correções de inglês" (modo inglês)
let _gatilhos = null;   // janela Gatilhos ("quando eu abrir X, faça Y")
let _spotifyWin = null;
let _notes = null;
let _leitor = null;
let _reiniciar = null;
let _fab = null;
let _player = null;
let _tokens = null;
let _tutorial = null;
const _timers = new Map();

/* Estado da barra de comando: decide se ela pode sumir sozinha (blur). */
let _cmdPinned = false;    // fixada pelo usuário (não some sozinha)
let _cmdRunning = false;   // executando um comando
let _cmdTour = false;      // tour rodando
let _cmdTyping = false;   // há texto digitado na barra: não some sozinha
let _cmdTalk = false;      // Du-Du falando (a barra mostra só o balão)
let _onChange = null;      // callback: algo de estado (companheiro etc.) mudou → atualizar o Tray
let _playerP = null;       // promessa da janela do player já carregada

const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');
/* Leitor de mangá: preload próprio (só leitorApi, sem a API da barra). */
const LEITOR_PRELOAD = path.join(__dirname, '..', 'preload', 'leitor-preload.js');

/* Console das janelas no log. Níveis do Electron: 0 verbose, 1 info, 2 warning, 3 error.
 * Antes "warning" era gravado como ERROR (e info como WARN): o aviso de API antiga do Chromium
 * ("ScriptProcessorNode is deprecated", da escuta por "Dudu") enchia os relatórios de bug como se fosse erro. */
function _logRenderer(nome, level, msg, line, src) {
  if (level >= 3) console.error(`[renderer:${nome} L${line}] ${msg}  (${src})`);
  else if (level === 2 && !/is deprecated/i.test(String(msg))) console.warn(`[renderer:${nome} L${line}] ${msg}  (${src})`);
}

/* O visual salvo vai junto com a abertura da página (?look=...), para ela já nascer no estilo certo — senão aparecia o
 * padrão (Cyber Mínimo) por um instante, com o som dele, até chegar o cmd:theme. */
function _lookInicial() {
  try {
    const l = require('./utils/bar-look').buildLook(state.get('barEstilo', undefined));
    return { query: { look: JSON.stringify({ estilo: l.estilo, cor: l.cor, cor2: l.cor2, dark: l.dark, alpha: l.alpha }) } };
  } catch (_) { return undefined; }
}

/* ---- Factories ---- */

function _createCommand() {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({
    width: 580, height: 86,
    x: Math.round(x + (width - 580) / 2), y: Math.round(y + height * 0.22),
    transparent: true, frame: false, resizable: false,
    maximizable: false, minimizable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false,
    // ✓ Pré-aquece a janela (GPU/fontes/CSS rasterizados) antes do primeiro atalho: elimina o leve engasgo
    paintWhenInitiallyHidden: true,
    webPreferences: {
      preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false,
      backgroundThrottling: false   // a escuta por "Dudu" continua captando o microfone com a barra escondida
      // webSecurity fica no padrão (ligado): sprites vêm por dudu-asset:// e os sons da barra por Data URL
    }
  });
  win.setMenu(null);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(paths.rendererHtml('command', 'index.html'), _lookInicial())
    .catch(e => console.error('[windows] command/index.html:', e.message));
  win.webContents.on('console-message', (_e, level, msg, line, src) => _logRenderer('command', level, msg, line, src));
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error(`[windows] command did-fail-load: ${code} ${desc} — ${url}`);
  });
  // some sozinha ao perder o foco, a menos que esteja fixada, executando comando, no tour ou falando
  win.on('blur', () => {
    if (!win.isDestroyed() && !_cmdPinned && !_cmdRunning && !_cmdTour && !_cmdTalk && !_cmdTyping) {
      win.hide();
    }
  });
  win.on('closed', () => { _command = null; try { _escondeEng(); } catch (e) { _avisaErro('windows:106', e); } });
  /* coluna de programas junto com a barra */
  win.on('show', () => { try { _mostraDock(); } catch (e) { _avisaErro('windows:108', e); } });
  win.on('hide', () => { try { _escondeDock(); } catch (e) { _avisaErro('windows:109', e); } });
  win.on('move', () => { try { _posDock(); } catch (e) { _avisaErro('windows:110', e); } });
  try { require('./features/vidro-barra').liga(win); } catch (e) { _avisaErro('windows:111', e); }   // estilo Vidro Líquido: foto da tela atrás da barra
  return win;
}

/* ---- Coluna de programas ao lado da barra (como a coluna de poções e botas da loja do LoL) ----
 * Uma janelinha estreita colada no lado esquerdo da barra, com Galeria, Spotify, YT Music, Leitor, Diário, Lembrete e Mural.
 * Abre e fecha junto com a barra e acompanha quando ela é arrastada. Não pega o foco: clicar nela não faz a barra
 * sumir antes de abrir o programa. Criada só na primeira vez que a barra abre (cada janela é um processo).
 * Desliga com config barra.dock = false. */
let _dock = null;
const DOCK_W = 56, DOCK_M = 14, DOCK_GAP = 6;
const DOCK_PROG = { galeria: () => openGaleria(), spotify: () => openSpotify(), ytmusic: () => openYtmMini(), leitor: () => openLeitor(), diario: () => openDiario(), lembrete: () => openNotes(),
  mural: () => { try { require('./features/mural').abrir(); } catch (e) { require('./utils/aviso-erro').avisa('windows:dock-mural', e); } },
  animatrix: () => require('./features/quadros-video').abrirAnimatrixApp() };   // só aparece se o Animatrix estiver no PC
const _dockLigado = () => { try { return config.get('barra.dock', false) === true; } catch (_) { return false; } };   // desligada por padrão desde 27/12 (a roda de programas a substitui); liga em Configurações → Roda
// fixada: todos os ícones à mostra; desfixada: só o alfinete e o 1º ícone, e abre inteira com o mouse em cima dele (como na loja do LoL)
const _dockFixo = () => { try { return config.get('barra.dockFixo', true) !== false; } catch (_) { return true; } };
// alturas iguais às do CSS da coluna: margem 14+14, painel 6+6, alfinete 22, vão 4, botões 42 com vão 4
const DOCK_H_ABERTA = DOCK_M * 2 + 12 + 22 + 4 + Object.keys(DOCK_PROG).length * 46 - 4;
const DOCK_H_FECHADA = DOCK_M * 2 + 12 + 22 + 4 + 42;
function _criaDock() {
  const win = new BrowserWindow({
    width: DOCK_W + DOCK_M * 2, height: _dockFixo() ? DOCK_H_ABERTA : DOCK_H_FECHADA,
    transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false, focusable: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  win.setMenu(null);
  win.setAlwaysOnTop(true, 'screen-saver', 1);
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  const _q = _lookInicial() || { query: {} };
  _q.query.fixo = _dockFixo() ? '1' : '0';
  try { _q.query.anim = require('./features/game-launcher').animatrixExe() ? '1' : '0'; } catch (_) { _q.query.anim = '0'; }
  win.loadFile(paths.rendererHtml('dock', 'index.html'), _q).catch((e) => console.error('[windows] dock/index.html:', e.message));
  win.webContents.on('did-finish-load', () => {
    try { win.webContents.send('cmd:theme', require('./utils/bar-look').buildLook(state.get('barEstilo', undefined))); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
  });
  win.webContents.on('console-message', (_e, level, msg, line, src) => _logRenderer('dock', level, msg, line, src));
  win.on('closed', () => { _dock = null; });
  return win;
}
/* Onde o painel visível da barra está dentro da janela dela (a barra avisa a cada ajuste de tamanho). A janela da barra
 * tem sobra em volta (14 px, ou 50 nos visuais com enfeites de fora) e o espaço do personagem/balão em cima, então
 * alinhar pela janela deixava a coluna alta demais e por trás da barra. */
let _barPill = null;
function setBarPill(p) {
  if (!p) return;
  const n = (v, d) => (Number.isFinite(+v) ? Math.round(+v) : d);
  _barPill = { x: n(p.x, DOCK_M), y: n(p.y, DOCK_M), w: n(p.w, 552), h: n(p.h, 58) };
  _posDock();
}
/* ---- Engrenagem solta ao lado da barra (27/12, pedido do Lucas: Configurações saiu da roda e virou um botão à parte) ----
 * Uma janelinha com só a engrenagem, colada à direita do painel da barra (à esquerda se não couber), no mesmo visual
 * da barra. Aparece e some junto com ela e não pega o foco. Desliga com config barra.engrenagem = false. */
let _eng = null;
const ENG_PILL = 50, ENG_GAP = 8;
const _engLigada = () => { try { return config.get('barra.engrenagem', true) !== false; } catch (_) { return true; } };
function _criaEng() {
  const win = new BrowserWindow({
    width: ENG_PILL + DOCK_M * 2, height: ENG_PILL + DOCK_M * 2,
    transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false, focusable: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  win.setMenu(null);
  win.setAlwaysOnTop(true, 'screen-saver', 1);
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(paths.rendererHtml('dock', 'engrenagem.html'), _lookInicial() || {}).catch((e) => console.error('[windows] dock/engrenagem.html:', e.message));
  win.webContents.on('did-finish-load', () => {
    try { win.webContents.send('cmd:theme', require('./utils/bar-look').buildLook(state.get('barEstilo', undefined))); } catch (_) { /* esperado: janela fechando */ }
  });
  win.on('closed', () => { _eng = null; });
  return win;
}
function _posEng() {
  if (!_eng || _eng.isDestroyed() || !_command || _command.isDestroyed()) return;
  const b = _command.getBounds();
  const p = Object.assign({ x: DOCK_M, y: DOCK_M, w: b.width - DOCK_M * 2, h: 58 }, _barPill || {});
  if (b.width >= 580) { const fx = Math.max(0, Math.round((b.width - 580) / 2)); p.x = DOCK_M + fx; p.w = b.width - 2 * (DOCK_M + fx); }
  const px = b.x + p.x, py = b.y + p.y;
  let x = px + p.w + ENG_GAP - DOCK_M;   // à direita do painel da barra
  try {
    const wa = screen.getDisplayMatching(b).workArea;
    if (x + DOCK_M + ENG_PILL > wa.x + wa.width) x = px - ENG_GAP - ENG_PILL - DOCK_M;   // sem espaço: vai para a esquerda
    if (_dockLigado() && _dock && !_dock.isDestroyed() && x < px) x -= DOCK_W + DOCK_GAP;   // não cobre a coluna de programas
  } catch (e) { _avisaErro('windows:196', e); }
  _eng.setPosition(Math.round(x), Math.round(py + p.h / 2 - ENG_PILL / 2 - DOCK_M));   // centrada na altura do painel
}
function _mostraEng() {
  if (!_engLigada()) { _escondeEng(); return; }
  if (!_eng || _eng.isDestroyed()) _eng = _criaEng();
  _posEng();
  _eng.showInactive();
  _eng.setAlwaysOnTop(true, 'screen-saver', 1);
  _eng.moveTop();
}
function _escondeEng() { if (_eng && !_eng.isDestroyed()) _eng.hide(); }
function engrenagemVer(v) {
  try { config.set('barra.engrenagem', !!v); } catch (e) { _avisaErro('windows:209', e); }
  if (v && _command && !_command.isDestroyed() && _command.isVisible()) _mostraEng(); else _escondeEng();
  return { ok: true, ligada: !!v };
}
function _posDock() {
  _posEng();
  if (!_dock || _dock.isDestroyed() || !_command || _command.isDestroyed()) return;
  const b = _command.getBounds();
  const p = Object.assign({ x: DOCK_M, y: DOCK_M, w: b.width - DOCK_M * 2 }, _barPill || {});
  /* x do painel: 14 px de sobra + a sobra dos enfeites de fora (a janela fica 580 + 2×sobra de largura). Pela largura da
   * janela não erra: a medida que a barra manda podia ser de antes da janela alargar, e a coluna cobria o orbe. */
  if (b.width >= 580) { const fx = Math.max(0, Math.round((b.width - 580) / 2)); p.x = DOCK_M + fx; p.w = b.width - 2 * (DOCK_M + fx); }
  const px = b.x + p.x, py = b.y + p.y;   // canto do painel da barra na tela
  let x = px - DOCK_GAP - DOCK_W - DOCK_M;  // o painel da coluna termina 6 px antes do painel da barra (a coluna tem 14 px de margem)
  try {
    const wa = screen.getDisplayMatching(b).workArea;
    if (x + DOCK_M < wa.x) x = px + p.w + DOCK_GAP - DOCK_M;   // sem espaço à esquerda: vai para a direita da barra
  } catch (e) { _avisaErro('windows:226', e); }
  _dock.setPosition(Math.round(x), Math.round(py - DOCK_M));   // topo da coluna alinhado ao topo do painel da barra
}
/* A coluna (~100 MB) só existe enquanto a barra é usada: escondida há uns minutos (desempenho.dockFechaMin, 3), fecha;
 * abrir a barra recria na hora (fica transparente até carregar, ~0,3 s). */
let _dockFechaT = null;
function _mostraDock() {
  clearTimeout(_dockFechaT); _dockFechaT = null;
  _mostraEng();
  if (!_dockLigado()) return;
  if (!_dock || _dock.isDestroyed()) _dock = _criaDock();
  _posDock();
  _dock.showInactive();
  _dock.setAlwaysOnTop(true, 'screen-saver', 1);
  _dock.moveTop();
}
function _escondeDock() {
  _escondeEng();
  if (!_dock || _dock.isDestroyed()) return;
  _dock.hide();
  clearTimeout(_dockFechaT);
  if (config.get('desempenho.fecharEscondidas', true) === false) return;
  const min = Math.max(1, +config.get('desempenho.dockFechaMin', 3) || 3);
  _dockFechaT = setTimeout(_fechaDockEscondida, min * 60000);
  if (_dockFechaT.unref) _dockFechaT.unref();
}
function _fechaDockEscondida() {
  _dockFechaT = null;
  if (!_dock || _dock.isDestroyed()) return false;
  try { if (_dock.isVisible()) return false; } catch (_) { return false; }
  console.log('[janelas] fechei a coluna de programas (barra escondida): RAM de volta; volta quando a barra abrir');
  try { _dock.destroy(); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
  _dock = null;
  return true;
}
/* A barra também some sem fechar a janela (fica só invisível por um tempo, ex.: depois de falar ou parada uns segundos):
 * a coluna some junto na hora, em vez de esperar a janela da barra fechar. */
function dockVer(v) {
  if (!v) { _escondeDock(); return { ok: true }; }
  if (_command && !_command.isDestroyed() && _command.isVisible()) _mostraDock();
  return { ok: true };
}
function dockFixar(v) {
  const fixo = !!v;
  try { config.set('barra.dockFixo', fixo); } catch (e) { _avisaErro('windows:270', e); }
  return { ok: true, fixo };
}
// a página pede a altura certa ao abrir/recolher (a janela encolhe junto para não bloquear cliques atrás dela)
function dockAltura(h) {
  if (!_dock || _dock.isDestroyed()) return { ok: false };
  const alt = Math.max(DOCK_H_FECHADA - 20, Math.min(DOCK_H_ABERTA + 40, Math.round(+h || 0)));
  const [w, atual] = _dock.getSize();
  if (atual !== alt) _dock.setSize(w, alt);
  return { ok: true, h: alt };
}
function dockAbrir(nome) {
  if (String(nome || '') === 'config') { openConfig(); return { ok: true }; }   // a engrenagem solta: as Configurações de verdade (config.html), não a página de IA/voz/chaves (settings)
  const f = DOCK_PROG[String(nome || '')];
  if (!f) return { ok: false };
  f();
  return { ok: true };
}

function _createCompanion() {
  const { x, y, width, height } = screen.getPrimaryDisplay().workArea;
  // ✓ Tamanho fixo da janela companion (igual ao projeto original: 420x460)
  const companionW = 420, companionH = 460;
  // ✓ Posição: borda direita da tela, 30px do fundo (área visível)
  const companionX = x + width - companionW;
  const companionY = y + height - companionH - 30;
  
  const win = new BrowserWindow({
    width: companionW, height: companionH,
    x: companionX, y: companionY,
    transparent: true, frame: false, resizable: false,
    maximizable: false, minimizable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false,
    focusable: false,
    webPreferences: {
      preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false,
      backgroundThrottling: false   // overlay por cima de jogos: sem congelar animação/balão quando perde o foco
      // webSecurity fica no padrão (ligado): sprites vêm por dudu-asset://
    }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.setFocusable(false);
  /* Overlay do jogo: o mascote continua visível por cima do jogo (clique atravessa, Ctrl clica) */
  try { require('./game/game-overlay').register('companion', win, { visivelEmJogo: true }); } catch (e) { console.error('[windows] overlay.register:', e.message); }
  win.loadFile(paths.rendererHtml('companion', 'index.html'))
    .catch(e => console.error('[windows] companion/index.html:', e.message));
  
  win.webContents.on('console-message', (_e, level, msg, line, src) => _logRenderer('companion', level, msg, line, src));
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error(`[windows] companion did-fail-load: ${code} ${desc} — ${url}`);
  });
  win.on('closed', () => { _companion = null; });
  return win;
}

function _createSettings() {
  const win = new BrowserWindow({
    width: 760, height: 600, minWidth: 640, minHeight: 480,
    center: true, frame: true, resizable: true, skipTaskbar: false, show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1a1a1a' : '#f5f5f5',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  win.setMenu(null);   // sem barra de menu nativa (Arquivo/Editar/...) na janela de configurações
  _auxTema(win);       // no estilo da barra, como as outras janelas de menu
  win.loadFile(paths.rendererHtml('settings', 'index.html'))
    .catch(e => console.error('[windows] settings/index.html:', e.message));
  win.on('close', e => { e.preventDefault(); win.hide(); });
  win.on('closed', () => { _settings = null; });
  return win;
}

function _createOnboarding() {
  const win = new BrowserWindow({
    width: 580, height: 500, center: true,
    frame: false, resizable: false, skipTaskbar: false, show: false,
    backgroundColor: '#1a1a2e',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  win.loadFile(paths.rendererHtml('onboarding', 'index.html'))
    .catch(e => console.error('[windows] onboarding/index.html:', e.message));
  win.on('closed', () => { _onboarding = null; });
  return win;
}

/* ---- Public API ---- */

/* Na abertura só nasce a barra (e o companheiro, se estiver ligado). Cada janela é um processo de ~80–150 MB:
 * configurações, boas-vindas e companheiro desligado agora são criados só quando abertos. */
function createAll() {
  _command    = _createCommand();
  if (state.get('compOn', false) === true || config.get('compOn', false) === true) _companion = _createCompanion();
  clearInterval(_escondidasT);
  _escondidasT = setInterval(() => { _fechaEscondidas([['IA, voz e chaves', _settings], ['Galeria', _galeria], ['Leitor', _leitor]]); _fechaPlayerQuieto().catch(() => {}); }, 60000);
  if (_escondidasT.unref) _escondidasT.unref();
}

/* Janelas escondidas sem uso devolvem a RAM: a de chaves (fechar só esconde) e a Galeria e o Leitor minimizados na
 * bandeja fecham sozinhos depois de 10 min escondidos (desempenho.fecharEscondidas / fecharEscondidasMin). Abrir de
 * novo recria em ~1 s. Quem está tocando som não fecha. A barra, o companheiro, as notas, o Diário (texto sem salvar)
 * e os players ficam de fora. */
let _escondidasT = null;
/** PC sem memória (features/hardware): fecha já as janelas escondidas (chaves, Galeria e Leitor na bandeja) */
function liberaEscondidas() {
  const f = _fechaEscondidas([['IA, voz e chaves', _settings], ['Galeria', _galeria], ['Leitor', _leitor]], true);
  clearTimeout(_dockFechaT);
  if (config.get('desempenho.fecharEscondidas', true) !== false && _fechaDockEscondida()) f.push('Coluna de programas');
  _fechaPlayerQuieto(true).then((ok) => { if (ok) console.log('[janelas] (economia) sons do mixer fechados'); }).catch(() => {});
  return f;
}

/* Sons do mixer: a janela oculta do player (~100 MB) fecha depois de 3 min sem nenhum som (window.ativos() vazio e sem
 * áudio saindo); o próximo som a recria na hora (getPlayerWin). _playerUsos: se alguém pediu o player durante a
 * pergunta, não fecha (o pedido pode estar a caminho). */
let _playerQuietoDesde = 0, _playerUsos = 0;
async function _fechaPlayerQuieto(agoraMesmo) {
  const w = _player;
  if (!w || w.isDestroyed() || !_playerP) { _playerQuietoDesde = 0; return false; }
  if (config.get('desempenho.fecharEscondidas', true) === false) return false;
  const usos = _playerUsos;
  let n = 1;
  try { n = (await w.webContents.executeJavaScript('(window.ativos ? window.ativos().length : 1)')) | 0; } catch (_) { return false; }
  let som = false;
  try { som = w.webContents.isCurrentlyAudible(); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
  if (n > 0 || som || usos !== _playerUsos || _player !== w || w.isDestroyed()) { _playerQuietoDesde = 0; return false; }
  const agora = Date.now();
  if (!_playerQuietoDesde) _playerQuietoDesde = agora;
  if (!agoraMesmo && agora - _playerQuietoDesde < 3 * 60000) return false;
  _playerQuietoDesde = 0;
  console.log('[janelas] fechei os sons do mixer (nada tocando há 3 min): RAM de volta; o próximo som abre de novo');
  try { w.destroy(); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
  return true;
}
const _escondidaDesde = new Map();
function _fechaEscondidas(lista, agoraMesmo) {
  if (config.get('desempenho.fecharEscondidas', true) === false) { _escondidaDesde.clear(); return []; }
  const min = agoraMesmo ? 0 : Math.max(2, +config.get('desempenho.fecharEscondidasMin', 10) || 10);   // agoraMesmo: PC sem memória
  const agora = Date.now(), fechadas = [];
  for (const [nome, w] of lista) {
    if (!w || w.isDestroyed()) { _escondidaDesde.delete(nome); continue; }
    let escondida = false, som = false;
    try { escondida = !w.isVisible() || w.isMinimized(); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
    try { som = w.webContents.isCurrentlyAudible(); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
    if (!escondida || som) { _escondidaDesde.delete(nome); continue; }
    const desde = _escondidaDesde.get(nome) || agora;
    _escondidaDesde.set(nome, desde);
    if (agora - desde < min * 60000) continue;
    _escondidaDesde.delete(nome);
    console.log('[janelas] fechei "' + nome + '" (escondida há ' + min + ' min): RAM de volta; abre de novo na hora que precisar');
    try { w.destroy(); fechadas.push(nome); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
  }
  return fechadas;
}

function getCommand()    { return _command; }
function getCompanion()  { return _companion; }
function getSettings()   { return _settings; }
function getOnboarding() { return _onboarding; }

/* Janelas abertas vão para a bandeja (perto do relógio), cada uma com o seu ícone, e não para a barra de tarefas.
 * Clique no ícone: mostra e traz pra frente. Botão direito: Mostrar / Fechar. Minimizar esconde na bandeja (sem botão na
 * barra de tarefas, uma janela minimizada ficaria perdida). */
function _naBandeja(win, nome, rotulo) {
  try {
    const { Tray, Menu, nativeImage } = require('electron');
    /* Aberta, a janela fica na barra de tarefas: no Windows, sair dela também tira a janela do Alt+Tab (a Galeria
     * "sumia" atrás das outras e só voltava pela bandeja). Minimizada, ela se esconde e fica só na bandeja. */
    let img = nativeImage.createFromPath(paths.iconeDe(nome));
    if (img.isEmpty()) img = nativeImage.createFromPath(paths.iconPath());
    const t = new Tray(img);
    t.setToolTip(rotulo);
    const mostra = () => { if (win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); };
    t.on('click', mostra);
    t.setContextMenu(Menu.buildFromTemplate([{ label: 'Mostrar ' + rotulo, click: mostra }, { type: 'separator' }, { label: 'Fechar', click: () => { if (!win.isDestroyed()) win.close(); } }]));
    win.on('minimize', () => { if (!win.isDestroyed()) win.hide(); });
    /* Voltando da bandeja (escondida e minimizada), o Windows às vezes mostra o último quadro antigo da janela, de quando
     * ela era menor, e só redesenha o pedaço onde algo muda: a Galeria aparecia "espremida" no topo com o resto em branco.
     * Pede um redesenho inteiro logo depois de mostrar, restaurar ou maximizar. */
    const redesenha = () => { for (const ms of [30, 250]) setTimeout(() => { try { if (!win.isDestroyed()) win.webContents.invalidate(); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ } }, ms); };
    win.on('show', redesenha); win.on('restore', redesenha); win.on('maximize', redesenha); win.on('unmaximize', redesenha);
    win.on('closed', () => { try { t.destroy(); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ } });
  } catch (e) { console.error('[janelas] bandeja:', e && e.message); }
}

function openSettings(secao) {
  if (!_settings || _settings.isDestroyed()) _settings = _createSettings();
  _settings.show(); _settings.focus();
  if (secao && /^[a-zA-Z]+$/.test(secao)) {   // abre já na seção (ex.: 'obsSec', 'sonsSec'), vindo das Configurações
    const wc = _settings.webContents, vai = () => wc.executeJavaScript('(function(){var e=document.getElementById(' + JSON.stringify(secao) + ');if(e){e.scrollIntoView({block:"start"});e.style.outline="2px solid var(--ac,#4a90e2)";setTimeout(function(){e.style.outline=""},1600)}})()').catch((e) => _avisaErro('windows:459', e));
    if (wc.isLoading()) wc.once('did-finish-load', vai); else vai();
  }
}

function openOnboarding() {
  if (!_onboarding || _onboarding.isDestroyed()) _onboarding = _createOnboarding();
  _onboarding.show(); _onboarding.focus();
}

/* Caminho único dos HTMLs auxiliares: src/renderer/<arquivo> (o mesmo que a barra usa). */
const _rendererFile = (file) => path.join(paths.srcRoot(), '..', 'renderer', file);
/* Fundo escuro antes do primeiro paint: evita a tela branca enquanto o HTML carrega. */
const AUX_BG = '#121216';

function openAparencia() {
  if (_aparencia && !_aparencia.isDestroyed()) { _aparencia.show(); _aparencia.focus(); return; }
  _aparencia = new BrowserWindow({
    width: 860, height: 700, minWidth: 560, minHeight: 440,
    autoHideMenuBar: true, title: 'Aparência da barra', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _aparencia.setMenu(null); _auxTema(_aparencia);
  _aparencia.loadFile(_rendererFile('aparencia.html'));
}

/* ---- Bancada (refeita em 27/12): desenho quadro a quadro; a mesma tela da Bancada sozinha (features/bancada) ---- */
let _bancada = null;
function openBancada(refs) {
  if (_bancada && !_bancada.isDestroyed()) { if (_bancada.isMinimized()) _bancada.restore(); _bancada.show(); _bancada.focus(); if (refs && refs.length) _bancada.webContents.send('bancada:ref', refs); return; }
  _bancada = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 560, autoHideMenuBar: true, title: 'Eizou', icon: paths.iconPath(), backgroundColor: '#232428',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _bancada.setMenu(null);   // visual neutro próprio (programa de desenho): não segue o estilo da barra
  _bancada.loadFile(_rendererFile(path.join('bancada', 'index.html')));
  if (refs && refs.length) _bancada.webContents.once('did-finish-load', () => { try { _bancada.webContents.send('bancada:ref', refs); } catch (e) { _avisaErro('windows:495', e); } });
  _bancada.on('closed', () => { _bancada = null; });
  try { require('./features/diary').autoLog('animacao', 'abriu a Bancada'); } catch (e) { /* esperado: diário desligado */ }
}
/* ---- Guarda-roupa do Du-Du 3D (27/12): Du-Du grande à esquerda, partes em cartões à direita ---- */
let _guarda = null;
function openGuardaRoupa() {
  if (_guarda && !_guarda.isDestroyed()) { _guarda.show(); _guarda.focus(); return; }
  _guarda = new BrowserWindow({
    width: 1180, height: 760, minWidth: 820, minHeight: 520, autoHideMenuBar: true, title: 'Guarda-roupa do Du-Du', icon: paths.iconPath(), backgroundColor: '#2d3436',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _guarda.setMenu(null);
  _guarda.loadFile(_rendererFile('guarda-roupa.html'));
  _guarda.on('closed', () => { _guarda = null; });
}
function getBancada() { return _bancada && !_bancada.isDestroyed() ? _bancada : null; }

/* ---- Editor da barra (27/12): à direita os cartões; a prévia é a própria barra, aberta e fixa enquanto o editor está aberto ---- */
let _editorBarra = null, _editorPinAntes = false;
function openEditorBarra() {
  if (_editorBarra && !_editorBarra.isDestroyed()) { _editorBarra.show(); _editorBarra.focus(); return; }
  const wa = screen.getPrimaryDisplay().workArea;
  _editorBarra = new BrowserWindow({
    width: Math.min(760, wa.width - 40), height: Math.min(780, wa.height - 40), x: wa.x + wa.width - Math.min(760, wa.width - 40) - 20, y: wa.y + 20, minWidth: 520, minHeight: 480,
    autoHideMenuBar: true, title: 'Editor da barra', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _editorBarra.setMenu(null); _auxTema(_editorBarra);
  _editorBarra.loadFile(_rendererFile('editor-barra.html'));
  _editorPinAntes = _cmdPinned; _cmdPinned = true;   // a barra não some enquanto a pessoa mexe no editor
  try { showCommand({ manter: true }); } catch (e) { require('./utils/aviso-erro').avisa('windows:editor-barra', e); }
  _editorBarra.on('closed', () => { _editorBarra = null; _cmdPinned = _editorPinAntes; });
}
function getEditorBarra() { return _editorBarra && !_editorBarra.isDestroyed() ? _editorBarra : null; }

/* ---- Mural (Projetos fase 2, 27/12): uma janela só; abrir outro mural troca dentro dela ---- */
let _mural = null;
/* Arrastar de outra janela do Du-Du (barra, Galeria) para o Mural: no Windows o startDrag prende o programa até soltar,
 * e a soltura numa janela do próprio Du-Du às vezes não chega (relato do Lucas, 27/12). Depois que o arrastar termina,
 * se o mouse está em cima do Mural, ela mesma põe os arquivos ali (e ignora se já recebeu o drop normal). */
function soltouNaNebulosa(caminhos) {
  try {
    const L = (Array.isArray(caminhos) ? caminhos : [caminhos]).map(String).filter(Boolean).slice(0, 50);
    if (!L.length || !_mural || _mural.isDestroyed() || !_mural.isVisible() || _mural.isMinimized()) return false;
    const p = screen.getCursorScreenPoint(), b = _mural.getContentBounds();
    if (p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height) return false;
    _mural.webContents.send('mural:soltou', { caminhos: L, x: p.x - b.x, y: p.y - b.y });
    return true;
  } catch (e) { require('./utils/aviso-erro').avisa('windows:soltou', e); return false; }
}
function openMural(id) {
  id = String(id || 'geral');
  if (_mural && !_mural.isDestroyed()) { _mural.webContents.send('mural:ir', id); _mural.show(); _mural.focus(); return; }
  _mural = new BrowserWindow({
    width: 1240, height: 820, minWidth: 640, minHeight: 420,
    autoHideMenuBar: true, title: 'Mural', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _mural.setMenu(null); _auxTema(_mural);
  _mural.loadFile(_rendererFile('mural.html'), { query: { id } });
  _mural.on('closed', () => { _mural = null; });
}

function openShortcut() {
  if (_shortcut && !_shortcut.isDestroyed()) { _shortcut.focus(); return; }
  _shortcut = new BrowserWindow({
    width: 440, height: 310, resizable: false, minimizable: false, maximizable: false, alwaysOnTop: true,
    autoHideMenuBar: true, title: 'Atalho do comando rápido', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _shortcut.setMenu(null); _auxTema(_shortcut);
  _shortcut.loadFile(_rendererFile('atalho.html'));
}

function openComandos(termo) {
  const qs = String(termo || '');
  if (_comandos && !_comandos.isDestroyed()) {
    _comandos.show(); _comandos.focus();
    try { _comandos.webContents.executeJavaScript(`window.__q && window.__q(${JSON.stringify(qs)})`); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
    return;
  }
  _comandos = new BrowserWindow({
    width: 760, height: 700, minWidth: 480, minHeight: 420, autoHideMenuBar: true, title: 'Comandos do Du-Du', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _comandos.setMenu(null); _auxTema(_comandos);
  _comandos.on('closed', () => { _comandos = null; });
  _comandos.loadFile(_rendererFile('comandos.html'), { query: qs ? { q: qs } : {} });
}

/* Liga/Desliga modos: todos os liga/desliga do Du-Du numa tela só (liga-desliga.html). */
let _ligaDesliga = null;
function openLigaDesliga() {
  if (_ligaDesliga && !_ligaDesliga.isDestroyed()) { _ligaDesliga.show(); _ligaDesliga.focus(); return; }
  _ligaDesliga = new BrowserWindow({
    width: 560, height: 760, minWidth: 420, minHeight: 360, autoHideMenuBar: true, title: 'Liga/Desliga modos — Du-Du', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _ligaDesliga.setMenu(null); _auxTema(_ligaDesliga);
  _ligaDesliga.on('closed', () => { _ligaDesliga = null; });
  _ligaDesliga.loadFile(_rendererFile('liga-desliga.html'));
}

const getConfig = () => (_config && !_config.isDestroyed() ? _config : null);   // janela-mãe das caixas de diálogo do backup
function openConfig() {
  if (_config && !_config.isDestroyed()) { _config.show(); _config.focus(); return; }
  _config = new BrowserWindow({
    width: 560, height: 720, minWidth: 420, minHeight: 360, autoHideMenuBar: true, title: 'Configurações do Du-Du', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _config.setMenu(null); _auxTema(_config);
  _config.loadFile(_rendererFile('config.html'));
}

/* Guia rápido (tutorial.html): abre sozinho na primeira execução e pelo tray / comando "tutorial".
 * Fechar a janela (X, Pular ou Concluir) marca tutorialVisto, para não abrir de novo sozinho. */
function openTutorial() {
  if (_tutorial && !_tutorial.isDestroyed()) { _tutorial.show(); _tutorial.focus(); return; }
  _tutorial = new BrowserWindow({
    width: 600, height: 650, useContentSize: true,   // cabe o clipe de cada passo (guia/passoN.mp4)
    resizable: false, minimizable: false, maximizable: false, autoHideMenuBar: true,
    title: 'Guia rápido do Du-Du', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  const w = _tutorial;
  w.setMenu(null); _auxTema(w);
  w.on('closed', () => {
    if (_tutorial === w) _tutorial = null;
    try { config.set('tutorialVisto', true); } catch (e) { _avisaErro('windows:624', e); }
  });
  w.loadFile(_rendererFile('tutorial.html'));
}

/* Lições passo a passo das funções (aprender.html); licao = id da lição para abrir direto ("busca", "marcar"…) */
let _aprender = null;
function openAprender(licao) {
  if (_aprender && !_aprender.isDestroyed()) { _aprender.close(); }
  _aprender = new BrowserWindow({
    width: 860, height: 560, useContentSize: true, minWidth: 700, minHeight: 460,
    minimizable: true, maximizable: false, autoHideMenuBar: true,
    title: 'Aprender o Du-Du', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  const w = _aprender;
  w.setMenu(null); _auxTema(w);
  w.on('closed', () => { if (_aprender === w) _aprender = null; });
  w.loadFile(_rendererFile('aprender.html'), licao ? { query: { licao: String(licao) } } : undefined);
}
/* Quadros de vídeo (quadros.html): link ou vídeo do PC → quadros para estudar animação (features/quadros-video) */
let _quadros = null;
function openQuadros(link) {
  if (_quadros && !_quadros.isDestroyed()) {
    _quadros.show(); _quadros.focus();
    if (link) _quadros.webContents.send('quadros:link', String(link));
    return;
  }
  try { require('./features/quadros-video').registrar(); } catch (e) { console.error('[windows] quadros:', e.message); }
  _quadros = new BrowserWindow({
    width: 1100, height: 760, minWidth: 760, minHeight: 520, autoHideMenuBar: true,
    title: 'Quadros de vídeo', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  const w = _quadros;
  w.setMenu(null); _auxTema(w);
  w.on('closed', () => { if (_quadros === w) _quadros = null; try { require('./features/quadros-video').cancelar(); } catch (e) { _avisaErro('windows:660', e); } });
  w.loadFile(_rendererFile('quadros.html'), link ? { query: { link: String(link) } } : undefined);
}
function getQuadros() { return _quadros; }
/* "Tentar" de uma lição: abre a barra com o comando escrito (a pessoa aperta Enter) */
function preencherBarra(texto) {
  showCommand({ manter: true });
  const c = _command;
  if (c && !c.isDestroyed()) { try { c.webContents.send('cmd:preencher', String(texto || '').slice(0, 200)); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ } }
}

function closeTutorial() {
  if (_tutorial && !_tutorial.isDestroyed()) _tutorial.close();
}

function openDiario() {
  if (_diario && !_diario.isDestroyed()) { _diario.show(); _diario.focus(); return; }
  _diario = new BrowserWindow({
    width: 1280, height: 800, minWidth: 540, minHeight: 420, autoHideMenuBar: true, title: 'Diário do Du-Du', icon: paths.iconeDe('diario'), backgroundColor: AUX_BG,   // larga para o livro aberto (duas páginas)
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _naBandeja(_diario, 'diario', 'Diário do Du-Du');
  _diario.setMenu(null); _auxTema(_diario);
  _diario.loadFile(_rendererFile('diario.html'));
}


/* Telas auxiliares: recebem o tema ativo da barra (buildLook) ao terminar de carregar, sem resetar a barra. */
/* Janelas de menu (Tarefas, Modos, Mixer, Folga, Diário…): visual da barra se "Menus no estilo da barra" estiver ligado
 * (state.menuSty, padrão ligado). Antes mandava sempre ligado, e só quando a janela abria: trocar o estilo da barra com
 * ela aberta não mudava nada. */
function _temaMenus() {
  const { buildLook } = require('./utils/bar-look');
  return Object.assign({ menus: state.get('menuSty', true) !== false }, buildLook(state.get('barEstilo', undefined)));
}
const _JANELAS_MENU = () => [_settings, _aprender, _quadros, _aparencia, _shortcut, _comandos, _config, _diario, _folga, _mixer, _modos, _novidades, _programas, _tarefas, _tokens, _ligaDesliga, _funcoes, _texto, _correcoes, _gatilhos, _roda, _mural, _editorBarra];
function _auxTema(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.on('did-finish-load', () => {   // "on": vale também se a página recarregar
    try { if (!win.isDestroyed()) win.webContents.send('note:theme', _temaMenus()); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
  });
}
/** manda o visual atual para as janelas de menu abertas (troca de estilo da barra, ou da opção "Menus no estilo da barra") */
function pushTemaMenus() {
  let t; try { t = _temaMenus(); } catch (_) { return; }
  for (const w of _JANELAS_MENU()) { try { if (w && !w.isDestroyed()) w.webContents.send('note:theme', t); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ } }
  try { require('./features/arrastar-universal').tema(t); } catch (e) { _avisaErro('windows:706', e); }   // painel de arrastar (outra janela, outro módulo)
}

/* Janela do quadro de lembretes (para enviar o formulário do lembrete: cmd:fill). */
function getNotes() { return _notes; }

/* Quadro de lembretes (post-its flutuantes): notes.html (importado do index.html original). */
function openNotes() {
  if (_notes && !_notes.isDestroyed()) { _notes.show(); _notes.focus(); return; }
  _criaNotes(true);
}
/* O relógio dos avisos mora no quadro: sem ele aberto nada tocava (a めいか fechava no X e perdia os avisos).
 * Com aviso marcado: fechar no X só esconde (fica na bandeja), e ao abrir o Du-Du o quadro sobe escondido. */
const _temAvisos = () => { try { return require('./features/lembretes-arquivo').temAvisos(); } catch (_) { return false; } };
function garanteNotas() {
  if (_notes && !_notes.isDestroyed()) return false;
  if (!_temAvisos()) return false;
  _criaNotes(false);
  return true;
}
function _criaNotes(mostrar) {
  _notes = new BrowserWindow({
    width: 380, height: 520, minWidth: 170, minHeight: 110, frame: false, skipTaskbar: true, show: !!mostrar, alwaysOnTop: false, autoHideMenuBar: true, title: 'Lembretes', icon: paths.iconeDe('lembrete'), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _naBandeja(_notes, 'lembrete', 'Lembretes');
  _notes.setMenu(null);
  _notes.loadFile(_rendererFile('notes.html'));
  _notes.on('closed', () => { _notes = null; });
  _notes.on('close', (e) => {
    try { if (require('electron').app.isQuitting) return; } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
    if (!_notes || _notes.isDestroyed() || !_notes.isVisible()) return;   // já escondido ("Fechar" na bandeja): fecha de vez
    if (_temAvisos()) { e.preventDefault(); _notes.hide(); }
  });
  /* Pin ativo: clicar fora não esconde/minimiza os Lembretes; fica por cima de tudo */
  try { if (state.get('pinned', false)) _notes.setAlwaysOnTop(true, 'screen-saver'); } catch (e) { _avisaErro('windows:741', e); }
  _notes.on('blur', () => {
    if (!_notes || _notes.isDestroyed()) return;
    if (state.get('pinned', false)) { try { _notes.setAlwaysOnTop(true, 'screen-saver'); } catch (e) { _avisaErro('windows:744', e); } }
  });
  /* estilo da barra nas notas (opcional, ligado na janela Aparência: "nota") */
  _notes.webContents.once('did-finish-load', () => pushNoteTheme());
}

/* Gadgets (Spotify e mini do YouTube Music): recebem o estilo da barra ao abrir (cmd:theme, o mesmo canal que avisa
 * quando o estilo muda). O botão ◐ de cada gadget escolhe entre o visual padrão e o igual ao da barra. */
function _temaGadget(win) {
  try {
    win.webContents.once('did-finish-load', () => {
      try {
        if (!win || win.isDestroyed()) return;
        win.webContents.send('cmd:theme', require('./utils/bar-look').buildLook(require('./state-store').get('barEstilo', undefined)));
      } catch (e) { _avisaErro('windows:758', e); }
    });
  } catch (e) { _avisaErro('windows:760', e); }
}

/* note:theme → notas: { on, estilo, cor, cor2, wh, ws }. on=false devolve o visual padrão das notas. */
function pushNoteTheme() {
  try {
    if (!_notes || _notes.isDestroyed()) return;
    const state = require('./state-store'), config = require('./config-store');
    const on = !!state.get('noteSty', false);   // mesmo campo que aparencia:set grava ("Aplicar o estilo também ao Lembretes")
    const estilo = String(state.get('barEstilo') || config.get('appearance.style', 'cmin'));
    /* desligado: avisa as notas para voltarem às próprias cores (antes não mandava nada e o estilo da barra ficava preso) */
    if (!on) { _notes.webContents.send('note:theme', { on: false }); return; }
    const { buildLook } = require('./utils/bar-look');
    _notes.webContents.send('note:theme', Object.assign({ on: true }, buildLook(estilo), { dark: false }));
  } catch (e) { _avisaErro('windows:774', e); }
}

/* Leitor de mangá / PDF: janela própria com renderer/leitor (lógica migrada do leitor.js antigo). */
/* Leitor flutuante: abre o Leitor e já deixa pequeno e por cima (pedido do Lucas, 27/12) */
function openLeitorFlutuante() {
  const jaAberto = _leitor && !_leitor.isDestroyed(); openLeitor();
  const manda = () => { try { if (_leitor && !_leitor.isDestroyed()) _leitor.webContents.send('leitor:flutuarJa'); } catch (e) { require('./utils/aviso-erro').avisa('windows:leitor-flutua', e); } };
  if (jaAberto) manda(); else if (_leitor) _leitor.webContents.once('did-finish-load', () => setTimeout(manda, 300));
}
function openLeitor(serie, vol, pagina) {   // pagina (28/12): abrir o PDF nessa página (dicas do Eizou)
  if (_leitor && !_leitor.isDestroyed()) {
    _leitor.show(); _leitor.focus();
    if (serie) _leitor.webContents.send('open-request', { serie: String(serie), vol: vol || null, page: +pagina || 0 });
    return;
  }
  _leitor = new BrowserWindow({
    width: 1200, height: 850, backgroundColor: '#141418', autoHideMenuBar: true, title: 'Leitor de mangá', icon: paths.iconeDe('leitor'),
    webPreferences: { preload: LEITOR_PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  _naBandeja(_leitor, 'leitor', 'Leitor de mangá');
  _leitor.setMenu(null);
  _leitor.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  _leitor.on('closed', () => { _leitor = null; try { require('./features/leitor-pdf').setWindow(null); } catch (e) { _avisaErro('windows:797', e); } });
  try { require('./features/leitor-pdf').setWindow(_leitor); } catch (e) { _avisaErro('windows:798', e); }
  _leitor.loadFile(_rendererFile(path.join('leitor', 'index.html')));
  if (serie) _leitor.webContents.once('did-finish-load', () => {
    if (_leitor && !_leitor.isDestroyed()) _leitor.webContents.send('open-request', { serie: String(serie), vol: vol || null, page: +pagina || 0 });
  });
}

function openFolga() {
  if (_folga && !_folga.isDestroyed()) { _folga.show(); _folga.focus(); return; }
  _folga = new BrowserWindow({
    width: 640, height: 640, minWidth: 520, minHeight: 440, autoHideMenuBar: true, title: 'Horário de folga', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _folga.setMenu(null); _auxTema(_folga);
  _folga.loadFile(_rendererFile('folga.html'));
}

function openMixer() {
  if (_mixer && !_mixer.isDestroyed()) { _mixer.show(); _mixer.focus(); return; }
  _mixer = new BrowserWindow({
    width: 440, height: 600, minWidth: 340, minHeight: 360, autoHideMenuBar: true, title: 'Mixer de sons', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _mixer.setMenu(null); _auxTema(_mixer);
  _mixer.loadFile(_rendererFile('mixer.html'));
}

function openModos() {
  if (_modos && !_modos.isDestroyed()) { _modos.show(); _modos.focus(); return; }
  _modos = new BrowserWindow({
    width: 780, height: 560, minWidth: 560, minHeight: 420, autoHideMenuBar: true, title: 'Modos', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _modos.setMenu(null); _auxTema(_modos);
  _modos.loadFile(_rendererFile('modos.html'));
}
function openGatilhos() {
  if (_gatilhos && !_gatilhos.isDestroyed()) {
    if (_gatilhos.isMinimized()) _gatilhos.restore();
    _gatilhos.show(); _gatilhos.focus();
    _gatilhos.webContents.executeJavaScript('window.gatRecarrega && window.gatRecarrega()', true).catch(() => {});
    return;
  }
  _gatilhos = new BrowserWindow({
    width: 780, height: 560, minWidth: 560, minHeight: 420, autoHideMenuBar: true, title: 'Gatilhos', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _gatilhos.setMenu(null); _auxTema(_gatilhos);
  _gatilhos.loadFile(_rendererFile('gatilhos.html'));
  _gatilhos.on('closed', () => { _gatilhos = null; });
}
/* "O que mudou no Du-Du": lista das novidades da atualização (abre sozinha no 1º boot de uma versão nova). */
let _novidades = null, _novDados = [];
function openNovidades(grupos) {
  _novDados = Array.isArray(grupos) ? grupos : [];
  if (_novidades && !_novidades.isDestroyed()) { _novidades.reload(); _novidades.show(); _novidades.focus(); return; }
  _novidades = new BrowserWindow({
    width: 480, height: 560, minWidth: 360, minHeight: 320, autoHideMenuBar: true, title: 'O que mudou no Du-Du', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _novidades.setMenu(null); _auxTema(_novidades);
  _novidades.loadFile(_rendererFile('novidades.html'));
  _novidades.on('closed', () => { _novidades = null; });
}
function getNovidades() {
  let versao = ''; try { versao = require('electron').app.getVersion(); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
  return { versao, grupos: _novDados };
}
function openTokens() {
   if (_tokens && !_tokens.isDestroyed()) { _tokens.show(); _tokens.focus(); return; }
   _tokens = new BrowserWindow({
     width: 440, height: 560, minWidth: 360, minHeight: 320, autoHideMenuBar: true, title: 'Tokens & Créditos', icon: paths.iconPath(), backgroundColor: AUX_BG,
     webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
   });
   _tokens.setMenu(null); _auxTema(_tokens);
   _tokens.loadFile(_rendererFile('tokens.html'));
   _tokens.on('closed', () => { _tokens = null; });
}
 


/* Página "funções" (comando "funções" na barra): o que o Du-Du faz e como pedir. */
let _funcoes = null;
function openFuncoes() {
  if (_funcoes && !_funcoes.isDestroyed()) { _funcoes.show(); _funcoes.focus(); return; }
  _funcoes = new BrowserWindow({
    width: 680, height: 640, minWidth: 480, minHeight: 400, autoHideMenuBar: true, title: 'Funções do Du-Du', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _funcoes.setMenu(null); _auxTema(_funcoes);
  _funcoes.on('closed', () => { _funcoes = null; });
  _funcoes.loadFile(_rendererFile('funcoes.html'));
}

/* ---- Roda de programas (ideia do Lucas, 24/12; feita em 27/12) ----
 * Uma roda em volta do cursor com os programas do Du-Du (os da coluna ao lado da barra e mais alguns). Abre pelo atalho
 * (config roda.atalho, features/roda.js) ou por "roda" na barra; a direção do mouse escolhe, clique abre, Esc fecha.
 * A janela fica criada e escondida depois da 1ª vez, para abrir na hora. config roda.itens = ordem e quais aparecem. */
let _roda = null;
const RODA_LADO = 560;   // 27/12: 420 → 560 para caber o anel de fora (subdivisões)   // a roda (anel de 372 px) com folga para a fatia escolhida crescer
const RODA_PROG = () => Object.assign({}, DOCK_PROG, {
  reguas: () => { try { const R = require('./features/reguas'); R.editar(!R.estado().editando); } catch (e) { require('./utils/aviso-erro').avisa('windows:roda-reguas', e); } },   // réguas por cima da tela: abre o ajuste (28/12)
  reguasLayout: () => { try { require('./features/reguas').comandoRoda('painel'); } catch (e) { require('./utils/aviso-erro').avisa('windows:roda-reguas-layout', e); } },
  tarefas: () => openTarefas(), aparencia: () => openAparencia(), config: () => openConfig(), modos: () => openModos(), editor: () => openEditorBarra(), bancada: () => openBancada(), guardaroupa: () => openGuardaRoupa(),
  mural: () => { try { require('./features/mural').abrir(); } catch (e) { require('./utils/aviso-erro').avisa('windows:roda-mural', e); openTarefas(); } }
});
/* subdivisões da 1ª aba da roda: o Mural mostra os murais (até 8) num anel por fora */
/* comandos do Spotify no anel de fora da roda (pedido do Lucas, 27/12): escolher executa sem abrir o Spotify na frente */
const SP_RODA = [['toggle', 'Tocar / pausar', '⏯️'], ['next', 'Próxima', '⏭️'], ['prev', 'Anterior', '⏮️'], ['like', 'Curtir', '❤️'], ['volMais', 'Volume +', '🔊'], ['volMenos', 'Volume −', '🔉'], ['qual', 'O que está tocando?', '🎵']];
async function _spRoda(c) {
  const sp = require('./features/spotify-bridge'), fala = (t) => { try { require('./features/companion').say(t); } catch (e) { /* esperado: mascote desligado */ } };
  try {
    if (c === 'qual') { const s = await sp.getState(); fala(s && s.st === 'ok' && s.title ? '♪ ' + s.title + (s.artist ? ' — ' + s.artist : '') : 'Nada tocando no Spotify.'); return; }
    if (c === 'volMais' || c === 'volMenos') { const s = await sp.getState(); const v = s && typeof s.vol === 'number' ? s.vol : 50; const r = await sp.command('volume', Math.max(0, Math.min(100, v + (c === 'volMais' ? 10 : -10)))); if (r && !r.ok && r.msg) fala(r.msg); return; }
    const r = await sp.command(c); if (r && r.msg && (!r.ok || c === 'like')) fala(r.msg);
  } catch (e) { require('./utils/aviso-erro').avisa('windows:roda-spotify', e); }
}
function _rodaSubDudu() {
  const s = {};
  try { s.mural = require('./features/mural').lista().slice(0, 8).map((m) => ({ id: 'sub:neb:' + m.id, nome: m.nome, ico: '✨' })); } catch (e) { require('./utils/aviso-erro').avisa('windows:roda-subneb', e); }
  s.spotify = SP_RODA.map((c) => ({ id: 'sub:sp:' + c[0], nome: c[1], ico: c[2] }));   // comandos diretos do Spotify no anel de fora (27/12)
  /* réguas: no anel de fora, ajustar e as predefinições (28/12; ligar/desligar foi para o olho do painel Layout em 29/12) */
  s.gravar = [{ id: 'sub:gt:5', nome: 'Gravar a tela → Eizou (até 2 min)', ico: '🎥' }];
  try { const R = require('./features/reguas'); s.reguas = [{ id: 'sub:rg:ajustar', nome: 'Ajustar as réguas', ico: '✏️' }, { id: 'sub:rg:detectar', nome: 'Detectar perspectiva da tela', ico: '📐' }].concat(R.predefs().slice(0, 6).map((p, i) => ({ id: 'sub:rg:p' + i, nome: p.nome, ico: '📐' }))); } catch (e) { require('./utils/aviso-erro').avisa('windows:roda-subreguas', e); }
  /* 30/12: fatia Réguas / Layout com sub-arco próprio (ícones de linha desenhados na roda) */
  s.reguasLayout = [
    { id: 'sub:rl:mostrar', nome: 'Mostrar / esconder réguas', ico: 'rl:mostrar' },
    { id: 'sub:rl:ajustar', nome: 'Alternar modo ajustar', ico: 'rl:ajustar' },
    { id: 'sub:rl:realinhar', nome: 'Realinhar com 2 cliques', ico: 'rl:realinhar' },
    { id: 'sub:rl:pontos', nome: 'Alternar pontos de fuga', ico: 'rl:pontos' },
    { id: 'sub:rl:acompanhar', nome: 'Ligar / desligar acompanhamento', ico: 'rl:acompanhar' },
    { id: 'sub:rl:painel', nome: 'Abrir painel Layout', ico: 'rl:painel' }
  ];
  return s;
}
const RODA_PADRAO = ['galeria', 'mural', 'diario', 'leitor', 'lembrete', 'spotify', 'bancada', 'reguasLayout'];   // 1ª aba (8); a 2ª são os programas do PC. Tarefas e Configurações saíram em 27/12 (a engrenagem virou botão ao lado da barra)
function rodaItens() {
  const conhecidos = RODA_PROG();
  let l = null; try { l = config.get('roda.itens', null); } catch (_) { l = null; }
  if (!Array.isArray(l) || !l.length) l = RODA_PADRAO;
  /* uma vez (27/12): tira Tarefas e Configurações de uma roda já salva, e completa as vagas com o padrão novo */
  else if (!config.get('roda.semConfig', false)) {
    l = l.filter((k) => k !== 'config' && k !== 'tarefas');
    for (const k of RODA_PADRAO) if (l.length < 8 && !l.includes(k)) l.push(k);   // completar o padrão: só até a 1ª página
    try { config.set('roda.itens', l); config.set('roda.semConfig', true); } catch (e) { _avisaErro('windows:942', e); }
  }
  /* 30/12: Réguas / Layout entra na 1ª página no lugar de Guarda-roupa (que continua no "+"); quem já tem roda salva
   * recebe a troca uma vez, sem perder as páginas do PC. */
  if (!config.get('roda.reguasLayout', false)) {
    if (!l.includes('reguasLayout')) {
      const ig = l.indexOf('guardaroupa');
      if (ig >= 0) l[ig] = 'reguasLayout';
      else if (l.length < 8) l.push('reguasLayout');
      else if (l.length) l[7] = 'reguasLayout';
    }
    try { config.set('roda.itens', l); config.set('roda.reguasLayout', true); } catch (e) { _avisaErro('windows:953', e); }
  }
  return [...new Set(l.map(String))].filter((k) => conhecidos[k]).slice(0, 32);   // até 4 páginas de 8
}
function _criaRoda() {
  const win = new BrowserWindow({
    width: RODA_LADO, height: RODA_LADO, transparent: true, frame: false, resizable: false, maximizable: false, minimizable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false }
  });
  win.setMenu(null);
  _auxTema(win);
  win.loadFile(paths.rendererHtml('roda', 'index.html')).catch((e) => console.error('[windows] roda/index.html:', e.message));
  win.on('blur', () => { if (_rodaMenuAberto) return; if (!win.isDestroyed() && win.isVisible()) win.hide(); });   // clicou fora: fecha (menos com o menu do "+" aberto)
  win.on('closed', () => { _roda = null; });
  return win;
}
function openRoda() {
  if (!_roda || _roda.isDestroyed()) _roda = _criaRoda();
  if (_roda.isVisible()) { _roda.hide(); return; }   // atalho de novo: fecha
  const p = screen.getCursorScreenPoint();
  const ctx = _rodaContexto(p);   // em cima da Galeria, Mural, Tarefas ou Diário: ações daquele programa
  const wa = screen.getDisplayNearestPoint(p).workArea;
  /* opção "roda fixa no meio da tela" (ideia de um amigo do Lucas, 27/12): a janela cobre a tela e a roda fica no centro;
   * a direção continua contando a partir de onde o mouse estava */
  const fixo = config.get('roda.fixo', false) === true;
  const x = fixo ? wa.x : Math.round(Math.max(wa.x, Math.min(wa.x + wa.width - RODA_LADO, p.x - RODA_LADO / 2)));
  const y = fixo ? wa.y : Math.round(Math.max(wa.y, Math.min(wa.y + wa.height - RODA_LADO, p.y - RODA_LADO / 2)));
  _roda.setBounds(fixo ? { x, y, width: wa.width, height: wa.height } : { x, y, width: RODA_LADO, height: RODA_LADO });
  _roda.setAlwaysOnTop(true, 'screen-saver', 2);
  const manda = (pc) => { try { if (!_roda.isDestroyed()) _roda.webContents.send('note:theme', _temaMenus()); } catch (e) { require('./utils/aviso-erro').avisa('windows:805', e); }   // a roda fica criada e escondida: manda o estilo atual da barra a cada abertura
    try { if (!_roda.isDestroyed()) _roda.webContents.send('roda:abre', { icones: _rodaIcones(), subDudu: _rodaSubDudu(), itens: rodaItens(), pc: pc || [], ctx, cx: p.x - x, cy: p.y - y, fixo }); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ } };
  const pronto = (fn) => { if (_roda.webContents.isLoading()) _roda.webContents.once('did-finish-load', fn); else fn(); };
  let pcRoda = null; try { pcRoda = require('./features/roda'); } catch (_) { pcRoda = null; }
  if (pcRoda) pcRoda.pcComIcones().then((pc) => pronto(() => manda(pc)), () => pronto(() => manda([]))); else pronto(() => manda([]));
  _roda.show(); _roda.focus();
}
/* "+" numa vaga vazia da roda (27/12): um menu na hora com o que dá para pôr ali — na aba Du-Du, os programas do Du-Du
 * que ainda não estão na roda; na aba PC, os programas que o Du-Du já conhece e "Escolher outro…". Depois a roda abre
 * de novo, já com o programa novo. */
let _rodaMenuAberto = false;
function rodaAdicionar(d) {
  const { Menu, dialog } = require('electron');
  const aba = d && d.aba, reabre = () => { try { if (_roda && !_roda.isDestroyed()) _roda.hide(); } catch (_) { /* esperado: janela fechando */ } setTimeout(openRoda, 60); };
  let modelo = [];
  if (aba === 'dudu') {
    const conhecidos = RODA_PROG(), ativos = rodaItens();
    modelo = (Array.isArray(d.opcoes) ? d.opcoes : []).filter((o) => o && conhecidos[o.id] && !ativos.includes(o.id)).slice(0, 30)
      .map((o) => ({ label: String(o.nome || o.id).slice(0, 40), click: () => { rodaSalvar(ativos.concat(o.id)); reabre(); } }));
    if (!modelo.length) modelo = [{ label: 'Todos os programas do Du-Du já estão na roda', enabled: false }];
  } else if (aba === 'pc') {
    const roda = require('./features/roda'), atuais = roda.pcLer(), tem = new Set(atuais.map((x) => x.caminho.toLowerCase()));
    const poe = (caminho, nome) => { roda.pcSalvar(atuais.concat({ caminho, nome })); reabre(); };
    const mapeados = Object.entries(config.get('programs', {}) || {}).filter(([, c]) => typeof c === 'string' && c && !tem.has(c.toLowerCase())).slice(0, 25);
    modelo = mapeados.map(([nome, caminho]) => ({ label: String(nome).slice(0, 40), click: () => poe(caminho, nome) }));
    if (modelo.length) modelo.push({ type: 'separator' });
    modelo.push({ label: 'Escolher outro programa…', click: async () => {
      const r = await dialog.showOpenDialog({ title: 'Escolha um programa para a roda', properties: ['openFile'], filters: [{ name: 'Programas e atalhos', extensions: ['exe', 'lnk', 'bat', 'cmd'] }] });
      if (!r.canceled && r.filePaths.length) poe(r.filePaths[0]); else reabre();
    } });
  } else return;
  try { _rodaMenuAberto = true; Menu.buildFromTemplate(modelo).popup({ window: _roda, callback: () => { setTimeout(() => { _rodaMenuAberto = false; }, 150); } }); } catch (e) { _rodaMenuAberto = false; require('./utils/aviso-erro').avisa('windows:roda-adicionar', e); }
}
/* Ícones personalizados na roda (27/12, ideia do NJ: "no Krita dá pra trocar as imagens dos pincéis"): botão direito
 * numa fatia → escolher uma imagem. A cópia fica em AppData\roda-icones e o config roda.icones guarda { id: arquivo }. */
const _icoCache = new Map();   // arquivo -> { m: mtime, d: data URL }
function _rodaIcones() {
  const fs = require('fs'), out = {}, mapa = config.get('roda.icones', {}) || {};
  for (const [id, arq] of Object.entries(mapa)) {
    try {
      const st = fs.statSync(arq), c = _icoCache.get(arq);
      if (c && c.m === st.mtimeMs) { out[id] = c.d; continue; }
      const ext = (require('path').extname(arq).slice(1).toLowerCase() || 'png').replace('jpg', 'jpeg');
      const d = 'data:image/' + (ext === 'svg' ? 'svg+xml' : ext) + ';base64,' + fs.readFileSync(arq).toString('base64');
      _icoCache.set(arq, { m: st.mtimeMs, d }); out[id] = d;
    } catch (e) { require('./utils/aviso-erro').avisa('windows:roda-icone-ler', e); }
  }
  return out;
}
/** Botão direito numa filha do anel (site/pasta): menu com tirar e adicionar. Devolve 'tirar' | 'add' | null. */
function rodaSubMenu(nome, tipo) {
  const { Menu } = require('electron');
  return new Promise((ok) => {
    let escolha = null;
    const modelo = [
      { label: 'Tirar “' + String(nome || '').slice(0, 40) + '” da roda', click: () => { escolha = 'tirar'; } },
      { label: tipo === 'pasta' ? 'Adicionar outra pasta…' : 'Adicionar outro site…', click: () => { escolha = 'add'; } }
    ];
    try { _rodaMenuAberto = true; Menu.buildFromTemplate(modelo).popup({ window: _roda, callback: () => { setTimeout(() => { _rodaMenuAberto = false; ok(escolha); }, 30); } }); }
    catch (e) { _rodaMenuAberto = false; require('./utils/aviso-erro').avisa('windows:roda-sub-menu', e); ok(null); }
  });
}
/* "print de vídeo" (28/12): grava um pedaço da tela e abre o GIF no Eizou (que pergunta como estudar) */
function gravarTelaParaEizou(segundos) {
  return require('./features/gravar-tela').gravar({ segundos: segundos || 5, abrir: (arq) => openBancada([arq]) })
    .then((r) => { if (r && !r.ok && !r.cancelado && r.msg) { try { require('./features/companion').say(r.msg); } catch (e) { /* esperado: mascote desligado */ } } return r; });
}
/* a tela Ícones (features/icones.js) trocou um ícone de programa: roda e coluna de programas releem */
function rodaIconesMudou() { const m = _rodaIcones(); for (const w of [_roda, _dock]) { try { if (w && !w.isDestroyed()) w.webContents.send('roda:icones', m); } catch (e) { _avisaErro('windows:1051', e); } } }
/* ---- tela Ícones (28/12): todos os ícones do estilo, trocar por um seu, pacote .zip ---- */
let _icones = null;
function openIcones() {
  if (_icones && !_icones.isDestroyed()) { _icones.show(); _icones.focus(); return; }
  _icones = new BrowserWindow({ width: 760, height: 640, minWidth: 520, minHeight: 420, autoHideMenuBar: true, title: 'Ícones', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false } });
  _icones.setMenu(null); _auxTema(_icones);
  _icones.loadFile(_rendererFile('icones.html'));
  _icones.on('closed', () => { _icones = null; });
}
function rodaIconeMenu(id, nome, win) {
  const { Menu, dialog, app } = require('electron'), fs = require('fs'), path = require('path');
  if (!id || id === 'pc:+') return;
  const mapa = Object.assign({}, config.get('roda.icones', {}) || {});
  const dono = win && !win.isDestroyed() ? win : _roda;   // roda ou coluna de programas (os dois usam os mesmos ícones)
  const avisa = () => { const m = _rodaIcones(); for (const w of [_roda, _dock]) { try { if (w && !w.isDestroyed()) w.webContents.send('roda:icones', m); } catch (e) { require('./utils/aviso-erro').avisa('windows:roda-icone-avisa', e); } } };
  const modelo = [
    { label: 'Trocar o ícone' + (nome ? ' de ' + nome : '') + '…', click: async () => {
      _rodaMenuAberto = true;
      const r = await dialog.showOpenDialog(dono && !dono.isDestroyed() ? dono : undefined, { title: 'Imagem para o ícone' + (nome ? ' de ' + nome : ''), properties: ['openFile'], filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'ico'] }] });
      setTimeout(() => { _rodaMenuAberto = false; }, 150);
      if (r.canceled || !r.filePaths.length) return;
      try {
        const src = r.filePaths[0], dir = path.join(app.getPath('userData'), 'roda-icones');
        if (fs.statSync(src).size > 5 * 1024 * 1024) { dialog.showMessageBox({ type: 'info', message: 'Essa imagem é grande demais para um ícone (até 5 MB).' }); return; }
        fs.mkdirSync(dir, { recursive: true });
        const dest = path.join(dir, id.replace(/[^a-z0-9_-]/gi, '_').slice(0, 80) + '-' + Date.now().toString(36) + path.extname(src).toLowerCase());
        fs.copyFileSync(src, dest);
        mapa[id] = dest; config.set('roda.icones', mapa); avisa();
      } catch (e) { require('./utils/aviso-erro').avisa('windows:roda-icone-trocar', e); }
    } },
    { label: 'Voltar ao ícone padrão', enabled: !!mapa[id], click: () => { delete mapa[id]; config.set('roda.icones', mapa); avisa(); } },
    { type: 'separator' },
    /* tirar da roda (Lucas, 28/12): programa do PC sai da lista; programa do Du-Du sai da roda (dá para pôr de volta pelo "+") */
    { label: 'Tirar' + (nome ? ' ' + nome : '') + ' da roda', click: () => {
      const reabre = () => { try { if (_roda && !_roda.isDestroyed()) _roda.hide(); } catch (_) { /* esperado: janela fechando */ } setTimeout(openRoda, 60); };
      if (/^pc:\d+$/.test(id)) { require('./features/roda').pcTirar(+id.slice(3)); reabre(); return; }
      const ativos = rodaItens(); if (!ativos.includes(id)) return;
      if (ativos.length <= 1) { dialog.showMessageBox({ type: 'info', message: 'A roda precisa de pelo menos um programa do Du-Du.' }); return; }
      rodaSalvar(ativos.filter((k) => k !== id)); reabre();
    } }
  ];
  try { _rodaMenuAberto = true; Menu.buildFromTemplate(modelo).popup({ window: dono, callback: () => { setTimeout(() => { _rodaMenuAberto = false; }, 150); } }); } catch (e) { _rodaMenuAberto = false; require('./utils/aviso-erro').avisa('windows:roda-icone-menu', e); }
}
/** Configurações → ordem da 1ª aba: todos os programas que a roda conhece, os escolhidos primeiro (na ordem), depois os outros. */
function rodaTodos() {
  const ativos = rodaItens(), todos = Object.keys(RODA_PROG());
  return ativos.map((id) => ({ id, ativo: true })).concat(todos.filter((k) => !ativos.includes(k)).map((id) => ({ id, ativo: false })));
}
function rodaSalvar(ids) {
  const conhecidos = RODA_PROG();
  const L = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter((k) => conhecidos[k]).slice(0, 32);
  config.set('roda.itens', L.length ? L : null);
  return rodaTodos();
}
/* Roda em cima de uma janela do Du-Du (pedido do Lucas, 27/12): a 1ª aba vira as ações daquele programa. */
const RODA_ACOES = {
  galeria: { nome: 'Galeria', win: () => _galeria, acoes: [['aleatorio', 'Embaralhar', '🔀'], ['parecidas', 'Parecidas com a escolhida', '🔍'], ['nebulosa', 'Mandar para o Mural', '✨'], ['favoritar', 'Favoritar a escolhida', '⭐'], ['ocultar', 'Ocultar a escolhida', '🙈'], ['board', 'Board', '📋'], ['tudo', 'Ver tudo', '🖼️'], ['estilos', 'Descobrir estilos', '🎨']] },
  mural: { nome: 'Mural', win: () => _mural, acoes: [['nota', 'Nota', '📝'], ['tarefas', 'Lista de tarefas', '☑️'], ['seta', 'Seta', '↗️'], ['arquivo', 'Imagem ou arquivo', '🖼️'], ['galeria', 'Imagens da Galeria', '🗃️'], ['cabe', 'Caber tudo', '⤢'], ['exportar', 'Exportar imagem', '📤'], ['guia', 'Como usar', '❔']] },
  tarefas: { nome: 'Tarefas', win: () => _tarefas, acoes: [['hoje', 'Hoje', '📅'], ['quadro', 'Quadro', '🗂️'], ['ano', 'Ano', '🗓️'], ['listas', 'Listas', '📋'], ['pagina', 'Página do projeto', '📄'], ['nebulosa', 'Mural do projeto', '✨']] },
  bancada: { nome: 'Eizou', win: () => _bancada, acoes: [['caneta', 'Caneta', '🖊️'], ['borracha', 'Borracha', '🧽'], ['balde', 'Balde', '🪣'], ['laco', 'Laço', '➰'], ['desfaz', 'Desfazer', '↩️'], ['qNovo', 'Quadro novo', '🎞️'], ['tocar', 'Tocar / parar', '▶️'], ['cebola', 'Cebola', '🧅']] },
  diario: { nome: 'Diário', win: () => _diario, acoes: [['nova', 'Nova entrada', '✍️'], ['hoje', 'Hoje', '📅'], ['metas', 'Metas', '🎯'], ['trancar', 'Trancar', '🔒']] }
};
function _rodaContexto(p) {
  if (config.get('roda.contexto', true) === false) return null;
  /* 1º: a janela do Du-Du que está em foco (a de cima). Antes valia a 1ª da lista com o mouse dentro, e a Galeria
     escondida atrás da Bancada ganhava (27/12). Se o foco está em outra janela (do Du-Du ou de outro programa), não
     adivinha pelas janelas de trás. */
  const foco = BrowserWindow.getFocusedWindow();
  if (foco && foco !== _roda) {
    for (const [k, d] of Object.entries(RODA_ACOES)) { if (d.win() === foco) return { prog: k, nome: d.nome, acoes: d.acoes.map(([id, nome, ico]) => ({ id: 'acao:' + k + ':' + id, nome, ico })) }; }
    return null;
  }
  for (const [k, d] of Object.entries(RODA_ACOES)) {
    const w = d.win();
    if (!w || w.isDestroyed() || !w.isVisible() || w.isMinimized()) continue;
    const b = w.getBounds();
    if (p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height) return { prog: k, nome: d.nome, acoes: d.acoes.map(([id, nome, ico]) => ({ id: 'acao:' + k + ':' + id, nome, ico })) };
  }
  return null;
}
function rodaEscolhe(id) {
  if (_roda && !_roda.isDestroyed()) _roda.hide();
  if (id === 'pc:+') { openSettings(); return; }   // 2ª aba vazia: escolher os programas
  const ma = /^acao:(\w+):(\w+)$/.exec(String(id));
  if (ma && RODA_ACOES[ma[1]]) { const w = RODA_ACOES[ma[1]].win(); if (w && !w.isDestroyed()) { w.show(); w.focus(); w.webContents.send('roda:acao', ma[2]); } return; }
  if (/^pc:\d+$/.test(String(id))) { require('./features/roda').pcAbrir(String(id).slice(3)); return; }
  const ms = /^sub:pc:(\d+):(\d+)$/.exec(String(id)); if (ms) { require('./features/roda').subAbrir(ms[1], ms[2]); return; }   // subdivisão (site/pasta)
  const mn = /^sub:neb:([a-z0-9_-]+)$/i.exec(String(id)); if (mn) { openMural(mn[1]); return; }
  if (id === 'sub:gt:5') { gravarTelaParaEizou(5); return; }
  const mrg = /^sub:rg:(ajustar|detectar|p(\d))$/.exec(String(id)); if (mrg) { try { const R = require('./features/reguas'); if (mrg[1] === 'ajustar') R.editar(true); else if (mrg[1] === 'detectar') R.detectar(); else { R.usarPredef(+mrg[2]); R.mostrar(true); } } catch (e) { require('./utils/aviso-erro').avisa('windows:roda-rg', e); } return; }
  const mrl = /^sub:rl:(mostrar|ajustar|realinhar|pontos|acompanhar|painel)$/.exec(String(id)); if (mrl) { try { require('./features/reguas').comandoRoda(mrl[1]); } catch (e) { require('./utils/aviso-erro').avisa('windows:roda-rl', e); } return; }
  const msp = /^sub:sp:(toggle|next|prev|like|volMais|volMenos|qual)$/.exec(String(id)); if (msp) { _spRoda(msp[1]); return; }   // comando do Spotify   // subdivisão do Mural
  const f = RODA_PROG()[String(id || '')];
  if (f) f();
}
function rodaFecha() { if (_roda && !_roda.isDestroyed()) _roda.hide(); }

function openTarefas() {
  if (_tarefas && !_tarefas.isDestroyed()) { _tarefas.show(); _tarefas.focus(); return; }
  _tarefas = new BrowserWindow({
    width: 820, height: 680, minWidth: 460, minHeight: 420, autoHideMenuBar: true, title: 'Tarefas', icon: paths.iconPath(), backgroundColor: AUX_BG,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _tarefas.setMenu(null); _auxTema(_tarefas);
  _tarefas.loadFile(_rendererFile('tarefas.html'));
}

/* Texto: pegar texto da tela, traduzir e corrigir inglês (features/texto.js). Já aberta: só traz o texto novo. */
function openTexto() {
  if (_texto && !_texto.isDestroyed()) {
    if (_texto.isMinimized()) _texto.restore();
    _texto.show(); _texto.focus();
    _texto.webContents.executeJavaScript('window.textoRecebe && window.textoRecebe()', true).catch(() => {});
    return;
  }
  _texto = new BrowserWindow({
    width: 560, height: 560, minWidth: 420, minHeight: 420, autoHideMenuBar: true, title: 'Texto — Du-Du', icon: paths.iconPath(), backgroundColor: AUX_BG,
    alwaysOnTop: true,   // fica por cima do programa de onde o texto veio
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _texto.setMenu(null); _auxTema(_texto);
  _texto.loadFile(_rendererFile('texto.html'));
  _texto.on('closed', () => { _texto = null; });
}

/* Correções de inglês: abre (ou atualiza) sem tirar o foco do programa onde você está escrevendo; foco=true quando
 * pedida pela barra ("ver correções"). */
function openCorrecoes(foco) {
  if (_correcoes && !_correcoes.isDestroyed()) {
    _correcoes.webContents.executeJavaScript('window.correcoesRecarrega && window.correcoesRecarrega()', true).catch(() => {});
    if (_correcoes.isMinimized()) _correcoes.restore();
    if (foco) { _correcoes.show(); _correcoes.focus(); } else if (!_correcoes.isVisible()) _correcoes.showInactive();
    return;
  }
  _correcoes = new BrowserWindow({
    width: 560, height: 640, minWidth: 380, minHeight: 360, autoHideMenuBar: true, title: 'Correções de inglês — Du-Du', icon: paths.iconPath(), backgroundColor: AUX_BG,
    show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _correcoes.setMenu(null); _auxTema(_correcoes);
  _correcoes.loadFile(_rendererFile('correcoes.html'));
  _correcoes.once('ready-to-show', () => { if (!_correcoes || _correcoes.isDestroyed()) return; if (foco) { _correcoes.show(); _correcoes.focus(); } else _correcoes.showInactive(); });
  _correcoes.on('closed', () => { _correcoes = null; });
}

let _programas = null;
function openProgramas() {
   if (_programas && !_programas.isDestroyed()) { _programas.show(); _programas.focus(); return; }
   _programas = new BrowserWindow({
     width: 760, height: 600, minWidth: 500, minHeight: 400, autoHideMenuBar: true, title: 'Programas Mapeados', icon: paths.iconPath(), backgroundColor: AUX_BG,
     webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
   });
   _programas.setMenu(null); _auxTema(_programas);
   _programas.on('closed', () => { _programas = null; });
   _programas.loadFile(_rendererFile('programas.html'));
}

/* Garante que a janela flutuante nasça dentro da área de trabalho (workArea), visível e com foco. */
function _dentroDaArea(w, h) {
  const wa = screen.getPrimaryDisplay().workArea;
  return {
    x: Math.max(wa.x, Math.min(wa.x + wa.width - w, wa.x + wa.width - w - 20)),
    y: Math.max(wa.y, Math.min(wa.y + wa.height - h, wa.y + wa.height - h - 20))
  };
}

function getSpotify() { return _spotifyWin; }

/* ✕ do mini player: fecha só a janela do Spotify. */
function closeSpotify() {
  if (_spotifyWin && !_spotifyWin.isDestroyed()) _spotifyWin.close();
  _spotifyWin = null;
}

/* ✦ liga/desliga o vidro: transparent/material só valem na criação, então recria a janela na mesma posição. */
function reopenSpotify() {
  const w = _spotifyWin;
  if (!w || w.isDestroyed()) return;
  try { const b = w.getBounds(); state.set('spotPos', { x: b.x, y: b.y }); } catch (e) { _avisaErro('windows:1231', e); }
  _spotifyWin = null;
  w.destroy();
  setTimeout(openSpotify, 80);
}

function openSpotify() {
  if (_spotifyWin && !_spotifyWin.isDestroyed()) { _mostra(_spotifyWin); return; }
  /* medidas do player da v1: expandido 280x340 (mínimo 200x200); minimizado = faixa de 56 px (nome + ⏮ ⏯ ⏭), largura >= 160 (mínimo 100x20) */
  const szr = state.get('spotSize', null);
  const sz = (szr && isFinite(szr.w) && isFinite(szr.h)) ? szr : { w: 280, h: 340 };
  const mini = !!state.get('spotMini', false);
  const W = Math.max(mini ? 160 : 200, sz.w), H = mini ? 56 : sz.h;   // minimizado: nome + ⏮ ⏯ ⏭ (mesma altura do sp:mini)
  const sp0 = state.get('spotPos', null), p = (sp0 && isFinite(sp0.x) && isFinite(sp0.y)) ? sp0 : _dentroDaArea(W, H);
  /* vidro borrado Aero/Acrylic (✦): só no Windows; desligado = vidro transparente liso */
  const bloom = !!state.get('spotBloom', false) && process.platform === 'win32';
  _spotifyWin = new BrowserWindow({
    width: W, height: H, x: Math.round(p.x), y: Math.round(p.y), frame: false,
    ...(bloom ? { transparent: false, backgroundColor: '#00000000', backgroundMaterial: 'acrylic', roundedCorners: true } : { transparent: true }),
    resizable: !mini, minWidth: mini ? 100 : 200, minHeight: mini ? 20 : 200,
    show: !_emJogo(),   // em jogo: aparece sem foco no ready-to-show
    /* estas opções estavam presas no comentário da linha acima: o player aparecia na barra de tarefas, com sombra e maximizável */
    maximizable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, icon: paths.iconeDe('spotify'),
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _naBandeja(_spotifyWin, 'spotify', 'Gadget do Spotify');
  if (bloom) { try { _spotifyWin.setBackgroundMaterial('acrylic'); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ } }
  _spotifyWin.setMenu(null);
  _spotifyWin.setAlwaysOnTop(true, state.get('spotPin', false) ? 'screen-saver' : 'floating');
  _spotifyWin.on('moved', () => { try { const b = _spotifyWin.getBounds(); state.set('spotPos', { x: b.x, y: b.y }); } catch (e) { _avisaErro('windows:1260', e); } });
  _spotifyWin.on('closed', () => { _spotifyWin = null; });
  try { require('./game/game-overlay').registerFlutuante(_spotifyWin); } catch (e) { _avisaErro('windows:1262', e); }   // em jogo: não rouba foco nem clique
  _spotifyWin.once('ready-to-show', () => { if (_spotifyWin && !_spotifyWin.isDestroyed()) _mostra(_spotifyWin); });
  _temaGadget(_spotifyWin);
  _spotifyWin.loadFile(_rendererFile('spotify.html'))
    .catch(e => console.error('[windows] spotify.html:', e.message));
}

function openReiniciar(titulo, acao, modo, sub) {
  if (_reiniciar && !_reiniciar.isDestroyed()) { _reiniciar.close(); }
  const wa = screen.getPrimaryDisplay().workArea, W = 360, H = 240;
  _reiniciar = new BrowserWindow({
    width: W, height: H, x: Math.round(wa.x + (wa.width - W) / 2), y: Math.round(wa.y + (wa.height - H) / 2),
    frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  const w = _reiniciar;
  w.setMenu(null);
  w.on('closed', () => { if (_reiniciar === w) _reiniciar = null; });
  w.setAlwaysOnTop(true, 'screen-saver');
  const query = {};
  /* reiniciar o Du-Du: pergunta com o apelido ("RESTART, LIL???"), como na saudação */
  if (titulo === 'RESTART???') {
    const nick = String(config.get('user.nickname', '') || state.get('nomeUsuario', '') || '').trim().split(/\s+/)[0] || '';
    if (nick) titulo = 'RESTART, ' + nick.toUpperCase().slice(0, 14) + '???';
  }
  if (titulo) query.t = String(titulo).slice(0, 60);
  if (modo) query.m = modo;
  if (sub) query.s = String(sub).slice(0, 40);
  /* segue o estilo da barra: manda o tema quando a página carregar (antes ninguém mandava "rs:theme" e ficava
   * sempre o vermelho padrão) */
  w.webContents.once('did-finish-load', () => {
    try {
      if (w.isDestroyed()) return;
      const { buildLook } = require('./utils/bar-look');
      w.webContents.send('rs:theme', buildLook(String(state.get('barEstilo') || config.get('appearance.style', 'cmin'))));
    } catch (e) { _avisaErro('windows:1297', e); }
  });
  _reiniciar.loadFile(_rendererFile('reiniciar.html'), { query });   // antes: src/main/renderer/... (não existe): a confirmação de reinício nunca abria
}

/* "NO" / Esc: fecha a janela de confirmação sem fazer nada. */
function closeReiniciar() {
  if (_reiniciar && !_reiniciar.isDestroyed()) _reiniciar.close();
}

function openFab() {
  if (_fab && !_fab.isDestroyed()) return;
  const wa = screen.getPrimaryDisplay().workArea, S = 64;
  _fab = new BrowserWindow({
    width: S, height: S, x: wa.x + wa.width - S - 24, y: wa.y + wa.height - S - 90,
    frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, focusable: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _fab.setAlwaysOnTop(true, 'floating');
  _fab.setMenu(null);
  _fab.loadFile(_rendererFile('fab.html'));
}

let _ytm = null;
/* Mini Player do YouTube Music: janela pequena, sem moldura, sempre por cima (ytmusic.html). */
const _emJogo = () => { try { return require('./game/game-overlay').isGameMode(); } catch (_) { return false; } };
/* Mostra uma janela; durante um jogo, sem tirar o foco dele (o teclado continua no jogo). */
function _mostra(w) {
  const jogo = _emJogo();
  if (jogo) { if (!w.isVisible()) w.showInactive(); return; }
  w.show(); w.focus();
}

/* YouTube Music: abre direto o mini player (faixa de vidro igual à do Spotify, ⏮ ⏯ ⏭ pelas teclas de mídia).
 * O gadget com o site dentro (webview) saiu: o Google bloqueia o login dentro do app, então ele só servia sem conta.
 * A música toca no navegador; o ícone do YouTube Music no mini player abre o site. */
function openYtMusic() { openYtmMini(); }

function closeYtMusic() {
  if (_ytm && !_ytm.isDestroyed()) _ytm.close();
  _ytm = null;
}

/* 📌 do mini player: liga/desliga "sempre por cima". */
function ytmPin(on) {
  if (!_ytm || _ytm.isDestroyed()) return;
  _ytm.setAlwaysOnTop(!!on, 'floating');
}

/* "−" do mini player: recolhe para só a barra (28 px) e expande de volta na altura de antes. */
let _ytmAltura = 0;
function ytmCompacto(on) {
  if (!_ytm || _ytm.isDestroyed()) return;
  const b = _ytm.getBounds();
  if (on) {
    _ytmAltura = b.height > 60 ? b.height : (_ytmAltura || 520);
    _ytm.setMinimumSize(200, 28);
    _ytm.setBounds({ x: b.x, y: b.y, width: b.width, height: 28 });
    _ytm.setResizable(false);
  } else {
    _ytm.setResizable(true);
    _ytm.setBounds({ x: b.x, y: b.y, width: b.width, height: _ytmAltura || 520 });
    _ytm.setMinimumSize(260, 200);
  }
}

/* Busca/playlist pedida pela barra ou voz: abre no navegador (onde está a conta) e mostra o mini player. */
function ytmIr(url) {
  try { if (/^https:\/\/music\.youtube\.com\//.test(String(url))) require('electron').shell.openExternal(url).catch(() => {}); } catch (e) { _avisaErro('windows:1365', e); }
  openYtmMini();
  return true;
}
function ytmAberto() { return !!(_ytm && !_ytm.isDestroyed()); }

/* ---- Mini player do YouTube Music no modo "tocando no navegador" ----
 * Faixa de vidro igual à do Spotify minimizado: nome da música em cima e ⏮ ⏯ ⏭ embaixo (teclas de mídia).
 * A janela completa (com o webview) não pode ficar transparente, por isso esta é uma janela à parte. */
let _ytmMini = null;
function openYtmMini() {
  if (_ytmMini && !_ytmMini.isDestroyed()) { _mostra(_ytmMini); return; }
  const W = 240, H = 56;
  const p0 = state.get('ytmMiniPos', null), p = (p0 && isFinite(p0.x) && isFinite(p0.y)) ? p0 : _dentroDaArea(W, H);
  _ytmMini = new BrowserWindow({
    width: W, height: H, x: Math.round(p.x), y: Math.round(p.y), frame: false, transparent: true,
    resizable: false, maximizable: false, minimizable: false, show: !_emJogo(),
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, icon: paths.iconeDe('ytmusic'),
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _naBandeja(_ytmMini, 'ytmusic', 'Gadget do YouTube Music');
  _ytmMini.setMenu(null);
  _ytmMini.setAlwaysOnTop(true, 'floating');
  _ytmMini.on('moved', () => { try { const b = _ytmMini.getBounds(); state.set('ytmMiniPos', { x: b.x, y: b.y }); } catch (e) { _avisaErro('windows:1388', e); } });
  _ytmMini.on('closed', () => { _ytmMini = null; });
  try { require('./game/game-overlay').registerFlutuante(_ytmMini); } catch (e) { _avisaErro('windows:1390', e); }   // em jogo: não rouba foco nem clique
  _ytmMini.once('ready-to-show', () => { if (_ytmMini && !_ytmMini.isDestroyed()) _mostra(_ytmMini); });
  _temaGadget(_ytmMini);
  _ytmMini.loadFile(_rendererFile('ytm-mini.html'))
    .catch(e => console.error('[windows] ytm-mini.html:', e.message));
}
function closeYtmMini() {
  if (_ytmMini && !_ytmMini.isDestroyed()) _ytmMini.close();
  _ytmMini = null;
}
/** Liga/desliga o modo "tocando no navegador": troca a janela completa pelo mini player (e vice-versa). */
function ytmModoNavegador(on) {
  state.set('ytmNavegador', !!on);
  if (on) { closeYtMusic(); openYtmMini(); }
  else { closeYtmMini(); openYtMusic(); }
  return !!on;
}

function openTimer(info) {
  const id = String(info.id);
  const ex = _timers.get(id);
  if (ex && !ex.isDestroyed()) { ex.show(); return; }
  const wa = screen.getPrimaryDisplay().workArea;
  const w = new BrowserWindow({
    width: 250, height: 84, x: wa.x + wa.width - 280, y: wa.y + 20 + _timers.size * 96,
    frame: false, transparent: true, resizable: false, maximizable: false, skipTaskbar: true,
    alwaysOnTop: true, hasShadow: false, icon: paths.iconPath(),
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  w.setAlwaysOnTop(true, 'floating');
  w.setMenu(null);   // timer: sem barra de menu (já estava)
  w.loadFile(_rendererFile('timer.html'), { query: { id, name: String(info.name || '') } });   // antes: src/main/renderer/... (ERR_FILE_NOT_FOUND)
  w.on('closed', () => {
    if (_timers.get(id) === w) _timers.delete(id);
    broadcast('timer:closed', id);   // o quadro de lembretes tira a marca de "timer aberto"
  });
  _timers.set(id, w);
}

/* Fecha um timer flutuante pelo id (botão ✕ do timer.html). */
function closeTimer(id) {
  const w = _timers.get(String(id));
  if (w && !w.isDestroyed()) w.close();
  _timers.delete(String(id));
}

/* Janela oculta com player.html: é ela que realmente toca o som ambiente (Web Audio/<audio>). */
function getPlayerWin() {
  _playerUsos++; _playerQuietoDesde = 0;
  if (_player && !_player.isDestroyed() && _playerP) return _playerP;
  _player = new BrowserWindow({ show: false, width: 100, height: 100, webPreferences: { preload: PRELOAD, backgroundThrottling: false, contextIsolation: true, nodeIntegration: false, sandbox: false } });
  const w = _player;
  w.on('closed', () => { if (_player === w) { _player = null; _playerP = null; } });   // (antes também zerava _tokens por engano)
  _playerP = w.loadFile(_rendererFile('player.html')).then(() => w);
  return _playerP;
}

/* Barra de comando: mostrar sempre reseta o balão (sai do modo \"só balão\") e põe o foco no input. */
/* Beta Fechada: saudação única (a primeira vez que a barra abre). Marca no state para não repetir. */
function betaSaudacao() {
  try {
    if (state.get('betaSaudou', false)) return null;
    state.set('betaSaudou', true);
    /* antes usava o nome do PC ("Oi, DESKTOP-4F2K9!"): agora o apelido salvo ou o usuário do Windows */
    let host = String(config.get('user.nickname', '') || state.get('nomeUsuario', '') || '').trim();
    if (!host) { try { host = require('os').userInfo().username; } catch (_) { host = ''; } }
    host = host ? host.charAt(0).toUpperCase() + host.slice(1) : 'tudo bem';
    return 'Oi, ' + host + '! Você está na Beta do Du-Du\. Alguns recursos ainda estão em desenvolvimento: a IA em tempo real nos jogos, comandos de voz e overlay pode instabilizar\. Se encontrar problemas, é só digitar "reportar bug" e descrever o que aconteceu\. Quer que eu te chame de outro jeito? Diga “me chama de” e o nome que preferir. Para ver tudo que sei fazer, digite “funções”.';
  } catch (_) { return null; }
}

/* Coloca a janela ACIMA de jogos em tela cheia / sem borda (mesmo nível do main.js antigo):
 * setAlwaysOnTop(true, 'screen-saver') + setVisibleOnAllWorkspaces(visibleOnFullScreen). */
function raiseOverlay(win) {
  try {
    if (!win || win.isDestroyed()) return;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch (e) { _avisaErro('windows:1468', e); }
}

/* Chamado antes de mostrar a barra (ex.: "tema aleatório a cada vez que a barra abre", ipc/janelas-v1.js). */
let _antesDeAbrir = null;
function setAntesDeAbrirBarra(fn) { _antesDeAbrir = typeof fn === 'function' ? fn : null; }

function showCommand(opts) {
  const manter = !!(opts && opts.manter);   // true: só mostra (não limpa a barra; ex.: ouviu "Dudu" e está escrito "Pois não?")
  const c = _command;
  if (!c || c.isDestroyed()) return;
  if (!manter && _antesDeAbrir && !c.isVisible()) {
    try { _antesDeAbrir(); } catch (e) { require('./utils/aviso-erro').avisa('windows:1078', e); }
  }
  c.setAlwaysOnTop(true, 'screen-saver', 1);   // nível 1: acima do LoL Borderless no Windows 11
  c.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  c.show();
  let junto = false;
  if (opts && opts.junto) {   // modo companheiro: a barra de verdade abre colada no mascote (em cima dele)
    try {
      const bx = require('./features/companion').caixaBoneco();
      if (bx) {
        const wa = screen.getDisplayNearestPoint({ x: Math.round(bx.x + bx.w / 2), y: Math.round(bx.y) }).workArea;
        const [w] = c.getSize();
        const p = Object.assign({ x: DOCK_M, y: DOCK_M, w: w - DOCK_M * 2, h: 58 }, _barPill || {});
        let x = Math.round(bx.x + bx.w / 2 - (p.x + p.w / 2));
        let y = Math.round(bx.y - 8 - (p.y + p.h));   // painel da barra logo acima da cabeça
        x = Math.max(wa.x - p.x, Math.min(x, wa.x + wa.width - p.x - p.w));
        y = Math.max(wa.y - p.y, Math.min(y, wa.y + wa.height - p.y - p.h));
        c.setPosition(x, y);
        junto = true;
      }
    } catch (e) { _avisaErro('windows:1500', e); }
  }
  if (!junto) try {   // abre no monitor onde está o cursor, no mesmo ponto do main.js antigo
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const w = c.getSize()[0];
    c.setPosition(Math.round(wa.x + (wa.width - w) / 2), Math.round(wa.y + wa.height * 0.22));
  } catch (e) { _avisaErro('windows:1506', e); }
  c.moveTop();
  c.setAlwaysOnTop(true, 'screen-saver', 1);   // reafirma depois de mostrar/focar
  c.moveTop();
  c.focus();
  if (manter) return;
  c.webContents.send('cmd:reset');
  _greetDaily(c);   // saudação só na primeira abertura do dia
  /* o Du-Du notou um problema e sugeriu o relatório (features/vigia-problemas): já vem escrito, é só apertar Enter */
  try { const t = require('./features/vigia-problemas').pegaPendente(); if (t) setTimeout(() => { if (!c.isDestroyed()) c.webContents.send('cmd:preencher', t); }, 150); } catch (_e) { console.warn('[windows] relatório pendente:', _e && _e.message); }
}

const _MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/* Estação do ano no Hemisfério Sul (Brasil): verão 21/12–19/03, outono 20/03–20/06, inverno 21/06–22/09, primavera 23/09–20/12. */
function _estacao(d) {
  const v = (d.getMonth() + 1) * 100 + d.getDate();
  if (v >= 1221 || v <= 319) return 'verão';
  if (v <= 620) return 'outono';
  if (v <= 922) return 'inverno';
  return 'primavera';
}

/* Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
function _pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const dd = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - dd - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
}

/* Feriado / data comemorativa do Brasil para a data (ou '' se não houver). */
function _feriado(d) {
  const ano = d.getFullYear(), mm = d.getMonth() + 1, dd = d.getDate();
  const fixos = {
    '1-1': 'Ano Novo', '21-4': 'Dia de Tiradentes', '1-5': 'Dia do Trabalho', '12-6': 'Dia dos Namorados',
    '7-9': 'Dia da Independência do Brasil', '12-10': 'Dia das Crianças e de Nossa Senhora Aparecida', '31-10': 'Halloween',
    '2-11': 'Finados', '15-11': 'Proclamação da República', '20-11': 'Dia da Consciência Negra',
    '24-12': 'Véspera de Natal', '25-12': 'Natal', '31-12': 'Véspera de Ano Novo'
  };
  if (fixos[dd + '-' + mm]) return fixos[dd + '-' + mm];
  const p = _pascoa(ano), alvo = new Date(ano, mm - 1, dd).getTime(), DIA = 86400000;
  const moveis = [[-47, 'Carnaval'], [-2, 'Sexta-Feira Santa'], [0, 'Páscoa'], [60, 'Corpus Christi']];
  for (const [off, nome] of moveis) {
    if (new Date(p.getFullYear(), p.getMonth(), p.getDate() + off).getTime() === alvo) return nome;
  }
  return '';
}

/* Texto da saudação: "Bom dia, Lil! Agora são 09:00, terça-feira, 21 de abril, outono — hoje é Dia de Tiradentes!" */
function saudacaoTexto(d) {
  d = d || new Date();
  const h = d.getHours();
  const g = h < 5 ? 'Boa madrugada' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  let nick = String(config.get('user.nickname', '') || state.get('nomeUsuario', '') || '').trim();
  if (nick) nick = nick.charAt(0).toUpperCase() + nick.slice(1);
  const hora = String(h).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  let dia = ''; try { dia = d.toLocaleDateString('pt-BR', { weekday: 'long' }); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
  const data = d.getDate() + ' de ' + _MESES[d.getMonth()] + ', ' + _estacao(d);
  const fer = _feriado(d);
  return g + (nick ? ', ' + nick : '') + '! Agora são ' + hora + (dia ? ', ' + dia : '') + ', ' + data +
    (fer ? ' — hoje é ' + fer + '!' : '.');
}

/* Primeira abertura do dia: bom dia/tarde/noite + hora + dia da semana + data + mês + estação (+ feriado) */
function _greetDaily(c, force) {
  try {
    if (!c || c.isDestroyed()) return false;
    if (!force && config.get('bomDia', true) === false) return false;   // "bomDia": false desliga
    const d = new Date();
    const hoje = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    if (!force && state.get('saudouDia', '') === hoje) return false;
    state.set('saudouDia', hoje);
    c.webContents.send('cmd:greet', saudacaoTexto(d), d.getHours() < 5 ? 'sono' : 'feliz');
    return true;
  } catch (_) { return false; }
}

/* Saudação única por inicialização do processo: Beta Fechada (1ª vez) ou saudação do horário.
 * Chamada só pelo index.js no did-finish-load do boot; nunca ao abrir/focar a barra. */
function greetOnBoot(c) {
  if (!c || c.isDestroyed()) return;
  const beta = betaSaudacao();
  if (beta) { c.webContents.send('cmd:greet', beta, 'feliz'); return; }
  _greetDaily(c);
}

function toggleCommand() {
  /* Modo companheiro FORA do jogo: o atalho abre a barra de verdade, no lugar de sempre (com busca, arquivos, lista…;
   * o chat do balão só tinha o Enter). Em jogo continua o chat do companheiro (balão por cima do jogo). */
  try {
    const emJogo = require('./game/game-overlay').isGameMode();
    const comp = require('./features/companion');
    if (!emJogo && comp.ativo() && _companion && !_companion.isDestroyed() && _command && !_command.isDestroyed()) {
      try { comp.garantirVisivel(); } catch (e) { _avisaErro('windows:1602', e); }
      if (_command.isVisible() && _command.isFocused()) { _command.hide(); return; }   // atalho de novo: fecha
      showCommand();   // no lugar de sempre (pedido do Lucas); showCommand({ junto: true }) abre colada no mascote
      return;
    }
    if (require('./features/companion').ativo() && _companion && !_companion.isDestroyed()) {   // inclui o companheiro automático do jogo
      try { require('./features/companion').garantirVisivel(); } catch (e) { _avisaErro('windows:1608', e); }   // o chat abre no boneco: se ele sumiu da tela, volta antes
      raiseOverlay(_companion);
      if (require('./features/companion').openChat() !== false) return;   // não deu para abrir o chat (ex.: em jogo com o companheiro desligado): abre a barra
    }
  } catch (e) { _avisaErro('windows:1612', e); }
  const c = _command;
  if (!c || c.isDestroyed()) return;
  // ✓ SEMPRE chama showCommand(): nunca deixa a barra "presa" fechada
  showCommand();
}

function setCmdPinned(v)  { _cmdPinned = !!v; }
function setCmdRunning(v) { _cmdRunning = !!v; }
function setCmdTour(v)    { _cmdTour = !!v; }
let _talkSeguranca = null;   // se o renderer sumir sem avisar o fim da fala, destrava sozinho
let _talkOcultaT = null;
function setCmdTalk(v) {
  _cmdTalk = !!v;
  clearTimeout(_talkSeguranca); _talkSeguranca = null;
  clearTimeout(_talkOcultaT);   _talkOcultaT = null;
  if (_cmdTalk) {
    _talkSeguranca = setTimeout(() => { _cmdTalk = false; }, 90000);
    return;
  }
  // Fala acabou: se a barra já perdeu o foco durante a fala (clicou fora), ela some agora (com um respiro para o balão)
  _talkOcultaT = setTimeout(() => {
    const w = _command;
    if (w && !w.isDestroyed() && w.isVisible() && !w.isFocused()
        && !_cmdPinned && !_cmdRunning && !_cmdTour && !_cmdTalk && !_cmdTyping) w.hide();
  }, 1600);
}
function setCmdTyping(v)  { _cmdTyping = !!v; }

/* Registra quem quer ser avisado de mudanças (ex.: reconstruir o menu do Tray). */
function onChange(fn) { _onChange = typeof fn === 'function' ? fn : null; }
function emitChange() { try { if (_onChange) _onChange(); } catch (e) { _avisaErro('windows:1643', e); } }


function broadcast(channel, payload) {
  if (channel === 'cmd:theme') { try { pushTemaMenus(); } catch (e) { _avisaErro('windows:1647', e); } }   // o estilo da barra mudou: as janelas de menu acompanham
  const allWins = [_command, _dock, _eng, _companion, _settings, _onboarding, _aparencia, _shortcut, _comandos, _config, _diario, _folga, _mixer, _modos, _tarefas, _programas, _spotifyWin, _notes, _leitor, _reiniciar, _fab, _player, _tokens, _tutorial, _ytm, _ytmMini, _ligaDesliga, _funcoes, _galeria, _texto, _correcoes, _gatilhos, ..._timers.values()];
  for (const win of allWins) {
    try { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
  }
}

/**
 * Hides the onboarding window and shows command + companion windows.
 * Called after the user clicks "Começar a usar".
 */
function showApp() {
  if (_onboarding && !_onboarding.isDestroyed()) _onboarding.hide();
  if (!_command   || _command.isDestroyed())   _command   = _createCommand();
  const compLigado = config.get('compOn', false) === true || state.get('compOn', false) === true;
  if (compLigado && (!_companion || _companion.isDestroyed())) _companion = _createCompanion();
  _command.show();
  // companheiro NUNCA é mostrado enquanto compOn estiver desativado (config é a fonte da verdade)
  if (compLigado && _companion && !_companion.isDestroyed()) _companion.showInactive();
}

/* Garante a janela do companheiro (recria se foi fechada). Retorna a janela. */
function ensureCompanion() {
  if (!_companion || _companion.isDestroyed()) _companion = _createCompanion();
  return _companion;
}

/* Galeria do Du-Du (features/galeria): organizador de imagens das pastas escolhidas + biblioteca do Eagle. */
let _galeria = null, _galeriaConsulta = '';
/* extra: { abrir: id } abre a imagem direto no visualizador; { vista: 'board' } mostra o Board */
let _galeriaExtra = null;
function openGaleria(consulta, extra) {
  _galeriaConsulta = typeof consulta === 'string' ? consulta.slice(0, 200) : '';
  _galeriaExtra = extra && typeof extra === 'object' ? { abrir: extra.abrir ? String(extra.abrir) : undefined, vista: extra.vista === 'board' ? 'board' : undefined } : null;
  if (_galeria && !_galeria.isDestroyed()) {
    if (_galeriaConsulta || _galeriaExtra) { try { _galeria.webContents.send('galeria:consulta', _galeriaConsulta, _galeriaExtra); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ } _galeriaExtra = null; }
    if (_galeria.isMinimized()) _galeria.restore();
    _galeria.show(); _galeria.focus(); return;
  }
  _galeria = new BrowserWindow({
    width: 1180, height: 760, minWidth: 760, minHeight: 480, autoHideMenuBar: true, title: 'Galeria do Du-Du', icon: paths.iconeDe('galeria'), backgroundColor: AUX_BG,
    // sem barra de título, como o Eagle: os botões do Windows ficam por cima do painel da direita (cor ajustada pela janela)
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#232428', symbolColor: '#e9e9ec', height: 39 } } : {}),
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  _naBandeja(_galeria, 'galeria', 'Galeria do Du-Du');
  _galeria.setMenu(null); _auxTema(_galeria);
  _galeria.on('closed', () => { _galeria = null; });
  _temaGadget(_galeria);   // visual da barra (o botão ◐ da galeria alterna com o visual padrão)
  _galeria.loadFile(_rendererFile('galeria.html'));
}
function getGaleria() { return _galeria && !_galeria.isDestroyed() ? _galeria : null; }
/* A janela pede a busca inicial ao carregar (uma vez): "procura refs de espada" na barra abre já filtrado. */
function galeriaConsultaInicial() { const c = _galeriaConsulta; _galeriaConsulta = ''; return c; }
function galeriaExtraInicial() { const x = _galeriaExtra; _galeriaExtra = null; return x; }

function destroyAll() {
  const allWins = [_galeria, _command, _companion, _settings, _onboarding, _aparencia, _shortcut, _comandos, _config, _diario, _folga, _mixer, _modos, _tarefas, _programas, _spotifyWin, _notes, _leitor, _reiniciar, _fab, _player, _tokens, _tutorial, _ytm, _ytmMini, _ligaDesliga, _funcoes, _texto, _correcoes, _gatilhos, ..._timers.values()];
  for (const win of allWins) {
    try { if (win && !win.isDestroyed()) win.destroy(); } catch (_) { /* esperado: janela fechando ou recurso que o Windows não tem */ }
  }
  _command = _companion = _settings = _onboarding = _aparencia = _shortcut = _comandos = _config = _diario = _folga = _mixer = _modos = _tarefas = _programas = _spotifyWin = _notes = _leitor = _reiniciar = _fab = _player = _tokens = _tutorial = _ytm = _ligaDesliga = _funcoes = null;
  _timers.clear();
}

module.exports = { gravarTelaParaEizou, rodaIconesMudou, openIcones,
  garanteNotas,
  createAll, getCommand, getCompanion, getSettings, getOnboarding, openSettings, openOnboarding, showApp, broadcast, destroyAll,
  temaMenus: _temaMenus, openLeitorFlutuante, openQuadros, getQuadros, getMural: () => _mural, soltouNaNebulosa, openEditorBarra, getEditorBarra, openBancada, getBancada, openGuardaRoupa,
  openAparencia, openShortcut, openComandos, openConfig, openLigaDesliga, openDiario, openFolga, openMixer, openModos, openGatilhos, openNovidades, getConfig, getNovidades, openTokens, openTarefas, openTexto, openCorrecoes, openProgramas, openSpotify, reopenSpotify, getSpotify, closeSpotify, openYtMusic, closeYtMusic, ytmPin, ytmCompacto, ytmIr, ytmAberto, openYtmMini, closeYtmMini, ytmModoNavegador, openNotes, getNotes, openFuncoes, betaSaudacao, openLeitor, pushNoteTheme, pushTemaMenus, openReiniciar, closeReiniciar, openFab, openTimer, closeTimer, getPlayerWin,
  openTutorial, closeTutorial, openAprender, preencherBarra, openGaleria, getGaleria, galeriaConsultaInicial, galeriaExtraInicial,
  dockAbrir, engrenagemVer, rodaIconeMenu, rodaSubMenu, iconesProprios: _rodaIcones,
  dockFixar,
  setBarPill,
  dockAltura,
  dockVer,
  liberaEscondidas, raiseOverlay, openMural, openRoda, rodaItens, rodaTodos, rodaSalvar, rodaAdicionar, rodaEscolhe, rodaFecha, showCommand, setAntesDeAbrirBarra, toggleCommand, greetOnBoot, saudacaoTexto, setCmdPinned, setCmdRunning, setCmdTour, setCmdTalk, setCmdTyping, onChange, emitChange, ensureCompanion
};






