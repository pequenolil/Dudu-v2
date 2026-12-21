'use strict';
/**
 * "abrir clip studio" abre o Clip Studio PAINT (não o hub "CLIP STUDIO"), e a lista de janelas abertas
 * (gatilhos, modo desenho, modo jogo) tem reserva quando o C# do PowerShell não compila a tempo.
 *   node tests/launcher-janelas.js        (roda também no `npm test`)
 */
const path = require('path');
const Module = require('module');

const RAIZ = path.resolve(__dirname, '..');
const noop = () => undefined;
let modoCs = 'falha';
const chamadas = [];
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return new Proxy({ app: { getPath: () => require('os').tmpdir(), isPackaged: false, getVersion: () => '0.0.0', on: noop } }, { get: (t, k) => (k in t ? t[k] : noop) });
  if (req === 'electron-store') return class { constructor() { this.d = {}; } get(k, d) { return d; } set() {} has() { return false; } delete() {} get store() { return {}; } };
  if (/powershell-pool$/.test(String(req))) {
    return {
      exec: async (cmd) => {
        const cs = /DuduWins/.test(cmd); chamadas.push(cs ? 'cs' : 'gp');
        if (cs && modoCs === 'falha') throw new Error('timeout de 21000ms');
        return cs ? 'Sem título - CLIP STUDIO PAINT\x1fCLIPStudioPaint\x1f12\n' : '\x1fCLIPStudioPaint\x1f12\r\n\x1fexplorer\x1f40\r\n';
      },
      aquecer: noop
    };
  }
  return original.call(this, req, parent, ...r);
};

let falhas = 0, ok = 0;
const checa = (nome, cond, det) => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

(async () => {
  console.log('1) "abrir clip studio"');
  const L = require(path.join(RAIZ, 'src/main/features/game-launcher'));
  const mk = (nome, extra) => Object.assign({ nome, key: L.keyOf(nome), lnk: 'x.lnk', rank: 2 }, extra || {});
  L._teste.setIndex([mk('CLIP STUDIO'), mk('CLIP STUDIO PAINT'), mk('Discord')]);
  for (const f of ['clip studio', 'Clip Studio', 'clip', 'csp']) {
    const a = L.find(f, { semVerbo: true });
    checa('"' + f + '" → CLIP STUDIO PAINT', !!a && a.nome === 'CLIP STUDIO PAINT', a && a.nome);
  }
  checa('"discord" continua igual', (L.find('discord') || {}).nome === 'Discord');
  L._teste.setIndex([mk('CLIP STUDIO'), mk('CLIP STUDIO PAINT Ver. 4.0.6', { dir: 'C:\\x', rank: 1 })]);
  checa('Paint com versão no nome também', (L.find('clip studio') || {}).nome === 'CLIP STUDIO PAINT Ver. 4.0.6');
  L._teste.setIndex([mk('CLIP STUDIO')]);
  checa('sem o Paint instalado, abre o que tiver', (L.find('clip studio') || {}).nome === 'CLIP STUDIO');
  L._teste.setIndex(null);

  console.log('2) Janelas abertas quando o C# não compila a tempo');
  const W = require(path.join(RAIZ, 'src/main/capture/window-detect'));
  const avisos = []; const ow = console.warn; console.warn = (m) => avisos.push(String(m));
  try {
    let r = await W.janelasVisiveis();
    checa('1ª falha do C# → lista vem do Get-Process', !!r && r[0] && r[0].processName === 'CLIPStudioPaint' && chamadas.join() === 'cs,gp', chamadas.join());
    chamadas.length = 0; r = await W.janelasVisiveis();
    checa('2ª falha → ainda devolve a lista', !!r && r.length === 2 && chamadas.join() === 'cs,gp', chamadas.join());
    chamadas.length = 0; r = await W.janelasVisiveis();
    checa('depois de 2 falhas nem tenta compilar de novo (sem gastar CPU a cada 30 s)', chamadas.join() === 'gp' && !!r && r.length === 2, chamadas.join());
    const fonte = require('fs').readFileSync(path.join(RAIZ, 'src/main/capture/window-detect.js'), 'utf8');
    const cs = (fonte.match(/const CS_JANELAS = '([^\n]*)';/) || [])[1] || '';
    checa('a lista em C# lê o título sem mandar mensagem (não trava com programa "Não respondendo")', /InternalGetWindowText\(h, t, 512\)/.test(cs) && !/[^l]GetWindowText\(h/.test(cs));
    const reserva = (fonte.match(/const PS_PROCS_JANELA = "([^\n]*)";/) || [])[1] || '';
    checa('a reserva (Get-Process) não lê MainWindowTitle', !!reserva && !/MainWindowTitle/.test(reserva));
    checa('avisa no log uma vez só', avisos.filter((a) => /\[janelas\]/.test(a)).length === 1, avisos.join(' | '));
  } finally { console.warn = ow; }

  console.log('3) Gatilho "Clip Studio" com a lista do Get-Process');
  const G = require(path.join(RAIZ, 'src/main/features/gatilhos'));
  const bate = G._bate || (G._teste && G._teste.bate);
  if (bate) checa('o gatilho reconhece o CLIPStudioPaint aberto', !!bate('Clip Studio', [{ title: 'Sem título - CLIP STUDIO PAINT', processName: 'CLIPStudioPaint', pid: 12 }]));
  else console.log('  (gatilhos não expõe _bate; pulei)');

  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('ERRO NO TESTE:', e); process.exit(2); });
