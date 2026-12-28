'use strict';
/**
 * "Print de vídeo" para o Eizou (28/12): gravar um pedaço da tela → GIF → GIF ref/quadros.
 *   node tests/gravar-tela.js
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const G = require(path.join(RAIZ, 'src/main/features/gravar-tela/index.js'));
const a = G.argsGravar({ x: -1920, y: 0, width: 801, height: 451 }, 5, 12, 'saida.mp4');
const v = (k) => a[a.indexOf(k) + 1];
checa('ffmpeg: grava o desktop (gdigrab) no pedaço certo, inclusive em monitor à esquerda', v('-f') === 'gdigrab' && v('-offset_x') === '-1920' && v('-offset_y') === '0' && v('-i') === 'desktop');
checa('ffmpeg: tamanho par (o codificador exige), 5 s, 12 fps, sem o cursor', v('-video_size') === '800x450' && v('-t') === '5' && v('-framerate') === '12' && v('-draw_mouse') === '0');
for (const f of ['src/renderer/gravar-tela/app.js', 'src/preload/gravar-tela-preload.js']) { let erro = null; try { new vm.Script(fs.readFileSync(path.join(RAIZ, f), 'utf8')); } catch (e) { erro = e.message; } checa(f + ': JavaScript válido', !erro, erro); }
const bi = fs.readFileSync(path.join(RAIZ, 'src/main/features/bancada/index.js'), 'utf8'), pre = fs.readFileSync(path.join(RAIZ, 'src/preload/preload.js'), 'utf8');
checa('Eizou: menu, IPC e preload ligados; o GIF volta pelo caminho do GIF ref', /data-cmd="gravarTela"/.test(fs.readFileSync(path.join(RAIZ, 'src/renderer/bancada/index.html'), 'utf8')) && /'bancada:gravarTela'/.test(bi) && /send\('bancada:ref', \[arq\]\)/.test(bi) && /gravarTela: \(o\) =>/.test(pre));
const w = fs.readFileSync(path.join(RAIZ, 'src/main/windows.js'), 'utf8');
checa('Du-Du: rodela da roda e "gravar tela" na barra', /sub:gt:5/.test(w) && /gravarTelaParaEizou/.test(fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8')));
checa('tempo: 1 s a 2 min, o resto volta para 5 s', G.segundosOk(120) === 120 && G.segundosOk(37) === 37 && G.segundosOk(121) === 5 && G.segundosOk(0) === 5 && G.segundosOk('x') === 5);
checa('cena longa: o GIF fica menor (5 s em 800 px; 2 min a 12 fps bem menor, nunca abaixo de 240)', G.largDoGif(1200, 5, 12) === 800 && G.largDoGif(1200, 120, 12) < 400 && G.largDoGif(1200, 120, 24) === 240);
const ap = fs.readFileSync(path.join(RAIZ, 'src/renderer/gravar-tela/index.html'), 'utf8');
checa('seleção: botões até 2 min e tempo do seu jeito', /data-s="120"/.test(ap) && /id="custom"/.test(ap));
checa('gravações entram na Galeria (pasta Gravações vira pasta dela)', /G\.adicionarPasta\(path\.dirname\(arq\)\)/.test(fs.readFileSync(path.join(RAIZ, 'src/main/features/gravar-tela/index.js'), 'utf8')));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
