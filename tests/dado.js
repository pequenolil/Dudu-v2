'use strict';
/**
 * Dado D20 solto na tela (features/dado.js, mesma física da bolinha): cai e para no chão, jogado parado dá um pulinho,
 * clique não joga; barra ("dado", "rola um d20", "guarda o dado") e bandeja; o desenho sorteia e avisa o número.
 *   node tests/dado.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

const WA = { x: 0, y: 0, width: 1920, height: 1040 };
let cursor = { x: 900, y: 300 }, pos = null, ignora = null;
const enviados = [];
class JanelaFalsa {
  constructor(o) { pos = [o.x, o.y]; this.webContents = { send: (c, p) => enviados.push([c, p]) }; }
  setAlwaysOnTop() {} setIgnoreMouseEvents(v) { ignora = v; } loadFile() { return Promise.resolve(); } once() {} on() {} showInactive() {}
  isDestroyed() { return false; } setPosition(x, y) { pos = [x, y]; } destroy() {}
}
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { BrowserWindow: JanelaFalsa, screen: { getCursorScreenPoint: () => cursor, getDisplayNearestPoint: () => ({ workArea: WA }) } };
  if (/game-overlay$/.test(req)) return { register() {} };
  return original.call(this, req, parent, ...r);
};
const D = require(path.join(RAIZ, 'src/main/features/dado'));
const { R } = D._constantes;
const passos = (n) => { for (let i = 0; i < n; i++) D._passo(0.016); };
checa('"rola um dado": abre e avisa o desenho para rolar ao carregar', D.rolar().ok && D.pronto() === true && D.pronto() === false);
passos(500);
const st = D._estado();
checa('cai e para no chão (barra de tarefas)', Math.abs(st.y - (WA.height - R)) < 0.5 && st.vy === 0, JSON.stringify({ y: st.y, vy: st.vy }));
enviados.length = 0; D.pega(); D.larga({ clique: true });
checa('clique rápido parado: não joga', D._estado().vy === 0 && enviados.some(([c, p]) => c === 'dado:larga'));
D.pega(); D.larga();
checa('solto parado (segurou): dá um pulinho para rolar', D._estado().vy < 0);
let falou = null;
require.cache[require.resolve(path.join(RAIZ, 'src/main/features/companion'))] = { exports: { ativo: () => true, say: (t, h) => { falou = [t, h]; } } };
D.resultado(20);
checa('caiu 20: o Du-Du comemora (modo companheiro)', falou && /20/.test(falou[0]) && falou[1] === 'animado');
D.resultado(99); checa('número inválido é ignorado', /20/.test(falou[0]));
const barra = fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8');
const re = /const md = (\/\^.*\$\/)\.exec\(ns\)/.exec(barra), rx = re && eval(re[1]);
checa('barra: "dado", "d20", "rola um dado", "guarda o dado"', rx && ['dado', 'd20', 'rola um dado', 'rolar o d20', 'guarda o dado', 'joga um d 20'].every((f) => rx.test(f)) && !rx.test('dados do pc'));
const rj = fs.readFileSync(path.join(RAIZ, 'src/renderer/dado/dado.js'), 'utf8');
checa('desenho: sorteia 1–20, troca a face no giro e avisa o número', /function sorteia\(\)/.test(rj) && /mistura\('face_' \+ numero/.test(rj) && /B\.resultado\(numero\)/.test(rj) && /'critico'/.test(rj) && /'falha'/.test(rj));
checa('bandeja: Dado D20; modelo no app', /Dado D20/.test(fs.readFileSync(path.join(RAIZ, 'src/main/index.js'), 'utf8')) && fs.existsSync(path.join(RAIZ, 'assets/personagens/3d/d20.glb')));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
