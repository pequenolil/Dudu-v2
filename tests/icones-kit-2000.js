'use strict';
/**
 * Ícones dos programas para as barras Autômato e Anos 2000 (28/12): todo estilo novo tem desenho para todo programa.
 *   node tests/icones-kit-2000.js
 */
const fs = require('fs'), vm = require('vm'), path = require('path');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', 'src/renderer', f), 'utf8');
const w = {}, ctx = { window: w, document: { getElementById() { return null; }, createElement() { return {}; } }, Image: function () {}, Promise, console, encodeURIComponent };
vm.createContext(ctx); vm.runInContext(R('shared/icones-kit.js'), ctx); vm.runInContext(R('shared/icones-kit-2000.js'), ctx);
let ok = 0, ruim = 0;
const confere = (nome, c) => { if (c) ok++; else { ruim++; console.log('FALHA', nome); } };
const IK = w.IconesKit, ids = Object.keys(IK.PROG_G);
const estilos = ['autom', 'xprosa', 'estrela', 'riacho', 'sigilo', 'penas', 'nanquim', 'indigo', 'galax', 'lilas', 'sepia'];
estilos.forEach((e) => {
  const est = R('shared/estilos.js');
  confere(e + ' existe nos estilos', new RegExp('^\\s*' + e + ':', 'm').test(est));
  const ruins = ids.filter((i) => { const u = IK.programa(e, i); return !/^data:image\/svg\+xml,/.test(u) || /undefined|NaN/.test(decodeURIComponent(u)); });
  confere(e + ': desenho para todos os ' + ids.length + ' programas', ruins.length === 0);
});
confere('roda e dock carregam o jogo novo', ['roda/index.html', 'dock/index.html'].every((f) => /icones-kit-2000\.js/.test(R(f))));
console.log(ok + ' ok, ' + ruim + ' falha(s)');
process.exit(ruim ? 1 : 0);
