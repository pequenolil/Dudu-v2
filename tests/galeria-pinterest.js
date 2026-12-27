'use strict';
/* Galeria no estilo Pinterest (27/12): modo "pin", abas de pastas e a vista Pastas com capas. */
const fs = require('fs'), path = require('path');
const R = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let ok = 0, falhas = 0;
const t = (d, c) => { if (c) { ok++; console.log('  ok  ' + d); } else { falhas++; console.log('  FALHA  ' + d); } };
const js = R('src/renderer/galeria.js'), html = R('src/renderer/galeria.html'), idx = R('src/main/features/galeria/index.js');
t('modo Pinterest é o padrão e entra uma vez pra quem já usava', /lay: 'pin'/.test(js) && /galeria\.pinVisto/.test(js) && /data-lay="pin"/.test(html));
t('cartão pin: botões favoritar, parecidas e Mural sem abrir a imagem', /'data-pa': 'fav'/.test(js) && /'data-pa': 'parecidas'/.test(js) && /'data-pa': 'mural'/.test(js) && /const pb = e\.target\.closest\('\.pb'\)/.test(js));
t('abas em cima da grade (Todos · Pastas · cada pasta)', /id="abas"/.test(html) && /function abas\(\)/.test(js) && /b\('Pastas'/.test(js));
t('vista Pastas com 3 capas, total e quando', /function mostraQuadros/.test(js) && /x\.capas\[k\]/.test(js) && /const quando = /.test(js) && /\.qd \.col\{/.test(html));
t('main: quadros() junta coleções e subpastas e filtra por subpasta', /function quadros\(\)/.test(idx) && /q\.subpasta/.test(idx) && /r\.subpasta = /.test(idx) && /'galeria:quadros'/.test(R('src/main/features/galeria/ipc.js')) && /quadros: \(\) => ipcRenderer\.invoke\('galeria:quadros'\)/.test(R('src/preload/preload.js')));
t('seções automáticas por estilo e tag numa pasta grande, sem mover arquivo', /function secoes\(q\)/.test(idx) && /_GENERICAS/.test(idx) && /function secoesUI/.test(js) && /id="secoes"/.test(html) && /'galeria:secoes'/.test(R('src/main/features/galeria/ipc.js')));
t('aba GIFs e GIF animando ao passar o mouse', /b\('GIFs'/.test(js) && /class: 'gifS'/.test(js) && /im\.src = ORIG\(i\.id\)/.test(js));
{ const m = idx.match(/function _gifAnimado[\s\S]*?\n}\n/); const f = m && new Function('fs', m[0] + ';return _gifAnimado;')(fs);
  t('GIF parado não conta como animado (lê os quadros do arquivo)', f && f(path.join(__dirname, 'fixtures', 'gif-animado.gif')) === true && f(path.join(__dirname, 'fixtures', 'gif-parado.gif')) === false && f(path.join(__dirname, 'fixtures', 'nao-existe.gif')) === null); }
t('GIF: abrir na Bancada (GIF ref) e no Quadros de vídeo', /abrirEm\(id, 'bancada'\)/.test(js) && /abrirEm\(id, 'quadros'\)/.test(js) && /'galeria:abrirEm'/.test(R('src/main/features/galeria/ipc.js')) && /ehArq\(l\)/.test(R('src/renderer/quadros.html')));
t('roda: ações da Bancada e o programa em foco ganha (não a janela de trás)', /bancada: \{ nome: 'Eizou', win: \(\) => _bancada/.test(R('src/main/windows.js')) && /BrowserWindow\.getFocusedWindow\(\)/.test(R('src/main/windows.js')) && /window\.api\.roda\.aoAcao/.test(R('src/renderer/bancada/bancada.js')));
t('Bancada: GIF vira quadros da linha do tempo (camada GIF + Desenho por cima)', /async function gifParaQuadros/.test(R('src/renderer/bancada/bancada.js')) && /data-cmd="gifQuadros"/.test(R('src/renderer/bancada/index.html')));
{ const bj = R('src/renderer/bancada/bancada.js'), rj = R('src/renderer/bancada/ref.js'), bh = R('src/renderer/bancada/index.html'), bc = R('src/renderer/bancada/bancada.css');
  t('Eizou: GIF de referência por baixo do papel (andando junto), fileira de quadros no GIF ref e escolha ao abrir', /id="gifBaixo"/.test(bh) && /quadroNoTempo\(tq/.test(bj) && /function tiraQuadros/.test(rj) && /id="refQuadros"/.test(bh) && /function escolheModoGif/.test(bj));
  t('Eizou: a linha do tempo não alarga a janela (com muitos quadros os painéis sumiam)', /grid-template-columns:minmax\(0,1fr\)/.test(bc)); }
console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
