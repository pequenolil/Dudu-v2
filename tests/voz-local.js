'use strict';
/* Voz local (28/12): exportar as amostras do XTTS num .zip (sem chaves), importar em outro PC e o nome seguro. */
const path = require('path'), fs = require('fs'), os = require('os');
const Module = require('module');
const RAIZ = path.join(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, extra) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (extra ? ' — ' + extra : '')); } };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vozlocal-'));
const xtts1 = path.join(tmp, 'pc1', 'XTTS'), xtts2 = path.join(tmp, 'pc2', 'XTTS');
fs.mkdirSync(path.join(xtts1, 'speakers', 'gohan'), { recursive: true }); fs.mkdirSync(path.join(xtts1, 'venv', 'Scripts'), { recursive: true });
fs.mkdirSync(path.join(xtts2, 'venv', 'Scripts'), { recursive: true });
fs.writeFileSync(path.join(xtts1, 'speakers', 'gohan_animada.wav'), Buffer.alloc(3000, 7));
fs.writeFileSync(path.join(xtts1, 'speakers', 'gohan', 'extra.wav'), Buffer.alloc(1000, 3));
fs.writeFileSync(path.join(xtts1, 'speakers', 'leia-me.txt'), 'não é áudio');
const zip = path.join(tmp, 'voz.zip');
const cfg = { 'tts.xtts.pythonPath': path.join(xtts1, 'venv', 'Scripts', 'python.exe'), 'tts.xtts.speakerRef': 'gohan_animada', 'tts.speed': 1.1, 'tts.fish.key': 'SEGREDO123' };
const orig = Module._load;
Module._load = function (req, ...a) {
  if (req === 'electron') return { app: { getPath: (k) => path.join(tmp, k) }, dialog: { showSaveDialog: async () => ({ filePath: zip }), showOpenDialog: async () => ({ filePaths: [zip] }) } };
  if (/config-store$/.test(req)) return { get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; } };
  return orig.call(this, req, ...a);
};
const V = require(path.join(RAIZ, 'src/main/features/voz-local.js'));


(async () => {
  checa('acha as amostras (só áudio, subpasta junto)', V.amostras().map((a) => a.nome).sort().join(',') === 'speakers/gohan/extra.wav,speakers/gohan_animada.wav');
  const r = await V.exportar(null);
  const bruto = fs.readFileSync(zip);
  checa('exporta o .zip e não leva a chave do Fish', r.ok && r.n === 2 && !bruto.includes(Buffer.from('SEGREDO123')) && bruto.includes(Buffer.from('voz-local.json')), JSON.stringify(r));
  /* "outro PC": XTTS em outro lugar, ajustes diferentes */
  cfg['tts.xtts.pythonPath'] = path.join(xtts2, 'venv', 'Scripts', 'python.exe'); cfg['tts.speed'] = 1; cfg['tts.xtts.speakerRef'] = 'outra';
  const i = await V.importar(null);
  checa('importa no XTTS do outro PC e volta os ajustes', i.ok && i.n === 2 && fs.existsSync(path.join(xtts2, 'speakers', 'gohan_animada.wav')) && fs.existsSync(path.join(xtts2, 'speakers', 'gohan', 'extra.wav')) && cfg['tts.speed'] === 1.1 && cfg['tts.xtts.speakerRef'] === 'gohan_animada', JSON.stringify(i));
  checa('nome do zip não sai da pasta', V._relSeguro('speakers/../../x.wav') === 'x.wav' && V._relSeguro('outra/x.wav') === null && V._relSeguro('speakers/a.exe') === null && V._relSeguro('speakers/C:\\x.wav') === null);
  cfg['tts.xtts.pythonPath'] = path.join(tmp, 'nada', 'venv', 'Scripts', 'python.exe');
  const i2 = await V.importar(null);
  checa('sem XTTS no PC: guarda as amostras no Du-Du', i2.ok && !i2.xtts && fs.existsSync(path.join(tmp, 'userData', 'voz-local', 'speakers', 'gohan_animada.wav')), JSON.stringify(i2));
  const html = fs.readFileSync(path.join(RAIZ, 'src/renderer/settings/index.html'), 'utf8'), ch = fs.readFileSync(path.join(RAIZ, 'src/preload/channels.js'), 'utf8');
  checa('botões nas Configurações e canais liberados', /id="voz-exportar"/.test(html) && /id="voz-fish-criar"/.test(html) && /'voz:fishCriar'/.test(ch) && /'voz:exportar'/.test(ch));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
