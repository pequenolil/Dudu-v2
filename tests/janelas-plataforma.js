'use strict';
/**
 * Janelas como plataformas (companion-vivo): caindo, o mascote pousa no topo de uma janela (só a parte do topo que
 * aparece); fora dela, cai no chão; em cima, anda só no topo dela. Sem Electron e sem Windows de verdade.
 *   node tests/janelas-plataforma.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');

const ST = {};
let emJogo = false, concentrado = false, soltou = 0;
const enviados = [];
const original = Module._load;
Module._load = function (req, parent, ...r) {
  const base = path.basename(String(req)).replace(/\.js$/, '');
  if (base === 'state-store') return { get: (k, d) => (k in ST ? ST[k] : d), set: (k, v) => { ST[k] = v; } };
  if (base === 'companion') return { emJogo: () => emJogo, cw: () => 120, aoSoltar: () => { soltou++; } };
  if (base === 'modo-desenho') return { concentrado: () => concentrado };
  if (base === 'windows') return { getCompanion: () => null };
  if (req === 'electron') return { screen: TELA };
  return original.call(this, req, parent, ...r);
};
const TELA = { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) };
function janela(x, y) {
  const w = { p: [x, y], mortas: false, isDestroyed: () => w.mortas, getPosition: () => w.p.slice(), getSize: () => [420, 460], setPosition: (a, b) => { w.p = [a, b]; },
    webContents: { send: (c, d) => enviados.push(d) } };
  return w;
}
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const V = require(path.join(RAIZ, 'src/main/features/companion-vivo'));
const chao = 1040 - 460;
const semConv = { pid: 999, conv: (j) => ({ L: j.L, T: j.T, R: j.R, B: j.B }) };

/* janelas na ordem da pilha (de cima para baixo) */
const J = [
  { hwnd: 'a', L: 500, T: 300, R: 800, B: 700, pid: 1 },     // em cima, cobre parte do topo da de baixo
  { hwnd: 'b', L: 300, T: 500, R: 1300, B: 900, pid: 2 },
  { hwnd: 'eu', L: 0, T: 400, R: 1900, B: 800, pid: 999 },   // janela do próprio Du-Du: não conta
  { hwnd: 'm', L: 0, T: 0, R: 1920, B: 1040, pid: 3, max: true }
];
const S = V.segmentos(J, semConv);
checa('topo de janela coberto por outra vira dois pedaços (só o que aparece)', S.filter((s) => s.hwnd === 'b').map((s) => s.x0 + '-' + s.x1).join(',') === '300-500,800-1300', JSON.stringify(S));
checa('janela do próprio Du-Du e maximizada não contam', !S.some((s) => s.hwnd === 'eu' || s.hwnd === 'm'));

/* boneco (lado direito): meio = x + 420 - 60 */
let w = janela(1000 - 360, -100);   // pé em 360, acima do topo da janela b (500)
V.jogar(0, 0, { win: w, screen: TELA, sincrono: true, plataformas: S });
checa('caindo em cima da janela: pousa no topo dela', w.p[1] === 500 - 460, JSON.stringify(w.p));
w = janela(650 - 360, -300);   // pé em 160, acima da janela a (300)
V.jogar(0, 0, { win: w, screen: TELA, sincrono: true, plataformas: S });
checa('em cima da janela que está por cima: pousa nela, não na de baixo', w.p[1] === 300 - 460, JSON.stringify(w.p));
w = janela(1600 - 360, 50);
V.jogar(0, 0, { win: w, screen: TELA, sincrono: true, plataformas: S });
checa('fora de qualquer janela: cai até a barra de tarefas', w.p[1] === chao);
w = janela(1000 - 360, 600 - 460);   // começa ABAIXO do topo da janela b: não sobe nela
V.jogar(0, 0, { win: w, screen: TELA, sincrono: true, plataformas: S });
checa('já abaixo do topo de uma janela: não "sobe" nela, cai até o chão', w.p[1] === chao);

/* andar em cima da janela */
ST.compPos = { x: 1000 - 360, y: 500 - 460 };
w = janela(1000 - 360, 500 - 460);
V.andar(1, 400, { win: w, sincrono: true, plataformas: S });
checa('em cima da janela: anda só até a beirada dela', w.p[1] === 500 - 460 && w.p[0] + 360 <= 1300 - 60 + 0.5 && w.p[0] + 360 >= 1200, JSON.stringify(w.p));
const fonte = fs.readFileSync(path.join(RAIZ, 'src/main/capture/window-detect.js'), 'utf8');
checa('lista de janelas do Windows com a borda de verdade e sem minimizadas/escondidas', /DuduPlat2/.test(fonte) && /IsIconic/.test(fonte) && /DwmGetWindowAttribute\(h, 9/.test(fonte) && /janelasRetangulos/.test(fonte));
checa('C# sem "\\n" (virava quebra de linha e o PowerShell ficava esperando o resto do comando)', fonte.split('\n').filter((l) => /^const CS_(JANELAS|PLAT) = /.test(l)).every((l) => l.indexOf('\\n') < 0) && fonte.split('\n').filter((l) => /^const CS_(JANELAS|PLAT) = /.test(l)).length === 2);
const js = fs.readFileSync(path.join(RAIZ, 'src/main/ipc/janelas-send.js'), 'utf8');
checa('pegou o mascote: lê as janelas; soltou: para de segurar', /vv\.segurando\(true\)/.test(js) && /segurando\(false\)/.test(js));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
