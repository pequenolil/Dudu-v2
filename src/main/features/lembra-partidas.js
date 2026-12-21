'use strict';
/**
 * @module features/lembra-partidas
 * @description Comandos da barra para as lembranças de partidas (as que o Du-Du cita como "callback" nos jogos):
 *   "esquece essa partida" / "esquece a última partida" -> a lembrança mais recente nunca mais é citada
 *   "esquece as derrotas" / "não fala das derrotas"     -> derrotas não são mais citadas (config lembrancas.semDerrotas)
 *   "pode lembrar das derrotas"                         -> volta (raramente e só como incentivo)
 * Nada é apagado: as lembranças só ganham a marca "esquecida" (game-memories.json / state games.ultimaSessao).
 *
 *   parse(texto)  -> { tipo: 'ultima' } | { tipo: 'derrotas', on: boolean } | null
 *   executar(p)   -> { msg, humor }
 */
const MESMA_SESSAO = 15 * 60 * 1000;

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[.!?]+$/, '').replace(/\s+/g, ' ').trim();

function parse(texto) {
  const t = norm(texto).replace(/^du[ -]?du,? /, '');
  if (/^(?:esquece|esqueca|esquecer|apaga|apague)(?: d?(?:essa|esta|aquela|a ultima|a))? (?:partida|run|sessao|jogatina)(?: (?:passada|anterior|de agora))?$/.test(t)) return { tipo: 'ultima' };
  if (/^(?:esquece|esqueca|esquecer|para de (?:lembrar|falar|citar)|parar de (?:lembrar|falar|citar)|nao (?:lembra|lembre|fala|fale|cita|cite|comenta|comente)) (?:d?as |d?as minhas |minhas )?(?:derrotas|partidas perdidas)$/.test(t)) return { tipo: 'derrotas', on: false };
  if (/^(?:pode (?:lembrar|falar|citar|comentar)|(?:lembra|lembre|fala|fale) (?:de novo )?)(?: d?as| sobre as)? derrotas(?: de novo)?$/.test(t)) return { tipo: 'derrotas', on: true };
  return null;
}

function _esqueceUltima() {
  const ml = require('../ai/ml-brain');
  const state = require('../state-store');
  const agora = Date.now();
  const m = ml.ultimaLembranca();   // game-memories.json (com ML)
  const u = Object.assign({}, state.get('games.ultimaSessao', {}) || {});
  const idU = Object.keys(u).find((id) => u[id] === ml.escolheLembranca(Object.values(u), agora)) || null;
  const r = idU ? u[idU] : null;
  // a que o Du-Du acabou de citar vence; senão a mais recente. Se as duas forem da mesma partida, esquece as duas.
  const peso = (x) => (x ? [x.ofT && agora - x.ofT < 3 * 3600 * 1000 ? x.ofT : 0, x.t || 0] : [-1, -1]);
  const [pm, pr] = [peso(m), peso(r)];
  const alvoEhM = !!m && (pm[0] !== pr[0] ? pm[0] > pr[0] : pm[1] >= pr[1]);
  const mesmaPartida = !!(m && r) && Math.abs((m.t || 0) - (r.t || 0)) < MESMA_SESSAO;
  let resumo = '';
  if (m && (alvoEhM || mesmaPartida)) { resumo = m.resumo; ml.marcaEsquecida(m); }
  if (r && (!alvoEhM || mesmaPartida)) {
    resumo = resumo || r.resumo;
    u[idU] = Object.assign({}, r, { esquecida: agora });
    state.set('games.ultimaSessao', u);
  }
  return resumo;
}

function executar(p) {
  if (p.tipo === 'ultima') {
    const r = _esqueceUltima();
    return r
      ? { msg: 'Pronto, esqueci essa: “' + String(r).slice(0, 120) + '”. Não falo mais dela.', humor: 'ok' }
      : { msg: 'Não tenho nenhuma partida guardada para esquecer.', humor: 'ok' };
  }
  if (p.tipo === 'derrotas') {
    require('../config-store').set('lembrancas.semDerrotas', !p.on);
    return p.on
      ? { msg: 'Ok, posso lembrar das derrotas de novo — mas só de vez em quando e para animar.', humor: 'ok' }
      : { msg: 'Combinado: não falo mais das derrotas. (“pode lembrar das derrotas” volta.)', humor: 'feliz' };
  }
  return null;
}

module.exports = { parse, executar };
