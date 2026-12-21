'use strict';
/**
 * @module ipc-registry
 * @description Central IPC handler registry for Du-Du v2.
 * Registers ALL ipcMain.handle (invoke) and ipcMain.on (send) handlers.
 * Call register(windows) once after app.whenReady().
 */
const { ipcMain, globalShortcut, app, Menu, BrowserWindow } = require('electron');
const path = require('path');
const fs   = require('fs');
const { pathToFileURL } = require('url');
const { INVOKE, SEND } = require('../preload/channels');

const config      = require('./config-store');
const state       = require('./state-store');
const envImporter = require('./utils/env-importer');
const autoUpdater = require('./utils/auto-updater');
const paths       = require('./utils/paths');

const aiRouter  = require('./ai/ai-router');
const tts       = require('./tts/tts-manager');
const cloud     = require('./tts/cloud-provider');

const companion      = require('./features/companion');
const spotify        = require('./features/spotify-bridge');
const mixer          = require('./features/sound-mixer');
const diary          = require('./features/diary');
const skillEngine    = require('./skills/skill-engine');
const skillGenerator = require('./skills/skill-generator');
const tourHealth     = require('./features/tour-health');
const v1CommandExecutor = require('./utils/v1-command-executor');


/* ---- Universo Du-Du (personality file, re-read on change) ---- */

/**
 * Troca o atalho global da barra. register() devolve false quando outro programa já usa a combinação:
 * nesse caso volta o atalho anterior e devolve { error } (o atalho.html já mostra esse texto).
 * Só mexe no atalho da barra: o unregisterAll() antigo derrubava junto o atalho das notas.
 */
/* Atalho da barra. Com o "modo inglês" ligado e uma frase selecionada em outro programa, ele corrige a frase no
 * lugar (features/texto.js); sem seleção, ou com a barra já aberta, só abre/fecha a barra como sempre. */
function atalhoDaBarra(windows) {
  let T = null; try { T = require('./features/texto'); } catch (_) {}
  const c = windows.getCommand && windows.getCommand();
  if (!T || !T.modoLigado() || (c && !c.isDestroyed() && c.isVisible())) { windows.toggleCommand(); return; }
  T.aoAtalhoDaBarra().then((usou) => { if (!usou) windows.toggleCommand(); }).catch(() => windows.toggleCommand());
}
function _trocaAtalho(novo, windows) {
  const a = String(novo || '').trim();
  if (!a) return { error: 'Escolha uma combinação de teclas.' };
  const anterior = state.get('atalho', 'Control+Alt+L');
  if (a === anterior && globalShortcut.isRegistered(a)) return true;
  try { globalShortcut.unregister(anterior); } catch (_) {}
  let ok = false;
  try { ok = globalShortcut.register(a, () => atalhoDaBarra(windows)); } catch (_) { ok = false; }
  if (!ok) {
    try { globalShortcut.register(anterior, () => atalhoDaBarra(windows)); } catch (_) {}
    return { error: 'Esse atalho já está em uso por outro programa (ou não é válido). Escolha outro.' };
  }
  state.set('atalho', a);
  return true;
}

/* ---- Chat da barra: memória curta, roteador ML e "Você quis dizer…?" ---- */

/* E7: últimas trocas do chat livre (até 4 turnos), esquecidas depois de 10 min sem conversa */
const CHAT_TURNOS = 4, CHAT_IDLE_MS = 10 * 60_000;
let _chatHist = [], _chatAt = 0;
function _historico() {
  if (Date.now() - _chatAt > CHAT_IDLE_MS) _chatHist = [];
  return _chatHist.slice();
}
function _guardaTroca(pergunta, resposta) {
  _chatHist.push({ role: 'user', content: String(pergunta).slice(0, 600) }, { role: 'assistant', content: String(resposta).slice(0, 600) });
  if (_chatHist.length > CHAT_TURNOS * 2) _chatHist = _chatHist.slice(-CHAT_TURNOS * 2);
  _chatAt = Date.now();
}

/* Pergunta conversacional ABERTA ("quem é você?", "o que acha da Lily?", "me conta...", "por que..."): vai direto para a IA.
 * O roteador semântico local (ML) é feito para comandos curtos; nessas frases ele dava falso positivo (executava/perguntava
 * "Você quis dizer…?" em vez de conversar) e a resposta nunca chegava no balão. */
const ML_EXECUTA_MIN = 0.80;   // o ml-brain aceita 0.74; para EXECUTAR comando sem perguntar, aqui pede mais
const RE_ABERTA = /^(?:(?:du ?du|dudu)\s+)?(?:quem|o que|oque|que (?:voce|vc|tu)|por ?que|porque|pq|como (?:funciona|funcionam|e|eh|foi|voce|vc|tu|vai)|qual (?:e|eh|a sua|o seu|sua|seu)|quais|quando (?:foi|voce|vc)|onde (?:voce|vc|vive|mora)|me (?:conta|fala|diz|explica)|conta|fala (?:sobre|de|da|do)|explica|voce (?:e|eh|sabe|gosta|acha|pode|ja|tem)|vc (?:e|eh|sabe|gosta|acha|pode|ja|tem)|tu (?:es|e|sabe|gosta|acha)|sera que|acha que|e (?:voce|vc)\b|vamos conversar|bora conversar)\b/;
function ehPerguntaAberta(t) {
  const n = String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.!¡]+$/g, '').trim();
  if (!n) return false;
  return RE_ABERTA.test(n);
}

/* Personalidade do Du-Du (chat da barra e cérebro): instrução base SEMPRE presente; o universo entra como complemento. */
function _personaDudu() {
  const univ = universoDudu();
  return 'Você é Du-Du, assistente pessoal simpático, direto e levemente animado. ' +
    'Responda sempre em português, de forma breve e útil (no máximo 2 ou 3 frases, sem listas nem markdown). ' +
    'Não repita o comando do usuário. Vá direto ao ponto.' +
    '\n\nSobre você e seu universo:\n' + (univ || UNIVERSO_RESERVA);
}

/* Mensagem de erro da IA para o balão: o motivo real, sem vazar chave/URL com credencial. */
function _msgErroIA(e) {
  let m = String((e && e.message) || e || 'erro desconhecido');
  m = m.replace(/(key|token|authorization|bearer)([=: ]+)[^\s&"']+/gi, '$1$2***').replace(/\b(?:sk|AIza)[-\w]{12,}/g, '***');
  return m.replace(/\s+/g, ' ').trim().slice(0, 180);
}

/* Identidade mínima do Du-Du, usada se o universo-dudu.txt não puder ser lido (arquivo ausente no .exe, etc.). */
const UNIVERSO_RESERVA = 'Você é um dos Dudus, pequenos guerreiros amarelos feitos de peças de plástico, parecidos com peões de tabuleiro. Vocês acordaram num quarto branco quando a Lily, uma dama de vermelho que mexe em cubo mágico, caiu do céu, e desde então são os guias dela. Hoje você vive no PC do Lil (também chamado de Pequeno ou Petit), que escreve a história de vocês. Não invente fatos além destes: se perguntarem algo que não sabe, brinque dizendo que não lembra.';

/* D3: comando vindo de voz (o index.js marca o texto antes de mandar para a barra) */
let _ultimaVoz = null;
let _ultTranscricao = null;   // última frase do Whisper (comando "status voz")
function marcaVoz(texto) { _ultimaVoz = { texto: String(texto || '').trim().toLowerCase(), t: Date.now() }; }
const _ehVoz = (t) => !!(_ultimaVoz && Date.now() - _ultimaVoz.t < 20_000 && _ultimaVoz.texto === String(t || '').trim().toLowerCase());

/* D3: pergunta "Você quis dizer …?" pendente (expira em 60 s) */
let _duvida = null;
const RE_DUVIDA_SIM = /^(?:sim|isso|isso mesmo|exato|é|e|é isso|e isso|pode|pode ser|claro|uhum|aham|s)$/;
const RE_DUVIDA_NAO = /^(?:nao|não|n|nada a ver|nem|errado|não é isso|nao e isso|negativo)$/;

/* ---- Sons da barra: localiza o arquivo (dev/produção) e devolve Data URL (com cache) ---- */
const _SOM_MIME = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' };
const _somCache = new Map();
function _somDataUrl(filename, folder) {
  const fname = path.basename(String(filename || '').trim());   // só o nome: nada de ../
  if (!fname) throw new Error('Sound filename is required');
  const pasta = ['sons-barra', 'sons'].includes(folder) ? folder : 'sons-barra';
  const chave = pasta + '/' + fname;
  if (_somCache.has(chave)) return _somCache.get(chave);

  const devAssets = path.join(__dirname, '..', '..', 'assets');
  const pastas = [pasta, pasta === 'sons' ? 'sons-barra' : 'sons'];
  const tentativas = [];
  for (const p of pastas) {
    if (app.isPackaged) tentativas.push(path.join(process.resourcesPath, p, fname));
    tentativas.push(path.join(devAssets, p, fname));
  }
  if (app.isPackaged) tentativas.push(path.join(process.resourcesPath, fname));
  tentativas.push(path.join(devAssets, fname));

  const achou = tentativas.find((f) => { try { return fs.statSync(f).isFile(); } catch (_) { return false; } });
  if (!achou) throw new Error(`Sound file not found: ${fname} (tried: ${pastas.join(', ')}, raiz)`);
  if (fs.statSync(achou).size > 5 * 1024 * 1024) throw new Error(`Sound file too big for Data URL: ${fname}`);   // sons da barra são pequenos
  const mime = _SOM_MIME[path.extname(achou).toLowerCase()] || 'audio/mpeg';
  const url = 'data:' + mime + ';base64,' + fs.readFileSync(achou).toString('base64');
  _somCache.set(chave, url);
  return url;
}

/* universo-dudu.txt: uma fonte só (prompt-builder). Lá a busca usa paths.assetsRoot(), que no .exe empacotado
 * (app.isPackaged) é process.resourcesPath — antes esta cópia só olhava as pastas do projeto e falhava no instalado. */
function universoDudu() {
  try { return require('./ai/prompt-builder').universoDudu(); } catch (_) { return ''; }
}

/* ---- Safe handler wrappers ---- */

function h(channel, fn) {
  try { ipcMain.removeHandler(channel); } catch (_) {}
  ipcMain.handle(channel, async (_event, ...args) => {
    try { return { ok: true, data: await fn(...args) }; }
    catch (e) { return { ok: false, error: e.message, user: !!e.user }; }
  });
}

function on(channel, fn) {
  ipcMain.removeAllListeners(channel);
  ipcMain.on(channel, (_event, ...args) => {
    try { fn(...args); } catch (e) { console.error(`[ipc] ${channel}:`, e.message); }
  });
}

/* Ação pendente da janela de reinício (fica nula quando não há pergunta aberta). */
let _restAcao = null;

/**
 * Reinicia o Du-Du: fecha tudo e abre de novo sozinho.
 * Mesmo procedimento do main.js antigo (reiniciarDuDu).
 */
function reiniciarDuDu() {
  try { app.releaseSingleInstanceLock(); } catch (_) {}
  app.relaunch();
  app.exit(0);
}

let _cmdMini = false;
let _cmdFx = 0;   // sobra (px) em cada lado da janela da barra, para os enfeites de fora
let _compChat = false;   // chat do companheiro aberto (comp:foco true)
/* Vigia do Ctrl global (só com o mouse sobre o mascote durante um jogo; ~6 leituras por segundo). */
let _ctrlT = null, _ctrlLendo = false, _ctrlSolto = true;
/* mesma vigia do Ctrl para outras janelas (mini players), uma por janela */
const _ctrlJan = new Map();
function _emJogo() { try { return require('./game/game-overlay').isGameMode(); } catch (_) { return false; } }
function _paraCtrlDe(w) { const x = _ctrlJan.get(w); if (x) { clearInterval(x.t); _ctrlJan.delete(w); } }
function _vigiaCtrlDe(w) {
  if (_ctrlJan.has(w)) return;
  const wd = require('./capture/window-detect');
  const x = { t: null, lendo: false, solto: true };
  x.t = setInterval(async () => {
    if (x.lendo) return;
    if (!w || w.isDestroyed()) { _paraCtrlDe(w); return; }
    x.lendo = true;
    try {
      const ctrl = await wd.ctrlPressionado({ timeoutMs: 1500 });
      if (!_ctrlJan.has(w) || w.isDestroyed()) return;
      /* o jogo fechou: para de vigiar e devolve o clique normal (antes a vigia continuava e voltava a deixar
       * a janela "atravessável" ao soltar o Ctrl, mesmo fora do jogo) */
      if (!_emJogo()) { _paraCtrlDe(w); w.setIgnoreMouseEvents(false); return; }
      if (ctrl == null) return;
      if (ctrl && x.solto) { x.solto = false; w.setIgnoreMouseEvents(false); }
      else if (!ctrl && !x.solto) { x.solto = true; w.setIgnoreMouseEvents(true, { forward: true }); }
    } finally { x.lendo = false; }
  }, 160);
  if (x.t.unref) x.t.unref();
  _ctrlJan.set(w, x);
}
function _paraCtrl() { if (_ctrlT) { clearInterval(_ctrlT); _ctrlT = null; } _ctrlSolto = true; }
function _vigiaCtrl(c) {
  if (_ctrlT) return;
  const wd = require('./capture/window-detect');
  _ctrlT = setInterval(async () => {
    if (_ctrlLendo) return;
    if (!c || c.isDestroyed() || _compChat) { _paraCtrl(); return; }
    _ctrlLendo = true;
    try {
      const ctrl = await wd.ctrlPressionado({ timeoutMs: 1500 });
      if (!_ctrlT || ctrl == null) return;
      if (ctrl && _ctrlSolto) { _ctrlSolto = false; c.setIgnoreMouseEvents(false); }
      else if (!ctrl && !_ctrlSolto) { _ctrlSolto = true; c.setIgnoreMouseEvents(true, { forward: true }); }
    } finally { _ctrlLendo = false; }
  }, 160);
  if (_ctrlT.unref) _ctrlT.unref();
}   // barra encolhida em bolinha (espelha cmdMini do main.js antigo)

/* ✓ Fala a resposta (TTS) com fallback PowerShell. A resposta aparece SOMENTE na barra (#bubble) via retorno do CMD_RUN.
 * Não há chamada ao companheiro aqui: com compOn desligado ele nunca é criado/mostrado por este caminho. */
async function _falaResp(res, windows, ev) {
  const msg = String((res && (res.msg || res.error)) || '').trim();
  if (!msg) return;
  /* A barra e o chat do companheiro falam a resposta sozinhos (cmd:fala) quando ela chega.
   * Falar aqui também gerava a voz duas vezes (custo em dobro no Fish/ElevenLabs), fazia a resposta
   * esperar a geração antes de aparecer e, com o canal tts:play funcionando, tocaria em dobro. */
  if (ev && ev.sender) {
    for (const w of [windows.getCommand(), windows.getCompanion && windows.getCompanion()]) {
      try { if (w && !w.isDestroyed() && w.webContents === ev.sender) return; } catch (_) {}
    }
  }
  // fila única de falas (sem esperar: a resposta aparece na hora e a voz vem em seguida, sem atropelar)
  require('./tts/fila-fala').falar(msg, { prioridade: 'resposta', balao: false, origem: 'resposta' });
}

/* Fallback: voz do Windows (SAPI pt-BR via PowerShell), sem cache — veja tts/voz-gratis.js */
function _falaPowershell(msg) { require('./tts/voz-gratis').falar(msg); }

function _registerSend(windows) {
  on(SEND.WIN_HIDE,       () => { const c = windows.getCommand(); if (c && !c.isDestroyed()) c.hide(); });
  /* Botões "Abrir" de Configurações (config.html manda o nome). Antes TODOS abriam a janela de chaves. */
  on(SEND.CFG_OPEN,       (nome) => {
    const abre = {
      chaves: () => windows.openSettings(), apar: () => windows.openAparencia(), mixer: () => windows.openMixer(),
      spot: () => windows.openSpotify(), leitor: () => windows.openLeitor(''), atalho: () => windows.openShortcut(),
      modos: () => windows.openModos(), gatilhos: () => windows.openGatilhos(), tarefas: () => windows.openTarefas(), folga: () => windows.openFolga(),
      diario: () => windows.openDiario(), reiniciar: () => windows.openReiniciar('RESTART???'),
      tutorial: () => windows.openTutorial(), diagnostico: () => _copiaDiagnostico(), ligadesliga: () => windows.openLigaDesliga(),
      galeria: () => windows.openGaleria(),
      backupExportar: () => require('./features/backup').exportar(windows.getConfig && windows.getConfig()).catch((e) => console.error('[backup]', e && e.message)),
      backupRestaurar: () => require('./features/backup').restaurar(windows.getConfig && windows.getConfig()).catch((e) => console.error('[backup]', e && e.message))
    }[String(nome || '')];
    (abre || (() => windows.openSettings()))();
  });
  on(SEND.CMD_HIDE,       () => { const c = windows.getCommand(); if (c && !c.isDestroyed()) c.hide(); });
  on(SEND.CMD_MINI,       (v) => {   // bolinha (86 px, mantém o centro) ou barra inteira (580 px), como o main.js antigo
    const c = windows.getCommand(); if (!c || c.isDestroyed()) return;
    _cmdMini = !!v;
    if (_cmdMini && _cmdFx) { const b0 = c.getBounds(); c.setBounds({ x: b0.x, y: b0.y + _cmdFx, width: b0.width, height: b0.height }); _cmdFx = 0; }   // bolinha não tem enfeite de fora
    const b = c.getBounds(), cx = b.x + b.width / 2, w = _cmdMini ? 86 : 580;
    c.setBounds({ x: Math.round(cx - w / 2), y: b.y, width: w, height: _cmdMini ? 86 : b.height });
  });
  on(SEND.CMD_TALK,       (v) => windows.setCmdTalk(!!v));   // só marca que o Du-Du está falando (não mexe nos comentários de tela)
  on(SEND.CMD_PIN,        (v) => { windows.setCmdPinned(!!v); state.set('pinned', !!v); windows.broadcast('pin:changed', !!v); });
  on(SEND.CMD_RESIZE,     (sz) => {
    const c = windows.getCommand(); if (!c || c.isDestroyed() || !sz) return;
    // renderer sends a plain number (height) OR an object {width, height}
    // altura: 60..460 (igual ao cmd:resize antigo); largura fixa 580 ou 86 (bolinha)
    const h0 = Math.max(60, Math.min(560, Math.round(+(typeof sz === 'number' ? sz : sz.height) || 86)));
    /* estilos com enfeites de fora (shared/fora.js): a janela ganha fx px de cada lado. A barra fica parada na tela:
     * o centro se mantém e, quando a sobra muda, a janela sobe/desce o mesmo tanto. */
    const fx = _cmdMini || typeof sz !== 'object' ? 0 : Math.max(0, Math.min(40, Math.round(+sz.fx || 0)));
    const w = _cmdMini ? 86 : 580 + 2 * fx;
    const b = c.getBounds();
    const dy = fx - _cmdFx; _cmdFx = fx;
    if (b.width !== w || dy) c.setBounds({ x: Math.round(b.x + (b.width - w) / 2), y: b.y - dy, width: w, height: h0 });
    else c.setContentSize(w, h0);
    if (typeof sz === 'object' && sz.pill) windows.setBarPill(sz.pill);   // a coluna de programas se alinha pelo painel
  });
  /* A barra avisa quando o mouse está numa parte transparente (sobra em volta, espaço acima): aí o clique vai para a janela de trás. */
  on(SEND.CMD_PASSA,      (v) => {
    const c = windows.getCommand(); if (!c || c.isDestroyed()) return;
    try { c.setIgnoreMouseEvents(!!v, { forward: true }); } catch (_) {}
  });
  /* look:set do Lembretes manda só {color} (cor da nota): não deve mexer no estilo da barra nem reenviar cmd:theme. */
  on(SEND.LOOK_SET,       (look) => {
    if (!look || !look.estilo) return;
    state.set('barEstilo', look.estilo);
    windows.broadcast('cmd:theme', require('./utils/bar-look').buildLook(look.estilo));
  });
  on(SEND.TIMER_STATE,    (p) => windows.broadcast('timer:state', p));
  /* Botões do timer flutuante (timer.html). O timer de foco ("foco") é do pomodoro.js; os outros são dos lembretes
   * (notes.html). Antes tudo ia só para os lembretes: os botões do timer de foco não faziam nada, e o ✕ de
   * nenhum timer fechava a janela. */
  on(SEND.TIMER_CMD,      (p) => {
    if (!p || p.id == null) return;
    const id = String(p.id);
    if (id === 'foco') {
      try {
        const pomo = require('./features/pomodoro');
        if (p.cmd === 'toggle') pomo.toggle();
        else if (p.cmd === 'reset') pomo.stop();
        else if (p.cmd === 'close') { pomo.stop(); windows.closeTimer('foco'); }
        else if (p.cmd === 'sync') pomo.sync();
      } catch (e) { console.error('[timer] foco:', e && e.message); }
      return;
    }
    if (p.cmd === 'close') { windows.closeTimer(id); return; }   // o 'closed' da janela avisa o quadro (timer:closed)
    windows.broadcast('timer:cmd', p);
  });
  on(SEND.TIMER_OPEN,     (info) => { if (info && info.id != null) windows.openTimer(info); });
  on(SEND.COMP_HIT,       (v, ctrl) => {
    // renderer sends a boolean: true = mouse over companion, false = mouse left
    const c = windows.getCompanion();
    if (!c || c.isDestroyed()) return;
    // sessão do Modo Gamer ativa: os cliques passam para o jogo; só com Ctrl pressionado o companheiro aceita clique.
    // Exceção: com o chat aberto, o balão/mascote aceita clique sem Ctrl — senão não dá para clicar na caixa
    // de texto e, como o jogo segura o teclado, não dava para digitar nada.
    let jogo = false; try { jogo = require('./game/game-overlay').cliquePassaDireto(); } catch (_) {}
    c.setIgnoreMouseEvents(jogo && !ctrl && !_compChat ? true : !v, { forward: true });
    /* Em jogo o Ctrl do evento de mouse chega sempre "solto" (o teclado está com o jogo): enquanto o mouse
     * estiver sobre o mascote, lê o Ctrl direto do teclado e libera o clique enquanto ele estiver pressionado. */
    _ctrlSolto = true;   // a linha acima acabou de bloquear o clique: a vigia reaplica se o Ctrl seguir pressionado
    if (jogo && v && !_compChat) _vigiaCtrl(c); else _paraCtrl();
  });
  /* Mini players (Spotify / YouTube Music) durante o jogo: o clique atravessa para o jogo e a janela não toma o foco;
   * com o mouse em cima, segurar Ctrl libera o clique (o cursor some no jogo e era fácil clicar sem querer). */
  ipcMain.removeAllListeners('janela:hit');
  ipcMain.on('janela:hit', (e, v) => {
    let w = null; try { w = BrowserWindow.fromWebContents(e.sender); } catch (_) {}
    if (!w || w.isDestroyed()) return;
    if (!_emJogo()) { _paraCtrlDe(w); w.setIgnoreMouseEvents(false); return; }   // fora do jogo: clique normal sempre
    if (v === 'ctrl') {   // passou com Ctrl apertado: libera já; a vigia trava de novo quando soltar
      _vigiaCtrlDe(w);
      const x = _ctrlJan.get(w);
      if (x && x.solto) { x.solto = false; w.setIgnoreMouseEvents(false); }
      return;
    }
    if (!v) { _paraCtrlDe(w); w.setIgnoreMouseEvents(true, { forward: true }); return; }   // mouse saiu: trava
    const x = _ctrlJan.get(w);
    if (!(x && !x.solto)) w.setIgnoreMouseEvents(true, { forward: true });   // (com Ctrl já liberado, não trava no meio)
    _vigiaCtrlDe(w);
  });
  on(SEND.COMP_FOCO,      (v) => {   // chat do companheiro: só ganha/solta o foco (não liga/desliga o companheiro)
    const c = windows.getCompanion(); if (!c || c.isDestroyed()) return;
    _compChat = !!v;
    if (v) {
      c.setIgnoreMouseEvents(false);   // a caixa de texto recebe o clique já (o próximo movimento do mouse reajusta)
      c.setFocusable(true);
      try { c.moveTop(); } catch (_) {}
      c.focus();
    } else {
      c.blur(); c.setFocusable(false);
      let jogo = false; try { jogo = require('./game/game-overlay').cliquePassaDireto(); } catch (_) {}
      if (jogo) c.setIgnoreMouseEvents(true, { forward: true });   // chat fechado no jogo: clique volta a atravessar
    }
  });
  on(SEND.COMP_MOVE,      (dx, dy) => {
    // renderer sends (dx, dy) screen deltas
    const c = windows.getCompanion(); if (!c || c.isDestroyed()) return;
    const [x, y] = c.getPosition();
    c.setPosition(x + Math.round(dx || 0), y + Math.round(dy || 0));
  });
  on(SEND.COMP_DROP,      () => {
    // renderer signals drag ended — persist current position
    const c = windows.getCompanion(); if (!c || c.isDestroyed()) return;
    /* guarda onde soltou, libera o modo livre e vira o balão para o lado com mais espaço */
    try { companion.aoSoltar(); } catch (_) { const [x, y] = c.getPosition(); state.set('compPos', { x, y }); }
  });
  on(SEND.COMP_MENU,      () => {   // clique direito no companheiro: menu original
    const c = windows.getCompanion();
    Menu.buildFromTemplate([
      { label: 'Conversar', click: () => companion.openChat() },
      { label: 'Abrir a barra completa', click: () => windows.showCommand() },
      { label: 'Liga/Desliga modos…', click: () => windows.openLigaDesliga() },
      { type: 'separator' },
      { label: 'Desligar modo companheiro', click: () => { companion.close(); windows.emitChange(); } }
    ]).popup({ window: c && !c.isDestroyed() ? c : undefined });
  });
  on(SEND.COMP_SOLTA,     () => {});
  on(SEND.SP_OPEN,        () => windows.openSpotify());
  on(SEND.SP_CLOSE,       () => { const c = windows.getCommand(); if (c) c.webContents.send('sp:close'); });
  on(SEND.SP_CAPA,        (url) => windows.broadcast('sp:capa', url));
  on(SEND.SHORTCUT_CLOSE, () => windows.openSettings());
  on(SEND.FAB_CLICK,      () => {});
  on(SEND.FAB_MOVE,       () => {});
  on(SEND.FAB_DROP,       () => {});
  on(SEND.FAB_MENU,       () => {});
  /* Janela "reiniciar.html": SIM reinicia o Du-Du (pode ter sido trocado por openReiniciar com ação própria). */
  on(SEND.RS_SIM,         () => { const f = _restAcao; _restAcao = null; if (f) { windows.closeReiniciar(); f(); } else reiniciarDuDu(); });
  on(SEND.RS_NAO,         () => { _restAcao = null; windows.closeReiniciar(); });   // NO / Esc: só fecha a confirmação
  on(SEND.ALERT,          (msg) => companion.say(msg, null, false, 5000));
  on(SEND.TOUR_STATE,     (p) => { windows.setCmdTour(!!p); windows.broadcast('tour:state', p); });
}



/**
 * Handlers diretos (sem wrapper {ok,data}) que os HTMLs flutuantes esperam:
 * Lembretes (notes.html), Spotify (spotify.html), YouTube Music (ytmusic.html) e botões da barra (tokens, reiniciar, voz).
 * Registrados DEPOIS de _registerSend/h() para prevalecer sobre versões antigas dos mesmos canais.
 */
function _registerWindowsCompat(windows) {
  const direct = (ch, fn) => {
    try { ipcMain.removeHandler(ch); } catch (_) {}
    ipcMain.handle(ch, async (_e, ...a) => { try { return await fn(...a); } catch (e) { return { ok: false, msg: String((e && e.message) || e) }; } });
  };
  const onEv = (ch, fn) => {
    ipcMain.removeAllListeners(ch);
    ipcMain.on(ch, (e, ...a) => { try { fn(e, ...a); } catch (err) { console.error(`[ipc] ${ch}:`, err.message); } });
  };
  const winOf = (e) => { try { return BrowserWindow.fromWebContents(e.sender); } catch (_) { return null; } };
  const alive = (w) => w && !w.isDestroyed();

  /* ---- Lembretes (notes.html): abrir / minimizar / fechar ---- */
  onEv('notes:open',  () => windows.openNotes());
  onEv('notes:min',   (e) => { const w = alive(windows.getNotes()) ? windows.getNotes() : winOf(e); if (alive(w)) w.minimize(); });
  onEv('notes:close', (e) => { const w = alive(windows.getNotes()) ? windows.getNotes() : winOf(e); if (alive(w)) w.close(); });
  onEv('comandos:open', (_e, q) => windows.openComandos(q || ''));
  onEv('leitor:open',   (_e, serie) => windows.openLeitor(serie));
  /* Canais da biblioteca do leitor (lib:pick, lib:scan, lib:read...): sem isto o "Escolher pasta" não tinha
   * quem respondesse e sempre dava "Não consegui abrir essa pasta". */
  try { require('./features/leitor-pdf').init(); } catch (e) { console.error('[ipc] leitor-pdf:', e.message); }
  onEv('cmd:typing',    (_e, v) => windows.setCmdTyping(!!v));

  /* ---- Spotify flutuante (spotify.html): retorno direto ---- */
  direct('sp:state', () => spotify.safeState());
  direct('sp:cmd',   (a, v) => spotify.safeCommand(a, v));
  direct('sp:setid', (id) => spotify.setClientId(id));
  direct('sp:login', () => spotify.safeLogin());
  direct('sp:reset', () => spotify.reset());
  direct('sp:art',   (u) => spotify.getArtBase64(u));
  direct('sp:bloom', (on) => {
    /* ✦ vidro borrado (acrylic): transparent/backgroundMaterial só valem na criação → recria a janela */
    const antes = spotify.setBloom(undefined), v = spotify.setBloom(on);
    if (on !== undefined && v !== antes && alive(windows.getSpotify())) windows.reopenSpotify();
    return v;
  });
  direct('sp:pin',   (on) => {
    const v = spotify.setPin(on), w = windows.getSpotify();
    if (on !== undefined && alive(w)) w.setAlwaysOnTop(true, v ? 'screen-saver' : 'floating');
    return v;
  });
  /* ---- Tamanhos do player (iguais à v1): expandido 280x340 (mín. 200x200, máx. 900), minimizado 30 px de altura ---- */
  const SPOT_MINI_H = 56;   // nome da música + ⏮ ⏯ ⏭ embaixo (antes 30: só o nome)
  const spotSz = () => { const s = state.get('spotSize', null); return (s && isFinite(s.w) && isFinite(s.h)) ? s : { w: 280, h: 340 }; };
  direct('sp:mini',  (on) => {
    const v = spotify.setMini(on), w = windows.getSpotify();
    if (on !== undefined && alive(w)) {
      const sz = spotSz();
      try {
        w.setResizable(true);   // o Windows ignora tamanho/mínimo de janela travada: libera, muda e só então trava
        const b = w.getBounds();
        if (v) {
          const mini = { x: b.x, y: b.y, width: Math.max(160, sz.w), height: SPOT_MINI_H };
          w.setMinimumSize(100, 20); w.setBounds(mini);
          setTimeout(() => { try { if (alive(w) && state.get('spotMini', false)) { w.setBounds(mini); w.setResizable(false); } } catch (_) {} }, 120);
        } else {
          w.setMinimumSize(200, 200); w.setBounds({ x: b.x, y: b.y, width: sz.w, height: sz.h });
        }
      } catch (_) {}
      windows.broadcast('sp:mini', v);
    }
    return v;
  });
  /* ↗ do mini player: abre o APLICATIVO do Spotify (antes reabria o próprio mini player, que já estava aberto,
   * e parecia não fazer nada). Sem o app instalado, abre o Spotify Web. */
  onEv('sp:open',    () => {
    const { shell } = require('electron');
    shell.openExternal('spotify:').catch(() => shell.openExternal('https://open.spotify.com').catch(() => {}));
  });
  onEv('sp:close',   () => windows.closeSpotify());
  onEv('sp:min',     () => { const w = windows.getSpotify(); if (alive(w)) w.minimize(); });
  onEv('sp:resize',  (e, h) => {   // h>0: telas de configuração precisam de altura; h=0: volta ao tamanho do usuário
    const w = winOf(e); if (!alive(w) || state.get('spotMini', false)) return;
    const [W] = w.getSize(), sz = spotSz();
    w.setSize(W, +h > 0 ? Math.max(sz.h, Math.min(460, Math.round(+h) + 12)) : sz.h);
  });
  onEv('sp:setsize', (e, w0, h0, save) => {   // arrastar o canto: 200..900; minimizado ignora (a faixa tem tamanho fixo)
    const w = winOf(e); if (!alive(w) || state.get('spotMini', false)) return;
    const nw = Math.max(200, Math.min(900, Math.round(+w0) || 280)), nh = Math.max(200, Math.min(900, Math.round(+h0) || 340));
    w.setSize(nw, nh);
    if (save) state.set('spotSize', { w: nw, h: nh });
  });

  /* ---- YouTube Music mini-player (ytmusic.html) ---- */
  const ytm = require('./features/ytmusic-bridge');
  direct('ytm:state', () => ytm.getState());
  direct('ytm:cmd',   (a, o) => Promise.race([ytm.command(a, o), new Promise((r) => setTimeout(() => r({ ok: true, msg: '' }), 120))]));   // responde na hora; só mostra erro se falhar rápido
  direct('ytm:login', () => ytm.login());
  /* Mini player no modo "no navegador": mostra o que as teclas de mídia vão controlar (o Windows escolhe o player,
   * e no navegador pode ser outra aba com vídeo) */
  direct('ytm:agora', async () => {
    const s = await require('./features/windows-media').ler();
    return { ok: s.st === 'conectado', titulo: String(s.title || ''), artista: String(s.artist || ''), tocando: !!s.playing, fonte: String(s.source || ''), erro: s.st === 'erro' ? String(s.erro || 'sem detalhes') : '' };
  });
  /* volume do navegador no mixer do Windows (gadget do YouTube Music): sem arg lê, com número muda */
  direct('dock:abrir', (n) => windows.dockAbrir(n));   // coluna de programas ao lado da barra
  direct('dock:fixar', (v) => windows.dockFixar(v));
  direct('dock:altura', (h) => windows.dockAltura(h));
  direct('dock:ver', (v) => windows.dockVer(v));
  // janela Texto: texto da tela (OCR do Windows), traduzir e corrigir inglês
  direct('texto:pendente', () => require('./features/texto').pegarPendente());
  direct('texto:traduzir', (t, para) => require('./features/texto').traduzir(String(t || ''), String(para || '')));
  direct('texto:corrigir', (t) => require('./features/texto').corrigir(String(t || '')));
  direct('texto:copiar', (t) => require('./features/texto').copiar(String(t || '')));
  direct('texto:tela', () => require('./features/texto').textoDaTela());
  direct('ingles:hist', () => require('./features/texto').historico());
  direct('ingles:limpar', () => require('./features/texto').limparHistorico());
  direct('ytm:volume', (v) => (v == null ? require('./features/app-volume').get() : require('./features/app-volume').set(null, v)));
  direct('novidades:get', () => windows.getNovidades());   // janela "O que mudou no Du-Du"
  direct('ytm:navegador',   (on) => windows.ytmModoNavegador(!!on));   // 🌐: troca o gadget completo pelo mini player (e volta)
  direct('ytm:mini-fechar', () => { windows.closeYtmMini(); return true; });
  direct('ytm:busca', (q) => ytm.busca(q));
  onEv('ytm:open',  () => windows.openYtMusic());
  onEv('ytm:close', () => windows.closeYtMusic());
  onEv('ytm:min',   (e) => { const w = winOf(e); if (alive(w)) w.minimize(); });
  onEv('ytm:pin',      (_e, on) => windows.ytmPin(on));
  onEv('ytm:compacto', (_e, on) => windows.ytmCompacto(on));

  /* ---- Barra: reiniciar, tokens/créditos, voz ---- */
  onEv('cmd:restart', () => windows.openReiniciar('RESTART???'));
  direct('cmd:tk', async () => {
    const out = { tk: { used: 0, total: 0 }, cred: { used: 0, total: 0 } };
    // ✓ Prints enviados à IA de visão (C7): hoje, última hora no jogo, sessão de jogo atual
    try { out.visao = require('./utils/visao-contador').resumo(); } catch (_) {}
    // ✓ F8: uso por provedor + estado do disjuntor de cada um
    try {
      const est = aiRouter.estadoProvedores();
      const prov = {};
      const cu = require('./ai/claude-client').usageInfo();
      prov.claude = { configurado: est.claude.configurado,
        linha: cu.n ? (cu.total.toLocaleString('pt-BR') + ' tokens no mês' + (cu.cost != null ? ' · US$ ' + cu.cost.toFixed(2) + ' de ' + (+cu.budget).toFixed(2) : '') + (cu.cacheLidos ? ' · cache economizou ' + cu.cacheLidos.toLocaleString('pt-BR') + ' tokens' : '')) : 'sem uso este mês' };
      const gm = require('./ai/gemini-client').usageCmd();
      prov.gemini = { configurado: est.gemini.configurado, linha: String((gm && gm.msg) || '').replace(/^Gemini grátis hoje:\n/, '').replace(/\n/g, ' · ') };
      const ou = require('./ai/openrouter-client').usageInfo();
      prov.openrouter = { configurado: est.openrouter.configurado, linha: est.openrouter.configurado && ou ? (ou.real ? 'saldo ' : '') + ou.displayText : '' };
      prov.ollama = { configurado: est.ollama.configurado, linha: est.ollama.configurado ? 'local (sem custo)' : 'desligado' };
      for (const p of Object.keys(prov)) if (est[p] && est[p].abertoAte) prov[p].pausado = 'pausado por erro: ' + est[p].ultimoErro;
      out.provedores = prov;
    } catch (_) {}
    // ✓ Tokens REAIS acumulados das chamadas de IA (input + output tokens salvos no state)
    try {
      const tokensUsados = state.get('ai.tokensUsados', 0) || 0;
      const tokensTotais = config.get('ai.tokensMax', 1000000) || 1000000;
      out.tk = { used: tokensUsados, total: tokensTotais };
    } catch (_) {}
    // ✓ Saldo REAL do OpenRouter: total_credits - total_usage (GET /api/v1/credits)
    let orOk = false;
    try {
      let k = String(config.get('ai.openrouter.key', '') || '').trim();
      if (!k) { const ak = String(config.get('ai.key', '') || '').trim(); if (ak.startsWith('sk-or-')) k = ak; }
      if (k) {
        const now = Date.now();
        if (!_orKeyCache || _orKeyCache.k !== k || now - _orKeyCache.at > 30000) {
          const r = await fetch('https://openrouter.ai/api/v1/credits', { headers: { Authorization: 'Bearer ' + k }, signal: AbortSignal.timeout(8000) });
          if (r.ok) {
            const j = await r.json();
            if (j && j.data) {
              const totalCredits = Number(j.data.total_credits) || 0;
              const totalUsage = Number(j.data.total_usage) || 0;
              const saldoRestante = Math.max(0, totalCredits - totalUsage);
              _orKeyCache = { k, at: now, used: totalUsage, total: totalCredits, saldo: saldoRestante };
            }
          }
        }
        if (_orKeyCache && _orKeyCache.k === k) {
          out.cred = { used: +(_orKeyCache.total - _orKeyCache.saldo).toFixed(2), total: +_orKeyCache.total.toFixed(2) };
          orOk = true;
        }
      }
    } catch (_) {}
    if (!orOk) {
      try {   // Créditos de voz (ElevenLabs): caracteres usados / limite
        const c = await cloud.elevenCredits();
        out.cred = { used: +c.usado || 0, total: +c.limite || 0 };
      } catch (_) {}
    }
    return out;
  });
  direct('cmd:stt',        () => ({ text: '' }));   // sem reconhecimento nativo: o renderer cai no MediaRecorder
  /* Voz (Whisper local): o renderer grava, converte para PCM 16 kHz Float32 e manda os bytes.
   * opts.modo: 'ptt' (F1 / clique no mic: o texto vira comando mesmo sem a wake word)
   *            'wake' (escuta contínua: só vale se a frase começar com "dudu"; senão é descartada). */
  direct('cmd:transcribe', async (bytes, opts) => {
    opts = opts || {};
    const modo = opts.modo === 'wake' ? 'wake' : 'ptt';
    let bruto = '';
    try {
      bruto = await require('./features/whisper-stt').transcrever(bytes, {
        onProgress: (pct) => _avisaVoz('Baixando o modelo de voz… ' + pct + '% (só na primeira vez)')
      });
    } catch (e) {
      console.error('[voz] whisper:', e && e.message);
      const offline = /fetch|network|ENOTFOUND|ECONN|ETIMEDOUT|getaddrinfo/i.test(String(e && e.message));
      return { ok: false, text: '', erro: offline ? 'Sem internet para baixar o modelo de voz (~510 MB, só na primeira vez).' : 'Não consegui transcrever o áudio.' };
    }
    const w = require('./features/voz-entrada').semWake(bruto);
    if (modo === 'wake' && !w.wake) return { ok: true, text: '', wake: false };   // conversa qualquer: descarta
    if (w.wake) { try { require('./features/whisper-stt').liberarLogo(); } catch (_) {} }   // ouviu "Dudu": fecha o processo de voz 10 s depois
    if (modo === 'wake') {   // ouviu "Dudu": mostra a barra (em jogo, o balão do companheiro: a barra tomaria o foco do jogo)
      let emJogo = false; try { emJogo = require('./game/game-overlay').isGameMode(); } catch (_) {}
      if (emJogo) { if (!w.resto) { try { companion.say('Pois não? Pode falar…', 'ok', false, 6000); } catch (_) {} } }
      else { try { require('./windows').showCommand({ manter: true }); } catch (_) {} }
    }
    const cmd = String(w.resto || '').slice(0, 200);
    if (cmd) marcaVoz(cmd);   // D3: a barra vai rodar este texto como comando de voz
    _ultTranscricao = { bruto: String(bruto || ''), texto: cmd, modo, wake: !!w.wake, t: Date.now() };   // "status voz"
    return { ok: true, text: cmd, wake: w.wake, bruto };
  });
  direct('voz:wake', () => config.get('voz.wakeWord', false) === true);   // desligada na instalação nova: ouvir "Dudu" carrega o Whisper (~1 GB de RAM)
  direct('voz:status',     () => { try { return vozEntradaStatus(); } catch (_) { return { ouvindo: false }; } });
}

/* ---- Diagnóstico por comando ("status gamer" / "status voz") ---- */
const _hhmmss = (ms) => (ms ? new Date(ms).toLocaleTimeString('pt-BR') : 'nunca');
const _seg = (ms) => (ms ? Math.round((Date.now() - ms) / 1000) + 's atrás' : 'nunca');

/** Últimas linhas do powershell-stderr.log (erros dos scripts do detector de janela). */
function _stderrPs(n) {
  try {
    const f = path.join(app.getPath('userData'), 'logs', 'powershell-stderr.log');
    const linhas = fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean);
    return linhas.slice(-n).map((l) => l.slice(0, 200));
  } catch (_) { return null; }
}

async function _statusGamer() {
  const L = ['MODO GAMER'];
  let coach, det, olh, wd;
  try { coach = require('./game/game-coach'); det = require('./game/game-detector'); olh = require('./game/olheiro'); wd = require('./capture/window-detect'); }
  catch (e) { return 'Não consegui carregar os módulos de jogo: ' + e.message; }
  const th = (() => { try { return det.pollStatus(); } catch (_) { return null; } })();
  let ativo = false; try { ativo = require('./scheduler/game-throttle').isGameActive(); } catch (_) {}
  L.push('gameCoachEnabled: ' + coach.isEnabled());
  L.push('gameThrottle.isGameActive(): ' + ativo);
  if (th) L.push('polling: ' + (th.rodando ? 'rodando' : 'PARADO (start() não foi chamado ou já parou)') + ' · ' + th.ticks + ' leituras · última ' + _seg(th.ultTick) + ' · ' + th.procsConhecidos + ' processos conhecidos' + (th.ultErro ? ' · ERRO: ' + th.ultErro : ''));
  const cur = det.current();
  L.push('gameDetector.current(): ' + (cur ? cur.name + ' (' + cur.processName + ', pid ' + cur.pid + ', desde ' + _hhmmss(cur.since) + ')' : 'nenhum jogo'));
  const ses = coach.session();
  L.push('gameCoach.session(): ' + (ses ? ses.name + ' (sessão ativa)' : 'nenhuma') + ' · iniciado: ' + coach.iniciado());
  const o = olh.status();
  L.push('olheiro.status(): ' + (o.iniciado ? 'iniciado' : 'NÃO iniciado') + ', ' + (o.ativa ? 'acompanhando ' + o.jogo + ' (perfil ' + o.perfil + ', ' + o.falas + ' falas' + (o.mudo ? ', mudo' : '') + ')' : 'sem sessão'));
  try {
    const fg = await wd.getForegroundWindow({ timeoutMs: 6000 });
    L.push('janela em foco agora: processo "' + fg.processName + '" · título "' + String(fg.title).slice(0, 60) + '" · pid ' + fg.pid + ' · tela cheia: ' + fg.fullscreen + ' · exclusiva: ' + fg.exclusive);
    let origem = null; try { origem = require('./scheduler/game-throttle')._detecta(fg); } catch (_) {}
    L.push('isto seria jogo? ' + (origem ? 'SIM (' + origem + ')' : 'não') + ' — dica: o foco está na barra do Du-Du ao digitar o comando; para testar um jogo, dê alt-tab nele e use "status gamer" por voz/atalho depois.');
  } catch (e) { L.push('janela em foco: FALHOU — ' + e.message); }
  const er = _stderrPs(4);
  L.push('powershell-stderr.log: ' + (er === null ? 'sem arquivo (nenhum erro registrado)' : er.length ? '\n  ' + er.join('\n  ') : 'vazio'));
  return L.join('\n');
}

function _statusVoz() {
  const L = ['VOZ'];
  let w = null; try { w = require('./features/whisper-stt').status(); } catch (e) { L.push('whisper: indisponível — ' + e.message); }
  if (w) {
    L.push('modelo Whisper: ' + w.modelo + ' · ' + (w.carregado ? 'carregado na RAM' : w.carregando ? 'carregando/baixando…' : 'ainda não carregado (carrega no 1º uso)'));
    L.push('initial_prompt: ' + (w.initialPrompt ? 'ligado' : 'esta versão do transformers.js não aceitou — transcrevendo sem ele') + (w.ultMs ? ' · última transcrição levou ' + w.ultMs + ' ms' : ''));
    if (w.processo) L.push('processo de voz: ' + w.processo);
    if (w.ultErro) L.push('último erro: ' + w.ultErro.slice(0, 160));
  }
  L.push('wake word "Dudu": ' + (config.get('voz.wakeWord', false) === true ? 'LIGADA' : 'desligada') + ' · F1: aperte uma vez e fale (para sozinho quando você termina; funciona até dentro do jogo)');
  try { const v = vozEntradaStatus(); L.push('voz-entrada.txt: ' + (v && v.ouvindo ? 'ouvindo' : 'parado')); } catch (_) {}
  if (_ultTranscricao) {
    const u = _ultTranscricao;
    L.push('última frase (' + u.modo + ', ' + _seg(u.t) + '): "' + u.bruto + '"' + (u.texto !== u.bruto ? ' → comando "' + u.texto + '"' : '') + (u.modo === 'wake' && !u.wake ? ' (descartada: sem "dudu")' : ''));
  } else L.push('última frase: nenhuma ainda nesta sessão');
  
  // Status TTS e último fallback
  try {
    const st = tts.status();
    L.push('provedor TTS: ' + st.provider + (st.cloudAvailable ? ' (cloud disponível)' : ' (sem cloud)') + ' · cache: ' + (st.cacheCount || 0) + ' áudios');
    if (st.fish && config.get('tts.provider', 'fish') === 'fish') {
      const f = st.fish;
      L.push('Fish Audio: chave ' + (f.temChave ? 'salva' : 'FALTANDO') + ' · Voice ID ' + (f.vozValida ? 'ok (' + f.voz.slice(0, 8) + '…)' : 'INVÁLIDO' + (f.voz ? ' ("' + f.voz.slice(0, 24) + '")' : ' (vazio)')) + ' · modelo ' + f.modelo);
    }
    if (st.ultimoFallback) {
      const f = st.ultimoFallback;
      L.push('⚠ último fallback (' + _seg(f.t) + '): ' + f.motivo + ' · provedor: ' + f.provider);
      if (f.explicacao) L.push('   → ' + f.explicacao);
    }
  } catch (_) {}
  
  return L.join('\n');
}
let _orKeyCache = null;   // cache do saldo OpenRouter (cmd:tk)
/** Mensagem de estado da voz (ex.: download do modelo) para o balão da barra. */
function _avisaVoz(msg) {
  try { const c = require('./windows').getCommand(); if (c && !c.isDestroyed()) c.webContents.send('cmd:voz-status', String(msg)); } catch (_) {}
}
/** Liga/desliga a escuta contínua pela wake word "Dudu" (guardado em voz.wakeWord e avisado à barra). */
function setWakeWord(on) {
  config.set('voz.wakeWord', !!on);
  try { const c = require('./windows').getCommand(); if (c && !c.isDestroyed()) c.webContents.send('cmd:wake', !!on); } catch (_) {}
}
const vozEntradaStatus = () => require('./features/voz-entrada').status();

/* ---- Config vista pelo renderer: segredos nunca voltam em texto ---- */

/* Chaves que os renderers podem GRAVAR por cfg:toggle (antes qualquer caminho passava).
 * Levantamento (config.html, settings, onboarding): nenhum renderer LÊ segredo; só gravam.
 * As planas do fim (screenFreq … aiModel, pin … dev) são o que as telas gravam hoje; mantidas
 * para não mudar comportamento, mesmo que nenhum módulo leia algumas delas. */
const CFG_TOGGLE_PERMITIDAS = new Set([
  // config.html (switches)
  'appearance.cursor', 'appearance.cursorEstilo', 'appearance.capa', 'appearance.nota', 'appearance.menus',
  'games.gameCoachEnabled', 'games.companionInGame', 'games.lol.autoCards', 'games.rocketLeague.on', 'mlEnabled', 'mlCacheRespostas',
  'pin', 'spin', 'login', 'comp', 'guarda', 'diarioAuto', 'fechar', 'dev',
  // settings / onboarding
  'ai.provider', 'ai.gemini.key', 'ai.claude.key', 'ai.openrouter.key',
  'ai.gemini.model', 'ai.claude.model', 'ai.openrouter.model', 'ai.ollama.modelLarge',
  'tts.fish.voiceId', 'tts.eleven.voiceId', 'feedback.discordWebhook',
  'screenFreq', 'screenPct', 'talkCooldown', 'ttsVolume', 'ttsProvider', 'aiProvider', 'aiModel'
]);

const _ehSegredo = (k) => config.SECRET_PATHS.includes(k);
const _prefixoDeSegredo = (k) => config.SECRET_PATHS.some((sp) => sp.startsWith(k + '.'));

/** cfg:get — segredo: só true/false (tem ou não tem). Prefixo de segredo: subárvore do getSafe (segredos já viram booleanos). */
/* Switches da tela Configurações que NÃO moram no config: cada um lê e grava onde o recurso realmente olha
 * (antes "Modo companheiro", "Guarda de foco", "Diário automático", "Sempre por cima", "Iniciar com o Windows"…
 * gravavam uma chave solta no config que ninguém lia, e ligar/desligar não fazia nada). */
const _loginOpts = () => (app.isPackaged ? {} : { path: process.execPath, args: ['"' + app.getAppPath() + '"'] });
const SWITCHES = {
  comp:        { get: () => { try { return companion.ativo(); } catch (_) { return !!state.get('compOn', false); } },
                 set: (v) => { if (v) companion.open(); else companion.close(); try { require('./windows').emitChange(); } catch (_) {} } },
  compJogos:   { get: () => config.get('games.companionAutoOnGame', true) !== false,
                 set: (v) => { try { companion.setAutoNosJogos(!!v); } catch (_) { config.set('games.companionAutoOnGame', !!v); } } },
  diarioAuto:  { get: () => state.get('diary.autoOn', true) !== false, set: (v) => require('./features/diary').autoSet(!!v) },
  pin:         { get: () => !!state.get('pinned', false),
                 set: (v) => { const w = require('./windows'); w.setCmdPinned(!!v); state.set('pinned', !!v); w.broadcast('pin:changed', !!v); } },
  spin:        { get: () => !!state.get('spotPin', false),
                 set: (v) => { const on = require('./features/spotify-bridge').setPin(!!v); const sw = require('./windows').getSpotify(); if (sw && !sw.isDestroyed()) sw.setAlwaysOnTop(true, on ? 'screen-saver' : 'floating'); } },
  login:       { get: () => { try { return !!app.getLoginItemSettings(_loginOpts()).openAtLogin; } catch (_) { return false; } },
                 set: (v) => { try { app.setLoginItemSettings(Object.assign({ openAtLogin: !!v }, _loginOpts())); } catch (_) {} } },
  wake:        { get: () => config.get('voz.wakeWord', false) === true, set: (v) => setWakeWord(!!v) },
  voz:         { get: () => config.get('tts.enabled', true) !== false, set: (v) => { config.set('tts.enabled', !!v); if (!v) { try { require('./tts/fila-fala').parar(); } catch (_) {} } } },
  espiar:      { get: () => state.get('espiar.on', true) !== false, set: (v) => require('./features/screen-comments').setOn(!!v) },
  desenho:     { get: () => state.get('desenho.on', true) !== false, set: (v) => state.set('desenho.on', !!v) },
  desenhoAviso:{ get: () => state.get('desenho.aviso', true) !== false, set: (v) => state.set('desenho.aviso', !!v) },
  modo100:     { get: () => { try { return !!require('./game/game-coach').modoTeste(); } catch (_) { return false; } },
                 set: (v) => { try { require('./game/game-coach').handleCommand(v ? 'ativar modo teste' : 'desativar modo teste'); } catch (_) {} } }
};

function _cfgGetSeguro(key, fb) {
  if (!key) {   // tela Configurações: config inteiro (sem segredos) + o estado real dos switches acima + valores flat
    const o = Object.assign({}, config.getSafe());
    for (const k of Object.keys(SWITCHES)) { try { o[k] = !!SWITCHES[k].get(); } catch (_) {} }
    // Expõe chaves flat legacy (ttsVolume etc.) para que a UI antiga continue funcionando
    o.ttsVolume = Math.round((+config.get('tts.volume', 1.0) || 1) * 100);
    o.ttsProvider = config.get('tts.provider', 'fish');
    o.screenFreq = config.get('screenCapture.intervalMinutes.min', 30);
    o.screenPct = config.get('screenCapture.musicChancePercent', 30);
    o.talkCooldown = config.get('games.watchTogether.talkCooldownSeconds', 100);
    o.aiProvider = config.get('ai.provider', 'auto');
    o.aiModel = config.get('ai.gemini.model', 'gemini-4-hydrogen');
    try { o.cursorEstilos = Array.from(require('./features/cursores')._estilosDoZip()).sort(); } catch (_) { o.cursorEstilos = []; }   // lista "Estilo do cursor"
    return o;
  }
  if (SWITCHES[String(key)]) { try { return !!SWITCHES[String(key)].get(); } catch (_) { return fb; } }
  const k = String(key);
  if (_ehSegredo(k)) return !!config.get(k, '');
  if (_prefixoDeSegredo(k)) {
    const sub = k.split('.').reduce((o, p) => (o && typeof o === 'object') ? o[p] : undefined, config.getSafe());
    return sub === undefined ? fb : sub;
  }
  return config.get(k, fb);
}

/* Efeito imediato de alguns switches (antes só gravavam no config e nada acontecia). */
function _efeitoCfg(k, v) {
  if (k === 'appearance.cursor') { try { require('./features/cursores').ligar(!!v).catch(() => {}); } catch (_) {} }
  if (k === 'appearance.cursorEstilo') { try { require('./features/cursores').escolher(v).catch(() => {}); } catch (_) {} }
}

/** Mapa de chaves flat legadas (renderer) para dot-paths corretos (config-store). */
const CFG_FLAT_MAP = {
  ttsVolume: 'tts.volume',
  ttsProvider: 'tts.provider',
  screenFreq: 'screenCapture.intervalMinutes.min',
  screenPct: 'screenCapture.musicChancePercent',
  talkCooldown: 'games.watchTogether.talkCooldownSeconds',
  aiProvider: 'ai.provider',
  aiModel: 'ai.gemini.model'   // simplificado: grava no Gemini por padrão (antes não gravava em lugar nenhum)
};

/** Transforma valores flat antes de salvar (ex.: ttsVolume 0-100 → tts.volume 0.0-1.0). */
function _cfgTransform(flatKey, val) {
  if (flatKey === 'ttsVolume') return Math.max(0, Math.min(1, (+val || 0) / 100));
  /* as telas usam 'elevenlabs'; o TTS (tts-manager / cloud-provider) entende 'eleven' */
  if (flatKey === 'ttsProvider') return String(val || '') === 'elevenlabs' ? 'eleven' : val;
  if (flatKey === 'screenFreq') return Math.max(5, Math.min(240, Math.round(+val) || 30));
  if (flatKey === 'talkCooldown') return Math.max(30, Math.min(600, Math.round(+val) || 100));
  if (flatKey === 'appearance.cursorEstilo') return /^[a-z0-9]{1,24}$/.test(String(val || '')) ? String(val) : '';   // '' = igual à barra
  return val;
}

/* Depois de gravar: o intervalo de comentários de tela é um sorteio entre min e max (max = 2x o mínimo). */
function _depoisDeGravar(mapped, v) {
  if (mapped === 'screenCapture.intervalMinutes.min') config.set('screenCapture.intervalMinutes.max', Math.min(480, v * 2));
}

/** Voice ID do Fish: vazio = volta para a voz padrão; URL da voz vira o ID; o resto é recusado com explicação. */
function _confereFishVoz(v) {
  const bruto = String(v == null ? '' : v).trim();
  if (!bruto) return config.DEFAULTS.tts.fish.voiceId;
  const id = config.normalizaFishVoz(bruto);
  if (!/^[0-9a-f]{32}$/.test(id)) {
    throw Object.assign(new Error('Isso não parece um Voice ID do Fish. Cole o endereço da voz (fish.audio/m/…) ou o ID de 32 letras e números.'), { user: true });
  }
  return id;
}
function _voiceIdMudou(k) { if (k === 'tts.fish.voiceId' || k === 'tts.eleven.voiceId') { try { tts.resetAvisos(); } catch (_) {} } }

/** cfg:toggle — só chaves da lista; aceita (chave, valor) ou ({ chave: valor, ... }). Nunca devolve segredo. */
function _cfgToggleSeguro(key, val) {
  if (key && typeof key === 'object' && !Array.isArray(key)) {
    const chaves = Object.keys(key);
    const proibida = chaves.find((k) => !CFG_TOGGLE_PERMITIDAS.has(k));
    if (proibida) throw new Error('Configuração não permitida: ' + proibida);
    for (const k of chaves) {
      const mapped = CFG_FLAT_MAP[k] || k;
      let transformed = _cfgTransform(k, key[k]);
      if (mapped === 'tts.fish.voiceId') transformed = _confereFishVoz(transformed);
      config.set(mapped, transformed);
      _depoisDeGravar(mapped, transformed);
      _efeitoCfg(mapped, transformed);
      _voiceIdMudou(mapped);
    }
    return true;
  }
  const k = String(key || '');
  if (SWITCHES[k]) { SWITCHES[k].set(!!val); try { return !!SWITCHES[k].get(); } catch (_) { return !!val; } }
  if (!CFG_TOGGLE_PERMITIDAS.has(k)) throw new Error('Configuração não permitida: ' + k);
  const mapped = CFG_FLAT_MAP[k] || k;
  let transformed = _cfgTransform(k, val);
  if (mapped === 'tts.fish.voiceId') transformed = _confereFishVoz(transformed);
  config.set(mapped, transformed);
  _depoisDeGravar(mapped, transformed);
  _efeitoCfg(mapped, transformed);
  _voiceIdMudou(mapped);
  return _ehSegredo(mapped) ? !!val : config.get(mapped);
}

/* F1: botão "Copiar diagnóstico" — copia versão, IA, ML e o fim dos logs (sem chaves) */
function _copiaDiagnostico() {
  try {
    const { clipboard, dialog } = require('electron');
    const txt = require('./utils/logger').diagnostico();
    clipboard.writeText(txt);
    dialog.showMessageBox({ type: 'info', title: 'Diagnóstico copiado', noLink: true, buttons: ['OK', 'Abrir pasta dos logs'],
      message: 'Copiei o diagnóstico do Du-Du (' + txt.split('\n').length + ' linhas).',
      detail: 'É só colar (Ctrl+V) junto com a descrição do problema. Nenhuma chave de API vai junto.' })
      .then((r) => { if (r.response === 1) require('electron').shell.openPath(require('./utils/logger').caminho()); })
      .catch(() => {});
  } catch (e) { console.error('[ipc] diagnóstico:', e.message); }
}

/* F4: botão "Testar" das chaves. prov: 'gemini' | 'claude' | 'openrouter' | 'ollama' | 'auto' | 'fish' | 'eleven' */
async function _testaChave(prov) {
  const p = String(prov || 'auto');
  try {
    if (p === 'fish' || p === 'eleven') return { ok: true, msg: await cloud.testar(p) };
    const alvo = p === 'auto' ? aiRouter.currentProvider() : p;
    const cli = { gemini: './ai/gemini-client', claude: './ai/claude-client', openrouter: './ai/openrouter-client', ollama: './ai/ollama-client' }[alvo];
    if (!cli) return { ok: false, msg: 'Provedor desconhecido: ' + alvo };
    const c = require(cli);
    if (alvo === 'gemini' && !c.hasKey()) return { ok: false, msg: 'Sem chave do Gemini salva.' };
    if (alvo === 'openrouter' && !c.hasKey()) return { ok: false, msg: 'Sem chave do OpenRouter salva.' };
    if (alvo === 'claude' && !config.get('ai.claude.key')) return { ok: false, msg: 'Sem chave da Claude salva.' };
    const r = await c.callText('Responda apenas: OK', [{ role: 'user', content: 'teste' }], { maxTokens: 16, light: true, timeout: 20000 });
    return { ok: true, msg: alvo + ' respondeu: ' + String(r || '').trim().slice(0, 40) };
  } catch (e) {
    return { ok: false, msg: String((e && e.message) || e).slice(0, 200) };
  }
}

function register(windows) {
  /* Config */
  h(INVOKE.CFG_TESTAR,       (prov)      => _testaChave(prov));
  h(INVOKE.CFG_GET,          (key, fb)   => _cfgGetSeguro(key, fb));
  h(INVOKE.CFG_TOGGLE,       (key, val)  => _cfgToggleSeguro(key, val));
  h(INVOKE.CFG_IMPORT_ENV,   (opts)      => envImporter.importEnv(opts || {}));
  h(INVOKE.CFG_CHECK_UPDATE, async ()    => autoUpdater.checkForUpdate());
  /* AI */
  /* Campo "Descrever com IA" dos Lembretes: devolve o lembrete pronto ({ kind, name, ... }) ou { error }.
   * Antes pedia à IA uma "intenção" genérica, que não tinha o formato do lembrete, e o campo nunca funcionava. */
  h(INVOKE.AI_PARSE, async (text) => {
    const LI = require('./features/lembrete-interpreta');
    const r = await LI.interpretar(String(text || ''), { usarIA: true, forcarIA: true });
    if (r) return r;
    return { error: aiRouter.hasCloudProvider()
      ? 'Não entendi esse lembrete. Tente algo como “beber água a cada 1h das 9 às 18” ou “estudar 2h por dia”.'
      : 'Não entendi esse lembrete, e sem uma chave de IA só entendo frases como “beber água a cada 1h das 9 às 18” ou “estudar 2h por dia”.' };
  });
  /* TTS — retorna resultado DIRETO (sem wrapper {ok,data}) para compatibilidade com o renderer */
  for (const ch of [INVOKE.CMD_FALA, INVOKE.CMD_ELEVEN]) {
    try { ipcMain.removeHandler(ch); } catch (_) {}
    ipcMain.handle(ch, async (_event, t, l) => {
      try {
        // ✓ Sempre tenta gerar TTS, mesmo se provider for 'off', com fallback PowerShell
        const result = await tts.speak(t || '', l || 'pt');
        if (result && result.audio) return result;
        
        // Fallback: gerar via PowerShell e retornar null (renderer não toca, mas ao menos tentamos)
        _falaPowershell(t || '');
        return { audio: null, local: false };
      }
      catch (e) {
        // Em caso de erro, tenta fallback PowerShell
        _falaPowershell(t || '');
        return { erro: e.user ? e.message : 'Erro de voz.', audio: null };
      }
    });
  }
  /* Fila única de falas: a barra e o chat do companheiro pedem a voz por aqui (prioridade "resposta",
   * sem balão: eles já mostram o texto). Resolve quando a fala terminou (a barra esconde o balão depois). */
  try { ipcMain.removeHandler('voz:falar'); } catch (_) {}
  ipcMain.handle('voz:falar', async (_event, t, o) => {
    o = o || {};
    /* barra escondida durante o jogo (comando de voz/F1): a resposta aparece no balão do companheiro */
    let balao = o.balao === true;
    try {
      const c = windows.getCommand();
      if (!balao && c && !c.isDestroyed() && _event.sender === c.webContents && !c.isVisible() && require('./game/game-overlay').isGameMode()) balao = true;
    } catch (_) {}
    return require('./tts/fila-fala').falar(String(t || ''), { prioridade: o.prioridade || 'resposta', balao, humor: o.humor, origem: o.origem || 'janela' });
  });
  ipcMain.removeAllListeners('tts:fim');
  ipcMain.on('tts:fim', (_event, id, erro) => { try { require('./tts/fila-fala').terminou(id, !!erro); } catch (_) {} });
  h(INVOKE.ELEVEN_VOZES,    async ()     => cloud.elevenVoices());
  h(INVOKE.ELEVEN_CHAVE,    async (k)    => { config.set('tts.eleven.key', k); try { tts.resetAvisos(); } catch (_) {} return true; });
  h(INVOKE.FISH_CHAVE,      async (k)    => { config.set('tts.fish.key',   k); try { tts.resetAvisos(); } catch (_) {} return true; });
  h(INVOKE.ELEVEN_CREDITOS, async ()     => cloud.elevenCredits());
   h(INVOKE.CMD_SFX,         ()           => config.get('sounds', { enabled: true }));

  h(INVOKE.CLAUDE_USO,      ()           => state.get('claudeUso'));
  /* Command bar */
  //
  // CMD_RUN e CMD_SUGGEST são registrados fora do wrapper h() porque o renderer
  // em command/renderer.js consome o resultado DIRETO (r.msg, r.error, r.humor…).
  // O wrapper h() envolve tudo em { ok, data } e quebraria a leitura no renderer.
  //
  // Fluxo CMD_RUN:
  //   1. Tenta skill → se ok, retorna resultado da skill.
  //   2. Nenhuma skill bate → repassa para aiRouter (chat livre do Dudu).
  //   3. Erros → retorna { error: mensagem } no formato que o renderer trata.
  //
  try { ipcMain.removeHandler(INVOKE.CMD_RUN); } catch (_) {}
  ipcMain.handle(INVOKE.CMD_RUN, async (_event, t, ctx) => {
    windows.setCmdRunning(true);   // enquanto executa, a barra não some sozinha
    try {
      // guarda o comando no histórico recente (últimos 50, sem repetir) para o dropdown 最近
      try {
        const _cmdTxt = String(t || '').trim();
        if (_cmdTxt) {
          const _hl = (state.get('cmdHist', []) || []).filter((x) => x !== _cmdTxt);
          _hl.push(_cmdTxt);
          state.set('cmdHist', _hl.slice(-50));
        }
      } catch (_) {}
      // ---- Gatilhos ("quando eu abrir X, faça Y"): resolvidos aqui, antes de qualquer outra coisa (IA, ML, skills),
      //      para nada no caminho fingir que criou um gatilho sem criar ----
      {
        let G = null; try { G = require('./features/gatilhos'); } catch (e) { console.error('[gatilhos] carregar:', e && e.message); }
        const gp = G && (() => { try { return G.parse(t); } catch (e) { console.error('[gatilhos] parse:', e && e.message); return null; } })();
        if (gp) {
          let r; try { r = await G.executar(gp); } catch (e) { r = { error: 'Não consegui mexer nos gatilhos: ' + ((e && e.message) || e) }; }
          console.log('[gatilhos] pedido (' + gp.tipo + ') → ' + String((r && (r.msg || r.error)) || '').slice(0, 120));
          if (r) { await _falaResp(r, windows, _event); return r; }
        } else if (G && G.pareceGatilho && G.pareceGatilho(t)) {
          console.log('[gatilhos] frase não entendida: ' + String(t).slice(0, 80));
          return { error: 'Não entendi esse gatilho. Escreva assim: “quando eu abrir o clip studio, liga o modo desenho” (o programa, uma vírgula e o comando).' };
        }
      }

      // ---- Reiniciar o próprio Du-Du (botão #rstb e comando "reiniciar du-du") ----
      if (/^(?:reiniciar|reinicia|reinicie|restart)(?: o| a)? (?:du-?du|app|programa|aplicativo|lembretes|barra)$/.test(String(t || '').trim().toLowerCase())) {
        windows.openReiniciar('RESTART???');   // pergunta antes (YES reinicia, NO só fecha)
        return { msg: 'Quer mesmo reiniciar o Du-Du? Confirme na janela.' };
      }

      // ---- Escuta contínua pela wake word "Dudu" ("ativar wake word" / "desativar escuta") ----
      {
        const nw = String(t || '').trim().toLowerCase().replace(/[.!?,]+$/g, '');
        const mw = nw.match(/^(ativar|ativa|ligar|liga|desativar|desativa|desligar|desliga)(?: a| o)? (?:wake ?word|palavra de ativa[cç][aã]o|escuta cont[ií]nua|escuta)(?: por voz| do du-?du)?$/);
        if (mw) {
          const on = !/^des/.test(mw[1]);
          setWakeWord(on);
          return { msg: on ? 'Escuta ligada. Diga "Dudu" e o comando. O áudio é processado só aqui no seu PC, mas o modelo de voz ocupa cerca de 1 GB de RAM enquanto a escuta estiver ligada (o F1 não precisa dela). Para desligar: "desativar escuta".' : 'Escuta desligada. O modelo de voz sai da memória em até 2 minutos.', humor: 'feliz' };
        }
      }

      // ---- "atualize-se" / "verificar atualização" (texto ou voz): narra cada etapa ----
      if (autoUpdater.ehComandoAtualizar(t)) {
        const dizer = (m, h) => {
          require('./tts/falar').falar(m, h, { balao: false });   // só a voz; o texto vai para a barra abaixo
          _avisaVoz(m);
        };
        autoUpdater.atualizarComNarracao(dizer);   // segue em segundo plano (baixar pode demorar)
        return { msg: 'Verificando atualizações…', humor: 'animado', semUso: true };
      }

      // ---- Diagnóstico: "status gamer" / "status voz" ----
      {
        const ns = String(t || '').trim().toLowerCase().replace(/[.!?,]+$/g, '');
        if (/^status (?:do )?(?:modo )?gamer$/.test(ns)) return { msg: await _statusGamer(), humor: 'ok', semUso: true };
        if (/^status (?:da |de )?(?:voz|whisper|microfone)$/.test(ns)) return { msg: _statusVoz(), humor: 'ok', semUso: true };
      }

      // ---- "bom dia" / "boa tarde" / "boa noite": responde com hora, data, mês e estação ----
      if (require('./utils/extras').parseSaudacao(t)) {
        return { msg: require('./windows').saudacaoTexto(new Date()), humor: new Date().getHours() < 5 ? 'sono' : 'feliz', semUso: true };
      }

      // ---- Guia rápido ("tutorial" / "guia rápido") ----
      if (/^\/?(?:tutorial|guia(?: rapido| rápido)?|abrir (?:o )?(?:tutorial|guia(?: rapido| rápido)?))$/.test(String(t || '').trim().toLowerCase())) {
        windows.openTutorial();
        return { msg: 'Abrindo o guia rápido…', humor: 'feliz' };
      }

      const _ml = (() => { try { return require('./ai/ml-brain'); } catch (_) { return null; } })();
      // comando interno escolhido pelo ML: o guia rápido é tratado aqui mesmo; o resto pelo execLocal
      const _execInterno = async (cmd) => {
        if (/^tutorial$/i.test(cmd)) { windows.openTutorial(); return { msg: 'Abrindo o guia rápido…', humor: 'feliz' }; }
        return v1CommandExecutor.execLocal(cmd);
      };
      const deVoz = _ehVoz(t);

      // ---- D3: resposta a "Você quis dizer …?" ----
      if (_duvida && Date.now() - _duvida.t < (_duvida.ttl || 60_000)) {
        const n = String(t || '').trim().toLowerCase().replace(/[.!?,]+/g, '').trim();
        if (RE_DUVIDA_SIM.test(n)) {
          const d = _duvida; _duvida = null;
          const r = await _execInterno(d.cmd);
          if (r && !r.error && _ml && d.frase) {   // confirmou: aprende a frase (de voz também). Pergunta do Du-Du (sem frase): nada a aprender
            (d.voz ? _ml.learnVoicePhrase(d.frase, d.cmd) : _ml.learnUserPhrase(d.frase, d.cmd)).catch(() => {});
          }
          const out = r || { msg: 'Pronto.' };
          if (out.msg || out.error) await _falaResp(out, windows, _event);
          return out;
        }
        if (RE_DUVIDA_NAO.test(n)) {
          const d = _duvida; _duvida = null;
          if (!d.frase) return { msg: d.nao || 'Beleza, deixei como está.', humor: 'ok' };   // pergunta feita pelo Du-Du (ex.: fim do horário de uma tarefa)
          if (_ml) _ml.learnNegative(d.frase, d.cmd).catch(() => {});   // não pergunta isso de novo para essa frase
          return { msg: 'Beleza, anotado que não era isso. Pode me dizer de outro jeito?', humor: 'ok' };
        }
      }
      if (!_duvida || _duvida.frase || Date.now() - _duvida.t >= (_duvida.ttl || 60_000)) _duvida = null;   // pergunta do Du-Du espera o "sim" até o prazo

      // ---- Cérebro: a IA entende o pedido pelo contexto e age pelas ferramentas (ai/cerebro.js) ----
      //      Atalhos exatos ("notas", "mixer", "volume 30", contas...) e skills do usuário continuam instantâneos.
      //      Sem IA na nuvem / sem crédito / cota acabada: devolve null e segue pelo caminho antigo logo abaixo.
      {
        const cer = (() => { try { return require('./ai/cerebro'); } catch (e) { console.error('[cerebro] carregar:', e && e.message); return null; } })();
        const nei = cer && cer.naoEraIsso(t);
        if (nei) { await _falaResp(nei, windows, _event); return nei; }
        let _ehSkill = false; try { _ehSkill = !!skillEngine.findByTrigger(t); } catch (_) {}
        if (cer && cer.disponivel() && !_ehSkill && !v1CommandExecutor.atalhoRapido(t)) {
          let rc = null;
          try { rc = await cer.pensar(t, { persona: _personaDudu(), hist: _historico() }); }
          catch (e) { console.error('[cerebro]', e && e.message); }
          if (rc && (rc.msg || rc.error)) {
            if (rc.msg) _guardaTroca(t, rc.msg);
            await _falaResp(rc, windows, _event);
            return rc;
          }
        }
      }

      // ---- v1 Command Interceptor ----
      const v1Result = await v1CommandExecutor.execLocal(t);
      if (v1Result) {
        if (v1Result.msg || v1Result.error) {
          await _falaResp(v1Result, windows, _event);
        }
        return v1Result;
      }

      // ---- Voz: nome de jogo/app falado (às vezes meio errado pelo Whisper: "Bala tro") → abre ----
      if (deVoz) {
        try {
          const L = require('./features/game-launcher');
          const app = L.findVoz(t);
          if (app) {
            const r = (await L.run(app)) || { msg: 'Abrindo ' + app.nome + '…' };
            try { require('./features/diary').autoLog('app', 'Abriu ' + app.nome); } catch (_) {}
            if (r.msg || r.error) await _falaResp(r, windows, _event);
            return r;
          }
        } catch (e) {
          console.error('[voz] abrir por voz:', e && e.message);
          if (e && e.user) { const r = { error: e.message }; await _falaResp(r, windows, _event); return r; }
        }
      }

      // ---- D2: roteador semântico local (ML ligado e pronto), antes das skills e da IA ----
      //      Só roda comandos seguros (X.comandoSeguro) e sem argumento livre (ml-intents).
      const _aberta = ehPerguntaAberta(t);   // conversa aberta: nem consulta o roteador local, vai direto para a IA
      if (!_aberta && _ml && _ml.isEnabled() && _ml.isReady()) {
        let av = null;
        try { av = await _ml.avaliaIntent(t); } catch (_) {}
        if (av && av.tipo === 'executar' && av.score >= ML_EXECUTA_MIN) {   // limiar alto: na dúvida, conversa com a IA
          const r = await _execInterno(av.cmd);
          if (r) {
            if (deVoz && !r.error) _ml.learnVoicePhrase(t, av.cmd).catch(() => {});
            if (r.msg || r.error) await _falaResp(r, windows, _event);
            return r;
          }
        }
        // D3: faixa de dúvida — só para frases curtas (perguntas longas vão para a IA)
        if (av && av.tipo === 'duvida' && String(t || '').trim().split(/\s+/).length <= 8) {
          _duvida = { frase: String(t || '').trim(), cmd: av.cmd, t: Date.now(), voz: deVoz };
          const out = { msg: 'Você quis dizer “' + av.cmd + '”? Responde "sim" ou "não".', humor: 'confuso' };
          await _falaResp(out, windows, _event);
          return out;
        }
      }


      // ---- Tour / Health-check command ----
      const _tourTrigger = /^\s*\/?tour\s*$/i;
      if (_tourTrigger.test(String(t || ''))) {
        return await tourHealth.run();
      }

      // ---- Interceptação: criar skill ----
      const _skillCreateTrigger = /\b(criar?\s+skill|nova\s+skill|aprender\s+comando)\b/i;
      if (_skillCreateTrigger.test(String(t || ''))) {
        // Remove os gatilhos para manter só a descrição do que fazer
        const desc = String(t || '').trim()
          .replace(/^(criar?\s+skill|nova\s+skill|aprender\s+comando)\s*/i, '')
          .trim();
        const descFinal = desc || String(t || '').trim();
        const genResult = await skillGenerator.generateSkill(descFinal);
        if (genResult.ok) {
          // Recarrega as skills para disponibilização imediata
          skillEngine.reload();
        }
        return { ok: genResult.ok, msg: genResult.msg, humor: genResult.ok ? 'animado' : 'triste' };
      }

      const result = await skillEngine.run(t, ctx || {});
      // A skill was found and executed (even if it errored internally) → return as-is
      if (result && result.ok) return result;
      // If skill-engine explicitly matched a skill but it failed, return the error
      if (result && result.matched) return result;

      // ---- Nenhuma skill encontrada → Dudu responde via IA ----
      // Instrução base SEMPRE presente; o universo do Du-Du entra como complemento
      // (antes o universo substituía a base e a resposta ia longe, com o TTS lendo tudo).
      const DUDU_SYSTEM = _personaDudu();
      const pergunta = String(t || '').trim();
      const hist = _historico();   // E7: contexto das últimas trocas

      // D6: cache semântico (opcional; só sem conversa em andamento, nunca para hora/data/tela)
      let msg = '';
      if (!hist.length && _ml) { try { msg = (await _ml.cacheBusca(pergunta)) || ''; } catch (_) {} }
      if (!msg) {
        let reply;
        try {
          reply = await aiRouter.callText(DUDU_SYSTEM, [...hist, { role: 'user', content: pergunta }], { maxTokens: 300 });
        } catch (e) {
          // F5: nenhuma IA configurada -> aviso claro + atalho para as Configurações
          if (!aiRouter.hasCloudProvider()) {
            try { windows.openSettings(); } catch (_) {}
            const out = { error: 'Ainda não tenho nenhuma IA configurada para conversar. Abri as Configurações: cole uma chave (o Gemini tem plano grátis) ou ligue o Ollama.', humor: 'confuso' };
            await _falaResp(out, windows, _event);
            return out;
          }
          console.error('[chat] todas as IAs falharam:', _msgErroIA(e));
          const out = { error: 'Não consegui falar com a IA agora: ' + _msgErroIA(e), humor: 'triste' };
          await _falaResp({ msg: 'Não consegui falar com a IA agora.' }, windows, _event);
          return out;
        }
        msg = String(reply || '').trim();
        if (!msg) {
          const out = { error: 'A IA respondeu em branco. Tente de novo ou veja "status ia".', humor: 'confuso' };
          await _falaResp(out, windows, _event);
          return out;
        }
        if (msg && !hist.length && _ml) _ml.cacheGuarda(pergunta, msg).catch(() => {});
      }
      if (msg) _guardaTroca(pergunta, msg);

      // Dispara TTS (com fallback PowerShell). A resposta vai só para a barra (#bubble) pelo retorno abaixo.
      if (msg) {
        await _falaResp({ msg, humor: 'ok' }, windows, _event);
      }

      return { ok: true, msg, humor: 'ok' };
    } catch (e) {
      console.error('[CMD_RUN]', e && e.stack || e);
      return { error: e.user ? e.message : 'Algo deu errado (' + _msgErroIA(e) + ').', humor: 'triste' };   // o motivo real aparece no balão
    } finally {
      windows.setCmdRunning(false);
    }
  });

  // CMD_SUGGEST: retorna array diretamente (renderer usa (l||[]).filter(...))
  try { ipcMain.removeHandler(INVOKE.CMD_SUGGEST); } catch (_) {}
  ipcMain.handle(INVOKE.CMD_SUGGEST, async (_event, t) => {
    try {
      const list = await skillEngine.suggest(t);
      // Inject the tour suggestion when input is empty or matches "tour"
      const q = String(t || '').toLowerCase().trim();
      if (!q || q === 'tour' || q === '/tour' || 'tour'.startsWith(q) || '/tour'.startsWith(q)) {
        const tourEntry = {
          id:          '__tour__',
          name:        'Tour & Check-up',
          description: 'Verifica todos os subsistemas e mostra um guia de comandos',
          triggers:    ['tour', '/tour'],
          tag:         'favorito'
        };
        // Prepend only if not already present
        if (!list.find(s => s.id === '__tour__')) list.unshift(tourEntry);
      }
      return list;
    } catch (_) { return []; }
  });

  // CMD_HIST: array direto (o dropdown 最近 do renderer filtra o histórico recente)
  try { ipcMain.removeHandler(INVOKE.CMD_HIST); } catch (_) {}
  ipcMain.handle(INVOKE.CMD_HIST, () => { try { const l = state.get('cmdHist', []); return Array.isArray(l) ? l : []; } catch (_) { return []; } });
  /* Pin */
  h(INVOKE.PIN_GET,    ()    => state.get('pinned', false));
  h(INVOKE.PIN_TOGGLE, (val) => {
    const next = val !== undefined ? !!val : !state.get('pinned', false);
    state.set('pinned', next); windows.broadcast('pin:changed', next);
    try { const nw = windows.getNotes(); if (nw && !nw.isDestroyed()) nw.setAlwaysOnTop(next, 'screen-saver'); } catch (_) {}
    return next;
  });
  /* Spotify */
  h(INVOKE.SP_STATE,  async ()    => spotify.getState());
  h(INVOKE.SP_CMD,    async (a,v) => spotify.command(a, v));
  h(INVOKE.SP_SETID,  async (id)  => spotify.setClientId(id));
  h(INVOKE.SP_LOGIN,  async ()    => spotify.startLogin());
  h(INVOKE.SP_RESET,  async ()    => spotify.reset());
  h(INVOKE.SP_BLOOM,  async (on)  => spotify.setBloom(on));
  h(INVOKE.SP_PIN,    async (on)  => spotify.setPin(on));
  h(INVOKE.SP_ART,    async (url) => spotify.getArtBase64(url));
  h(INVOKE.SP_MINI,   async (on)  => spotify.setMini(on));
  /* Mixer */
  h(INVOKE.MIX_GET,        ()     => mixer.getState());
  h(INVOKE.MIX_VOL,        (n,v)  => { mixer.setVolume(n, v); return true; });
  h(INVOKE.MIX_GLITCH_GET, ()     => mixer.getGlitch());
  h(INVOKE.MIX_GLITCH_SET, (k,v)  => { mixer.setGlitch(k, v); return true; });
  h(INVOKE.MIX_TOGGLE,     (n)    => { mixer.toggle(n); return mixer.getState(); });
  h(INVOKE.MIX_STOP,       ()     => { mixer.stopAll(); return true; });
  /* Modos / Appearance */
  h(INVOKE.MODOS_GET,  ()         => state.get('modos', {}));
  h(INVOKE.MODOS_SAVE, (k,v)      => { state.set(`modos.${k}`, v); return true; });
  h(INVOKE.MODOS_RUN,  async (id) => skillEngine.executeById(id));
  h(INVOKE.APAR_GET,   ()         => config.get('appearance'));
  h(INVOKE.APAR_SET,   (k,v)      => { config.set(`appearance.${k}`, v); return true; });
  /* Tasks / Guard */
  /* listas de tarefas (janela Tarefas e Lembretes): features/tarefas.js */
  h(INVOKE.TAREFAS_GET,  ()  => require('./features/tarefas').dados());
  h(INVOKE.TAREFAS_LEMB, (o) => require('./features/tarefas').lemb(o));
  h(INVOKE.TAREFAS_OP,   (o) => require('./features/tarefas').op(o));
  h(INVOKE.FOLGA_GET, ()            => state.get('folga', { on: false, horarios: [] }));
  h(INVOKE.FOLGA_SET, (payload)     => { state.set('folga', payload); return true; });
  /* Shortcut */
  const _reg = (atalho) => _trocaAtalho(atalho, windows);
  h(INVOKE.SHORTCUT_GET,   ()  => state.get('atalho', 'Control+Alt+L'));
  h(INVOKE.SHORTCUT_SET,   (a) => _reg(a));
  h(INVOKE.SHORTCUT_RESET, ()  => { _reg('Control+Alt+L'); return 'Control+Alt+L'; });
  /* Diary */
  h(INVOKE.DIA_ESTADO,   ()        => diary.estado());
  h(INVOKE.DIA_LOOK,     ()        => diary.look());
  h(INVOKE.DIA_LOOK_SET, (obj)     => diary.lookSet(obj));
  h(INVOKE.DIA_UNLOCK,   (pin)     => diary.unlock(pin));
  h(INVOKE.DIA_LOCK,     ()        => diary.lock());
  h(INVOKE.DIA_SALVAR,   (entry)   => diary.salvar(entry));
  h(INVOKE.DIA_APAGAR,   (id)      => diary.apagar(id));
  h(INVOKE.DIA_AUTO,     (data)    => diary.auto(data));
  h(INVOKE.DIA_AUTO_SET, (on)      => diary.autoSet(on));
  h(INVOKE.DIA_PIN,      (n,a)     => diary.pin(n, a));
  h(INVOKE.DIA_RESUMO,   async (d) => diary.resumo(d));
  h(INVOKE.DIA_EXPORTAR, async (f) => diary.exportar(f));
  /* Onboarding */
  h(INVOKE.ONBOARDING_DONE, () => {
    config.set('_onboarded', true);
    windows.showApp();
    if (!config.get('tutorialVisto', false)) setTimeout(() => windows.openTutorial(), 800);   // primeira execução: guia rápido
    return true;
  });
  /* Tutorial da voz: abre no navegador só páginas conhecidas (o renderer manda um apelido, nunca uma URL) */
  const LINKS_AJUDA = {
    'fish-chave': 'https://fish.audio/app/api-keys/',
    'fish-vozes': 'https://fish.audio/app/discovery/'
  };
  h(INVOKE.LINK_ABRIR, async (id) => {
    const url = LINKS_AJUDA[String(id || '')];
    if (!url) throw Object.assign(new Error('Link desconhecido.'), { user: true });
    await require('electron').shell.openExternal(url);
    return true;
  });
  /* Guia rápido (tutorial.html) */
  try { ipcMain.removeAllListeners('tutorial:done'); ipcMain.removeAllListeners('tutorial:abrir'); } catch (_) {}
  ipcMain.on('tutorial:done', () => { config.set('tutorialVisto', true); windows.closeTutorial(); });
  ipcMain.on('tutorial:abrir', (_e, alvo) => {
    const abre = {
      atalho:    () => windows.openShortcut(),
      comandos:  () => windows.openComandos(''),
      notas:     () => windows.openNotes(),
      programas: () => windows.openProgramas(),
      aparencia: () => windows.openAparencia(),
      config:    () => windows.openConfig(),
      galeria:   () => windows.openGaleria(),
      board:     () => windows.openGaleria('', { vista: 'board' })
    }[String(alvo || '')];
    if (abre) { try { abre(); } catch (e) { console.error('[ipc] tutorial:abrir:', e.message); } }
  });
  /* Player (player.html): é a janela oculta que toca de verdade os sons ambiente. */
  const playerJs = async (js) => {
    try {
      const w = await windows.getPlayerWin();
      if (w && !w.isDestroyed()) return await w.webContents.executeJavaScript(js);
    } catch (e) { console.error('[mixer] player:', e.message); }
    return null;
  };

  /* ---- Direct V1 Compatibility Handlers (Part 1) ---- */
  try { ipcMain.removeHandler('aparencia:get'); } catch (_) {}
  ipcMain.handle('aparencia:get', () => {
    const paths = require('./utils/paths');
    return {
      estilo: state.get('barEstilo') || config.get('appearance.style', 'cmin'),
      cor: config.get('appearance.cor', null),
      cor2: config.get('appearance.cor2', null),
      ja: config.get('appearance.ja', false),
      nota: state.get('noteSty', false),
      menus: state.get('menuSty', true),
      aleat: state.get('barAleat', false),
      voz: config.get('tts', {}),
      opac: config.get('appearance.alpha', 0),
      tela: state.get('barMode', 'tela') === 'tela',
      palette: [],
      wp: null,
      dark: config.get('appearance.dark', false)
    };
  });

  try { ipcMain.removeHandler('aparencia:set'); } catch (_) {}
  ipcMain.handle('aparencia:set', (_e, p) => {
    p = p || {};
    if (p.estilo) { state.set('barEstilo', p.estilo); config.set('appearance.style', p.estilo); }
    if ('cor' in p) config.set('appearance.cor', p.cor);
    if ('cor2' in p) config.set('appearance.cor2', p.cor2);
    if ('ja' in p) config.set('appearance.ja', p.ja);
    if ('opac' in p) config.set('appearance.alpha', p.opac);
    // ✓ Salvar as configurações da seção AJUSTES
    if ('tela' in p) state.set('barMode', p.tela ? 'tela' : 'default');
    if ('nota' in p) state.set('noteSty', p.nota);
    if ('menus' in p) state.set('menuSty', p.menus);
    if ('aleat' in p) state.set('barAleat', p.aleat);
    // ✓ Testar: abrir a barra
    if (p.testar) windows.showCommand();
    const look = { estilo: state.get('barEstilo') || 'cmin', cor: config.get('appearance.cor'), cor2: config.get('appearance.cor2'), dark: config.get('appearance.dark'), alpha: config.get('appearance.alpha'), voz: config.get('tts'), ja: config.get('appearance.ja'), gv: config.get('appearance.gv') };
    windows.broadcast('cmd:theme', look);
    companion.syncTheme(look);
    try { windows.pushNoteTheme(); } catch (_) {}   // Lembretes herda o tema se "nota" estiver marcado
    return { estilo: state.get('barEstilo'), cor: config.get('appearance.cor'), cor2: config.get('appearance.cor2'), ja: config.get('appearance.ja'), nota: state.get('noteSty', false), menus: state.get('menuSty', true), aleat: state.get('barAleat', false), tela: state.get('barMode', 'tela') === 'tela', opac: config.get('appearance.alpha', 0) };
  });

  /* volume de cada som (0–1) e o que o player toca de verdade: volume do som × volume geral */
  const _volSom = (n) => { const v = mixer.getState().volumes[n]; return v != null ? v : 0.4; };
  const _volReal = (n) => _volSom(n) * (state.get('mixer.master', 100) / 100);
  try { ipcMain.removeHandler('mix:get'); } catch (_) {}
  ipcMain.handle('mix:get', () => {
    const paths = require('./utils/paths');
    /* Provedor/modelo de voz: só LEITURA do config-store (nunca grava ao abrir o mixer). */
    const _prov = config.get('tts.provider', 'fish');
    return {
      voz: { provedor: _prov, modelo: config.get('tts.' + _prov + '.voiceId', '') || config.get('tts.' + _prov + '.model', '') },
      master: state.get('mixer.master', 100),
      pasta: paths.sonsDir(),
      sons: mixer.getState().sons.map(n => ({ nome: n, faixas: mixer.getFiles(n).length, tocando: mixer.getState().ativos.includes(n), vol: Math.round(_volSom(n) * 100) }))
    };
  });

  try { ipcMain.removeHandler('mix:vol'); } catch (_) {}
  ipcMain.handle('mix:vol', async (_e, nome, v) => {
    // nome === null => volume master (barra do mixer); senão, volume do som
    if (nome == null) {
      const m = Math.max(0, Math.min(100, Math.round(+v || 0)));
      state.set('mixer.master', m);
      /* volume geral multiplica o de cada som (antes igualava todos ao geral e o ajuste de cada um se perdia) */
      for (const n of mixer.getState().ativos) await playerJs('window.vol(' + _volReal(n) + ',' + JSON.stringify(String(n)) + ')');
      return true;
    }
    mixer.setVolume(nome, (+v || 0) / 100);
    if (mixer.getState().ativos.includes(nome)) {
      await playerJs('window.vol(' + _volReal(nome) + ',' + JSON.stringify(String(nome)) + ')');
    }
    return true;
  });

  try { ipcMain.removeHandler('mix:toggle'); } catch (_) {}
  ipcMain.handle('mix:toggle', async (_e, nome) => {
    nome = String(nome || '');
    if (mixer.getState().ativos.includes(nome)) {   // estava tocando: para só esse som
      mixer.toggle(nome);
      await playerJs('window.parar(' + JSON.stringify(nome) + ')');
      return false;
    }
    const urls = mixer.getFiles(nome).map((p) => pathToFileURL(p).href);
    if (!urls.length) return false;
    mixer.toggle(nome);
    await playerJs('window.tocar(' + JSON.stringify(nome) + ',' + JSON.stringify(urls) + ',' + _volReal(nome) + ')');
    return true;
  });

  /* Glitch da barra: canais ainda não registrados no main (o mixer.html chama estes). */
  const GLITCH_ESTILOS = { cyber: 'Cyber', cmin: 'Cyber Mínimo', capri: 'Capri', gameboy: 'Game Boy', vhs: 'VHS' };
  const GLITCH_PADRAO  = (k) => (k === 'cmin' ? 15 : 100);
  try { ipcMain.removeHandler('mix:glitch-get'); } catch (_) {}
  ipcMain.handle('mix:glitch-get', () => {
    return Object.keys(GLITCH_ESTILOS).map((k) => ({
      k, nome: GLITCH_ESTILOS[k],
      vol: state.get('mixer.glitchVol.' + k, GLITCH_PADRAO(k))
    }));
  });

  try { ipcMain.removeHandler('mix:glitch-set'); } catch (_) {}
  ipcMain.handle('mix:glitch-set', (_e, k, v) => {
    if (!GLITCH_ESTILOS[k]) return false;
    state.set('mixer.glitchVol.' + k, Math.max(0, Math.min(200, Math.round(+v || 0))));
    /* avisa a barra na hora (ela só lia o volume dos glitches ao trocar de tema) */
    try { windows.broadcast('cmd:theme', require('./utils/bar-look').buildLook(state.get('barEstilo', undefined))); } catch (_) {}
    return true;
  });

  try { ipcMain.removeHandler('mix:stop'); } catch (_) {}
  ipcMain.handle('mix:stop', async () => {
    mixer.stopAll();
    await playerJs('window.parar()');
    return true;
  });

  /* Galeria do Du-Du (features/galeria): canais galeria:* da janela galeria.html */
  try { require('./features/galeria/ipc').register(windows); } catch (e) { console.error('[ipc] galeria:', e && e.message); }

  /* janela Gatilhos ("quando eu abrir X, faça Y") */
  for (const ch of ['gatilhos:get', 'gatilhos:save', 'gatilhos:run']) { try { ipcMain.removeHandler(ch); } catch (_) {} }
  ipcMain.handle('gatilhos:get', () => require('./features/gatilhos').painel());
  ipcMain.handle('gatilhos:save', (_e, l) => require('./features/gatilhos').salvarLista(l));
  ipcMain.handle('gatilhos:run', async (_e, id) => {
    try { return await require('./features/gatilhos').testar(id); } catch (e) { return { error: 'Não consegui rodar o comando.' }; }
  });

  try { ipcMain.removeHandler('modos:get'); } catch (_) {}
  /* Modos (features/modos.js): "Executar" roda os itens de verdade (antes chamava skillEngine com o nome
   * do modo, que não existe como skill, e não acontecia nada). */
  ipcMain.handle('modos:get', () => {
    const modos = require('./features/modos');
    return { modos: modos.ler(), sugestoes: modos.sugestoes(), arquivo: 'dentro do Du-Du' };
  });

  try { ipcMain.removeHandler('modos:save'); } catch (_) {}
  ipcMain.handle('modos:save', (_e, m) => require('./features/modos').salvar(m));

  try { ipcMain.removeHandler('modos:run'); } catch (_) {}
  ipcMain.handle('modos:run', async (_e, nome) => {
    try { return await require('./features/modos').rodar(String(nome || '')); }
    catch (e) { return { error: 'Não consegui executar o modo.' }; }
  });


  /* ---- Direct V1 Compatibility Handlers (Part 2) ---- */
  try { ipcMain.removeHandler('dia:estado'); } catch (_) {}
  ipcMain.handle('dia:estado', () => diary.estado());

  try { ipcMain.removeHandler('dia:look'); } catch (_) {}
  ipcMain.handle('dia:look', () => diary.look());

  try { ipcMain.removeHandler('dia:lookSet'); } catch (_) {}
  ipcMain.handle('dia:lookSet', (_e, x) => diary.lookSet(x));

  try { ipcMain.removeHandler('dia:unlock'); } catch (_) {}
  ipcMain.handle('dia:unlock', (_e, p) => diary.unlock(p));

  try { ipcMain.removeHandler('dia:lock'); } catch (_) {}
  ipcMain.handle('dia:lock', () => diary.lock());

  try { ipcMain.removeHandler('dia:salvar'); } catch (_) {}
  ipcMain.handle('dia:salvar', (_e, e) => diary.salvar(e));

  try { ipcMain.removeHandler('dia:apagar'); } catch (_) {}
  ipcMain.handle('dia:apagar', (_e, id) => diary.apagar(id));

  /* metas de longo prazo (diário) */
  for (const ch of ['dia:metas', 'dia:metaSalvar', 'dia:metaApagar']) { try { ipcMain.removeHandler(ch); } catch (_) {} }
  ipcMain.handle('dia:metas', () => diary.metas());
  ipcMain.handle('dia:metaSalvar', (_e, m) => diary.metaSalvar(m));
  ipcMain.handle('dia:metaApagar', (_e, id) => diary.metaApagar(id));

  try { ipcMain.removeHandler('dia:auto'); } catch (_) {}
  ipcMain.handle('dia:auto', (_e, d) => diary.auto(d));

  try { ipcMain.removeHandler('dia:autoSet'); } catch (_) {}
  ipcMain.handle('dia:autoSet', (_e, v) => diary.autoSet(v));

  /* dia:pin = PIN do diário (diario.html: diaPin(novo, antigo)). Fixar notas usa diary.pin(nome, acao). */
  try { ipcMain.removeHandler('dia:pin'); } catch (_) {}
  ipcMain.handle('dia:pin', (_e, novo, antigo) => diary.setPin(novo, antigo));

  try { ipcMain.removeHandler('dia:resumo'); } catch (_) {}
  ipcMain.handle('dia:resumo', (_e, d) => diary.resumo(d));

  try { ipcMain.removeHandler('dia:exportar'); } catch (_) {}
  ipcMain.handle('dia:exportar', (_e, md) => diary.exportar(md));

  try { ipcMain.removeHandler('folga:get'); } catch (_) {}
  ipcMain.handle('folga:get', () => state.get('folga', { on: false, horarios: [] }));

  try { ipcMain.removeHandler('folga:set'); } catch (_) {}
  ipcMain.handle('folga:set', (_e, a) => { state.set('folga', a); return true; });

  /* tarefas: a janela manda { op, ... } e espera { listas, tarefas, ... } (features/tarefas.js). Antes este bloco
   * guardava uma lista simples num formato que a janela não entendia: ela abria vazia. */
  try { ipcMain.removeHandler('tarefas:get'); } catch (_) {}
  ipcMain.handle('tarefas:get', () => require('./features/tarefas').dados());

  try { ipcMain.removeHandler('tarefas:op'); } catch (_) {}
  ipcMain.handle('tarefas:op', (_e, o) => require('./features/tarefas').op(o));

  try { ipcMain.removeHandler('tarefas:lemb'); } catch (_) {}
  ipcMain.handle('tarefas:lemb', (_e, o) => require('./features/tarefas').lemb(o));

  try { ipcMain.removeHandler('shortcut:get'); } catch (_) {}
  ipcMain.handle('shortcut:get', () => state.get('atalho', 'Control+Alt+L'));

  try { ipcMain.removeHandler('shortcut:set'); } catch (_) {}
  ipcMain.handle('shortcut:set', (_e, a) => _trocaAtalho(a, windows));

  try { ipcMain.removeHandler('shortcut:reset'); } catch (_) {}
  ipcMain.handle('shortcut:reset', () => {
    const a = 'Control+Alt+L';
    _trocaAtalho(a, windows);   // se o padrão também estiver ocupado, mantém o atual
    return state.get('atalho', a);
  });

  try { ipcMain.removeHandler('eleven:vozes'); } catch (_) {}
  ipcMain.handle('eleven:vozes', () => cloud.elevenVoices());

  try { ipcMain.removeHandler('eleven:chave'); } catch (_) {}
  ipcMain.handle('eleven:chave', (_e, k) => { config.set('tts.eleven.key', k); try { tts.resetAvisos(); } catch (_) {} return true; });

  try { ipcMain.removeHandler('fish:chave'); } catch (_) {}
  ipcMain.handle('fish:chave', (_e, k) => { config.set('tts.fish.key', k); try { tts.resetAvisos(); } catch (_) {} return true; });   // config.set já tira espaços

   /* ---- Programas Mapeados (programas:list, programas:save, programas:pickExe, programas:delete) ---- */
   h(INVOKE.PROGRAMAS_LIST, () => {
     const programas = config.get('programs', {});
     const detalhes = {};
     for (const [apelido, caminho] of Object.entries(programas)) {
       detalhes[apelido] = { caminho, existe: !!caminho };
     }
     return detalhes;
   });

   h(INVOKE.PROGRAMAS_SAVE, (apelido, caminho) => {
     apelido = String(apelido || '').trim();
     caminho = String(caminho || '').trim();
     if (!apelido) throw new Error('Apelido não pode estar vazio');
     const progs = config.get('programs', {}) || {};
     if (caminho) {
       progs[apelido] = caminho;
     } else {
       delete progs[apelido];
     }
     config.set('programs', progs);
     return { ok: true, msg: `Programa "${apelido}" ${caminho ? 'salvo' : 'removido'}` };
   });

   h(INVOKE.PROGRAMAS_DELETE, (apelido) => {
     apelido = String(apelido || '').trim();
     if (!apelido) throw new Error('Apelido não pode estar vazio');
     const progs = config.get('programs', {}) || {};
     delete progs[apelido];
     config.set('programs', progs);
     return { ok: true, msg: `Programa "${apelido}" removido` };
   });

   h(INVOKE.PROGRAMAS_PICKEXE, async () => {
     try {
       const { dialog } = require('electron');
       /* janela que pediu (Programas mapeados ou Modos) por cima; antes era a barra, e a escolha podia abrir atrás */
       const { BrowserWindow } = require('electron');
       const dono = BrowserWindow.getFocusedWindow() || windows.getCommand() || undefined;
       const result = await dialog.showOpenDialog(dono, {
         title: 'Selecione um programa (.exe, .lnk ou .bat)',
         filters: [
           { name: 'Executáveis', extensions: ['exe', 'lnk', 'bat', 'cmd'] },
           { name: 'Todos os Arquivos', extensions: ['*'] }
         ]
       });
       if (result.canceled || !result.filePaths.length) return null;
       return result.filePaths[0];
     } catch (e) {
       throw new Error('Erro ao selecionar arquivo: ' + e.message);
     }
   });



   /* ---- Internal audio path resolution (dev + packaged) ---- */
   /* These handlers are NOT exposed in preload channels whitelist, they're internal only.
    * Devolvem Data URL (data:audio/mpeg;base64,...): toca igual no dev e no .exe e não depende de
    * file:// nem de webSecurity desligado. Ordem de busca, para cada pasta (pedida e a alternativa):
    *   produção: process.resourcesPath/<pasta>   dev: assets/<pasta>
    * e por último a raiz: process.resourcesPath (produção) / assets (dev) — é lá que fica o som-abrir.mp3. */
   ipcMain.handle('internal:soundBarraUrl', async (_e, filename) => {
     try {
       return _somDataUrl(filename, 'sons-barra');
     } catch (err) {
       console.error('[ipc] internal:soundBarraUrl error:', err.message);
       throw err;
     }
   });

   ipcMain.handle('internal:soundUrl', async (_e, filename, folder = 'sons-barra') => {
     try {
       return _somDataUrl(filename, folder);
     } catch (err) {
       console.error('[ipc] internal:soundUrl error:', err.message);
       throw err;
     }
   });


  /* -- SEND placeholder -- */
  _registerSend(windows);
  _registerWindowsCompat(windows);
  console.log('[ipc-registry] All handlers registered.');
}

/** O Du-Du pergunta algo que se responde com "sim"/"não" na barra (ex.: "Acabou o horário de X. Marco como feita?").
 *  "sim" roda o comando cmd; vale por ttl ms (padrão 15 min). */
function perguntar({ cmd, ttl = 15 * 60_000, nao = '' } = {}) {
  if (!cmd) return;
  _duvida = { frase: '', cmd: String(cmd), t: Date.now(), ttl: Math.max(10_000, Math.min(60 * 60_000, +ttl || 0)), nao: String(nao || '') };
}

module.exports = { register, marcaVoz, ehPerguntaAberta, perguntar, atalhoDaBarra };
