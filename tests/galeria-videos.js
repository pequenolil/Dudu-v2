'use strict';
/**
 * Galeria (28/12): vídeos dentro da Galeria e pasta do Pinterest pelo link.
 *   node tests/galeria-videos.js
 */
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..');
const L = (p) => fs.readFileSync(path.join(R, p), 'utf8');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) ok++; else { ruim++; console.log('FALHA', n, d || ''); } };
const V = require(path.join(R, 'src/main/features/galeria/videos.js'));
checa('vídeo: mp4, webm, mov e mkv entram; imagem não', V.EXT_VID.test('a.MP4') && V.EXT_VID.test('a.webm') && V.EXT_VID.test('a.mov') && V.EXT_VID.test('a.mkv') && !V.EXT_VID.test('a.png'));
const inf = V._info('  Duration: 00:01:02.50, start: 0\n  Stream #0:0: Video: h264 (High), yuv420p, 1920x1080 [SAR 1:1], 30 fps\n      rotate          : 90\n');
checa('vídeo: lê tamanho, duração e vídeo em pé', inf.w === 1080 && inf.h === 1920 && inf.dur === 62.5, JSON.stringify(inf));
const im = L('src/main/features/galeria/imagem.js'), ix = L('src/main/features/galeria/index.js');
checa('miniatura de vídeo nunca pela do Windows (ffmpeg fora do Du-Du)', /EXT_VID\.test\(String\(caminho/.test(im) && im.indexOf("require('./videos').quadro") < im.indexOf('createThumbnailFromPath'));
checa('a Galeria acha vídeos nas pastas e guarda vídeo e duração', /_vid\(\)\.EXT_VID\.test\(e\.name\)/.test(ix) && /item\.video = true; item\.dur = dur/.test(ix) && /video: !!i\.video/.test(ix));
checa('1ª vez com vídeos olha todas as pastas', /!d\.__videos/.test(ix) && /agora\.__videos = 1/.test(ix));
checa('aba Vídeos filtra no índice', /q\.video === true && !i\.video/.test(ix) && /b\('Vídeos'/.test(L('src/renderer/galeria.js')));
const gj = L('src/renderer/galeria.js'), gh = L('src/renderer/galeria.html'), ipc = L('src/main/features/galeria/ipc.js'), pre = L('src/preload/preload.js');
checa('grade: selo ▶ com duração e toca sem som ao parar o mouse', /class: 'vidS'/.test(gj) && /vv\.muted = true/.test(gj));
checa('visualizador toca o vídeo (id do índice → arquivo, só se for vídeo)', /id="lbVid"/.test(gh) && /G\.videoSrc\(i\.id\)/.test(gj) && /if \(!i \|\| !i\.video\) return ''/.test(ipc) && /videoSrc: \(id\) =>/.test(pre));
/* Pinterest: com a internet de mentira */
const P = require(path.join(R, 'src/main/features/galeria/pinterest-pasta.js'));
checa('link: pasta, seção e perfil; outro site não', !!P.caminhoDoLink('https://br.pinterest.com/lucas/carros/') && P.caminhoDoLink('https://www.pinterest.com/lucas/').perfil && !P.caminhoDoLink('https://x.com/a/b'));
const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4ad0000000049454e44ae426082', 'hex');
const resp = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o) });
P._setNet(async (u) => {
  if (/BoardResource/.test(u)) return resp({ resource_response: { data: { id: 'B1', name: 'Refs: de Carro?', pin_count: 2, section_count: 0, url: '/lucas/carros/' } } });
  if (/BoardFeedResource/.test(u)) return resp({ resource_response: { data: [1, 2].map((i) => ({ id: '9000000' + i, type: 'pin', images: { orig: { url: 'https://i.pinimg.com/originals/a/' + i + '.png' } }, title: 'Carro ' + i })), bookmark: '-end-' } });
  return { ok: false, status: 404, text: async () => '' };
});
require(path.join(R, 'src/main/features/galeria/baixaImagem.js'))._setFetch(async () => ({ ok: true, status: 200, headers: { get: () => String(png.length) }, body: [png] }));
const raiz = fs.mkdtempSync(path.join(require('os').tmpdir(), 'pin-'));
P.importar('https://br.pinterest.com/lucas/carros/', { raiz }).then((r) => {
  const pasta = path.join(raiz, 'Pinterest', 'Refs de Carro');
  checa('baixa as imagens com o id do pin e o _pins-001.json (nome de pasta limpo)', r.ok && r.novos === 2 && fs.existsSync(path.join(pasta, '90000001.png')) && fs.existsSync(path.join(pasta, '_pins-001.json')), JSON.stringify(r));
  const j = JSON.parse(fs.readFileSync(path.join(pasta, '_pins-001.json'), 'utf8'));
  checa('_pins: título e link do pin, no formato da extensão', j.fonte === 'pinterest' && j.pins[0].titulo === 'Carro 1' && /\/pin\/90000001\//.test(j.pins[0].pin));
  checa('Pastas: botão "Pasta do Pinterest" e soltar o link baixa', /＋ Pasta do Pinterest/.test(gj) && /ehPastaPin\(url\)\) \{ pedePinterest\(url\)/.test(gj) && /'galeria:pinterestPasta'/.test(ipc));
  fs.rmSync(raiz, { recursive: true, force: true });
  console.log(ok + ' ok, ' + ruim + ' falha(s)');
  process.exit(ruim ? 1 : 0);
});
