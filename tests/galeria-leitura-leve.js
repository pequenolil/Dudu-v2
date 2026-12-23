'use strict';
/**
 * Galeria lendo as pastas em ritmo leve (23/12, 10 GB de fotos 8K deixavam o PC a 4 fps): depois de cada imagem nova
 * enorme, descansa o mesmo tempo que levou para ler, bem mais devagar em jogo/economia, botão de pausar (que vence em 30 min) e a faixa na janela.
 *   node tests/galeria-leitura-leve.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-leit-'));
let jogo = false;
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { app: { getPath: () => TMP, isPackaged: false, getVersion: () => '0', on() {}, once() {} }, nativeImage: { createFromPath: () => ({ isEmpty: () => true }) }, ipcMain: { handle() {}, on() {}, removeHandler() {} }, BrowserWindow: { getAllWindows: () => [] }, shell: {}, screen: {} };
  if (/game-overlay$/.test(req)) return { isGameMode: () => jogo };
  if (/[\\/]hardware$/.test(req) || req === '../hardware') return { economizando: () => false };
  return original.call(this, req, parent, ...r);
};
const G = require(path.join(RAIZ, 'src/main/features/galeria/index.js'));
const tempo = async (fn) => { const t = Date.now(); await fn(); return Date.now() - t; };
(async () => {
  checa('imagem comum: sem pausa', (await tempo(() => G._ritmo(8))) < 30);
  const t1 = await tempo(() => G._ritmo(33));
  checa('foto 8K (33 MP): pausa curta (~60 ms)', t1 >= 50 && t1 < 200, t1 + ' ms');
  jogo = true;
  const t2 = await tempo(() => G._ritmo(8));
  checa('em jogo: bem mais devagar', t2 >= 230, t2 + ' ms'); jogo = false;
  G.pausarLeitura(true);
  let andou = false;
  const p = G._ritmo(8).then(() => { andou = true; });
  await new Promise((r) => setTimeout(r, 700));
  checa('pausado: a leitura espera', !andou);
  checa('continuar: volta a ler', G.pausarLeitura(false).pausado === false && (await Promise.race([p.then(() => true), new Promise((r) => setTimeout(() => r(false), 1200))])));
  const js = fs.readFileSync(path.join(RAIZ, 'src/main/features/galeria/index.js'), 'utf8');
  checa('a pausa vence em 30 min', /_pausaAte = _pausado \? Date\.now\(\) \+ 30 \* 60 \* 1000 : 0/.test(js) && /if \(_pausado\) pausarLeitura\(false\);/.test(js));
  const t3 = await tempo(() => G._ritmo(33, 400));
  checa('foto 8K que levou 400 ms para ler: descansa ~400 ms', t3 >= 380 && t3 < 600, t3 + ' ms');
  checa('só imagem NOVA entra no ritmo (as que não mudaram passam direto)', /if \(_processa\.novo\) \{ novos\+\+; await _ritmo\(_processa\.mp, Date\.now\(\) - t0\); \}/.test(js));
  const r = fs.readFileSync(path.join(RAIZ, 'src/renderer/galeria.js'), 'utf8'), h = fs.readFileSync(path.join(RAIZ, 'src/renderer/galeria.html'), 'utf8'), pre = fs.readFileSync(path.join(RAIZ, 'src/preload/preload.js'), 'utf8'), ipc = fs.readFileSync(path.join(RAIZ, 'src/main/features/galeria/ipc.js'), 'utf8');
  checa('faixa na Galeria com Pausar/Continuar', /<div id="faixaLeitura" role="status" hidden>/.test(h) && /function faixaLeitura\(\)/.test(r) && /G\.pausarLeitura\(!ix\.pausado\)/.test(r) && /pausarLeitura: \(on\) =>/.test(pre) && /'galeria:pausarLeitura'/.test(ipc));
  Module._load = original;
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* esperado: o Windows às vezes segura a pasta temporária */ }
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
