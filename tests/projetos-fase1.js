'use strict';
/**
 * Projetos, fase 1 (27/12): listas viram projetos (desc, prazo, status, meta do diário) e tarefas ganham estado
 * (a fazer/fazendo/feito), prazo, prioridade, subtarefas e nota; começar/terminar entra no registro do diário.
 * Dados antigos continuam valendo (o "feita" que o resto do Du-Du usa acompanha o estado).
 *   node tests/projetos-fase1.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const st = { 'guarda.listas': [{ id: 'l1', nome: 'Curta', cor: '#4d8dff', ico: '🎨' }], 'guarda.tarefas': [{ id: 't1', texto: 'Roteiro', feita: true, lista: 'l1' }, { id: 't2', texto: 'Storyboard', feita: false, lista: 'l1' }] };
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { BrowserWindow: { getAllWindows: () => [] } };
  if (/state-store$/.test(req)) return { get: (k, d) => (k in st ? JSON.parse(JSON.stringify(st[k])) : d), set: (k, v) => { st[k] = JSON.parse(JSON.stringify(v)); } };
  if (/\/diary$/.test(req)) return { metas: () => [{ titulo: 'Fazer um curta' }], autoLog() {} };
  if (/\/modos$/.test(req)) return { ler: () => ({}) };
  return original.call(this, req, parent, ...r);
};
const T = require(path.join(RAIZ, 'src/main/features/tarefas.js'));   // o mock fica até o fim: o diário é lido na hora
const log = [];
T._setDiario((tipo, x) => log.push(tipo + ': ' + x));
const tar = (d, id) => d.tarefas.find((t) => t.id === id);
let d = T.dados();
checa('dados antigos: estado vem do "feita"', tar(d, 't1').estado === 'feito' && tar(d, 't2').estado === 'afazer');
checa('a janela recebe as metas do diário e o dia de hoje', d.metas[0] === 'Fazer um curta' && /^\d{4}-\d{2}-\d{2}$/.test(d.hoje));
d = T.op({ op: 'estado', id: 't2', v: 'fazendo' });
checa('arrastar para "Fazendo"', tar(d, 't2').estado === 'fazendo' && !tar(d, 't2').feito && /começou “Storyboard” — Curta/.test(log.join('|')), log.join('|'));
d = T.op({ op: 'estado', id: 't2', v: 'feito' });
checa('arrastar para "Feito" marca como feita e anota no diário', tar(d, 't2').feito && /terminou “Storyboard” — Curta/.test(log.join('|')));
d = T.op({ op: 'feito', id: 't2', v: false });
checa('desmarcar volta para "A fazer"', tar(d, 't2').estado === 'afazer' && !tar(d, 't2').feito);
d = T.op({ op: 'prazo', id: 't2', v: '2027-01-15' }); d = T.op({ op: 'prio', id: 't2', v: 2 }); d = T.op({ op: 'nota', id: 't2', v: 'ver refs' });
checa('prazo, prioridade e nota', tar(d, 't2').prazo === '2027-01-15' && tar(d, 't2').prio === 2 && tar(d, 't2').nota === 'ver refs');
d = T.op({ op: 'prazo', id: 't2', v: 'amanhã' });
checa('prazo inválido apaga em vez de gravar lixo', !tar(d, 't2').prazo);
d = T.op({ op: 'subAdd', id: 't2', t: 'cena 1' });
const sid = tar(d, 't2').subs[0].id;
d = T.op({ op: 'subFeito', id: 't2', sid, v: true });
checa('subtarefas', tar(d, 't2').subs.length === 1 && tar(d, 't2').subs[0].f === true);
d = T.op({ op: 'subDel', id: 't2', sid });
checa('tirar subtarefa', tar(d, 't2').subs.length === 0);
d = T.op({ op: 'lproj', id: 'l1', desc: 'Animação de 1 min', prazo: '2027-03-30', status: 'concluido', meta: 'Fazer um curta' });
const l = d.listas[0];
checa('dados do projeto', l.desc === 'Animação de 1 min' && l.prazo === '2027-03-30' && l.status === 'concluido' && l.meta === 'Fazer um curta');
checa('concluir o projeto entra no diário', /concluiu o projeto “Curta”/.test(log.join('|')));
d = T.op({ op: 'estado', id: 't2', v: 'qualquer' });
checa('estado desconhecido é ignorado', tar(d, 't2').estado === 'afazer');
const h = fs.readFileSync(path.join(RAIZ, 'src/renderer/tarefas.html'), 'utf8');
checa('janela: botões Listas/Quadro, 3 colunas que aceitam arrastar e o detalhe da tarefa', /id="vQ"/.test(h) && /\["afazer","fazendo","feito"\]/.test(h) && /op:"estado"/.test(h) && /function detalhe\(t\)/.test(h));
Module._load = original;
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
