'use strict';
/**
 * @module lembrete-interpreta
 * @description Transforma um pedido de lembrete ("me lembra de beber água a cada 1h", "lembrete reunião amanhã 15h",
 * "criar lembrete estudar 2h por dia") no formato do quadro de lembretes (notes.html, window.lembAdd):
 *   { kind: 'dur', name, target }                         meta de tempo diária (minutos)
 *   { kind: 'sch', name, start, end, every }              aviso repetido entre start e end (HH:MM), a cada `every` min
 *   { kind: 'sch', name, start, end, every: 1, quando }   aviso ÚNICO (quando = timestamp ms; start = end = HH:MM)
 *
 * Primeiro tenta os analisadores locais (extras.parseLembrete / parseAvisoPontual, sem gastar tokens);
 * só se falharem, e só para frases que pedem um lembrete, pergunta à IA (aiRouter.callJson).
 */
const X = require('../utils/extras');

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());

/* Frase que pede um lembrete/aviso (gatilho para chamar a IA quando o analisador local não entendeu). */
const RE_PEDIDO = /^(?:du ?du[, ]+)?(?:(?:criar|cria|crie|novo|nova|adicionar|adiciona|adicione|anotar|anota|anote|marcar|marca|marque|colocar|coloca|coloque|fazer|faz|faca|faça)\s+(?:um\s+|uma\s+|o\s+)?)?(?:lembrete|aviso|alarme)\b|^(?:du ?du[, ]+)?(?:me\s+)?(?:lembra|lembre|lembrar|avisa|avise|avisar)\b/i;

function ehPedido(texto) {
  return RE_PEDIDO.test(String(texto || '').trim().normalize('NFD').replace(/[̀-ͯ]/g, ''));
}

/** Valida e normaliza. @returns {object|null} */
function valida(r) {
  if (!r || typeof r !== 'object') return null;
  const name = String(r.name || r.nome || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) return null;
  if (r.kind === 'dur') {
    const target = Math.round(+r.target);
    return target >= 1 && target <= 1439 ? { kind: 'dur', name, target } : null;
  }
  if (r.kind === 'sch') {
    const start = String(r.start || ''), end = String(r.end || ''), every = Math.round(+r.every);
    if (!HHMM.test(start) || !HHMM.test(end) || !(every >= 1 && every <= 720)) return null;
    const out = { kind: 'sch', name, start, end, every };
    if (r.quando != null) {
      const q = +r.quando;
      if (!(q > Date.now() - 60_000 && q < Date.now() + 8 * 86400_000)) return null;   // aviso único: até 8 dias à frente
      out.quando = q;
    }
    return out;
  }
  return null;
}

/** Aviso único no horário `ts`. */
function _unico(name, ts) {
  const d = new Date(ts), h = hm(d);
  return valida({ kind: 'sch', name, start: h, end: h, every: 1, quando: ts });
}

const _sem = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Arruma o nome que veio do analisador local: tira "lembrete"/"aviso" do começo e devolve os acentos do texto original
 * (o analisador trabalha sem acento: "beber água" virava "Beber agua"). */
function _nome(name, texto) {
  let n = String(name || '').replace(/^(?:(?:criar|novo|nova)\s+)?(?:lembrete|aviso|alarme)\s+(?:de\s+|para\s+|pra\s+)?/i, '').trim();
  if (!n) return '';
  const i = _sem(texto).indexOf(_sem(n));
  if (i >= 0 && _sem(texto).length === String(texto).length) n = String(texto).substr(i, n.length);   // mesmo tamanho: índices batem
  return n.charAt(0).toUpperCase() + n.slice(1);
}

/** Só os analisadores locais (sem rede). @returns {object|null} */
function local(texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  try { const l = X.parseLembrete(t); if (l) { const v = valida(Object.assign({}, l, { name: _nome(l.name, t) })); if (v) return v; } } catch (_) {}
  try {
    const av = X.parseAvisoPontual(t, Date.now());
    if (av && av.texto && av.ts) return _unico(_nome(av.texto, t), av.ts);
  } catch (_) {}
  return null;
}

/** Pergunta à IA. @returns {Promise<object|null>} (null se não for lembrete ou a resposta não servir) */
async function comIA(texto) {
  const agora = new Date();
  const sistema = 'Você converte um pedido de lembrete em português para JSON. Responda SÓ o JSON, sem texto em volta. ' +
    'Agora são ' + hm(agora) + ' de ' + agora.toLocaleDateString('pt-BR', { weekday: 'long' }) + '. Formatos aceitos:\n' +
    '1) meta de tempo por dia: {"kind":"dur","name":"<tarefa curta>","target":<minutos por dia, 1 a 1439>}\n' +
    '2) aviso repetido no dia: {"kind":"sch","name":"<tarefa curta>","start":"HH:MM","end":"HH:MM","every":<minutos entre avisos, 1 a 720>}\n' +
    '3) aviso uma vez só: {"kind":"uma","name":"<tarefa curta>","hora":"HH:MM","amanha":<true ou false>} ou {"kind":"uma","name":"<tarefa curta>","daqui_min":<minutos>}\n' +
    'Sem horário de início/fim num aviso repetido, use 09:00 e 21:00. "name" é a tarefa em poucas palavras (sem "lembrar de"). ' +
    'Se o texto não pedir um lembrete, responda {"kind":"nenhum"}.';
  let j;
  try { j = await require('../ai/ai-router').callJson(sistema, String(texto).slice(0, 200), { maxTokens: 150 }); }
  catch (_) { return null; }
  if (!j || typeof j !== 'object') return null;
  if (j.kind === 'uma') {
    const name = String(j.name || '').trim();
    if (j.daqui_min != null) {
      const m = Math.round(+j.daqui_min);
      return m >= 1 && m <= 1440 ? _unico(name, Date.now() + m * 60_000) : null;
    }
    const h = String(j.hora || '');
    if (!HHMM.test(h)) return null;
    const d = new Date(); d.setHours(+h.slice(0, 2), +h.slice(3, 5), 0, 0);
    if (j.amanha === true) d.setDate(d.getDate() + 1);
    else if (d.getTime() <= Date.now() + 15_000) d.setDate(d.getDate() + 1);   // horário de hoje já passou: amanhã
    return _unico(name, d.getTime());
  }
  return valida(j);
}

/**
 * Interpreta o pedido: local primeiro; IA só se `usarIA` e a frase pedir um lembrete.
 * @param {string} texto
 * @param {{ usarIA?: boolean, forcarIA?: boolean }} [opts]  forcarIA: chama a IA mesmo sem o gatilho (campo "Descrever com IA")
 * @returns {Promise<object|null>}
 */
async function interpretar(texto, opts = {}) {
  const l = local(texto);
  if (l) return l;
  if (!opts.usarIA) return null;
  if (!opts.forcarIA && !ehPedido(texto)) return null;
  return comIA(texto);
}

/** Texto curto para a barra: "Beber água: das 09:00 às 21:00, a cada 60 min." */
function descreve(r) {
  if (!r) return '';
  if (r.kind === 'dur') { const h = Math.floor(r.target / 60), m = r.target % 60; return r.name + ': meta de ' + (h ? h + 'h' + (m ? pad(m) : '') : m + ' min') + ' por dia'; }
  if (r.quando) {
    const d = new Date(r.quando), hoje = new Date();
    const amanha = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 1);
    const dia = d.toDateString() === hoje.toDateString() ? 'hoje' : d.toDateString() === amanha.toDateString() ? 'amanhã' : d.toLocaleDateString('pt-BR');
    return r.name + ': aviso único ' + dia + ' às ' + r.start;
  }
  return r.name + ': das ' + r.start + ' às ' + r.end + ', a cada ' + r.every + ' min';
}

module.exports = { interpretar, local, comIA, valida, ehPedido, descreve };
