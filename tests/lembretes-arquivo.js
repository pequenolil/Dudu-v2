'use strict';
/**
 * Lembretes em arquivo (fase 0, parte 1) — src/main/features/lembretes-arquivo.js + o load/save do quadro (notes.html):
 * grava atômico com .bak, lê o .bak se o arquivo estragar, recusa lixo, junta gravações seguidas; o quadro migra do
 * localStorage na 1ª vez SEM apagar o localStorage e continua gravando os dois.
 *   node tests/lembretes-arquivo.js   (roda também no `npm test`)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const RAIZ = path.resolve(__dirname, '..');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-lemb-'));
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { app: { getPath: () => DIR }, ipcMain: { on() {}, removeAllListeners() {} }, BrowserWindow: { fromWebContents: () => ({}) } };
  return original.call(this, req, parent, ...r);
};

let ok = 0, falhas = 0;
const checa = (nome, cond, det) => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const L = require(path.join(RAIZ, 'src/main/features/lembretes-arquivo'));
  L._teste.setDir(DIR);
  const F = path.join(DIR, 'lembretes.json');

  console.log('1) Arquivo');
  let r = L.ler();
  checa('sem arquivo: tarefas null (o quadro usa o localStorage)', r.ok && r.tarefas === null && r.existe === false);
  checa('recusa o que não é lista', L.gravar({ a: 1 }) === false && L.gravar('x') === false);
  L.gravar([{ id: 'a', name: 'Água' }]); L.gravar([{ id: 'a', name: 'Água' }, { id: 'b', name: 'Alongar' }]);
  checa('gravação na fila: ler já devolve a mais nova', L.ler().tarefas.length === 2);
  await dorme(500);
  const o = JSON.parse(fs.readFileSync(F, 'utf8'));
  checa('juntou as duas gravações em uma; formato { versao, salvo, tarefas }', o.versao === 1 && o.tarefas.length === 2 && !!o.salvo && !fs.existsSync(F + '.tmp'));
  L.gravar([{ id: 'c', name: 'Desenhar' }]); L._teste.gravaAgora();
  checa('a versão anterior fica no .bak', JSON.parse(fs.readFileSync(F + '.bak', 'utf8')).tarefas.length === 2 && JSON.parse(fs.readFileSync(F, 'utf8')).tarefas[0].id === 'c');
  fs.writeFileSync(F, '{ estragado');
  r = L.ler();
  checa('arquivo estragado: usa o .bak', r.deBak && r.tarefas.length === 2);
  fs.writeFileSync(F + '.bak', 'lixo');
  r = L.ler();
  checa('os dois estragados: tarefas null e existe=true (o quadro volta ao localStorage e regrava)', r.tarefas === null && r.existe === true);
  L.gravar([1, null, { id: 'd' }, [2]]); L._teste.gravaAgora();
  checa('itens que não são objeto saem', JSON.parse(fs.readFileSync(F, 'utf8')).tarefas.length === 1);
  L.gravar([{ id: 'e' }]); L.parar();
  checa('ao fechar o Du-Du, grava o pendente na hora', JSON.parse(fs.readFileSync(F, 'utf8')).tarefas[0].id === 'e');

  console.log('2) Quadro (notes.html): migração e reserva');
  const html = fs.readFileSync(path.join(RAIZ, 'src/renderer/notes.html'), 'utf8');
  const m = /  var ARQ=window\.api&&window\.api\.lembretes;[\s\S]*?function save\(\)\{[^\n]*\n/.exec(html);
  checa('o quadro lê pelo arquivo e grava nos dois', !!m);
  const roda = (lsInicial, arqLer) => {
    const ls = Object.assign({}, lsInicial), gravados = [];
    const localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); } };
    const window = { api: { lembretes: { ler: arqLer, gravar: (t) => gravados.push(JSON.parse(JSON.stringify(t))) } } };
    const f = new Function('window', 'localStorage', 'var KEY="lembretes-v1",tasks=[];' + m[0] + ';load();var antes=JSON.parse(JSON.stringify(tasks));tasks.push({id:"novo"});save();return {antes:antes,tasks:tasks};');
    const res = f(window, localStorage);
    return { ls, gravados, res };
  };
  const velhos = JSON.stringify([{ id: 'x', name: 'Beber água' }, { id: 'y', name: 'Escondido', hidden: true }]);
  let t = roda({ 'lembretes-v1': velhos }, () => ({ ok: true, existe: false, tarefas: null }));
  checa('1ª vez: lê o localStorage e já grava o arquivo (migração)', t.res.antes.length === 1 && t.gravados.length === 2 && t.gravados[0][0].id === 'x');
  checa('o localStorage NÃO é apagado e continua sendo gravado junto', JSON.parse(t.ls['lembretes-v1']).some((x) => x.id === 'novo'));
  t = roda({ 'lembretes-v1': velhos }, () => ({ ok: true, existe: true, tarefas: [{ id: 'z', name: 'Do arquivo' }] }));
  checa('com arquivo: vale o arquivo (não o localStorage)', t.res.antes.length === 1 && t.res.antes[0].id === 'z' && t.gravados.length === 1);
  t = roda({ 'lembretes-v1': velhos }, () => { throw new Error('sem main'); });
  checa('sem resposta do Du-Du: segue com o localStorage como antes', t.res.antes.length === 1 && t.res.antes[0].id === 'x' && t.gravados.length === 1);

  console.log('3) Backup');
  const bk = fs.readFileSync(path.join(RAIZ, 'src/main/features/backup.js'), 'utf8');
  checa('restaurar um backup antigo (sem lembretes.json) guarda o arquivo atual e o quadro refaz do localStorage restaurado', /!z\.entradas\.some\(\(en\) => en\.nome === 'lembretes\.json'\)/.test(bk));
  const ix = fs.readFileSync(path.join(RAIZ, 'src/main/index.js'), 'utf8');
  checa('o canal liga antes de criar as janelas e grava ao fechar', ix.indexOf("require('./features/lembretes-arquivo').iniciar()") < ix.indexOf('windows.createAll();') && /lembretes-arquivo'\)\.parar\(\)/.test(ix));

  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (_) {}
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.log('  FALHA ERRO NO TESTE: ' + (e && e.stack)); process.exit(1); });
