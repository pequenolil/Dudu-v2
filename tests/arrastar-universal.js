'use strict';
/**
 * Arrastar universal (src/main/features/arrastar-universal.js) — sem Electron de verdade:
 * a faixa vai para a borda certa (esquerda/direita, com mais de um monitor), o painel só aceita pedidos dele mesmo,
 * salvar aceita arquivo, bytes e endereço, recusa o que não é imagem e pasta inválida, e lembra as pastas usadas.
 *   node tests/arrastar-universal.js   (roda também no `npm test`)
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const Module = require('module');

const RAIZ = path.resolve(__dirname, '..');
const UD = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-arr-'));
const noop = () => undefined;
let DISPLAYS = [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
const handlers = {}, ouvintes = {};
const janelas = [];
class FakeWin {
  constructor(o) { this.o = o; this.b = { x: o.x || 0, y: o.y || 0, width: o.width, height: o.height }; this.vis = false; this.destr = false; this.webContents = { isLoading: () => false, send: (c, d) => { this.enviado = [c, d]; }, once: noop }; janelas.push(this); }
  setAlwaysOnTop() {} setMenu() {} loadFile() { return Promise.resolve(); } once() {} on() {}
  setBounds(b) { this.b = b; } getBounds() { return this.b; } showInactive() { this.vis = true; } hide() { this.vis = false; }
  isVisible() { return this.vis; } isDestroyed() { return this.destr; } destroy() { this.destr = true; }
  static fromWebContents(wc) { return janelas.find((w) => w.webContents === wc) || (wc && wc.deDu ? { getBounds: () => ({ x: 1500, y: 600, width: 420, height: 460 }) } : null); }
}
const electron = {
  app: { isPackaged: false, getPath: () => UD, getVersion: () => '0.0.0', on: noop, getAppPath: () => RAIZ },
  safeStorage: { isEncryptionAvailable: () => false },
  BrowserWindow: FakeWin,
  ipcMain: { handle: (c, f) => { handlers[c] = f; }, on: (c, f) => { ouvintes[c] = f; }, removeHandler: noop, removeAllListeners: noop },
  screen: { getAllDisplays: () => DISPLAYS, getCursorScreenPoint: () => ({ x: 1600, y: 700 }), getDisplayNearestPoint: () => DISPLAYS[0], on: noop }
};
class FakeStore {
  constructor(o) { this.d = JSON.parse(JSON.stringify((o && o.defaults) || {})); }
  _get(k) { return String(k).split('.').reduce((a, p) => (a == null ? undefined : a[p]), this.d); }
  get(k, def) { const v = this._get(k); return v === undefined ? def : v; }
  set(k, v) { if (typeof k === 'object') { Object.assign(this.d, k); return; } const ps = String(k).split('.'); let o = this.d; ps.slice(0, -1).forEach((p) => { o = o[p] = o[p] || {}; }); o[ps[ps.length - 1]] = v; }
  has(k) { return this._get(k) !== undefined; }
  delete(k) { this.set(k, undefined); }
  onDidChange() {}
  get store() { return this.d; }
}
const salvos = [];
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 7)]);
const ponteFalsa = {
  destinosGaleria: () => [{ id: 'g:QQ', nome: 'Refs', nivel: 0 }, { id: 'g:QkI', nome: 'Poses', nivel: 1 }],
  tipoImagem: (b) => (b && b[0] === 0x89 && b[1] === 0x50 ? 'png' : null),
  salvar: async (b) => { salvos.push(b); return { ok: true, msg: 'Salvo.' }; },
  _pastaDoId: (id) => ({ 'g:QQ': path.join(path.sep, 'gal', 'Refs'), 'g:QkI': path.join(path.sep, 'gal', 'Refs', 'Poses') })[id] || null
};
const ITENS = [
  { id: 'a', fonte: 'pasta', path: path.join(path.sep, 'gal', 'Refs', 'a.png'), add: 1 },
  { id: 'b', fonte: 'pasta', path: path.join(path.sep, 'gal', 'Refs', 'Poses', 'b.png'), add: 5 },
  { id: 'c', fonte: 'pasta', path: path.join(path.sep, 'gal', 'Refs', 'Poses', 'c.png'), add: 3 },
  { id: 'e', fonte: 'eagle', add: 9 }
];
const baixados = [], referers = [];
const original = Module._load;
Module._load = function (req, parent, ...r) {
  const base = path.basename(String(req)).replace(/\.js$/, '');
  if (req === 'electron') return electron;
  if (req === 'electron-store') return FakeStore;
  if (base === 'ponte') return ponteFalsa;
  if (base === 'banco') return { todos: () => ITENS };
  if (base === 'baixaImagem') return { baixar: async (u, op) => { baixados.push(u); referers.push(op && op.referer); return u.includes('ruim') || u.includes('naotem') ? { ok: false, msg: 'Não baixou.' } : { ok: true, buf: PNG, ext: 'png', nome: 'gato.png' }; } };
  return original.call(this, req, parent, ...r);
};

let falhas = 0, ok = 0;
const checa = (nome, cond, det) => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

(async () => {
  const config = require(path.join(RAIZ, 'src/main/config-store'));
  const A = require(path.join(RAIZ, 'src/main/features/arrastar-universal'));

  console.log('1) Faixa da borda');
  let f = A._teste.posFaixa();
  checa('padrão: direita, 1 px, no meio da altura', f.x === 1919 && f.width === 1 && f.height === 624 && f.y === 208, JSON.stringify(f));
  config.set('arrastar.borda', 'esquerda');
  DISPLAYS = [DISPLAYS[0], { bounds: { x: -1280, y: 0, width: 1280, height: 1024 }, workArea: { x: -1280, y: 0, width: 1280, height: 984 } }];
  f = A._teste.posFaixa();
  checa('com um monitor à esquerda: vai para a borda dele (a de verdade)', f.x === -1280, JSON.stringify(f));
  config.set('arrastar.borda', 'direita');
  f = A._teste.posFaixa();
  checa('direita: último pixel do monitor mais à direita', f.x === 1919, JSON.stringify(f));
  DISPLAYS = [DISPLAYS[0]];
  config.set('arrastar.borda', 'esquerda');

  console.log('2) Painel');
  A.iniciar();
  const alvo = janelas.find((w) => w.o.width === 320);
  checa('uma janela só: parada ela é a faixa de 1 px na borda (antes eram duas, ~100 MB cada)', janelas.length === 1 && alvo && alvo.vis && alvo.b.width === 1 && alvo.b.x === 0 && alvo.enviado && alvo.enviado[0] === 'arrastar:modo', JSON.stringify(alvo && alvo.b));
  A.tema({ menus: true, estilo: 'cmin' });
  checa('segue o estilo da barra (troca de tema chega no painel)', alvo.enviado[0] === 'note:theme' && alvo.enviado[1].estilo === 'cmin');
  config.set('arrastar.borda', 'desligado'); A.refazBorda();
  checa('borda desligada: a faixa some (o painel fica pré-carregado para o mascote)', !alvo.vis && !alvo.destr);
  config.set('arrastar.borda', 'esquerda'); A.refazBorda();
  checa('borda ligada de novo: a faixa volta', alvo.vis && alvo.b.width === 1);
  ouvintes['arrastar:entrou']({ sender: { deDu: true } }, 'mascote');
  checa('imagem sobre o mascote (à direita da tela) → painel abre à esquerda dele', alvo.vis && alvo.b.x + 320 <= 1600 && alvo.enviado[0] === 'arrastar:mostra', JSON.stringify(alvo.b));
  alvo.hide();
  config.set('arrastar.mascote', false);
  ouvintes['arrastar:entrou']({ sender: { deDu: true } }, 'mascote');
  checa('mascote desligado nas configurações → não abre', !alvo.vis);
  config.set('arrastar.mascote', true);
  config.set('arrastar.borda', 'esquerda');
  ouvintes['arrastar:entrou']({ sender: { deDu: true } }, 'faixa');
  checa('pela faixa da esquerda → painel encostado na esquerda', alvo.vis && alvo.b.x === 6, JSON.stringify(alvo.b));
  const fora = await handlers['arrastar:salvar']({ sender: {} }, { destino: 'g:QQ', itens: [{ bytes: new Uint8Array(PNG) }] });
  checa('salvar pedido por outra janela é recusado', fora.ok === false && !salvos.length);
  const dest = await handlers['arrastar:destinos']({ sender: alvo.webContents });
  checa('destinos: as pastas da Galeria', dest.pastas.length === 2 && dest.recentes.length === 0);
  checa('cada pasta com quantas imagens (contando as subpastas) e a capa mais nova', dest.pastas[0].n === 3 && dest.pastas[0].capa === 'b' && dest.pastas[1].n === 2 && dest.pastas[1].capa === 'b', JSON.stringify(dest.pastas));

  alvo.hide(); config.set('arrastar.borda', 'direita');
  ouvintes['arrastar:entrou']({ sender: { deDu: true } }, 'faixa');
  checa('pela faixa da direita → painel encostado na direita', alvo.vis && alvo.b.x === 1920 - 320 - 6, JSON.stringify(alvo.b));

  console.log('3) Salvar');
  const arq = path.join(UD, 'minha ref.png'); fs.writeFileSync(arq, PNG);
  let r = await handlers['arrastar:salvar']({ sender: alvo.webContents }, { destino: 'g:QkI', itens: [{ caminho: arq }] });
  checa('arquivo do Explorer: salva com o nome dele', r.ok && salvos[0].destino === 'g:QkI' && salvos[0].titulo === 'minha ref' && Buffer.from(salvos[0].dados, 'base64').equals(PNG) && /Poses/.test(r.msg), JSON.stringify(r));
  checa('a pasta usada vai para "usadas por último"', A.destinos().recentes[0].id === 'g:QkI');
  r = await A.salvar({ destino: 'g:QQ', itens: [{ bytes: new Uint8Array(PNG), nome: 'image.png' }, { url: 'https://site/gato.png' }] });
  checa('imagem sem arquivo (bytes) e endereço (baixa): as duas salvas', r.ok && r.n === 2 && baixados[0] === 'https://site/gato.png' && salvos[2].url === 'https://site/gato.png', JSON.stringify(r));
  const txt = path.join(UD, 'notas.txt'); fs.writeFileSync(txt, 'oi');
  r = await A.salvar({ destino: 'g:QQ', itens: [{ caminho: txt }] });
  checa('arquivo que não é imagem → recusa com explicação', !r.ok && /não é uma imagem/.test(r.msg), JSON.stringify(r));
  r = await A.salvar({ destino: 'g:QQ', itens: [{ caminho: arq }, { caminho: txt }] });
  checa('misturado: salva a imagem e avisa da outra', r.ok && r.n === 1 && /1 não eram imagem/.test(r.msg), r.msg);
  r = await A.salvar({ destino: '../../Windows', itens: [{ caminho: arq }] });
  checa('pasta inválida → recusa', !r.ok && /inválida/.test(r.msg));
  r = await A.salvar({ destino: 'g:QQ', itens: [{ url: 'file:///C:/x.png' }] });
  checa('endereço que não é http/data → recusa', !r.ok);
  r = await A.salvar({ destino: 'g:QQ', itens: [{ caminho: path.join(UD, 'nao-existe.png') }] });
  checa('arquivo que sumiu → recusa', !r.ok && /Não achei/.test(r.msg));

  console.log('4) O que a extensão fazia');
  const I = require(path.join(RAIZ, 'src/main/features/arrastar-info'));
  checa('versões maiores: Pinterest originals, Twitter orig, Reddit i.redd.it, pixiv img-master', I.urlsMaiores('https://i.pinimg.com/236x/a/b.jpg')[0] === 'https://i.pinimg.com/originals/a/b.jpg' && /name=orig/.test(I.urlsMaiores('https://pbs.twimg.com/media/X.jpg?name=small')[0]) && I.urlsMaiores('https://preview.redd.it/abc.png?width=640')[0] === 'https://i.redd.it/abc.png' && I.urlsMaiores('https://i.pximg.net/c/250x250_80_a2/img-master/img/1_p0.jpg')[0] === 'https://i.pximg.net/img-master/img/1_p0.jpg');
  let inf = I.analisa({ html: '<img alt="Image" src="https://pbs.twimg.com/media/X.jpg?format=jpg&amp;name=small">', uriList: 'https://x.com/fulana_art/status/123/photo/1' });
  checa('Twitter: imagem, link do post e @ de quem postou', inf.url === 'https://pbs.twimg.com/media/X.jpg?format=jpg&name=small' && inf.pagina === 'https://x.com/fulana_art/status/123' && inf.artista === '@fulana_art' && inf.titulo === '@fulana_art 123', JSON.stringify(inf));
  inf = I.analisa({ uriList: 'https://www.google.com/imgres?imgurl=https%3A%2F%2Fsite.com%2Fa.png&imgrefurl=https%3A%2F%2Fsite.com%2Fpost' });
  checa('Google Imagens: pega a original, não a miniatura', inf.url === 'https://site.com/a.png' && inf.pagina === 'https://site.com/post', JSON.stringify(inf));
  inf = I.analisa({ html: '<img src="data:image/gif;base64,R0lG" data-src="https://i.pximg.net/c/250x250_80_a2/img-master/img/1_p0.jpg">' });
  checa('imagem preguiçosa (data-src) e Referer do pixiv', /pximg/.test(inf.url) && inf.referer === 'https://www.pixiv.net/', JSON.stringify(inf));
  inf = I.analisa({ html: '<img srcset="https://s/a-300.jpg 300w, https://s/a-1200.jpg 1200w" src="https://s/a-300.jpg">' });
  checa('srcset: pega a maior', inf.url === 'https://s/a-1200.jpg', inf.url);
  checa('DeviantArt: @ do artista pelo link', I.analisa({ uriList: 'https://www.deviantart.com/artista1/art/Dragao-Azul-12345' }).artista === '@artista1');

  salvos.length = 0; baixados.length = 0; referers.length = 0;
  r = await A.salvar({ destino: 'g:QQ', itens: [{ bytes: new Uint8Array(PNG), nome: 'X.jpg' }], meta: { html: '<img src="https://pbs.twimg.com/media/X.jpg?name=small">', uriList: 'https://x.com/fulana_art/status/123/photo/1' } });
  checa('do navegador com o arquivo junto: baixa a versão maior, marca o @ e guarda o post', r.ok && /name=orig/.test(baixados[0]) && salvos[0].artista === '@fulana_art' && salvos[0].pagina === 'https://x.com/fulana_art/status/123' && /name=orig/.test(salvos[0].url) && /@fulana_art/.test(r.msg), JSON.stringify({ r, b: baixados, s: salvos[0] && Object.assign({}, salvos[0], { dados: '…' }) }));
  salvos.length = 0; baixados.length = 0;
  r = await A.salvar({ destino: 'g:QQ', itens: [{ bytes: new Uint8Array(PNG), nome: 'x.jpg' }], meta: { html: '<img src="https://i.pinimg.com/236x/naotem/b.jpg">' } });
  checa('versão maior não existe → fica com a imagem que veio no arraste (sem baixar a pequena de novo)', r.ok && baixados.length === 1 && Buffer.from(salvos[0].dados, 'base64').equals(PNG) && salvos[0].url === 'https://i.pinimg.com/236x/naotem/b.jpg', JSON.stringify(baixados));
  salvos.length = 0; baixados.length = 0; referers.length = 0;
  r = await A.salvar({ destino: 'g:QQ', itens: [{ url: 'https://i.pximg.net/c/250x250_80_a2/img-master/img/1_p0.jpg' }], meta: { uriList: 'https://i.pximg.net/c/250x250_80_a2/img-master/img/1_p0.jpg' } });
  checa('só o endereço (pixiv): baixa a maior com o Referer do pixiv', r.ok && baixados[0] === 'https://i.pximg.net/img-master/img/1_p0.jpg' && referers[0] === 'https://www.pixiv.net/', JSON.stringify({ baixados, referers }));
  salvos.length = 0;
  r = await A.salvar({ destino: 'e:ABC123', nomeDestino: 'Poses', itens: [{ caminho: arq }] });
  checa('pasta do Eagle: aceita (vai pela mesma regra da extensão)', r.ok && salvos[0].destino === 'e:ABC123' && /Poses \(Eagle\)/.test(r.msg), r.msg);
  salvos.length = 0; baixados.length = 0;
  r = await A.salvar({ destino: 'g:QQ', itens: [{ caminho: arq }, { caminho: arq }], meta: { html: '<img src="https://i.pinimg.com/236x/a/b.jpg">' } });
  checa('várias de uma vez: não troca todas pela mesma imagem do link', r.ok && r.n === 2 && baixados.length === 0, JSON.stringify(baixados));

  console.log('5) Junto com a extensão do navegador');
  checa('painel do Du-Du é quem mostra as pastas no navegador (padrão)', A.painelNoNavegador() === true);
  salvos.length = 0; baixados.length = 0;
  A.contexto({ url: 'https://scontent.cdninstagram.com/v/t51/foto123_n.jpg?stp=1080', pagina: 'https://www.instagram.com/p/ABC/', artista: '@desenhista', artistaNome: 'Desenhista', perfil: 'https://www.instagram.com/desenhista/', titulo: '@desenhista ABC' });
  r = await A.salvar({ destino: 'g:QQ', itens: [{ bytes: new Uint8Array(PNG), nome: 'foto.jpg' }], meta: { html: '<img src="https://scontent.cdninstagram.com/v/t51/foto123_n.jpg?stp=640">' } });
  checa('Instagram: o @ e o post vêm da extensão (que viu a página)', r.ok && salvos[0].artista === '@desenhista' && salvos[0].artistaNome === 'Desenhista' && salvos[0].pagina === 'https://www.instagram.com/p/ABC/', JSON.stringify(Object.assign({}, salvos[0], { dados: '…' })));
  salvos.length = 0;
  r = await A.salvar({ destino: 'g:QQ', itens: [{ caminho: arq }], meta: { uriList: 'file:///C:/x/minha%20ref.png' } });
  checa('arquivo do Explorer logo depois não pega o @ do arraste do navegador', r.ok && !salvos[0].artista && !salvos[0].pagina, JSON.stringify(Object.assign({}, salvos[0], { dados: '…' })));
  salvos.length = 0;
  r = await A.salvar({ destino: 'g:QQ', itens: [{ bytes: new Uint8Array(PNG) }], meta: { html: '<img src="https://outro.site/outra.jpg">' } });
  checa('outra imagem (de outro site) também não', r.ok && !salvos[0].artista, JSON.stringify(Object.assign({}, salvos[0], { dados: '…' })));
  config.set('arrastar.noNavegador', 'extensao');
  checa('preferência "bolinhas da extensão": o Du-Du avisa a extensão que não é ele', A.painelNoNavegador() === false);
  alvo.hide();
  A.contexto({ url: 'https://i.pinimg.com/236x/a.jpg', pagina: 'https://www.pinterest.com/pin/1/' });
  ouvintes['arrastar:entrou']({ sender: { deDu: true } }, 'faixa');
  checa('…e enquanto a extensão está arrastando, a borda não abre o painel (sem dois ao mesmo tempo)', !alvo.vis);
  A.contexto({ fim: true });
  ouvintes['arrastar:entrou']({ sender: { deDu: true } }, 'faixa');
  checa('terminou o arraste do navegador: arraste de outro programa abre normal', alvo.vis);
  config.set('arrastar.noNavegador', 'dudu');

  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  try { fs.rmSync(UD, { recursive: true, force: true }); } catch (_) { /* pasta temporária */ }
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('ERRO NO TESTE:', e); process.exit(1); });
