'use strict';
/**
 * Estilo de barra "Asfalto" (HUD de jogo de mundo aberto, 27/12, pedido do Lucas "meio GTA V"): nas duas cópias dos
 * estilos, nos ícones, no leitor, na Aparência, na voz/texto, nos cursores e na roda (fatias coladas).
 *   node tests/estilo-asfalto.js
 */
const fs = require('fs');
const path = require('path');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome); } };
const ler = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');
for (const pasta of ['src/renderer/shared/', 'src/renderer/']) {
  const js = ler(pasta + 'estilos.js'), css = ler(pasta + 'estilos.css');
  checa(pasta + ': na lista, com ícone e cor de cursor', /asfalto:\s+\{ n: 'Asfalto'/.test(js) && /id === 'asfalto'\) T = /.test(js) && /"asfalto":\[/.test(js));
  checa(pasta + ': visual (painel, orbe, campo, lista, balão, menus, progresso, abrir e pensando)', /\[data-sty=asfalto\]\{--a0:/.test(css) && /--orb:radial-gradient/.test(css.slice(css.indexOf('[data-sty=asfalto]'))) && /\[data-sty=asfalto\]\{--nbarbg/.test(css) && /\[data-sty=asfalto\]\{--cgh/.test(css) && /html\.ab\[data-sty=asfalto\]/.test(css) && /html\.bz\[data-sty=asfalto\]/.test(css));
}
checa('ícones da barra (família bloco)', /asfalto: 'bloco'/.test(ler('src/renderer/command/icones.js')));
checa('tema do leitor', /asfalto: \[212, 20\]/.test(ler('src/renderer/leitor/tema.js')) && /asfalto: 2/.test(ler('src/renderer/leitor/tema.js')));
checa('Aparência: no grupo Jogos', /\["Jogos",\["asfalto"/.test(ler('src/renderer/aparencia.html')));
checa('"estilo asfalto" / "mundo aberto" pela barra', /'asfalto': 'asfalto'/.test(ler('src/main/utils/extras.js')) && /'mundo aberto': 'asfalto'/.test(ler('src/main/utils/extras.js')));
checa('roda: fatias coladas, ícones cinza e nome solto', /=== "asfalto" \? 0\.004/.test(ler('src/renderer/roda/index.html')) && /html\[data-sty=asfalto\] #c b/.test(ler('src/renderer/roda/index.html')));
checa('cursores próprios: paleta, prévias e os 17 no cursores.zip', /"asfalto": \{/.test(ler('ferramentas/cursores/pal.json')) &&
  fs.existsSync(path.join(RAIZ, 'src/renderer/cursores/asfalto.png')) && fs.existsSync(path.join(RAIZ, 'src/renderer/cursores/asfalto-espera.png')) &&
  fs.readFileSync(path.join(RAIZ, 'assets/cursores/cursores.zip')).includes('asfalto/Arrow.cur'));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
