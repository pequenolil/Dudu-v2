'use strict';
/**
 * npm test — verificações rápidas, sem Electron e sem rede:
 *   1. node --check em todos os .js de src/ e tests/ (e assets/voz, se houver .js)
 *   2. package.json × release-notes.json (a versão atual tem nota?)
 *   3. electron-builder.yml (onnxruntime-web fora; binários nativos fora do asar)
 *   4. regras puras: tipo de relatório do feedback, comando "atualize-se", detecção de jogo por pasta
 *   5. chat aberto da barra: tests/chat-simulado.js (CMD_RUN real, IA simulada)
 * Não roda ml-calibrar.js / harness-electron.js (precisam de modelo/Electron): rode-os à mão.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const Module = require('module');

const RAIZ = path.join(__dirname, '..');
let falhas = 0, ok = 0;
const passa = (nome) => { ok++; console.log('  ok   ' + nome); };
const falha = (nome, det) => { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); };
const checa = (nome, cond, det) => (cond ? passa(nome) : falha(nome, det));

function listaJs(dir, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '_tmp' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listaJs(p, acc); else if (/\.js$/.test(e.name)) acc.push(p);
  }
  return acc;
}

console.log('1) Sintaxe (node --check)');
const arquivos = [];
['src', 'tests'].forEach((d) => { const p = path.join(RAIZ, d); if (fs.existsSync(p)) listaJs(p, arquivos); });
let ruins = 0;
for (const f of arquivos) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { ruins++; falha(path.relative(RAIZ, f), (r.stderr || '').split('\n').slice(0, 3).join(' | ')); }
}
if (!ruins) passa(arquivos.length + ' arquivos .js sem erro de sintaxe');

console.log('2) Versão e notas de release');
const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
let notas = {};
try { notas = JSON.parse(fs.readFileSync(path.join(RAIZ, 'src', 'release-notes.json'), 'utf8')); passa('release-notes.json é JSON válido'); }
catch (e) { falha('release-notes.json', e.message); }
checa('há nota para a versão ' + pkg.version, !!notas[pkg.version], 'crie a entrada "' + pkg.version + '" em src/release-notes.json');
checa('nota tem resumo e novidades', !!(notas[pkg.version] && notas[pkg.version].resumo && (notas[pkg.version].novidades || []).length));

console.log('3) electron-builder.yml');
const yml = fs.readFileSync(path.join(RAIZ, 'electron-builder.yml'), 'utf8');
checa('onnxruntime-web fora do pacote', /"!node_modules\/onnxruntime-web\/\*\*"/.test(yml));
checa('onnxruntime-node fora do asar (asarUnpack)', /asarUnpack:[\s\S]*onnxruntime-node/.test(yml));
checa('plataformas não-Windows excluídas', /onnxruntime-node\/bin\/napi-v\*\/linux/.test(yml) && /onnxruntime-node\/bin\/napi-v\*\/darwin/.test(yml));

console.log('4) Regras puras');
const orig = Module._load;
Module._load = function (req, ...a) {
  if (/^electron$/.test(req)) return { app: { getVersion: () => pkg.version, isPackaged: false, getPath: () => RAIZ }, dialog: {}, BrowserWindow: function () {} };
  if (/config-store$|state-store$|task-queue$|window-detect$|powershell-pool$/.test(req)) return { get: (k, d) => d, set() {}, pause() {}, resume() {}, exec: async () => '' };
  return orig.call(this, req, ...a);
};
try {
  const fb = require('../src/main/features/feedback-webhook');
  const t = fb.infoTipo;
  checa('feedback: bug → 🐛 Relatório de bug', t('bug').title === '🐛 Relatório de bug');
  checa('feedback: reclamar → 😤 Reclamação', t('reclamar').title === '😤 Reclamação' && t('complaint').title === '😤 Reclamação');
  checa('feedback: feedback → 💡 Sugestão / Feedback', t('feedback').title === '💡 Sugestão / Feedback' && t('sugestão').title === '💡 Sugestão / Feedback');
  checa('feedback: cores diferentes', new Set([t('bug').color, t('reclamar').color, t('feedback').color]).size === 3);
} catch (e) { falha('feedback-webhook', e.message); }
try {
  const au = require('../src/main/utils/auto-updater');
  checa('atualize-se reconhecido', ['atualize-se', 'Atualize-se.', 'verificar atualização', 'checar atualizações'].every(au.ehComandoAtualizar));
  checa('"abrir diário" não é atualização', !au.ehComandoAtualizar('abrir diário'));
} catch (e) { falha('auto-updater', e.message); }
try {
  const th = require('../src/main/scheduler/game-throttle');
  if (th.refreshPatterns) th.refreshPatterns();
  const fg = { processName: 'Hades', title: 'x', exePath: 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Hades\\Hades.exe', fullscreen: true, exclusive: false };
  checa('jogo em steamapps\\common (tela cheia) é detectado', th._detecta && th._detecta(fg) === 'pasta-jogo');
  checa('launcher da Riot não é jogo', th._detecta && th._detecta({ processName: 'RiotClientServices', title: '', exePath: 'D:\\Riot Games\\Riot Client\\RiotClientServices.exe', fullscreen: true }) === null);
  checa('cliente do LoL (lobby) não é jogo', th._detecta && th._detecta({ processName: 'LeagueClientUx', title: 'League of Legends', exePath: 'D:\\Riot Games\\League of Legends\\LeagueClientUx.exe', fullscreen: true }) === null);
  checa('partida do LoL é jogo', th._detecta && th._detecta({ processName: 'League of Legends', title: 'League of Legends (TM) Client', exePath: 'D:\\Riot Games\\League of Legends\\Game\\League of Legends.exe', fullscreen: true }) === 'processo');
} catch (e) { falha('game-throttle', e.message); }
Module._load = orig;

console.log('5) Chat aberto da barra (simulado)');
{
  const r = spawnSync(process.execPath, [path.join(__dirname, 'chat-simulado.js')], { encoding: 'utf8', cwd: RAIZ });
  const saida = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) passa('"Quem é você?" e "O que acha da Lily?" chegam no ai-router e voltam com resposta');
  else falha('chat-simulado.js', saida.split('\n').filter((l) => /FALHA|ERRO/.test(l)).slice(0, 3).join(' | '));
}

console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
