'use strict';
/**
 * @module screen-comments
 * @description Periodic screen-comment feature for Du-Du v2.
 *
 * Replaces v1's espiaTela / espTick logic (src/main/11-comentarios-tela-saldo.js).
 *
 * Flow:
 *   1. Timer fires every [min..max] minutes (randomised interval).
 *   2. Check foreground window against sensitive patterns → abort if sensitive.
 *   3. Hide overlays briefly, capture screen, restore overlays.
 *   4. Send image to AI (vision model) with a flavour system prompt.
 *   5. Pass AI response to companion.say() for display + TTS.
 *
 * Public surface:
 *   init()       — start the periodic timer
 *   shutdown()   — clear timer
 *   trigger()    — manually trigger a screen comment (e.g. from command bar)
 *   setOn(bool)  — enable/disable without shutting down
 *   status()     — { on, next, ult }
 */

const config      = require('../config-store');
const state       = require('../state-store');
const queue       = require('../scheduler/task-queue');
const capture     = require('../capture/screen-capture');
const winDetect   = require('../capture/window-detect');
const aiRouter    = require('../ai/ai-router');
const { falar }   = require('../tts/falar');
const companion   = require('./companion');
const detector    = require('../game/game-detector');
const ml          = require('../ai/ml-brain');

/* ---- System prompt ---- */

const SYSTEM_PROMPT = `Você é Du-Du, assistente mascote animado de desktop.
Acabou de ver uma captura de tela do computador do usuário.
Faça um comentário curto, divertido e pessoal (1-2 frases) sobre o que está vendo.
Seja natural, como se você estivesse ali do lado. Nada de listas nem markdown.
Se a tela mostrar algo sensível ou privado (banco, senha, intimidade), diga apenas: "Ops, olhei sem querer!".
Responda SOMENTE com o comentário, sem prefixos.`;

/* Desenhando (Clip Studio, Krita, Photoshop…): prompt do Du-Du antigo para comentar a ARTE, sem repetir comentários. */
const PROMPT_ARTE = (ult) => 'Você é o Du-Du, um mascote amigo brincalhão, esperançoso e determinado que vive no canto da tela. ' +
  'A pessoa está desenhando e a arte é dela. Olhe o print e faça UM comentário curto (até 200 caracteres), em português, sobre o desenho: ' +
  'o que está tomando forma, as cores, o traço, a composição ou o progresso. Elogie algo específico e, no máximo, dê uma sugestão gentil e opcional. ' +
  'Sem emojis, sem crítica dura. Se aparecer algo pessoal fora da área de desenho (mensagens, dados), ignore-o; ' +
  'se o print não mostrar um desenho, responda exatamente: PULAR.' +
  (ult && ult.length ? ' Não repita estes comentários recentes nem a ideia deles: ' + ult.map((x) => '“' + x + '”').join(' | ') + '.' : '');

/* ---- Timing helpers ---- */

/** Returns a random integer between min and max (inclusive) */
function _randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function _nextMs() {
  const cfg = config.get('screenCapture', {});
  const minMin = cfg.intervalMinutes ? cfg.intervalMinutes.min : 30;
  const maxMin = cfg.intervalMinutes ? cfg.intervalMinutes.max : 60;
  return _randInt(minMin, maxMin) * 60_000;
}

/* ---- Internal state ---- */

let _timer = null;
let _busy  = false;

/* ---- Core logic ---- */

/* Nome do jogo em foco (detector) ou, se não houver, null: usado pelo cache visual e pela memória. */
function _jogoAtual(fgTitle) {
  try {
    const g = detector.current();
    if (g && g.name) return g.name;
  } catch (_) {}
  return null;
}

async function _doCapture(force, opts) {
  opts = opts || {};
  /* ocupado (ex.: um "comenta aí" manual rodando): reagenda em vez de sair calado — antes o ciclo
   * automático parava aqui e os comentários de tela nunca mais voltavam até reiniciar */
  if (_busy) { if (!opts.semAgenda && !force) _scheduleNext(); return; }
  if (!state.get('espiar.on', true) && !force) return;
  if (!force && (+state.get('pausa.telaAte', 0) || 0) > Date.now()) { _scheduleNext(); return; }   // F3: pausado por 1 h

  // 1. Check foreground window — falha FECHADA: sem título conhecido ou janela sensível = não captura
  //    (antes, se a detecção falhasse, o título vinha vazio e o print saía mesmo assim)
  const chk = await winDetect.podeCapturar({ timeoutMs: 5000 });
  const fgTitle = (chk.fg && chk.fg.title) || '';
  if (!chk.ok) {
    if (!opts.semAgenda) _scheduleNext();
    return;
  }
  let arte = opts.modo === 'arte';
  try { arte = arte || require('./modo-desenho').ehArte(chk.fg && chk.fg.processName, fgTitle); } catch (_) {}

  _busy = true;
  try {
    // 2. Capture screen — do monitor da janela em foco (C5), largura padronizada em 768–960 px (E2)
    const width  = Math.max(768, Math.min(960, +config.get('screenCapture.resolution', 960) || 960));
    const quality = config.get('screenCapture.jpegQuality', 70);
    const { b64 } = await capture.captureScreen({ width, quality, janela: chk.fg });

    // 2b. Filtro anti-print repetido (D1: roda sempre, com ou sem ML). Comentário livre NÃO reaproveita
    //     dicas antigas (usarDicas: false), para não repetir piadas.
    const jogo = _jogoAtual(fgTitle);
    const filtro = ml.shouldAnalyzeScreen(jogo || 'tela', b64, { usarDicas: false });
    if (!filtro.analisar && !force) {
      _busy = false; if (!opts.semAgenda) _scheduleNext(); return;   // 'tela-igual': cancela o envio duplicado
    }

    // 3. Call AI vision (com lembranças de partidas anteriores quando o ML está ligado)
    let sistema = arte ? PROMPT_ARTE(state.get('desenho.ult', [])) : SYSTEM_PROMPT;
    if (!arte && jogo && ml.isEnabled()) {
      try {
        const lembr = await ml.recallMemories(jogo, fgTitle || 'partida', 2);
        if (lembr.length) sistema += '\nLembranças de partidas anteriores deste jogo (use só se combinar com a tela, em tom de callback): ' +
          lembr.map((m) => m.texto || m.resumo).join(' | ') + '.';   // recallMemories já aplica as regras (sem repetir, derrota raramente)
      } catch (_) {}
    }
    const comment = await aiRouter.callVisionLight(
      sistema,
      arte ? 'Comente o desenho que está na tela.' : 'O que você está vendo na tela do usuário agora?',
      b64,
      { maxTokens: 150, origem: arte ? 'desenho' : 'tela' }
    );

    if (!comment || !comment.trim() || /^\W*PULAR\W*$/i.test(comment.trim())) { _busy = false; if (!opts.semAgenda) _scheduleNext(); return; }
    if (arte) {   // lembra os últimos comentários do desenho para não repetir
      const ua = state.get('desenho.ult', []);
      ua.unshift(comment.trim().slice(0, 200)); if (ua.length > 6) ua.length = 6;
      state.set('desenho.ult', ua); state.set('desenho.ultT', Date.now());
    }

    // 4. Record in state
    const ult = state.get('espiar.ult', []);
    ult.unshift({ t: Date.now(), txt: comment.trim().slice(0, 200) });
    if (ult.length > 4) ult.length = 4;
    state.set('espiar.ult', ult);

    // 5. Balão na hora + voz em paralelo (antes o áudio era gerado e descartado, e o balão esperava a síntese)
    falar(comment.trim(), 'animado', { ms: 8000, origem: arte ? 'desenho' : 'tela' });   // desenho: passa pelo "quieto enquanto desenho"

  } catch (err) {
    // Non-fatal — just skip this cycle
  } finally {
    _busy = false;
  }

  if (!opts.semAgenda) _scheduleNext();
}

function _scheduleNext() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
  const ms = _nextMs();
  state.set('espiar.next', Date.now() + ms);
  _timer = setTimeout(() => {
    /* Modo companheiro / jogo: o game-throttle pausa o task-queue (só 'high' e 'critical' rodam). Sem isto,
     * os comentários de tela nunca saíam com o companheiro ligado durante um jogo. */
    const emJogo = state.get('compOn', false) || detector.isActive();
    queue.enqueue('screen-comment', () => _doCapture(), { priority: emJogo ? 'high' : 'low', dedupe: true });
  }, ms);
}

/* ---- Public API ---- */

/** Start the periodic screen-comment timer. */
function init() {
  if (!state.get('espiar.on', true)) return;
  _scheduleNext();
}

/** Stop and clear all timers. */
function shutdown() {
  if (_timer) { clearTimeout(_timer); _timer = null; }
}

/**
 * Manually trigger a screen comment (bypasses cooldown).
 * @returns {Promise<void>}
 */
async function trigger(opts) {
  if (_timer) { clearTimeout(_timer); _timer = null; }
  await queue.enqueue('screen-comment-manual', () => _doCapture(true, opts), { priority: 'high', dedupe: false });
  _scheduleNext();
}

/** Comentário do desenho fora do ritmo normal (modo desenho, no horário de trabalho). Não mexe no timer. */
function comentarArte() {
  return queue.enqueue('screen-comment-arte', () => _doCapture(true, { modo: 'arte', semAgenda: true }), { priority: 'high', dedupe: true });
}
function ocupado() { return _busy; }

/**
 * Enable or disable screen comments.
 * @param {boolean} on
 */
function setOn(on) {
  state.set('espiar.on', !!on);
  if (on && !_timer) {
    _scheduleNext();
  } else if (!on && _timer) {
    clearTimeout(_timer);
    _timer = null;
  }
}

/**
 * @returns {{ on: boolean, next: number, ult: Array }}
 */
function status() {
  return {
    on:   state.get('espiar.on', true),
    next: state.get('espiar.next', 0),
    ult:  state.get('espiar.ult', [])
  };
}

module.exports = { init, shutdown, trigger, comentarArte, ocupado, setOn, status };
