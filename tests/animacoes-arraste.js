'use strict';
/**
 * Animações dos arrastes (sutis): Galeria (grade e imagem aberta), lista de arquivos da barra e o painel do arrastar
 * universal. O que vai para outro programa "levanta" e pousa quando o Windows avisa que soltou.   node tests/animacoes-arraste.js
 */
const fs = require('fs');
const path = require('path');
const R = (f) => fs.readFileSync(path.join(path.resolve(__dirname, '..'), f), 'utf8');
let ok = 0, falhas = 0;
const checa = (nome, c) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome); } };
const gIpc = R('src/main/features/galeria/ipc.js'), arq = R('src/main/features/busca-arquivos/index.js'), pre = R('src/preload/preload.js');
const gjs = R('src/renderer/galeria.js'), ghtml = R('src/renderer/galeria.html');
const cjs = R('src/renderer/command/renderer.js'), ccss = R('src/renderer/command/styles.css');
const ajs = R('src/renderer/arrastar/alvo.js'), acss = R('src/renderer/arrastar/alvo.css');
checa('main avisa quando soltou (o startDrag do Windows espera o fim)', /startDrag\(\{ file: files\[0\], files, icon \}\);\s*\n(?:[^\n]*soltouNaNebulosa[^\n]*\n)?\s*try \{ e\.sender\.send\('galeria:arrasteFim'\)/.test(gIpc) && /startDrag\(\{ file: c[^\n]*\n(?:[^\n]*soltouNaNebulosa[^\n]*\n)?\s*try \{ e\.sender\.send\('arquivos:arrasteFim'\)/.test(arq));
checa('preload entrega o aviso (galeria e barra)', /onArrasteFim: \(cb\) => \{ ipcRenderer\.removeAllListeners\('galeria:arrasteFim'\)/.test(pre) && /onArquivosArrasteFim: \(cb\)/.test(pre));
checa('Galeria: grade e imagem aberta levantam e pousam', /voar\(ids\.map\(\(x\) => S\.nos\.get\(x\)\)/.test(gjs) && /voar\(\[lbI\]\)/.test(gjs) && /G\.onArrasteFim\(pousar\)/.test(gjs) && /\.card:not\(\.linha\)\.voando \.th\{/.test(ghtml) && /@keyframes pousa\{/.test(ghtml) && /#lbI\.voando\{scale:\.94/.test(ghtml));
checa('Galeria: sem o aviso, pousa sozinha (mexer do mouse ou 8 s)', /_voaT = setTimeout\(pousar, 8000\)/.test(gjs) && /addEventListener\('mousemove', pousar, true\)/.test(gjs));
checa('barra: a linha fica apagadinha enquanto o arquivo está fora e pousa ao soltar', /_voa\(d\);/.test(cjs) && /onArquivosArrasteFim\(_pousa\)/.test(cjs) && /#sg \.it\.fora\{opacity:\.55/.test(ccss) && /@keyframes arqPousa\{/.test(ccss));
checa('painel: pastas em cascata, de dentro descendo, pasta engole a imagem antes do Salvando…', /function cascata\(\)/.test(ajs) && /a\.classList\.add\('caiu'\)/.test(ajs) && /var svT = setTimeout\(function \(\) \{ if \(salvando\) mostra\('Salvando…'/.test(ajs) && /@keyframes engole\{/.test(acss) && /\.filhos\{animation:desce/.test(acss));
checa('reduzir movimento desliga as animações novas', /@media \(prefers-reduced-motion:reduce\)\{[^\n]*#sg \.it\.pousa \.mini\{animation:none\}/.test(ccss) && /body\.entra \*,\.filhos,\.caiu/.test(acss) && /\.card\.voando,#lbI\.voando\{opacity:\.5\}/.test(ghtml));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
