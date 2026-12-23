'use strict';
/**
 * @module features/whisper-worker
 * @description Processo de voz separado (utilityProcess, aberto por whisper-stt.js) onde o Whisper roda.
 *
 * Por que separado: rodando no processo principal, cada frase travava o processo que cuida das janelas do Du-Du.
 * Com as janelas que deixam o clique atravessar (jogo, companheiro), o Windows espera esse processo a cada
 * movimento do mouse — o mouse do PC inteiro travava enquanto o Whisper trabalhava. Aqui ele roda à parte,
 * com prioridade abaixo do normal (jogo e mouse vêm primeiro) e só parte dos núcleos da CPU.
 *
 * Mensagens (process.parentPort):
 *   recebe { tipo: 'config', cacheDir, threads } | { tipo: 'transcrever', id, pcm: Float32Array, prompt }
 *   envia  { tipo: 'oi' } | { tipo: 'progresso', id, pct } | { tipo: 'resultado', id, ok, texto, ms, promptIgnorado, erro }
 */
const os = require('os');

try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (_) { /* esperado: o Windows pode negar baixar a prioridade; segue normal */ }

const port = process.parentPort;
let nucleo = null, cfg = {};
let fila = Promise.resolve();

function _nucleo() {
  if (!nucleo) nucleo = require('./whisper-nucleo').criar(cfg);
  return nucleo;
}

port.on('message', (e) => {
  const m = (e && e.data) || {};
  if (m.tipo === 'config') { cfg = { cacheDir: m.cacheDir, threads: m.threads }; return; }
  if (m.tipo !== 'transcrever') return;
  const run = async () => {
    try {
      const pcm = m.pcm instanceof Float32Array ? m.pcm : new Float32Array(m.pcm);
      const n = _nucleo();
      const r = await n.transcrever(pcm, m.prompt, (pct) => { try { port.postMessage({ tipo: 'progresso', id: m.id, pct }); } catch (_) { /* esperado: quem pediu já fechou; o progresso não importa mais */ } });
      port.postMessage({ tipo: 'resultado', id: m.id, ok: true, texto: r.texto, ms: r.ms, promptIgnorado: n.promptIgnorado() });
    } catch (err) {
      port.postMessage({ tipo: 'resultado', id: m.id, ok: false, erro: String((err && err.message) || err) });
    }
  };
  fila = fila.then(run, run);   // uma transcrição por vez
});

port.postMessage({ tipo: 'oi' });
