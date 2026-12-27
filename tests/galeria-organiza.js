'use strict';
/**
 * Galeria "Organizar sozinha" (27/12): grupos de parecidas (k-means nos vetores da busca por imagem) com nome pelas tags,
 * sem IA de conversa; nada muda até a pessoa criar as coleções.
 *   node tests/galeria-organiza.js
 */
const fs = require('fs');
const path = require('path');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome); } };
const o = require('../src/main/features/galeria/organiza');
/* 3 grupos bem separados de vetores: o k-means tem de achar os 3 */
const v = []; let s = 7; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
for (let g = 0; g < 3; g++) for (let i = 0; i < 25; i++) { const a = new Float32Array(16); a[g * 4] = 1; a[g * 4 + 1] = r() * 0.3; const n = Math.hypot(...a); v.push(a.map((x) => x / n)); }
const gr = o._kmeans(v, 3);
const limpo = [0, 1, 2].every((g) => [...gr.slice(g * 25, g * 25 + 25)].every((x) => x === gr[g * 25])) && new Set([gr[0], gr[25], gr[50]]).size === 3;
checa('k-means separa grupos de imagens parecidas', limpo);
checa('tags genéricas ("1girl", "solo", "highres") não viram nome de grupo', o.generica('1girl') && o.generica('highres') && o.generica('rating:general') && !o.generica('mãos'));
const js = fs.readFileSync(path.join(RAIZ, 'src/renderer/galeria.js'), 'utf8'), html = fs.readFileSync(path.join(RAIZ, 'src/renderer/galeria.html'), 'utf8');
checa('botão 🪄 nas Coleções, janela com renomear/desmarcar/quantos grupos, e IPC', /id="orgSozinha"/.test(html) && /async function modalOrganiza/.test(js) && /G\.organizaAplicar\(esc\)/.test(js) && /galeria:organizaSugerir/.test(fs.readFileSync(path.join(RAIZ, 'src/main/features/galeria/ipc.js'), 'utf8')));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
