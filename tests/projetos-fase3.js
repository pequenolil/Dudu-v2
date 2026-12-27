'use strict';
/**
 * Projetos, fases 3 a 5 (27/12): marcos, página do projeto (nota longa, pasta, diário de bordo), visões Hoje e Ano,
 * resumo da manhã / véspera / revisão do mês e os comandos da barra ("o que falta no X", "anota no projeto X: …",
 * "move … para fazendo", "o que vence hoje", "marco do X em 10/03").   node tests/projetos-fase3.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { falhas++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const st = { 'guarda.listas': [{ id: 'l1', nome: 'Curta', cor: '#4d8dff', ico: '🎨', status: 'ativo' }, { id: 'l2', nome: 'Casa', status: 'pausado' }],
  'guarda.tarefas': [{ id: 't1', texto: 'Roteiro', feita: false, lista: 'l1', prazo: '2026-12-26' }, { id: 't2', texto: 'Storyboard', feita: false, lista: 'l1', prazo: '2026-12-28' },
    { id: 't3', texto: 'Animatic', feita: false, lista: 'l1', estado: 'fazendo' }, { id: 't4', texto: 'Lavar louça', feita: false, lista: 'l2', prazo: '2026-12-27' }] };
const cfg = {};
const avisos = [];
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { BrowserWindow: { getAllWindows: () => [] }, app: { getPath: () => require('os').tmpdir() } };
  if (/state-store$/.test(req)) return { get: (k, d) => (k in st ? JSON.parse(JSON.stringify(st[k])) : d), set: (k, v) => { st[k] = JSON.parse(JSON.stringify(v)); } };
  if (/config-store$/.test(req)) return { get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; } };
  if (/\/diary$/.test(req)) return { metas: () => [], autoLog() {} };
  if (/\/modos$/.test(req)) return { ler: () => ({}) };
  return original.call(this, req, parent, ...r);
};
const T = require(path.join(RAIZ, 'src/main/features/tarefas.js'));
let agora = new Date('2026-12-27T07:30:00');
T._teste.setAgora(() => new Date(agora));
T._teste.setAvisa((m) => avisos.push(m));
T._setDiario(() => {});
let d = T.op({ op: 'marco', id: 'l1', d: '2027-03-10', t: 'Estreia' });
d = T.op({ op: 'marco', id: 'l1', d: '2027-01-05', t: 'Animatic pronto' });
const l1 = () => T.dados().listas.find((l) => l.id === 'l1');
checa('marcos ficam em ordem de data', l1().marcos.length === 2 && l1().marcos[0].t === 'Animatic pronto');
T.op({ op: 'marco', id: 'l1', d: 'amanhã', t: 'x' });
checa('marco com data ruim não entra', l1().marcos.length === 2);
T.op({ op: 'marcoDel', id: 'l1', mid: l1().marcos[0].id });
checa('tira marco', l1().marcos.length === 1 && l1().marcos[0].t === 'Estreia');
T.op({ op: 'lproj', id: 'l1', nota: 'ideia longa\nlinha 2', pasta: 'C:\\Projetos\\Curta' });
checa('página do projeto: nota longa e pasta', l1().nota === 'ideia longa\nlinha 2' && l1().pasta === 'C:\\Projetos\\Curta');
T.op({ op: 'lproj', id: 'l1', pasta: 'relativo\\x' });
checa('pasta relativa não entra', l1().pasta === 'C:\\Projetos\\Curta');
const h = T.textoHoje();
checa('resumo: atrasada, vence amanhã, fazendo (projeto pausado fica de fora)', h.atr === 1 && h.amanha === 1 && h.fazendo === 1 && h.hoje === 0 && !/Lavar/.test(h.texto), h.texto);
checa('antes das 8h não avisa', T.resumoDoDia() === null && !avisos.length);
agora = new Date('2026-12-27T09:00:00');
st['tarefas.revisaoMes'] = '2026-12';
const r1 = T.resumoDoDia();
checa('depois das 8h avisa uma vez', avisos.length === 1 && /Roteiro/.test(avisos[0]) && T.resumoDoDia() === null && avisos.length === 1, avisos.join('|'));
agora = new Date('2027-01-02T09:00:00');
st['tarefas.feitasMes'] = { '2026-12': 7 };
T.resumoDoDia();
checa('no começo do mês vem a revisão do mês que passou', /Revisão de dezembro: você terminou 7 tarefas/.test(avisos[1] || ''), avisos[1]);
cfg['projetos.resumo'] = false; agora = new Date('2027-01-03T09:00:00');
checa('dá para desligar o resumo', T.resumoDoDia() === null && avisos.length === 2);
agora = new Date('2026-12-27T10:00:00');
T.op({ op: 'feito', id: 't3', v: true });
checa('terminar conta no mês', st['tarefas.feitasMes']['2026-12'] === 8, JSON.stringify(st['tarefas.feitasMes']));
T.op({ op: 'feito', id: 't3', v: false }); T.op({ op: 'estado', id: 't3', v: 'fazendo' });
const f = T.falta('curta');
checa('"o que falta no Curta" lista as pendentes, fazendo primeiro', f.ok && /Falta em “Curta” \(3\)/.test(f.msg) && /1\. Animatic \(fazendo\)/.test(f.msg), f.msg);
const a = T.anotaProjeto('curta', 'trocar a trilha');
checa('"anota no projeto": vai para a página com data', a.ok && /27\/12\/2026 \d\d:\d\d — trocar a trilha$/.test(l1().nota));
const m = T.moverTarefa('storyboard', 'fazendo');
checa('"move storyboard para fazendo"', m.ok && T.dados().tarefas.find((t) => t.id === 't2').estado === 'fazendo');
checa('"marco do Curta em 10/02"', T.marcoPeloNome('curta', '2027-02-10', 'Trailer').ok && l1().marcos.some((x) => x.t === 'Trailer'));
const leia = (p) => fs.readFileSync(path.join(RAIZ, p), 'utf8');
const html = leia('src/renderer/tarefas.html'), barra = leia('src/main/ipc/barra.js');
checa('janela: visões Hoje e Ano, página do projeto e quadro de visão', /function vistaHoje\(\)/.test(html) && /function vistaAno\(\)/.test(html) && /function pagina\(l\)/.test(html) && /tarefasVisao\(ANO\)/.test(html));
checa('barra: comandos dos projetos', /TF\(\)\.falta\(/.test(barra) && /TF\(\)\.anotaProjeto\(/.test(barra) && /TF\(\)\.moverTarefa\(/.test(barra) && /TF\(\)\.textoHoje\(\)/.test(barra) && /TF\(\)\.marcoPeloNome\(/.test(barra));
/* diário de bordo: entradas com a tag ou o nome do projeto (e nada se estiver trancado) */
const dsrc = leia('src/main/features/diary.js');
checa('diário de bordo respeita o PIN', /function doProjeto\(nome\)[\s\S]{0,80}if \(_travado\(\)\) return \{ trancado: true, itens: \[\] \}/.test(dsrc));
console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
