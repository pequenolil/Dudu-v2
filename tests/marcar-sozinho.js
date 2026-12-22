'use strict';
/**
 * Marcar sozinho (busca-arquivos/index.js → _autoMarca): uma vez por dia, com o PC parado e fora de jogo, marca com IA
 * só o que é novo, com teto pequeno; avisa só se marcou algo; desliga pela config.   node tests/marcar-sozinho.js
 */
const path = require('path');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
const CFG = {}, ST = {};
let parado = true, jogo = false, rodando = false, chamadas = [], ditos = [];
const original = Module._load;
Module._load = function (req, parent, ...r) {
  const base = path.basename(String(req)).replace(/\.js$/, '');
  if (req === 'electron') return { app: { getPath: () => '/tmp/dudu-teste-marcar' }, ipcMain: { handle() {}, removeHandler() {}, on() {} }, shell: {}, clipboard: {}, utilityProcess: {}, Notification: { isSupported: () => false } };
  if (base === 'config-store') return { get: (k, d) => (k in CFG ? CFG[k] : d), set: (k, v) => { CFG[k] = v; } };
  if (base === 'state-store') return { get: (k, d) => (k in ST ? ST[k] : d), set: (k, v) => { ST[k] = v; } };
  if (base === 'hardware') return { esperarParado: () => !parado, economizando: () => false };
  if (base === 'game-overlay') return { isGameMode: () => jogo };
  if (base === 'companion') return { say: (m) => ditos.push(m) };
  if (base === 'marcador' && /busca-arquivos/.test(parent && parent.filename || '')) return {
    estado: () => ({ rodando }),
    iniciar: (o) => { chamadas.push(o); setImmediate(() => o.aoTerminar && o.aoTerminar(o._fim || { pastasFeitas: 3, progFeitos: 1, gasto: 0.004 })); return { ok: true }; }
  };
  return original.call(this, req, parent, ...r);
};
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const B = require(path.join(RAIZ, 'src/main/features/busca-arquivos'));

(async () => {
  checa('sem a lista de arquivos pronta: espera', B._autoMarca().motivo === 'lista');
  B._teste_ = true;
  // finge a lista pronta (o índice roda num processo à parte)
  const lista = B._prontoParaTeste ? B._prontoParaTeste() : null;
  if (!lista) { console.log('  (sem gancho de teste da lista: confere só as regras de config)'); }
  CFG['arquivos.marcar.auto'] = false;
  checa('desligado nas Configurações: não marca', B._autoMarca().motivo === 'desligado' && !chamadas.length);
  CFG['arquivos.marcar.auto'] = true;
  if (lista) {
    parado = false;
    checa('PC em uso: espera ficar parado', B._autoMarca().motivo === 'ocupado' && !chamadas.length);
    parado = true; jogo = true;
    checa('em jogo: espera', B._autoMarca().motivo === 'ocupado');
    jogo = false;
    const r = B._autoMarca();
    await new Promise((s) => setImmediate(s));
    checa('PC parado, um dia depois: marca tudo que é novo com teto de US$ 0,05', r.ok && chamadas.length === 1 && chamadas[0].oque === 'tudo' && chamadas[0].limite === 0.05, JSON.stringify(chamadas[0] && { oque: chamadas[0].oque, limite: chamadas[0].limite }));
    checa('avisa o que marcou (só quando marcou algo)', ditos.length === 1 && /3 pastas novas e 1 programa novo/.test(ditos[0]), ditos[0]);
    checa('no mesmo dia não marca de novo', B._autoMarca().motivo === 'cedo' && chamadas.length === 1);
  }
  console.log(`\n${ok} ok, ${falhas} falha(s)`);
  process.exit(falhas ? 1 : 0);
})();
