'use strict';
/**
 * Eizou › Rastrear o corpo (28/12): VitPose numa linha separada, botões no GIF ref, esqueleto na camada "Corpo".
 *   node tests/eizou-corpo.js
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = path.join(__dirname, '..');
const L = (p) => fs.readFileSync(path.join(R, p), 'utf8');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) ok++; else { ruim++; console.log('FALHA', n, d || ''); } };
for (const f of ['src/renderer/bancada/corpo.js', 'src/main/features/bancada/pose.js', 'src/main/utils/ia-worker.js']) { let e = null; try { new vm.Script(L(f)); } catch (x) { e = x.message; } checa(f + ': JavaScript válido', !e, e); }
const w = L('src/main/utils/ia-worker.js'), rem = L('src/main/utils/ia-remoto.js'), bi = L('src/main/features/bancada/index.js'), pre = L('src/preload/preload.js');
checa('worker: VitPose (leve, ou o cheio se não tiver) e ponto pelo máximo do mapa', /VitPoseForPoseEstimation\.from_pretrained\(m\.modelo, \{ dtype: 'q8'/.test(w) && /dtype: 'fp32'/.test(w) && /d\[o \+ i\] > mx/.test(w));
checa('linha própria "pose" que dorme 2 min parada', /pose: 2 \* 60 \* 1000/.test(rem) && /tipo: 'poseRodar'/.test(rem) && /module\.exports = \{ ort, ml, img, pose,/.test(rem));
checa('IPC e preload (com o aviso do download do modelo)', /'bancada:pose'/.test(bi) && /'bancada:poseBaixando'/.test(bi) && /pose: \(bytes, caixa\) =>/.test(pre) && /aoPoseBaixando/.test(pre));
const hx = L('src/renderer/bancada/index.html'), ref = L('src/renderer/bancada/ref.js'), bj = L('src/renderer/bancada/bancada.js');
checa('GIF ref chama o módulo do corpo só se existir', /if \(window\.RefCorpo\)/.test(ref) && hx.indexOf('src="corpo.js"') > hx.indexOf('src="ref.js"'));
checa('esqueleto no papel vai numa camada "Corpo" (não apaga a camada GIF)', /camada: 'Corpo'/.test(L('src/renderer/bancada/corpo.js')) && /var nomeC = \(extra && extra\.camada\) \|\| 'GIF'/.test(bj));
/* o desenho do esqueleto: só liga pontos com confiança */
const ctx = { localStorage: { getItem: () => null, setItem() {} }, window: {}, document: { createElement: () => { const inp = {}; return { classList: { toggle() {} }, querySelector: () => inp }; }, getElementById: () => null }, setInterval() {}, console };
ctx.window = ctx; ctx.RefGif = { atual: () => ({ it: null, pos: 0 }), redesenha() {}, msg() {} }; vm.createContext(ctx);
vm.runInContext(L('src/renderer/bancada/corpo.js'), ctx);
let linhas = 0; const g = { save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() { linhas++; }, stroke() {}, arc() {}, fill() {}, setLineDash() {} };
const kp = Array.from({ length: 17 }, (_, k) => [k * 10, k * 10, k < 7 ? 0.9 : 0.1]);
ctx.RefCorpo._desenhaEsq(g, kp, 320, 1);
const esperado = ctx.RefCorpo.OSSOS.filter((o) => kp[o[0]][2] >= 0.3 && kp[o[1]][2] >= 0.3).length;
checa('esqueleto: só os ossos com as duas pontas confiáveis', linhas === esperado && esperado > 0, linhas + ' vs ' + esperado);
const rc = ctx.RefCorpo._recorte({ width: 400, height: 300 }, [100, 50, 60, 200]);

checa('recorte em volta da pessoa: 3:4 sem esticar, com folga, centrado', Math.abs(rc[2] / rc[3] - 0.75) < 1e-9 && rc[3] > 200 && Math.abs(rc[0] + rc[2] / 2 - 130) < 1e-6);
console.log(ok + ' ok, ' + ruim + ' falha(s)');
process.exit(ruim ? 1 : 0);
