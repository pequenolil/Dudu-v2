'use strict';
/**
 * Leitor estilo Folio (27/12): estante 3D, página virando e anotações por livro (marca-texto, caneta, lápis, borracha).
 *   node tests/leitor-folio.js
 */
const path = require('path');
const fs = require('fs');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { falhas++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const h = fs.readFileSync(path.join(RAIZ, 'src/renderer/leitor/index.html'), 'utf8');
const js = (h.match(/<script>([\s\S]*?)<\/script>/g) || []).pop() || '';
let sintaxe = true; try { new Function(js.replace(/^<script>|<\/script>$/g, '')); } catch (e) { sintaxe = false; }
checa('o script do leitor continua válido', sintaxe);
checa('estante 3D: botão, classe e livros com lombada', /id="estanteB"/.test(h) && /body\.estante \.cv::before/.test(h) && /function estante\(on\)/.test(h));
checa('página virando ao avançar/voltar (e respeita "reduzir movimento")', /st\.vira = dir; render\(\);/.test(h) && /@keyframes viraF/.test(h) && /prefers-reduced-motion:reduce\)\{#spread\.vira-f/.test(h));
checa('cada página ganha a camada de anotação', /sp\.replaceChildren\(\.\.\.canv\.map\(embrulhaAnot\)\)/.test(h) && /c\.dataset\.pg = nums\[i\]/.test(h));
checa('anotações guardadas por livro e página, em coordenadas 0–1', /'mg:ann:' \+ \(st\.key \|\| 'solto'\) \+ ':' \+ pg/.test(h));
checa('ferramentas: marca-texto, caneta, lápis, borracha e limpar', ['marca', 'caneta', 'lapis', 'borra', 'limpa'].every((f) => new RegExp('data-f="' + f + '"').test(h)));
checa('a camada de anotação é transparente (o CSS da página não pinta de branco por cima)', /#spread \.pgw canvas\.anot\{[^}]*background:transparent/.test(h));
checa('sem ferramenta, os cliques passam para virar a página', /#spread \.pgw canvas\.anot\{[^}]*pointer-events:none/.test(h) && /body\.anotando #spread \.pgw canvas\.anot\{pointer-events:auto/.test(h));
console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
