'use strict';
const { avisa: _avisaErro } = require('./utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module ipc-registry
 * @description Central IPC handler registry for Du-Du v2.
 * Registers ALL ipcMain.handle (invoke) and ipcMain.on (send) handlers.
 * Call register(windows) once after app.whenReady().
 */
const { ipcMain, globalShortcut, app } = require('electron');
const path = require('path');
const fs   = require('fs');
const { pathToFileURL } = require('url');
const { INVOKE } = require('../preload/channels');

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

/* Partes separadas em src/main/ipc/ (21/12/2026): mesmo código, só mudou de arquivo. */
const { h } = require('./ipc/wrap');
const { _registerSend } = require('./ipc/janelas-send');
const { _registerWindowsCompat } = require('./ipc/compat-v1');
const { _statusGamer, _statusVoz, _avisaVoz, setWakeWord } = require('./ipc/diagnostico-voz');
const { _cfgGetSeguro, _cfgToggleSeguro, _testaChave } = require('./ipc/config-seguro');
const { _registerJanelasV1 } = require('./ipc/janelas-v1');   // canais diretos das janelas da v1, separados em 22/12/2026
const { _registerCmdRun, marcaVoz, ehPerguntaAberta, perguntar } = require('./ipc/barra');   // chat da barra (CMD_RUN), separado em 22/12/2026


/* ---- Universo Du-Du (personality file, re-read on change) ---- */

/**
 * Troca o atalho global da barra. register() devolve false quando outro programa já usa a combinação:
 * nesse caso volta o atalho anterior e devolve { error } (o atalho.html já mostra esse texto).
 * Só mexe no atalho da barra: o unregisterAll() antigo derrubava junto o atalho das notas.
 */
/* Atalho da barra. Com o "modo inglês" ligado e uma frase selecionada em outro programa, ele corrige a frase no
 * lugar (features/texto.js); sem seleção, ou com a barra já aberta, só abre/fecha a barra como sempre. */
function atalhoDaBarra(windows) {
  let T = null; try { T = require('./features/texto'); } catch (_e) { _avisaErro('ipc:54', _e); }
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
    try { globalShortcut.register(anterior, () => atalhoDaBarra(windows)); } catch (_e) { _avisaErro('ipc:68', _e); }
    return { error: 'Esse atalho já está em uso por outro programa (ou não é válido). Escolha outro.' };
  }
  state.set('atalho', a);
  return true;
}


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





/* Fallback: voz do Windows (SAPI pt-BR via PowerShell), sem cache — veja tts/voz-gratis.js */
function _falaPowershell(msg) { require('./tts/voz-gratis').falar(msg); }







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
  /* botão de mudo da barra (features/mudo.js) */
  try { ipcMain.removeHandler('mudo:get'); ipcMain.removeHandler('mudo:alterna'); } catch (_) {}
  ipcMain.handle('mudo:get', () => require('./features/mudo').get());
  ipcMain.handle('mudo:alterna', () => require('./features/mudo').alterna());
  try { ipcMain.removeHandler('voz:falar'); } catch (_) {}
  ipcMain.handle('voz:falar', async (_event, t, o) => {
    o = o || {};
    /* barra escondida durante o jogo (comando de voz/F1): a resposta aparece no balão do companheiro */
    let balao = o.balao === true;
    try {
      const c = windows.getCommand();
      if (!balao && c && !c.isDestroyed() && _event.sender === c.webContents && !c.isVisible() && require('./game/game-overlay').isGameMode()) balao = true;
    } catch (_e) { _avisaErro('ipc:170', _e); }
    return require('./tts/fila-fala').falar(String(t || ''), { prioridade: o.prioridade || 'resposta', balao, humor: o.humor, origem: o.origem || 'janela' });
  });
  /* interromper: F1 ou "Dudu…" no meio da fala para a voz na hora (tts/fila-fala.parar) */
  try { ipcMain.removeHandler('voz:parar'); } catch (_) {}
  ipcMain.handle('voz:parar', () => { try { require('./tts/fila-fala').parar(); } catch (_e) { _avisaErro('ipc:175', _e); } return true; });
  /* clique no mascote (modo companheiro): fora do jogo abre a barra de verdade (no lugar de sempre); em jogo, o chat do balão */
  try { ipcMain.removeHandler('comp:abreBarra'); } catch (_) {}
  ipcMain.handle('comp:abreBarra', () => {
    try {
      if (require('./game/game-overlay').isGameMode()) return require('./features/companion').openChat() !== false ? 'chat' : '';
      windows.showCommand();
      return 'barra';
    } catch (_e) { _avisaErro('ipc:183', _e); return ''; }
  });
  /* bolinha de tênis anti-estresse (features/bola.js): a janela da bola avisa clique, soltar e mouse em cima */
  /* partida de tênis (features/tenis.js): botão direito num dos Du-Dus para */
  ipcMain.removeAllListeners('tenis:parar');
  ipcMain.on('tenis:parar', () => { try { require('./features/tenis').parar(); } catch (_e) { _avisaErro('ipc:188', _e); } });
  /* partida de vôlei (features/volei.js): botão direito para; o mouse em cima de um boneco faz a janela pegar o clique */
  for (const c of ['volei:parar', 'volei:hit']) ipcMain.removeAllListeners(c);
  ipcMain.on('volei:parar', () => { try { require('./features/volei').parar(); } catch (_e) { _avisaErro('ipc:191', _e); } });
  ipcMain.on('volei:hit', (_e, on) => { try { require('./features/volei').hit(on); } catch (_e2) { _avisaErro('ipc:192', _e2); } });
  /* dado D20 (features/dado.js): mesmos avisos + o número em que caiu */
  for (const c of ['dado:pega', 'dado:larga', 'dado:hit', 'dado:fechar', 'dado:resultado']) ipcMain.removeAllListeners(c);
  ipcMain.on('dado:pega', () => { try { require('./features/dado').pega(); } catch (_e) { _avisaErro('ipc:195', _e); } });
  ipcMain.on('dado:larga', (_e, o) => { try { require('./features/dado').larga(o || {}); } catch (_e2) { _avisaErro('ipc:196', _e2); } });
  ipcMain.on('dado:hit', (_e, v) => { try { require('./features/dado').hit(!!v); } catch (_e2) { _avisaErro('ipc:197', _e2); } });
  ipcMain.on('dado:fechar', () => { try { require('./features/dado').fechar(); } catch (_e) { _avisaErro('ipc:198', _e); } });
  ipcMain.on('dado:resultado', (_e, n) => { try { require('./features/dado').resultado(n); } catch (_e2) { _avisaErro('ipc:199', _e2); } });
  try { ipcMain.removeHandler('dado:pronto'); } catch (_) {}
  ipcMain.handle('dado:pronto', () => { try { return require('./features/dado').pronto(); } catch (_) { return false; } });
  for (const c of ['bola:pega', 'bola:larga', 'bola:hit', 'bola:fechar']) ipcMain.removeAllListeners(c);
  ipcMain.on('bola:pega', () => { try { require('./features/bola').pega(); } catch (_e) { _avisaErro('ipc:203', _e); } });
  ipcMain.on('bola:larga', () => { try { require('./features/bola').larga(); } catch (_e) { _avisaErro('ipc:204', _e); } });
  ipcMain.on('bola:hit', (_e, v) => { try { require('./features/bola').hit(!!v); } catch (_e2) { _avisaErro('ipc:205', _e2); } });
  ipcMain.removeAllListeners('comp:lancaBola'); ipcMain.removeAllListeners('comp:preparaBola');
  /* o saque de brincadeira do Du-Du tenista só vale com o mascote aparecendo: com o modo companheiro desligado a janela
     dele continua viva, escondida, e (backgroundThrottling: false) o renderer não sabe que está escondido — a bola
     aparecia do nada (relato do Lucas, 23/12) */
  const _mascoteNaTela = () => { try { return require('./features/companion').isOpen(); } catch (_e) { _avisaErro('ipc:210', _e); return false; } };
  ipcMain.on('comp:preparaBola', () => { if (!_mascoteNaTela()) return; try { require('./features/bola').preparar(); } catch (_e) { _avisaErro('ipc:211', _e); } });
  ipcMain.on('comp:lancaBola', (_e, p) => { if (!_mascoteNaTela()) return; try { require('./features/bola').abrir(p || {}); } catch (_e2) { _avisaErro('ipc:212', _e2); } });   // Du-Du tenista saca: a bola dele vira a bolinha solta
  ipcMain.on('bola:fechar', () => { try { require('./features/bola').fechar(); } catch (_e) { _avisaErro('ipc:213', _e); } });
  try { ipcMain.removeHandler('voz:enchimentos'); } catch (_) {}
  ipcMain.handle('voz:enchimentos', () => { try { return require('./tts/tts-manager').ENCHIMENTOS || []; } catch (_) { return []; } });
  ipcMain.removeAllListeners('tts:fim');
  ipcMain.on('tts:fim', (_event, id, erro) => { try { require('./tts/fila-fala').terminou(id, !!erro); } catch (_e) { _avisaErro('ipc:217', _e); } });
  h(INVOKE.ELEVEN_CREDITOS, async ()     => cloud.elevenCredits());
   h(INVOKE.CMD_SFX,         ()           => config.get('sounds', { enabled: true }));

  h(INVOKE.CLAUDE_USO,      ()           => state.get('claudeUso'));
  /* Command bar: o CMD_RUN (chat da barra e a ordem dos comandos) mora em ipc/barra.js — registrado aqui, no mesmo ponto */
  _registerCmdRun(windows);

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
    try { const nw = windows.getNotes(); if (nw && !nw.isDestroyed()) nw.setAlwaysOnTop(next, 'screen-saver'); } catch (_e) { _avisaErro('ipc:255', _e); }
    return next;
  });
  /* Onboarding */
  h(INVOKE.ONBOARDING_DONE, () => {
    config.set('_onboarded', true);
    windows.showApp();
    if (!config.get('tutorialVisto', false)) setTimeout(() => windows.openTutorial(), 800);   // primeira execução: guia rápido
    return true;
  });
  /* Sites de ajuda (chaves de API, vozes): abre no navegador só páginas conhecidas (o renderer manda um apelido, nunca uma URL) */
  const LINKS_AJUDA = {
    'fish-chave': 'https://fish.audio/app/api-keys/',
    'fish-vozes': 'https://fish.audio/app/discovery/',
    eleven: 'https://elevenlabs.io/app/settings/api-keys',
    'eleven-vozes': 'https://elevenlabs.io/app/voice-library',
    gemini: 'https://aistudio.google.com/apikey',
    claude: 'https://console.anthropic.com/settings/keys',
    openrouter: 'https://openrouter.ai/settings/keys',
    ollama: 'https://ollama.com/download',
    groq: 'https://console.groq.com/keys',
    cerebras: 'https://cloud.cerebras.ai/',
    nvidia: 'https://build.nvidia.com/settings/api-keys',
    'discord-webhook': 'https://support.discord.com/hc/pt-br/articles/228383668'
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
    const a = String(alvo || '');
    if (a.startsWith('tentar:')) { try { windows.preencherBarra(a.slice(7)); } catch (e) { console.error('[ipc] tentar:', e.message); } return; }   // lições: põe o comando na barra
    if (a === 'aprender' || a.startsWith('aprender:')) { try { windows.openAprender(a.slice(9)); } catch (e) { console.error('[ipc] aprender:', e.message); } return; }
    const abre = {
      tutorial:  () => windows.openTutorial(),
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
  /* Canais diretos das janelas da v1 (aparência, mixer, modos, diário, folga, tarefas, atalho, vozes…): ipc/janelas-v1.js, registrados aqui */
  _registerJanelasV1(windows, { trocaAtalho: _trocaAtalho });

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
  _registerWindowsCompat(windows, { marcaVoz });
  console.log('[ipc-registry] All handlers registered.');
}

module.exports = { register, marcaVoz, ehPerguntaAberta, perguntar, atalhoDaBarra };
