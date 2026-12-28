'use strict';
/**
 * Diário › títulos automáticos (28/12): entrada sem título ganha um nome curto da IA; título seu nunca é trocado; a
 * janela aberta que manda título vazio não apaga o do Du-Du; texto curto ou diário trancado ficam sem.
 *   node tests/diario-titulos.js
 */
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { ruim++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dia-')), CFG = {}, ST = {};
const _load = Module._load;
Module._load = function (req, ...r) {
  if (req === 'electron') return { app: { getPath: () => TMP, on() {}, isPackaged: false, getVersion: () => '0' }, dialog: {} };
  if (/config-store$/.test(req)) return { get: (k, d) => (k in CFG ? CFG[k] : d), set: (k, v) => { CFG[k] = v; } };
  if (/state-store$/.test(req)) return { get: (k, d) => (k in ST ? ST[k] : d), set: (k, v) => { ST[k] = v; } };
  if (/[\\/]obsidian$/.test(req) || req === './obsidian') return { agenda() {} };
  return _load.call(this, req, ...r);
};
const T = require('../src/main/features/diario-titulos');
const D = require('../src/main/features/diary');
let pedidos = 0; T._usaIA(async (sys, msgs) => { pedidos++; return /beyblade/i.test(msgs[0].content) ? '"Ilustrações de Beyblade para vender."' : 'Título: Um dia tranquilo no parque com amigos e cachorro feliz demais'; });
(async () => {
  checa('arruma: tira aspas, "Título:", ponto final e corta em 8 palavras', T.arruma('"Ilustrações de Beyblade."') === 'Ilustrações de Beyblade' && T.arruma('Título: a b c d e f g h i j').split(' ').length === 8 && T.arruma('') === '');
  const e = D.salvar({ texto: 'Hoje pensei em fazer ilustrações de Beyblade com os personagens para vender na feira.' });
  await T._processa(e.id);
  let x = D.todasEntradas().find((y) => y.id === e.id);
  checa('entrada sem título ganha nome curto', x.titulo === 'Ilustrações de Beyblade para vender' && x.tituloAuto === true, JSON.stringify(x.titulo));
  D.salvar(Object.assign({}, x, { titulo: '' }));   // a janela aberta mandando título vazio
  x = D.todasEntradas().find((y) => y.id === e.id);
  checa('janela aberta com título vazio não apaga o nome do Du-Du', x.titulo === 'Ilustrações de Beyblade para vender');
  D.salvar(Object.assign({}, x, { titulo: 'Meu título' }));
  x = D.todasEntradas().find((y) => y.id === e.id); const antes = pedidos;
  await T._processa(e.id);
  x = D.todasEntradas().find((y) => y.id === e.id);
  checa('título escrito por você fica e desliga o automático', x.titulo === 'Meu título' && !x.tituloAuto && pedidos === antes);
  const c = D.salvar({ texto: 'curtinho' }); await T._processa(c.id);
  checa('texto curto não gasta IA', !D.todasEntradas().find((y) => y.id === c.id).titulo && pedidos === antes);
  const r = D.anotarRapido('fui ao parque com os amigos e levei o cachorro para passear, foi um dia muito bom');
  await T._processa(r.id);
  checa('anotação rápida também ganha nome', /parque/.test(D.todasEntradas().find((y) => y.id === r.id).titulo));
  const n0 = pedidos; const d2 = D.salvar({ texto: 'Mais um texto grande o bastante para precisar de título, sobre beyblade.' });
  const tot = await T.antigas();
  checa('antigas: nomeia as que faltam, uma a uma', tot >= 1 && D.todasEntradas().find((y) => y.id === d2.id).titulo && pedidos > n0);
  checa('poeTituloAuto não troca título seu', D.poeTituloAuto(e.id, 'Outro', 10) === false);
  ST['diary.tituloAuto'] = false; const n1 = pedidos; T.agenda(d2.id);
  checa('dá para desligar', pedidos === n1);
  console.log('\n' + ok + ' ok, ' + ruim + ' falha(s)'); process.exit(ruim ? 1 : 0);
})();
