'use strict';
/**
 * Fish lento (relato do Lucas e da めいか, 24/12): o 1º pedaço da resposta tinha 8 s fixos e caía na voz reserva.
 * Agora o limite acompanha o tempo típico do Fish (máx. 14 s), o pedido atrasado continua e vai para o cache, e 2
 * limites estourados seguidos trocam o modelo grátis por 30 min (modelo pago escolhido pela pessoa nunca é trocado).
 *   node tests/voz-fish-lenta.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const cfg = { 'tts.provider': 'fish', 'tts.fish.model': 's3-pro-free' };
let demora = 100, guardados = 0;
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { app: { getPath: () => require('os').tmpdir(), on() {}, isPackaged: false }, BrowserWindow: { getAllWindows: () => [] }, ipcMain: { handle() {}, on() {} } };
  if (/config-store$/.test(req)) return { get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; } };
  if (/state-store$/.test(req)) return { get: (k, d) => d, set() {} };
  if (/task-queue$/.test(req)) return {};
  if (/xtts-provider$/.test(req)) return { isReady: () => false, isPaused: () => false, status: () => 'off' };
  if (/audio-validator$/.test(req)) return {};
  if (/tts-cache$/.test(req)) return { lookup: () => ({ hit: false, filePath: 'x' }), store: () => { guardados++; }, count: () => 0, readBase64: () => null };
  if (/cloud-provider$/.test(req)) return { hasProvider: () => true, preferredProvider: () => 'fish', fishInfo: () => ({}), explicaErro: () => 'demorou',
    speak: () => new Promise((res) => setTimeout(() => res({ buffer: Buffer.alloc(600), provider: 'fish' }), demora)) };
  if (/features\/companion$/.test(req) || /windows$/.test(req)) return { say() {}, getCommand: () => null };
  return original.call(this, req, parent, ...r);
};
const T = require(path.join(RAIZ, 'src/main/tts/tts-manager.js'));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  T._teste.reset();
  checa('sem histórico: o 1º pedaço continua com 8 s', T._limitePrimeiro(8000) === 8000);
  for (const ms of [7000, 7500, 8000, 7200, 7800]) T._registraFish(ms);
  checa('Fish costuma levar ~7,5 s: o limite sobe para ~11 s', T._limitePrimeiro(8000) >= 11000 && T._limitePrimeiro(8000) <= 12000, T._limitePrimeiro(8000));
  for (const ms of [20000, 20000, 20000, 20000, 20000]) T._registraFish(ms);
  checa('nunca passa de 14 s', T._limitePrimeiro(8000) === 14000);

  T._teste.reset();
  demora = 3500; guardados = 0;
  const r = await T.speak('oi tudo bem', 'pt', { timeoutMs: 3000 });
  checa('passou do limite: fala com a voz reserva', r.provider === 'sapi' && r.fallback);
  await espera(800);
  checa('mas o áudio do Fish chega depois e vai para o cache', guardados === 1);

  T._teste.reset();
  T._registraTimeout();
  checa('1 limite estourado: ainda não troca o modelo', cfg['tts.fish.model'] === 's3-pro-free');
  T._registraTimeout();
  checa('2 seguidos: troca para o outro modelo grátis', cfg['tts.fish.model'] === 's2.1-pro-free');
  let t = Date.now() + 31 * 60 * 1000;
  T._teste.relogio(() => t);
  T._talvezDesfazTroca();
  checa('depois de 30 min volta ao modelo de antes', cfg['tts.fish.model'] === 's3-pro-free');
  T._teste.relogio(() => Date.now());

  T._teste.reset();
  T._registraTimeout(); T._registraFish(2000); T._registraTimeout();
  checa('uma resposta rápida no meio zera a contagem', cfg['tts.fish.model'] === 's3-pro-free');

  T._teste.reset();
  cfg['tts.fish.model'] = 's2-pro';
  T._registraTimeout(); T._registraTimeout();
  checa('modelo pago escolhido pela pessoa: nunca troca', cfg['tts.fish.model'] === 's2-pro');

  const barra = fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8');
  const re = /\^\(\?:status\|diagn\[oó\]stico\|como \(\?:est\[aá\]\|t\[aá\]\) a\)/;
  checa('"status voz", "status da voz", "status do fish", "diagnóstico da voz" e "como está a voz" na barra', re.test(barra));
  const dv = fs.readFileSync(path.join(RAIZ, 'src/main/ipc/diagnostico-voz.js'), 'utf8');
  checa('o "status voz" mostra o tempo do Fish e o limite atual', /Fish: costuma responder em/.test(dv));
  Module._load = original;
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
