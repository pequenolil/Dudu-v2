'use strict';
/**
 * Calendário do Du-Du (features/calendario.js): datas especiais com uma fala por dia (Feliz Natal na véspera…),
 * datas móveis (Páscoa, Carnaval), só a partir das 8h, não repete, tenta de novo se estava no mudo/jogo, e o comando
 * "calendário" da barra.   node tests/calendario.js
 */
const path = require('path');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const st = {}, falas = []; let resposta = { falou: true };
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (/state-store$/.test(req)) return { get: (k, d) => (k in st ? st[k] : d), set: (k, v) => { st[k] = v; } };
  if (/config-store$/.test(req)) return { get: (k, d) => (k === 'user.nickname' ? 'lil' : d) };
  if (/fila-fala$/.test(req)) return { falar: async (t, o) => { falas.push({ t, o }); return resposta; } };
  return original.call(this, req, parent, ...r);
};
const C = require(path.join(RAIZ, 'src/main/features/calendario.js'));   // os falsos ficam até o fim (o módulo carrega na hora)
(async () => {
  const v = C.deHoje(new Date(2026, 11, 24));
  checa('24/12 é a véspera de Natal, com Feliz Natal a todos', v && v.nome === 'Véspera de Natal' && /Feliz Natal/.test(v.fala('Lil')) && /todo mundo/.test(v.fala('Lil')));
  checa('Páscoa e Carnaval de 2027 (28/3 e 9/2)', C.deHoje(new Date(2027, 2, 28)).nome === 'Páscoa' && C.deHoje(new Date(2027, 1, 9)).nome === 'Carnaval');
  checa('dia comum: nada', C.deHoje(new Date(2026, 11, 23)) === null);
  checa('antes das 8h não fala', (await C.verifica(new Date(2026, 11, 24, 7, 30))) === false && !falas.length);
  resposta = { falou: false, motivo: 'mudo' };
  checa('no mudo (ou em jogo) não marca: tenta de novo depois', (await C.verifica(new Date(2026, 11, 24, 9))) === false && !st['calendario.falou']);
  resposta = { falou: true };
  checa('na véspera fala uma vez, com o apelido', (await C.verifica(new Date(2026, 11, 24, 10))) === true && /Feliz véspera de Natal, Lil!/.test(falas[falas.length - 1].t) && falas[falas.length - 1].o.prioridade === 'alerta');
  const n = falas.length;
  checa('não repete no mesmo dia', (await C.verifica(new Date(2026, 11, 24, 15))) === false && falas.length === n);
  checa('no Natal fala de novo (outra data)', (await C.verifica(new Date(2026, 11, 25, 9))) === true);
  const l = C.proximas(3, new Date(2026, 11, 23));
  checa('próximas datas a partir de 23/12: véspera, Natal, véspera de Ano Novo', l.map((x) => x.nome).join('|') === 'Véspera de Natal|Natal|Véspera de Ano Novo' && l[0].em === 1);
  const r = C.comando('calendário');
  checa('barra: "calendário" lista as próximas datas', r && r.ok && /Próximas datas/.test(r.msg) && C.comando('próximas datas') && !C.comando('calendário de provas'));
  Module._load = original;
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
