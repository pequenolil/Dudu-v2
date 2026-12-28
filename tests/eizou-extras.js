'use strict';
/**
 * Extras do Eizou (28/12): módulos separados (câmera, guias, perspectiva) que só desenham por cima.
 * Confere que o Eizou continua sem depender deles e que eles ficam no projeto salvo.
 *   node tests/eizou-extras.js
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const B = path.join(RAIZ, 'src/renderer/bancada');
const html = fs.readFileSync(path.join(B, 'index.html'), 'utf8');
const mods = ['nucleo', 'camera', 'composicao', 'perspectiva', 'reguas'];
checa('index.html carrega os módulos depois do bancada.js', mods.every((m) => html.indexOf('extras/' + m + '.js') > html.indexOf('src="bancada.js"')));
for (const m of mods) { let erro = null; try { new vm.Script(fs.readFileSync(path.join(B, 'extras', m + '.js'), 'utf8')); } catch (e) { erro = e.message; } checa('extras/' + m + '.js: JavaScript válido', !erro, erro); }
const bj = fs.readFileSync(path.join(B, 'bancada.js'), 'utf8');
checa('Eizou chama os extras só se existirem (tirar os módulos não quebra nada)', /if \(window\.EizouExtras\) window\.EizouExtras\.desenha\(/.test(bj));
checa('Eizou lê D.extras ao abrir', /D\.extras = p\.extras/.test(bj));
/* registrar e desenhar com um Eizou falso: módulo que dá erro se desliga e não derruba os outros */
const store = {};
const ctx = { console: { warn() {}, log() {} }, setInterval() {}, setTimeout: (f) => f(), localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
  document: { readyState: 'loading', getElementById: () => null, addEventListener() {} }, addEventListener() {} };
ctx.window = ctx; ctx.Path2D = class { rect() {} };
const D = { w: 1280, h: 720 };
ctx.EizouAPI = { D: () => D, V: () => ({ z: 1 }), desenha() {}, msg() {}, noPapel: () => ({ x: 0, y: 0 }) };
vm.createContext(ctx);
for (const m of mods) vm.runInContext(fs.readFileSync(path.join(B, 'extras', m + '.js'), 'utf8'), ctx);
const X = ctx.EizouExtras;
checa('os 4 módulos se registram', X.modulos().map((m) => m.id).join() === 'camera,guias,persp,reguas', JSON.stringify(X.modulos()));
const r = X.api.camera();
checa('câmera 16:9 no papel 1280×720 = o papel inteiro', Math.round(r.w) === 1280 && Math.round(r.h) === 720, JSON.stringify(r));
checa('opções vão para D.extras', D.extras && D.extras.camera && D.extras.camera.prop === '16:9');
const chamadas = []; const tx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...a) => { chamadas.push(k); return { addColorStop() {} }; }), set: (t, k, v) => { t[k] = v; return true; } });
D.extras.camera.on = true; let quebrou = 0; X.registra({ id: 'ruim', nome: 'Ruim', desenha() { quebrou++; throw new Error('teste'); } });
for (let i = 0; i < 4; i++) X.desenha(tx, 1, false);
checa('módulo com erro: desliga sozinho depois de 3 erros', quebrou === 3 && store['eizou.ext.ruim'] === '0', quebrou + ' ' + store['eizou.ext.ruim']);
checa('os outros continuam desenhando', chamadas.includes('strokeRect'));
const mi = fs.readFileSync(path.join(RAIZ, 'src/main/features/bancada/index.js'), 'utf8');
checa('salvar guarda extras (só JSON pequeno)', /\.\.\.\(_extras\(projeto\.extras\)\)/.test(mi) && /s\.length < 50000/.test(mi));
/* réguas por cima da tela: janela própria, preload próprio, desligável por uma linha */
const rh = fs.readFileSync(path.join(RAIZ, 'src/renderer/reguas/index.html'), 'utf8');
checa('janela de réguas usa os mesmos módulos do Eizou', ['nucleo', 'camera', 'composicao', 'perspectiva', 'reguas'].every((m) => rh.includes('../bancada/extras/' + m + '.js')));
for (const f of ['src/renderer/reguas/app.js', 'src/renderer/reguas/fim.js', 'src/preload/reguas-preload.js', 'src/main/features/reguas/index.js']) { let erro = null; try { new vm.Script(fs.readFileSync(path.join(RAIZ, f), 'utf8')); } catch (e) { erro = e.message; } checa(f + ': JavaScript válido', !erro, erro); }
const ix = fs.readFileSync(path.join(RAIZ, 'src/main/index.js'), 'utf8');
checa('Du-Du liga as réguas numa linha só (apagar a linha desliga)', (ix.match(/features\/reguas/g) || []).length === 1);
/* modo compacto: módulo à parte (duas linhas no index.html) */
checa('modo compacto: compacto.css e compacto.js carregados à parte', html.includes('href="compacto.css"') && html.includes('src="compacto.js"'));
{ let erro = null; try { new vm.Script(fs.readFileSync(path.join(B, 'compacto.js'), 'utf8')); } catch (e) { erro = e.message; } checa('compacto.js: JavaScript válido', !erro, erro); }
checa('compacto: esconder as abas não usa display:none (a grade do body conta as linhas)', !/umaAba #abas\{display:none/.test(fs.readFileSync(path.join(B, 'compacto.css'), 'utf8')));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
