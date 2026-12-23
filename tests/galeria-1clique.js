'use strict';
/**
 * Galeria: o 1º clique escolhe a imagem e clicar de novo na já escolhida abre em tela cheia (23/12; antes 1 clique já
 * abria). Ctrl/Shift+clique só escolhe; depois de arrastar não abre. Setas do teclado andam pela grade (Shift estende,
 * Enter/Espaço abre) e, ao fechar a tela cheia, a escolhida passa a ser a última vista. A imagem aberta pode ser puxada
 * inteira para o PureRef (o arquivo original, pelo mesmo startDrag da grade; com zoom, puxar mexe a imagem).
 *   node tests/galeria-1clique.js
 */
const fs = require('fs');
const path = require('path');
const RAIZ = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(RAIZ, 'src/renderer/galeria.js'), 'utf8');
const html = fs.readFileSync(path.join(RAIZ, 'src/renderer/galeria.html'), 'utf8');
let ok = 0, falhas = 0;
const checa = (nome, c) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome); } };
const clique = (js.match(/tr\.addEventListener\('click', \(e\) => \{[\s\S]*?\n    \}\);/) || [''])[0];
checa('1º clique só escolhe; clicar de novo na já escolhida abre', /const jaEscolhida = S\.sel\.size === 1 && S\.sel\.has\(c\.dataset\.id\);/.test(clique) && /clica\(e, c\.dataset\.id\)/.test(clique) && /abreLb\(S\.itens\.findIndex/.test(clique));
checa('Ctrl/Shift+clique só escolhe (não abre)', /if \(!jaEscolhida \|\| S\.arrastou \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.shiftKey\) return;/.test(clique));
checa('setas andam pela grade (← → ↑ ↓, Shift estende) e Enter abre', /andaSetas\(e\.key, e\.shiftKey\)/.test(js) && /function vizinhoVertical\(k, dir\)/.test(js) && /function mostraNaTela\(k\)/.test(js) && /\(e\.key === ' ' \|\| e\.key === 'Enter'\) && S\.sel\.size/.test(js));
checa('ao fechar a tela cheia, escolhe a última vista', /a escolhida passa a ser a última vista/.test(js));
checa('ícones da barra lateral na cor do texto do tema', /html\.gsty aside \.nav svg[^{]*\{color:color-mix\(in srgb,var\(--nbarink\)/.test(html));
checa('depois de arrastar para outro programa não abre', /S\.arrastou = true;/.test(js) && /S\.arrastou = false;/.test(js));
checa('imagem aberta pode ser puxada (draggable)', /<img id="lbI"[^>]*draggable="true"/.test(html) && /#lbV:not\(\.zoom\) #lbI\{cursor:var\(--cur-grab,grab\)/.test(html));
const ds = (js.match(/lbI\.addEventListener\('dragstart'[\s\S]*?\n    \}\);/) || [''])[0];
checa('puxar a imagem aberta leva o arquivo inteiro (G.arrastar, como na grade); com zoom, mexe a imagem', /e\.preventDefault\(\)/.test(ds) && /V\.z > 1\.001\) return/.test(ds) && /G\.arrastar\(\[it\.id\]/.test(ds));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
