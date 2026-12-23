'use strict';
/**
 * O Du-Du nota quando algo dá errado e sugere o relatório (features/vigia-problemas.js): travadas, janela que caiu ou
 * parou de responder, erro repetindo; uma vez por tipo, no máximo a cada 20 min, nada em jogo; deixa "reportar bug …"
 * pronto na barra; "não sugerir relatórios" desliga.   node tests/vigia-problemas.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const cfg = {}, falas = []; let falou = true, jogo = false;
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (/config-store$/.test(req)) return { get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; } };
  if (/fila-fala$/.test(req)) return { falar: async (t, o) => { falas.push({ t, o }); return { falou } } };
  if (/game-overlay$/.test(req)) return { isGameMode: () => jogo };
  return original.call(this, req, parent, ...r);
};
const V = require(path.join(RAIZ, 'src/main/features/vigia-problemas.js'));
const MIN = 60000;
(async () => {
  V._teste.zera();
  let t = 10 * MIN;
  checa('uma travada de 1 s sozinha não conta', (await V.travou(1200, 'janela', t)) === false && !falas.length);
  await V.travou(1500, 'janela', t + 1000);
  const r1 = await V.travou(2500, 'principal', t + 2000);
  checa('3 travadas em 2 min: sugere, falando o que viu', r1 === true && /notei que a Galeria travou 3 vezes em 2 minutos \(até 2,5 s\)/.test(falas[0].t) && falas[0].o.prioridade === 'alerta');
  const p = V.pegaPendente();
  checa('deixa "reportar bug …" pronto para a barra (e entrega uma vez só)', /^reportar bug a Galeria travou 3 vezes/.test(p) && V.pegaPendente() === null);
  checa('o mesmo tipo não sugere de novo na sessão', (await V.problema('travando', 'de novo', t + 30 * MIN)) === false);
  checa('outro problema antes de 20 min: espera', (await V.problema('janela-travada', 'a janela "Galeria" parou de responder', t + 5 * MIN)) === false && falas.length === 1);
  jogo = true;
  checa('em jogo não sugere', (await V.problema('placa-caiu', 'x', t + 25 * MIN)) === false); jogo = false;
  falou = false;
  V._teste.zera();
  checa('mudo/desenhando (não falou): não marca, tenta depois', (await V.problema('janela-caiu-crashed', 'a janela "Diário" fechou sozinha (crashed)', t)) === false && V.pegaPendente() === null);
  falou = true;
  V._teste.zera();
  checa('uma travada de 4 s já sugere', (await V.travou(4200, 'janela', t)) === true && /janela da Galeria ficou travado 4,2 segundos/.test(falas[falas.length - 1].t));
  V._teste.zera();
  const r0 = require(path.join(RAIZ, 'src/main/features/vigia-problemas.js'));
  checa('"não sugerir relatórios" desliga, "sugerir relatórios" liga', /não vou mais sugerir/.test(V.comando('não sugerir relatórios').msg) && cfg['diagnostico.sugerir'] === false && (await V.problema('x', 'y', t)) === false && V.comando('sugerir relatórios').ok && cfg['diagnostico.sugerir'] === true);
  const lent = fs.readFileSync(path.join(RAIZ, 'src/main/features/galeria/lentidao.js'), 'utf8'), av = fs.readFileSync(path.join(RAIZ, 'src/main/utils/aviso-erro.js'), 'utf8'), win = fs.readFileSync(path.join(RAIZ, 'src/main/windows.js'), 'utf8'), vg = fs.readFileSync(path.join(RAIZ, 'src/main/features/vigia-problemas.js'), 'utf8');
  checa('ligada nas travadas, no erro repetido, nas janelas que caem/travam e na barra', /_avisaTrava\(atraso, 'principal'\)/.test(lent) && /_avisaTrava\(ms, 'janela'\)/.test(lent) && /_aoRepetir\(\{ onde/.test(av) && /render-process-gone/.test(vg) && /child-process-gone/.test(vg) && /'unresponsive'/.test(vg) && /vigia-problemas'\)\.pegaPendente\(\)/.test(win));
  Module._load = original;
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
