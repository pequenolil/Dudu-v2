'use strict';
/* "Cor da música" (27/12): o botão existia mas nada lia appearance.capa. */
const fs = require('fs'), path = require('path'), Module = require('module');
let ok = 0, falhas = 0; const t = (d, c) => { if (c) { ok++; console.log('  ok  ' + d); } else { falhas++; console.log('  FALHA  ' + d); } };
const CFG = { 'appearance.capa': true };
const _l = Module._load; const env = [];
Module._load = function (req, ...r) {
  if (/config-store$/.test(req)) return { get: (k, d) => (k in CFG ? CFG[k] : d), set: (k, v) => { CFG[k] = v; } };
  if (/[\\/]windows$/.test(req)) return { broadcast: (c, l) => env.push([c, l]) };
  if (/state-store$/.test(req)) return { get: () => 'aero' };
  if (/bar-look$/.test(req)) return { buildLook: (e) => ({ estilo: e, cor: require('../src/main/features/capa-cor').cor() }) };
  return _l.call(this, req, ...r);
};
const C = require('../src/main/features/capa-cor');
const px = (r, g, b) => [b, g, r, 255];
const img = [].concat(...Array(60).fill(px(230, 40, 40)), ...Array(40).fill(px(20, 20, 20)), ...Array(30).fill(px(240, 240, 240)));
const cor = C.corDe(Uint8Array.from(img), 130, 1);
t('acha a cor viva da capa (ignora preto e branco)', /^#e[0-9a-f]2[0-9a-f]2[0-9a-f]$/.test(cor) || cor === '#e62828', cor);
C.poe('#3366ff');
t('com a opção ligada a barra recebe a cor da capa', C.cor() === '#3366ff' && env.some((e) => e[0] === 'cmd:theme' && e[1].cor === '#3366ff'));
CFG['appearance.capa'] = false;
t('desligada: volta para a cor escolhida', C.cor() === null);
Module._load = _l;
const R = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
t('os visuais usam a cor da capa (barra, mascote, Aparência) e o gadget manda a cor', /capa-cor'\)\.cor\(\)/.test(R('src/main/utils/bar-look.js')) && /capa-cor'\)\.cor\(\)/.test(R('src/main/index.js')) && /capa-cor'\)\.poe\(url\)/.test(R('src/main/ipc/janelas-send.js')) && /capa-cor'\)\.iniciar\(\)/.test(R('src/main/index.js')));
console.log(`\n${ok} ok, ${falhas} falha(s)`); process.exit(falhas ? 1 : 0);
