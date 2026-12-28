'use strict';
/**
 * Mural › grafo (28/12): lendo os murais, monta a árvore "Mural" → murais → murais de dentro → cartões, com as setas
 * como fios, sem repetir mural (mural que aponta para si mesmo não trava) e com a trilha certa para ir até o cartão.
 *   node tests/mural-grafo.js
 */
const path = require('path'), fs = require('fs'), vm = require('vm');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { ruim++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const ctx = { console, Math, Promise, setTimeout, requestAnimationFrame: () => 0, getComputedStyle: () => ({ getPropertyValue: () => '' }), addEventListener() {},
  document: { createElement: () => ({ style: {} }), head: { appendChild() {} }, addEventListener() {}, documentElement: {} } };
ctx.window = ctx; ctx.MuralExtras = { registra(m) { ctx._mod = m; } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src/renderer/mural/grafo.js'), 'utf8'), ctx);
const nota = (id, texto) => ({ id, tipo: 'nota', texto });
const DB = {
  geral: { id: 'geral', nome: 'Mural geral', cartoes: [nota('a', 'Ideia A\nsegunda linha'), { id: 'mb', tipo: 'mural', alvo: 'm-b', titulo: 'Beyblade' }, { id: 'col', tipo: 'coluna', titulo: 'Coluna', filhos: ['x'] }, nota('x', 'Dentro da coluna'), { id: 'tr', tipo: 'traco' }], linhas: [{ de: 'a', para: 'mb' }] },
  'm-b': { id: 'm-b', nome: 'Beyblade', cartoes: [nota('b1', 'Gingka'), { id: 'volta', tipo: 'mural', alvo: 'geral', titulo: 'volta' }, { id: 'ms', tipo: 'mural', alvo: 'm-s', titulo: 'Sub' }], linhas: [] },
  'm-s': { id: 'm-s', nome: 'Sub', cartoes: [nota('s1', 'Fundo')], linhas: [] },
  outro: { id: 'outro', nome: 'Outro', cartoes: [], linhas: [] }
};
const A = { lista: async () => [{ id: 'geral', nome: 'Mural geral' }, { id: 'outro', nome: 'Outro' }], ler: async (id) => DB[id] ? JSON.parse(JSON.stringify(DB[id])) : null };
(async () => {
  checa('módulo registrado com o botão Grafo', ctx._mod && ctx._mod.id === 'grafo' && ctx._mod.botoes[0].id === 'bGrafo');
  const d = await ctx.MuralGrafo._monta(A), por = {}; d.nos.forEach((n) => { por[n.id] = n; });
  const tem = (a, b, k) => d.arestas.some((e) => e.a === a && e.b === b && (!k || e.k === k));
  checa('bolinha grande "Mural" no meio', por.raiz && por.raiz.nome === 'Mural' && por.raiz.r > por['m:geral'].r);
  checa('murais ligados ao Mural', tem('raiz', 'm:geral') && tem('raiz', 'm:outro'));
  checa('mural de dentro ligado ao mural onde está, cartão 🧩 vira o próprio mural', tem('m:geral', 'm:m-b') && !por['c:geral:mb']);
  checa('mural dentro do mural de dentro', tem('m:m-b', 'm:m-s') && tem('m:m-s', 'c:m-s:s1'));
  checa('mural que aponta de volta não repete nem trava', d.nos.filter((n) => n.mural === 'geral' && n.k === 'mural').length === 1);
  checa('cartões são bolinhas do mural, nome = 1ª linha', tem('m:geral', 'c:geral:a') && por['c:geral:a'].nome === 'Ideia A');
  checa('cartão da coluna fica pendurado na coluna', tem('c:geral:col', 'c:geral:x') && !tem('m:geral', 'c:geral:x'));
  checa('traço à mão não vira bolinha', !por['c:geral:tr']);
  checa('seta até um cartão 🧩 vira fio tracejado até o mural', tem('c:geral:a', 'm:m-b', 'seta'));
  checa('trilha para ir até o cartão do sub-mural', JSON.stringify(por['c:m-s:s1'].pilha.map((p) => p.id)) === '["geral","m-b","m-s"]' && JSON.stringify(por['m:m-s'].pilha.map((p) => p.id)) === '["geral","m-b"]');
  const G = ctx.MuralGrafo._prepara(d); for (let i = 0; i < 200; i++) ctx.MuralGrafo._passo();
  checa('a simulação assenta sem NaN e a raiz fica no meio', G.nos.every((n) => isFinite(n.x) && isFinite(n.y)) && G.raizNo.x === 0 && G.raizNo.y === 0);
  console.log('\n' + ok + ' ok, ' + ruim + ' falha(s)'); process.exit(ruim ? 1 : 0);
})();
