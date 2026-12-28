'use strict';
/**
 * Rastro de queda (28/12): o Du-Du anota o que está fazendo antes de coisas arriscadas; se cair, a próxima abertura
 * sabe o quê. E a busca avisa quando bate no limite de candidatos.
 *   node tests/rastro.js
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const arq = path.join(os.tmpdir(), 'dudu-rastro-teste-' + process.pid + '.txt');
const novo = () => { delete require.cache[require.resolve(path.join(RAIZ, 'src/main/utils/rastro.js'))]; return require(path.join(RAIZ, 'src/main/utils/rastro.js')); };

try { fs.unlinkSync(arq); } catch (_) { /* esperado: não existe */ }
let R = novo();
checa('primeira vez: sem queda', R.iniciar(arq) === null);
R.marca('miniatura do Windows: C:\\Users\\lucas\\Videos\\clip 2026.mp4'); R.pronto(); R.fechouBem();
R = novo();
checa('fechou bem: sem queda', R.iniciar(arq) === null);
R.marca('busca de arquivos: "2026"'); R.marca('miniatura do Windows: C:\\Users\\lucas\\Videos\\x.mp4');
// (cai aqui: sem fechouBem)
R = novo();
const q = R.iniciar(arq);
checa('caiu: diz o que fazia', q && /miniatura do Windows/.test(q.acao), JSON.stringify(q));
checa('caiu: sem nome do usuário', q && !/lucas/i.test(q.acao) && /%USERPROFILE%/.test(q.acao));
checa('caiu: últimas ações juntas', q && q.ultimas.length >= 3 && q.ultimas.some((l) => /busca de arquivos/.test(l)));
R.marca('parado');
R = novo();
const q2 = R.iniciar(arq);
checa('caiu parado: acao = parado (não culpa nada)', q2 && q2.acao === 'parado');
for (let i = 0; i < 40; i++) R.marca('coisa ' + i);
checa('guarda só as últimas', fs.readFileSync(arq, 'utf8').split('\n').length <= 12);
try { fs.unlinkSync(arq); } catch (_) { /* esperado */ }

console.log('\n' + ok + ' ok, ' + falhas + ' falhas');
process.exit(falhas ? 1 : 0);
