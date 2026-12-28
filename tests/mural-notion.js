'use strict';
/**
 * Mural › funções do Notion (28/12): módulo separado (uma linha no mural.html), registra o botão Visões e o menu do
 * cartão (Propriedades, Onde aparece), acha [[links]] por nome de cartão ou de mural, e as etiquetas das propriedades.
 * (Visões, menu "/" e arrastar foram conferidos no navegador com prints.)
 *   node tests/mural-notion.js
 */
const path = require('path'), fs = require('fs'), vm = require('vm');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { ruim++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const R = path.join(__dirname, '..', 'src/renderer');
const html = fs.readFileSync(path.join(R, 'mural.html'), 'utf8');
checa('uma linha só no mural.html (apagar tira tudo) e a base de componentes', (html.match(/mural\/notion\.js/g) || []).length === 1 && /shared\/base\.css/.test(html) && fs.existsSync(path.join(R, 'shared/base.css')));
const M = { cartoes: [{ id: 'a', tipo: 'nota', texto: 'Personagens\nKai e Ray' }, { id: 'b', tipo: 'tarefas', titulo: 'Tasks (2026)', itens: [{ t: 'ver [[Personagens]]' }], props: { status: 'Fazendo', data: '2000-01-01', prio: 3, tags: ['arte'] } }] };
let mod = null;
const ctx = { console, Math, JSON, setTimeout: () => 0, innerWidth: 1000, innerHeight: 800, localStorage: { getItem: () => null, setItem() {} },
  document: { createElement: () => ({ style: {}, appendChild() {} }), head: { appendChild() {} }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] } };
ctx.window = ctx; ctx.MuralExtras = { registra(m) { mod = m; } };
ctx.MuralAPI = { M: () => M, A: { lista: () => Promise.resolve([{ id: 'v1', nome: 'Beyblade' }]) } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(R, 'mural/notion.js'), 'utf8'), ctx);
const N = ctx.MuralNotion;
checa('registra o botão Visões e o menu do cartão', mod && mod.id === 'notion' && mod.botoes[0].id === 'bVisoes' && mod.menu(M.cartoes[0], { mundo: { querySelector: () => null } }).length === 2);
checa('nome do cartão = 1ª linha (ou título)', N.nome(M.cartoes[0]) === 'Personagens' && N.nome(M.cartoes[1]) === 'Tasks (2026)');
checa('[[link]] acha o cartão pelo nome (sem diferenciar maiúsculas)', N.acha('personagens', M.cartoes[1]) === M.cartoes[0] && N.acha('ninguém', null) === null);
const ch = N.chipsDe(M.cartoes[1]).map((x) => x.t);
checa('etiquetas: status, data atrasada em vermelho, prioridade e tags', ch[0] === 'Fazendo' && /1\/1/.test(ch[1]) && N.chipsDe(M.cartoes[1])[1].cor === '#ef4444' && ch.includes('● Alta') && ch.includes('#arte'));
console.log('\n' + ok + ' ok, ' + ruim + ' falha(s)'); process.exit(ruim ? 1 : 0);
