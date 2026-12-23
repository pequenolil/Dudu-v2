'use strict';
/**
 * Galeria → Duplicadas: os grupos saem iguais aos do jeito antigo (cada imagem contra todas), mas sem travar o Du-Du
 * com muitas fotos (antes: 4 mil = 7 s, 20 mil = 3 min travado; relato da めいか em 23/12/2026).
 *   node tests/galeria-duplicadas.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-dup-'));
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { app: { getPath: () => TMP, isPackaged: false, getVersion: () => '0.0.0', on() {}, once() {} }, nativeImage: { createFromPath: () => ({ isEmpty: () => true }), createFromBuffer: () => ({ isEmpty: () => true }) }, ipcMain: { handle() {}, on() {}, removeHandler() {} }, BrowserWindow: { getAllWindows: () => [] }, shell: {}, screen: {} };
  return original.call(this, req, parent, ...r);
};
const G = require(path.join(RAIZ, 'src/main/features/galeria/index.js'));
const img = require(path.join(RAIZ, 'src/main/features/galeria/imagem.js'));
Module._load = original;

/* o jeito antigo, copiado como estava (referência) */
function mesmaCara(a, b) {
  if (a.w && a.h && b.w && b.h && Math.abs(a.w / a.h - b.w / b.h) > 0.03) return false;
  const ca = a.cores && a.cores[0], cb = b.cores && b.cores[0];
  if (ca && cb && img.distCor(ca.c, cb.c) > 40) return false;
  return true;
}
function antigo(lista) {
  const usado = new Set(), grupos = [];
  for (let a = 0; a < lista.length; a++) {
    if (usado.has(lista[a].id)) continue;
    const g = [lista[a]];
    for (let b = a + 1; b < lista.length; b++) {
      if (usado.has(lista[b].id)) continue;
      if (img.hamming(lista[a].hash, lista[b].hash) <= 4 && mesmaCara(lista[a], lista[b])) { g.push(lista[b]); usado.add(lista[b].id); }
    }
    if (g.length > 1) { usado.add(lista[a].id); grupos.push(g); }
  }
  return grupos;
}

let semente = 42;
const rnd = () => { semente = (semente * 16807) % 2147483647; return semente / 2147483647; };
const HEX = '0123456789abcdef';
const hashNovo = () => { let h = ''; for (let k = 0; k < 16; k++) h += HEX[rnd() * 16 | 0]; return h; };
function mexe(h, bits) {   // troca `bits` bits ao acaso
  const v = h.split('').map((c) => parseInt(c, 16));
  for (let i = 0; i < bits; i++) { const p = rnd() * 64 | 0; v[p >> 2] ^= 1 << (p & 3); }
  return v.map((x) => HEX[x]).join('');
}
const cor = () => '#' + [0, 0, 0].map(() => (rnd() * 256 | 0).toString(16).padStart(2, '0')).join('');
function base(n) {
  const l = [];
  for (let i = 0; i < n; i++) {
    const r = rnd();
    let it;
    if (r < 0.15 && l.length) { const o = l[rnd() * l.length | 0]; it = { hash: mexe(o.hash, rnd() * 7 | 0), w: o.w, h: o.h, cores: rnd() < 0.8 ? o.cores : [{ c: cor() }] }; }   // cópia (às vezes longe)
    else if (r < 0.22) it = { hash: rnd() < 0.5 ? '0000000000000000' : mexe('0000000000000000', rnd() * 3 | 0), w: 100, h: rnd() < 0.5 ? 100 : 150, cores: [{ c: rnd() < 0.5 ? '#000000' : '#101010' }] };   // lisas
    else it = { hash: hashNovo(), w: 800 + (rnd() * 400 | 0), h: 600 + (rnd() * 600 | 0), cores: [{ c: cor() }] };
    if (rnd() < 0.03) it.hash = it.hash.toUpperCase();
    it.id = 'i' + i; l.push(it);
  }
  return l;
}
const ids = (gs) => JSON.stringify(gs.map((g) => g.map((i) => i.id)));

for (const n of [50, 600, 3000]) {
  const l = base(n);
  const a = antigo(l), b = G._gruposIguais(l);
  checa(n + ' imagens: mesmos grupos que o jeito antigo (' + a.length + ' grupos)', ids(a) === ids(b), 'antigo ' + a.length + ' × novo ' + b.length);
}
{
  const l = base(50000);
  const t0 = Date.now(), g = G._gruposIguais(l), ms = Date.now() - t0;
  checa('50 mil imagens em menos de 3 s (antes: ~20 min travado) — ' + ms + ' ms, ' + g.length + ' grupos', ms < 3000);
}
{
  const l = Array.from({ length: 8000 }, (_, i) => ({ id: 'l' + i, hash: '0000000000000000', w: 100, h: 100, cores: [{ c: '#000000' }] }));
  const t0 = Date.now(), g = G._gruposIguais(l), ms = Date.now() - t0;
  checa('8 mil imagens lisas iguais: 1 grupo, rápido — ' + ms + ' ms', g.length === 1 && g[0].length === 8000 && ms < 3000);
}
checa('duplicadas() continua respondendo { grupos }', Array.isArray(G.duplicadas().grupos));
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* esperado: o Windows às vezes segura a pasta temporária */ }
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
