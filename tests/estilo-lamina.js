'use strict';
/**
 * Estilo de barra "Lâmina Verde" (painel verde de console com cartões prata, 23/12): presente nas duas cópias dos
 * estilos (shared/ = barra e janelas; renderer/ = Aparência), nos ícones, no tema do leitor, na Aparência e no
 * comando de voz/texto ("estilo lâmina").   node tests/estilo-lamina.js
 */
const fs = require('fs');
const path = require('path');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome); } };
const ler = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');
for (const pasta of ['src/renderer/shared/', 'src/renderer/']) {
  const js = ler(pasta + 'estilos.js'), css = ler(pasta + 'estilos.css');
  checa(pasta + ': na lista, com ícone e cor de cursor', /lamina:\s+\{ n: 'Lâmina Verde'/.test(js) && /id === 'lamina'\) T = /.test(js) && /"lamina":\[/.test(js));
  checa(pasta + ': visual (painel, orbe, campo, lista, menus, barra de progresso, abrir e pensando)', /\[data-sty=lamina\]\{--a0:/.test(css) && /--orb:radial-gradient/.test(css.slice(css.indexOf('[data-sty=lamina]'))) && /\[data-sty=lamina\]\{--nbarbg:/.test(css) && /\[data-sty=lamina\]\{--cgh:/.test(css) && /html\.ab\[data-sty=lamina\]/.test(css) && /html\.bz\[data-sty=lamina\]/.test(css));
}
checa('ícones da barra (família bloco)', /lamina: 'bloco'/.test(ler('src/renderer/command/icones.js')));
checa('tema do leitor', /lamina: \[100, 80\]/.test(ler('src/renderer/leitor/tema.js')) && /lamina: 6/.test(ler('src/renderer/leitor/tema.js')));
checa('Aparência: no grupo Jogos', /\["Jogos",\[[^\]]*"lamina"/.test(ler('src/renderer/aparencia.html')));
checa('"estilo lâmina" / "lâmina verde" / "console" pela barra', /'lâmina verde': 'lamina'/.test(ler('src/main/utils/extras.js')) && /'console': 'lamina'/.test(ler('src/main/utils/extras.js')));
checa('enfeites (X e arcos) aparecem com a barra limpa ligada', ['src/renderer/shared/estilos.css', 'src/renderer/estilos.css'].every((f) => /:not\(\[data-sty=lamina\]\)(:not\(\[data-sty=\w+\]\))* \.pill::after/.test(ler(f))));
checa('cursores próprios: paleta, prévias e os 17 no cursores.zip', /"lamina": \{/.test(ler('ferramentas/cursores/pal.json')) &&
  fs.existsSync(path.join(RAIZ, 'src/renderer/cursores/lamina.png')) && fs.existsSync(path.join(RAIZ, 'src/renderer/cursores/lamina-espera.png')) &&
  fs.readFileSync(path.join(RAIZ, 'assets/cursores/cursores.zip')).includes('lamina/Arrow.cur'));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
