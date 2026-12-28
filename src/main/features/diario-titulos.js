'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');
/**
 * Diário › títulos automáticos (28/12, Lucas: "o Dudu poderia nomear as entradas do Diário? Pra não ficar uma data").
 * Entrada sem título e com texto suficiente: uns segundos depois de você parar de escrever, o Du-Du lê o texto e dá
 * um nome curto (até ~6 palavras, sem inventar). Fica marcada como tituloAuto: se você escrever um título, vale o seu.
 * As anotações rápidas do dia ("diário <texto>") ganham um nome novo quando crescem bastante.
 * Ao abrir o Du-Du, nomeia aos poucos as entradas antigas sem título (no máximo 40 por vez, uma a cada 4 s).
 * Não faz nada com o diário trancado (PIN). Desligar: state "diary.tituloAuto" = false.
 *   agenda(id)  chamado pelo diary.salvar / anotarRapido
 */
const ESPERA = 15000, MIN_TEXTO = 40, MAX_ANTIGAS = 40;
const _timers = new Map();
let _fila = Promise.resolve(), _ia = null;

function _diary() { return require('./diary'); }
function _ligado() { try { return require('../state-store').get('diary.tituloAuto', true) !== false; } catch (e) { _avisaErro('diario-titulos:17', e); return true; } }
function limpo(t) { return String(t || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim(); }

/** precisa de nome? sem título (ou com título automático de uma anotação rápida que cresceu muito) */
function precisa(e) {
  if (!e) return false;
  const n = limpo(e.texto).length;
  if (n < MIN_TEXTO) return false;
  if (!String(e.titulo || '').trim()) return true;
  return !!(e.tituloAuto && e.rapida && e.tituloLen && n > e.tituloLen * 2.5);
}

/** arruma o que a IA devolveu: uma linha, sem aspas/ponto final, até 60 letras e 8 palavras */
function arruma(t) {
  let s = String(t || '').split('\n').map((x) => x.trim()).filter(Boolean)[0] || '';
  s = s.replace(/^(t[íi]tulo|nome)\s*:\s*/i, '').replace(/^[#*"'“”‘’«»\s-]+|[#*"'“”‘’«»\s.!:;,-]+$/g, '').trim();
  const p = s.split(/\s+/); if (p.length > 8) s = p.slice(0, 8).join(' ');
  if (s.length > 60) s = s.slice(0, 60).replace(/\s+\S*$/, '');
  return s.length >= 2 ? s : '';
}

async function nomeia(texto) {
  const ia = _ia || require('../ai/ai-router').callTextLight;
  const t = await ia(
    'Você dá títulos curtos para entradas do diário pessoal do usuário, em português do Brasil. Responda SÓ com o título: de 2 a 6 palavras, sem aspas, sem ponto final, sem data, sem emoji. Use o assunto principal do texto e não invente nada.',
    [{ role: 'user', content: limpo(texto).slice(0, 2500) }], { maxTokens: 30 });
  return arruma(t);
}

function _processa(id) {
  _fila = _fila.then(async () => {
    const D = _diary(), L = D.todasEntradas(); if (!L) return;   // trancado
    const e = L.find((x) => x.id === id); if (!precisa(e)) return;
    let t = '';
    try { t = await nomeia(e.texto); } catch (err) { _avisaErro('diario-titulos:51', err); return; }
    if (t) D.poeTituloAuto(id, t, limpo(e.texto).length);
  });
  return _fila;
}

function agenda(id) {
  if (!id || !_ligado()) return;
  clearTimeout(_timers.get(id));
  _timers.set(id, setTimeout(() => { _timers.delete(id); _processa(id); }, ESPERA));
}

/** as antigas, aos poucos (chamado uma vez, um minuto depois de abrir) */
async function antigas() {
  if (!_ligado()) return 0;
  const L = _diary().todasEntradas(); if (!L) return 0;
  const ids = L.filter(precisa).sort((a, b) => String(b.data).localeCompare(String(a.data))).slice(0, MAX_ANTIGAS).map((e) => e.id);
  for (const id of ids) { await _processa(id); await new Promise((r) => setTimeout(r, 4000)); }
  return ids.length;
}
function init() { setTimeout(() => { antigas().catch((e) => _avisaErro('diario-titulos:71', e)); }, 60000); }

module.exports = { agenda, antigas, init, precisa, arruma, nomeia, _processa, _usaIA: (f) => { _ia = f; } };
