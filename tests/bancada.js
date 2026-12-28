'use strict';
/**
 * Bancada refeita (27/12): projeto em pasta (json + PNG por célula), salvar só o que mudou, exportar com o ffmpeg,
 * GIF ref, e o mesmo código dentro do Du-Du e sozinho.   node tests/bancada.js
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { falhas++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const B = require(path.join(RAIZ, 'src/main/features/bancada'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banc-'));
B._teste.raiz(dir);
const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6300010000050001', 'hex');
const P = { w: 640, h: 360, fps: 12, camadas: [{ id: 'c1', nome: 'Desenho', vis: true, opac: 1 }, { id: 'c2', nome: 'Cor', vis: false, opac: 0.5 }], quadros: [{ id: 'q1', dur: 1 }, { id: 'q2', dur: 3 }] };
let r = B.salvar('Meu teste', P, { 'q1|c1': png, 'q2|c2': png, 'qX|c1': png }, png);
checa('salva o projeto (json + células + capa)', r.ok && fs.existsSync(path.join(dir, 'Meu teste', 'projeto.json')) && fs.existsSync(path.join(dir, 'Meu teste', 'celulas', 'q1_c1.png')) && fs.existsSync(path.join(dir, 'Meu teste', 'capa.png')), JSON.stringify(r));
checa('célula de quadro que não existe é ignorada', !fs.existsSync(path.join(dir, 'Meu teste', 'celulas', 'qX_c1.png')));
let a = B.abrir('Meu teste');
checa('abre igual: camadas, quadros, duração e células', a.ok && a.projeto.quadros[1].dur === 3 && a.projeto.camadas[1].vis === false && Object.keys(a.celulas).sort().join() === 'q1|c1,q2|c2');
r = B.salvar('Meu teste', P, { 'q2|c2': null });
a = B.abrir('Meu teste');
checa('salvar de novo só mexe no que mudou (null apaga a célula)', r.ok && Object.keys(a.celulas).join() === 'q1|c1' && !fs.existsSync(path.join(dir, 'Meu teste', 'celulas', 'q2_c2.png')));
checa('nome com caracteres proibidos no Windows fica limpo', B.limpaNome('a<b>:c?*') === 'abc' && !B.salvar('', P, {}).ok);
const L = B.lista();
checa('lista os projetos com a capa', L.length === 1 && L[0].nome === 'Meu teste' && L[0].quadros === 2 && /^file:/.test(L[0].capa));
checa('pasta que não é projeto não abre', !B.abrir('nada').ok);
{ const PA = Object.assign({}, P, { quadros: [{ id: 'q1', dur: 1 }], anims: [{ id: 'a1', nome: 'Corre', quadros: [{ id: 'q1', dur: 1 }] }, { id: 'a2', nome: 'Pula', quadros: [{ id: 'p1', dur: 2 }, { id: 'p2', dur: 1 }] }], animAtual: 'a1' });
  const ra = B.salvar('Varias', PA, { 'q1|c1': png, 'p2|c1': png }), aa = B.abrir('Varias');
  checa('várias animações: guarda cada uma com os seus quadros e as células de todas', ra.ok && aa.ok && aa.projeto.anims.length === 2 && aa.projeto.anims[1].quadros.length === 2 && aa.projeto.animAtual === 'a1' && Object.keys(aa.celulas).sort().join() === 'p2|c1,q1|c1'); }
const g = B.argsExport('gif', '/t', 12, '/s/a.gif', 641, 361);
checa('GIF: paleta própria e repete', g.includes('-loop') && /palettegen/.test(g.join(' ')) && g[g.length - 1] === '/s/a.gif');
const m = B.argsExport('mp4', '/t', 24, '/s/a.mp4', 641, 361);
checa('MP4: H.264 com lados pares e veryfast', /pad=642:362/.test(m.join(' ')) && m.includes('libx264') && m.includes('yuv420p') && m.includes('veryfast'));
const wt = B.argsExport('webm', '/t', 12, '/s/a.webm', 640, 360, { transp: true }), wo = B.argsExport('webm', '/t', 12, '/s/a.webm', 640, 360);
checa('WebM: VP9 com transparência só quando pedida', wt.includes('libvpx-vp9') && wt.includes('yuva420p') && wo.includes('yuv420p') && !wo.includes('yuva420p'));
const ap = B.argsExport('apng', '/t', 12, '/s/a.png', 640, 360), gt = B.argsExport('gif', '/t', 12, '/s/a.gif', 640, 360, { transp: true });
checa('APNG repete e GIF transparente corta o alfa', ap.includes('apng') && ap.includes('-plays') && /alpha_threshold/.test(gt.join(' ')));
(async () => {
  const out = path.join(dir, 'pngs');
  const e = await B.exportar('png', [{ png, dur: 2 }, { png, dur: 1 }], 12, out);
  checa('sequência de PNG repete o quadro pela duração', e.ok && fs.readdirSync(out).length === 3);
  const rf = B.lerRef(path.join(dir, 'Meu teste', 'capa.png'));
  checa('GIF ref lê o arquivo para a tela', rf.ok && rf.bytes.length === png.length);
  const leia = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
  const js = leia('src/renderer/bancada/bancada.js'), html = leia('src/renderer/bancada/index.html'), ref = leia('src/renderer/bancada/ref.js');
  let sint = true; try { new Function(js); new Function(ref); } catch (er) { sint = false; }
  checa('a tela da Bancada (bancada.js e ref.js) é JavaScript válido', sint);
  checa('ferramentas: caneta, lápis, aerógrafo, borracha, balde, conta-gotas, laço, retângulo, mover, mão', ['caneta', 'lapis', 'aero', 'borracha', 'balde', 'conta', 'laco', 'ret', 'mover', 'mao'].every((f) => js.includes("['" + f + "'")));
  checa('camadas, quadros com duração, cebola, tocar, desfazer, exportar', /function camadas\(\)/.test(js) && /function duracao\(d\)/.test(js) && /CORES_CEB = \{ rv: \['#e0303a'/.test(js) && /function tocar\(\)/.test(js) && /function desfaz\(\)/.test(js) && /data-exp="gif"/.test(html));
  checa('GIF ref: GIF quadro a quadro, vídeo, trecho, cebola e grade', /new ImageDecoder/.test(ref) && /deVideo/.test(ref) && /rIni/.test(ref) && /rCebola/.test(ref) && /rGrade/.test(ref));
  const win = leia('src/main/windows.js'), idx = leia('src/main/index.js'), pk = JSON.parse(leia('package.json'));
  checa('dentro do Du-Du (janela) e sozinha (npm run bancada / dist:bancada)', /function openBancada\(refs\)/.test(win) && /--bancada/.test(idx) && pk.scripts.bancada === 'electron . --bancada' && fs.existsSync(path.join(RAIZ, 'electron-builder-bancada.yml')) && fs.existsSync(path.join(RAIZ, 'src/bancada-app/main.js')));
  checa('Mandar para… Bancada abre a refeita com a imagem no GIF ref', /openBancada\(\[arq\]\)/.test(leia('src/main/features/ponte.js')));
  fs.rmSync(dir, { recursive: true, force: true });
  { const bj = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/bancada/bancada.js'), 'utf8');
  checa('atalhos de programa de desenho: zoom (rodinha, Ctrl+/-, Ctrl+1, lupa, pinça), tamanho ([ ], Alt+rodinha, Ctrl+Alt+arrastar), círculo do pincel e foco devolvido à tela',
    /function zoomDegrau/.test(bj) && /zoom100\(\)/.test(bj) && /e\.code === 'NumpadAdd'/.test(bj) && /tipo: 'tamanho'/.test(bj) && /function desenhaPincel/.test(bj) && /activeElement\.blur\(\)/.test(bj) && /function toqueMove/.test(bj) && /z: 'zoom'/.test(bj)); }
console.log(`\n${ok} ok, ${falhas} falha(s)`);
  process.exit(falhas ? 1 : 0);
})();
