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
/* 29/12: o olho do painel liga/desliga o overlay (com Electron de mentira) e a opção saiu da roda */
{
  const Mod = require('module'), orig = Mod._load, ev = [], ch = {}; let vis = false;
  class BW { constructor() { this.webContents = { send: (c, d) => ev.push([c, d]) }; } on() {} setMenu() {} setAlwaysOnTop() {} setIgnoreMouseEvents(v) { this.ig = v; } loadFile() { return Promise.resolve(); } isDestroyed() { return false; } isVisible() { return vis; } setBounds() {} show() { vis = true; } showInactive() { vis = true; } hide() { vis = false; } moveTop() {} focus() {} blur() {} }
  const el = { BrowserWindow: BW, screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ bounds: { x: 0, y: 0, width: 10, height: 10 } }) }, globalShortcut: { register: () => true, unregister() {} }, ipcMain: { handle: (c, f) => { ch[c] = f; }, removeHandler() {} } };
  Mod._load = function (r, ...a) { if (r === 'electron') return el; if (/config-store$/.test(r)) return { get: (k, d) => d, set() {} }; if (/paths$/.test(r)) return { rendererHtml: () => 'x' }; if (/game-detector$/.test(r)) return { isActive: () => false }; if (/window-detect$/.test(r)) return { getForegroundWindow: () => Promise.reject(new Error('teste')) }; return orig.call(this, r, ...a); };
  const log = console.log; console.log = () => {};
  const R = require(path.join(RAIZ, 'src/main/features/reguas/index.js')); R.iniciar(); R.editar(true);
  const a1 = vis && R.estado().ligado; ch['reguas:ligar'](null, false); const a2 = vis && !R.estado().ligado && R.estado().editando, u = ev[ev.length - 1][1];
  R.editar(false); const a3 = !vis; R.editar(true); ch['reguas:ligar'](null, false); ch['reguas:ligar'](null, true); R.editar(false); const a4 = vis && R.estado().ligado;
  R.parar(); Mod._load = orig; console.log = log;
  checa('ajustar liga o overlay; o olho desliga e o painel continua aberto', a1 && a2 && u.ligado === false && u.editando === true, JSON.stringify([a1, a2, u]));
  checa('desligado, fechar o ajuste some com a janela; ligado, ela fica', a3 && a4, JSON.stringify([a3, a4]));
  const wj = fs.readFileSync(path.join(RAIZ, 'src/main/windows.js'), 'utf8'), fj = fs.readFileSync(path.join(RAIZ, 'src/renderer/roda/ferramentas.js'), 'utf8');
  checa('mostrar/esconder réguas saiu da roda', !/sub:rg:mostrar/.test(wj + fj) && /sub:rg:ajustar/.test(wj));
}
/* 29/12: ponto de fuga fora da tela ganha alça na borda, dentro da tela e fora do painel */
{
  let P = null; const c2 = { console, setInterval() {}, document: { addEventListener() {} }, EizouExtras: { registra: (m) => { P = m; } } }; c2.window = c2; vm.createContext(c2);
  vm.runInContext(fs.readFileSync(path.join(B, 'extras/perspectiva.js'), 'utf8'), c2);
  const q = { left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600 }, A = P._t.alcaDe, h = A({ q }, { x: -500, y: 300 }, null);
  checa('ponto fora da tela: alça visível, na direção dele e com o ganho certo', h && h.x > 20 && h.x < 60 && h.y === 300 && Math.abs(500 + (h.x - 500) * h.k - -500) < 1e-6);
  checa('ponto na tela: sem alça', A({ q }, { x: 400, y: 300 }, null) === null);
  const pn = { left: 700, right: 990, top: 10, bottom: 590 }, g = A({ q }, { x: 2000, y: 300 }, pn); checa('a alça não fica embaixo do painel', g && g.x < 690);
}
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
