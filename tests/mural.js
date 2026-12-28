'use strict';
/**
 * Mural (Projetos fase 2, 27/12): grava/lê pelo dados.js, limpa o que vem da janela, copia arquivos soltos para a
 * pasta do mural (o original fica), anota imagens novas no diário e liga com Tarefas e a barra.
 *   node tests/mural.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-mural-'));
let abriu = null;
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { app: { getPath: () => TMP } };
  if (/\.\.\/windows$/.test(req)) return { openMural: (id) => { abriu = id; } };
  if (/\.\/tarefas$/.test(req)) return { dados: () => ({ listas: [{ id: 'l1', nome: 'Curta' }] }) };
  return original.call(this, req, parent, ...r);
};
const M = require(path.join(RAIZ, 'src/main/features/mural.js'));
M._teste.base(() => path.join(TMP, 'murais'));
const log = []; M._teste.diario((t, x) => log.push(t + ': ' + x));
let m = M.ler('geral');
checa('mural novo: vazio e com nome', m.novo && m.nome === 'Meu mural' && !m.cartoes.length);
checa('nome do mural de projeto e do quadro de visão', M.nomePadrao('p-l1') === 'Mural: Curta' && M.nomePadrao('visao-2027') === 'Quadro de visão de 2027');
let r = M.gravar('geral', { nome: 'Teste', cartoes: [
  { id: 'a1', tipo: 'nota', x: 10, y: 20, w: 260, texto: 'oi' },
  { id: 'a2', tipo: 'imagem', x: 0, y: 0, w: 280, src: 'file:///C:/x.png' },
  { id: 'a3', tipo: 'coluna', x: 0, y: 0, w: 300, filhos: ['a1', '../mal'] },
  { id: 'a4', tipo: 'link', url: 'javascript:alert(1)' },
  { id: 'a5', tipo: 'virus', x: 0 },
  { id: '../fora', tipo: 'nota' }
], linhas: [{ id: 'l1', de: 'a1', para: 'a2', cor: '#22a35a' }, { id: 'l2', de: 'a1', para: 'nada' }] });
m = M.ler('geral');
checa('grava e lê', r.ok && m.nome === 'Teste' && m.cartoes.length === 4);
checa('tipos desconhecidos e ids estranhos ficam de fora', !m.cartoes.some((c) => c.tipo === 'virus' || c.id === '../fora'));
checa('link sem http não guarda o endereço', !m.cartoes.find((c) => c.id === 'a4').url);
checa('coluna só guarda filhos válidos', JSON.stringify(m.cartoes.find((c) => c.id === 'a3').filhos) === '["a1"]');
checa('setas para cartões que não existem são tiradas', m.linhas.length === 1 && m.linhas[0].cor === '#22a35a');
checa('imagem nova entra no registro do diário', /pôs 1 imagem no mural “Teste”/.test(log.join('|')), log.join('|'));
const orig = path.join(TMP, 'foto teste.png'); fs.writeFileSync(orig, 'png');
r = M.guardaArquivo(orig);
checa('arquivo solto é copiado para a pasta do mural (o original fica)', r.ok && r.imagem && fs.existsSync(orig) && fs.readdirSync(path.join(TMP, 'murais', 'arquivos')).length === 1 && /^file:/.test(r.src));
checa('pasta ou caminho relativo não', !M.guardaArquivo(TMP).ok && !M.guardaArquivo('foto.png').ok);
checa('lista dos murais', M.lista().some((x) => x.id === 'geral' && x.n === 4));
M.gravar('v-capa1', { nome: 'Projeto X', cartoes: [1, 2, 3, 4, 5].map((i) => ({ id: 'c' + i, tipo: 'imagem', x: 0, y: 0, w: 100, src: 'file:///img' + i + '.png' })), linhas: [] });
checa('lista: capa com as 4 primeiras imagens (pastas estilo Pinterest)', (() => { const v = M.lista().find((x) => x.id === 'v-capa1'); return v && v.capas.length === 4 && v.capas[0] === 'file:///img1.png' && v.imagens === 5; })());
checa('apagar: some da lista, vai para a lixeira; o Meu mural apaga e volta vazio', M.apagar('v-capa1').ok && !M.lista().some((x) => x.id === 'v-capa1') && fs.readdirSync(path.join(TMP, 'murais', 'lixeira')).length === 1 && M.apagar('geral').ok && M.ler('geral').cartoes.length === 0);
M.abrir('p-l1');
checa('abrir chama a janela', abriu === 'p-l1');
checa('imagem grande ganha uma cópia leve para mostrar (a original fica guardada)', (() => { M._teste.mini(() => 'file:///leve.jpg'); const o2 = path.join(TMP, 'grande.png'); fs.writeFileSync(o2, 'g'); const r2 = M.guardaArquivo(o2); return r2.src === 'file:///leve.jpg' && /^file:/.test(r2.orig); })());
checa('id filho', /^m-[a-z0-9]+$/.test(M.novoIdFilho()));
checa('o tipo PureRef guarda o .pur original (não copia)', (() => { M.gravar('pr', { cartoes: [{ id: 'p1', tipo: 'pureref', x: 0, y: 0, w: 380, orig: 'C:\\refs\\cena.pur', src: 'file:///x.png' }, { id: 'p2', tipo: 'pureref', orig: 'relativo.pur' }] }); const c = M.ler('pr').cartoes; return c[0].orig === 'C:\\refs\\cena.pur' && !c[1].orig; })() || process.platform !== 'win32');
Module._load = original;
const h = fs.readFileSync(path.join(RAIZ, 'src/renderer/mural.html'), 'utf8');
checa('janela: tela infinita, cartões, setas, colunas, mural dentro de mural, modelos, Galeria', /function zoomEm/.test(h) && /data-novo="coluna"/.test(h) && /id="bSeta"/.test(h) && /PILHA\.push/.test(h) && /semana: \["Semana"/.test(h) && /dudu-asset:\/\/gal\/o\//.test(h));
const t = fs.readFileSync(path.join(RAIZ, 'src/renderer/tarefas.html'), 'utf8'), b = fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8');
checa('Tarefas abre o mural do projeto; "mural" e "quadro de visão" na barra', /mural\.abrir\("p-"\+l\.id\)/.test(t) && /quadro \(\?:de visão/.test(b));
{ const mh = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/mural.html'), 'utf8'), jv = fs.readFileSync(path.join(__dirname, '..', 'src/main/ipc/janelas-v1.js'), 'utf8');
  checa('Nebulosa: Alt + arrastar move a janela (como no PureRef)', /ev\.altKey/.test(mh) && /window\.api\.janela\.pega\(\)/.test(mh) && /ipcMain\.on\('janela:pega'/.test(jv)); }
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* esperado: o Windows às vezes segura a pasta */ }
/* 28/12: cartões dos módulos (desenho, mídia, página, tabela) e comentários sobrevivem ao gravar */
M.gravar('v-mod1', { nome: 'Módulos', cartoes: [
  { id: 'd1', tipo: 'traco', x: 0, y: 0, w: 100, tracos: [{ cor: '#000000', l: 2, P: [[0, 0], [5, 5]], d: 'M0 0L5 5' }], vw: 1, vh: 1 },
  { id: 'v1', tipo: 'midia', x: 0, y: 0, w: 300, kind: 'video', src: 'file:///v.mp4', loop: true, nome: 'v.mp4' },
  { id: 'p1', tipo: 'pagina', x: 0, y: 0, w: 300, titulo: 'Roteiro', texto: 'x'.repeat(50000) },
  { id: 't1', tipo: 'tabela', x: 0, y: 0, w: 560, titulo: 'Tabela', cols: [{ id: 'a', nome: 'Nome', tipo: 'texto' }], linhas: [{ id: 'r1', v: { a: 'oi' } }], ord: { col: 'a', dir: 1 } },
  { id: 'n9', tipo: 'nota', x: 0, y: 0, w: 200, texto: 'com comentário', coment: [{ id: 'm1', t: 1, txt: 'olha isso' }], props: { status: 'Fazendo' }, lixo: () => 1 }
], linhas: [] });
{ const L = M.ler('v-mod1').cartoes, p = Object.fromEntries(L.map((c) => [c.id, c]));
  checa('cartões dos módulos não somem ao gravar (desenho, vídeo, página, tabela)', L.length === 5 && p.d1.tracos[0].P.length === 2 && p.v1.loop === true && p.v1.src === 'file:///v.mp4' && p.p1.texto.length === 50000 && p.t1.linhas[0].v.a === 'oi' && p.t1.ord.col === 'a');
  checa('comentários e propriedades ficam; campo desconhecido não', p.n9.coment[0].txt === 'olha isso' && p.n9.props.status === 'Fazendo' && !('lixo' in p.n9)); }
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
