'use strict';
/**
 * Du-Du responde mais rápido por voz: 1º pedaço da fala é curto (começa a falar antes), F1 ou "Dudu…" no meio da fala
 * interrompe, fim da fala percebido em ~0,85 s, e "Hmm, deixa eu ver…" quando um pedido por voz demora.
 *   node tests/voz-rapida.js
 */
const fs = require('fs');
const path = require('path');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const le = (p) => fs.readFileSync(path.join(RAIZ, p), 'utf8');

let F = null;
try { F = require(path.join(RAIZ, 'src/main/tts/fila-fala.js')); } catch (e) { checa('fila-fala carrega', false, e.message); }
if (F) {
  const longo = 'Abri o Photoshop pra você. Também achei três arquivos parecidos na pasta de downloads, quer que eu mostre? Posso organizar tudo depois se quiser.';
  const p = F._partes(longo);
  checa('1º pedaço é a 1ª frase (curto)', p.length >= 2 && p[0].length <= 90, JSON.stringify(p[0]));
  checa('nada se perde ao dividir', p.join(' ').replace(/\s+/g, ' ') === longo);
  checa('fala curta não é dividida', F._partes('Pronto, feito!').length === 1);
}
const fila = le('src/main/tts/fila-fala.js');
checa('1º pedaço da resposta espera menos (timeoutMs)', /timeoutMs:\s*8000/.test(fila));
const tts = le('src/main/tts/tts-manager.js');
checa('tts aceita tempo-limite por chamada', /opts\.timeoutMs/.test(tts));
checa('enchimentos vão para o cache (FALAS_FIXAS)', /'Hmm, deixa eu ver…'/.test(tts) && /ENCHIMENTOS/.test(tts));
const r = le('src/renderer/command/renderer.js');
checa('F1: fim da fala em ~0,85 s', /agora - ultVoz > 850/.test(r));
checa('F1 no meio da fala interrompe e já ouve', /function alternaPtt\(\)[\s\S]{0,200}interrompeVoz\(\);[\s\S]{0,40}startMicRecording\(\)/.test(r));
checa('"Dudu…" enquanto fala: escuta com limiar mais alto', /ttsBusy \? 2\.2 : 1/.test(r) && !/if \(isMicRecording \|\| ttsBusy \|\| busy \|\| wakePend\)/.test(r));
checa('não se interrompe com a própria voz', /sem\(falandoTexto\)\.indexOf\(ouvido\)/.test(r));
checa('pedido por voz demorado fala enchimento', /vozPedido[\s\S]{0,120}setTimeout\(function\(\) \{ enchT = null; if \(busy\) enche\(\); \}, 900\)/.test(r));
const pre = le('src/preload/preload.js');
checa('preload: vozParar e vozEnchimentos', /vozParar:/.test(pre) && /vozEnchimentos:/.test(pre));
const ipc = le('src/main/ipc-registry.js');
checa('ipc: voz:parar chama a fila', /'voz:parar'[\s\S]{0,160}fila-fala'\)\.parar\(\)/.test(ipc));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
