'use strict';
/**
 * Eizou › ferramentas de animação (28/12): espaçamento da régua, cebola só nas chaves, e o tipo do quadro guardado no
 * projeto. (Menu, atalhos, régua e marcas na linha do tempo foram conferidos no navegador com prints.)
 *   node tests/eizou-animacao.js
 */
const path = require('path'), fs = require('fs'), vm = require('vm');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { ruim++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const B = path.join(__dirname, '..', 'src/renderer/bancada');
const D = { quadros: [{ id: 'a', tipo: 'chave' }, { id: 'b' }, { id: 'c', tipo: 'entre' }, { id: 'd', tipo: 'chave' }, { id: 'e' }, { id: 'f', tipo: 'chave' }] };
const ctx = { console, Math, JSON, localStorage: { getItem: () => null, setItem() {} }, getComputedStyle: () => ({ getPropertyValue: () => '' }),
  document: { readyState: 'complete', createElement: () => ({ style: {} }), head: { appendChild() {} }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, documentElement: {} } };
ctx.window = ctx; ctx.EizouAPI = { D: () => D, Q: () => 3 };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(B, 'animacao.js'), 'utf8'), ctx);
const A = ctx.EizouAnim;
const iguais = A.espacos(3, 'iguais'), sai = A.espacos(3, 'sai'), chega = A.espacos(3, 'chega'), dois = A.espacos(3, 'dois');
checa('régua: iguais dividem em partes iguais', JSON.stringify(iguais) === JSON.stringify([0.25, 0.5, 0.75]));
checa('régua: "sai devagar" junta perto da 1ª chave, "chega devagar" perto da 2ª', sai[0] < iguais[0] && chega[2] > iguais[2]);
checa('régua: "devagar nos dois" junta nas duas pontas e passa pelo meio', dois[0] < iguais[0] && dois[2] > iguais[2] && dois[1] === 0.5);
checa('cebola normal: vizinhos são os quadros ao lado', A.vizinho(3, -1) === 2 && A.vizinho(3, 2) === 5);
A._opc.soChaves = true;
checa('cebola só chaves: anterior e próxima chave (e -1 quando não tem)', A.vizinho(3, -1) === 0 && A.vizinho(3, 1) === 5 && A.vizinho(3, 2) === -1 && A.vizinho(2, -1) === 0);
const idx = fs.readFileSync(path.join(__dirname, '..', 'src/main/features/bancada/index.js'), 'utf8');
checa('o projeto guarda o tipo do quadro e a posição do intermediário', /'chave', 'quebra', 'entre'/.test(idx) && /o\.esp = /.test(idx));
const html = fs.readFileSync(path.join(B, 'index.html'), 'utf8'), bj = fs.readFileSync(path.join(B, 'bancada.js'), 'utf8');
checa('uma linha no index.html e ganchos no bancada.js (cebola, marcas, auto-quadro)', (html.match(/animacao\.js/g) || []).length === 1 && /EizouAnim\.vizinho/.test(bj) && /EizouAnim\.decora/.test(bj) && /EizouAnim\.autoQuadro/.test(bj));
console.log('\n' + ok + ' ok, ' + ruim + ' falha(s)'); process.exit(ruim ? 1 : 0);
