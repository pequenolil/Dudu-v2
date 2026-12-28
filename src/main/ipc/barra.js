'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module ipc/barra
 * @description Chat da barra (CMD_RUN): a ordem dos comandos, a memória curta da conversa, o roteador ML, o
 * "Você quis dizer…?", os comandos de voz (marcaVoz) e as perguntas do Du-Du (perguntar).
 * Separado do ipc-registry.js em 22/12/2026 (etapa 2; mesmo código, só mudou de arquivo). O canal continua
 * registrado no mesmo ponto da sequência: o register() do ipc-registry chama _registerCmdRun(windows).
 */
const { ipcMain } = require('electron');
const { INVOKE } = require('../../preload/channels');

const state       = require('../state-store');
const autoUpdater = require('../utils/auto-updater');
const aiRouter    = require('../ai/ai-router');
const skillEngine    = require('../skills/skill-engine');
const skillGenerator = require('../skills/skill-generator');
const tourHealth     = require('../features/tour-health');
const v1CommandExecutor = require('../utils/v1-command-executor');
const { _statusGamer, _statusVoz, _avisaVoz, setWakeWord } = require('./diagnostico-voz');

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

/* universo-dudu.txt: uma fonte só (prompt-builder). Lá a busca usa paths.assetsRoot(), que no .exe empacotado
 * (app.isPackaged) é process.resourcesPath — antes esta cópia só olhava as pastas do projeto e falhava no instalado. */
function universoDudu() {
  try { return require('../ai/prompt-builder').universoDudu(); } catch (_) { return ''; }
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
      try { if (w && !w.isDestroyed() && w.webContents === ev.sender) return; } catch (_e) { _avisaErro('ipc-barra:93', _e); }
    }
  }
  // fila única de falas (sem esperar: a resposta aparece na hora e a voz vem em seguida, sem atropelar)
  require('../tts/fila-fala').falar(msg, { prioridade: 'resposta', balao: false, origem: 'resposta' });
}

/** Registra o CMD_RUN (o register() do ipc-registry chama aqui, no mesmo ponto da sequência de antes). */
function _registerCmdRun(windows) {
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
      } catch (_e) { _avisaErro('ipc-barra:125', _e); }
      // ---- Gatilhos ("quando eu abrir X, faça Y"): resolvidos aqui, antes de qualquer outra coisa (IA, ML, skills),
      //      para nada no caminho fingir que criou um gatilho sem criar ----
      {
        let G = null; try { G = require('../features/gatilhos'); } catch (e) { console.error('[gatilhos] carregar:', e && e.message); }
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
          require('../tts/falar').falar(m, h, { balao: false });   // só a voz; o texto vai para a barra abaixo
          _avisaVoz(m);
        };
        autoUpdater.atualizarComNarracao(dizer);   // segue em segundo plano (baixar pode demorar)
        return { msg: 'Verificando atualizações…', humor: 'animado', semUso: true };
      }

      // ---- Mural (mural; antes "Constela" e "Varal"): "varal", "mural", "abre o varal", "quadro de visão", "varal do projeto X" ----
      {
        const nm = String(t || '').trim().toLowerCase().replace(/[.!?,]+$/g, '');
        const mm = nm.match(/^(?:(?:abre|abrir|abra|mostra|mostrar) )?(?:o |meu |a |minha )?(?:mural|varal|constela|nebulosa)(?: (?:do|da|de) (?:projeto |lista )?(.+))?$/);   // "nebulosa": o nome do mural (27/12)
        const mv = /^(?:(?:abre|abrir|abra|mostra|mostrar) )?(?:o |meu )?quadro (?:de visão|de visao|do ano|de \d{4})$/.test(nm);
        if (mm || mv) {
          const M = require('../features/mural');
          let id = 'geral';
          if (mv) { const ano = (nm.match(/\d{4}/) || [])[0]; const d = new Date(); id = 'visao-' + (ano || (d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear())); }
          else if (mm[1]) {
            const l = require('../features/tarefas').listaPeloNome(mm[1]);
            if (!l) return { msg: 'Não achei o projeto “' + mm[1] + '”. Os projetos são as listas da janela Tarefas.', humor: 'confuso', semUso: true };
            id = 'p-' + l.id;
          }
          const r = M.abrir(id);
          return { msg: r.msg, humor: 'ok', semUso: true, semFala: true };
        }
      }
      // ---- Projetos pela barra (27/12): "o que falta no X", "anota no projeto X: …", "move … para fazendo", "o que vence hoje", "marco do X em 10/03: …" ----
      {
        const np = String(t || '').trim().replace(/[.!?]+$/g, '');
        const lo = np.toLowerCase();
        const TF = () => require('../features/tarefas');
        let m1;
        if ((m1 = lo.match(/^(?:o que )?falta (?:no|na|em|do|da) (?:projeto |lista )?(.+)$/))) { if (TF().listaPeloNome(m1[1])) { const r = TF().falta(m1[1]); return { msg: r.msg, humor: 'ok', semUso: true }; } }   // sem projeto com esse nome: segue (pode ser conversa)
        if ((m1 = np.match(/^anota(?:r)? no projeto (.+?)\s*:\s*(.+)$/i))) { const r = TF().anotaProjeto(m1[1], m1[2]); return { msg: r.msg, humor: r.ok ? 'feliz' : 'confuso', semUso: true }; }
        if ((m1 = lo.match(/^(?:move|mover|mova|passa|passar) (.+?) (?:para|pra|pro) (a fazer|fazendo|feito|feita|em andamento|conclu[ií]do|conclu[ií]da)$/))) { if (TF().acharTarefa(m1[1], false)) { const r = TF().moverTarefa(m1[1], m1[2].normalize('NFD').replace(/[\u0300-\u036f]/g, '')); return { msg: r.msg, humor: r.ok ? 'ok' : 'confuso', semUso: true }; } }
        if (/^(?:o que vence hoje|tarefas de hoje|hoje nas tarefas|resumo das tarefas|o que tenho (?:pra|para) hoje)$/.test(lo)) { const r = TF().textoHoje(); return { msg: r.texto || 'Nada vencendo hoje nem atrasado. 🎉', humor: 'ok', semUso: true }; }
        if ((m1 = np.match(/^marco (?:do|da|de) (.+?) (?:em|dia|no dia) (\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?:\s*[:-]\s*(.+))?$/i))) {
          const hj = new Date(), ano = m1[4] ? +m1[4] : hj.getFullYear() + ((+m1[3] - 1 < hj.getMonth()) ? 1 : 0);
          const d = ano + '-' + String(+m1[3]).padStart(2, '0') + '-' + String(+m1[2]).padStart(2, '0');
          const r = TF().marcoPeloNome(m1[1], d, m1[5] || 'Marco'); return { msg: r.msg, humor: r.ok ? 'feliz' : 'confuso', semUso: true };
        }
      }
      // ---- Bancada de Animação (Animatrix do amigo do Lucas): "abre a bancada", "gif ref", "pomodoro de animação" ----
      {
        const nb = String(t || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.!?,]+$/g, '');
        const QV = () => require('../features/quadros-video');
        if (/^(?:(?:abre|abrir|abra) )?(?:a |o )?(?:bancada(?: du ?du)?|eizou)$/.test(nb)) { setTimeout(() => { try { windows.openBancada(); } catch (e) { _avisaErro('ipc-barra:206', e); } }, 120); return { msg: 'Abrindo o Eizou.', humor: 'animado', semUso: true, semFala: true }; }   // a refeita (27/12)
        if (/^(?:(?:abre|abrir|abra) )?(?:a )?(?:bancada (?:de animacao|antiga|do amigo)|animatrix)$/.test(nb)) { const r = QV().abrirAnimatrixApp(); return { msg: r.ok ? 'Abrindo a Bancada Animação (a original).' : r.msg, humor: r.ok ? 'animado' : 'confuso', semUso: true }; }
        if (/^(?:(?:abre|abrir|abra) )?(?:o )?gif ?ref$/.test(nb)) { const r = QV().abrirAnimatrix([]); return { msg: r.msg, humor: r.ok ? 'animado' : 'confuso', semUso: true }; }
        if (/^(?:pomodoro|foco) de animacao$|^(?:vou |quero )?animar$/.test(nb)) {
          setTimeout(() => { try { windows.openBancada(); } catch (e) { _avisaErro('ipc-barra:210', e); } }, 120); const r = { ok: true };
          try { require('../features/pomodoro').start({}); } catch (e) { _avisaErro('ipc-barra:211', e); }
          return { msg: (r.ok ? 'Abri o Eizou e ' : '') + 'comecei um foco. Bom desenho! 🎬', humor: 'animado', semUso: true };
        }
      }
      // ---- Guarda-roupa do Du-Du 3D (27/12): "guarda-roupa", "roupa do dudu", "trocar a roupa" ----
      {
        const ng = String(t || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.!?,]+$/g, '');
        if (/^(?:(?:abre|abrir|abra) )?(?:o )?guarda[- ]?roupas?(?: do du ?du)?$|^(?:troca|trocar|muda|mudar) (?:a )?roupa(?: do du ?du)?$|^roupas? do du ?du$/.test(ng)) { setTimeout(() => { try { windows.openGuardaRoupa(); } catch (e) { _avisaErro('ipc-barra:218', e); } }, 120); return { msg: 'Abrindo o guarda-roupa.', humor: 'feliz', semUso: true, semFala: true }; }
      }
      // ---- Gravar a tela → GIF no Eizou (28/12): "gravar tela", "gravar 10 segundos", "print de vídeo" ----
      {
        const ng = String(t || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const mg = /^(?:gravar?|grava) (?:a |um pedaco da )?tela(?: (\d+) ?s(?:egundos?)?)?$|^gravar? (\d+) ?s(?:egundos?)?(?: da tela)?$|^print de video$/.exec(ng);
        if (mg) { const seg = +(mg[1] || mg[2] || 5); windows.gravarTelaParaEizou([3, 5, 10].includes(seg) ? seg : 5); return { msg: 'Escolha o pedaço da tela para gravar.', humor: 'feliz', semUso: true, semFala: true }; }
      }
      // ---- Réguas por cima da tela (28/12): "réguas", "ajustar réguas", "esconder réguas" ----
      {
        const nr = String(t || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.!?,]+$/g, '');
        if (/^(?:(?:mostra|mostrar|abre|abrir|liga|ligar) )?(?:as )?reguas(?: por cima)?$|^(?:ajusta|ajustar|editar|edita|mexer nas?) (?:as )?reguas$|^(?:esconde|esconder|desliga|desligar|tira|tirar) (?:as )?reguas$/.test(nr)) {
          const R = require('../features/reguas');
          const r = /^(?:ajusta|ajustar|editar|edita|mexer)/.test(nr) ? R.editar(true) : /^(?:esconde|esconder|desliga|desligar|tira|tirar)/.test(nr) ? R.mostrar(false) : R.mostrar(true);
          return { msg: r.editando ? 'Ajustando as réguas: arraste no painel e na tela. Esc termina.' : (r.msg || 'Pronto.'), humor: 'feliz', semUso: true, semFala: true };
        }
      }
      // ---- Sons dos programas (27/12): "mutar sons dos programas", "desmutar sons", "som de maquina de escrever" ----
      {
        const ns = String(t || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.!?,]+$/g, '');
        const PAC = { 'maquina de escrever': 'maquina', 'teclado mecanico': 'mecanico', mecanico: 'mecanico', madeira: 'madeira', bolha: 'bolha', '8-bit': 'chip', '8 bit': 'chip', papel: 'papel', suave: 'suave', automatico: 'auto' };
        let mSom = /^(mutar|mute|silenciar|desligar) (?:os )?sons(?: dos programas)?$/.test(ns) ? { mudo: true }
          : /^(desmutar|unmute|ligar) (?:os )?sons(?: dos programas)?$/.test(ns) ? { mudo: false } : null;
        const mp = !mSom && ns.match(/^(?:sons?|efeitos?)(?: dos programas)? (?:de |do |da )?(maquina de escrever|teclado mecanico|mecanico|madeira|bolha|8-bit|8 bit|papel|suave|automatico)$/);
        if (mp) mSom = { pacote: PAC[mp[1]], mudo: false };
        if (mSom) {
          try {
            const cs = require('../config-store'); const c = Object.assign({}, cs.get('sons.ui', {}) || {}, mSom); cs.set('sons.ui', c);
            return { msg: mSom.mudo === true ? 'Sons dos programas no mudo.' : mSom.pacote ? 'Sons dos programas: ' + mp[1] + '.' : 'Sons dos programas ligados.', humor: 'feliz', semUso: true };
          } catch (e) { _avisaErro('ipc-barra:247', e); return { msg: 'Não consegui mudar os sons.', humor: 'triste', semUso: true }; }
        }
      }
      // ---- Obsidian (27/12): "manda pro obsidian", "sincroniza com o obsidian" ----
      {
        const ng = String(t || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.!?,]+$/g, '');
        if (/^(?:traz|trazer|puxa|puxar|importa|importar|pega|pegar)(?: (?:tudo|as mudancas|as tarefas|o diario))? (?:do|da) obsidian$/.test(ng)) {
          try { const obs = require('../features/obsidian'); if (!obs.vault()) return { msg: 'Escolha o seu vault em Configurações → Obsidian primeiro.', humor: 'pensando', semUso: true }; return { msg: obs.puxar().msg, humor: 'feliz', semUso: true }; }
          catch (e) { _avisaErro('ipc-barra:255', e); return { msg: 'Não consegui trazer do Obsidian.', humor: 'triste', semUso: true }; }
        }
        if (/^(?:manda|mandar|envia|enviar|exporta|exportar|sincroniza|sincronizar|salva|salvar)(?: (?:tudo|a nebulosa|o diario|as tarefas))? (?:pro|para o|pra o|no|com o) obsidian$|^obsidian$/.test(ng)) {
          try {
            const obs = require('../features/obsidian');
            if (!obs.vault()) return { msg: 'Escolha o seu vault em Configurações → Obsidian primeiro.', humor: 'pensando', semUso: true };
            const r = obs.mandar(); return { msg: r.msg, humor: r.ok ? 'feliz' : 'triste', semUso: true };
          } catch (e) { _avisaErro('ipc-barra:262', e); return { msg: 'Não consegui mandar para o Obsidian.', humor: 'triste', semUso: true }; }
        }
      }
      // ---- Editor da barra (27/12): "editor da barra", "abre o editor da barra", "montar a barra" ----
      {
        const ne = String(t || '').trim().toLowerCase().replace(/[.!?,]+$/g, '');
        if (/^(?:(?:abre|abrir|abra|mostra) )?(?:o )?editor da barra$|^(?:montar|personalizar|editar) (?:a )?(?:minha )?barra$/.test(ne)) { setTimeout(() => { try { windows.openEditorBarra(); } catch (e) { _avisaErro('ipc-barra:268', e); } }, 120); return { msg: 'Abrindo o Editor da barra.', humor: 'animado', semUso: true, semFala: true }; }
        const mu = ne.match(/^(?:usa|usar|use|troca para|trocar para|muda para) (?:o )?(?:meu )?estilo (.+)$/);
        if (mu) { const r = require('../features/editor-barra').usar(mu[1]); if (r.ok) { try { require('../utils/bar-look'); windows.broadcast('cmd:theme', require('../utils/bar-look').buildLook()); windows.pushTemaMenus && windows.pushTemaMenus(); } catch (e) { _avisaErro('ipc-barra:270', e); } } return { msg: r.msg, humor: r.ok ? 'feliz' : 'confuso', semUso: true }; }
      }
      // ---- tela Ícones (28/12): "ícones", "trocar ícones", "abre os ícones" ----
      {
        const ni = String(t || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.!?,]+$/g, '');
        if (/^(?:(?:abre|abrir|abra|mostra) )?(?:os )?icones$|^(?:trocar|mudar|personalizar) (?:os )?icones$/.test(ni)) { setTimeout(() => { try { windows.openIcones(); } catch (e) { _avisaErro('ipc-barra:275', e); } }, 120); return { msg: 'Abrindo a tela de ícones.', humor: 'animado', semUso: true }; }
      }
      // ---- Roda de programas: "roda", "abre a roda", "roda de programas" ----
      {
        const nr = String(t || '').trim().toLowerCase().replace(/[.!?,]+$/g, '');
        if (/^(?:(?:abre|abrir|abra|mostra|mostrar) )?(?:a )?roda(?: de programas)?$/.test(nr)) {
          setTimeout(() => { try { windows.openRoda(); } catch (e) { _avisaErro('ipc-barra:281', e); } }, 120);   // depois da barra sumir
          return { msg: 'Roda aberta (atalho: ' + require('../features/roda').atalho() + ').', humor: 'ok', semUso: true, semFala: true };
        }
      }
      // ---- Diagnóstico: "status gamer" / "status voz" ----
      {
        const ns = String(t || '').trim().toLowerCase().replace(/[.!?,]+$/g, '');
        if (/^status (?:do )?(?:modo )?gamer$/.test(ns)) return { msg: await _statusGamer(), humor: 'ok', semUso: true };
        if (/^(?:status (?:do |de )?(?:pc|computador|hardware|desempenho)|meu (?:pc|computador|hardware)|desempenho|hardware|modo economia|teto de ram)$/.test(ns)) return { msg: require('../features/hardware').texto(), humor: 'ok', semUso: true, semFala: true };   // o que o Du-Du achou do PC e o teto de RAM
        if (/^(?:status|diagn[oó]stico|como (?:est[aá]|t[aá]) a) (?:da |de |do )?(?:voz|whisper|microfone|fish(?: audio)?)(?: do du-?du)?$|^voz status$/.test(ns)) return { msg: _statusVoz(), humor: 'ok', semUso: true };
        { /* "tênis", "partida de tênis", "jogar tênis", "parar o tênis": dois Du-Dus jogando (features/tenis.js) */
          if (/^(?:(?:jogar|joga|come[cç]a|comecar|iniciar|inicia|bora|quero|abre|abrir) )?(?:(?:uma )?partida de )?t[eê]nis$/.test(ns)) return Object.assign({ humor: 'animado', semUso: true, semFala: true }, require('../features/tenis').iniciar());
          if (/^(?:parar|para|pare|acabar|acaba|terminar|termina|fim d[oa]|fechar|fecha) (?:o |a )?(?:t[eê]nis|partida(?: de t[eê]nis)?)$/.test(ns)) return Object.assign({ humor: 'ok', semUso: true, semFala: true }, require('../features/tenis').parar());
        }
        { /* "não sugerir relatórios" / "sugerir relatórios" (features/vigia-problemas.js) */
          const rv = require('../features/vigia-problemas').comando(ns);
          if (rv) return Object.assign({ humor: 'ok', semUso: true, semFala: true }, rv);
        }
        { /* "calendário", "próximas datas": datas especiais em que o Du-Du fala algo (features/calendario.js) */
          const rc = require('../features/calendario').comando(ns);
          if (rc) return Object.assign({ humor: 'feliz', semUso: true, semFala: true }, rc);
        }
        { /* "vôlei", "partida de vôlei", "vôlei de praia", "parar o vôlei": dupla contra dupla (features/volei.js) */
          const mv = /^(?:(?:jogar|joga|come[cç]a|comecar|iniciar|inicia|bora|quero|abre|abrir) )?(?:(?:uma )?partida de )?v[oô]lei(?:bol)?( de praia)?$/.exec(ns);
          if (mv) return Object.assign({ humor: 'animado', semUso: true, semFala: true }, require('../features/volei').iniciar({ praia: !!mv[1] }));
          if (/^(?:parar|para|pare|acabar|acaba|terminar|termina|fim d[oa]|fechar|fecha) (?:o |a )?(?:v[oô]lei(?:bol)?|partida de v[oô]lei)$/.test(ns)) return Object.assign({ humor: 'ok', semUso: true, semFala: true }, require('../features/volei').parar());
        }
        { /* "dado", "d20", "rola um dado", "guarda o dado": D20 solto na tela, já rolando (features/dado.js) */
          const md = /^(?:(rola|rolar|role|joga|jogar|lan[cç]a|lan[cç]ar|abre|abrir|mostra|quero|me d[aá]|guardar|guarda|fechar|fecha|tirar|tira|esconder|esconde) (?:o |um |uma )?)?(?:dado|d ?20|dado de 20(?: lados)?)$/.exec(ns);
          if (md) { const D = require('../features/dado'); return Object.assign({ humor: 'animado', semUso: true, semFala: true }, /^(guard|fech|tir|escond)/.test(md[1] || '') ? D.fechar() : D.rolar()); }
        }
        { /* "bola", "bolinha", "bolinha de tênis", "guarda a bola": bolinha anti-estresse solta na tela (features/bola.js) */
          const mb = /^(?:(abrir|abre|mostra|mostrar|joga|quero|me d[aá]|cad[eê]|pega|guardar|guarda|fechar|fecha|tirar|tira|esconder|esconde) (?:a |uma )?)?(?:bola|bolinha)(?: de t[eê]nis)?(?: anti ?-?(?:estresse|stress|ansiedade))?$/.exec(ns);
          if (mb) { const B = require('../features/bola'); return Object.assign({ humor: 'animado', semUso: true, semFala: true }, /^(guard|fech|tir|escond)/.test(mb[1] || '') ? B.fechar() : B.alterna()); }
        }
        if (/^status (?:da |de |dos )?(?:busca|arquivos|busca de arquivos)$/.test(ns)) return { msg: require('../features/busca-arquivos').textoEstado(), humor: 'ok', semUso: true };
        if (/^(?:quantos arquivos(?: (?:tem|h[aá]|eu tenho))?(?: (?:no|nesse|neste|no meu) (?:pc|computador))?|contar arquivos|conta os arquivos|status (?:da )?marca[cç][aã]o)$/.test(ns)) return Object.assign({ humor: 'ok', semUso: true }, await require('../features/busca-arquivos').contagem());
        { /* "cala a boca" / "fica quieto" / "pode falar": o mesmo mudo do botão da barra */
          const mc = ns === 'silencio' ? null : require('../utils/extras').parseCalar(t);   // "silêncio" sozinho continua parando os sons
          if (mc) return Object.assign({ humor: 'ok', semUso: true, semFala: true }, require('../features/mudo').set(mc.on));
        }
        { /* "marcar pastas e programas", "marcar tudo até 2 dólares", "parar marcação" (IA paga do OpenRouter, com teto) */
          const mm = /^(?:marcar|marca|marque) (?:as |os )?(tudo|pastas e programas|programas e pastas|pastas|programas)(?: com (?:a )?ia)?(?: at[eé] (?:us\$ ?)?(\d+(?:[.,]\d+)?)(?: d[oó]lar(?:es)?)?)?$/.exec(ns);
          if (mm) { const oq = /^(?:tudo|pastas e|programas e)/.test(mm[1]) ? 'tudo' : mm[1]; return Object.assign({ humor: 'animado', semUso: true }, await require('../features/busca-arquivos').marcar(oq, mm[2] ? parseFloat(mm[2].replace(',', '.')) : 0)); }
          if (/^(?:parar|pare|para) (?:a )?marca[cç][aã]o$/.test(ns)) return Object.assign({ humor: 'ok', semUso: true }, require('../features/busca-arquivos').pararMarcacao());
        }
        if (/^(?:refazer|refaz|atualizar|atualiza)(?: a)? (?:lista|[ií]ndice) (?:de|dos) arquivos$/.test(ns)) return Object.assign({ humor: 'ok', semUso: true }, require('../features/busca-arquivos').revarrer());
      }

      // ---- Achar arquivos no PC ("acha teste.mp4", "cadê o psd do personagem", "abre o arquivo contrato.pdf") ----
      {
        let ra = null;
        try { ra = await require('../features/busca-arquivos').comando(t); } catch (e) { console.error('[arquivos] comando:', e && e.message); }
        if (ra) { console.log('[arquivos] "' + String(t).slice(0, 60) + '" → ' + ((ra.arquivos && ra.arquivos.length) || 0) + ' resultado(s)'); return Object.assign({ semUso: true }, ra); }
      }

      // ---- "bom dia" / "boa tarde" / "boa noite": responde com hora, data, mês e estação ----
      if (require('../utils/extras').parseSaudacao(t)) {
        return { msg: require('../windows').saudacaoTexto(new Date()), humor: new Date().getHours() < 5 ? 'sono' : 'feliz', semUso: true };
      }

      // ---- Lições passo a passo ("aprender", "tutoriais", "aprender busca", "como usar a galeria") ----
      {
        const ma = /^\/?(?:aprender|tutoriais|li[cç][oõ]es|me ensina(?: a usar)?|como usar(?: o du ?-?du)?|ensina(?: a usar)?)(?: (?:a |o |sobre )?(busca|buscar|achar arquivos|arquivos|marcar|marca[cç][aã]o|programas|pastas|arrastar|galeria|explorar|quieto|mudo|voz))?$/.exec(String(t || '').trim().toLowerCase().replace(/[.!?]+$/, ''));
        if (ma) {
          const L = { busca: 'busca', buscar: 'busca', 'achar arquivos': 'busca', arquivos: 'busca', marcar: 'marcar', 'marcação': 'marcar', marcacao: 'marcar', programas: 'marcar', pastas: 'marcar', arrastar: 'arrastar', galeria: 'galeria', explorar: 'galeria', quieto: 'quieto', mudo: 'quieto', voz: 'quieto' }[ma[1] || ''] || '';
          windows.openAprender(L);
          return { msg: 'Abrindo as lições…', humor: 'feliz', semUso: true };
        }
      }

      // ---- "como faço X?" / "ajuda com X" / "aprender X": acha o comando na lista de funções e abre a lição dele ----
      {
        const tx = String(t || '').trim().replace(/[?!.]+$/, '');
        const mc = /^(?:como (?:(?:e|é) que )?(?:eu )?(?:fa[cç]o|faz|fazer|uso|usar|ligo|ligar|desligo|desligar|mudo|mudar|troco|trocar|abro|abrir|crio|criar|coloco|colocar|ponho|vejo|ver|deixo|deixar|salvo|salvar|acho|achar|tiro|tirar|escrevo|escrever|marco|marcar|toco|tocar)|ajuda (?:com|para|pra|sobre|no|na|de)|me ensina a|aprender (?:a |sobre |o |os )?)\s+(.+)$/i.exec(tx);
        if (mc && !/^aprender comando/i.test(tx)) {
          const r = require('../features/ajuda-comandos').buscar(tx);
          if (r && r.pontos >= 2.5) {
            windows.openAprender(r.licao + ':' + r.passo);
            return { msg: 'É assim: “' + r.comando + '” (' + r.desc + '). Abri a lição de ' + r.grupo + ' nesse passo.', humor: 'feliz', semUso: true };
          }
        }
      }

      // ---- Quadros de vídeo: "quadros <link>", "desmontar vídeo <link>", "frames" (abre a janela; o link já vai junto) ----
      {
        const mq = /^(?:quadros(?: d[oe] v[ií]deo)?|frames|desmontar(?: o)? v[ií]deo|separar(?: os)? quadros(?: d[oe])?(?: v[ií]deo)?|v[ií]deo em quadros)(?:\s+(https?:\/\/\S+))?$/i.exec(String(t || '').trim());
        if (mq) {
          windows.openQuadros(mq[1] || '');
          return { msg: mq[1] ? 'Abrindo os quadros: escolha como separar e clique em Separar.' : 'Abrindo os quadros de vídeo: cole um link ou escolha um vídeo do PC.', humor: 'feliz', semUso: true };
        }
      }

      // ---- Guia rápido ("tutorial" / "guia rápido") ----
      if (/^\/?(?:tutorial|guia(?: rapido| rápido)?|abrir (?:o )?(?:tutorial|guia(?: rapido| rápido)?))$/.test(String(t || '').trim().toLowerCase())) {
        windows.openTutorial();
        return { msg: 'Abrindo o guia rápido…', humor: 'feliz' };
      }

      const _ml = (() => { try { return require('../ai/ml-brain'); } catch (_) { return null; } })();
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

      // ---- Só o nome na barra, sem "acha" ("rei17", "orçamento 2024"): se tem arquivo com esse NOME, mostra ----
      //      (atalhos e skills têm prioridade; sem arquivo com esse nome, segue para a conversa normal)
      {
        let _ehAtalho = false;
        try { _ehAtalho = !!skillEngine.findByTrigger(t) || !!v1CommandExecutor.atalhoRapido(t); } catch (_e) { _avisaErro('ipc-barra:414', _e); }
        if (!_ehAtalho) {   // "abre o programa de gravar tela" (também por voz)
          let rp = null;
          try { rp = await require('../features/busca-arquivos').comandoPrograma(t); } catch (e) { console.error('[arquivos] programa:', e && e.message); }
          if (rp) { if (rp.msg && !rp.arquivos) await _falaResp(rp, windows, _event); return Object.assign({ semUso: true }, rp); }
        }
        if (!_ehAtalho && !deVoz) {
          /* só o nome = ABRIR (pedido do Lucas): programa com esse nome abre direto; site/app vira "abrir <nome>" para a IA.
           * Os arquivos com esse nome continuam na lista enquanto digita. Sem IA: mostra os arquivos como antes. */
          let ns = null;
          try { ns = await require('../features/busca-arquivos').nomeSolto(t); } catch (e) { console.error('[arquivos] livre:', e && e.message); }
          if (ns && ns.programa) {
            const ab = await require('../features/busca-arquivos').abrir(ns.programa.caminho, 'abrir');
            console.log('[arquivos] nome solto "' + String(t).slice(0, 60) + '" → abriu ' + ns.programa.nome);
            return Object.assign({ humor: ab && ab.ok ? 'ok' : 'erro', semUso: true }, ab);
          }
          if (ns) {
            let comIA = false; try { comIA = require('../ai/cerebro').disponivel(); } catch (_e) { _avisaErro('ipc-barra:431', _e); }
            if (!comIA) { console.log('[arquivos] livre "' + String(t).slice(0, 60) + '" → ' + ns.lista.arquivos.length); return Object.assign({ semUso: true }, ns.lista); }
            console.log('[arquivos] nome solto "' + String(t).slice(0, 60) + '" → abrir');
            t = 'abrir ' + String(t).trim();
          }
        }
      }

      // ---- Cérebro: a IA entende o pedido pelo contexto e age pelas ferramentas (ai/cerebro.js) ----
      //      Atalhos exatos ("notas", "mixer", "volume 30", contas...) e skills do usuário continuam instantâneos.
      //      Sem IA na nuvem / sem crédito / cota acabada: devolve null e segue pelo caminho antigo logo abaixo.
      {
        const cer = (() => { try { return require('../ai/cerebro'); } catch (e) { console.error('[cerebro] carregar:', e && e.message); return null; } })();
        const nei = cer && cer.naoEraIsso(t);
        if (nei) { await _falaResp(nei, windows, _event); return nei; }
        let _ehSkill = false; try { _ehSkill = !!skillEngine.findByTrigger(t); } catch (_e) { _avisaErro('ipc-barra:446', _e); }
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
          const L = require('../features/game-launcher');
          const app = L.findVoz(t);
          if (app) {
            const r = (await L.run(app)) || { msg: 'Abrindo ' + app.nome + '…' };
            try { require('../features/diary').autoLog('app', 'Abriu ' + app.nome); } catch (_e) { _avisaErro('ipc-barra:475', _e); }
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
        try { av = await _ml.avaliaIntent(t); } catch (_e) { _avisaErro('ipc-barra:490', _e); }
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
      if (!hist.length && _ml) { try { msg = (await _ml.cacheBusca(pergunta)) || ''; } catch (_e) { _avisaErro('ipc-barra:546', _e); } }
      if (!msg) {
        let reply;
        try {
          reply = await aiRouter.callText(DUDU_SYSTEM, [...hist, { role: 'user', content: pergunta }], { maxTokens: 300 });
        } catch (e) {
          // F5: nenhuma IA configurada -> aviso claro + atalho para as Configurações
          if (!aiRouter.hasCloudProvider()) {
            try { windows.openSettings(); } catch (_e) { _avisaErro('ipc-barra:554', _e); }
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
}

/** O Du-Du pergunta algo que se responde com "sim"/"não" na barra (ex.: "Acabou o horário de X. Marco como feita?").
 *  "sim" roda o comando cmd; vale por ttl ms (padrão 15 min). */
function perguntar({ cmd, ttl = 15 * 60_000, nao = '' } = {}) {
  if (!cmd) return;
  _duvida = { frase: '', cmd: String(cmd), t: Date.now(), ttl: Math.max(10_000, Math.min(60 * 60_000, +ttl || 0)), nao: String(nao || '') };
}

module.exports = { _registerCmdRun, marcaVoz, ehPerguntaAberta, perguntar };
