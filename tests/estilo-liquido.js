'use strict';
/**
 * Estilo de barra "Vidro Líquido" (30/12): presente nas duas cópias dos estilos, na Aparência, nos ícones, no leitor e no
 * comando de voz; e as contas da lente, do tom da letra e da escolha do monitor.   node tests/estilo-liquido.js
 */
const fs = require('fs');
const path = require('path');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome); } };
const ler = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');

const bloco = (s) => s.slice(s.indexOf('/* ---------- Vidro Líquido'), s.indexOf('@keyframes aOpenLiq'));
for (const p of ['src/renderer/shared/', 'src/renderer/']) {
  const js = ler(p + 'estilos.js'), css = ler(p + 'estilos.css');
  checa(p + ': na lista, com cor de cursor e visual', /liquido:\s+\{ n: 'Vidro Líquido'/.test(js) && /"liquido":\[/.test(js) && /\[data-sty=liquido\]\{--a0:/.test(css) && /html\.ab\[data-sty=liquido\]/.test(css));
}
checa('as duas cópias têm o mesmo visual', bloco(ler('src/renderer/shared/estilos.css')) === bloco(ler('src/renderer/estilos.css')));
checa('Aparência, ícones, leitor e sons', /"Vidro e Frutiger",\["liquido"/.test(ler('src/renderer/aparencia.html')) && /liquido: 'brilho'/.test(ler('src/renderer/command/icones.js')) && /liquido: \[215, 30\]/.test(ler('src/renderer/leitor/tema.js')) && /liquido: 'bolha'/.test(ler('src/renderer/shared/sons-ui.js')));
checa('"estilo vidro líquido" pela barra', /'vidro líquido': 'liquido'/.test(ler('src/main/utils/extras.js')));
checa('ligado na janela da barra e na página', /vidro-barra'\)\.liga\(win\)/.test(ler('src/main/windows.js')) && /vidro-barra\.js/.test(ler('src/renderer/command/index.html')) && /barra:vidro-usa/.test(ler('src/preload/preload.js')));

const M = require(path.join(RAIZ, 'src/main/features/vidro-barra.js'));
checa('só tira foto no Windows que sabe esconder a barra dela', M.suporta('win32', '10.0.22631') && M.suporta('win32', '10.0.19041') && !M.suporta('win32', '10.0.18363') && !M.suporta('linux', '6.1.0') && !M.suporta('win32', ''));
const F = [{ display_id: '1' }, { display_id: '2' }];
checa('dois monitores: usa o certo; na dúvida, nenhum', M.escolheFonte(F, 2) === F[1] && M.escolheFonte(F, 9) === null && M.escolheFonte([{ display_id: '' }], 9) !== null && M.escolheFonte([], 1) === null);
const src = ler('src/main/features/vidro-barra.js');
checa('a foto não vai para arquivo e some ao fechar', !/writeFile|createWriteStream/.test(src) && /win\.on\('hide', _limpa\)/.test(src));

require(path.join(RAIZ, 'src/renderer/command/vidro-barra.js'));
const V = globalThis.VidroBarra, m = V.mapa(552, 58, 27, 2), px = (x, y) => { const k = (y * m.w + x) * 4; return [m.d[k], m.d[k + 1]]; };
const c = px(m.w >> 1, m.h >> 1), e = px(13, m.h >> 1), d = px(m.w - 14, m.h >> 1);
checa('lente: o meio quase não mexe e as pontas puxam para dentro', Math.abs(c[0] - 128) <= 1 && Math.abs(c[1] - 128) <= 8 && e[0] > 200 && d[0] < 56);
const g = { w: 4, h: 2, l: [0, 0, 1, 1, 0, 0, 1, 1] };
checa('claridade do pedaço certo, sem sair da foto', V.claridade(g, 0, 0, 2, 2) === 0 && V.claridade(g, 2, 0, 4, 2) === 1 && V.claridade(g, 1, 0, 3, 2) === 0.5 && V.claridade(g, -9, -9, -5, -5) === 0 && V.claridade(g, 50, 50, 60, 60) === 1);
checa('letra clara no escuro, escura no claro, sem piscar no meio', V.tom(.1, null) === 1 && V.tom(.9, null) === 0 && V.tom(.52, 1) === 1 && V.tom(.48, 0) === 0 && V.tom(.6, 1) === 0 && V.tom(.4, 0) === 1);
/* o ciclo da foto, com Electron de mentira: abrir, arrastar, fechar no meio, jogo e outro estilo */
(async () => {
  const Module = require('module'), EventEmitter = require('events'), os = require('os');
  let visivel = false, jogo = false, estilo = 'liquido', fotos = 0, protecao = [], falha = false; const msgs = [];
  const win = Object.assign(new EventEmitter(), { isDestroyed: () => false, isVisible: () => visivel, getBounds: () => ({ x: 100, y: 50, width: 580, height: 86 }), setContentProtection: (v) => protecao.push(v), webContents: { send: (c, d) => msgs.push(d) } });
  const ipcMain = new EventEmitter(), tela = { id: 7, size: { width: 1920, height: 1080 }, bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
  const falsos = { electron: { ipcMain, screen: { getDisplayMatching: () => tela }, desktopCapturer: { getSources: async () => { fotos++; if (falha) throw new Error('sem foto'); return [{ display_id: '7', thumbnail: { isEmpty: () => false, toJPEG: () => Buffer.from('x') } }]; } } },
    '../game/game-overlay': { isGameMode: () => jogo }, '../utils/bar-look': { buildLook: () => ({ estilo }) }, '../state-store': { get: () => undefined }, '../utils/aviso-erro': { avisa: () => {} } };
  const carrega = Module._load, plat = Object.getOwnPropertyDescriptor(process, 'platform'), rel = os.release, log = console.log;
  Module._load = function (r) { return falsos[r] || carrega.apply(this, arguments); };
  Object.defineProperty(process, 'platform', { value: 'win32' }); os.release = () => '10.0.22631';
  const espera = (ms) => new Promise((s) => setTimeout(s, ms));
  const abre = async (ms) => { msgs.length = 0; fotos = 0; protecao = []; visivel = true; win.emit('show'); console.log = () => {}; await espera(ms); console.log = log; };
  const fecha = () => { visivel = false; win.emit('hide'); };
  try {
    M.liga(win);
    await abre(160);
    checa('abrir: uma foto, com a barra fora dela, e a proteção é solta depois', fotos === 1 && msgs.some((m) => m && m.url && m.janela.x === 100) && protecao[0] === true && protecao[protecao.length - 1] === false);
    msgs.length = 0; win.emit('move');
    checa('arrastar: manda só o lugar', msgs.length === 1 && msgs[0].janela && !msgs[0].url);
    fecha(); checa('fechar: descarta a foto', msgs[msgs.length - 1] === null);
    await abre(20); fecha(); await espera(150);
    checa('fechou antes da foto: não chega foto atrasada e a proteção é solta', !msgs.some((m) => m && m.url) && protecao[protecao.length - 1] === false);
    jogo = true; await abre(160); checa('em jogo: sem foto', fotos === 0 && !protecao.length); fecha(); jogo = false;
    estilo = 'xp'; await abre(160); checa('outro estilo: sem foto', fotos === 0 && !protecao.length);
    ipcMain.emit('barra:vidro-usa', { sender: win.webContents }, true); console.log = () => {}; await espera(160); console.log = log;
    checa('trocou para o Vidro Líquido com a barra aberta: tira a foto', fotos === 1); fecha(); estilo = 'liquido';
    falha = true; await abre(160); checa('a foto falhou: fica o vidro simples e a proteção é solta', !msgs.some((m) => m && m.url) && protecao[protecao.length - 1] === false); fecha();
  } catch (e) { console.log = log; checa('ciclo da foto: ' + e.message, false); }
  Module._load = carrega; Object.defineProperty(process, 'platform', plat); os.release = rel;
  console.log('\n' + ok + ' ok, '  + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
})();
