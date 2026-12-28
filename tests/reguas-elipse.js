'use strict';
/**
 * Régua de elipse (28/12): largura e altura só esticam no próprio eixo, o losango só gira, Shift faz círculo.
 *   node tests/reguas-elipse.js
 */
const fs = require('fs'), vm = require('vm'), path = require('path');
let src = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/bancada/extras/reguas.js'), 'utf8');
src = src.replace(/\}\)\(\);?\s*$/, ';window.__t={alcas:alcas,toque:toque,nova:nova};})();');
const w = { EizouExtras: { registra() {} } }, ctx = { window: w, document: { addEventListener() {} }, console };
vm.createContext(ctx); vm.runInContext(src, ctx);
const T = w.__t, o = { lista: [T.nova('elipse')], cor: '#0a0' }, D = { w: 1000, h: 600 };
const api = { opcoes: () => o, D: () => D, V: () => ({ z: 1 }), mudou() {} };
const r = o.lista[0]; r.c = [0.5, 0.5]; r.ang = 0; r.rx = 0.2; r.ry = 0.1;
let ok = 0, ruim = 0;
const confere = (nome, cond) => { if (cond) { ok++; } else { ruim++; console.log('FALHA', nome); } };
const al = (k) => T.alcas(r, D).find((x) => x.k === k).p;
confere('tem losango de girar', !!T.alcas(r, D).find((x) => x.k === 'g'));
T.toque('down', al('rx'), {}, api); T.toque('move', { x: 750, y: 380 }, {}, api); T.toque('up', {}, {}, api);
confere('largura na diagonal não gira', r.ang === 0 && Math.abs(r.rx - 0.25) < 1e-9);
T.toque('down', al('g'), {}, api); T.toque('move', { x: 500, y: 500 }, {}, api); T.toque('up', {}, {}, api);
confere('losango gira e não muda o tamanho', r.ang === 90 && Math.abs(r.rx - 0.25) < 1e-9);
const y = al('ry'); T.toque('down', y, {}, api); T.toque('move', { x: y.x - 120, y: y.y }, { shiftKey: true }, api); T.toque('up', {}, {}, api);
confere('Shift na altura faz círculo', Math.abs(r.ry - r.rx) < 1e-9);
console.log(ok + ' ok, ' + ruim + ' falha(s)');
process.exit(ruim ? 1 : 0);
