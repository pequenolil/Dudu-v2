'use strict';
/**
 * 30/12: pontos de fuga arrastáveis direto (Eizou e overlay), sub-arco Réguas / Layout na roda e detecção sem caixa 3D.
 *   node tests/roda-pontos.js
 */
const path = require('path'), fs = require('fs'), vm = require('vm'), Module = require('module');
const RAIZ = path.resolve(__dirname, '..'), B = path.join(RAIZ, 'src/renderer/bancada');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const perto = (a, b, e) => Math.abs(a - b) <= (e == null ? 1e-4 : e);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

function elemento(id) {
  return { id, style: {}, dataset: {}, children: [], appendChild(c) { this.children.push(c); return c; }, insertAdjacentHTML() {}, addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, setPointerCapture() {}, getBoundingClientRect() { return this.rect || { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; } };
}
function paraPapelRaw(cam, x, y) {
  const dx = x - cam.e, dy = y - cam.f, det = cam.a * cam.d - cam.b * cam.c;
  return { x: (cam.d * dx - cam.c * dy) / det, y: (-cam.b * dx + cam.a * dy) / det };
}
function rawDe(v, rect, D) {
  const r = (v.rot || 0) * Math.PI / 180, sx = v.z * (v.flip ? -1 : 1), sy = v.z;
  const a = Math.cos(r) * sx, b = Math.sin(r) * sx, c = -Math.sin(r) * sy, d = Math.cos(r) * sy;
  const cx = rect.left + rect.width / 2 + (v.x || 0), cy = rect.top + rect.height / 2 + (v.y || 0);
  return { fonte: 'eizou', area: Object.assign({}, rect), a, b, c, d, e: cx - a * D.w / 2 - c * D.h / 2, f: cy - b * D.w / 2 - d * D.h / 2,
    escala: v.z, rot: v.rot || 0, flip: !!v.flip, dpr: 1, papel: { w: D.w, h: D.h } };
}
function ambiente(inicial) {
  const D = { w: 1000, h: 600, extras: {}, quadros: [{ id: 'q', dur: 1 }] };
  const rect = { left: 40, top: 20, width: 900, height: 600, right: 940, bottom: 620 };
  const area = elemento('area'); area.rect = rect;
  const tela = elemento('tela'); tela.rect = rect;
  const t = elemento('extTampa'); t.rect = rect;
  const V = { x: 0, y: 0, z: 1, rot: 0, flip: false };
  let cam = null;
  const ctx = { console: { warn() {}, log() {} }, Math, Float32Array, Uint8Array, isFinite, Object, Array, JSON, Number,
    setInterval() { return 1; }, clearTimeout() {}, setTimeout() { return 1; },
    localStorage: { getItem() { return null; }, setItem() {} },
    document: { readyState: 'loading', addEventListener() {}, createElement() { return elemento('novo'); },
      getElementById(id) { return id === 'extTampa' ? t : id === 'area' ? area : id === 'tela' ? tela : null; } },
    addEventListener() {}, devicePixelRatio: 1 };
  ctx.window = ctx;
  function porVista(v) { V.x = v.x || 0; V.y = v.y || 0; V.z = v.z; V.rot = v.rot || 0; V.flip = !!v.flip; cam = rawDe(v, rect, D); }
  ctx.EizouAPI = { D: () => D, V: () => V, Q: () => 0, desenha() {}, msg() {}, vista: () => cam,
    noPapel(ev) { return paraPapelRaw(cam, ev.clientX, ev.clientY); }, compoe: null };
  porVista(inicial);
  vm.createContext(ctx);
  return { ctx, D, rect, tela, t, V, porVista,
    carrega(...mods) { mods.forEach((m) => vm.runInContext(fs.readFileSync(path.join(B, 'extras', m + '.js'), 'utf8'), ctx)); },
    registraMod(arquivo, id) { let mod = null; const antigo = ctx.EizouExtras.registra; ctx.EizouExtras.registra = (m) => { if (m.id === id) mod = m; antigo(m); }; ctx.EizouExtras.registra = (m) => { if (m.id === id) mod = m; antigo(m); }; vm.runInContext(fs.readFileSync(path.join(B, 'extras', arquivo + '.js'), 'utf8'), ctx); return mod; } };
}
const ev = (x, y, botao) => ({ clientX: x, clientY: y, button: botao == null ? 0 : botao, pointerId: 1, shiftKey: false, preventDefault() {}, getModifierState() { return false; } });
const A = { x: 25, y: -18, z: 1.5, rot: 0, flip: false };
const Bv = { x: 70, y: -40, z: 1.25, rot: 30, flip: true };
const Cv = { x: 0, y: 0, z: 1.5, rot: 0, flip: false };

(async function () {
  /* ---------- 1. Eizou: ponto/alça direto, sem abrir "Mover pontos" ---------- */
  {
    const a = ambiente(A); a.carrega('nucleo');
    let mod; const antigo = a.ctx.EizouExtras.registra; a.ctx.EizouExtras.registra = (m) => { if (m.id === 'persp') mod = m; antigo(m); };
    vm.runInContext(fs.readFileSync(path.join(B, 'extras/perspectiva.js'), 'utf8'), a.ctx);
    const X = a.ctx.EizouExtras, api = X.api, o = api.opcoes('persp', { on: true, pts: [], linhas: 24, chao: false, cor: '#8a4fd1', opac: 45 });
    o.on = true; o.pts = [{ x: 0.5, y: 0.5 }];
    let v = api.vista(), s = v.paraTela(500, 300), d = v.paraTela(620, 360);
    checa('Eizou: cursor em cima do ponto é reconhecido sem modo ajustar', X.ponteiro('hover', ev(s.x, s.y)) === true);
    checa('Eizou: clique fora das alças não é capturado (desenha normal)', X.ponteiro('hover', ev(100, 100)) === false && X.ponteiro('down', ev(100, 100)) === false);
    checa('Eizou: clicar no ponto captura antes de desenhar', X.ponteiro('down', ev(s.x, s.y)) === true);
    X.ponteiro('move', ev(d.x, d.y)); X.ponteiro('up', ev(d.x, d.y));
    checa('Eizou: arrastar direto move o ponto na vista atual', perto(o.pts[0].x, 0.62) && perto(o.pts[0].y, 0.6), JSON.stringify(o.pts[0]));
    a.porVista(Bv); v = api.vista(); s = v.paraTela(620, 360); d = v.paraTela(500, 250);
    X.ponteiro('down', ev(s.x, s.y)); X.ponteiro('move', ev(d.x, d.y)); X.ponteiro('up', ev(d.x, d.y));
    checa('Eizou: arrasto direto continua certo com zoom, giro e espelho', perto(o.pts[0].x, 0.5) && perto(o.pts[0].y, 250 / 600), JSON.stringify(o.pts[0]));
    a.porVista(Cv); v = api.vista(); o.pts = [{ x: 1.8, y: 0.5 }];
    const m = mod._t.mapa(api), h = mod._t.alcaDe(m, v.paraTela(1800, 300), null);
    checa('Eizou: alça de borda aparece e é reconhecida fora do modo ajustar', !!h && X.ponteiro('hover', ev(h.x, h.y)) === true);
    X.ponteiro('down', ev(h.x, h.y)); X.ponteiro('move', ev(h.x + 10, h.y)); X.ponteiro('up', ev(h.x + 10, h.y));
    checa('Eizou: alça de borda move o ponto direto', o.pts[0].x > 1.8 && perto(o.pts[0].y, 0.5), JSON.stringify(o.pts[0]));
    mod.editar(true);
    const s2 = v.paraTela(o.pts[0].x * 1000, o.pts[0].y * 600);
    checa('"Mover pontos" continua funcionando e tem prioridade no modo ajustar', X.ponteiro('down', ev(s2.x, s2.y)) === false && a.t.onpointerdown);
    mod.editar(false);
    const bj = fs.readFileSync(path.join(B, 'bancada.js'), 'utf8');
    checa('Eizou: canvas chama o ponteiro dos extras antes das ferramentas e mantém o cursor', /EizouExtras\.ponteiro\('down', ev\)[\s\S]{0,120}tipo: 'extra'/.test(bj) && /EizouExtras\.ponteiro\('hover', ev\)/.test(bj));
  }

  /* ---------- 2. overlay: captura só em cima da alça; comandos da roda chegam à janela ---------- */
  {
    const cfg = {}, evs = [], canais = {};
    let win = null;
    class BW {
      constructor() { win = this; this.ig = []; this.vis = false; this.foc = false; this.handlers = {};
        this.webContents = { send: (c, d) => evs.push([c, d]), isLoading: () => false, once() {}, isDestroyed: () => false }; }
      on(k, f) { this.handlers[k] = f; } setMenu() {} setAlwaysOnTop() {} setIgnoreMouseEvents(v, o) { this.ig.push([v, !!(o && o.forward)]); }
      loadFile() { return Promise.resolve(); } isDestroyed() { return false; } isVisible() { return this.vis; } setBounds() {}
      showInactive() { this.vis = true; } show() { this.vis = true; } hide() { this.vis = false; } moveTop() {} focus() { this.foc = true; } blur() { this.foc = false; } isFocused() { return this.foc; }
    }
    const el = { BrowserWindow: BW, screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ bounds: { x: 0, y: 0, width: 100, height: 100 } }) },
      globalShortcut: { register: () => true, unregister() {} }, ipcMain: { handle: (c, f) => { canais[c] = f; }, removeHandler() {} } };
    const orig = Module._load;
    Module._load = function (r, ...a) {
      if (r === 'electron') return el;
      if (/config-store$/.test(r)) return { get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; } };
      if (/paths$/.test(r)) return { rendererHtml: () => 'x' };
      if (/game-detector$/.test(r)) return { isActive: () => false };
      if (/window-detect$/.test(r)) return { getForegroundWindow: () => Promise.reject(new Error('teste')) };
      return orig.call(this, r, ...a);
    };
    let R = null, erro = null;
    try { R = require(path.join(RAIZ, 'src/main/features/reguas/index.js')); R.parar(); R.iniciar(); } catch (e) { erro = e.message; }
    checa('overlay: main carrega e registra o canal de captura na alça', !erro && typeof canais['reguas:mouseAlca'] === 'function' && typeof R.comandoRoda === 'function', erro);
    if (!erro) {
      R.mostrar(true); win.ig.length = 0;
      let r = canais['reguas:mouseAlca'](null, true);
      checa('overlay: mouse em cima da alça destrava o clique sem roubar foco', r.captura === true && win.ig.length === 1 && win.ig[0][0] === false && win.ig[0][1] === true && win.foc === false, JSON.stringify(win.ig));
      r = canais['reguas:mouseAlca'](null, false);
      checa('overlay: ao sair da alça, o clique atravessa de novo na hora', r.captura === false && win.ig[win.ig.length - 1][0] === true && win.ig[win.ig.length - 1][1] === true, JSON.stringify(win.ig));
      canais['reguas:mouseAlca'](null, true); win.handlers.blur();
      checa('overlay: Alt+Tab / perder foco solta a captura da alça', win.ig[win.ig.length - 1][0] === true, JSON.stringify(win.ig));
      R.editar(true); checa('overlay: modo ajustar continua capturando o mouse', win.ig[win.ig.length - 1][0] === false && win.foc === true); R.editar(false);
      checa('overlay: ao sair do ajustar volta a atravessar com forward', win.foc === false && win.ig[win.ig.length - 1][0] === true && win.ig[win.ig.length - 1][1] === true);
      R.mostrar(true); evs.length = 0; R.comandoRoda('pontos'); await espera(50);
      const cmd = evs.filter((x) => x[0] === 'reguas:comando').map((x) => x[1] && x[1].acao);
      checa('roda: comando de pontos de fuga chega à janela das réguas', cmd.includes('pontos'), JSON.stringify(cmd));
      evs.length = 0; R.comandoRoda('realinhar'); await espera(430);
      checa('roda: realinhar entra no ajuste e manda começar o realinhamento', R.estado().editando === true && evs.some((x) => x[0] === 'reguas:comando' && x[1].acao === 'realinhar'));
      R.editar(false); R.comandoRoda('mostrar'); const desligou = R.estado().ligado === false; R.comandoRoda('mostrar');
      checa('roda: mostrar/esconder alterna o overlay', desligou && R.estado().ligado === true);
      R.editar(false); R.mostrar(false); R.parar();
    }
    Module._load = orig;
    const fim = fs.readFileSync(path.join(RAIZ, 'src/renderer/reguas/fim.js'), 'utf8');
    const pre = fs.readFileSync(path.join(RAIZ, 'src/preload/reguas-preload.js'), 'utf8');
    checa('overlay: renderer escuta o mouse repassado, testa a alça e volta a soltar', /mousemove/.test(fim) && /EizouExtras\.ponteiro\('hover'/.test(fim) && /R\.mouseAlca\(on\)/.test(fim) && /aoComando/.test(fim));
    checa('overlay: preload expõe mouseAlca e aoComando', /mouseAlca:/.test(pre) && /aoComando:/.test(pre));
  }

  /* ---------- 3. roda: fatia Réguas / Layout, seis opções, ícones de linha e lugar do Guarda-roupa ---------- */
  {
    const w = fs.readFileSync(path.join(RAIZ, 'src/main/windows.js'), 'utf8');
    const h = fs.readFileSync(path.join(RAIZ, 'src/renderer/roda/index.html'), 'utf8');
    const bloco = (w.match(/s\.reguasLayout = \[([\s\S]*?)\];/) || [])[1] || '';
    const ids = ['mostrar', 'ajustar', 'realinhar', 'pontos', 'acompanhar', 'painel'];
    checa('roda: fatia Réguas / Layout tem as seis opções pedidas', ids.every((x) => bloco.includes("'sub:rl:" + x + "'")) && ids.every((x) => new RegExp('sub:rl:' + x + '\\b').test(w)));
    checa('roda: itens novos não usam emoji', !/[\u{1F000}-\u{1FAFF}\u2600-\u27BF]/u.test(bloco) && ids.every((x) => bloco.includes("'rl:" + x + "'")), bloco.slice(0, 200));
    checa('roda: ícones SVG de linha existem para a fatia e as seis opções', ['reguas', ...ids].every((x) => h.includes("'rl:" + x + "'")) && /function svgIcone/.test(h) && /SVGI\[it\.ico\]/.test(h) && /sti rli/.test(h));
    checa('roda: ordem padrão tem Réguas / Layout no lugar do Guarda-roupa', /RODA_PADRAO = \[[^\]]*'reguasLayout'[^\]]*\]/.test(w) && !/RODA_PADRAO = \[[^\]]*'guardaroupa'/.test(w));
    checa('roda: quem já tem lista salva recebe a troca uma vez', /roda\.reguasLayout/.test(w) && /l\.indexOf\('guardaroupa'\)/.test(w) && /l\[ig\] = 'reguasLayout'/.test(w));
    checa('roda: escolher sub:rl chama as funções já existentes das réguas', /sub:rl:\(mostrar\|ajustar\|realinhar\|pontos\|acompanhar\|painel\)/.test(w) && /comandoRoda\(mrl\[1\]\)/.test(w));
    const pj = fs.readFileSync(path.join(B, 'extras/perspectiva-detectar.js'), 'utf8');
    checa('detectar: botão “Ajustar grid pelos traços” existe e não cria caixa automática', pj.includes('Ajustar grid pelos traços') && /data-a="grid"/.test(pj) && !/o\.lista\.push\(cx\)/.test(pj) && /soGrade/.test(pj));
  }

  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
