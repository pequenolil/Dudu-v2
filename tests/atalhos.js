'use strict';
/**
 * Configurações → Atalhos (27/12): trocar os atalhos da barra, do Lembretes, da voz e da roda num lugar só.
 *   node tests/atalhos.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const st = {}, cfg = {}, reg = new Set(['Control+Alt+N', 'F1']);
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { globalShortcut: { register: () => true, unregister() {} } };
  if (/state-store$/.test(req)) return { get: (k, d) => (k in st ? st[k] : d), set: (k, v) => { st[k] = v; } };
  if (/config-store$/.test(req)) return { get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; } };
  if (/\.\/roda$/.test(req)) return { atalho: () => (('roda.atalho' in cfg) ? cfg['roda.atalho'] : 'Alt+Q'), iniciar: () => ({ ok: cfg['roda.atalho'] !== 'Alt+W', msg: 'em uso' }) };
  return original.call(this, req, parent, ...r);
};
const A = require(path.join(RAIZ, 'src/main/features/atalhos.js'));
A._teste.gs(() => ({ register: (a) => { if (a === 'Control+Alt+X') return false; reg.add(a); return true; }, unregister: (a) => reg.delete(a) }));
checa('lê os quatro atalhos com os padrões', JSON.stringify(A.ler()) === JSON.stringify({ barra: 'Control+Alt+L', notas: 'Control+Alt+N', voz: 'F1', roda: 'Alt+Q' }));
checa('formatos', A.valido('Control+Shift+K') && A.valido('F5') && A.valido('') && !A.valido('K') && !A.valido('Control+Control+K') && !A.valido('Hyper+K'));
let r = A.trocar('notas', 'Alt+N', { windows: { openNotes() {} } });
checa('troca o atalho do Lembretes', r.ok && st.atalhoNotas === 'Alt+N' && reg.has('Alt+N') && !reg.has('Control+Alt+N'));
r = A.trocar('voz', 'Control+Alt+X', { windows: {} });
checa('atalho de outro programa: volta o anterior', !r.ok && reg.has('F1') && !('atalhoVoz' in st));
r = A.trocar('voz', 'Alt+N', {});
checa('não deixa repetir o atalho de outra função', !r.ok && /Lembretes/.test(r.msg));
r = A.trocar('roda', 'Alt+W', {});
checa('roda: em uso volta o anterior', !r.ok && cfg['roda.atalho'] === 'Alt+Q');
r = A.trocar('roda', '', {});
checa('roda: dá para desligar', r.ok && cfg['roda.atalho'] === '');
r = A.trocar('barra', '', {});
checa('a barra não pode ficar sem atalho', !r.ok);
r = A.trocar('barra', 'Control+Alt+B', { trocaBarra: (a) => { st.atalho = a; return true; } });
checa('barra usa a troca que já existia', r.ok && st.atalho === 'Control+Alt+B');
Module._load = original;
const h = fs.readFileSync(path.join(RAIZ, 'src/renderer/settings/index.html'), 'utf8');
checa('Configurações: seção Atalhos', /id="atalhosSec"/.test(h) && /<script src="atalhos\.js"><\/script>/.test(h));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
