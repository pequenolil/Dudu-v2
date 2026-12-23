'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module falar
 * @description Porta de entrada para o Du-Du "falar" (balão + voz). Tudo passa pela fila única
 * (tts/fila-fala.js): uma fala por vez, por prioridade, com o balão sincronizado com a voz.
 *
 *   falar(msg, humor)                                  — comentário (prioridade normal)
 *   falar(msg, humor, { prioridade: 'alerta' })        — lance que perde o sentido rápido (fura a fila de comentários)
 *   falar(msg, humor, { prioridade: 'resposta' })      — o que o usuário pediu (corta um comentário em andamento)
 *   falar(msg, humor, { ms: 6000 })                    — duração mínima do balão
 *   falar(msg, humor, { say: fn })                     — usa outra função de balão (ex.: a injetada nos módulos de jogo)
 *   falar(msg, humor, { balao: false })                — só a voz (quem chamou já mostra o texto); vale como resposta
 *   falar(msg, humor, { forcar: true })                — fala mesmo com o companheiro desligado no jogo
 *
 * Respeita tts.enabled ("voz desligada" não gasta crédito: só o balão).
 * @returns {Promise<void>} resolve quando a fala terminou (ou foi descartada); nunca rejeita.
 */
function falar(msg, humor, opts = {}) {
  const texto = String(msg || '').trim();
  if (!texto) return Promise.resolve();

  /* "desligar modo companheiro" durante um jogo = ficar quieto até o jogo fechar: cala balão e voz
   * dos comentários de jogo. Não cala o que o usuário pediu: opts.forcar (ex.: "veja comigo") e
   * opts.balao === false (resposta narrada de comando, como o "atualize-se"). */
  if (!opts.forcar && opts.balao !== false) {
    try { if (require('../features/companion').caladoNoJogo()) return Promise.resolve(); } catch (_e) { _avisaErro('falar:27', _e); }
  }

  const prioridade = opts.prioridade || (opts.balao === false ? 'resposta' : 'comentario');
  return require('./fila-fala').falar(texto, { prioridade, humor, balao: opts.balao !== false, say: opts.say, ms: opts.ms, origem: opts.origem })
    .then(() => {}, () => {});
}

module.exports = { falar };
