'use strict';
/**
 * @module features/dado
 * @description D20 solto na tela (mesma física da bolinha: features/bola.criar). Arrasta e joga, ou clique duas vezes
 * para rolar no lugar; "dado" / "rola um d20" na barra abre e já rola. O número sai do desenho (renderer/dado), que
 * sorteia, gira e para com ele de frente; ao parar avisa aqui e, com o modo companheiro, o Du-Du fala o resultado.
 * Medidas do modelo (LEIA-ME do d20): raio 0,147 unidade (centro até o chão) → 32 px.
 */
const B = require('./bola');

const dado = B.criar({ nome: 'dado', pasta: 'dado', R: 32, S: 150, U: 32 / 0.147, E: 0.55, VMAX: 10, atrito: 2.6, atritoQuique: 0.86, jogaParado: 2.4,
  cola: (f) => (f > 5 ? 0.04 : 0),
  msg: { abre: 'Toma o D20! Arrasta e joga, ou clique duas vezes nele para rolar. Botão direito guarda.', ja: 'O dado já está na tela. Joga ele!', guarda: 'Guardei o dado.', guardada: 'O dado já estava guardado.' } });

let _querRolar = false;
/** abre (se precisar) e rola no lugar */
function rolar() {
  if (dado.aberta()) { dado.enviar('dado:rola'); return { ok: true, msg: 'Rolando o D20…' }; }
  _querRolar = true;   // o desenho pergunta ao carregar (pronto) e rola na hora
  dado.abrir();
  return { ok: true, msg: 'Rolando o D20…' };
}
/** o desenho carregou: rola se foi aberto por "rola um dado" */
function pronto() { const r = _querRolar; _querRolar = false; return r; }
/** o dado parou num número */
function resultado(n) {
  n = Math.round(+n);
  if (!(n >= 1 && n <= 20)) return;
  console.log('[dado] caiu ' + n);
  const txt = n === 20 ? 'Deu 20! Crítico!' : n === 1 ? 'Deu 1… falha crítica.' : 'Deu ' + n + '.';
  try { const c = require('./companion'); if (c.ativo()) c.say(txt, n === 20 ? 'animado' : n === 1 ? 'triste' : 'ok'); } catch (_) {}
}

module.exports = Object.assign({}, dado, { rolar, pronto, resultado });
