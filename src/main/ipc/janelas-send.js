'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module ipc/janelas-send
 * @description Canais "send" das janelas (barra encolhida/enfeites, timer, mini players em jogo com vigia do Ctrl, companheiro, reiniciar).
 * Separado do ipc-registry.js em 21/12/2026 (mesmo código, só mudou de arquivo).
 */
const { ipcMain, Menu, BrowserWindow, app } = require('electron');
const { SEND } = require('../../preload/channels');
const state = require('../state-store');
const companion = require('../features/companion');
const { on } = require('./wrap');
const { _copiaDiagnostico } = require('./config-seguro');

/* Ação pendente da janela de reinício (fica nula quando não há pergunta aberta). */
let _restAcao = null;

/**
 * Reinicia o Du-Du: fecha tudo e abre de novo sozinho.
 * Mesmo procedimento do main.js antigo (reiniciarDuDu).
 */
function reiniciarDuDu() {
  try { app.releaseSingleInstanceLock(); } catch (_) {}
  try { require('../utils/rastro').fechouBem(); } catch (_) { /* esperado: rastro desligado */ }   // reiniciar de propósito não é queda
  app.relaunch();
  app.exit(0);
}

let _cmdMini = false;
let _cmdFx = 0;   // sobra (px) em cada lado da janela da barra, para os enfeites de fora
let _cmdPillY = null;   // onde o painel da barra estava dentro da janela (sem a sobra fx) na última vez
let _compChat = false;   // chat do companheiro aberto (comp:foco true)
/* Vigia do Ctrl global (só com o mouse sobre o mascote durante um jogo; ~6 leituras por segundo). */
let _ctrlT = null, _ctrlLendo = false, _ctrlSolto = true;
/* mesma vigia do Ctrl para outras janelas (mini players), uma por janela */
const _ctrlJan = new Map();
function _emJogo() { try { return require('../game/game-overlay').isGameMode(); } catch (_) { return false; } }
function _paraCtrlDe(w) { const x = _ctrlJan.get(w); if (x) { clearInterval(x.t); _ctrlJan.delete(w); } }
function _vigiaCtrlDe(w) {
  if (_ctrlJan.has(w)) return;
  const wd = require('../capture/window-detect');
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
  const wd = require('../capture/window-detect');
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
      sonsUI: () => windows.openSettings('sonsSec'), obsidian: () => windows.openSettings('obsSec'), roda: () => windows.openSettings('rodaOrdemSec'),
      backupExportar: () => require('../features/backup').exportar(windows.getConfig && windows.getConfig()).catch((e) => console.error('[backup]', e && e.message)),
      versao: () => require('../features/versao-estavel').escolher(windows.getConfig && windows.getConfig()).catch((e) => require('../utils/aviso-erro').avisa('cfg:versao', e)),
      backupRestaurar: () => require('../features/backup').restaurar(windows.getConfig && windows.getConfig()).catch((e) => console.error('[backup]', e && e.message))
    }[String(nome || '')];
    (abre || (() => windows.openSettings()))();
  });
  on(SEND.CMD_HIDE,       () => { const c = windows.getCommand(); if (c && !c.isDestroyed()) c.hide(); });
  on(SEND.CMD_MINI,       (v) => {   // bolinha (86 px, mantém o centro) ou barra inteira (580 px), como o main.js antigo
    const c = windows.getCommand(); if (!c || c.isDestroyed()) return;
    _cmdMini = !!v; _cmdPillY = null;   // bolinha ↔ barra: outro desenho, não compensa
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
    /* o personagem em cima da barra chega depois (os desenhos carregam ao abrir o Du-Du): o painel descia ~60 px
     * de uma vez, com a barra já na tela ("engasgo" ao reiniciar). Agora a janela sobe o mesmo tanto: a barra fica parada. */
    let dPill = 0;
    if (!_cmdMini && typeof sz === 'object' && sz.pill && isFinite(+sz.pill.y)) {
      const py = Math.round(+sz.pill.y) - fx;
      if (_cmdPillY != null && c.isVisible() && Math.abs(py - _cmdPillY) < 300) dPill = py - _cmdPillY;
      _cmdPillY = py;
    }
    if (b.width !== w || dy || dPill) c.setBounds({ x: Math.round(b.x + (b.width - w) / 2), y: b.y - dy - dPill, width: w, height: h0 });
    else c.setContentSize(w, h0);
    if (typeof sz === 'object' && sz.pill) windows.setBarPill(sz.pill);   // a coluna de programas se alinha pelo painel
  });
  /* A barra avisa quando o mouse está numa parte transparente (sobra em volta, espaço acima): aí o clique vai para a janela de trás. */
  on(SEND.CMD_PASSA,      (v) => {
    const c = windows.getCommand(); if (!c || c.isDestroyed()) return;
    try { c.setIgnoreMouseEvents(!!v, { forward: true }); } catch (_e) { _avisaErro('ipc-janelas:133', _e); }
  });
  /* look:set do Lembretes manda só {color} (cor da nota): não deve mexer no estilo da barra nem reenviar cmd:theme. */
  on(SEND.LOOK_SET,       (look) => {
    if (!look || !look.estilo) return;
    state.set('barEstilo', look.estilo);
    windows.broadcast('cmd:theme', require('../utils/bar-look').buildLook(look.estilo));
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
        const pomo = require('../features/pomodoro');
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
    let jogo = false; try { jogo = require('../game/game-overlay').cliquePassaDireto(); } catch (_e) { _avisaErro('ipc-janelas:169', _e); }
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
    let w = null; try { w = BrowserWindow.fromWebContents(e.sender); } catch (_e) { _avisaErro('ipc-janelas:180', _e); }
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
      try { c.moveTop(); } catch (_e) { _avisaErro('ipc-janelas:200', _e); }
      c.focus();
    } else {
      c.blur(); c.setFocusable(false);
      let jogo = false; try { jogo = require('../game/game-overlay').cliquePassaDireto(); } catch (_e) { _avisaErro('ipc-janelas:204', _e); }
      if (jogo) c.setIgnoreMouseEvents(true, { forward: true });   // chat fechado no jogo: clique volta a atravessar
    }
  });
  let _arraste = null;
  /** Para de seguir o mouse. @returns {[number,number]|null} velocidade final em px/ms (parado antes de soltar = 0) */
  function _soltaArraste() {
    const a = _arraste; if (!a) return null;
    clearInterval(a.t); _arraste = null;
    const r = a.rastro, b = r[r.length - 1], o = r[0], dt = b[0] - o[0];
    if (r.length < 2 || dt <= 0 || Date.now() - b[0] > 90) return [0, 0];
    return [(b[1] - o[1]) / dt, (b[2] - o[2]) / dt];
  }
  on(SEND.COMP_MOVE,      (dx, dy) => {
    // renderer sends (dx, dy) screen deltas
    const c = windows.getCompanion(); if (!c || c.isDestroyed()) return;
    try { require('../features/companion-vivo').parar(); } catch (_) { /* agarrou no ar: para de cair/andar */ }
    const [x, y] = c.getPosition();
    c.setPosition(x + Math.round(dx || 0), y + Math.round(dy || 0));
  });
  /* Arrastar o mascote: o main lê a posição do mouse a cada 8 ms e põe a janela embaixo dele.
   * Antes o renderer mandava cada movimento (dx, dy) e a janela vinha atrás, um passo atrasada: dava a
   * sensação de "arrastado". Aqui o boneco gruda no mouse e a velocidade do arremesso sai das mesmas leituras. */
  on(SEND.COMP_PEGA,      () => {
    const c = windows.getCompanion(); if (!c || c.isDestroyed()) return;
    try { const vv = require('../features/companion-vivo'); vv.parar(); vv.segurando(true); } catch (_) { /* agarrou no ar: para de cair/andar */ }
    _soltaArraste();
    const { screen } = require('electron');
    const p = screen.getCursorScreenPoint(), [x, y] = c.getPosition(), t0 = Date.now();
    const a = { dx: p.x - x, dy: p.y - y, lx: p.x, ly: p.y, rastro: [[t0, p.x, p.y]], t0 };
    a.t = setInterval(() => {
      if (c.isDestroyed() || Date.now() - a.t0 > 60000) { _soltaArraste(); return; }   // segurança: nunca fica preso no mouse
      const q = screen.getCursorScreenPoint(), t = Date.now();
      a.rastro.push([t, q.x, q.y]); while (a.rastro.length > 2 && t - a.rastro[0][0] > 110) a.rastro.shift();
      if (q.x === a.lx && q.y === a.ly) return;
      a.lx = q.x; a.ly = q.y;
      try { c.setPosition(Math.round(q.x - a.dx), Math.round(q.y - a.dy)); } catch (_) { /* janela fechando */ }
    }, 8);
    _arraste = a;
  });
  on(SEND.COMP_DROP,      (vx, vy) => {
    // renderer signals drag ended — persist current position
    const v = _soltaArraste();
    if (v) { vx = v[0]; vy = v[1]; }   // velocidade medida pelo main (mais leituras que o renderer)
    try { require('../features/companion-vivo').segurando(false); } catch (_) { /* ok */ }
    const c = windows.getCompanion(); if (!c || c.isDestroyed()) return;
    /* Du-Du vivo: cai com gravidade e quica (companion-vivo chama aoSoltar quando para) */
    try { if (require('../features/companion-vivo').jogar(vx, vy)) return; } catch (e) { console.error('[comp] jogar:', e && e.message); }
    /* guarda onde soltou, libera o modo livre e vira o balão para o lado com mais espaço */
    try { companion.aoSoltar(); } catch (_) { const [x, y] = c.getPosition(); state.set('compPos', { x, y }); }
  });
  on(SEND.COMP_ANDAR,     (dir, px) => { try { require('../features/companion-vivo').andar(dir, px); } catch (_) { /* fica parado */ } });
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
  on(SEND.SP_CAPA,        (url) => { windows.broadcast('sp:capa', url); try { require('../features/capa-cor').poe(url); } catch (e) { require('../utils/aviso-erro').avisa('janelas-send:capa', e); } });   // o gadget calculou a cor da capa
  on(SEND.SHORTCUT_CLOSE, () => windows.openSettings());
  on(SEND.FAB_CLICK,      () => {});
  on(SEND.FAB_MOVE,       () => {});
  on(SEND.FAB_DROP,       () => {});
  on(SEND.FAB_MENU,       () => {});
  /* Janela "reiniciar.html": SIM reinicia o Du-Du (pode ter sido trocado por openReiniciar com ação própria). */
  on(SEND.RS_SIM,         () => { const f = _restAcao; _restAcao = null; if (f) { windows.closeReiniciar(); f(); } else reiniciarDuDu(); });
  on(SEND.RS_NAO,         () => { _restAcao = null; windows.closeReiniciar(); });   // NO / Esc: só fecha a confirmação
  /* lembretes do quadro: barra + mascote + notificação do Windows (antes só o mascote; desligado = só um bipe) */
  on(SEND.ALERT,          (titulo, corpo) => require('../features/avisar').avisar({ titulo, corpo, abrir: () => windows.openNotes() }));
  on(SEND.TOUR_STATE,     (p) => { windows.setCmdTour(!!p); windows.broadcast('tour:state', p); });
}

module.exports = { _registerSend };
