'use strict';
/**
 * O que fica de fora da Galeria (pedido do Otaene, 23/12: separar as pastas de trabalho com NDA): imagens ocultadas uma a
 * uma (somem das vistas, voltam pela vista "Ocultas", o arquivo não é mexido), subpastas ignoradas e pastas ocultas do Windows.
 *   node tests/galeria-ocultar.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-ocult-'));
process.env.DUDU_DADOS = path.join(TMP, 'dados');
const PASTA = path.join(TMP, 'refs');
for (const d of ['', 'livres', 'nda', 'nda/sub', 'escondida']) fs.mkdirSync(path.join(PASTA, d), { recursive: true });
for (const f of ['a.png', 'livres/b.png', 'nda/c.png', 'nda/sub/d.png', 'escondida/e.png']) fs.writeFileSync(path.join(PASTA, f), 'x');
const cfg = { 'galeria.pastas': [PASTA] };
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { app: { getPath: () => TMP, isPackaged: false, getVersion: () => '0', on() {}, once() {} }, nativeImage: { createFromPath: () => ({ isEmpty: () => true }) }, ipcMain: { handle() {}, on() {}, removeHandler() {} }, BrowserWindow: { getAllWindows: () => [] }, shell: {}, screen: {} };
  if (/config-store$/.test(req)) return { get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; } };
  return original.call(this, req, parent, ...r);
};
const G = require(path.join(RAIZ, 'src/main/features/galeria/index.js'));
const banco = require(path.join(RAIZ, 'src/main/features/galeria/banco.js'));
const poe = (rel) => { const p = path.join(PASTA, rel); return banco.poe({ id: 'p-' + rel, fonte: 'pasta', path: p, raiz: PASTA, nome: path.basename(rel, '.png'), ext: 'png', tags: [] }).id; };
const ids = ['a.png', 'livres/b.png', 'nda/c.png', 'nda/sub/d.png', 'escondida/e.png'].map(poe);
const lista = (q = {}) => G._filtra(q).map((i) => i.id).sort();
(async () => {
  checa('começa com as 5', lista().length === 5);
  let r = G.ocultar([ids[0]]);
  checa('ocultar: some das vistas', r.ok && r.n === 1 && !lista().includes(ids[0]));
  checa('vista "Ocultas" mostra só ela', String(lista({ ocultas: true })) === ids[0]);
  checa('o arquivo continua na pasta', fs.existsSync(path.join(PASTA, 'a.png')) && !!banco.pega(ids[0]));
  checa('fica salvo (ocultas.json)', JSON.parse(fs.readFileSync(path.join(banco.dir(), 'ocultas.json'), 'utf8'))[ids[0]] > 0);
  r = G.ocultar([ids[0]], false);
  checa('mostrar de novo', r.n === 1 && lista().includes(ids[0]) && !lista({ ocultas: true }).length);

  r = G.ignorarPasta(PASTA);
  checa('não deixa ignorar a pasta inteira da Galeria (isso é o Remover)', r.ok === false);
  r = G.ignorarPasta(path.join(PASTA, 'nda'));
  checa('ignorar subpasta: as imagens dela e das subpastas saem', r.ok && r.n === 2 && !banco.pega(ids[2]) && !banco.pega(ids[3]) && banco.pega(ids[1]));
  checa('os arquivos não são mexidos', fs.existsSync(path.join(PASTA, 'nda/c.png')) && fs.existsSync(path.join(PASTA, 'nda/sub/d.png')));
  checa('fica na lista de ignoradas', (cfg['galeria.pastasIgnoradas'] || []).length === 1);
  let fora = await G._filtroFora(PASTA);
  const vistos = [];
  for await (const a of G._anda(PASTA, null, {}, fora)) if (typeof a === 'string') vistos.push(path.relative(PASTA, a).replace(/\\/g, '/'));
  checa('a leitura da pasta pula a ignorada', vistos.sort().join(',') === 'a.png,escondida/e.png,livres/b.png', vistos.join(','));

  G._setExecOcultas(async (raiz) => path.join(raiz, 'escondida') + '\r\n');
  r = await G.ignorarOcultas(true);
  checa('pastas ocultas do Windows: as imagens saem ao ligar', r.ok && r.n === 1 && !banco.pega(ids[4]) && cfg['galeria.ignorarOcultas'] === true);
  fora = await G._filtroFora(PASTA);
  checa('e a leitura pula a oculta', fora(path.join(PASTA, 'escondida')) && fora(path.join(PASTA, 'escondida', 'x')) && !fora(path.join(PASTA, 'livres')));
  G._setExecOcultas(async () => { throw new Error('dir falhou'); });
  checa('se o dir falhar, nada quebra (só não pula nada a mais)', typeof (await G._filtroFora(PASTA)) === 'function');
  G._setExecOcultas(async () => '');

  r = G.ignorarPasta(path.join(PASTA, 'nda'), false);
  checa('voltar a ler: sai da lista', r.ok && !(cfg['galeria.pastasIgnoradas'] || []).length);

  const js = fs.readFileSync(path.join(RAIZ, 'src/renderer/galeria.js'), 'utf8'), h = fs.readFileSync(path.join(RAIZ, 'src/renderer/galeria.html'), 'utf8');
  const pre = fs.readFileSync(path.join(RAIZ, 'src/preload/preload.js'), 'utf8'), ipc = fs.readFileSync(path.join(RAIZ, 'src/main/features/galeria/ipc.js'), 'utf8');
  checa('janela: tecla H, menu, botões e vista Ocultas', /e\.key\.toLowerCase\(\) === 'h'/.test(js) && /'Ocultar da Galeria'/.test(js) && /'Não ler esta pasta…'/.test(js) && /data-vista="ocultas"/.test(h) && /q\.ocultas = true/.test(js));
  checa('Filtrar: opção das ocultas do Windows e lista de ignoradas', /id="ignOcultas"/.test(h) && /id="listaIgn"/.test(h) && /id="btIgnPasta"/.test(h));
  checa('ponte (preload e ipc)', /ocultar: \(ids, on\) =>/.test(pre) && /ignorarPasta: \(o\) =>/.test(pre) && /ignorarOcultas: \(on\) =>/.test(pre) && /'galeria:ocultar'/.test(ipc) && /'galeria:ignorarPasta'/.test(ipc) && /'galeria:ignorarOcultas'/.test(ipc));
  try { banco.flush && banco.flush(); } catch (_) { /* esperado: só para soltar os arquivos antes de apagar */ }
  Module._load = original;
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* esperado: o Windows às vezes segura a pasta temporária */ }
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
