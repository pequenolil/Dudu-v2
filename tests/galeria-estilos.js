'use strict';
/**
 * Galeria: categoria "Estilo" (estéticas pelo CLIP texto→imagem), correção à mão, estilos próprios e filtro.
 *   node tests/galeria-estilos.js
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { falhas++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gal-est-'));
const imgs = Array.from({ length: 60 }, (_, i) => ({ id: 'i' + i }));
const arquivos = {};
const orig = Module._load;
Module._load = function (req, parent, ...r) {
  if (/\.\/banco$/.test(req)) return { dir: () => dir, todos: () => imgs };
  if (/\.\.\/\.\.\/dados$/.test(req)) return { ler: (f, d) => (f in arquivos ? JSON.parse(arquivos[f]) : d), gravar: (f, o) => { arquivos[f] = JSON.stringify(o); } };
  return orig.call(this, req, parent, ...r);
};
const E = require(path.join(RAIZ, 'src/main/features/galeria/estilos.js'));
const cfg = {};
E._teste.cfg(() => ({ get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; } }));
/* CLIP falso: i3 e i7 parecem muito "gótico"; i10 parece "pixel art"; o resto, ruído baixo */
E._teste.vet(() => ({ porTexto: async (en) => ({ ok: true, lista: imgs.map((x, k) => ({ id: x.id, nota: 0.2 + ((k * 7) % 5) * 0.001 + (/gothic/.test(en) && (x.id === 'i3' || x.id === 'i7') ? 0.08 : 0) + (/pixel/.test(en) && x.id === 'i10' ? 0.09 : 0) })) }) }));
(async () => {
  const r = await E.calcular();
  checa('calcula: as imagens que se destacam ganham o estilo', r.ok && E.de('i3').includes('gotico') && E.de('i7').includes('gotico') && E.de('i10').includes('pixelart'), JSON.stringify([E.de('i3'), E.de('i10'), r]));
  checa('imagem comum fica sem estilo', E.de('i20').length === 0);
  E.marca('i3', 'gotico', false); E.marca('i20', 'kawaii', true);
  checa('correção à mão: tira e põe (vale mais que o cálculo)', !E.de('i3').includes('gotico') && E.de('i20').includes('kawaii'));
  await E.calcular();
  checa('recalcular não desfaz a correção', !E.de('i3').includes('gotico') && E.de('i20').includes('kawaii'));
  const l = E.lista();
  checa('lista com contagem', l.estilos.find((e) => e.id === 'gotico').n === 1 && l.estilos.find((e) => e.id === 'kawaii').n === 1 && l.calculado > 0);
  const p = E.addProprio('Ghibli', 'studio ghibli style');
  checa('estilo próprio entra na lista', p.ok && E.lista().estilos.some((e) => e.id === p.id && e.proprio));
  checa('estilo próprio precisa de descrição', !E.addProprio('X', '').ok);
  const src = fs.readFileSync(path.join(RAIZ, 'src/main/features/galeria/index.js'), 'utf8');
  checa('a busca filtra por estilo', /if \(q\.estilo && !require\('\.\/estilos'\)\.tem\(i\.id, String\(q\.estilo\)\)\) return false;/.test(src));
  const gjs = fs.readFileSync(path.join(RAIZ, 'src/renderer/galeria.js'), 'utf8'), gh = fs.readFileSync(path.join(RAIZ, 'src/renderer/galeria.html'), 'utf8');
  checa('barra lateral "Estilo" e correção no painel', /id="estilosSb"/.test(gh) && /function estilosSb\(/.test(gjs) && /G\.estiloMarca\(it\.id/.test(gjs));
  checa('nada de prompt() (o Electron não tem): caixinha própria', !/[^.\w]prompt\(/.test(fs.readFileSync(path.join(RAIZ, 'src/renderer/mural.html'), 'utf8')) && /perguntaTexto/.test(gjs));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${ok} ok, ${falhas} falha(s)`);
  process.exit(falhas ? 1 : 0);
})();
