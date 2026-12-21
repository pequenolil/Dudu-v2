'use strict';
/**
 * @module utils/aviso-erro
 * @description Anota no log (dudu.log, como WARN) um erro que antes era engolido em silêncio (`catch (_) {}`).
 * O app continua igual — o erro só deixa de ser invisível. Para não encher o log quando algo falha em
 * loop, cada combinação "onde + mensagem" aparece nas 3 primeiras vezes e depois a cada 100.
 *
 *   const { avisa: _avisaErro } = require('../utils/aviso-erro');
 *   try { … } catch (_e) { _avisaErro('gatilhos: ler janelas', _e); }
 *
 *   resumo() -> [{ onde, msg, vezes }]   (os mais frequentes primeiro; para diagnóstico)
 */
const _vistos = new Map();
const MAX_CHAVES = 500;

function avisa(onde, e) {
  try {
    const msg = String((e && (e.message || e.code)) || e || '?').replace(/\s+/g, ' ').slice(0, 300);
    const chave = onde + '|' + msg;
    const n = (_vistos.get(chave) || 0) + 1;
    if (_vistos.size >= MAX_CHAVES && !_vistos.has(chave)) return;
    _vistos.set(chave, n);
    if (n <= 3 || n % 100 === 0) console.warn('[erro ignorado] ' + onde + ': ' + msg + (n > 3 ? ' (' + n + 'x)' : ''));
  } catch (_) { /* o aviso nunca pode derrubar quem chamou */ }
}

function resumo() {
  return [..._vistos.entries()]
    .map(([k, vezes]) => { const i = k.indexOf('|'); return { onde: k.slice(0, i), msg: k.slice(i + 1), vezes }; })
    .sort((a, b) => b.vezes - a.vezes);
}

module.exports = { avisa, resumo, _teste: { limpa: () => _vistos.clear() } };
