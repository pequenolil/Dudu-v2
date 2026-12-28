'use strict';
/* Fish (28/12): o s3-pro-free passou a recusar prosody.volume com HTTP 400. Nos modelos grátis o volume não vai;
 * se o Fish recusar a prosódia mesmo assim, tenta de novo sem ela. */
const path = require('path');
const Module = require('module');
const RAIZ = path.join(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, extra) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (extra ? ' — ' + extra : '')); } };

const cfg = { 'tts.fish.key': 'k', 'tts.fish.voiceId': '0b7c64aaaaaaaaaaaaaaaaaaaaaaaaaa', 'tts.fish.model': 's3-pro-free', 'tts.fishVol': -6 };
const orig = Module._load;
Module._load = function (req, ...a) {
  if (/state-store$/.test(req)) return { get: (k, d) => d, set: () => {} };
  if (req === 'electron') return {};
  if (/config-store$/.test(req)) return { get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; }, normalizaFishVoz: (v) => v };
  return orig.call(this, req, ...a);
};
const C = require(path.join(RAIZ, 'src/main/tts/cloud-provider.js'));
Module._load = orig;

const pedidos = [];
let recusa = null;   // função (body) -> true se o "Fish" recusa
const audio = Buffer.alloc(800, 1);
const resp = (status, txt) => ({ ok: status === 200, status, text: async () => txt, clone() { return resp(status, txt); }, arrayBuffer: async () => audio });
global.fetch = async (url, o) => {
  const b = JSON.parse(o.body); pedidos.push({ modelo: o.headers.model, b });
  if (recusa && recusa(b)) return resp(400, '{"message":"Model s3-pro-free does not support custom prosody volume control (prosody.volume).","status":400}');
  return resp(200, '');
};
const log = console.warn; console.warn = () => {};

(async () => {
  await C.testar('fish');
  checa('modelo grátis: o pedido vai sem prosody.volume (só a velocidade)', pedidos[0].b.prosody && pedidos[0].b.prosody.volume === undefined && typeof pedidos[0].b.prosody.speed === 'number');

  pedidos.length = 0; cfg['tts.fish.model'] = 's3-pro';
  await C.testar('fish');
  checa('modelo pago: o volume continua indo', pedidos[0].b.prosody.volume === -6);

  pedidos.length = 0; cfg['tts.fish.model'] = 's3-pro-free'; recusa = (b) => !!b.prosody;
  const r = await C.testar('fish').then((x) => x, (e) => 'ERRO ' + e.message);
  checa('o Fish recusa a prosódia: tenta de novo sem ela e funciona', /ok/.test(r) && pedidos.length === 2 && pedidos[1].b.prosody === undefined, r);

  console.warn = log;
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
