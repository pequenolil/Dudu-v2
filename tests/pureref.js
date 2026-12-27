'use strict';
/**
 * Varal + PureRef (27/12): usa a linha de comando oficial do PureRef (-c 'load;…', 'exportScene;…', 'exportImages;…',
 * 'exit'). Aqui o PureRef é simulado: confere os comandos montados, a busca do .exe e os casos sem PureRef.
 *   node tests/pureref.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const Module = require('module');
const { EventEmitter } = require('events');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-pr-'));
const cfg = {};
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { app: { getPath: () => TMP } };
  if (/config-store$/.test(req)) return { get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; } };
  return original.call(this, req, parent, ...r);
};
const P = require(path.join(RAIZ, 'src/main/features/pureref.js'));
P._teste.base(() => path.join(TMP, 'pureref'));
const chamadas = [];
P._teste.spawn((exe, args) => {
  chamadas.push({ exe, args });
  const p = new EventEmitter(); p.unref = () => {}; p.kill = () => {};
  /* simula o PureRef: exportScene cria o png; exportImages cria 2 imagens; depois sai */
  const cmds = []; for (let i = 0; i < args.length; i += 2) cmds.push(args[i + 1]);
  setTimeout(() => {
    for (const c of cmds) {
      const [nome, alvo] = c.split(';');
      if (nome === 'exportScene') fs.writeFileSync(alvo, 'png');
      if (nome === 'exportImages') { fs.writeFileSync(path.join(alvo, 'a.png'), 'x'); fs.writeFileSync(path.join(alvo, 'b.jpg'), 'x'); }
    }
    p.emit('exit', 0);
  }, 20);
  return p;
});
(async () => {
  const exe = path.join(TMP, 'PureRef.exe'); fs.writeFileSync(exe, '');
  const pur = path.join(TMP, 'cena, refs.pur'); fs.writeFileSync(pur, 'pur');
  let r = await P.abrir(pur);
  if (!P.achar()) checa('sem PureRef no PC: avisa e pede o .exe', r.semPureRef === true);
  checa('guardar o caminho do PureRef.exe', P.guardarExe(exe).ok && cfg['pureref.caminho'] === exe && !P.guardarExe(path.join(TMP, 'outro.exe')).ok);
  chamadas.length = 0;
  r = await P.abrir(pur);
  checa('abrir: -c "load;arquivo" (vírgula do nome vira vírgula dupla)', r.ok && chamadas[0].args[0] === '-c' && chamadas[0].args[1] === 'load;' + pur.replace(/,/g, ',,'));
  r = await P.previa(pur);
  checa('prévia: carrega, exporta a cena em png e fecha', r.ok && /^file:/.test(r.src) && chamadas[1].args.join(' ').includes('exportScene;') && chamadas[1].args[chamadas[1].args.length - 1] === 'exit');
  const n = chamadas.length; r = await P.previa(pur);
  checa('prévia repetida sem mudar o arquivo usa a que já existe', r.cache === true && chamadas.length === n);
  r = await P.extrair(pur);
  checa('trazer imagens: exportImages e lista o que saiu', r.ok && r.imagens.length === 2);
  const img = path.join(TMP, 'x.png'); fs.writeFileSync(img, 'x');
  r = await P.mandar([img, 'relativo.png', path.join(TMP, 'nao-existe.png')]);
  checa('mandar para o PureRef: só caminhos que existem', r.ok && r.n === 1 && chamadas[chamadas.length - 1].args[1] === 'load;' + img);
  r = await P.abrir(path.join(TMP, 'nao.pur'));
  checa('.pur que não existe: não chama o PureRef', !r.ok);
  Module._load = original;
  const h = fs.readFileSync(path.join(RAIZ, 'src/renderer/mural.html'), 'utf8');
  checa('varal: cartão do PureRef, botão → PureRef, arrastar .pur e imagens de sites', /c\.tipo === "pureref"/.test(h) && /id="bPrSend"/.test(h) && /\.pur\$\/i\.test\(cam\)/.test(h) && /A\.baixar\(img/.test(h));
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* esperado: o Windows às vezes segura a pasta */ }
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
