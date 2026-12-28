'use strict';
/**
 * Mural (28/12): Galeria manda para o mural ABERTO, Ctrl+V/arrastar imagem sem a Galeria, título arrasta.
 *   node tests/mural-colar.js
 */
const path = require('path'), fs = require('fs'), Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { falhas++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };

/* área de transferência do Windows: lista de arquivos copiados (DROPFILES) */
const C = require(path.join(RAIZ, 'src/main/features/mural-colar.js'));
const nomes = 'C:\\a\\gato.png\u0000C:\\b\\cão.jpg\u0000\u0000', cab = Buffer.alloc(20); cab.writeUInt32LE(20, 0); cab.writeUInt32LE(1, 16);
checa('lê todos os arquivos copiados no Explorer', JSON.stringify(C._hdrop(Buffer.concat([cab, Buffer.from(nomes, 'utf16le')]))) === JSON.stringify(['C:\\a\\gato.png', 'C:\\b\\cão.jpg']));
checa('área de transferência sem arquivos não inventa nada', C._hdrop(Buffer.alloc(0)).length === 0 && C._hdrop(Buffer.alloc(30)).length === 0);

/* ponte: 'nebulosa:aberto' vai para o mural da janela */
const murais = { geral: { id: 'geral', nome: 'Meu mural', cartoes: [], linhas: [] }, m2: { id: 'm2', nome: 'Refs do curta', cartoes: [], linhas: [] } };
const enviados = []; let janela = null;
const orig = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { BrowserWindow: { getAllWindows: () => [] } };
  if (/\.\/mural$/.test(req)) return { lista: () => Object.values(murais).map((m) => ({ id: m.id, nome: m.nome })), ler: (id) => murais[id], gravar: (id, m) => { murais[id].cartoes = m.cartoes; return { ok: true }; } };
  if (/\.\/tarefas$/.test(req)) return { dados: () => ({ listas: [], tarefas: [] }), op() {} };
  if (/\.\/diary$/.test(req)) return { anotarRapido: () => ({}), autoLog() {} };
  if (/\.\.\/windows$/.test(req)) return { getMural: () => janela };
  return orig.call(this, req, parent, ...r);
};
const P = require(path.join(RAIZ, 'src/main/features/ponte.js'));
let r = P.mandar('nebulosa:aberto', { tipo: 'imagem', gal: 'x1', nome: 'a.png', origem: 'galeria' });
checa('sem a janela do Mural: vai para o mural principal', r.ok && murais.geral.cartoes.length === 1, JSON.stringify(r));
janela = { isDestroyed: () => false, isVisible: () => true, webContents: { send: (c, d) => enviados.push([c, d]) } };
P.muralAberto('m2');
r = P.mandar('nebulosa:aberto', { tipo: 'imagem', gal: 'x2', nome: 'b.png', origem: 'galeria' });
checa('com o Mural aberto: vai para o mural que está na janela', r.ok && enviados.some((e) => e[0] === 'mural:recebe' && e[1].id === 'm2') && murais.geral.cartoes.length === 1, JSON.stringify(enviados));
checa('“Mandar para…” mostra o mural aberto primeiro', P.destinos('galeria')[0].id === 'nebulosa:aberto' && /Refs do curta/.test(P.destinos('galeria')[0].nome));
const gal = fs.readFileSync(path.join(RAIZ, 'src/renderer/galeria.js'), 'utf8');
checa('o ✨ da Galeria usa o mural aberto', (gal.match(/ponte\.mandar\('nebulosa:aberto'/g) || []).length >= 2 && !/ponte\.mandar\('nebulosa:geral'/.test(gal));

/* mural.html: título arrasta, imagem sem arquivo, Ctrl+V do Windows */
const mh = fs.readFileSync(path.join(RAIZ, 'src/renderer/mural.html'), 'utf8');
checa('título: arrasta pelo texto e edita com clique duplo', /tituloSolto = c && c\.tipo === "titulo"/.test(mh) && /if \(!tituloSolto && \(ev\.target\.isContentEditable/.test(mh) && /c\.tipo === "titulo"\) \{ var tx = cEl\.querySelector\("\.tx"\); if \(tx\) \{ tx\.focus\(\)/.test(mh));
checa('imagem sem arquivo no PC (copiada/arrastada do navegador) vai pelos bytes', /async function poeImagemSolta/.test(mh) && /soltas\.push\(lista\[i\]\)/.test(mh) && /getAsFile\(\)/.test(mh));
checa('Ctrl+V lê arquivos copiados no Explorer pelo Du-Du', /function colaDoWindows/.test(mh) && /colar: \(\) => ipcRenderer\.invoke\('mural:colar'\)/.test(fs.readFileSync(path.join(RAIZ, 'src/preload/preload.js'), 'utf8')) && /'mural:colar'/.test(fs.readFileSync(path.join(RAIZ, 'src/main/ipc/janelas-v1.js'), 'utf8')));

console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
