'use strict';
/**
 * Extensão de arrastar (extensao-arrastar/) — sem navegador:
 * versões maiores por site, baixar com o Referer da página quando o site recusa (403), endereço que não é imagem,
 * imagem com carregamento preguiçoso (data-src), miniatura do Google Imagens e o tamanho mínimo.
 *   node tests/extensao-arrastar.js        (roda também no `npm test`)
 */
const path = require('path');
const RAIZ = path.resolve(__dirname, '..');

let falhas = 0, ok = 0;
const checa = (nome, cond, det) => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const noop = () => undefined;

/* chrome falso (o suficiente para carregar os dois scripts) */
const regras = [];
global.chrome = {
  runtime: { id: 'teste', getManifest: () => ({ name: 'x' }), onInstalled: { addListener: noop }, onStartup: { addListener: noop }, onMessage: { addListener: noop }, sendMessage: () => Promise.resolve(null) },
  storage: { local: { get: () => Promise.resolve({}), set: () => Promise.resolve() }, onChanged: { addListener: noop } },
  contextMenus: { removeAll: (f) => f && f(), create: noop, onClicked: { addListener: noop } },
  tabs: { TAB_ID_NONE: -1, sendMessage: () => Promise.resolve() },
  declarativeNetRequest: { updateSessionRules: async (o) => { if (o.removeRuleIds) for (const id of o.removeRuleIds) { const i = regras.findIndex((r) => r.id === id); if (i >= 0) regras.splice(i, 1); } if (o.addRules) regras.push(...o.addRules); }   /* como o Chrome: remove antes de adicionar */ }
};

(async () => {
  console.log('1) Versões maiores');
  const bg = require(path.join(RAIZ, 'extensao-arrastar/background.js'));
  const casos = [
    ['https://i.pinimg.com/236x/ab/cd/ef.jpg', 'https://i.pinimg.com/originals/ab/cd/ef.jpg'],
    ['https://pbs.twimg.com/media/XYZ?format=jpg&name=small', 'https://pbs.twimg.com/media/XYZ?format=jpg&name=orig'],
    ['https://cdna.artstation.com/p/assets/images/images/012/345/678/medium/arte.jpg?123', null],
    ['https://64.media.tumblr.com/abc/def/s640x960/arte.jpg', 'https://64.media.tumblr.com/abc/def/s2048x3072/arte.jpg'],
    ['https://preview.redd.it/arte.jpg?width=640&auto=webp', 'https://i.redd.it/arte.jpg'],
    ['https://i.pximg.net/c/250x250_80_a2/img-master/img/2026/01/01/00/00/00/123_p0_square1200.jpg', 'https://i.pximg.net/img-master/img/2026/01/01/00/00/00/123_p0_square1200.jpg']
  ];
  for (const [de, esp] of casos) {
    const l = bg.urlsMaiores(de);
    if (esp) checa(new URL(de).hostname + ' → ' + esp.slice(0, 60), l[0] === esp && l[l.length - 1] === de, JSON.stringify(l));
  }
  const as = bg.urlsMaiores(casos[2][0]);
  checa('ArtStation: tenta 4k, depois large, depois a original', /\/4k\/arte\.jpg/.test(as[0]) && /\/large\/arte\.jpg/.test(as[1]) && as[2] === casos[2][0], JSON.stringify(as));
  checa('site desconhecido: só o próprio endereço', JSON.stringify(bg.urlsMaiores('https://x.com/a.png')) === JSON.stringify(['https://x.com/a.png']));

  console.log('2) Baixar');
  const pedidos = [];
  let resposta = () => ({ status: 200, ct: 'image/jpeg' });
  global.fetch = async (u) => {
    const comRef = regras.some((r) => r.condition.urlFilter === '|' + u + '|');
    pedidos.push({ u, comRef, ref: comRef ? regras.find((r) => r.condition.urlFilter === '|' + u + '|').action.requestHeaders[0].value : '' });
    const r = resposta(u, comRef);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, headers: { get: () => r.ct }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
  };
  let r = await bg.baixarImagem('https://i.pximg.net/img-original/img/1_p0.png', 'https://www.pixiv.net/artworks/1');
  checa('baixa normal quando o site deixa', r.ok && pedidos.length === 1 && !pedidos[0].comRef);
  pedidos.length = 0;
  resposta = (u, comRef) => (comRef ? { status: 200, ct: 'image/png' } : { status: 403, ct: 'text/html' });
  r = await bg.baixarImagem('https://i.pximg.net/img-original/img/1_p0.png', 'https://www.pixiv.net/artworks/1');
  checa('403 → tenta de novo com o Referer da página (pixiv)', r.ok && pedidos.length === 2 && pedidos[1].comRef && pedidos[1].ref === 'https://www.pixiv.net/', JSON.stringify(pedidos));
  checa('a regra temporária é apagada depois', regras.length === 0, JSON.stringify(regras));
  pedidos.length = 0;
  resposta = (u) => (/originals/.test(u) ? { status: 404, ct: 'text/html' } : { status: 200, ct: 'image/jpeg' });
  r = await bg.baixarImagem('https://i.pinimg.com/236x/ab/cd/ef.jpg', 'https://www.pinterest.com/pin/1/');
  checa('tamanho original não existe (404) → pega o endereço de origem, sem insistir com Referer', r.ok && pedidos.length === 2 && !pedidos[0].comRef && pedidos[1].u === 'https://i.pinimg.com/236x/ab/cd/ef.jpg', JSON.stringify(pedidos.map((x) => x.u + (x.comRef ? ' +ref' : ''))));
  pedidos.length = 0;
  resposta = () => ({ status: 200, ct: 'text/html; charset=utf-8' });
  r = await bg.baixarImagem('https://site.com/foto', 'https://site.com/post');
  checa('o endereço devolve uma página, não imagem → erro claro', !r.ok && /não é uma imagem/.test(r.msg), r.msg);

  console.log('3) Achar a imagem na página');
  global.window = { __duduArrastar: false, addEventListener: noop, AudioContext: function () {} };
  global.document = { addEventListener: noop, title: 'Página', documentElement: null };
  global.location = { href: 'https://www.google.com/search?q=x', hostname: 'www.google.com', pathname: '/search' };
  const ar = require(path.join(RAIZ, 'extensao-arrastar/arrastar.js'));
  const img = (o) => Object.assign({ nodeType: 1, tagName: 'IMG', naturalWidth: 400, naturalHeight: 300, width: 400, height: 300, currentSrc: '', src: '', alt: '', title: '',
    getAttribute(a) { return (this.attrs || {})[a] || null; }, closest(sel) { return sel.startsWith('a') ? this.link || null : null; } }, o);
  const pre = img({ naturalWidth: 1, naturalHeight: 1, width: 300, height: 400, src: 'data:image/gif;base64,R0lGOD', attrs: { 'data-src': '/arte/grande.jpg' } });
  const r1 = ar.imagemDe(pre, null);
  checa('carregamento preguiçoso: pega o data-src (e não descarta por ser 1x1)', r1 && r1.url === 'https://www.google.com/arte/grande.jpg', JSON.stringify(r1));
  const g = img({ naturalWidth: 180, naturalHeight: 120, src: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:abc', link: { getAttribute: () => '/imgres?imgurl=https%3A%2F%2Fsite.com%2Foriginal.png&imgrefurl=x' } });
  const r2 = ar.imagemDe(g, null);
  checa('Google Imagens: usa a imagem original do link (miniatura só para o aviso)', r2 && r2.url === 'https://site.com/original.png' && /gstatic/.test(r2.mini), JSON.stringify(r2));
  checa('ícone pequeno (40x40) não abre o painel', ar.imagemDe(img({ naturalWidth: 40, naturalHeight: 40, width: 40, height: 40, src: 'https://s.com/i.png' }), null) === null);
  const r3 = ar.imagemDe(img({ src: 'https://s.com/a.jpg', currentSrc: 'https://s.com/a-800.jpg', attrs: { srcset: 'https://s.com/a-400.jpg 1x, https://s.com/a-1600.jpg 2x' } }), null);
  checa('srcset: pega a maior', r3 && r3.url === 'https://s.com/a-1600.jpg', JSON.stringify(r3));

  console.log('4) Sem lag');
  const fonte = require('fs').readFileSync(path.join(RAIZ, 'extensao-arrastar/arrastar.js'), 'utf8');
  checa('painel sem backdrop-filter (desfoque refeito a cada quadro)', !/backdrop-filter\s*:/.test(fonte.replace(/\/\*[\s\S]*?\*\//g, '')));
  checa('passar o mouse numa imagem não força buscar tudo de novo', /buscaPastas\(false\);\s*\/\/ sem forçar/.test(fonte));
  checa('dragover calcula no máximo uma vez por quadro', /_overRaf = requestAnimationFrame/.test(fonte));
  const fbg = require('fs').readFileSync(path.join(RAIZ, 'extensao-arrastar/background.js'), 'utf8');
  checa('menu do botão direito só é refeito quando as pastas mudam', /if \(chave === _menuChave\) return;/.test(fbg));

  console.log('5) Painel do Du-Du na frente');
  checa('com o painel do Du-Du ligado, as bolinhas não abrem (a extensão só manda o contexto)', /if \(_painelDudu\) return;/.test(fonte) && /dudu: 'contexto', url: im\.url/.test(fonte));
  checa('no fim do arraste avisa o Du-Du', /dudu: 'contexto', fim: true/.test(fonte));
  const enviados = [];
  global.fetch = async (u, o) => { enviados.push({ u, corpo: o && o.body ? JSON.parse(o.body) : null }); const ola = /\/dudu\/ola$/.test(u); return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => (ola ? { app: 'dudu', pareado: true, painel: true } : { ok: true }) }; };
  const m = await bg.modo();
  checa('modo: o Du-Du diz que o painel dele cuida (ola.painel)', m.painel === true, JSON.stringify(m));
  await bg.contexto({ url: 'https://pbs.twimg.com/media/X?name=orig', pagina: 'https://x.com/a/status/1', artista: '@a', titulo: '@a 1' });
  const ctx = enviados.find((x) => /\/dudu\/contexto$/.test(x.u));
  checa('contexto vai para /dudu/contexto com o artista e o post', ctx && ctx.corpo.artista === '@a' && ctx.corpo.pagina === 'https://x.com/a/status/1', JSON.stringify(ctx));

  /* X: a foto aberta em tela cheia arrasta sem Alt (o X segurava o mousedown) — conferido no Chrome com uma página
     igual à do X: sem a correção o arraste não começa; com ela sai o arquivo (Files) */
  const fs = require('fs');
  const ext14 = fs.readFileSync(path.join(RAIZ, 'extensao-arrastar/arrastar.js'), 'utf8');
  checa('X: a foto aberta arrasta sem Alt (mousedown não chega ao X; camada por cima vira arrastável com a imagem original)',
    /const _noX = /.test(ext14) && /closest\('\[aria-modal="true"\]'\)/.test(ext14) && /window\.addEventListener\('mousedown', _seguraX, true\)/.test(ext14) && /setData\('DownloadURL'/.test(ext14) && /searchParams\.set\('name', 'orig'\)/.test(ext14) && /"version": "1\.4\.0"/.test(fs.readFileSync(path.join(RAIZ, 'extensao-arrastar/manifest.json'), 'utf8')));

  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('ERRO NO TESTE:', e); process.exit(2); });
