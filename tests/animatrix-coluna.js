'use strict';
/**
 * Animatrix (programa de animação do amigo do Lucas, solto em C:\Animatrix): "abrir animatrix" / "programa de animação"
 * acham o .exe (não tem atalho no Iniciar), e a coluna de programas ao lado da barra ganha o ícone dele
 * (só quando o programa existe no PC).   node tests/animatrix-coluna.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-animatrix-'));
const EXE = path.join(TMP, 'Animatrix.exe');
fs.writeFileSync(EXE, 'x');
fs.writeFileSync(path.join(TMP, 'Animatrix.pck'), 'p');   // Godot: .exe com o .pck do mesmo nome (senão o do C:\\Animatrix de verdade ganha)
const CFG = { 'quadros.animatrix': EXE };
const spawns = [];
const original = Module._load;
Module._load = function (req, parent, ...r) {
  const base = path.basename(String(req)).replace(/\.js$/, '');
  if (req === 'electron') return { app: { getPath: () => TMP }, shell: { openPath: async () => '' }, ipcMain: { handle() {}, removeHandler() {}, on() {} }, clipboard: {}, nativeImage: {}, dialog: {}, BrowserWindow: {} };
  if (base === 'config-store') return { get: (k, d) => (k in CFG ? CFG[k] : d), set: (k, v) => { CFG[k] = v; } };
  if (req === 'child_process') {
    const cp = original.call(this, req, parent, ...r);
    return Object.assign({}, cp, { spawn: (exe, args, o) => { spawns.push({ exe, args, o }); return { on() { return this; }, unref() {} }; } });
  }
  return original.call(this, req, parent, ...r);
};
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

const GL = require(path.join(RAIZ, 'src/main/features/game-launcher'));
const Q = require(path.join(RAIZ, 'src/main/features/quadros-video'));
checa('acha o .exe pelo caminho da config (quadros.animatrix)', GL.animatrixExe() === EXE, GL.animatrixExe());
{ /* Godot: o .exe precisa ter o mesmo nome do .pck; com um .exe renomeado ao lado, usa o que tem o .pck */
  const D = path.join(TMP, 'godot'); fs.mkdirSync(D);
  const ren = path.join(D, 'Animatrix.exe'), orig = path.join(D, 'BancadaAnimacao.exe');
  fs.writeFileSync(ren, 'x'); fs.writeFileSync(orig, 'x'); fs.writeFileSync(path.join(D, 'BancadaAnimacao.pck'), 'p');
  CFG['quadros.animatrix'] = ren;
  checa('prefere o .exe que tem o .pck com o mesmo nome (renomear quebra o Godot)', GL.animatrixExe() === orig, GL.animatrixExe());
  CFG['quadros.animatrix'] = EXE;
}
const idx = GL.appsIndex();
checa('entra na lista de programas do Du-Du (sem atalho no Iniciar)', idx.some((a) => a.key === 'animatrix' && a.exe === EXE));
const f1 = GL.find('animatrix'), f2 = GL.find('programa de animação'), f3 = GL.find('bancada animação');
checa('"abrir animatrix" / "programa de animação" / "bancada animação" acham ele', [f1, f2, f3].every((f) => f && f.exe === EXE), JSON.stringify([f1, f2, f3].map((f) => f && f.nome)));
const r = Q.abrirAnimatrixApp();
checa('coluna: abre o programa inteiro, sem argumentos', r.ok && spawns.length === 1 && spawns[0].exe === EXE && spawns[0].args.length === 0 && spawns[0].o.detached === true);
CFG['quadros.animatrix'] = path.join(TMP, 'nao-existe.exe');
const semPrograma = !GL.animatrixExe() || /^C:\\Animatrix/.test(GL.animatrixExe());
checa('sem o programa: avisa em vez de quebrar', semPrograma && (GL.animatrixExe() || Q.abrirAnimatrixApp().ok === false));

const win = fs.readFileSync(path.join(RAIZ, 'src/main/windows.js'), 'utf8');
const dock = fs.readFileSync(path.join(RAIZ, 'src/renderer/dock/index.html'), 'utf8');
checa('coluna: botão do Animatrix escondido até o main dizer que ele existe (?anim=1)', /data-p="animatrix"[^>]*hidden/.test(dock) && /get\('anim'\) === '1'/.test(dock) && /\.dock button\[hidden\]\{display:none\}/.test(dock) && /_q\.query\.anim = /.test(win));
checa('coluna: o clique abre pelo quadros-video', /animatrix: \(\) => require\('\.\/features\/quadros-video'\)\.abrirAnimatrixApp\(\)/.test(win));
const svg = fs.readFileSync(path.join(RAIZ, 'src/renderer/dock/animatrix.svg'), 'utf8');
checa('ícone no mesmo traço dos outros da coluna (fundo #ffe3a2, contorno #fa4043)', /^<svg[^>]+viewBox='0 0 256 256'/.test(svg) && /fill='#ffe3a2'/.test(svg) && /stroke='#fa4043'/.test(svg));
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
