'use strict';
/**
 * "Mandar para…" (features/ponte.js): Galeria/Tarefas/Nebulosa/Diário mandando itens uns para os outros.
 *   node tests/ponte.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { falhas++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const murais = { geral: { id: 'geral', nome: 'Minha nebulosa', cartoes: [{ id: 'a', tipo: 'nota', x: 100, y: 50, h: 0 }], linhas: [] } };
const tarefas = { listas: [{ id: 'l1', nome: 'Casa', status: 'ativo' }], tarefas: [] };
const diario = [], enviados = [], log = [];
let janelaMural = null;
const orig = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { BrowserWindow: { getAllWindows: () => [{ isDestroyed: () => false, webContents: { send: (c, d) => enviados.push([c, d]) } }] } };
  if (/\.\/mural$/.test(req)) return { lista: () => Object.values(murais).map((m) => ({ id: m.id, nome: m.nome })), ler: (id) => murais[id] || { id, nome: 'Nova', cartoes: [], linhas: [] }, gravar: (id, m) => { murais[id] = Object.assign({ id }, m); return { ok: true }; } };
  if (/\.\/tarefas$/.test(req)) return { dados: () => JSON.parse(JSON.stringify(tarefas)), op: (o) => { if (o.op === 'add') tarefas.tarefas.push({ id: 't' + tarefas.tarefas.length, texto: o.texto, lista: o.lista }); if (o.op === 'nota') tarefas.tarefas.find((t) => t.id === o.id).nota = o.v; } };
  if (/\.\/diary$/.test(req)) return { anotarRapido: (t) => { diario.push(t); return { id: 'e' }; }, autoLog: (a, b) => log.push(b) };
  if (/\.\.\/windows$/.test(req)) return { getMural: () => janelaMural };
  return orig.call(this, req, parent, ...r);
};
const P = require(path.join(RAIZ, 'src/main/features/ponte.js'));
const ds = P.destinos('galeria');
checa('destinos: nebulosa, listas de tarefas e diário', ds.some((d) => d.id === 'nebulosa:geral') && ds.some((d) => d.id === 'tarefas:l1') && ds.some((d) => d.id === 'diario'));
checa('não oferece mandar para o próprio programa', !P.destinos('tarefas').some((d) => /^tarefas/.test(d.id)) && !P.destinos('nebulosa').some((d) => /^nebulosa/.test(d.id)));
let r = P.mandar('nebulosa:geral', { tipo: 'imagem', gal: 'abc123', nome: 'gato.png', origem: 'galeria' });
const c = murais.geral.cartoes[1];
checa('imagem da Galeria vira cartão na nebulosa, embaixo do que já tem', r.ok && c && c.tipo === 'imagem' && c.src === 'dudu-asset://gal/o/abc123' && c.y > 50, JSON.stringify(c));
checa('avisa as janelas abertas', enviados.some((e) => e[0] === 'ponte:chegou' && e[1].destino === 'nebulosa'));
r = P.mandar('tarefas:l1', { tipo: 'link', url: 'https://exemplo.com/x', titulo: 'Referência', origem: 'nebulosa' });
checa('link vira tarefa com o endereço na nota', r.ok && tarefas.tarefas[0].texto === 'Referência' && /exemplo\.com/.test(tarefas.tarefas[0].nota || ''), JSON.stringify(tarefas.tarefas));
r = P.mandar('diario', { tipo: 'texto', titulo: 'Ideia', texto: 'Ideia\nfazer um curta', origem: 'tarefas' });
checa('texto entra no diário de hoje com a origem', r.ok && /^\[Tarefas\] Ideia/.test(diario[0]) && /fazer um curta/.test(diario[0]), diario[0]);
janelaMural = { isDestroyed: () => false, webContents: { send: (ch, d) => enviados.push([ch, d]) } };
P.muralAberto('geral');
const nAntes = murais.geral.cartoes.length;
r = P.mandar('nebulosa:geral', { tipo: 'texto', texto: 'oi' });
checa('com a nebulosa aberta, a própria janela põe o cartão (não grava por cima)', r.ok && murais.geral.cartoes.length === nAntes && enviados.some((e) => e[0] === 'mural:recebe' && e[1].cartao.tipo === 'nota'));
checa('recusa destino desconhecido e item vazio', !P.mandar('xyz', { texto: 'a' }).ok && !P.mandar('diario', {}).ok);
checa('não aceita src estranho', !P._limpaItem({ tipo: 'imagem', src: 'javascript:alert(1)' }).src);
const h = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
checa('Galeria, Tarefas, Diário e Nebulosa têm o "Mandar para…"', /mandarPara\(/.test(h('src/renderer/galeria.js')) && /mandarPara\(/.test(h('src/renderer/tarefas.html')) && /mandarPara\(/.test(h('src/renderer/diario.html')) && /ponte\.mandar\(/.test(h('src/renderer/mural.html')));
checa('arrastar da barra/Galeria para a Nebulosa tem a garantia do soltar', /soltouNaNebulosa\(\[c\]\)/.test(h('src/main/features/busca-arquivos/index.js')) && /soltouNaNebulosa\(files\)/.test(h('src/main/features/galeria/ipc.js')) && /aoSoltar\(/.test(h('src/renderer/mural.html')));
checa('Bancada de Animação: imagem abre no GIF ref; texto é recusado', /else if \(d === 'bancada'\) r = _paraBancada\(o\);/.test(h('src/main/features/ponte.js')) && !P.mandar('bancada', { tipo: 'texto', texto: 'oi' }).ok);
checa('barra: "abre a bancada", "gif ref" e "pomodoro de animação"', /abrirAnimatrixApp\(\); return \{ msg: r\.ok \? 'Abrindo a Bancada/.test(h('src/main/ipc/barra.js')) && /pomodoro'\)\.start/.test(h('src/main/ipc/barra.js')));
console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
