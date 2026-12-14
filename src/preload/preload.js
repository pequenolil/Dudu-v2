'use strict';
/**
 * @module preload
 * @description Secure bridge between renderer and main process.
 *
 * Exposes `window.api` via contextBridge with strict channel whitelisting.
 * Only channels listed in channels.js are allowed — anything else is silently dropped.
 */
const { contextBridge, ipcRenderer } = require('electron');
const { INVOKE_SET, SEND_SET, PUSH_SET } = require('./channels');

contextBridge.exposeInMainWorld('api', {
  /**
   * Invoke a main-process handler and await its result.
   * @param {string} channel - must exist in INVOKE_SET
   * @param {...*} args
   * @returns {Promise<*>}
   */
  invoke(channel, ...args) {
    if (!INVOKE_SET.has(channel)) return Promise.reject(new Error(`blocked: ${channel}`));
    return ipcRenderer.invoke(channel, ...args);
  },

  /**
   * Fire-and-forget send to main process.
   * @param {string} channel - must exist in SEND_SET
   * @param {...*} args
   */
  send(channel, ...args) {
    if (!SEND_SET.has(channel)) return;
    ipcRenderer.send(channel, ...args);
  },

  /**
   * Listen for pushes from main process.
   * @param {string} channel - must exist in PUSH_SET
   * @param {Function} fn - receives (...args) without the event object
   * @returns {Function} unsubscribe
   */
  on(channel, fn) {
    if (!PUSH_SET.has(channel)) return () => {};
    const handler = (_event, ...args) => fn(...args);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },

  /**
   * Listen once for a push from main process.
   * @param {string} channel
   * @param {Function} fn
   */
  once(channel, fn) {
    if (!PUSH_SET.has(channel)) return;
    ipcRenderer.once(channel, (_event, ...args) => fn(...args));
  },

  /* ---- Convenience shortcuts (match v1 API surface for renderer compat) ---- */
  /* NOTE: contextBridge seals the exposed object — renderers CANNOT add methods  */
  /* at runtime with `api.foo = function(){}`. All shortcuts must live here.       */

  runCmd:         (text, opts) => ipcRenderer.invoke('cmd:run', text, opts),
  suggest:        (q)          => ipcRenderer.invoke('cmd:suggest', q),
  cmdEleven:      (text, lang) => ipcRenderer.invoke('cmd:eleven', text, lang),
  cfgGet:         ()           => ipcRenderer.invoke('cfg:get'),
  cfgToggle:      (key, val)   => ipcRenderer.invoke('cfg:toggle', key, val),
  spState:        ()           => ipcRenderer.invoke('sp:state'),
  spCmd:          (action, val) => ipcRenderer.invoke('sp:cmd', action, val),
  ytmState:       ()           => ipcRenderer.invoke('ytm:state'),
  ytmCmd:         (acao, o)    => ipcRenderer.invoke('ytm:cmd', acao, o || {}),   // o.tecla: tecla de mídia do Windows
  ytmAgora:       ()           => ipcRenderer.invoke('ytm:agora'),
  novidades:      ()           => ipcRenderer.invoke('novidades:get'),
  ytmVolume:      (v)          => ipcRenderer.invoke('ytm:volume', v == null ? null : +v),   // volume do navegador (mixer do Windows)   // janela "O que mudou no Du-Du"   // o que o Windows está tocando (teclas de mídia vão para ele)
  ytmNavegador:   (on)         => ipcRenderer.invoke('ytm:navegador', !!on),   // modo "tocando no navegador" (mini player)
  ytmMiniFechar:  ()           => ipcRenderer.invoke('ytm:mini-fechar'),
  ytmLogin:       ()           => ipcRenderer.invoke('ytm:login'),
  ytmBusca:       (q)          => ipcRenderer.invoke('ytm:busca', q),
  ytmOpen:        ()           => ipcRenderer.send('ytm:open'),
  ytmClose:       ()           => ipcRenderer.send('ytm:close'),
  ytmPin:         (on)         => ipcRenderer.send('ytm:pin', !!on),
  janelaHit:      (v)          => ipcRenderer.send('janela:hit', v === 'ctrl' ? 'ctrl' : !!v),   // 'ctrl': o mouse passou com Ctrl apertado
  onCmdPtt:       (fn)         => { const h = () => fn(); ipcRenderer.on('cmd:ptt', h); return () => ipcRenderer.removeListener('cmd:ptt', h); },
  ytmCompacto:    (on)         => ipcRenderer.send('ytm:compacto', !!on),
  onYtmIr:        (fn)         => { const h = (_e, u) => fn(u); ipcRenderer.on('ytm:ir', h); return () => ipcRenderer.removeListener('ytm:ir', h); },

  /* command/renderer.js invoke compat */
  cmdFala:        (t, l)   => ipcRenderer.invoke('cmd:fala', t, l),
  vozFalar:       (t, o)   => ipcRenderer.invoke('voz:falar', t, o || {}),   // fila única de falas (tts/fila-fala.js)
   cmdExec:        (text)    => ipcRenderer.invoke('cmd:run', text),   // alias para runCmd (compat com renderer.js)

  cmdHist:        ()        => ipcRenderer.invoke('cmd:hist'),
   cmdSfxConfig:   ()        => ipcRenderer.invoke('cmd:sfx'),
   openrouterUso:  ()        => ipcRenderer.invoke('openrouter:uso'),

  claudeUso:      ()        => ipcRenderer.invoke('claude:uso'),
  /* ---- Lista de comandos / notas / leitor (abertos pela barra e pelo Tray) ---- */
  comandosOpen:   (q)      => ipcRenderer.send('comandos:open', q),
  notesOpen:      ()        => ipcRenderer.send('notes:open'),
  notesMin:       ()        => ipcRenderer.send('notes:min'),
  leitorOpen:     (serie)  => ipcRenderer.send('leitor:open', serie),
  elevenCreditos: (f)       => ipcRenderer.invoke('eleven:creditos', f),
  pinGet:         ()        => ipcRenderer.invoke('pin:get'),
  pinToggle:      (v)       => ipcRenderer.invoke('pin:toggle', v),
  aiParse:        (t)       => ipcRenderer.invoke('ai:parse', t),

  /* command/renderer.js send compat */
  cmdHide:   ()    => ipcRenderer.send('cmd:hide'),
  cmdMini:   (on)  => ipcRenderer.send('cmd:mini', on),
  cmdTalk:   (on)  => ipcRenderer.send('cmd:talk', on),
  cmdTyping: (on)  => ipcRenderer.send('cmd:typing', on),
  cmdPin:    (on)  => ipcRenderer.send('cmd:pin', on),
  cmdResize: (h)   => ipcRenderer.send('cmd:resize', h),
  tourState: (on)  => ipcRenderer.send('tour:state', on),
  /* Microfone da barra: diz se a escuta por voz está instalada e ligada (voz-ok.txt + voz-amigos.py). */
  vozStatus: ()    => ipcRenderer.invoke('voz:status'),

  /* command/renderer.js push listeners */
  onCmdTheme: (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('cmd:theme',h); return ()=>ipcRenderer.removeListener('cmd:theme',h); },
  onCmdChar:  (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('cmd:char', h); return ()=>ipcRenderer.removeListener('cmd:char', h); },
  onCmdReset: (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('cmd:reset',h); return ()=>ipcRenderer.removeListener('cmd:reset',h); },
  onCmdGreet: (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('cmd:greet',h); return ()=>ipcRenderer.removeListener('cmd:greet',h); },
  onCmdSpeak: (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('cmd:speak',h); return ()=>ipcRenderer.removeListener('cmd:speak',h); },
  onCmdVoice: (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('cmd:voice',h); return ()=>ipcRenderer.removeListener('cmd:voice',h); },
  onTtsPlay:  (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('tts:play', h); return ()=>ipcRenderer.removeListener('tts:play', h); },
  onTtsParar: (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('tts:parar', h); return ()=>ipcRenderer.removeListener('tts:parar', h); },
  ttsFim:     (id, erro) => ipcRenderer.send('tts:fim', id, !!erro),   // erro: o player não conseguiu tocar

  /* companion/renderer.js send compat */
  compHit:   (v, ctrl) => ipcRenderer.send('comp:hit',  v, !!ctrl),
  compFoco:  (v)      => ipcRenderer.send('comp:foco', v),
  compMove:  (dx, dy) => ipcRenderer.send('comp:move', dx, dy),
  compDrop:  ()       => ipcRenderer.send('comp:drop'),
  compMenu:  ()       => ipcRenderer.send('comp:menu'),
  compSolta: ()       => ipcRenderer.send('comp:solta'),

  /* companion/renderer.js push listeners */
  onCompChar:  (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('comp:char', h); return ()=>ipcRenderer.removeListener('comp:char', h); },
  onCompCfg:   (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('comp:cfg',  h); return ()=>ipcRenderer.removeListener('comp:cfg',  h); },
  onCompSay:   (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('comp:say',  h); return ()=>ipcRenderer.removeListener('comp:say',  h); },
  onCompChat:  (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('comp:chat', h); return ()=>ipcRenderer.removeListener('comp:chat', h); },
  onCompTheme: (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('comp:theme',h); return ()=>ipcRenderer.removeListener('comp:theme',h); },

  /* Leitor de mangá (leitor/index.html): usa a ponte própria leitorApi (leitor-preload.js). */
  /* v1 compatibility methods */
  getPin: () => ipcRenderer.invoke('pin:get'),
  togglePin: () => ipcRenderer.invoke('pin:toggle'),
  onPin: (cb) => { const h = (_e, v) => cb(v); ipcRenderer.on('pin:changed', h); return () => ipcRenderer.removeListener('pin:changed', h); },
  hide: () => ipcRenderer.send('win:hide'),
  alert: (title, body) => ipcRenderer.send('alert', title, body),
  timerOpen: (info) => ipcRenderer.send('timer:open', info),
  timerState: (s) => ipcRenderer.send('timer:state', s),
  timerCmd: (c) => ipcRenderer.send('timer:cmd', c),
  onTimerState: (cb) => { const h = (_e, s) => cb(s); ipcRenderer.on('timer:state', h); return () => ipcRenderer.removeListener('timer:state', h); },
  onTimerCmd: (cb) => { const h = (_e, c) => cb(c); ipcRenderer.on('timer:cmd', h); return () => ipcRenderer.removeListener('timer:cmd', h); },
  onTimerClosed: (cb) => { const h = (_e, id) => cb(id); ipcRenderer.on('timer:closed', h); return () => ipcRenderer.removeListener('timer:closed', h); },
  spSetId: (id) => ipcRenderer.invoke('sp:setid', id),
  spLogin: () => ipcRenderer.invoke('sp:login'),
  spReset: () => ipcRenderer.invoke('sp:reset'),
  spSetSize: (w, h, save) => ipcRenderer.send('sp:setsize', w, h, !!save),
  onSpTheme: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('sp:theme', h); return () => ipcRenderer.removeListener('sp:theme', h); },
  spOpen: () => ipcRenderer.send('sp:open'),
  spPin: (v) => ipcRenderer.invoke('sp:pin', v),
  spArt: (u) => ipcRenderer.invoke('sp:art', u),
  spCapa: (h) => ipcRenderer.send('sp:capa', h),
  cfgOpen: (n) => ipcRenderer.send('cfg:open', n),
  onRsTheme: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('rs:theme', h); return () => ipcRenderer.removeListener('rs:theme', h); },
  reinicioSim: () => ipcRenderer.send('rs:sim'),
  reinicioNao: () => ipcRenderer.send('rs:nao'),
  spBloom: (v) => ipcRenderer.invoke('sp:bloom', v),
  spClose: () => ipcRenderer.send('sp:close'),
  spMini: (v) => ipcRenderer.invoke('sp:mini', v),
  onSpMini: (cb) => { const h = (_e, v) => cb(!!v); ipcRenderer.on('sp:mini', h); return () => ipcRenderer.removeListener('sp:mini', h); },
  spResize: (h) => ipcRenderer.send('sp:resize', h),
  mixGet: () => ipcRenderer.invoke('mix:get'),
  mixVol: (n, v) => ipcRenderer.invoke('mix:vol', n, v),
  mixGlitchGet: () => ipcRenderer.invoke('mix:glitch-get'),
  mixGlitchSet: (k, v) => ipcRenderer.invoke('mix:glitch-set', k, v),
  mixToggle: (n) => ipcRenderer.invoke('mix:toggle', n),
  mixStop: () => ipcRenderer.invoke('mix:stop'),
  lookSet: (o) => ipcRenderer.send('look:set', o),
  shortcutGet: () => ipcRenderer.invoke('shortcut:get'),
  shortcutSet: (a) => ipcRenderer.invoke('shortcut:set', a),
  shortcutReset: () => ipcRenderer.invoke('shortcut:reset'),
  shortcutClose: () => ipcRenderer.send('shortcut:close'),
  /* Guia rápido (tutorial.html) */
  tutorialDone: () => ipcRenderer.send('tutorial:done'),
  tutorialAbrir: (alvo) => ipcRenderer.send('tutorial:abrir', alvo),
  onCmdFill: (cb) => { const h = (_e, t) => cb(t); ipcRenderer.on('cmd:fill', h); return () => ipcRenderer.removeListener('cmd:fill', h); },
  modosGet: () => ipcRenderer.invoke('modos:get'),
  modosSave: (m) => ipcRenderer.invoke('modos:save', m),
  modosRun: (n) => ipcRenderer.invoke('modos:run', n),
  aparenciaGet: () => ipcRenderer.invoke('aparencia:get'),
  aparenciaSet: (p) => ipcRenderer.invoke('aparencia:set', p),
  onNoteTheme: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('note:theme', h); return () => ipcRenderer.removeListener('note:theme', h); },
  onFab: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('fab:theme', h); return () => ipcRenderer.removeListener('fab:theme', h); },
  fabClick: () => ipcRenderer.send('fab:click'),
  fabMove: (dx, dy) => ipcRenderer.send('fab:move', dx, dy),
  fabDrop: () => ipcRenderer.send('fab:drop'),
  tarefasGet: () => ipcRenderer.invoke('tarefas:get'),
  tarefasLemb: (o) => ipcRenderer.invoke('tarefas:lemb', o),
  tarefasOp: (o) => ipcRenderer.invoke('tarefas:op', o),
  folgaGet: () => ipcRenderer.invoke('folga:get'),
  folgaSet: (a) => ipcRenderer.invoke('folga:set', a),
  fabMenu: () => ipcRenderer.send('fab:menu'),
  elevenVozes: () => ipcRenderer.invoke('eleven:vozes'),
  elevenChave: (k) => ipcRenderer.invoke('eleven:chave', k),
  fishChave: (k) => ipcRenderer.invoke('fish:chave', k),
  diaEstado: () => ipcRenderer.invoke('dia:estado'),
  diaLook: () => ipcRenderer.invoke('dia:look'),
  diaLookSet: (x) => ipcRenderer.invoke('dia:lookSet', x),
  onDiaLook: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('dia:look', h); return () => ipcRenderer.removeListener('dia:look', h); },
  diaUnlock: (p) => ipcRenderer.invoke('dia:unlock', p),
  diaLock: () => ipcRenderer.invoke('dia:lock'),
  diaSalvar: (e) => ipcRenderer.invoke('dia:salvar', e),
  diaApagar: (id) => ipcRenderer.invoke('dia:apagar', id),
  diaAuto: (d) => ipcRenderer.invoke('dia:auto', d),
  diaAutoSet: (v) => ipcRenderer.invoke('dia:autoSet', v),
  diaPin: (n, a) => ipcRenderer.invoke('dia:pin', n, a),
  diaResumo: (d) => ipcRenderer.invoke('dia:resumo', d),
  diaExportar: (md) => ipcRenderer.invoke('dia:exportar', md),

  /* ---- Programas Mapeados ---- */
  programasList: () => ipcRenderer.invoke('programas:list'),
  programasSave: (apelido, caminho) => ipcRenderer.invoke('programas:save', apelido, caminho),
  programasPickExe: () => ipcRenderer.invoke('programas:pickExe'),

  /* ---- Aliases usados por renderer/command/renderer.js ---- */
  setCmdPinned: (v) => ipcRenderer.send('cmd:pin', !!v),
  cmdRestart: () => ipcRenderer.send('cmd:restart'),
  cmdTkRefresh: () => ipcRenderer.invoke('cmd:tk'),
  startSpeechRecognition: () => ipcRenderer.invoke('cmd:stt'),
  // Voz (Whisper local no main): bytes = PCM mono 16 kHz Float32 (ArrayBuffer); opts = { modo: 'ptt' | 'wake' }
  transcribeAudio: (bytes, opts) => ipcRenderer.invoke('cmd:transcribe', bytes, opts),
  vozWake:   () => ipcRenderer.invoke('voz:wake'),
  onCmdWake: (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('cmd:wake',h); return ()=>ipcRenderer.removeListener('cmd:wake',h); },
  onCmdVozStatus: (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('cmd:voz-status',h); return ()=>ipcRenderer.removeListener('cmd:voz-status',h); },

  /* ---- Lembretes / YouTube Music: botões minimizar e fechar ---- */
  notesClose: () => ipcRenderer.send('notes:close'),
  ytmMin: () => ipcRenderer.send('ytm:min'),
  spMin: () => ipcRenderer.send('sp:min'),

  /**
   * Resolve a Data URL (data:audio/...;base64) for a sound file in sons-barra/ folder.
   * Works in both dev (assets/sons-barra/) and packaged (resourcesPath/sons-barra/).
   * @param {string} filename - e.g. 'glitch-cyber-fraco.mp3' or 'som-abrir.mp3'
   * @returns {Promise<string>} Data URL ready for <audio> tags
   */
  getSoundBarraUrl: (filename) => ipcRenderer.invoke('internal:soundBarraUrl', filename),

  /**
   * Resolve a Data URL for a sound file in the specified folder (repassa filename E folder ao main).
   * Works in both dev (assets/<folder>/) and packaged (resourcesPath/<folder>/).
   * Automatically tries fallback between 'sons-barra' and 'sons', and then the assets root (som-abrir.mp3).
   * @param {string} filename - e.g. 'sound.mp3' or 'som-abrir.mp3'
   * @param {string} [folder='sons-barra'] - Folder name: 'sons-barra' or 'sons'
   * @returns {Promise<string>} Data URL ready for <audio> tags
   */
  getSoundUrl: (filename, folder = 'sons-barra') => ipcRenderer.invoke('internal:soundUrl', filename, folder)
});
