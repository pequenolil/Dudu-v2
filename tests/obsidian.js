'use strict';
/**
 * Obsidian (27/12): Nebulosa ↔ JSON Canvas, diário e tarefas em Markdown, escolher o vault.
 *   node tests/obsidian.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
let ok = 0, falhas = 0;
const checa = (nome, c) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome); } };
const CFG = {};
const _load = Module._load;
Module._load = function (req, ...r) { if (/config-store$/.test(req)) return { get: (k, d) => (k in CFG ? CFG[k] : d), set: (k, v) => { CFG[k] = v; } }; return _load.call(this, req, ...r); };
const obs = require('../src/main/features/obsidian');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-'));
fs.mkdirSync(path.join(TMP, '.obsidian'));
const img = path.join(TMP, 'fora.png'); fs.writeFileSync(img, Buffer.from('89504e470d0a1a0a', 'hex'));
checa('reconhece o vault (pasta com .obsidian) e recusa pasta que não existe', obs.verifica(TMP).ok && obs.verifica(TMP).temObs && !obs.verifica(path.join(TMP, 'nao-existe')).ok);
const e = obs.definir(TMP);
checa('escolher o vault guarda o caminho', e.ok && CFG['obsidian.vault'] === path.resolve(TMP));

const neb = { id: 'geral', nome: 'Minha nebulosa', cartoes: [
  { id: 'a1', tipo: 'nota', x: 10, y: 20, w: 240, h: 120, texto: 'oi **mundo**', cor: '#ff0000' },
  { id: 'a2', tipo: 'tarefas', x: 300, y: 20, w: 240, h: 0, titulo: 'Fazer', itens: [{ t: 'rascunho', f: true }, { t: 'arte final', f: false, prazo: '2027-01-05' }] },
  { id: 'a3', tipo: 'link', x: 10, y: 200, w: 240, h: 80, url: 'https://example.com' },
  { id: 'a4', tipo: 'imagem', x: 300, y: 200, w: 200, h: 200, src: require('url').pathToFileURL(img).href, nome: 'fora.png' },
  { id: 'a5', tipo: 'mural', x: 600, y: 20, w: 200, h: 100, alvo: 'p-x' }
], linhas: [{ id: 'l1', de: 'a1', para: 'a2', rotulo: 'depois' }] };
const cv = obs.canvasDe(neb, { geral: 'Minha nebulosa', 'p-x': 'Projeto X' }, TMP);
const porId = Object.fromEntries(cv.nodes.map((n) => [n.id, n]));
checa('Canvas: nota vira texto com cor, tarefas viram caixinhas', porId.a1.type === 'text' && porId.a1.color === '#ff0000' && /- \[x\] rascunho/.test(porId.a2.text) && /- \[ \] arte final 📅 2027-01-05/.test(porId.a2.text));
checa('Canvas: link, imagem copiada para anexos e Nebulosa-dentro vira atalho para o outro .canvas', porId.a3.type === 'link' && porId.a4.type === 'file' && fs.existsSync(path.join(TMP, porId.a4.file)) && porId.a5.file === 'Du-Du/Mural/Projeto X.canvas');
checa('Canvas: setas viram ligações com rótulo', cv.edges.length === 1 && cv.edges[0].fromNode === 'a1' && cv.edges[0].label === 'depois' && cv.edges[0].toEnd === 'arrow');
/* volta: Canvas -> Nebulosa */
const volta = obs.nebulosaDeCanvas({ nodes: [
  { id: 'x', type: 'text', x: 0, y: 0, width: 200, height: 100, text: 'uma nota' },
  { id: 'y', type: 'text', x: 0, y: 150, width: 200, height: 100, text: '- [ ] a\n- [x] b' },
  { id: 'z', type: 'link', x: 300, y: 0, width: 200, height: 80, url: 'https://obsidian.md' },
  { id: 'g', type: 'group', x: -20, y: -20, width: 260, height: 300, label: 'Grupo' }
], edges: [{ id: 'e', fromNode: 'x', toNode: 'y', label: 'liga' }] }, TMP);
const tipos = Object.fromEntries(volta.cartoes.map((c) => [c.id, c.tipo]));
checa('trazer do Obsidian: nota, caixinhas viram lista de tarefas, link, grupo vira coluna com os de dentro, ligação vira seta',
  tipos.x === 'nota' && tipos.y === 'tarefas' && tipos.z === 'link' && tipos.g === 'coluna' && volta.cartoes.find((c) => c.id === 'g').filhos.includes('x') && volta.linhas.length === 1 && volta.linhas[0].rotulo === 'liga');
const nd = obs.notaDoDia('2026-12-27', [{ titulo: 'Bancada', texto: 'desenhei', humor: 4, tags: ['arte'], criada: '1' }]);
checa('diário: nota do dia com cabeçalho (data, humor, tags) e #tag', /^---\ndata: 2026-12-27\nhumor: 4\ntags: \["arte"\]/.test(nd) && /## Bancada 🙂/.test(nd) && /#arte/.test(nd));
const nl = obs.notaDaLista({ nome: 'Animação', ico: '🎬', status: 'ativo' }, [{ t: 'storyboard', feito: true }, { t: 'clean', feito: false, prazo: '2027-01-02', prio: 2 }]);
checa('tarefas: cada lista vira nota com - [x] / - [ ], prazo e prioridade', /- \[x\] storyboard/.test(nl) && /- \[ \] clean 📅 2027-01-02 ⏫/.test(nl));
const src = (r) => fs.readFileSync(path.join(__dirname, '..', r), 'utf8');
checa('Configurações → Obsidian (escolher pasta, mandar sozinho, mandar, trazer, abrir) e comando "manda pro obsidian"', /id="obsVault"/.test(src('src/renderer/settings/index.html')) && /id="obsEscolher"/.test(src('src/renderer/settings/index.html')) && /O\.trazer\(\)/.test(src('src/renderer/settings/atalhos.js')) && /obsidian:mandar/.test(src('src/main/ipc/janelas-v1.js')) && /obsidian\$/.test(src('src/main/ipc/barra.js')));
checa('mandar sozinho ao salvar (Nebulosa, diário, tarefas)', /obsidian'\)\.agenda\('nebulosa'\)/.test(src('src/main/features/mural.js')) && /agenda\('diario'\)/.test(src('src/main/features/diary.js')) && /agenda\('tarefas'\)/.test(src('src/main/features/tarefas.js')));
{ const fora = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-fora-')); fs.mkdirSync(path.join(fora, 'meu', '.obsidian'), { recursive: true });
  const vv = obs.verifica(fora); checa('vault numa subpasta (o Obsidian cria assim): acha sozinho', vv.ok && vv.temObs && vv.dentro === path.join(fora, 'meu'));
  try { fs.rmSync(fora, { recursive: true, force: true }); } catch (_) { /* esperado */ } }
/* ---- a volta: mexer no Obsidian traz para o Du-Du ---- */
const lt = obs._lerTarefa('- [x] clean 📅 2027-01-02 ⏫ ✅ 2026-12-27');
checa('lê uma linha de tarefa (com as marcas do plugin Tasks)', lt && lt.feito && lt.t === 'clean' && lt.prazo === '2027-01-02' && lt.prio === 2);
const mesc = obs.mesclaLista('# Lista\n\nminha anotação\n- [ ] storyboard ✅ 2026-12-01\n- [ ] clean\n', [{ id: 't1', t: 'storyboard', feito: true }, { id: 't2', t: 'clean', feito: false }, { id: 't3', t: 'nova', feito: false }]);
checa('mescla: muda só a caixinha, guarda o texto da pessoa e põe a tarefa nova no fim', /minha anotação/.test(mesc) && /- \[x\] storyboard/.test(mesc) && /- \[ \] clean\n- \[ \] nova\n$/.test(mesc));
{
  const ST = { L: [{ id: 'l1', nome: 'Animação' }], T: [{ id: 't1', t: 'storyboard', feito: false, lista: 'l1', prio: 0 }] }, ops = [];
  const dadosT = () => ({ listas: ST.L, tarefas: ST.T.map((t) => Object.assign({}, t)) });
  const E = [{ id: 'e1', data: '2026-12-27', titulo: 'Bancada', texto: 'desenhei', criada: '1' }], salvos = [];
  const fakeT = { dados: dadosT, op: (o) => { ops.push(o); if (o.op === 'add') ST.T.push({ id: 't' + (ST.T.length + 1), t: o.texto, feito: false, lista: o.lista, prio: 0 }); const t = ST.T.find((x) => x.id === o.id); if (t && o.op === 'feito') t.feito = o.v; if (t && o.op === 'prazo') t.prazo = o.v; if (t && o.op === 'prio') t.prio = o.v; return dadosT(); } };
  const fakeD = { todasEntradas: () => E.map((e) => Object.assign({}, e)), salvar: (e) => { salvos.push(e); return e; } };
  const _l2 = Module._load;
  Module._load = function (req, ...r) { if (/[\\/]tarefas$/.test(req) || req === './tarefas') return fakeT; if (/[\\/]diary$/.test(req) || req === './diary') return fakeD; return _l2.call(this, req, ...r); };
  const dT = path.join(TMP, 'Du-Du', 'Tarefas'), dD = path.join(TMP, 'Du-Du', 'Diário');
  fs.mkdirSync(dT, { recursive: true }); fs.mkdirSync(dD, { recursive: true });
  fs.writeFileSync(path.join(dT, 'Animação.md'), '# 🎬 Animação\n\n- [x] storyboard\n- [ ] colorir 📅 2027-01-10 🔼\n');
  fs.writeFileSync(path.join(dD, '2026-12-27.md'), '---\ndata: 2026-12-27\n---\n\npensei numa cena\n\n## Bancada 🙂\n\ndesenhei e pintei\n\n#arte\n');
  const r = obs.puxar();
  const r2 = obs.puxar();
  Module._load = _l2;
  checa('traz do Obsidian: caixinha marcada, tarefa nova com prazo e prioridade', ops.some((o) => o.op === 'feito' && o.id === 't1' && o.v === true) && ST.T.some((t) => t.t === 'colorir' && t.prazo === '2027-01-10' && t.prio === 1));
  checa('traz do Obsidian: texto editado da entrada do diário e o texto solto vira entrada nova', salvos.some((s) => s.id === 'e1' && s.texto === 'desenhei e pintei') && salvos.some((s) => !s.id && s.texto === 'pensei numa cena'), JSON.stringify(salvos));
  checa('não traz de novo o que já trouxe', r.ok && r2.feitos.tarefas === 0 && r2.feitos.diario === 0);
}
checa('botão e comando para trazer do Obsidian, e de olho no vault com "sozinho"', /id="obsPuxar"/.test(src('src/renderer/settings/index.html')) && /'obsidian:puxar'/.test(src('src/main/ipc/janelas-v1.js')) && /puxar\|importa/.test(src('src/main/ipc/barra.js')) && /function vigiar/.test(src('src/main/features/obsidian.js')));
{ const m = { id: 'm1', nome: 'Teste', cartoes: [{ id: 'n1', tipo: 'nota', texto: 'velho', x: 0, y: 0, w: 200, h: 100, estrela: 3 }, { id: 'i1', tipo: 'imagem', src: 'dudu-asset://gal/abc', x: 10, y: 10, w: 100, h: 100 }, { id: 'n2', tipo: 'nota', texto: 'some', x: 5, y: 5, w: 100, h: 50 }], linhas: [] };
  const cv = { nodes: [{ id: 'n1', type: 'text', text: 'novo texto', x: 50, y: 60, width: 220, height: 120 }, { id: 'i1', type: 'file', file: 'Du-Du/Mural/anexos/x.png', x: 300, y: 10, width: 100, height: 100 }, { id: 'n3', type: 'text', text: 'feita no Obsidian', x: 0, y: 300, width: 200, height: 80 }], edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n3', label: 'depois' }] };
  const r = obs.mesclaCanvas(m, cv, TMP), pi = Object.fromEntries(r.cartoes.map((c) => [c.id, c]));
  checa('canvas mexido no Obsidian volta pro mesmo mural: texto e lugar novos, imagem da Galeria e estrela ficam, cartão novo entra, apagado sai',
    pi.n1.texto === 'novo texto' && pi.n1.x === 50 && pi.n1.estrela === 3 && pi.i1.src === 'dudu-asset://gal/abc' && pi.i1.x === 300 && pi.n3 && !pi.n2 && r.linhas.length === 1 && r.linhas[0].rotulo === 'depois'); }
(async () => {
  obs._teste.baixa(async (u) => /manifest/.test(u) ? Buffer.from(JSON.stringify({ id: 'obsidian-local-rest-api', version: '3.2.0' })) : Buffer.from('// js'));
  fs.mkdirSync(path.join(TMP, '.obsidian'), { recursive: true });
  const r = await obs.instalarRest(), L = JSON.parse(fs.readFileSync(path.join(TMP, '.obsidian', 'community-plugins.json'), 'utf8'));
  checa('Instalar Local REST API: baixa para .obsidian/plugins e liga na lista de plugins', r.ok && fs.existsSync(path.join(TMP, '.obsidian', 'plugins', 'obsidian-local-rest-api', 'main.js')) && L.includes('obsidian-local-rest-api'));
  fim();
})();
function fim() {
/* 28/12: imagens da Galeria (dudu-asset://gal/o/<id>) chegam ao Obsidian */
{ const _l3 = Module._load; Module._load = function (req, ...r) { if (req === './galeria') return { caminhoDe: (id) => (id === 'p408' ? 'C:/gal/kai.png' : null), arquivo: () => null, miniaturaArquivo: (id) => 'C:/gal/t/' + id + '.webp' }; return _l3.call(this, req, ...r); };
  const cs = obs._teste.caminhoDeSrc;
  checa('imagem da Galeria: gal/o/<id> acha o arquivo; gal/t/<id> cai na miniatura', cs('dudu-asset://gal/o/p408') === 'C:/gal/kai.png' && cs('dudu-asset://gal/t/zz') === 'C:/gal/t/zz.webp' && cs('dudu-asset://gal/o/nada') === null);
  Module._load = _l3; }
/* 28/12: nome do dia limpo, numa pasta por ano; a data fica nas propriedades */
{ const rd = obs._teste.relDoDia;
  checa('nome do dia: "28 dez · título da 1ª entrada com título", pasta do ano; sem título só "3 jan"', rd('2026-12-28', [{ titulo: '', criada: '1' }, { titulo: 'Grafo do mural', criada: '2' }]) === 'Du-Du/Diário/2026/28 dez · Grafo do mural.md' && rd('2027-01-03', []) === 'Du-Du/Diário/2027/3 jan.md'); }
Module._load = _load;
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* esperado: o Windows às vezes segura a pasta */ }
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
}
