'use strict';
/**
 * Barra limpa (estilos.css + estilos.js + Aparência): sem os enfeites empilhados por padrão, com opção de voltar.
 * Mantém as letras em japonês e os glitches; o Frutiger Aqua ganha água com bolhas dentro da barra.
 *   node tests/barra-limpa.js   (roda também no `npm test`)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');

const bloco = (f) => { const s = ler(f); const i = s.indexOf('/* ===== Barra limpa'); return i < 0 ? '' : s.slice(i); };
const b1 = bloco('src/renderer/shared/estilos.css'), b2 = bloco('src/renderer/estilos.css');
checa('as duas cópias do estilos.css têm o bloco da barra limpa, iguais', b1 && b1 === b2);
checa('tira os enfeites soltos e os desenhos de fundo empilhados', /html\.limpo #fora,html\.limpo #foraT\{display:none\}/.test(b1) && /\.limpo:not\(\[data-sty=aurora\]\)[^{]*\.pill::after,\s*\.limpo:not\(\.bz\)[^{]*\.pill::after\{display:none\}/.test(b1));
checa('mantém as letras em japonês e os glitches (não esconde .jp, .jv, #gx, #onom)', !/\.jp|\.jv|#gx|#onom/.test(b1));
checa('Aqua também nas janelas com o estilo (menus, Galeria, Lembretes): água e bolhas por trás do conteúdo', /html\.limpo\.wsty\[data-sty=aqua\] body::before/.test(b1) && /html\.limpo\.nsty\[data-sty=aqua\] #note::after/.test(b1));
checa('o balão do mascote, o aviso de reiniciar e as prévias da Aparência têm a camada da animação (.sw)', /class="sw"/.test(ler('src/renderer/companion/index.html')) && /class="sw"/.test(ler('src/renderer/reiniciar.html')) && /<i class="sw"><\/i>/.test(ler('src/renderer/aparencia.html')));
checa('Aqua: ondas e bolhas animadas, com versão parada para quem pede menos movimento', /aqAgua/.test(b1) && /aqBolhas/.test(b1) && /prefers-reduced-motion/.test(b1));

for (const rel of ['src/renderer/shared/estilos.js', 'src/renderer/estilos.js']) {
  const cls = new Set();
  const el = { style: { setProperty() {}, removeProperty() {} }, setAttribute() {}, removeAttribute() {}, classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); } } };
  const win = { document: { documentElement: { classList: { toggle() {}, add() {}, remove() {} } }, addEventListener() {}, hidden: false } };
  win.window = win;
  vm.runInNewContext(ler(rel), win);
  win.estiloApply(el, { estilo: 'aqua' });
  const padrao = cls.has('limpo');
  win.estiloApply(el, { estilo: 'aqua', limpo: false });
  checa(`${rel}: barra limpa ligada por padrão e desliga com limpo:false`, padrao && !cls.has('limpo'));
}

checa('o tema mandado às janelas leva a opção (bar-look, index, aparência)', /limpo: config\.get\('appearance\.limpo', true\)/.test(ler('src/main/utils/bar-look.js')) &&
  /limpo:\s+config\.get\('appearance\.limpo', true\)/.test(ler('src/main/index.js')) && (ler('src/main/ipc/janelas-v1.js').match(/appearance\.limpo/g) || []).length >= 4);
const ap = ler('src/renderer/aparencia.html');
checa('Aparência tem a caixa "Barra limpa" e salva a escolha', /id="limpo"/.test(ap) && /set\(\{limpo:this\.checked\}\)/.test(ap));

console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
