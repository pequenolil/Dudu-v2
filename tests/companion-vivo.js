'use strict';
/**
 * Du-Du vivo na tela (src/main/features/companion-vivo.js), sem Electron de verdade: jogado ele cai, quica no chão e
 * nas bordas e para; tombo forte = tonto; sem força só cai; em jogo e desligado não faz nada; anda só no chão e solto.
 *   node tests/companion-vivo.js   (roda também no `npm test`)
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

let w = janela(900, 100), fim = null;
checa('jogado para cima e para o lado: cai, quica e para no chão (a barra de tarefas)', V.jogar(1.2, -1.5, { win: w, screen: TELA, sincrono: true, fim: (r) => { fim = r; } }) && w.p[1] === chao && fim && fim.quiques >= 1 && soltou === 1, JSON.stringify(w.p));
checa('quicou: o renderer achata o boneco; tombo forte deixa tonto', enviados.some((e) => e.tipo === 'quique') && enviados.some((e) => e.tipo === 'pousou' && e.tonto === true));
const L = V.limites(w, TELA);
checa('nunca sai da tela (fica entre as bordas)', w.p[0] >= L.minX && w.p[0] <= L.maxX);
enviados.length = 0; w = janela(1400, chao - 20);
V.jogar(30, 0, { win: w, screen: TELA, sincrono: true });
checa('jogado com força para a direita: bate na borda e volta', enviados.some((e) => e.tipo === 'parede') && w.p[0] <= L.maxX);
enviados.length = 0; w = janela(600, chao - 200);
V.jogar(0, 0, { win: w, screen: TELA, sincrono: true });
checa('solto parado no ar: só cai (sem ficar tonto de uma queda pequena)', w.p[1] === chao && !enviados.some((e) => e.tonto === true), JSON.stringify(enviados.slice(-1)));
emJogo = true;
checa('em jogo não cai (o mascote fica parado por cima do jogo)', V.jogar(1, 1, { win: janela(500, 100), screen: TELA, sincrono: true }) === false);
emJogo = false; ST['comp.vivo'] = false;
checa('desligado nas Configurações: solta normal', V.jogar(1, 1, { win: janela(500, 100), screen: TELA, sincrono: true }) === false);
delete ST['comp.vivo'];

console.log('2) Andar');
w = janela(800, chao);
checa('ainda preso na borda (nunca foi arrastado): não sai andando', V.andar(1, 200, { win: w, screen: TELA, sincrono: true }) === false);
ST.compPos = { x: 800, y: chao };
enviados.length = 0;
checa('solto no chão: anda até onde pediu e avisa o renderer (passinhos)', V.andar(1, 200, { win: w, screen: TELA, sincrono: true }) && w.p[0] === 1000 && w.p[1] === chao && enviados[0].tipo === 'anda' && enviados[enviados.length - 1].tipo === 'parou', JSON.stringify(w.p));
V.andar(1, 400, { win: w, screen: TELA, sincrono: true });
checa('não passa da borda da tela', w.p[0] <= V.limites(w, TELA).maxX);
concentrado = true;
checa('desenhando concentrado: não anda (não tira a atenção)', V.andar(-1, 200, { win: w, screen: TELA, sincrono: true }) === false);
concentrado = false;

console.log('3) Ligações');
const ler = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const js = ler('src/renderer/companion/renderer.js'), css = ler('src/renderer/companion/styles.css'), send = ler('src/main/ipc/janelas-send.js');
checa('soltar manda a velocidade do mouse; agarrar no ar para a queda', /api\.compDrop\(v\[0\],v\[1\]\)/.test(js) && /companion-vivo'\)\.jogar\(vx, vy\)/.test(send) && /companion-vivo'\)\.parar\(\)/.test(send));
checa('animações por código: apertar, pendurado, achatar, tonto, andar, carinho, zzz dormindo', ['#ch.aperta', '#root.drag #ch', '#ch.achata', '#ch.tonto', '#ch.andando', '#ch.carinho', '#root.sono #fx::before'].every((s) => css.includes(s)) && /prefers-reduced-motion/.test(css));
checa('carinho: passar o mouse de um lado para o outro (com tempo entre um e outro)', /function cafune/.test(js) && /carD>520&&t-carT>6000/.test(js));
checa('dá para desligar (Configurações: "Du-Du vivo na tela")', /"compVivo","Du-Du vivo na tela"/.test(ler('src/renderer/config.html')) && /compVivo: +\{ get: \(\) => state\.get\('comp\.vivo', true\) !== false/.test(ler('src/main/ipc/config-seguro.js')));

console.log('4) Soltar perto da borda (o boneco sumia)');
{
  const cp = ler('src/main/features/companion.js').replace(/\r\n/g, '\n');
  const pedaco = /function _bonecoX[\s\S]*?\nfunction garantirVisivel\(\) \{[\s\S]*?\n\}/.exec(cp);
  checa('achou aoSoltar e garantirVisivel', !!pedaco);
  const S = { compSide: 'left' }, win = { p: [2560 - 120, 400], getPosition: () => win.p.slice(), getSize: () => [420, 460], setPosition: (a, b) => { win.p = [a, b]; } };
  const TELA2 = { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 2560, height: 1080 } }), getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 2560, height: 1080 } }], getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 2560, height: 1080 } }) };
  const f = new Function('state', '_safe', '_cw', '_side', '_send', 'PUSH', '_buildCfg', 'require', 'console', pedaco[0] + '; return { aoSoltar, garantirVisivel };')(
    { get: (k, d) => (k in S ? S[k] : d), set: (k, v) => { S[k] = v; } }, (fn) => fn(win), () => 120, () => (S.compSide === 'left' ? 'left' : 'right'), () => {}, {}, () => ({}), () => ({ screen: TELA2 }), { log() {} });
  const antes = win.p[0];   // boneco (lado esquerdo da janela) encostado na borda direita da tela
  f.aoSoltar();
  const bx = S.compSide === 'left' ? win.p[0] : win.p[0] + 420 - 120;
  checa('soltou na borda direita com o boneco do lado esquerdo: o lado vira "right" e a janela anda; o boneco fica no mesmo lugar e inteiro na tela', S.compSide === 'right' && bx === antes && bx + 120 <= 2560, JSON.stringify({ p: win.p, S }));
  win.p = [5000, 5000]; S.compSide = 'right';
  checa('boneco fora de todos os monitores: volta para o canto (o atalho abre o chat nele)', f.garantirVisivel() === true && win.p[0] + 420 <= 2560 && win.p[1] + 460 <= 1080);
  checa('o atalho, no modo companheiro, garante o boneco na tela antes de abrir o chat', /companion'\)\.garantirVisivel\(\); \} catch \((?:_|e)\) \{[^}]*\}   \/\/ o chat abre no boneco/.test(ler('src/main/windows.js')));
}
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
