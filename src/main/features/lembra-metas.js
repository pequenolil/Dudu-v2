'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module features/lembra-metas
 * @description De vez em quando o Du-Du cita uma meta do diário ("Como anda “terminar a HQ”? Faltam 70 dias.").
 *
 * - Olha a cada 25–45 min; fala no máximo 2 vezes por dia, com pelo menos 3 h entre uma e outra, entre 9h e 23h.
 * - Não fala em jogo, com o diário trancado por PIN, nem sem metas ativas. Alterna entre as metas
 *   (a que faz mais tempo que não foi citada; prazo perto tem preferência).
 * - Frases locais (sem IA). "não fala das metas" / "pode falar das metas" na barra liga e desliga (state 'metasLembra.on').
 *
 *   iniciar() / parar()
 *   parse(texto)   -> { on: bool } | null      ·   executar(p) -> { msg }
 *   frase(meta, hoje) -> string                 (exportada para os testes)
 *   tique()        -> Promise<string|null>      (o que falou, ou null)
 */
const state = require('../state-store');

const POR_DIA = 2, ENTRE_MS = 3 * 3600e3;
let _timer = null;
let _agora = () => new Date();
let _diz = (t) => require('../tts/falar').falar(t, 'feliz', { ms: 9000, origem: 'metas' });
let _metas = () => { try { return require('./diary').metas(); } catch (_) { return null; } };
let _emJogo = () => {
  try { if (require('../game/game-overlay').isGameMode()) return true; } catch (_e) { _avisaErro('metas:25', _e); }
  try { return !!require('../game/game-detector').isActive(); } catch (_) { return false; }
};

const pad = (n) => String(n).padStart(2, '0');
const dk = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const sorteia = (l) => l[Math.floor(Math.random() * l.length)];

function _dias(prazo, hoje) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(prazo || '')) return null;
  const [a, m, d] = prazo.split('-').map(Number), h = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.round((new Date(a, m - 1, d) - h) / 864e5);
}
function _pct(m) {
  const e = Array.isArray(m.etapas) ? m.etapas : [];
  return e.length ? Math.round(e.filter((x) => x.feita).length / e.length * 100) : (+m.progresso || 0);
}

function frase(m, hoje) {
  const t = '“' + m.titulo + '”';
  const etapas = Array.isArray(m.etapas) ? m.etapas : [];
  const prox = etapas.find((x) => !x.feita);
  const pct = _pct(m), dias = _dias(m.prazo, hoje || _agora());
  const notas = Array.isArray(m.notas) ? m.notas : [];
  const ult = notas.length ? notas[notas.length - 1].data : '';
  const parado = ult ? _dias(ult, hoje || _agora()) : null;   // negativo: dias desde a última anotação
  const op = [];
  if (dias != null && dias >= 0 && dias <= 14) op.push(dias === 0 ? 'Hoje é o prazo de ' + t + '! Como ficou?' : 'Faltam ' + dias + (dias === 1 ? ' dia' : ' dias') + ' para o prazo de ' + t + '. Bora?');
  if (dias != null && dias < 0) op.push('O prazo de ' + t + ' passou faz ' + (-dias) + (dias === -1 ? ' dia' : ' dias') + '. Quer escolher uma data nova no diário?');
  if (prox) op.push('Próxima etapa de ' + t + ': ' + prox.t + '. Que tal hoje?', t + ' está em ' + pct + '%. A próxima é “' + prox.t + '”.');
  if (pct >= 70 && pct < 100) op.push('Falta pouco para ' + t + ' — já está em ' + pct + '%!');
  if (parado != null && parado <= -7) op.push('Faz ' + (-parado) + ' dias que você não anota nada em ' + t + '. Deu para avançar um pouquinho?');
  if (!op.length || Math.random() < 0.3) op.push('Ei, como anda ' + t + '?', 'Lembrei da sua meta ' + t + '. Algum avanço hoje? Dá para anotar no diário, em Metas.');
  return sorteia(op);
}

function _escolhe(L, hoje) {
  const cit = state.get('metasLembra.cit', {}) || {};
  return L.slice().sort((a, b) => {
    const pa = (_dias(a.prazo, hoje) ?? 999), pb = (_dias(b.prazo, hoje) ?? 999);
    const ca = +cit[a.id] || 0, cb = +cit[b.id] || 0;
    if (ca !== cb) return ca - cb;          // a citada há mais tempo primeiro
    return pa - pb;                          // depois, prazo mais perto
  })[0];
}

async function tique() {
  if (state.get('metasLembra.on', true) === false) return null;
  const agora = _agora(), h = agora.getHours();
  if (h < 9 || h >= 23) return null;
  const hoje = dk(agora);
  const reg = state.get('metasLembra.dia', null) || {};
  const n = reg.d === hoje ? (+reg.n || 0) : 0;
  if (n >= POR_DIA) return null;
  if (agora.getTime() - (+state.get('metasLembra.ult', 0) || 0) < ENTRE_MS) return null;
  if (_emJogo()) return null;
  const L = (_metas() || []).filter((m) => m && !m.feita && String(m.titulo || '').trim());
  if (!L.length) return null;
  if (Math.random() < 0.35) return null;   // nem toda olhada vira fala: fica "de vez em quando"
  const m = _escolhe(L, agora);
  const t = frase(m, agora);
  const cit = state.get('metasLembra.cit', {}) || {};
  cit[m.id] = agora.getTime();
  for (const k of Object.keys(cit)) if (!L.some((x) => x.id === k)) delete cit[k];
  state.set('metasLembra.cit', cit);
  state.set('metasLembra.dia', { d: hoje, n: n + 1 });
  state.set('metasLembra.ult', agora.getTime());
  console.log('[metas] lembrete: ' + m.titulo);
  try { await _diz(t); } catch (_e) { _avisaErro('metas:93', _e); }
  return t;
}

function _agenda() {
  const ms = (25 + Math.floor(Math.random() * 21)) * 60e3;
  _timer = setTimeout(() => { tique().catch(() => {}).finally(() => { if (_timer) _agenda(); }); }, ms);
  if (_timer.unref) _timer.unref();
}
function iniciar() { if (_timer) return; _agenda(); }
function parar() { if (_timer) { clearTimeout(_timer); _timer = null; } }

/* barra: "não fala das metas" / "pode falar das metas" */
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.!?]+$/, '').replace(/\s+/g, ' ').trim();
function parse(texto) {
  const t = norm(texto);
  if (/^(?:du ?du,? )?(?:nao (?:fala|fale|falar|cita|cite|comenta|comente|lembra|lembre)|para de (?:falar|citar|comentar|lembrar)|parar de (?:falar|citar|lembrar)|desliga(?:r)? (?:os )?lembretes?) (?:d[ae]s? |sobre (?:as |minhas )?)?(?:minhas )?metas$/.test(t)) return { on: false };
  if (/^(?:du ?du,? )?(?:pode (?:falar|citar|comentar|lembrar)|(?:fala|fale|cita|cite|lembra|lembre)(?: de novo)?|liga(?:r)? (?:os )?lembretes?) (?:d[ae]s? |sobre (?:as |minhas )?)?(?:minhas )?metas(?: de novo)?$/.test(t)) return { on: true };
  return null;
}
function executar(p) {
  state.set('metasLembra.on', !!p.on);
  return p.on
    ? { msg: 'Combinado: de vez em quando eu lembro das suas metas do diário (no máximo 2 vezes por dia).', humor: 'feliz' }
    : { msg: 'Tá bom, não falo mais das suas metas. (“pode falar das metas” volta.)', humor: 'ok' };
}

module.exports = { iniciar, parar, tique, frase, parse, executar,
  _teste: { setAgora: (f) => { _agora = f; }, setDiz: (f) => { _diz = f; }, setMetas: (f) => { _metas = f; }, setEmJogo: (f) => { _emJogo = f; } } };
