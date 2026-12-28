'use strict';
/**
 * Busca de imagens e GIFs na internet (features/busca-web.js): lê o JSON de cada site (exemplos no formato real),
 * monta os endereços, filtra o que não é para todos, e busca/baixa com um fetch de mentira.   node tests/busca-web.js
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { falhas++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const W = require(path.join(RAIZ, 'src/main/features/busca-web'));

const ov = W._leOpenverse({ results: [
  { id: 'abc', title: 'Cat', url: 'https://live.staticflickr.com/1/cat.jpg', thumbnail: 'https://api.openverse.org/v1/images/abc/thumb/', width: 800, height: 600, creator: 'Ana', license: 'by', license_version: '2.0', foreign_landing_url: 'https://www.flickr.com/photos/x/1' },
  { id: 'bad', title: 'x', url: 'http://inseguro/x.jpg' }] });
checa('Openverse: lê título, miniatura, licença e ignora http sem s', ov.length === 1 && ov[0].id === 'ov:abc' && ov[0].licenca === 'BY 2.0' && /thumb/.test(ov[0].mini) && ov[0].autor === 'Ana');

const wm = W._leWikimedia({ query: { pages: {
  2: { pageid: 2, index: 2, title: 'File:Mona Lisa.jpg', imageinfo: [{ url: 'https://upload.wikimedia.org/a/Mona_Lisa.jpg', thumburl: 'https://upload.wikimedia.org/thumb/Mona.jpg', width: 1000, height: 1500, descriptionurl: 'https://commons.wikimedia.org/wiki/File:Mona_Lisa.jpg', extmetadata: { Artist: { value: '<a href="x">Leonardo</a>' }, LicenseShortName: { value: 'Public domain' } } }] },
  1: { pageid: 1, index: 1, title: 'File:Doc.pdf', imageinfo: [{ url: 'https://upload.wikimedia.org/doc.pdf' }] } } } });
checa('Wikimedia: tira o "File:" e o HTML do autor, pula PDF', wm.length === 1 && wm[0].titulo === 'Mona Lisa' && wm[0].autor === 'Leonardo' && wm[0].licenca === 'Public domain');

const sb = W._leSafebooru([{ id: 9, directory: '4321', image: 'abcd.png', width: 900, height: 1200, rating: 'general', tags: 'smile running 1girl' }, { id: 10, directory: '1', image: 'x.jpg', rating: 'questionable' }]);
checa('Safebooru: monta imagem e miniatura (.jpg) e só deixa o que é para todos', sb.length === 1 && sb[0].url === 'https://safebooru.org/images/4321/abcd.png' && sb[0].mini === 'https://safebooru.org/thumbnails/4321/thumbnail_abcd.jpg');

const sk = W._leSakuga([{ id: 5, rating: 's', file_url: 'https://www.sakugabooru.com/data/f.mp4', preview_url: 'https://www.sakugabooru.com/data/preview/f.jpg', tags: 'effects fighting yutaka_nakamura', width: 1280, height: 720 }, { id: 6, rating: 'q', file_url: 'https://www.sakugabooru.com/data/q.mp4' }]);
checa('Sakugabooru: só rating safe e reconhece vídeo', sk.length === 1 && sk[0].tipo === 'video' && /yutaka nakamura/.test(sk[0].titulo));

checa('tags de booru: palavras viram tags, aspas juntam com _', W._tagsBooru('Hair Flip "long hair"') === 'hair flip long_hair');
checa('endereços: sakuga sempre com rating:safe, openverse sem conteúdo adulto', /rating%3Asafe/.test(W._url('sakuga', 'run', 1)) && /mature=false/.test(W._url('openverse', 'cat', 2)) && /page=2/.test(W._url('openverse', 'cat', 2)));
checa('booru recebe Referer do próprio site (anti-hotlink); outros não', W._referer('https://www.sakugabooru.com/data/a.mp4') === 'https://www.sakugabooru.com/' && W._referer('https://safebooru.org/images/1/a.png') === 'https://safebooru.org/' && !W._referer('https://upload.wikimedia.org/a.jpg'));
checa('nome do arquivo baixado: limpo e com o id', W._nomeArquivo({ titulo: 'a/b:c?', id: 'sb:9', url: 'https://x/y.PNG?z' }) === 'abc (sb-9).png');

(async () => {
  W._teste.fetch(async (u) => ({ ok: true, status: 200, text: async () => JSON.stringify([{ id: 1, rating: 's', file_url: 'https://www.sakugabooru.com/data/a.gif', preview_url: 'https://www.sakugabooru.com/p.jpg', tags: 'walk' }]) }));
  const r = await W.buscar('sakuga', 'walk', 1);
  checa('buscar: devolve os itens da fonte', r.ok && r.itens.length === 1 && r.itens[0].tipo === 'gif');
  W._teste.fetch(async (u) => /sakugabooru/.test(u) ? { ok: false, status: 503, text: async () => '' } : /safebooru/.test(u) ? { ok: true, status: 200, text: async () => JSON.stringify([{ id: 1, directory: '1', image: 'a.png', rating: 'general', tags: 'run' }]) } : { ok: true, status: 200, text: async () => JSON.stringify({ results: [{ id: 'x', title: 'Run', url: 'https://a/b.jpg' }] }) });
  const t = await W.buscar('todos', 'run', 1);
  checa('Todos: junta as fontes que responderam e avisa a que falhou', t.ok && t.itens.length === 2 && /Sakugabooru/.test(t.msg));
  W._teste.fetch(async () => ({ ok: false, status: 503, text: async () => '' }));
  const e = await W.buscar('openverse', 'cat', 1);
  checa('buscar: erro do site vira mensagem clara', !e.ok && /503/.test(e.msg));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bweb-'));
  W._teste.fetch(async () => ({ ok: true, status: 200, headers: { get: () => '4' }, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer }));
  const b = await W.baixar({ id: 'sb:1', titulo: 'teste', url: 'https://safebooru.org/images/1/a.png' }, dir);
  const b2 = await W.baixar({ id: 'sb:1', titulo: 'teste', url: 'https://safebooru.org/images/1/a.png' }, dir);
  checa('baixar: salva na pasta e não baixa de novo o mesmo', b.ok && fs.readFileSync(b.arquivo).length === 4 && b2.ja);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
