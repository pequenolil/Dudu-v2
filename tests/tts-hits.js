'use strict';
/**
 * Cache de voz: quando a poda apaga áudios antigos, o contador state.vozHits perde essas frases também
 * (antes crescia para sempre).   node tests/tts-hits.js
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { falhas++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voz-'));
const st = {};
const orig = Module._load;
Module._load = function (req, parent, ...r) {
  if (/utils\/paths$/.test(req)) return { voiceCacheDir: () => dir };
  if (/state-store$/.test(req)) return { get: (k, d) => (k in st ? st[k] : d), set: (k, v) => { st[k] = v; } };
  return orig.call(this, req, parent, ...r);
};
const C = require(path.join(RAIZ, 'src/main/tts/tts-cache.js'));
const a = C.lookup('fish', 'v', 'pt', 'oi');
C.store(a.filePath, Buffer.from('x'));
C.lookup('fish', 'v', 'pt', 'oi');
const b = C.lookup('fish', 'v', 'pt', 'tchau');
C.store(b.filePath, Buffer.from('y'));
C.lookup('fish', 'v', 'pt', 'tchau');
checa('conta as frases repetidas', Object.keys(st.vozHits).length === 2);
fs.unlinkSync(b.filePath);
C._limpaHits(dir);
checa('frase cujo áudio sumiu sai do contador', Object.keys(st.vozHits).length === 1 && st.vozHits[a.hash] === 1, JSON.stringify(st.vozHits));
const src = fs.readFileSync(path.join(RAIZ, 'src/main/tts/tts-cache.js'), 'utf8');
checa('a poda chama a limpeza', /_limpaHits\(dir\);/.test(src.slice(src.indexOf('function _pruneIfNeeded'))));
fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
