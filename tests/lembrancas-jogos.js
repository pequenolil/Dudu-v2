'use strict';
/**
 * Lembranças de partidas (conserto do "3 a 7" do Rocket League) — sem Electron, numa pasta temporária.
 * Confere as regras de ai/ml-brain.js (recallMemories / lembrancaCitavel), o olheiro sem ML e os comandos
 * "esquece essa partida", "esquece as derrotas" e "pode lembrar das derrotas" (features/lembra-partidas.js).
 *   node tests/lembrancas-jogos.js        (roda também no `npm test`)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');

const RAIZ = path.resolve(__dirname, '..');
const UD = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-lembr-'));
const noop = () => undefined;
const proxyVazio = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : proxyVazio()), apply: () => undefined, construct: () => ({}) });

class FakeStore {
  constructor(o) { this.d = JSON.parse(JSON.stringify((o && o.defaults) || {})); }
  _get(k) { return String(k).split('.').reduce((a, p) => (a == null ? undefined : a[p]), this.d); }
  get(k, def) { const v = this._get(k); return v === undefined ? def : v; }
  set(k, v) { if (typeof k === 'object') { Object.assign(this.d, k); return; } const ps = String(k).split('.'); let o = this.d; ps.slice(0, -1).forEach((p) => { o = o[p] = o[p] || {}; }); o[ps[ps.length - 1]] = v; }
  has(k) { return this._get(k) !== undefined; }
  delete(k) { this.set(k, undefined); }
  get store() { return this.d; }
}
const electron = new Proxy({
  app: { isPackaged: false, getPath: () => UD, getVersion: () => '0.0.0', on: noop, whenReady: () => Promise.resolve() },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (s) => Buffer.from(s), decryptString: (b) => String(b) },
  ipcMain: { handle: noop, on: noop, removeHandler: noop }
}, { get: (t, k) => (k in t ? t[k] : proxyVazio()) });
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return electron;
  if (req === 'electron-store') return FakeStore;
  return original.call(this, req, parent, ...r);
};

let falhas = 0, ok = 0;
const checa = (nome, cond, det) => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const DIA = 24 * 3600 * 1000;

(async () => {
  const config = require(path.join(RAIZ, 'src/main/config-store'));
  const state = require(path.join(RAIZ, 'src/main/state-store'));
  const ml = require(path.join(RAIZ, 'src/main/ai/ml-brain'));
  const LP = require(path.join(RAIZ, 'src/main/features/lembra-partidas'));
  config.set('mlEnabled', true);   // sem modelo carregado: recall ordena pelas mais recentes (sem vetor)
  const M = ml._testeLembrancas.memorias();
  const agora = Date.now();
  const poe = (resumo, t) => M.itens.push({ jogo: 'rocket league', contexto: 'partida', resumo, t, vec: null });

  console.log('1) Regras');
  checa('derrota reconhecida ("Derrota por 3 a 7.")', ml.ehRuim({ resumo: 'Derrota por 3 a 7.' }));
  checa('vitória não é derrota', !ml.ehRuim({ resumo: 'Vitória por 4 a 1. Você fez 2 gol(s).' }));
  ml._testeLembrancas.sorte(() => 0.99);
  checa('derrota quase sempre fica de fora (sorteio alto)', !ml.lembrancaCitavel({ resumo: 'Derrota por 3 a 7.' }, agora));
  ml._testeLembrancas.sorte(() => 0.01);
  checa('derrota às vezes pode (sorteio baixo)', ml.lembrancaCitavel({ resumo: 'Derrota por 3 a 7.' }, agora));
  checa('derrota oferecida há 3 dias: ainda não (7 dias)', !ml.lembrancaCitavel({ resumo: 'Derrota por 3 a 7.', ofT: agora - 3 * DIA }, agora));
  checa('vitória oferecida há 1 dia: ainda não (3 dias)', !ml.lembrancaCitavel({ resumo: 'Vitória por 4 a 1.', ofT: agora - DIA }, agora));
  checa('vitória oferecida há 4 dias: pode', ml.lembrancaCitavel({ resumo: 'Vitória por 4 a 1.', ofT: agora - 4 * DIA }, agora));
  checa('esquecida: nunca', !ml.lembrancaCitavel({ resumo: 'Vitória por 4 a 1.', esquecida: 1 }, agora));
  checa('texto da derrota pede para só animar', /só para animar/.test(ml.lembrancaTexto({ resumo: 'Derrota por 3 a 7.' })));

  console.log('2) recallMemories');
  ml._testeLembrancas.sorte(() => 0.99);
  poe('Derrota por 3 a 7.', agora - 1000);
  poe('Vitória por 4 a 1.', agora - 2 * DIA);
  let r = await ml.recallMemories('Rocket League', 'partida', 2);
  checa('a derrota (mais recente) não vem; a vitória vem', r.length === 1 && /Vitória/.test(r[0].resumo), JSON.stringify(r));
  r = await ml.recallMemories('Rocket League', 'partida', 2);
  checa('a mesma lembrança não volta logo em seguida', r.length === 0, JSON.stringify(r));
  ml._testeLembrancas.sorte(() => 0.01);
  r = await ml.recallMemories('Rocket League', 'partida', 2);
  checa('derrota com sorteio baixo vem com o aviso de incentivo', r.length === 1 && r[0].ruim && /só para animar/.test(r[0].texto), JSON.stringify(r));
  r = await ml.recallMemories('Rocket League', 'partida', 2);
  checa('e não vem de novo na mesma sessão', r.length === 0, JSON.stringify(r));

  console.log('3) Comandos da barra');
  const casos = [
    ['esquece essa partida', 'ultima'], ['Esquece a última partida', 'ultima'], ['du-du, esqueça essa partida.', 'ultima'],
    ['esquece as derrotas', 'derrotas:false'], ['não fala das derrotas', 'derrotas:false'], ['para de lembrar das derrotas', 'derrotas:false'],
    ['pode lembrar das derrotas', 'derrotas:true'], ['pode falar das derrotas de novo', 'derrotas:true']
  ];
  for (const [f, esp] of casos) {
    const p = LP.parse(f);
    const got = p ? (p.tipo === 'derrotas' ? 'derrotas:' + p.on : p.tipo) : 'null';
    checa('"' + f + '" → ' + esp, got === esp, got);
  }
  for (const f of ['esquece', 'esquece isso', 'abrir rocket league', 'quantas derrotas eu tenho?', 'esquece as metas']) {
    checa('"' + f + '" não é comando de partida', LP.parse(f) === null);
  }

  M.itens.forEach((m) => { delete m.ofT; });
  poe('Derrota por 3 a 7 de novo.', agora);
  let out = LP.executar({ tipo: 'ultima' });
  checa('"esquece essa partida" marca a mais recente', /3 a 7 de novo/.test(out.msg) && M.itens[M.itens.length - 1].esquecida, out.msg);
  checa('…sem apagar nada do arquivo', M.itens.length === 3);
  ml._testeLembrancas.sorte(() => 0.01);
  r = await ml.recallMemories('Rocket League', 'partida', 5);
  checa('a esquecida nunca mais vem', !r.some((x) => /de novo/.test(x.resumo)), JSON.stringify(r));

  M.itens.forEach((m) => { delete m.ofT; });
  out = LP.executar({ tipo: 'derrotas', on: false });
  r = await ml.recallMemories('Rocket League', 'partida', 5);
  checa('"esquece as derrotas" → só vitórias, mesmo com sorteio baixo', r.length >= 1 && r.every((x) => !x.ruim), JSON.stringify(r));
  LP.executar({ tipo: 'derrotas', on: true });
  checa('"pode lembrar das derrotas" desfaz', config.get('lembrancas.semDerrotas', false) === false);

  // a que o Du-Du acabou de citar é "essa partida", mesmo havendo uma mais nova
  M.itens.forEach((m) => { delete m.ofT; });
  poe('Vitória por 2 a 0.', agora - 5 * DIA);
  poe('Vitória por 5 a 2.', agora - 500);
  M.itens.find((m) => m.resumo === 'Vitória por 2 a 0.').ofT = agora - 60 * 1000;
  out = LP.executar({ tipo: 'ultima' });
  checa('"esquece essa partida" pega a que ele acabou de citar', /2 a 0/.test(out.msg) && !M.itens.find((m) => m.resumo === 'Vitória por 5 a 2.').esquecida, out.msg);
  M.itens.find((m) => m.resumo === 'Vitória por 5 a 2.').esquecida = 1;   // tira do caminho do próximo teste

  console.log('4) Sem ML (última sessão guardada no state)');
  M.itens.forEach((m) => { delete m.ofT; });   // outro dia, nada oferecido agora
  config.set('mlEnabled', false);
  state.set('games.ultimaSessao', { rocket: { t: agora - 1000, resumo: 'Na última sessão de Rocket League (30 min), eu comentei: Perdemos essa. 3 a 7.' } });
  ml._testeLembrancas.sorte(() => 0.99);
  checa('derrota da última sessão também quase sempre fica de fora', !ml.lembrancaCitavel(state.get('games.ultimaSessao').rocket));
  out = LP.executar({ tipo: 'ultima' });
  checa('"esquece essa partida" marca a última sessão também', !!state.get('games.ultimaSessao').rocket.esquecida, JSON.stringify(state.get('games.ultimaSessao')));
  checa('…e a lembrança do ML da mesma partida', !!M.itens.find((m) => m.resumo === 'Derrota por 3 a 7.').esquecida);
  out = LP.executar({ tipo: 'ultima' });
  checa('repetir o comando esquece a próxima (a mais nova que sobrou)', /4 a 1/.test(out.msg), out.msg);

  setTimeout(() => {   // espera a gravação com debounce (1,5 s) para conferir que o arquivo continua válido
    try {
      const j = JSON.parse(fs.readFileSync(path.join(UD, 'dudu-v2', 'game-memories.json'), 'utf8'));
      checa('game-memories.json gravado e válido (nada apagado, 5 esquecidas de 5)', j.itens.length === 5 && j.itens.filter((m) => m.esquecida).length === 5, JSON.stringify(j).slice(0, 300));
    } catch (e) { checa('game-memories.json gravado e válido', false, e.message); }
    try { fs.rmSync(UD, { recursive: true, force: true }); } catch (_) { /* pasta temporária */ }
    console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
    process.exit(falhas ? 1 : 0);
  }, 1800);
})().catch((e) => { console.error('ERRO NO TESTE:', e); process.exit(2); });
