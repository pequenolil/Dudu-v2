'use strict';
/**
 * @module index (entry point)
 * @description Du-Du v2 — main process bootstrap.
 *
 * Boot sequence:
 *   1. app.whenReady()
 *   2. config-store.init() + state-store.init()
 *   3. Load .env on first run (importEnv)
 *   4. Create BrowserWindows (windows.createAll)
 *   5. Register IPC handlers (ipc-registry.register)
 *   6. Init feature subsystems (tts, companion, spotify, tarefas, screen-comments)
 *   7. Register global shortcut (Ctrl+Alt+L or saved)
 *   8. Build system-tray icon
 *   9. Show command window (or onboarding if first run)
 *  10. Init auto-updater (silent background check)
 */

/* ---- "Galeria do Du-Du" sozinha (npm run galeria): o programa é outro, só a Galeria — ver src/galeria-app/main.js ---- */
if (process.argv.includes('--galeria')) { require('../galeria-app/main'); return; }   // eslint-disable-line no-unreachable
/* ---- "Bancada" sozinha (npm run bancada): desenho quadro a quadro sem o resto do Du-Du — src/bancada-app/main.js ---- */
if (process.argv.includes('--bancada')) { require('../bancada-app/main'); return; }   // eslint-disable-line no-unreachable

/* ---- Force IPv4 first to avoid IPv6 timeout on Windows ---- */
require('dns').setDefaultResultOrder('ipv4first');

/* ---- Disable Electron security warnings in console ---- */
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';

const path = require('path');
const { app, Tray, Menu, nativeImage, globalShortcut } = require('electron');
/* Instalação em pt-BR mesmo com o Windows em inglês: idioma do Chromium (menus de contexto, diálogos, corretor). */
try { app.commandLine.appendSwitch('lang', 'pt-BR'); } catch (_) {}

/* F1: log rotativo em <userData>/logs/dudu.log (o console continua igual) */
try { require('./utils/logger').instalar(); } catch (_) {}

/* ---- Chromium flags: devem ser definidos ANTES de app.whenReady() ---- */
// Permite que AudioContext / <audio> toque sem gesto prévio do usuário.
// Sem isso, o contexto nasce "suspended" e tocaB64/sfx ficam silenciosos.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

/* ---- Protocolo dudu-asset:// (sprites sem file://, com webSecurity ligado): registro ANTES do ready ---- */
const assetProtocol = require('./utils/asset-protocol');
assetProtocol.registrarEsquema();

/* ---- Permissões de sessão ----
 * O botão de microfone da barra e a escuta por voz precisam de acesso ao microfone
 * (getUserMedia / SpeechRecognition do renderer). Liberamos SÓ mídia (microfone/câmera)
 * e a tela cheia (botão "Tela cheia" do leitor de mangá: requestFullscreen pede a permissão "fullscreen", e
 * negá-la fazia o botão não fazer nada). O resto (notificações, geolocalização, etc.) continua negado. */
function _configuraPermissoes() {
  const { session } = require('electron');
  const ses = session.defaultSession;
  const PERMITIDAS = new Set(['media', 'fullscreen']);
  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(PERMITIDAS.has(permission));
  });
  ses.setPermissionCheckHandler((_webContents, permission) => PERMITIDAS.has(permission));
}

const config      = require('./config-store');
const state       = require('./state-store');
const paths       = require('./utils/paths');
const envImporter = require('./utils/env-importer');
const autoUpdater = require('./utils/auto-updater');

const windows     = require('./windows');
const ipcRegistry = require('./ipc-registry');

const tts         = require('./tts/tts-manager');
const companion   = require('./features/companion');
const spotify     = require('./features/spotify-bridge');
const screenComments = require('./features/screen-comments');
const mixer       = require('./features/sound-mixer');
const skillEngine = require('./skills/skill-engine');
const vozEntrada  = require('./features/voz-entrada');

/* ---- Jogos: detector, acompanhamento (coach) e módulos por jogo ---- */
const gameDetector = require('./game/game-detector');
const gameCoach    = require('./game/game-coach');
const gameOverlay  = require('./game/game-overlay');
const lolModule    = require('./game/lol-module');
const genericGame  = require('./game/generic-game-module');
const rocketModule = require('./game/rocket-module');
const balatroModule = require('./game/balatro-module');
const olheiro      = require('./game/olheiro');
const mlBrain      = require('./ai/ml-brain');
const gameLauncher = require('./features/game-launcher');

/* ---- Single-instance lock ---- */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  console.error('[index] Another instance is running. Quitting.');
  app.quit();
  process.exit(0);
}

/* onde o Du-Du estava quando caiu (utils/rastro) + o gravador de travamentos do Electron (fica só no PC, em
 * <userData>\Crashpad; nada é enviado sozinho) — 28/12 */
const rastro = require('./utils/rastro');
try { rastro.iniciar(); } catch (e) { console.warn('[rastro]', e && e.message); }
try { require('electron').crashReporter.start({ uploadToServer: false, compress: true }); } catch (e) { console.warn('[crash]', e && e.message); }
app.on('will-quit', () => { try { rastro.fechouBem(); } catch (_) { /* esperado: saindo */ } });

app.on('second-instance', () => {
  // Focus command window if user tries to open a second instance
  windows.showCommand();
});

/* ---- Crash-safe uncaught error logger ---- */
process.on('uncaughtException', (err) => {
  const fs = require('fs');
  try {
    fs.appendFileSync(paths.errorLogPath(),
      `[${new Date().toISOString()}] uncaughtException: ${err.stack || err.message}\n`);
  } catch (_) {}
  console.error('[index] uncaughtException:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[index] unhandledRejection:', reason);
});

/* ---- Helper: is first run? ---- */
function _isFirstRun() {
  // If config has never been saved (no _migrated flag and no userNickname set)
  return !config.get('_onboarded');
}

/* ---- Tray ---- */
let _tray = null;

/* helpers reutilizados no menu */
const _loginOpts = () => (app.isPackaged ? {} : { path: process.execPath, args: ['"' + app.getAppPath() + '"'] });
const _loginOn   = () => { try { return !!app.getLoginItemSettings(_loginOpts()).openAtLogin; } catch (_) { return false; } };
const _setLogin  = (on) => { try { app.setLoginItemSettings(Object.assign({ openAtLogin: !!on }, _loginOpts())); } catch (_) {} };

function _buildTrayMenu() {
  if (!_tray || _tray.isDestroyed()) return;
  try {
    const companionFeat = require('./features/companion');
    const skillEng      = require('./skills/skill-engine');
    const fsX           = require('fs');
    const CHAR_EXT      = /\.(png|gif|webp|jpg|jpeg)$/i;

    const toggleCmd = () => windows.toggleCommand();
    const pinned  = () => state.get('pinned', false);
    const setPin  = (on) => {
      state.set('pinned', !!on);
      windows.setCmdPinned(!!on);
      const c = windows.getCommand();
      if (c && !c.isDestroyed()) c.setAlwaysOnTop(!!on, 'screen-saver');
      windows.broadcast('pin:changed', !!on);
    };
    const compOn  = () => state.get('compOn', false);
    const setComp = (on) => {
      if (on) {
        // janela do companheiro fechada? recria e religa antes de mostrar (aparece na hora)
        const cur = windows.getCompanion();
        if (!cur || cur.isDestroyed()) companionFeat.init(windows.ensureCompanion());
        companionFeat.open();
      } else {
        companionFeat.close();
      }
      _buildTrayMenu();
    };

    function _charNames() {
      const out = [];
      try {
        const hidden = [].concat(config.get('appearance.characterHidden', [])).map(s => String(s).toLowerCase());
        for (const f of fsX.readdirSync(paths.personagensDir())) {
          if (!CHAR_EXT.test(f) || f.startsWith('.')) continue;
          const base = f.replace(CHAR_EXT, '');
          if (/_/.test(base)) continue; // variantes (nome_ok.png)
          const nome = base.trim().toLowerCase();
          if (nome && !hidden.includes(nome)) out.push(nome);
        }
        if (companionFeat.roupas3d().length && !hidden.includes('dudu3d')) out.unshift('dudu3d');   // Du-Du 3D (personagens/3d)
      } catch (_) {}
      return [...new Set(out)];
    }
    const curChar   = () => String(state.get('personagem') || config.get('appearance.character', 'aleatorio')).toLowerCase();
    const setChar   = (n) => {
      state.set('personagem', n);
      config.set('appearance.character', n);
      // Empurra o novo personagem para ambas as janelas imediatamente
      companionFeat.syncChar();                     // comp:char ? companion
      companionFeat.pushCharToCommand(windows);     // cmd:char  ? command bar
      _buildTrayMenu();
    };
    const cap       = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const charNames = _charNames();

    const barEstilo  = () => String(state.get('barEstilo') || config.get('appearance.style', 'cmin'));
    const setEstilo  = (s) => {
      state.set('barEstilo', s);
      config.set('appearance.style', s);
      // Monta payload completo igual ao que a barra espera
      const look = _buildLook(s);
      windows.broadcast('cmd:theme', look);         // command bar + settings
      companionFeat.syncTheme(look);                // comp:theme ? companion
      _buildTrayMenu();
    };

    const modos    = state.get('modos', {});
    const modoKeys = Object.keys(modos);
    const modesMenu = modoKeys.length
      ? modoKeys.map(k => ({ label: cap(k), click: () => skillEng.executeById(k).catch(() => {}) }))
      : [{ label: 'Nenhum modo configurado', enabled: false }];

    const charItems = (() => {
      const cur = curChar();
      const items = [
        { label: 'Aleatório',              type: 'radio', checked: cur === 'aleatorio', click: () => setChar('aleatorio') },
        { label: 'Nenhum',                 type: 'radio', checked: cur === 'nenhum',    click: () => setChar('nenhum') }
      ];
      if (charNames.length) {
        items.push({ type: 'separator' });
        for (const n of charNames) items.push({ label: n === 'dudu3d' ? 'Du-Du 3D' : cap(n), type: 'radio', checked: cur === n, click: () => setChar(n) });
        /* roupa do Du-Du 3D (troca só o arquivo: mesmo esqueleto e mesmas animações) */
        const rs = companionFeat.roupas3d();
        if (charNames.includes('dudu3d') && rs.length > 1) {
          const rAtual = String(config.get('appearance.roupa3d', 'marinheiro'));
          items.push({ label: 'Roupa do Du-Du 3D', submenu: rs.map((r) => ({ label: companionFeat.NOMES_ROUPA[r] || r, type: 'radio', checked: rAtual === r,
            click: () => { config.set('appearance.roupa3d', r); if (curChar() !== 'dudu3d') setChar('dudu3d'); else { companionFeat.syncChar(); companionFeat.pushCharToCommand(windows); _buildTrayMenu(); } } })) });
        }
      } else {
        items.push({ label: 'Coloque imagens na pasta "personagens"', enabled: false });
      }
      return items;
    })();

    /* 27/12: menu da bandeja enxuto (pedido do Lucas). O que é ajuste (sempre por cima, iniciar com o Windows, aparência,
     * tutorial) mora nas Configurações; os programas ficam em "Abrir" e as brincadeiras num submenu só. */
    const brinc = [
      { label: 'Partida de tênis (Du-Du × Du-Du)', type: 'checkbox', checked: require('./features/tenis').ativo(), click: () => { require('./features/tenis').alterna(); setTimeout(_buildTrayMenu, 500); } },
      { label: 'Partida de vôlei (2 × 2)', type: 'checkbox', checked: require('./features/volei').ativo(), click: () => { require('./features/volei').alterna(); setTimeout(_buildTrayMenu, 500); } },
      { label: 'Dado D20', type: 'checkbox', checked: require('./features/dado').aberta(), click: () => { const D = require('./features/dado'); if (D.aberta()) D.fechar(); else D.rolar(); setTimeout(_buildTrayMenu, 500); } },
      { label: 'Bolinha de tênis', type: 'checkbox', checked: require('./features/bola').aberta(), click: () => { require('./features/bola').alterna(); setTimeout(_buildTrayMenu, 500); } }
    ];
    const abrir = [
      { label: 'Galeria de referências', click: () => windows.openGaleria() },
      { label: 'Diário',                 click: () => windows.openDiario() },
      { label: 'Lembretes (notas)',      click: () => windows.openNotes() },
      { label: 'Leitor de mangá',        click: () => windows.openLeitor('') },
      { label: 'Texto (da tela, traduzir, corrigir inglês)', click: () => windows.openTexto() },
      { label: 'YouTube Music (mini player)', click: () => windows.openYtMusic() },
      { label: 'Mixer de sons',          click: () => windows.openMixer() },
      { type: 'separator' },
      { label: 'Modos',                  click: () => windows.openModos() },
      { label: 'Liga/Desliga modos',     click: () => windows.openLigaDesliga() },
      { label: 'Gatilhos',               click: () => windows.openGatilhos() },
      { label: 'Lista de comandos',      click: () => windows.openComandos('') },
      { label: 'Programas mapeados',     click: () => windows.openProgramas() },
      { label: 'Tokens & Créditos',      click: () => windows.openTokens() }
    ];
    _tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Mostrar / ocultar', click: toggleCmd },
      { type: 'separator' },
      { label: 'Modo companheiro', type: 'checkbox', checked: compOn(), click: (mi) => setComp(mi.checked) },
      { label: 'Assistir tela (comentar)', type: 'checkbox', checked: screenComments.status().on, click: (mi) => { screenComments.setOn(mi.checked); windows.emitChange(); } },
      _itemPausa(),
      { type: 'separator' },
      { label: 'Abrir', submenu: abrir },
      { label: 'Brincadeiras', submenu: brinc },
      { label: 'Personagem', submenu: charItems },
      { type: 'separator' },
      { label: 'Configurações…', click: () => windows.openConfig() },
      { label: 'Reiniciar o Du-Du…', click: () => windows.openReiniciar('RESTART???') },
      { label: 'Versão publicada / nova…', click: () => { try { require('./features/versao-estavel').escolher().catch((e) => console.error('[index] versao-estavel:', e && e.message)); } catch (e) { console.error('[index] versao-estavel:', e && e.message); } } },   // 28/12: voltar para a última publicada   // F6: pede confirmação, igual ao comando de texto
      { label: 'Sair', click: () => { app.isQuitting = true; app.quit(); } }
    ]));
  } catch (e) {
    console.error('[index] _buildTrayMenu error:', e.message);
  }
}

/* ---- F3: "Pausar por 1 hora" (comentários de tela + modo gamer) ---- */
let _pausaTimer = null;
function _pausaAte() { return Math.max(+state.get('pausa.telaAte', 0) || 0, +state.get('pausa.jogoAte', 0) || 0); }
function _setPausa(ate) {
  state.set('pausa.telaAte', ate);
  state.set('pausa.jogoAte', ate);
  if (_pausaTimer) { clearTimeout(_pausaTimer); _pausaTimer = null; }
  if (ate > Date.now()) _pausaTimer = setTimeout(() => { _pausaTimer = null; _buildTrayMenu(); }, ate - Date.now() + 500);
  _buildTrayMenu();
}
function _itemPausa() {
  const ate = _pausaAte();
  if (ate > Date.now()) {
    const hh = new Date(ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return { label: 'Retomar comentários e modo gamer (pausado até ' + hh + ')', click: () => _setPausa(0) };
  }
  return { label: 'Pausar por 1 hora (tela e modo gamer)', click: () => _setPausa(Date.now() + 3600_000) };
}

/* ---- F2: indicador discreto de captura — o ícone do tray pisca quando um print vai para a IA ---- */
let _piscando = false;
function _piscaTray() {
  if (_piscando || !_tray || _tray.isDestroyed()) return;
  _piscando = true;
  let icone = null;
  try { icone = nativeImage.createFromPath(paths.trayIconPath()); } catch (_) {}
  const vazio = nativeImage.createEmpty();
  let n = 0;
  const t = setInterval(() => {
    try {
      if (!_tray || _tray.isDestroyed()) { clearInterval(t); _piscando = false; return; }
      _tray.setImage(n % 2 === 0 ? vazio : (icone && !icone.isEmpty() ? icone : vazio));
    } catch (_) {}
    if (++n >= 6) { clearInterval(t); _piscando = false; try { if (icone && !icone.isEmpty()) _tray.setImage(icone); } catch (_) {} }
  }, 220);
}

/** Monta o payload de tema completo a partir do estilo e das configurações salvas. */
function _buildLook(estilo) {
  return {
    estilo:  estilo || config.get('appearance.style', 'cmin'),
    cor:     (require('./features/capa-cor').cor() || config.get('appearance.cor', null)),   // "Cor da música": a cor da capa do Spotify, se ligada
    cor2:    config.get('appearance.cor2',  null),
    dark:    config.get('appearance.dark',  false),
    alpha:   config.get('appearance.alpha', 0),
    voz:     require('./utils/bar-look').vozInfo(),
    ja:      config.get('appearance.ja',   false),
    limpo:   config.get('appearance.limpo', true),
    extra:   config.get('appearance.extra', null),   // Editor da barra
    gv:      config.get('appearance.gv',   {})
  };
}

function _buildTray() {
  try {
    const iconFile = paths.trayIconPath();
    const icon = nativeImage.createFromPath(iconFile);
    _tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
    _tray.setToolTip('Du-Du');
    _buildTrayMenu();
    _tray.on('double-click', () => windows.toggleCommand());
    _tray.on('balloon-click', () => { const a = _balaoAcao; _balaoAcao = null; if (a) { try { a(); } catch (_) {} } });
  } catch (e) {
    console.error('[index] Tray error:', e.message);
  }
}

/* Balão do tray com ação ao clicar (um só despachante: o último balão mostrado define a ação). */
let _balaoAcao = null;
function _balao(titulo, texto, acao, icone) {
  try {
    if (!_tray || _tray.isDestroyed()) return;
    _balaoAcao = typeof acao === 'function' ? acao : null;
    _tray.displayBalloon({ title: titulo, content: texto, iconType: icone || 'info' });
  } catch (e) { console.error('[index] balloon error:', e.message); }
}

/** Atalho global não registrou: balão do tray (clicar abre a janela de trocar atalho). */
function _avisaAtalhoOcupado(atalho) {
  const bonito = String(atalho || '').replace(/Control/g, 'Ctrl').replace(/\+/g, ' + ');
  const texto = 'O atalho ' + bonito + ' já está em uso por outro programa. Clique aqui para escolher outro (ou dê dois cliques no ícone do Du-Du para abrir a barra).';
  _balao('Du-Du: atalho ocupado', texto, () => windows.openShortcut(), 'warning');
}

/* ---- Main boot ---- */
app.whenReady().then(async () => {
  /* 0. dudu-asset:// precisa estar ativo antes de qualquer janela pedir um sprite */
  try { assetProtocol.ativar(); } catch (e) { console.error('[index] asset protocol:', e.message); }
  /* 0. Restauração de backup pendente (Configurações → Restaurar backup): aplica ANTES de carregar config/state */
  try { await require('./features/backup').aplicarPendente(); } catch (e) { console.error('[index] backup:', e && e.message); }
  /* 0. Permissão de microfone (barra de comando / wake word "Dudu") */
  _configuraPermissoes();

  /* 1. Stores */
  config.init();
  state.init();
  /* Diário: carrega (e importa o do Du-Du antigo na 1ª vez) e anota que o Du-Du iniciou */
  try { const diary = require('./features/diary'); diary.init(); diary.autoLog('sistema', 'Du-Du iniciou'); } catch (e) { console.error('[index] diário:', e.message); }
  /* Cursores personalizados: aplica o do estilo da barra (se ligado) e acompanha as trocas */
  try { require('./features/cursores').start(); } catch (e) { console.error('[index] cursores:', e.message); }
  /* Modo desenho: comenta a arte no horário de trabalho e avisa se você não está desenhando (do Du-Du antigo) */
  try { require('./features/modo-desenho').start(); } catch (e) { console.error('[index] modo desenho:', e.message); }

  /* 2. .env import on first run / if explicitly present */
  const isFirst = _isFirstRun();
  if (isFirst) {
    envImporter.importEnv({ overwrite: false });
    /* Instalação nova: os comentários de tela (print a cada 30–60 min enviado à IA) começam DESLIGADOS.
     * Quem quiser liga com "assistir tela" ou em Liga/Desliga modos. Quem já usa o Du-Du não é afetado. */
    try { state.set('espiar.on', false); } catch (_) {}
  }

  /* 3. Windows (antes: os lembretes em arquivo; o quadro pede o arquivo de forma síncrona ao abrir) */
  try { require('./features/lembretes-arquivo').iniciar(); } catch (e) { console.error('[index] lembretes:', e && e.message); }
  windows.createAll();
  /* com aviso marcado, o quadro de lembretes sobe escondido (é ele que conta o tempo e toca) */
  setTimeout(() => { try { windows.garanteNotas(); } catch (e) { console.error('[index] lembretes escondidos:', e && e.message); } }, 15000);

  /* 4. IPC */
  ipcRegistry.register(windows);

  /* 5. Feature subsystems */
  /* Um erro/travada aqui não pode abortar o resto do boot (antes o Modo Gamer nem chegava a iniciar). */
  /* Cada subsistema isolado: se um falhar, o resto (atalho, bandeja, modo gamer) continua subindo.
   * Antes uma exceção no guard/mixer/skills abortava o boot e o Du-Du ficava sem ícone e sem atalho. */
  const _passo = (nome, fn) => { try { const r = fn(); if (r && typeof r.catch === 'function') r.catch((e) => console.error('[index] ' + nome + ':', e && e.message)); } catch (e) { console.error('[index] ' + nome + ':', e && e.message); } };
  try { await tts.init(); } catch (e) { console.error('[index] tts.init:', e && e.message); }
  _passo('companion.init', () => companion.init(windows.getCompanion()));
  _passo('calendario', () => require('./features/calendario').iniciar());
  _passo('vigia', () => require('./features/vigia-problemas').iniciar());
  /* caiu da última vez? (rastro sem "fechou bem") → registra no log e sugere o relatório com o que estava fazendo */
  _passo('queda', () => {
    const q = rastro.quedaAnterior(); if (!q) return;
    console.warn('[rastro] da última vez o Du-Du fechou sozinho fazendo: ' + q.acao + ' (' + new Date(q.quando).toISOString() + ')\n  últimas: ' + q.ultimas.join(' | '));
    setTimeout(() => require('./features/vigia-problemas').problema('caiu', 'da última vez eu fechei sozinho' + (q.acao && q.acao !== 'parado' && q.acao !== 'abriu' ? ' fazendo: ' + q.acao.slice(0, 90) : '')), 20000);
  });
  _passo('roda', () => require('./features/roda').iniciar());
  _passo('voz-local', () => require('./features/voz-local').iniciar());   // exportar/importar a voz local e criar no Fish; módulo à parte
  _passo('icones', () => require('./features/icones').iniciar());   // tela Ícones (trocar ícones, pacote .zip); módulo à parte
  _passo('reguas', () => require('./features/reguas').iniciar());   // réguas por cima da tela (Ctrl+Alt+R / Ctrl+Alt+E); módulo à parte: apagar esta linha desliga   // atalho da roda de programas (Alt+Q)   // algo deu errado: sugere o relatório   // datas especiais (Feliz Natal na véspera…)
  try { await spotify.init(); } catch (e) { console.error('[index] spotify.init:', e && e.message); }
  try { require('./features/capa-cor').iniciar(); } catch (e) { console.error('[index] capa-cor:', e && e.message); }   // "Cor da música"
  try { require('./features/versao-estavel').iniciar(); } catch (e) { console.error('[index] versao-estavel:', e && e.message); }   // cópia da última versão publicada (.estavel)
  _passo('tarefas.iniciar', () => require('./features/tarefas').iniciar());
  _passo('gatilhos.iniciar', () => require('./features/gatilhos').iniciar());
  _passo('metas.iniciar', () => require('./features/lembra-metas').iniciar());   // de vez em quando cita uma meta do diário
  _passo('texto.iniciar', () => require('./features/texto').iniciar());   // "modo inglês": atalho Ctrl+Alt+E (desligado por padrão)   // "quando eu abrir X, faça Y" (só vigia se tiver algum)   // horário das tarefas: liga o modo no início, pergunta no fim
  _passo('screenComments.init', () => screenComments.init());
  _passo('mixer.init', () => { mixer.init(paths.sonsDir()); mixer.stopAll(); });   // ao abrir, nenhum som está tocando (o player começa vazio)
  _passo('skillEngine.init', () => skillEngine.init(companion.say.bind(companion)));

  /* 5a. ML local OPCIONAL (mlEnabled=false por padrão): só carrega o modelo em segundo plano se estiver ligado.
   *     Jogos instalados (registro do Windows) também são varridos em segundo plano. */
  /* D5: progresso do download/carregamento do modelo no tooltip do tray; erro = balão "tentar de novo" */
  mlBrain.onStatus((ev) => {
    try {
      if (!_tray || _tray.isDestroyed()) return;
      if (ev.tipo === 'carregando' || ev.tipo === 'progresso') _tray.setToolTip('Du-Du — preparando o ML local' + (ev.pct ? ' (' + ev.pct + '%)' : '…'));
      else _tray.setToolTip('Du-Du');
      if (ev.tipo === 'erro') {
        _balao('Du-Du: ML local', (ev.msg || 'Não consegui carregar o ML local.') + ' Clique aqui para tentar de novo.',
          () => { mlBrain.load().catch(() => {}); }, 'warning');
      }
    } catch (_) {}
  });
  _passo('mlBrain.init', () => mlBrain.init());
  _passo('galeria.init', () => require('./features/galeria').init());
  _passo('arrastar.init', () => { if (config.get('arrastar.ligado', true) !== false) require('./features/arrastar-universal').iniciar(); });
  _passo('hardware.init', () => require('./features/hardware').iniciar());
  _passo('avisosClaude.init', () => require('./features/avisos-claude').iniciar());   // rodando pelo código: avisa quando o Claude termina algo   // olha o PC e vigia o teto de RAM (modo economia)
  _passo('arquivos.init', () => require('./features/busca-arquivos').iniciar());   // achar arquivos em todos os discos (o índice começa ~1 min depois)
  _passo('gameLauncher.warm', () => gameLauncher.warm());

  /* 5c. Jogos: o detector identifica o jogo, o coach pergunta e guarda a sessão,
   *     e os módulos só agem com a sessão. A ordem importa: o detector registra
   *     seus ouvintes antes do coach e dos módulos. */
  try { require('./capture/window-detect').aquecer().catch(() => {}); } catch (_) {}   // compila o C# do detector de janela já no boot
  try { gameDetector.start(); } catch (e) { console.error('[index] gameDetector.start:', e && e.message); }
  try { gameCoach.start(); } catch (e) { console.error('[index] gameCoach.start:', e && e.message); }
  console.log('[index] Modo Gamer: detector (game-throttle) e coach iniciados');
  const compWin = windows.getCompanion();
  if (compWin) gameOverlay.register('companion', compWin, { visivelEmJogo: true });
  /* Em jogo, o companheiro fica escondido (opacity 0) e só aparece por cima do jogo ao falar:
   * companion.setGameMode faz say()/openChat() usarem showBriefly() (screen-saver, sem roubar o foco). */
  gameDetector.on('game-start', () => { try { companion.setGameMode(true); } catch (_) {} });
  gameDetector.on('game-stop',  () => { try { companion.setGameMode(false); } catch (_) {} });
  const falaComp = companion.say.bind(companion);
  _passo('lolModule.start', () => lolModule.start(falaComp));
  _passo('genericGame.start', () => genericGame.start(falaComp));
  _passo('rocketModule.start', () => rocketModule.start());
  try { balatroModule.start(); } catch (e) { console.error('[index] balatro.start:', e && e.message); }
  try { olheiro.start(); } catch (e) { console.error('[index] olheiro.start:', e && e.message); }   // olheiro genérico: comenta qualquer jogo acompanhado pela tela (perfis: genérico, Rocket, cartas do LoL)

  /* 5b. Comando por voz / wake word "Dudu": o voz-amigos.py grava em voz-entrada.txt;
   *     aqui o texto vai para a barra (cmd:voice), que roda o comando e fala a resposta. */
  _passo('vozEntrada.start', () => vozEntrada.start((texto, personagem) => {
    try { ipcRegistry.marcaVoz(texto); } catch (_) {}   // D3: a barra vai rodar este texto como comando de voz
    const cmd = windows.getCommand();
    if (!cmd || cmd.isDestroyed()) return;
    if (personagem) { try { state.set('personagem', personagem); } catch (_) {} }
    /* Em jogo, abrir a barra no meio da tela tomava o foco do jogo (teclado e mouse "sumiam").
     * Agora o comando roda com a barra escondida e a resposta vem pela voz / balão do companheiro. */
    let emJogo = false; try { emJogo = require('./game/game-overlay').isGameMode(); } catch (_) {}
    if (emJogo) {
      if (!String(texto || '').trim()) { try { companion.say('Pois não? Pode falar…', 'ok', false, 5000); } catch (_) {} return; }
      cmd.webContents.send('cmd:voice', texto);
      return;
    }
    windows.showCommand();
    cmd.webContents.send('cmd:voice', texto);
  }));

  /* 6. Global shortcut */
  const atalho = state.get('atalho', 'Control+Alt+L');
  /* register() devolve false (sem exceção) quando outro programa já usa o atalho: avisa no tray depois que ele existir. */
  let _atalhoFalhou = false;
  try {
    const ok = globalShortcut.register(atalho, () => { console.log("[index] Atalho Global acionado:", atalho); require('./ipc-registry').atalhoDaBarra(windows); });   // modo inglês: corrige a frase selecionada
    if (ok) console.log("[index] Atalho Global Registrado:", atalho);
    else { _atalhoFalhou = true; console.error('[index] Atalho em uso por outro programa:', atalho); }
  } catch (e) {
    _atalhoFalhou = true;
    console.error('[index] Could not register shortcut:', atalho, e.message);
  }
  /* Atalho do quadro de lembretes (notas). Padrão Control+Alt+N; troca em state "atalhoNotas". */
  const atalhoNotas = state.get('atalhoNotas', 'Control+Alt+N');
  try {
    if (atalhoNotas && atalhoNotas !== atalho && !globalShortcut.register(atalhoNotas, () => windows.openNotes())) console.error('[index] Atalho das notas em uso por outro programa:', atalhoNotas);
  } catch (e) {
    console.error('[index] Could not register notes shortcut:', atalhoNotas, e.message);
  }

  /* Atalho de voz (padrão F1, troca em state "atalhoVoz"; vazio desliga): aperta uma vez e fala — a barra
   * grava até você terminar a frase. Global: funciona com a barra escondida e dentro dos jogos. Em jogo a barra
   * NÃO aparece (tomaria o foco do jogo): um bipe avisa que está ouvindo e a resposta vem no balão / voz. */
  const atalhoVoz = state.get('atalhoVoz', 'F1');
  try {
    if (atalhoVoz && atalhoVoz !== atalho && atalhoVoz !== atalhoNotas) {
      const okV = globalShortcut.register(atalhoVoz, () => {
        const cmd = windows.getCommand();
        if (!cmd || cmd.isDestroyed()) return;
        let emJogo = false; try { emJogo = require('./game/game-overlay').isGameMode(); } catch (_) {}
        if (!emJogo && !cmd.isVisible()) windows.showCommand({ manter: true });
        cmd.webContents.send('cmd:ptt');
      });
      if (!okV) console.error('[index] Atalho de voz em uso por outro programa:', atalhoVoz);
    }
  } catch (e) { console.error('[index] Could not register voice shortcut:', atalhoVoz, e.message); }

  /* 7. Tray */
  _buildTray();
  try { require('./utils/visao-contador').onEnvio(() => _piscaTray()); } catch (_) {}   // F2
  if (_pausaAte() > Date.now()) _setPausa(_pausaAte());   // F3: reagenda a volta da pausa após reiniciar
  if (_atalhoFalhou) _avisaAtalhoOcupado(atalho);
  windows.onChange(_buildTrayMenu);   // companheiro ligado/desligado pelo menu do companheiro ? atualiza o Tray

  /* 8. Show first window */
  if (isFirst) {
    windows.openOnboarding();
  } else {
    const cmd = windows.getCommand();
    if (cmd) {
      cmd.show();
      // Empurra o tema salvo e a saudação do dia para a barra. A janela costuma já ter carregado a esta altura
      // (o 'did-finish-load' já disparou e um .once() nunca rodaria: sem saudação), então checa o estado antes de esperar.
      const _barraPronta = () => {
        windows.broadcast('cmd:theme', _buildLook());
        windows.greetOnBoot(cmd);   // saudação do dia (hora, data, mês, estação), só na 1ª abertura do dia
        // Personagem da command bar
        companion.pushCharToCommand(windows);
      };
      if (cmd.webContents.isLoading()) cmd.webContents.once('did-finish-load', () => setTimeout(_barraPronta, 300));
      else setTimeout(_barraPronta, 300);   // folga para o renderer registrar os ouvintes
    }
    if (state.get('compOn', false)) companion.open();   // respeita o modo companheiro salvo (desligado = não abre)
    /* Guia rápido: quem nunca viu (inclusive quem atualizou de uma versão sem ele) recebe uma vez.
     * Na primeira execução de verdade ele abre depois do onboarding (ONBOARDING_DONE no ipc-registry). */
    if (!config.get('tutorialVisto', false)) setTimeout(() => windows.openTutorial(), 2500);
  }

  /* 9. Auto-updater (silent) */
  autoUpdater.init(windows);

  /* 9b. Notas da versão: 1º boot depois de uma atualização mostra e fala o resumo das novidades.
   *     Fica depois da saudação do dia (que também fala), por isso o atraso. */
  const _notas = () => {
    try {
      /* em jogo: espera sair (abrir a barra tomaria o foco do jogo) */
      try { if (require('./game/game-overlay').isGameMode()) { setTimeout(_notas, 60_000); return; } } catch (_) {}
      const nv = autoUpdater.notasDaVersao({ primeiraExecucao: isFirst });
      if (!nv) return;
      windows.showCommand();
      const cmd = windows.getCommand();
      if (!cmd || cmd.isDestroyed()) return;
      const fala = () => { try { if (!cmd.isDestroyed()) cmd.webContents.send('cmd:greet', nv.texto, 'feliz'); } catch (_) {} };   // aparece na barra e é falado por lá
      /* barra ainda carregando: a mensagem se perderia (e a versão já ficou marcada como anunciada) */
      if (cmd.webContents.isLoading()) cmd.webContents.once('did-finish-load', () => setTimeout(fala, 1500)); else fala();
      /* e a lista completa numa janela que fica até você fechar (a fala no balão passa rápido) */
      if (nv.grupos && nv.grupos.length) setTimeout(() => { try { windows.openNovidades(nv.grupos); } catch (_) {} }, 4000);
    } catch (e) { console.error('[index] notas da versão:', e && e.message); }
  };
  setTimeout(_notas, 20_000);

  /* 9c. Prewarm do TTS: pré-gera as falas fixas (fora do caminho do boot) */
  setTimeout(() => { try { tts.prewarm().catch(() => {}); } catch (_) {} }, 10_000);

  /* 9d. Sonda da NVIDIA: com chave nova, descobre o que ela libera (embeddings, 3D) e grava no log */
  try { require('./ai/nvidia-sonda').agendar(); } catch (e) { console.error('[index] sonda nvidia:', e && e.message); }

  console.log('[index] Du-Du v2 ready.');
});

/* ---- App lifecycle ---- */

app.on('window-all-closed', () => {
  // Keep running in tray (do NOT quit on all-windows-closed)
});

app.on('before-quit', () => {
  app.isQuitting = true;
  globalShortcut.unregisterAll();
  /* cada parada isolada: um erro aqui não pode impedir o state.flush() do fim (perderia o estado salvo) */
  const _para = (fn) => { try { fn(); } catch (e) { console.error('[index] before-quit:', e && e.message); } };
  _para(() => vozEntrada.stop());
  _para(() => screenComments.shutdown());
  _para(() => require('./features/watch-together').shutdown());   // salva o resumo do "veja comigo" aberto
  _para(() => mlBrain.shutdown());
  _para(() => require('./features/galeria').shutdown());
  _para(() => require('./features/arrastar-universal').parar());
  _para(() => require('./features/busca-arquivos').parar());
  _para(() => require('./features/hardware').parar());
  _para(() => require('./features/avisos-claude').parar());
  _para(() => require('./features/lembretes-arquivo').parar());   // grava o que estiver pendente
  _para(() => require('./features/tarefas').parar());
  for (const m of [lolModule, genericGame, rocketModule, balatroModule, olheiro, gameCoach, gameDetector]) _para(() => m.stop());
  _para(() => spotify.shutdown());
  _para(() => tts.shutdown());
  _para(() => windows.destroyAll());
  _para(() => require('./dados').gravarTudo());   // Fase 0: o que estiver na fila da camada de dados
  _para(() => state.flush());
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});




