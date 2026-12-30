'use strict';
/**
 * @module preload
 * @description Secure bridge between renderer and main process.
 *
 * Exposes `window.api` via contextBridge with strict channel whitelisting.
 * Only channels listed in channels.js are allowed — anything else is silently dropped.
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron');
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
  arquivosBuscar: (q, opc)     => ipcRenderer.invoke('arquivos:buscar', q, opc),    // achar arquivos no PC (features/busca-arquivos); opc.livre = sem "acha"
  arquivosAbrir:  (c, modo)    => ipcRenderer.invoke('arquivos:abrir', c, modo),
  arquivosMiniatura: (c, tam)  => ipcRenderer.invoke('arquivos:miniatura', c, tam), // miniatura do Explorer (data:)
  arquivosArrastar: (c)        => ipcRenderer.send('arquivos:arrastar', c),          // arrastar da lista para outro programa
  onArquivosArrasteFim: (cb)   => { ipcRenderer.removeAllListeners('arquivos:arrasteFim'); ipcRenderer.on('arquivos:arrasteFim', () => cb()); },
  arquivosListar: (p)          => ipcRenderer.invoke('arquivos:listar', p),
  arquivosMarcarAgora: ()      => ipcRenderer.invoke('arquivos:marcarAgora'),        // Configurações: marcação automática agora          // o que tem dentro de uma pasta achada
  cmdEleven:      (text, lang) => ipcRenderer.invoke('cmd:eleven', text, lang),
  cfgGet:         ()           => ipcRenderer.invoke('cfg:get'),
  cfgToggle:      (key, val)   => ipcRenderer.invoke('cfg:toggle', key, val),
  spState:        ()           => ipcRenderer.invoke('sp:state'),
  spCmd:          (action, val) => ipcRenderer.invoke('sp:cmd', action, val),
  ytmState:       ()           => ipcRenderer.invoke('ytm:state'),
  ytmCmd:         (acao, o)    => ipcRenderer.invoke('ytm:cmd', acao, o || {}),   // o.tecla: tecla de mídia do Windows
  ytmAgora:       ()           => ipcRenderer.invoke('ytm:agora'),
  novidades:      ()           => ipcRenderer.invoke('novidades:get'),
  dockAbrir:      (n)          => ipcRenderer.invoke('dock:abrir', String(n || '')),   // coluna de programas ao lado da barra
  dockFixar:      (v)          => ipcRenderer.invoke('dock:fixar', !!v),
  dockAltura:     (h)          => ipcRenderer.invoke('dock:altura', Number(h) || 0),
  dockVer:        (v)          => ipcRenderer.invoke('dock:ver', !!v),   // a barra sumiu/voltou na tela (sem fechar a janela)
  textoPendente:  ()           => ipcRenderer.invoke('texto:pendente'),   // janela Texto
  textoTraduzir:  (t, para)    => ipcRenderer.invoke('texto:traduzir', String(t || ''), String(para || '')),
  textoCorrigir:  (t)          => ipcRenderer.invoke('texto:corrigir', String(t || '')),
  textoCopiar:    (t)          => ipcRenderer.invoke('texto:copiar', String(t || '')),
  textoTela:      ()           => ipcRenderer.invoke('texto:tela'),
  inglesHist:     ()           => ipcRenderer.invoke('ingles:hist'),   // aba Correções de inglês
  inglesLimpar:   ()           => ipcRenderer.invoke('ingles:limpar'),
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
  vozParar:       ()       => ipcRenderer.invoke('voz:parar'),               // interrompe a fala (F1 ou "Dudu…" no meio)
  vozEnchimentos: ()       => ipcRenderer.invoke('voz:enchimentos'),         // "Hmm, deixa eu ver…" quando um pedido por voz demora
  mudoGet:        ()       => ipcRenderer.invoke('mudo:get'),                  // botão de mudo (features/mudo.js)
  mudoAlterna:    ()       => ipcRenderer.invoke('mudo:alterna'),
  onMudo:         (fn)     => { const h = (_e, v) => fn(!!v); ipcRenderer.on('dudu:mudo', h); return () => ipcRenderer.removeListener('dudu:mudo', h); },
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
  cmdPassa:  (v)   => ipcRenderer.send('cmd:passa', !!v),   // área transparente da barra: o clique atravessa
  tourState: (on)  => ipcRenderer.send('tour:state', on),
  /* Microfone da barra: diz se a escuta por voz está instalada e ligada (voz-ok.txt + voz-amigos.py). */
  vozStatus: ()    => ipcRenderer.invoke('voz:status'),

  /* command/renderer.js push listeners */
  vidroBarra: { aoChegar: (fn) => { ipcRenderer.on('barra:vidro', (_e, d) => fn(d)); }, usa: (on) => ipcRenderer.send('barra:vidro-usa', !!on) },   // foto da tela atrás da barra (estilo Vidro Líquido)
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
  compDrop:  (vx, vy) => ipcRenderer.send('comp:drop', +vx || 0, +vy || 0),   // velocidade no fim do arraste (px/ms): ele cai e quica
  compAndar: (dir, px) => ipcRenderer.send('comp:andar', +dir || 1, +px || 0),
  compPega:  () => ipcRenderer.send('comp:pega'),
  sonsUI: { ler: () => ipcRenderer.invoke('sons:uiLer'), definir: (p) => ipcRenderer.invoke('sons:uiDefinir', p) },
  obsidian: { estado: () => ipcRenderer.invoke('obsidian:estado'), definir: (p) => ipcRenderer.invoke('obsidian:definir', p), escolher: () => ipcRenderer.invoke('obsidian:escolher'), auto: (v) => ipcRenderer.invoke('obsidian:auto', v), mandar: () => ipcRenderer.invoke('obsidian:mandar'), puxar: () => ipcRenderer.invoke('obsidian:puxar'), instalarRest: () => ipcRenderer.invoke('obsidian:instalarRest'), trazer: () => ipcRenderer.invoke('obsidian:trazer'), abrir: () => ipcRenderer.invoke('obsidian:abrir') },
  janela: { pega: () => ipcRenderer.send('janela:pega'), solta: () => ipcRenderer.send('janela:solta') },   // Alt + arrastar move a janela (Mural, como no PureRef)   // começou a arrastar: quem segue o mouse é o main (sem atraso de ida e volta)
  compMenu:  ()       => ipcRenderer.send('comp:menu'),
  compSolta: ()       => ipcRenderer.send('comp:solta'),

  /* companion/renderer.js push listeners */
  onCompChar:  (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('comp:char', h); return ()=>ipcRenderer.removeListener('comp:char', h); },
  onCompCfg:   (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('comp:cfg',  h); return ()=>ipcRenderer.removeListener('comp:cfg',  h); },
  onCompSay:   (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('comp:say',  h); return ()=>ipcRenderer.removeListener('comp:say',  h); },
  onCompAnim:  (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('comp:anim', h); return ()=>ipcRenderer.removeListener('comp:anim', h); },
  /* partida de tênis (features/tenis.js + renderer/tenis) */
  tenis: {
    parar:   ()   => ipcRenderer.send('tenis:parar'),
    onToca:  (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('tenis:toca', h); return () => ipcRenderer.removeListener('tenis:toca', h); },
    onPlacar: (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('tenis:placar', h); return () => ipcRenderer.removeListener('tenis:placar', h); }
  },
  /* partida de vôlei (features/volei.js + renderer/volei): o jogo roda no renderer */
  volei: {
    parar: ()   => ipcRenderer.send('volei:parar'),
    hit:   (on) => ipcRenderer.send('volei:hit', !!on)
  },
  /* dado D20 (features/dado.js + renderer/dado): mesmos avisos da bolinha + rolar e o resultado */
  dado: {
    pega:    ()  => ipcRenderer.send('dado:pega'),
    larga:   (o) => ipcRenderer.send('dado:larga', o || {}),
    hit:     (v) => ipcRenderer.send('dado:hit', !!v),
    fechar:  ()  => ipcRenderer.send('dado:fechar'),
    resultado: (n) => ipcRenderer.send('dado:resultado', n),
    pronto:  ()  => ipcRenderer.invoke('dado:pronto'),
    onEstado: (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('dado:estado', h); return () => ipcRenderer.removeListener('dado:estado', h); },
    onBate:   (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('dado:bate', h); return () => ipcRenderer.removeListener('dado:bate', h); },
    onLarga:  (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('dado:larga', h); return () => ipcRenderer.removeListener('dado:larga', h); },
    onRola:   (fn) => { const h = () => fn(); ipcRenderer.on('dado:rola', h); return () => ipcRenderer.removeListener('dado:rola', h); },
    onSai:    (fn) => { const h = () => fn(); ipcRenderer.on('dado:sai', h); return () => ipcRenderer.removeListener('dado:sai', h); }
  },
  /* bolinha de tênis anti-estresse (features/bola.js + renderer/bola) */
  bola: {
    pega:    ()  => ipcRenderer.send('bola:pega'),
    larga:   ()  => ipcRenderer.send('bola:larga'),
    hit:     (v) => ipcRenderer.send('bola:hit', !!v),
    fechar:  ()  => ipcRenderer.send('bola:fechar'),
    onEstado: (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('bola:estado', h); return () => ipcRenderer.removeListener('bola:estado', h); },
    onBate:   (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('bola:bate', h); return () => ipcRenderer.removeListener('bola:bate', h); },
    onSolta:  (fn) => { const h = () => fn(); ipcRenderer.on('bola:solta', h); return () => ipcRenderer.removeListener('bola:solta', h); },
    onSai:    (fn) => { const h = () => fn(); ipcRenderer.on('bola:sai', h); return () => ipcRenderer.removeListener('bola:sai', h); }
  },
  compPreparaBola: () => ipcRenderer.send('comp:preparaBola'),
  compLancaBola: (p) => ipcRenderer.send('comp:lancaBola', p),   // Du-Du tenista: a bola sai da raquete e vira a bolinha solta
  compAbreBarra: () => ipcRenderer.invoke('comp:abreBarra'),   // clique no mascote: barra de verdade colada nele (fora do jogo)
  onCompMouse: (fn) => { const h = (_e,...a)=>fn(...a); ipcRenderer.on('comp:mouse', h); return ()=>ipcRenderer.removeListener('comp:mouse', h); },   // Du-Du 3D segue o mouse com o olho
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
  onCmdPreencher: (cb) => { const h = (_e, t) => cb(t); ipcRenderer.on('cmd:preencher', h); return () => ipcRenderer.removeListener('cmd:preencher', h); },   // "Tentar" das lições
  onCmdFill: (cb) => { const h = (_e, t) => cb(t); ipcRenderer.on('cmd:fill', h); return () => ipcRenderer.removeListener('cmd:fill', h); },
  modosGet: () => ipcRenderer.invoke('modos:get'),
  modosSave: (m) => ipcRenderer.invoke('modos:save', m),
  modosRun: (n) => ipcRenderer.invoke('modos:run', n),
  gatilhosGet: () => ipcRenderer.invoke('gatilhos:get'),   // janela Gatilhos
  gatilhosSave: (l) => ipcRenderer.invoke('gatilhos:save', l),
  gatilhosRun: (id) => ipcRenderer.invoke('gatilhos:run', id),
  aparenciaGet: () => ipcRenderer.invoke('aparencia:get'),
  aparenciaSet: (p) => ipcRenderer.invoke('aparencia:set', p),
  onNoteTheme: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('note:theme', h); return () => ipcRenderer.removeListener('note:theme', h); },
  onFab: (cb) => { const h = (_e, p) => cb(p); ipcRenderer.on('fab:theme', h); return () => ipcRenderer.removeListener('fab:theme', h); },
  fabClick: () => ipcRenderer.send('fab:click'),
  fabMove: (dx, dy) => ipcRenderer.send('fab:move', dx, dy),
  fabDrop: () => ipcRenderer.send('fab:drop'),
  /* mural (renderer/mural.html, features/mural.js) */
  mural: {
    ler: (id) => ipcRenderer.invoke('mural:ler', id),
    gravar: (id, m) => ipcRenderer.invoke('mural:gravar', id, m),
    lista: () => ipcRenderer.invoke('mural:lista'),
    apagar: (id) => ipcRenderer.invoke('mural:apagar', id),
    arquivo: (caminho) => ipcRenderer.invoke('mural:arquivo', caminho),
    baixar: (url, referer) => ipcRenderer.invoke('mural:baixar', url, referer),
    colar: () => ipcRenderer.invoke('mural:colar'),   // 28/12: arquivos copiados no Explorer / imagem da área de transferência do Windows
    abrirArquivo: (src) => ipcRenderer.invoke('mural:abrirArquivo', src),
    link: (url) => ipcRenderer.invoke('mural:link', url),
    novoFilho: () => ipcRenderer.invoke('mural:novoFilho'),
    abrir: (id) => ipcRenderer.invoke('mural:abrir', id),
    exportar: (nome, o) => ipcRenderer.invoke('mural:exportar', nome, o),
    metas: () => ipcRenderer.invoke('mural:metas'),
    caminhoDe: (f) => { try { return webUtils.getPathForFile(f) || ''; } catch (_) { return ''; } },
    aoIr: (fn) => { const f = (_e, id) => fn(id); ipcRenderer.on('mural:ir', f); return () => ipcRenderer.removeListener('mural:ir', f); },
    aoReceber: (fn) => { const f = (_e, d) => fn(d); ipcRenderer.on('mural:recebe', f); return () => ipcRenderer.removeListener('mural:recebe', f); },
    aoSoltar: (fn) => { const f = (_e, d) => fn(d); ipcRenderer.on('mural:soltou', f); return () => ipcRenderer.removeListener('mural:soltou', f); },
    aoDeFora: (fn) => { const f = (_e, id) => fn(id); ipcRenderer.on('mural:deFora', f); return () => ipcRenderer.removeListener('mural:deFora', f); }   // mudou no Obsidian
  },
  /* Guarda-roupa do Du-Du 3D */
  guardaRoupa: {
    dados: () => ipcRenderer.invoke('guarda:dados'),
    vestir: (r) => ipcRenderer.invoke('guarda:vestir', r),
    layout: (p) => ipcRenderer.invoke('guarda:layout', p)
  },
  /* Bancada (desenho quadro a quadro; features/bancada) — dentro do Du-Du ou sozinha */
  bancada: {
    info: () => ipcRenderer.invoke('bancada:info'),
    lista: () => ipcRenderer.invoke('bancada:lista'),
    abrir: (nome, pasta) => ipcRenderer.invoke('bancada:abrir', nome, pasta),
    salvar: (nome, p, mud, capa, pasta) => ipcRenderer.invoke('bancada:salvar', nome, p, mud, capa, pasta),
    escolherSalvar: (nome) => ipcRenderer.invoke('bancada:escolherSalvar', nome),
    escolherAbrir: () => ipcRenderer.invoke('bancada:escolherAbrir'),
    abrirQuadros: () => ipcRenderer.invoke('bancada:abrirQuadros'),
    leitorFlutuante: () => ipcRenderer.invoke('bancada:leitorFlutuante'),
    abrirLivro: (serie, pagina) => ipcRenderer.invoke('bancada:abrirLivro', serie, pagina),
    aoQuadros: (fn) => { const f = (_e, d) => fn(d); ipcRenderer.on('bancada:quadros', f); return () => ipcRenderer.removeListener('bancada:quadros', f); },
    videoEscolher: () => ipcRenderer.invoke('bancada:videoEscolher'),
    recortar: (arq, ini, fim, fps, larg) => ipcRenderer.invoke('bancada:recortar', arq, ini, fim, fps, larg),
    gravarTela: (o) => ipcRenderer.invoke('bancada:gravarTela', o),
    pose: (bytes, caixa) => ipcRenderer.invoke('bancada:pose', bytes, caixa),
    aoPoseBaixando: (cb) => { ipcRenderer.removeAllListeners('bancada:poseBaixando'); ipcRenderer.on('bancada:poseBaixando', (_e, p) => cb(p)); },
    cenas: (arq) => ipcRenderer.invoke('bancada:cenas', arq),
    cenasParar: () => ipcRenderer.invoke('bancada:cenasParar'),
    aoCenasAndar: (fn) => { const f = (_e, p) => fn(p); ipcRenderer.on('bancada:cenasAndar', f); return () => ipcRenderer.removeListener('bancada:cenasAndar', f); },
    copias: (nome) => ipcRenderer.invoke('bancada:copias', nome),
    restaurarCopia: (nome, id, pasta) => ipcRenderer.invoke('bancada:restaurarCopia', nome, id, pasta),
    pasta: (nome) => ipcRenderer.invoke('bancada:pasta', nome),
    exportar: (formato, nome, quadros, fps, w, h, opc) => ipcRenderer.invoke('bancada:exportar', formato, nome, quadros, fps, w, h, opc),
    webFontes: () => ipcRenderer.invoke('bancada:webFontes'),                              // GIF ref › Internet
    webBuscar: (fonte, texto, pagina) => ipcRenderer.invoke('bancada:webBuscar', fonte, texto, pagina),
    webAbrir: (item) => ipcRenderer.invoke('bancada:webAbrir', item),
    webPrevia: (item) => ipcRenderer.invoke('bancada:webPrevia', item),
    webPasta: () => ipcRenderer.invoke('bancada:webPasta'),
    escolherRef: () => ipcRenderer.invoke('bancada:escolherRef'),
    lerRef: (arqs) => ipcRenderer.invoke('bancada:lerRef', arqs),
    mandarNebulosa: (nome, bytes) => ipcRenderer.invoke('bancada:mandarNebulosa', nome, bytes),
    cspProcurar: () => ipcRenderer.invoke('bancada:cspProcurar'),
    cspEscolher: () => ipcRenderer.invoke('bancada:cspEscolher'),
    cspImportar: (l) => ipcRenderer.invoke('bancada:cspImportar', l),
    pinceis: () => ipcRenderer.invoke('bancada:pinceis'),
    pincelApagar: (id) => ipcRenderer.invoke('bancada:pincelApagar', id),
    caminhoDe: (f) => { try { return webUtils.getPathForFile(f) || ''; } catch (_) { return ''; } },
    aoRef: (fn) => { const f = (_e, a) => fn(a); ipcRenderer.on('bancada:ref', f); return () => ipcRenderer.removeListener('bancada:ref', f); }
  },
  /* "Mandar para…": um programa do Du-Du manda um item para outro (features/ponte.js) */
  ponte: {
    destinos: (origem) => ipcRenderer.invoke('ponte:destinos', origem),
    mandar: (destino, item) => ipcRenderer.invoke('ponte:mandar', destino, item),
    aoChegar: (fn) => { const f = (_e, d) => fn(d); ipcRenderer.on('ponte:chegou', f); return () => ipcRenderer.removeListener('ponte:chegou', f); }
  },
  /* atalhos (Configurações → Atalhos) */
  atalhos: {
    ler: () => ipcRenderer.invoke('atalhos:ler'),
    trocar: (qual, novo) => ipcRenderer.invoke('atalhos:trocar', qual, novo)
  },
  /* PureRef dentro do mural (features/pureref.js) */
  pureref: {
    abrir: (pur) => ipcRenderer.invoke('pureref:abrir', pur),
    previa: (pur) => ipcRenderer.invoke('pureref:previa', pur),
    extrair: (pur) => ipcRenderer.invoke('pureref:extrair', pur),
    mandar: (srcs) => ipcRenderer.invoke('pureref:mandar', srcs),
    escolherExe: () => ipcRenderer.invoke('pureref:escolherExe'),
    tem: () => ipcRenderer.invoke('pureref:tem')
  },
  /* roda de programas (renderer/roda): itens, escolher, fechar e o aviso de "abriu" com a lista */
  roda: {
    itens: () => ipcRenderer.invoke('roda:itens'),
    escolher: (id) => ipcRenderer.send('roda:escolher', id),
    fechar: () => ipcRenderer.send('roda:fechar'),
    aoAbrir: (fn) => { const f = (_e, d) => fn(d); ipcRenderer.on('roda:abre', f); return () => ipcRenderer.removeListener('roda:abre', f); },
    aoAcao: (fn) => { const f = (_e, a) => fn(a); ipcRenderer.on('roda:acao', f); return () => ipcRenderer.removeListener('roda:acao', f); },
    pcLer: () => ipcRenderer.invoke('roda:pcLer'),
    pcSalvar: (l) => ipcRenderer.invoke('roda:pcSalvar', l),
    pcEscolher: () => ipcRenderer.invoke('roda:pcEscolher'),
    dock: (v) => ipcRenderer.invoke('roda:dock', v),
    engrenagem: (v) => ipcRenderer.invoke('roda:engrenagem', v),
    fixo: (v) => ipcRenderer.invoke('roda:fixo', v),
    adicionar: (d) => ipcRenderer.send('roda:adicionar', d),
    icone: (id, nome) => ipcRenderer.invoke('roda:icone', id, nome),
    icones: () => ipcRenderer.invoke('icones:ler'),
    subMenu: (nome, tipo) => ipcRenderer.invoke('roda:subMenu', nome, tipo),   // tirar/adicionar site ou pasta   // trocar o ícone de uma fatia (botão direito)
    aoIcones: (fn) => { const f = (_e, d) => fn(d); ipcRenderer.on('roda:icones', f); return () => ipcRenderer.removeListener('roda:icones', f); },
    subAdicionar: (i, s) => ipcRenderer.invoke('roda:subAdicionar', i, s),
    subTirar: (i, j) => ipcRenderer.invoke('roda:subTirar', i, j),
    todos: () => ipcRenderer.invoke('roda:todos'),
    ordem: (ids) => ipcRenderer.invoke('roda:ordem', ids),
    pcTroca: (i, j) => ipcRenderer.invoke('roda:pcTroca', i, j),
    pcAuto: (v) => ipcRenderer.invoke('roda:pcAuto', v),
    mapeados: () => ipcRenderer.invoke('roda:mapeados')
  },
  tarefasGet: () => ipcRenderer.invoke('tarefas:get'),
  tarefasLemb: (o) => ipcRenderer.invoke('tarefas:lemb', o),
  tarefasOp: (o) => ipcRenderer.invoke('tarefas:op', o),
  historico: { lista: () => ipcRenderer.invoke('dados:historico'), restaurar: (id, reiniciar) => ipcRenderer.invoke('dados:restaurar', id, !!reiniciar) },
  editorBarra: {
    get: () => ipcRenderer.invoke('editor:get'),
    abrir: () => ipcRenderer.invoke('editor:abrir'),
    previa: (look) => ipcRenderer.invoke('editor:previa', look),
    aplicar: (look) => ipcRenderer.invoke('editor:aplicar', look),
    salvarComo: (nome, look) => ipcRenderer.invoke('editor:salvarComo', nome, look),
    usar: (nome) => ipcRenderer.invoke('editor:usar', nome),
    apagar: (nome) => ipcRenderer.invoke('editor:apagar', nome),
    exportar: (nome, look) => ipcRenderer.invoke('editor:exportar', nome, look),
    importar: () => ipcRenderer.invoke('editor:importar')
  },
  tarefasBordo: (nome) => ipcRenderer.invoke('tarefas:bordo', nome),
  tarefasPasta: (id, escolher) => ipcRenderer.invoke('tarefas:pasta', id, !!escolher),
  tarefasVisao: (ano) => ipcRenderer.invoke('tarefas:visao', ano),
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
  diaMetas: () => ipcRenderer.invoke('dia:metas'),   // metas de longo prazo
  diaMetaSalvar: (m) => ipcRenderer.invoke('dia:metaSalvar', m),
  diaMetaApagar: (id) => ipcRenderer.invoke('dia:metaApagar', id),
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

  /* ---- Galeria do Du-Du (galeria.html) ---- */
  /* quadros de vídeo (quadros.html → features/quadros-video) */
  quadros: {
    iniciar: (o) => ipcRenderer.invoke('quadros:iniciar', o),
    cancelar: () => ipcRenderer.invoke('quadros:cancelar'),
    destinos: () => ipcRenderer.invoke('quadros:destinos'),
    salvar: (o) => ipcRenderer.invoke('quadros:salvar', o),
    abrirPasta: (p) => ipcRenderer.invoke('quadros:abrirPasta', p),
    copiar: (c) => ipcRenderer.invoke('quadros:copiar', c),
    animatrix: () => ipcRenderer.invoke('quadros:animatrix'),
    abrirAnimatrix: (o) => ipcRenderer.invoke('quadros:abrirAnimatrix', o),
    abrirEizou: (o) => ipcRenderer.invoke('quadros:abrirEizou', o),
    escolherVideo: () => ipcRenderer.invoke('quadros:escolherVideo'),
    recentes: () => ipcRenderer.invoke('quadros:recentes'),
    abrirAntigo: (p) => ipcRenderer.invoke('quadros:abrirAntigo', p),
    entrar: (plat) => ipcRenderer.invoke('quadros:entrar', plat),
    caminhoDe: (f) => { try { return webUtils.getPathForFile(f) || ''; } catch (_) { return ''; } },
    onProgresso: (cb) => { ipcRenderer.removeAllListeners('quadros:progresso'); ipcRenderer.on('quadros:progresso', (_e, d) => cb(d)); },
    onLink: (cb) => { ipcRenderer.removeAllListeners('quadros:link'); ipcRenderer.on('quadros:link', (_e, d) => cb(d)); }
  },
  /* lembretes do quadro num arquivo (features/lembretes-arquivo): ler é síncrono (o quadro carrega antes de desenhar) */
  lembretes: {
    ler: () => { try { return ipcRenderer.sendSync('lembretes:ler'); } catch (_) { return null; } },
    gravar: (t) => ipcRenderer.send('lembretes:gravar', t)
  },
  /* arrastar de qualquer programa para a Galeria (borda da tela, mascote e o painel de pastas) */
  arrastar: {
    entrou: (de) => ipcRenderer.send('arrastar:entrou', String(de || '')),
    vivo: () => ipcRenderer.send('arrastar:vivo'),
    fecha: (ms) => ipcRenderer.send('arrastar:fecha', +ms || 0),
    destinos: () => ipcRenderer.invoke('arrastar:destinos'),
    salvar: (o) => ipcRenderer.invoke('arrastar:salvar', o),
    caminhoDe: (f) => { try { return webUtils.getPathForFile(f) || ''; } catch (_) { return ''; } },
    onMostra: (cb) => { ipcRenderer.removeAllListeners('arrastar:mostra'); ipcRenderer.on('arrastar:mostra', (_e, d) => cb(d)); },
    onModo: (cb) => { ipcRenderer.removeAllListeners('arrastar:modo'); ipcRenderer.on('arrastar:modo', (_e, d) => cb(d)); }
  },
  /* tela Ícones (28/12, features/icones.js) */
  icones: {
    estado: () => ipcRenderer.invoke('icones:estado'),
    trocas: () => ipcRenderer.invoke('icones:trocas'),
    trocar: (lugar, id) => ipcRenderer.invoke('icones:trocar', lugar, id),
    voltar: (lugar, id) => ipcRenderer.invoke('icones:voltar', lugar, id),
    exportar: () => ipcRenderer.invoke('icones:exportar'),
    importar: () => ipcRenderer.invoke('icones:importar'),
    abrir: () => ipcRenderer.invoke('icones:abrir'),
    aoMudar: (cb) => { ipcRenderer.removeAllListeners('icones:mudou'); ipcRenderer.on('icones:mudou', (_e, m) => cb(m)); }
  },
  galeria: {
    estado: () => ipcRenderer.invoke('galeria:estado'),
    buscar: (q) => ipcRenderer.invoke('galeria:buscar', q),
    item: (id) => ipcRenderer.invoke('galeria:item', id),
    salvar: (id, patch) => ipcRenderer.invoke('galeria:salvar', id, patch),
    parecidas: (id, lim) => ipcRenderer.invoke('galeria:parecidas', id, lim),
    explorar: (id, vistos) => ipcRenderer.invoke('galeria:explorar', id, vistos),
    duplicadas: () => ipcRenderer.invoke('galeria:duplicadas'),
    consultaInicial: () => ipcRenderer.invoke('galeria:consultaInicial'),
    extraInicial: () => ipcRenderer.invoke('galeria:extraInicial'),
    reindexar: () => ipcRenderer.invoke('galeria:reindexar'),
    pausarLeitura: (on) => ipcRenderer.invoke('galeria:pausarLeitura', !!on),
    adicionarPasta: () => ipcRenderer.invoke('galeria:adicionarPasta'),
    removerPasta: (p) => ipcRenderer.invoke('galeria:removerPasta', p),
    mudarPasta: (p) => ipcRenderer.invoke('galeria:mudarPasta', p),   // "mudou de lugar": leva as tags para o caminho novo
    abrir: (id) => ipcRenderer.invoke('galeria:abrir', id),
    mostrar: (id) => ipcRenderer.invoke('galeria:mostrar', id),
    abrirEagle: (id) => ipcRenderer.invoke('galeria:abrirEagle', id),
    copiar: (id) => ipcRenderer.invoke('galeria:copiar', id),
    marcador: (on) => ipcRenderer.invoke('galeria:marcador', on),
    marcarAgora: (ids) => ipcRenderer.invoke('galeria:marcarAgora', ids),
    compararModelos: (n) => ipcRenderer.invoke('galeria:compararModelos', n),
    ollamaInstalar: () => ipcRenderer.invoke('galeria:ollamaInstalar'),
    ollamaAbrir: () => ipcRenderer.invoke('galeria:ollamaAbrir'),
    ollamaPlaca: () => ipcRenderer.invoke('galeria:ollamaPlaca'),
    ollamaSite: () => ipcRenderer.invoke('galeria:ollamaSite'),
    board: (acao, ids) => ipcRenderer.invoke('galeria:board', acao, ids),
    pureref: (ids) => ipcRenderer.invoke('galeria:pureref', ids),
    escolherPureRef: () => ipcRenderer.invoke('galeria:escolherPureRef'),
    ollamaModelo: (nome) => ipcRenderer.invoke('galeria:ollamaModelo', nome),
    ollamaOpcoes: (o) => ipcRenderer.invoke('galeria:ollamaOpcoes', o),
    wdInstalar: () => ipcRenderer.invoke('galeria:wdInstalar'),
    inteligente: (o) => ipcRenderer.invoke('galeria:inteligente', o),
    extensoes: (o) => ipcRenderer.invoke('galeria:extensoes', o),
    importar: (o) => ipcRenderer.invoke('galeria:importar', o),
    quadros: () => ipcRenderer.invoke('galeria:quadros'),
    videoSrc: (id) => ipcRenderer.invoke('galeria:videoSrc', id),
    pinterestPasta: (url) => ipcRenderer.invoke('galeria:pinterestPasta', url),
    onPinProgresso: (cb) => { ipcRenderer.removeAllListeners('galeria:pinProgresso'); ipcRenderer.on('galeria:pinProgresso', (_e, t) => cb(t)); },
    secoes: (q) => ipcRenderer.invoke('galeria:secoes', q),
    gifs: () => ipcRenderer.invoke('galeria:gifs'),
    abrirEm: (id, onde) => ipcRenderer.invoke('galeria:abrirEm', id, onde),   // 'bancada' | 'quadros'   // vista Pastas
    importarUrl: (o) => ipcRenderer.invoke('galeria:importarUrl', o),   // imagem arrastada de um site (só o endereço)
    porImagemUrl: (url) => ipcRenderer.invoke('galeria:porImagemUrl', String(url || '')),
    pastaEntrada: (p) => ipcRenderer.invoke('galeria:pastaEntrada', p),
    capturar: (o) => ipcRenderer.invoke('galeria:capturar', o),
    /* caminho no PC de um arquivo solto na janela (o File.path saiu do Electron) */
    caminhoDe: (f) => { try { return webUtils.getPathForFile(f) || ''; } catch (_) { return ''; } },
    wdOpcoes: (o) => ipcRenderer.invoke('galeria:wdOpcoes', o),
    leveOpcoes: (o) => ipcRenderer.invoke('galeria:leveOpcoes', o),
    lotePago: (o) => ipcRenderer.invoke('galeria:lotePago', o),
    ajudantes: (o) => ipcRenderer.invoke('galeria:ajudantes', o),
    lentidao: (o) => ipcRenderer.invoke('galeria:lentidao', o).catch(() => {}),
    porImagemDados: (d) => ipcRenderer.invoke('galeria:porImagemDados', d),
    porImagemArquivo: (a) => ipcRenderer.invoke('galeria:porImagemArquivo', a),
    esconderAdulto: (on) => ipcRenderer.invoke('galeria:esconderAdulto', on),
    ocultar: (ids, on) => ipcRenderer.invoke('galeria:ocultar', ids, on),
    webBuscar: (fonte, texto, pagina) => ipcRenderer.invoke('galeria:webBuscar', fonte, texto, pagina),   // Internet: procurar imagens
    webGuardar: (item) => ipcRenderer.invoke('galeria:webGuardar', item),
    estilos: () => ipcRenderer.invoke('galeria:estilos'),
    estilosCalcular: () => ipcRenderer.invoke('galeria:estilosCalcular'),
    organizaSugerir: (o) => ipcRenderer.invoke('galeria:organizaSugerir', o),
    organizaAplicar: (g) => ipcRenderer.invoke('galeria:organizaAplicar', g),
    estiloMarca: (id, e, on) => ipcRenderer.invoke('galeria:estiloMarca', id, e, on),
    estiloNovo: (nome, en) => ipcRenderer.invoke('galeria:estiloNovo', nome, en),
    estiloTira: (id) => ipcRenderer.invoke('galeria:estiloTira', id),
    onEstilosAndar: (cb) => { ipcRenderer.removeAllListeners('galeria:estilosAndar'); ipcRenderer.on('galeria:estilosAndar', (_e, d) => cb(d)); },
    ignorarPasta: (o) => ipcRenderer.invoke('galeria:ignorarPasta', o),
    ignorarOcultas: (on) => ipcRenderer.invoke('galeria:ignorarOcultas', on),
    mandarEagle: (ids) => ipcRenderer.invoke('galeria:mandarEagle', ids),
    eagle: (on) => ipcRenderer.invoke('galeria:eagle', on),
    pastasEagle: () => ipcRenderer.invoke('galeria:pastasEagle'),
    ligarSentido: () => ipcRenderer.invoke('galeria:ligarSentido'),
    sempreTopo: (on) => ipcRenderer.invoke('galeria:sempreTopo', on),
    chaveGemini: (k) => ipcRenderer.invoke('galeria:chaveGemini', k),
    pegarChaveGemini: () => ipcRenderer.invoke('galeria:pegarChaveGemini'),
    arrastar: (ids, icone) => ipcRenderer.send('galeria:arrastar', ids, icone),
    onArrasteFim: (cb) => { ipcRenderer.removeAllListeners('galeria:arrasteFim'); ipcRenderer.on('galeria:arrasteFim', () => cb()); },
    miniDados: (ids) => ipcRenderer.invoke('galeria:miniDados', ids),
    tags: (frag) => ipcRenderer.invoke('galeria:tags', frag),
    tagsTodas: () => ipcRenderer.invoke('galeria:tagsTodas'),
    sugerirTag: (o) => ipcRenderer.invoke('galeria:sugerirTag', o),   // escreve uma tag, a IA acha onde encaixa
    aplicarTag: (o) => ipcRenderer.invoke('galeria:aplicarTag', o),
    traduzTag: (t) => ipcRenderer.invoke('galeria:traduzTag', String(t || '')),
    excluir: (ids) => ipcRenderer.invoke('galeria:excluir', ids),   // manda para a lixeira (Windows ou Eagle)
    queroDesenhar: (o) => ipcRenderer.invoke('galeria:queroDesenhar', o),   // refs para o que a pessoa quer desenhar, direto no Board
    tagOp: (o) => ipcRenderer.invoke('galeria:tagOp', o),
    tagGrupos: (l) => ipcRenderer.invoke('galeria:tagGrupos', l),
    tagFav: (l) => ipcRenderer.invoke('galeria:tagFav', l),
    tagsNoEagle: () => ipcRenderer.invoke('galeria:tagsNoEagle'),
    porImagem: () => ipcRenderer.invoke('galeria:porImagem'),
    barraJanela: (cor, simbolo) => ipcRenderer.invoke('galeria:barraJanela', cor, simbolo),
    onMudou: (fn) => { const h = (_e, ev) => fn(ev); ipcRenderer.on('galeria:mudou', h); return () => ipcRenderer.removeListener('galeria:mudou', h); },
    onConsulta: (fn) => { const h = (_e, q, x) => fn(q, x); ipcRenderer.on('galeria:consulta', h); return () => ipcRenderer.removeListener('galeria:consulta', h); }
  },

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
