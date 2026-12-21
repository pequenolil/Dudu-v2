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


/* ---- Universo Du-Du (personality file, re-read on change) ---- */

/**
 * Troca o atalho global da barra. register() devolve false quando outro programa já usa a combinação:
 * nesse caso volta o atalho anterior e devolve { error } (o atalho.html já mostra esse texto).
 * Só mexe no atalho da barra: o unregisterAll() antigo derrubava junto o atalho das notas.
 */
/* Atalho da barra. Com o "modo inglês" ligado e uma frase selecionada em outro programa, ele corrige a frase no
 * lugar (features/texto.js); sem seleção, ou com a barra já aberta, só abre/fecha a barra como sempre. */
function atalhoDaBarra(windows) {
  let T = null; try { T = require('./features/texto'); } catch (_e) { _avisaErro('ipc:52', _e); }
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
    try { globalShortcut.register(anterior, () => atalhoDaBarra(windows)); } catch (_e) { _avisaErro('ipc:66', _e); }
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
      try { if (w && !w.isDestroyed() && w.webContents === ev.sender) return; } catch (_e) { _avisaErro('ipc:175', _e); }
    }
  }
  // fila única de falas (sem esperar: a resposta aparece na hora e a voz vem em seguida, sem atropelar)
  require('./tts/fila-fala').falar(msg, { prioridade: 'resposta', balao: false, origem: 'resposta' });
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
  try { ipcMain.removeHandler('voz:falar'); } catch (_) {}
  ipcMain.handle('voz:falar', async (_event, t, o) => {
    o = o || {};
    /* barra escondida durante o jogo (comando de voz/F1): a resposta aparece no balão do companheiro */
    let balao = o.balao === true;
    try {
      const c = windows.getCommand();
      if (!balao && c && !c.isDestroyed() && _event.sender === c.webContents && !c.isVisible() && require('./game/game-overlay').isGameMode()) balao = true;
    } catch (_e) { _avisaErro('ipc:239', _e); }
    return require('./tts/fila-fala').falar(String(t || ''), { prioridade: o.prioridade || 'resposta', balao, humor: o.humor, origem: o.origem || 'janela' });
  });
  ipcMain.removeAllListeners('tts:fim');
  ipcMain.on('tts:fim', (_event, id, erro) => { try { require('./tts/fila-fala').terminou(id, !!erro); } catch (_e) { _avisaErro('ipc:243', _e); } });
  h(INVOKE.ELEVEN_VOZES,    async ()     => cloud.elevenVoices());
  h(INVOKE.ELEVEN_CHAVE,    async (k)    => { config.set('tts.eleven.key', k); try { tts.resetAvisos(); } catch (_e) { _avisaErro('ipc:245', _e); } return true; });
  h(INVOKE.FISH_CHAVE,      async (k)    => { config.set('tts.fish.key',   k); try { tts.resetAvisos(); } catch (_e) { _avisaErro('ipc:246', _e); } return true; });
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
      } catch (_e) { _avisaErro('ipc:274', _e); }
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
        let _ehSkill = false; try { _ehSkill = !!skillEngine.findByTrigger(t); } catch (_e) { _avisaErro('ipc:372', _e); }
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
            try { require('./features/diary').autoLog('app', 'Abriu ' + app.nome); } catch (_e) { _avisaErro('ipc:401', _e); }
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
        try { av = await _ml.avaliaIntent(t); } catch (_e) { _avisaErro('ipc:416', _e); }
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
      if (!hist.length && _ml) { try { msg = (await _ml.cacheBusca(pergunta)) || ''; } catch (_e) { _avisaErro('ipc:472', _e); } }
      if (!msg) {
        let reply;
        try {
          reply = await aiRouter.callText(DUDU_SYSTEM, [...hist, { role: 'user', content: pergunta }], { maxTokens: 300 });
        } catch (e) {
          // F5: nenhuma IA configurada -> aviso claro + atalho para as Configurações
          if (!aiRouter.hasCloudProvider()) {
            try { windows.openSettings(); } catch (_e) { _avisaErro('ipc:480', _e); }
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
    try { const nw = windows.getNotes(); if (nw && !nw.isDestroyed()) nw.setAlwaysOnTop(next, 'screen-saver'); } catch (_e) { _avisaErro('ipc:544', _e); }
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
    try { windows.pushNoteTheme(); } catch (_e) { _avisaErro('ipc:677', _e); }   // Lembretes herda o tema se "nota" estiver marcado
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
    try { windows.broadcast('cmd:theme', require('./utils/bar-look').buildLook(state.get('barEstilo', undefined))); } catch (_e) { _avisaErro('ipc:745', _e); }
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
  ipcMain.handle('eleven:chave', (_e, k) => { config.set('tts.eleven.key', k); try { tts.resetAvisos(); } catch (_e) { _avisaErro('ipc:863', _e); } return true; });

  try { ipcMain.removeHandler('fish:chave'); } catch (_) {}
  ipcMain.handle('fish:chave', (_e, k) => { config.set('tts.fish.key', k); try { tts.resetAvisos(); } catch (_e) { _avisaErro('ipc:866', _e); } return true; });   // config.set já tira espaços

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

/** O Du-Du pergunta algo que se responde com "sim"/"não" na barra (ex.: "Acabou o horário de X. Marco como feita?").
 *  "sim" roda o comando cmd; vale por ttl ms (padrão 15 min). */
function perguntar({ cmd, ttl = 15 * 60_000, nao = '' } = {}) {
  if (!cmd) return;
  _duvida = { frase: '', cmd: String(cmd), t: Date.now(), ttl: Math.max(10_000, Math.min(60 * 60_000, +ttl || 0)), nao: String(nao || '') };
}

module.exports = { register, marcaVoz, ehPerguntaAberta, perguntar, atalhoDaBarra };
