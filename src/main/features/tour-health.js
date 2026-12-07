'use strict';
/**
 * @module tour-health
 * @description Tour + Health-Check command for Du-Du v2.
 *
 * Triggered when the user types "tour" or "/tour" in the command bar.
 * Runs active checks against each subsystem in parallel and returns a
 * formatted status report plus a quick-start command guide.
 *
 * Checks performed:
 *   1. IA (ai-router)          — real ping via callText
 *   2. Voz / TTS (tts-manager) — synthesises a short welcome phrase
 *   3. Mídia (spotify-bridge)  — reads current player state
 *   4. Skills & Módulos        — counts loaded skills + mixer catalogue
 */

const aiRouter    = require('../ai/ai-router');
const tts         = require('../tts/tts-manager');
const spotify     = require('./spotify-bridge');
const mixer       = require('./sound-mixer');
const skillEngine = require('../skills/skill-engine');

/* ---- formatting helpers ---- */

function _icon(status) {
  if (status === 'ok')   return '✅';
  if (status === 'warn') return '⚠️ ';
  return '❌';
}

function _row(label, status, detail) {
  return `${_icon(status)} ${label}${detail ? ' — ' + detail : ''}`;
}

/* ---- individual subsystem checks ---- */

async function _checkAI() {
  try {
    const prov = aiRouter.currentProvider();
    const reply = await Promise.race([
      aiRouter.callText(
        'Responda apenas com a palavra "pong".',
        [{ role: 'user', content: 'ping' }]
      ),
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error('timeout após 10 s')), 10000))
    ]);
    const responded = typeof reply === 'string' && reply.trim().length > 0;
    return { status: responded ? 'ok' : 'warn', detail: `${prov} respondeu` };
  } catch (e) {
    return {
      status: 'error',
      detail: `IA indisponível: ${String(e.message || e).slice(0, 70)}`
    };
  }
}

async function _checkTTS() {
  try {
    const prov = tts.currentProvider();
    if (prov === 'off') {
      return { status: 'warn', detail: 'Nenhum provedor de voz configurado' };
    }
    await Promise.race([
      tts.speak('Olá! Bem-vindo ao tour do Du-Du.', 'pt'),
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error('timeout após 12 s')), 12000))
    ]);
    return { status: 'ok', detail: `${prov} sintetizou com sucesso` };
  } catch (e) {
    return {
      status: 'error',
      detail: `TTS falhou: ${String(e.message || e).slice(0, 70)}`
    };
  }
}

async function _checkMedia() {
  try {
    // spotify.getState() agora é assíncrono e devolve st: needid|login|idle|ok|erro (spotify.html)
    const st = await spotify.getState();
    if (st.st === 'needid') {
      return { status: 'warn', detail: 'Spotify sem Client ID (configure no mini player)' };
    }
    if (st.st === 'login') {
      return { status: 'warn', detail: 'Spotify não conectado (entre pelo mini player)' };
    }
    if (st.st === 'idle') {
      return { status: 'warn', detail: 'Spotify conectado, sem dispositivo ativo' };
    }
    if (st.st === 'erro') {
      return { status: 'warn', detail: st.msg || 'Erro ao consultar o Spotify' };
    }
    const info = st.playing
      ? `▶ ${st.title || '?'}${st.artist ? ' — ' + st.artist : ''} (Spotify)`
      : `⏸ ${st.title || 'pausado'} (Spotify)`;
    return { status: 'ok', detail: info };
  } catch (e) {
    return {
      status: 'error',
      detail: `Erro ao verificar mídia: ${String(e.message || e).slice(0, 70)}`
    };
  }
}

function _checkSkills() {
  try {
    const list    = skillEngine.list();
    const count   = list.length;
    const mixSt   = mixer.getState();
    const mixSons = Array.isArray(mixSt.sons) ? mixSt.sons.length : 0;
    const detail  =
      `${count} skill(s) carregada(s); Mixer com ${mixSons} som(ns) disponível(eis)`;
    return { status: count > 0 ? 'ok' : 'warn', detail };
  } catch (e) {
    return {
      status: 'error',
      detail: `Erro nos módulos: ${String(e.message || e).slice(0, 70)}`
    };
  }
}

/* ---- quick-start guide ---- */

const GUIDE = [
  '📋 Comandos que você pode testar agora:',
  '  • (qualquer texto)  — conversa livre com o Du-Du',
  '  • criar skill       — cria uma nova skill personalizada',
  '  • abrir diário      — abre o diário pessoal',
  '  • mixer             — abre o mixer de sons ambiente',
  '  • pomodoro / foco   — inicia um ciclo de foco',
  '  • configurações     — abre as configurações do Du-Du',
  '  • tour              — repete este check-up a qualquer momento'
].join('\n');

/* ---- main entry point ---- */

/**
 * Run all health checks in parallel and return a formatted report.
 * @returns {Promise<{ ok: boolean, msg: string, humor: string }>}
 */
async function run() {
  const [aiR, ttsR, mediaR, skillsR] = await Promise.allSettled([
    _checkAI(),
    _checkTTS(),
    Promise.resolve(_checkMedia()),
    Promise.resolve(_checkSkills())
  ]);

  function _val(settled) {
    return settled.status === 'fulfilled'
      ? settled.value
      : {
          status: 'error',
          detail: String(settled.reason && settled.reason.message || 'erro').slice(0, 70)
        };
  }

  const ai     = _val(aiR);
  const voice  = _val(ttsR);
  const media  = _val(mediaR);
  const skills = _val(skillsR);

  const rows = [
    _row('IA (AI Router)',         ai.status,     ai.detail),
    _row('Voz / TTS',              voice.status,  voice.detail),
    _row('Mídia (Spotify/SMTC)',   media.status,  media.detail),
    _row('Skills & Módulos',       skills.status, skills.detail)
  ];

  const statuses = [ai, voice, media, skills].map(x => x.status);
  const allOk    = statuses.every(s => s === 'ok');
  const hasError = statuses.includes('error');

  const header = allOk
    ? '🟢 Tudo operacional! Du-Du está pronto.'
    : hasError
      ? '🔴 Alguns problemas foram encontrados:'
      : '🟡 Funcionando com avisos:';

  const msg = [
    '━━━ Tour & Check-up Du-Du ━━━',
    header,
    '',
    ...rows,
    '',
    GUIDE
  ].join('\n');

  return {
    ok:    true,
    msg,
    humor: allOk ? 'animado' : hasError ? 'preocupado' : 'normal'
  };
}

module.exports = { run };
