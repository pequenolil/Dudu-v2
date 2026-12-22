'use strict';
/* Linha 'ml' (modelo de sentido) dorme depois de parada e acorda sozinha no próximo pedido (src/main/utils/ia-remoto.js).
 * Roda o ia-worker.js de verdade, com um modelo de mentira. */
const path = require('path');
const fs = require('fs');
const RAIZ = path.join(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, extra) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (extra ? ' — ' + extra : '')); } };
const R = require(path.join(RAIZ, 'src/main/utils/ia-remoto.js'));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const vivo = setInterval(() => {}, 1000);   // a linha de IA não segura o processo (unref): o teste segura
(async () => {
  R._teste.setWorkerData({ tfModulo: path.join(__dirname, 'falsos', 'tf-falso.mjs') });
  R._teste.setOcioso('ml', 300);
  await R.ml.carregar({ modelo: 'x', cacheDir: '/tmp' });
  const a = await R.ml.embed('oi');
  checa('carrega e calcula', a && a.length === 2 && a[1] === 1, JSON.stringify(Array.from(a || [])));
  await espera(600);
  checa('parada: a linha fecha (devolve a memória)', !R.linha('ml').vivo() && R.linha('ml').dormiu === true);
  const b = await R.ml.embed('olá!');
  checa('próximo pedido: carrega de novo sozinha e responde', b && b[0] === 4 && R.linha('ml').vivo() && R.linha('ml').dormiu === false, JSON.stringify(Array.from(b || [])));
  await espera(600);
  const [c1, c2] = await Promise.all([R.ml.embed('a'), R.ml.embed('bb')]);
  checa('dois pedidos juntos depois de dormir: carrega uma vez só', c1 && c2 && c1[1] === c2[1], JSON.stringify([Array.from(c1 || []), Array.from(c2 || [])]));
  await R.ml.soltar();
  await espera(600);
  let erro = null; try { await R.ml.embed('x'); } catch (e) { erro = e; }
  checa('depois de soltar (desligou/economia) não recarrega sozinha', !!erro);
  const v = fs.readFileSync(path.join(RAIZ, 'src/main/features/galeria/vetImg.js'), 'utf8');
  checa('busca por imagem espera a vez antes de carregar o modelo (300–400 MB)', /while \(!_parar && \(_emJogo\(\) \|\| _economia\(\)\)\) await _dorme\(15000\);\n    if \(_parar \|\| !\(await carregar\(\)\)\) return;/.test(v.replace(/\r/g, '')));
  R.encerrarTodas(); clearInterval(vivo);
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('ERRO NO TESTE:', e); process.exit(2); });
