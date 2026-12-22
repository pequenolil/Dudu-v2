'use strict';
/**
 * @module features/modo-desenho
 * @description Modo desenho (trazido do Du-Du antigo, 25-desenho-trabalho.js):
 *   - reconhece programas de desenho em foco (Clip Studio, Krita, Photoshop, SAI, Aseprite, MediBang, FireAlpaca…);
 *     os comentários de tela, quando veem um deles, comentam a ARTE (screen-comments.js, PROMPT_ARTE);
 *   - no horário de trabalho (tela "Horário de folga": começo do trabalho até a folga, sem as pausas):
 *       desenhando  → comenta o desenho a cada ~10 min;
 *       sem nenhum programa de desenho aberto → avisa UMA vez por dia: "Você não está desenhando agora…".
 *
 * Liga/desliga: "ligar/desligar comentários de desenho" (state desenho.on) e
 *               "ligar/desligar aviso de desenho" (state desenho.aviso).
 *
 * Public surface:
 *   start() / stop()
 *   ehArte(processo, titulo) → boolean
 *   dentroDoTrabalho(data?)  → boolean
 *   concentrado()            → boolean  (programa de desenho em foco ocupando a tela: comentários automáticos esperam)
 *   handleCommand(texto)     → { msg, humor } | null
 */
const state = require('../state-store');

const CHECA_MS = 60_000;
const COMENTA_MIN = 10;   // no horário de trabalho, desenhando: um comentário a cada 10 min

/* processos (sem .exe) dos programas de desenho mais comuns */
const RE_PROC = /^(?:clipstudiopaint|clip studio paint|krita|photoshop|sai|sai2|aseprite|medibangpaintpro|medibang paint pro|firealpaca|fresco|artrage|rebelle ?\d*|paintstormstudio|paint storm studio|openToonz|opentoonz|toonboom.*|harmony.*|procreate|illustrator|inkscape|mypaint|gimp-[\d.]+|gimp|pixelorama|libresprite)$/i;
/* reserva pelo título da janela (quando o processo tem outro nome) */
const RE_TITULO = /\bclip studio\b|\bkrita\b|\bpaint tool sai\b|\baseprite\b|\bmedibang\b|\bfirealpaca\b|\bphotoshop\b|\bopentoonz\b/i;

function ehArte(processo, titulo) {
  const p = String(processo || '').replace(/\.exe$/i, '').trim();
  if (p && RE_PROC.test(p)) return true;
  if (/^(?:chrome|msedge|firefox|opera|brave|vivaldi)$/i.test(p)) return false;   // aba "tutorial de Krita" no navegador não é desenhar
  return RE_TITULO.test(String(titulo || ''));
}

/* Horário de trabalho do dia (tela "Horário de folga"): do começo do trabalho (W[dia], ou 0h) até o começo da folga
 * (F[dia][0]), menos as pausas P[dia] = [{a,b}]. Sem folga marcada no dia = sem horário de trabalho. */
function dentroDoTrabalho(d) {
  d = d || new Date();
  const fg = state.get('folga', {}) || {};
  const dia = d.getDay(), m = d.getHours() * 60 + d.getMinutes();
  const F = Array.isArray(fg.folga) ? fg.folga[dia] : null;
  if (!Array.isArray(F) || typeof F[0] !== 'number') return false;
  const ini = Array.isArray(fg.trab) && typeof fg.trab[dia] === 'number' ? fg.trab[dia] : 0;
  if (!(m >= ini && m < F[0])) return false;
  const pausas = Array.isArray(fg.pausas) && Array.isArray(fg.pausas[dia]) ? fg.pausas[dia] : [];
  return !pausas.some((p) => p && typeof p.a === 'number' && typeof p.b === 'number' && m >= p.a && m < p.b);
}
const _chaveDia = (d) => d.toLocaleDateString('sv-SE');

/* Desenhando concentrado = programa de desenho em foco em tela cheia ou maximizado (cobre 85% do monitor). Aí os
 * comentários automáticos (tela, música, ambiente) esperam; os de desenho, se ligados, e os lembretes/alertas não.
 * Usa a janela que o poll de 5 s do modo jogo já viu (sem consultar o Windows de novo). state desenho.quieto. */
function _cobre(r, m) {
  if (!r || !m || !(m.w > 0) || !(m.h > 0)) return 0;
  const w = Math.max(0, Math.min(r.x + r.w, m.x + m.w) - Math.max(r.x, m.x)), h = Math.max(0, Math.min(r.y + r.h, m.y + m.h) - Math.max(r.y, m.y));
  return (w * h) / (m.w * m.h);
}
function concentrado(janela) {
  if (state.get('desenho.quieto', true) === false) return false;
  let j = janela;
  if (!j) { try { j = require('../scheduler/game-throttle').ultimaJanela(); } catch (_) { j = null; } }
  if (!j || (j.t && Date.now() - j.t > 20000)) return false;   // a barra aberta há mais de 20 s: já não sabe
  if (!ehArte(j.processName, j.title)) return false;
  return !!j.fullscreen || _cobre(j.rect, j.monitor) >= 0.85;
}

let _timer = null, _rodando = false;

async function _tick() {
  if (_rodando) return;
  if (state.get('desenho.on', true) === false && state.get('desenho.aviso', true) === false) return;
  const agora = new Date();
  if (!dentroDoTrabalho(agora)) return;
  if (+state.get('pausa.telaAte', 0) > Date.now()) return;   // pausa de 1 h dos comentários de tela
  _rodando = true;
  try {
    const wd = require('../capture/window-detect');
    let fg = null; try { fg = await wd.getForegroundWindow({ timeoutMs: 5000 }); } catch (_) {}
    if (!fg) return;
    if (ehArte(fg.processName, fg.title)) {
      if (state.get('desenho.on', true) === false) return;
      const sc = require('./screen-comments');
      if (sc.ocupado && sc.ocupado()) return;
      const ult = +state.get('desenho.ultT', 0) || 0;
      if (Date.now() - ult < COMENTA_MIN * 60_000) return;
      state.set('desenho.ultT', Date.now());   // marca já: não dispara de novo se a IA demorar
      sc.comentarArte().catch(() => {});
      return;
    }
    /* não está desenhando: avisa uma vez por dia, só se nenhum programa de desenho estiver aberto */
    if (state.get('desenho.aviso', true) === false) return;
    if (state.get('desenho.avisouDia', '') === _chaveDia(agora)) return;
    let ws = null; try { ws = await wd.janelasVisiveis({ timeoutMs: 6000 }); } catch (_) {}
    if (!ws) return;   // não deu para ver as janelas: não arrisca um aviso errado
    if (ws.some((w) => ehArte(w.processName, w.title))) return;   // aberto, só não está em foco
    state.set('desenho.avisouDia', _chaveDia(agora));
    try { require('./diary').autoLog('sistema', 'Avisei que não estava desenhando no horário de trabalho'); } catch (_) {}
    require('../tts/falar').falar('Você não está desenhando agora. Esse é o seu horário de trabalho.', 'erro', { ms: 8000, prioridade: 'alerta' });
  } catch (_) {
  } finally { _rodando = false; }
}

function start() {
  if (_timer) return;
  _timer = setInterval(() => { _tick().catch(() => {}); }, CHECA_MS);
  if (_timer.unref) _timer.unref();
}
function stop() { if (_timer) { clearInterval(_timer); _timer = null; } }

const _norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim();

/** "ligar/desligar comentários de desenho", "ligar/desligar aviso de desenho", "status do desenho". */
function handleCommand(texto) {
  const t = _norm(texto).replace(/^du ?du /, '');
  let m = t.match(/^(ligar|ativar|liga|ativa|desligar|desativar|desliga|desativa|parar|para) (?:os |o )?(comentarios?|aviso|avisos) (?:de|do|sobre o|sobre) desenho$/);
  if (m) {
    const on = !/^(?:desl|desat|par)/.test(m[1]);
    const aviso = /^aviso/.test(m[2]);
    state.set(aviso ? 'desenho.aviso' : 'desenho.on', on);
    if (aviso) return { msg: on ? 'Ok: no horário de trabalho, aviso uma vez por dia se você não estiver desenhando.' : 'Ok, não aviso mais quando você não estiver desenhando.', humor: 'ok' };
    return { msg: on ? 'Ok: quando você estiver desenhando, eu comento a arte (no horário de trabalho, a cada ~10 min).' : 'Ok, não comento mais os seus desenhos sozinho. “Olha meu desenho” continua funcionando.', humor: 'ok' };
  }
  if (/^(?:status|como esta|como ta) (?:do |o )?(?:modo )?desenho$/.test(t)) {
    const on = state.get('desenho.on', true) !== false, av = state.get('desenho.aviso', true) !== false;
    return { msg: 'Comentários de desenho: ' + (on ? 'ligados' : 'desligados') + '. Aviso de não estar desenhando: ' + (av ? 'ligado' : 'desligado') +
      '. Agora ' + (dentroDoTrabalho() ? 'é' : 'não é') + ' horário de trabalho (pela tela “Horário de folga”).', humor: 'ok' };
  }
  return null;
}

module.exports = { start, stop, ehArte, dentroDoTrabalho, handleCommand, concentrado };
