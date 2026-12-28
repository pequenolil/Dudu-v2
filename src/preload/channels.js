'use strict';
/**
 * @module channels
 * @description Single source of truth for all IPC channel names.
 *
 * Both main process (ipc-registry.js) and preload (preload.js) import this
 * file so channel strings are never duplicated or mistyped.
 *
 * Convention:  'domain:action'
 *   invoke  = ipcMain.handle  (request → response)
 *   send    = ipcMain.on      (fire-and-forget from renderer)
 *   push    = webContents.send (main → renderer)
 */

/** Channels the renderer can invoke (ipcRenderer.invoke → ipcMain.handle) */
const INVOKE = {
  // ---- Core / Command bar ----
  CMD_RUN:        'cmd:run',
  CMD_SUGGEST:    'cmd:suggest',
  CMD_HIST:       'cmd:hist',
  CMD_SFX:        'cmd:sfx',
  CMD_FALA:       'cmd:fala',
  CMD_ELEVEN:     'cmd:eleven',

  // ---- Pin ----
  PIN_GET:        'pin:get',
  PIN_TOGGLE:     'pin:toggle',

  // ---- AI parse ----
  AI_PARSE:       'ai:parse',

  // ---- Config ----
  CFG_GET:        'cfg:get',
  CFG_TOGGLE:     'cfg:toggle',

  // ---- Spotify ----
  SP_STATE:       'sp:state',
  SP_CMD:         'sp:cmd',
  SP_SETID:       'sp:setid',
  SP_LOGIN:       'sp:login',
  SP_RESET:       'sp:reset',
  SP_BLOOM:       'sp:bloom',
  SP_PIN:         'sp:pin',
  SP_ART:         'sp:art',
  YTM_STATE:      'ytm:state',
  YTM_CMD:        'ytm:cmd',
  YTM_LOGIN:      'ytm:login',
  YTM_BUSCA:      'ytm:busca',
  YTM_AGORA:      'ytm:agora',
  NOVIDADES:      'novidades:get',
  YTM_VOLUME:     'ytm:volume',
  YTM_NAVEGADOR:  'ytm:navegador',
  YTM_MINI_FECHAR: 'ytm:mini-fechar',
  SP_MINI:        'sp:mini',

  // ---- Mixer ----
  MIX_GET:        'mix:get',
  MIX_VOL:        'mix:vol',
  MIX_GLITCH_GET: 'mix:glitch-get',
  MIX_GLITCH_SET: 'mix:glitch-set',
  MIX_TOGGLE:     'mix:toggle',
  MIX_STOP:       'mix:stop',

  // ---- Modes ----
  MODOS_GET:      'modos:get',
  MODOS_SAVE:     'modos:save',
  MODOS_RUN:      'modos:run',

  // ---- Appearance ----
  APAR_GET:       'aparencia:get',
  APAR_SET:       'aparencia:set',

  // ---- Tasks / Guard ----
  TAREFAS_GET:    'tarefas:get',
  TAREFAS_LEMB:   'tarefas:lemb',
  TAREFAS_OP:     'tarefas:op',
  FOLGA_GET:      'folga:get',
  FOLGA_SET:      'folga:set',

  // ---- Shortcut ----
  SHORTCUT_GET:   'shortcut:get',
  SHORTCUT_SET:   'shortcut:set',
  SHORTCUT_RESET: 'shortcut:reset',

  // ---- TTS / Voice ----
  ELEVEN_VOZES:   'eleven:vozes',
  ELEVEN_CHAVE:   'eleven:chave',
  FISH_CHAVE:     'fish:chave',
  VOZ_EXPORTAR:   'voz:exportar',     // voz local (features/voz-local.js, 28/12)
  VOZ_IMPORTAR:   'voz:importar',
  VOZ_FISH_CRIAR: 'voz:fishCriar',
  VOZ_LOCAL_INFO: 'voz:localInfo',
  ELEVEN_CREDITOS:'eleven:creditos',
   OPENROUTER_USO: 'openrouter:uso',

  CLAUDE_USO:     'claude:uso',

  // ---- Diary ----
  DIA_ESTADO:     'dia:estado',
  DIA_LOOK:       'dia:look',
  DIA_LOOK_SET:   'dia:lookSet',
  DIA_UNLOCK:     'dia:unlock',
  DIA_LOCK:       'dia:lock',
  DIA_SALVAR:     'dia:salvar',
  DIA_APAGAR:     'dia:apagar',
  DIA_AUTO:       'dia:auto',
  DIA_AUTO_SET:   'dia:autoSet',
  DIA_PIN:        'dia:pin',
  DIA_RESUMO:     'dia:resumo',
  DIA_EXPORTAR:   'dia:exportar',

  // ---- Settings / Onboarding ----
  CFG_IMPORT_ENV:    'cfg:importEnv',
  CFG_CHECK_UPDATE:  'cfg:checkUpdate',
  CFG_TESTAR:        'cfg:testarChave',   // F4: botão "Testar" das chaves de IA e de voz
  ONBOARDING_DONE:   'onboarding:done',
  LINK_ABRIR:        'link:abrir',        // tutorial da voz: abre no navegador as páginas do Fish Audio

  // ---- Claude (visor de tokens / saldo na barra) ----
  CLAUDE_USO_GET:    'claude:uso',

  // ---- Comando por voz (botão de microfone da barra) ----
  VOZ_STATUS:        'voz:status',

  // ---- Lista de comandos / histórico / leitor / notas ----
  LEITOR_LAST:       'lib:last',
  LEITOR_PICK:       'lib:pick',
  LEITOR_SCAN:       'lib:scan',
  LEITOR_READ:       'lib:read',
  TEMA_GET:          'tema:get'
};

/** Channels the renderer can send (ipcRenderer.send → ipcMain.on) — no return */
const SEND = {
  WIN_HIDE:       'win:hide',
  ALERT:          'alert',
  TIMER_OPEN:     'timer:open',
  TIMER_STATE:    'timer:state',
  TIMER_CMD:      'timer:cmd',
  TOUR_STATE:     'tour:state',
  CMD_HIDE:       'cmd:hide',
  CMD_MINI:       'cmd:mini',
  CMD_TALK:       'cmd:talk',
  CMD_TYPING:     'cmd:typing',
  CMD_PIN:        'cmd:pin',
  CMD_RESIZE:     'cmd:resize',
  CMD_PASSA:      'cmd:passa',
  LOOK_SET:       'look:set',
  CFG_OPEN:       'cfg:open',
  NOTES_OPEN:     'notes:open',
  NOTES_MIN:      'notes:min',
  LEITOR_OPEN:    'leitor:open',
  COMANDOS_OPEN:  'comandos:open',
  RS_SIM:         'rs:sim',
  RS_NAO:         'rs:nao',
  SP_OPEN:        'sp:open',
  YTM_OPEN:       'ytm:open',
  YTM_CLOSE:      'ytm:close',
  SP_CLOSE:       'sp:close',
  SP_CAPA:        'sp:capa',
  SP_RESIZE:      'sp:resize',
  SP_SETSIZE:     'sp:setsize',
  SHORTCUT_CLOSE: 'shortcut:close',
  FAB_CLICK:      'fab:click',
  FAB_MOVE:       'fab:move',
  FAB_DROP:       'fab:drop',
  FAB_MENU:       'fab:menu',
  COMP_HIT:       'comp:hit',
  COMP_FOCO:      'comp:foco',
  COMP_MOVE:      'comp:move',
  COMP_DROP:      'comp:drop',
  COMP_MENU:      'comp:menu',
  COMP_SOLTA:     'comp:solta',
  COMP_ANDAR:     'comp:andar',
  COMP_PEGA:      'comp:pega'
};

/** Channels pushed from main to renderer (webContents.send) */
const PUSH = {
  PIN_CHANGED:    'pin:changed',
  TIMER_STATE:    'timer:state',
  TIMER_CMD:      'timer:cmd',
  TIMER_CLOSED:   'timer:closed',
  CMD_CHAR:       'cmd:char',
  CMD_THEME:      'cmd:theme',
  CMD_RESET:      'cmd:reset',
  CMD_FILL:       'cmd:fill',
  CMD_GREET:      'cmd:greet',
  CMD_VOICE:      'cmd:voice',
  CMD_SPEAK:      'cmd:speak',
  TTS_PLAY:       'tts:play',
  NOTE_THEME:     'note:theme',
  RS_THEME:       'rs:theme',
  SP_THEME:       'sp:theme',
  SP_MINI:        'sp:mini',
  FAB_THEME:      'fab:theme',
  COMP_CHAR:      'comp:char',
  COMP_CFG:       'comp:cfg',
  COMP_SAY:       'comp:say',
  COMP_CHAT:      'comp:chat',
  COMP_THEME:     'comp:theme',
  DIA_LOOK:       'dia:look'
};


/** Channels related to program mapping */
const PROGRAMAS_INVOKE = {
   PROGRAMAS_LIST:    'programas:list',
   PROGRAMAS_SAVE:    'programas:save',
   PROGRAMAS_DELETE:  'programas:delete',
   PROGRAMAS_PICKEXE: 'programas:pickExe'
};

// Add programas to INVOKE 
Object.assign(INVOKE, PROGRAMAS_INVOKE);

/** All valid invoke channel strings (for preload whitelist) */
const INVOKE_SET = new Set(Object.values(INVOKE));
/** All valid send channel strings (for preload whitelist) */
const SEND_SET   = new Set(Object.values(SEND));
/** All valid push channel strings (for preload whitelist) */
const PUSH_SET   = new Set(Object.values(PUSH));

module.exports = { INVOKE, SEND, PUSH, INVOKE_SET, SEND_SET, PUSH_SET };

