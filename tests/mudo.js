'use strict';
/* Botão de mudo / "cala a boca" (src/main/features/mudo.js): guarda, avisa a barra, corta a fala e a fila respeita. */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.join(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, extra) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (extra ? ' — ' + extra : '')); } };

const cfg = new Map(), enviados = [];
let parou = 0;
const orig = Module._load;
Module._load = function (req, ...a) {
  if (req === 'electron') return { BrowserWindow: { getAllWindows: () => [{ isDestroyed: () => false, webContents: { send: (c, v) => enviados.push([c, v]) } }] } };
  if (/config-store$/.test(req)) return { get: (k, d) => (cfg.has(k) ? cfg.get(k) : d), set: (k, v) => cfg.set(k, v) };
  if (/tts\/fila-fala$/.test(req)) return { parar: () => { parou++; } };
  return orig.call(this, req, ...a);
};
const M = require(path.join(RAIZ, 'src/main/features/mudo.js'));
checa('começa falando', M.get() === false);
const r = M.alterna();
checa('o botão liga o mudo, guarda, corta a fala e avisa a barra', r.mudo === true && M.get() === true && cfg.get('dudu.mudo') === true && parou === 1 && enviados.some((x) => x[0] === 'dudu:mudo' && x[1] === true));
M.set(false);
checa('desliga de novo', M.get() === false && enviados[enviados.length - 1][1] === false);
Module._load = orig;

const fila = fs.readFileSync(path.join(RAIZ, 'src/main/tts/fila-fala.js'), 'utf8');
checa('fila de falas: no mudo, sai sem voz e tudo vira balão (dudu.mudoBalao, padrão ligado)', /if \(mudo && prio !== PRIO\.resposta && !_balaoNoMudo\(\)\) return/.test(fila) && /mudo && _balaoNoMudo\(\) && !item\.say\) item\.balao = true/.test(fila) && /tts\.enabled', true\) === false \|\| mudo\)/.test(fila) && /dudu\.mudoBalao', true\) !== false/.test(fila));
const reg = fs.readFileSync(path.join(RAIZ, 'src/main/ipc-registry.js'), 'utf8') + fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8');
checa('"cala a boca" / "pode falar" usam o mesmo mudo; "silêncio" sozinho segue parando os sons', /parseCalar\(t\)/.test(reg) && /ns === 'silencio' \? null/.test(reg) && /ipcMain\.handle\('mudo:alterna'/.test(reg));
const X = require(path.join(RAIZ, 'src/main/utils/extras.js'));
checa('frases do mudo', X.parseCalar('cala a boca').on === true && X.parseCalar('pode falar').on === false && X.parseCalar('abrir discord') === null);
const html = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/index.html'), 'utf8');
checa('botão de mudo na barra', /id="mudob"/.test(html) && /mudoAlterna/.test(fs.readFileSync(path.join(RAIZ, 'src/renderer/command/renderer.js'), 'utf8')));

console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
