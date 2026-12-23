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
 *
 * Janelas como plataformas: caindo, ele pousa no topo da janela que estiver embaixo (só a parte do topo que aparece,
 * sem outra janela por cima). Em cima de uma janela: se ela andar, ele vai junto; se ela fechar, minimizar ou sair
 * de baixo dele, ele cai de novo. A lista vem do Windows (window-detect.janelasRetangulos, ~1x por segundo só enquanto
 * ele está em cima de uma janela; nada quando está no chão). Janelas do próprio Du-Du e maximizadas não contam.
 */
const state = require('../state-store');

const G = 1.1, ATRITO_AR = 0.995, ATRITO_CHAO = 0.72, QUIQUE = 0.45, PAREDE = 0.6, VMAX = 60, TEMPO_MAX = 8000;
let _anim = null;
let _plat = [], _platT = 0, _platLog = 0, _platBusy = false, _sobre = null, _vigia = null, _segura = false;

/* ---- janelas como plataformas ---- */
/* segmentos de topo de janela que aparecem (sem outra janela por cima cobrindo a linha do topo), em DIP */
function segmentos(janelas, opts) {
  const proprio = (opts && opts.pid) || process.pid, conv = (opts && opts.conv) || _dip;
  const js = (janelas || []).filter((j) => j.pid !== proprio).map((j) => Object.assign({}, j, conv(j)));
  const out = [];
  js.forEach((j, i) => {
    if (j.max) return;
    let segs = [[j.L, j.R]];
    for (let k = 0; k < i && segs.length; k++) {   // janelas acima na pilha que cobrem a linha do topo
      const a = js[k];
      if (!(a.T < j.T && a.B > j.T)) continue;
      const nov = [];
      for (const [x0, x1] of segs) {
        if (a.R <= x0 || a.L >= x1) { nov.push([x0, x1]); continue; }
        if (a.L > x0) nov.push([x0, a.L]);
        if (a.R < x1) nov.push([a.R, x1]);
      }
      segs = nov;
    }
    for (const [x0, x1] of segs) if (x1 - x0 >= 60) out.push({ x0, x1, y: j.T, hwnd: j.hwnd, wl: j.L });
  });
  return out;
}
function _dip(j) {
  try {
    const { screen } = require('electron');
    if (process.platform !== 'win32' || !screen.screenToDipRect) return { L: j.L, T: j.T, R: j.R, B: j.B };
    const d = screen.screenToDipRect(null, { x: j.L, y: j.T, width: j.R - j.L, height: j.B - j.T });
    return { L: d.x, T: d.y, R: d.x + d.width, B: d.y + d.height };
  } catch (_) { return { L: j.L, T: j.T, R: j.R, B: j.B }; }
}
async function atualizarPlataformas() {
  if (_platBusy) return _plat;
  _platBusy = true;
  try {
    const t0 = Date.now();
    const r = await require('../capture/window-detect').janelasRetangulos({ timeoutMs: 20000 });   // 1ª vez compila o C# (alguns segundos)
    if (r) {
      _plat = segmentos(r); _platT = Date.now();
      if (Date.now() - _platLog > 60000) {   // diagnóstico no log, no máximo 1x por minuto
        _platLog = Date.now();
        console.log('[plataformas] ' + r.length + ' janelas → ' + _plat.length + ' topos em ' + (Date.now() - t0) + ' ms' + (_plat.length ? ' (ex.: ' + _plat.slice(0, 3).map((g) => Math.round(g.x0) + '-' + Math.round(g.x1) + '@' + Math.round(g.y)).join(', ') + ')' : '') + ' [diag ' + (require('../capture/window-detect').janelasRetangulos.ultimoDiag || '?') + ']');
      }
    } else if (Date.now() - _platLog > 60000) { _platLog = Date.now(); console.warn('[plataformas] não consegui ler as janelas do Windows'); }
  } catch (e) { console.warn('[plataformas] erro:', e && e.message); } finally { _platBusy = false; }
  return _plat;
}
const _cx = (x, W, cw) => (_lado() === 'left' ? x + cw / 2 : x + W - cw / 2);   // meio do boneco na tela
/* plataforma embaixo do pé (tolerância em px) */
function _sob(segs, cx, pe, tol) {
  let melhor = null;
  for (const s of segs || []) if (cx >= s.x0 + 10 && cx <= s.x1 - 10 && Math.abs(s.y - pe) <= tol && (!melhor || Math.abs(s.y - pe) < Math.abs(melhor.y - pe))) melhor = s;
  return melhor;
}
/** está segurando o mascote (arraste): o vigia não mexe nele */
function segurando(on) { _segura = !!on; if (on) { _sobre = null; atualizarPlataformas(); } }   // pegou: já lê as janelas para quando soltar
/* em cima de uma janela: confere a cada ~1,2 s se ela continua lá (andou: vai junto; sumiu: cai) */
function vigiar() {
  if (_vigia) return;
  _vigia = setInterval(async () => {
    const w = _win();
    if (!_ok(w) || !ligado() || _emJogo() || _segura || _anim || !w.isVisible()) return;
    const pos = state.get('compPos');
    if (!pos || typeof pos.x !== 'number') return;
    const L = limites(w);
    const [x, y] = w.getPosition(), cw = _cw();
    if (Math.abs(y - L.chao) <= 6) { _sobre = null; clearInterval(_vigia); _vigia = null; return; }   // no chão: não precisa vigiar
    const segs = await atualizarPlataformas();
    if (_anim || _segura) return;
    const [x2, y2] = w.getPosition();
    if (x2 !== x || y2 !== y) return;   // mexeram nele no meio da leitura
    const pe = y + L.H, cx = _cx(x, L.W, cw);
    if (_sob(segs, cx, pe, 3)) return;   // continua em cima
    /* a janela dele andou? (mesma janela, outro lugar): vai junto */
    if (_sobre) {
      const nova = segs.find((s) => s.hwnd === _sobre.hwnd && cx + (s.wl - _sobre.wl) >= s.x0 + 10 && cx + (s.wl - _sobre.wl) <= s.x1 - 10);
      if (nova) {
        const dx = Math.round(nova.wl - _sobre.wl), dy = Math.round(nova.y - _sobre.y);
        const ny = y + dy;
        if (ny >= L.teto && ny <= L.chao) {
          try { w.setPosition(x + dx, ny); } catch (_) {}
          state.set('compPos', { x: x + dx, y: ny });
          _sobre = { hwnd: nova.hwnd, y: nova.y, wl: nova.wl };
          return;
        }
      }
    }
    _sobre = null;
    jogar(0, 0);   // a janela sumiu de baixo dele: cai (e pousa na próxima janela ou no chão)
  }, 1200);
  if (_vigia.unref) _vigia.unref();
}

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
  let vX = lim(vx), vY = lim(vy), forte = 0, quiques = 0, chao = L.chao;
  const cw = _cw(), segsDe = () => (op && op.plataformas) || _plat;   // a lista pode chegar no meio da queda (1ª leitura demora)
  if (!(op && op.plataformas) && Date.now() - _platT > 3000) atualizarPlataformas();   // velha: lê de novo para a próxima
  const t0 = Date.now();
  const fim = () => {
    parar();
    const s = chao < L.chao ? _sob(segsDe(), _cx(x, L.W, cw), y + L.H, 2) : null;
    if (s) console.log('[plataformas] pousou em cima de uma janela (topo em ' + Math.round(s.y) + ')');
    _sobre = s ? { hwnd: s.hwnd, y: s.y, wl: s.wl } : null;
    if (_sobre && !(op && op.sincrono)) vigiar();
    try { require('./companion').aoSoltar(); } catch (_) {}
    _manda(w, 'pousou', { tonto: forte > 26, quiques });
    if (op && op.fim) op.fim({ x, y, forte, quiques });
  };
  const passo = () => {
    if (!_ok(w)) { parar(); return; }
    vY += G; vX *= ATRITO_AR;
    const yAntes = y;
    x += vX; y += vY;
    /* chão do momento: a barra de tarefas ou o topo de uma janela que estava embaixo do pé antes deste passo */
    chao = L.chao;
    if (vY >= 0) { const c = _cx(x, L.W, cw); for (const sg of segsDe()) { const yw = sg.y - L.H; if (yw >= yAntes - 0.5 && yw < chao && yw >= L.teto && c >= sg.x0 + 10 && c <= sg.x1 - 10) chao = yw; } }
    if (x < L.minX) { x = L.minX; vX = Math.abs(vX) * PAREDE; _manda(w, 'parede'); }
    else if (x > L.maxX) { x = L.maxX; vX = -Math.abs(vX) * PAREDE; _manda(w, 'parede'); }
    if (y < L.teto) { y = L.teto; vY = Math.abs(vY) * 0.3; }
    if (y >= chao) {
      y = chao;
      if (vY > 6) { forte = Math.max(forte, vY); quiques++; _manda(w, 'quique', { forca: Math.min(1, vY / 40) }); vY = -vY * QUIQUE; vX *= 0.85; }
      else { vY = 0; vX *= ATRITO_CHAO; }
    }
    try { w.setPosition(Math.round(x), Math.round(y)); } catch (_) {}
    if ((y >= chao && vY === 0 && Math.abs(vX) < 0.5) || Date.now() - t0 > TEMPO_MAX) fim();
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
  const L = limites(w, op && op.screen);
  let [x, y0] = w.getPosition();
  let minX = L.minX, maxX = L.maxX, y = L.chao;
  if (!(op && op.screen) && !_noChao(w)) {   // em cima de uma janela: anda só no topo dela
    const cw = _cw(), segs = (op && op.plataformas) || _plat, s = _sob(segs, _cx(x, L.W, cw), y0 + L.H, 3);
    if (!s) return false;
    const off = _lado() === 'left' ? cw / 2 : L.W - cw / 2;   // janela x = meio do boneco - off
    minX = Math.max(minX, s.x0 + cw / 2 - off); maxX = Math.min(maxX, s.x1 - cw / 2 - off); y = y0;
  }
  const alvo = Math.max(minX, Math.min(maxX, x + Math.sign(+dir || 1) * Math.max(20, Math.min(400, +px || 120))));
  if (Math.abs(alvo - x) < 10) return false;
  let vel = 1.3;
  try { vel = require('./companion').velAndar(); } catch (_) {}   // Du-Du 3D: mais devagar, no ritmo do passo
  const v = alvo > x ? vel : -vel;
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

module.exports = { ligado, jogar, andar, parar, animando, limites, segmentos, atualizarPlataformas, segurando, vigiar, _sobre: () => _sobre };
