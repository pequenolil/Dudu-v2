'use strict';
/**
 * Bolinha de tênis anti-estresse: cai e para na barra de tarefas, quica nas paredes (avisando a batida para o
 * amasso), segura/solta pelo mouse, abre e guarda pela barra ("bola", "guarda a bola") e pela bandeja.
 *   node tests/bola.js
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
const B = require(path.join(RAIZ, 'src/main/features/bola'));
const { R, S } = B._constantes;
const passos = (n) => { for (let i = 0; i < n; i++) B._passo(0.016); };
B.abrir();
passos(700);
const st = B._estado();
checa('cai e para em cima da barra de tarefas', Math.abs(st.y - (WA.height - R)) < 0.5 && st.vy === 0, JSON.stringify({ y: st.y, vy: st.vy }));
checa('quicou no chão avisando a batida (para amassar)', enviados.some(([c, p]) => c === 'bola:bate' && p.ny === -1 && p.forca > 2));
checa('a janela acompanha a bola', pos[0] === Math.round(st.x - S / 2) && pos[1] === Math.round(st.y - S / 2));
/* jogar para a direita: bate na parede */
enviados.length = 0;
B.pega(); checa('segurando: a janela pega o mouse', ignora === false);
for (let i = 0; i < 20; i++) { cursor = { x: 900 + i * 40, y: 600 }; B._passo(0.016); }
B.larga();
passos(120);
checa('jogada rápido para a direita: bate na parede da direita', enviados.some(([c, p]) => c === 'bola:bate' && p.nx === -1), JSON.stringify(enviados.filter((e) => e[0] === 'bola:bate').map((e) => e[1])));
const s2 = B._estado();
checa('nunca sai da tela', s2.x >= WA.x + R - 0.5 && s2.x <= WA.width - R + 0.5 && s2.y <= WA.height - R + 0.5);
enviados.length = 0; B.pega(); B.larga();
checa('soltar parada: volta balançando', enviados.some(([c]) => c === 'bola:solta'));
const barra = fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8');
const re = /const mb = (\/\^.*\$\/)\.exec\(ns\)/.exec(barra);
const rx = re && eval(re[1]);
checa('barra: "bola", "bolinha de tênis", "guarda a bola"', rx && ['bola', 'bolinha', 'bolinha de tênis', 'guarda a bola', 'me dá a bolinha'].every((f) => rx.test(f)) && !rx.test('bola de neve no lol'));
checa('bandeja: Bolinha de tênis', /Bolinha de tênis/.test(fs.readFileSync(path.join(RAIZ, 'src/main/index.js'), 'utf8')));
checa('modelo da bola no app', fs.existsSync(path.join(RAIZ, 'assets/personagens/3d/bola_tenis.glb')));
/* saque do tenista: a bola sai do ponto da raquete com velocidade */
B.fechar(); B.abrir({ x: 300, y: 500, vx: 1450, vy: 120 });
const s3 = B._estado();
checa('saque do tenista: a bola sai da raquete já voando para a direita', s3.x === 300 && s3.y === 500 && s3.vx === 1450);
const ipc = fs.readFileSync(path.join(RAIZ, 'src/main/ipc-registry.js'), 'utf8');
checa('o tenista só saca com o mascote aparecendo (modo companheiro desligado: nada de bola do nada)', /comp:preparaBola', \(\) => \{ if \(!_mascoteNaTela\(\)\) return;/.test(ipc) && /comp:lancaBola', \(_e, p\) => \{ if \(!_mascoteNaTela\(\)\) return;/.test(ipc) && /require\('\.\/features\/companion'\)\.isOpen\(\)/.test(ipc));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
