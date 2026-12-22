'use strict';
/**
 * @module features/companion-vivo
 * @description Du-Du vivo na tela, etapa 1 (só código, com o PNG de sempre; os desenhos próprios vêm depois):
 *   - jogar: soltou o mascote depois de arrastar → ele cai com gravidade, quica no chão (barra de tarefas) e nas
 *     bordas da tela, com atrito; tombo forte deixa ele tonto (o renderer anima: achata, quica, estrelinhas).
 *   - andar: de vez em quando, parado no chão, o renderer pede para andar um pouco para um lado (compAndar).
 * Liga/desliga: state comp.vivo (Configurações → Janelas e atalhos → "Du-Du vivo na tela"; padrão ligado).
 * Em jogo não faz nada (o mascote fica parado por cima do jogo); andar também espera enquanto você desenha.
 * A conta é feita aqui (sabe a tela e a janela); o renderer só manda a velocidade do arremesso e anima o boneco.
 */
const state = require('../state-store');

const G = 1.1, ATRITO_AR = 0.995, ATRITO_CHAO = 0.72, QUIQUE = 0.45, PAREDE = 0.6, VMAX = 60, TEMPO_MAX = 8000;
let _anim = null;

const ligado = () => state.get('comp.vivo', true) !== false;
const _ok = (w) => w && !w.isDestroyed();
const _win = () => { try { return require('../windows').getCompanion(); } catch (_) { return null; } };
const _emJogo = () => { try { return require('./companion').emJogo(); } catch (_) { return false; } };
const _cw = () => { try { return require('./companion').cw(); } catch (_) { return 120; } };
const _lado = () => (state.get('compSide', 'right') === 'left' ? 'left' : 'right');
function _manda(w, tipo, extra) { try { if (_ok(w)) w.webContents.send('comp:anim', Object.assign({ tipo }, extra || {})); } catch (_) {} }

/* limites onde o mascote pode ficar: o boneco fica embaixo, encostado no lado do balão (420×460, boneco ~120 px) */
function limites(w, scr) {
  const [x, y] = w.getPosition(), [W, H] = w.getSize();
  const screen = scr || require('electron').screen;
  const cw = _cw(), lado = _lado(), chh = Math.round(cw * 1.25);
  const bx = lado === 'left' ? x : x + W - cw;   // o monitor é o do BONECO (o meio da janela pode estar fora da tela)
  const d = screen.getDisplayNearestPoint({ x: Math.round(bx + cw / 2), y: Math.round(y + H - cw / 2) }).workArea;
  return {
    d, W, H,
    chao: d.y + d.height - H,                                    // pés na barra de tarefas
    teto: d.y - H + chh,                                         // cabeça no alto da tela
    minX: lado === 'right' ? d.x - W + cw : d.x,                 // boneco encostado na esquerda
    maxX: lado === 'right' ? d.x + d.width - W : d.x + d.width - cw
  };
}
const _noChao = (w) => { try { const L = limites(w); return Math.abs(w.getPosition()[1] - L.chao) <= 6; } catch (_) { return false; } };

function parar() { if (_anim) { clearInterval(_anim); _anim = null; } }
const animando = () => !!_anim;

/**
 * Soltou depois de arrastar. vx/vy em px/ms (velocidade do mouse no fim do arraste).
 * @returns {boolean} true = começou a cair (aoSoltar é chamado no fim); false = solta normal
 */
function jogar(vx, vy, op) {
  const w = (op && op.win) || _win();
  if (!_ok(w) || !ligado() || _emJogo()) return false;
  parar();
  const L = limites(w, op && op.screen);
  let [x, y] = w.getPosition();
  const lim = (v) => Math.max(-VMAX, Math.min(VMAX, (+v || 0) * 16));   // px/ms → px por quadro (16 ms)
  let vX = lim(vx), vY = lim(vy), forte = 0, quiques = 0;
  const t0 = Date.now();
  const fim = () => {
    parar();
    try { require('./companion').aoSoltar(); } catch (_) {}
    _manda(w, 'pousou', { tonto: forte > 26, quiques });
    if (op && op.fim) op.fim({ x, y, forte, quiques });
  };
  const passo = () => {
    if (!_ok(w)) { parar(); return; }
    vY += G; vX *= ATRITO_AR;
    x += vX; y += vY;
    if (x < L.minX) { x = L.minX; vX = Math.abs(vX) * PAREDE; _manda(w, 'parede'); }
    else if (x > L.maxX) { x = L.maxX; vX = -Math.abs(vX) * PAREDE; _manda(w, 'parede'); }
    if (y < L.teto) { y = L.teto; vY = Math.abs(vY) * 0.3; }
    if (y >= L.chao) {
      y = L.chao;
      if (vY > 6) { forte = Math.max(forte, vY); quiques++; _manda(w, 'quique', { forca: Math.min(1, vY / 40) }); vY = -vY * QUIQUE; vX *= 0.85; }
      else { vY = 0; vX *= ATRITO_CHAO; }
    }
    try { w.setPosition(Math.round(x), Math.round(y)); } catch (_) {}
    if ((y >= L.chao && vY === 0 && Math.abs(vX) < 0.5) || Date.now() - t0 > TEMPO_MAX) fim();
  };
  if (op && op.sincrono) { for (let i = 0; i < 2000 && (i === 0 || _anim); i++) { if (i === 0) _anim = 1; passo(); } return true; }   // testes
  _anim = setInterval(passo, 16);
  return true;
}

/**
 * Andar um pouco pelo chão (o renderer pede quando está à toa). dir -1/1, px até 400.
 * Só no chão, solto (já arrastado uma vez), fora de jogo e sem desenhar concentrado.
 */
function andar(dir, px, op) {
  const w = (op && op.win) || _win();
  if (!_ok(w) || !ligado() || _emJogo() || _anim) return false;
  try { if (require('./modo-desenho').concentrado()) return false; } catch (_) {}
  const pos = state.get('compPos');
  if (!pos || typeof pos.x !== 'number') return false;   // ainda preso na borda (espiando): não sai andando
  if (!(op && op.screen) && !_noChao(w)) return false;
  const L = limites(w, op && op.screen);
  let [x] = w.getPosition();
  const y = L.chao;
  const alvo = Math.max(L.minX, Math.min(L.maxX, x + Math.sign(+dir || 1) * Math.max(20, Math.min(400, +px || 120))));
  if (Math.abs(alvo - x) < 10) return false;
  const v = alvo > x ? 1.3 : -1.3;
  _manda(w, 'anda', { dir: Math.sign(v) });
  const passo = () => {
    if (!_ok(w)) { parar(); return; }
    x += v;
    const chegou = v > 0 ? x >= alvo : x <= alvo;
    if (chegou) x = alvo;
    try { w.setPosition(Math.round(x), y); } catch (_) {}
    if (chegou) { parar(); state.set('compPos', { x: Math.round(x), y }); _manda(w, 'parou'); }   // sem aoSoltar: o balão não troca de lado no meio do passeio
  };
  if (op && op.sincrono) { _anim = 1; for (let i = 0; i < 1000 && _anim; i++) passo(); return true; }
  _anim = setInterval(passo, 16);
  return true;
}

module.exports = { ligado, jogar, andar, parar, animando, limites };
