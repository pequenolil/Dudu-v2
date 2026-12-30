'use strict';
/**
 * Eizou › câmera única das guias (30/12): zoom, arrasto, giro e espelho do canvas viram papel ↔ tela para réguas,
 * perspectiva, objetos 3D e detecção. Sem captura, OCR, worker nem timer para acompanhar a vista.
 *   node tests/eizou-vista.js
 */
const path = require('path'), fs = require('fs'), vm = require('vm');
const RAIZ = path.resolve(__dirname, '..'), B = path.join(RAIZ, 'src/renderer/bancada');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const perto = (a, b, e) => Math.abs(a - b) <= (e == null ? 1e-6 : e);

function elemento(id) {
  return { id, style: {}, dataset: {}, children: [], appendChild(c) { this.children.push(c); return c; }, insertAdjacentHTML() {}, addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, setPointerCapture() {}, getBoundingClientRect() { return this.rect || { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; } };
}
function paraPapelRaw(cam, x, y) {
  const dx = x - cam.e, dy = y - cam.f, det = cam.a * cam.d - cam.b * cam.c;
  return { x: (cam.d * dx - cam.c * dy) / det, y: (-cam.b * dx + cam.a * dy) / det };
}
/* Mesma conta de bancada.js: centro da tela + V.x/V.y, giro, escala/espelho, menos o centro do papel. Em px CSS. */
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
  const movimentos = [], msgs = [];
  let cam = null, gesto = null;
  const ctx = {
    console: { warn() {}, log() {} }, Math, Float32Array, Uint8Array, isFinite, Object, Array, JSON, Number,
    setInterval() { return 1; }, clearTimeout() {}, setTimeout() { return 1; },
    localStorage: { getItem() { return null; }, setItem() {} },
    document: { readyState: 'loading', addEventListener() {}, createElement() { return elemento('novo'); },
      getElementById(id) { return id === 'extTampa' ? t : id === 'area' ? area : id === 'tela' ? tela : null; } },
    addEventListener() {}, devicePixelRatio: 1
  };
  ctx.window = ctx;
  function porVista(v) {
    V.x = v.x || 0; V.y = v.y || 0; V.z = v.z; V.rot = v.rot || 0; V.flip = !!v.flip;
    cam = rawDe(v, rect, D);
  }
  ctx.EizouAPI = { D: () => D, V: () => V, Q: () => 0, desenha() {}, compoe: null,
    msg(m) { msgs.push(m); }, vista: () => cam,
    noPapel(ev) { return paraPapelRaw(cam, ev.clientX, ev.clientY); },
    gestoFolha(ev) { return !!(gesto && gesto(ev)); },
    moveVista(dx, dy) { movimentos.push([dx, dy]); porVista({ x: V.x + dx, y: V.y + dy, z: V.z, rot: V.rot, flip: V.flip }); }
  };
  porVista(inicial);
  vm.createContext(ctx);
  return { ctx, D, rect, tela, t, V, movimentos, msgs, porVista,
    carrega(...mods) { mods.forEach((m) => vm.runInContext(fs.readFileSync(path.join(B, 'extras', m + '.js'), 'utf8'), ctx)); },
    gestoFolha(f) { gesto = f; } };
}
function evento(x, y, botao) { return { clientX: x, clientY: y, button: botao == null ? 0 : botao, pointerId: 1, shiftKey: false, preventDefault() {}, getModifierState() { return false; } }; }

const A = { x: 25, y: -18, z: 1.75, rot: 0, flip: false };
const Bv = { x: 70, y: -40, z: 1.25, rot: 30, flip: true };
const Cv = { x: 0, y: 0, z: 1.5, rot: 0, flip: false };

/* ---------- 1. conta papel ↔ tela: zoom, arrasto, giro, espelho e volta ---------- */
{
  const a = ambiente(A); a.carrega('nucleo');
  const api = a.ctx.EizouExtras.api, v = api.vista(), c = v.paraTela(500, 300);
  checa('vista do Eizou usa o centro da área + arrasto', perto(c.x, 40 + 450 + 25) && perto(c.y, 20 + 300 - 18), JSON.stringify(c));
  const o = v.paraTela(0, 0);
  checa('zoom do papel é o mesmo do desenho', perto(o.x, c.x - 1.75 * 500) && perto(o.y, c.y - 1.75 * 300), JSON.stringify(o));
  let p = { x: 321, y: 456 }, t = v.paraTela(p.x, p.y), q = v.paraPapel(t.x, t.y);
  checa('papel → tela → papel volta no mesmo ponto', perto(q.x, p.x) && perto(q.y, p.y), JSON.stringify(q));
  const vis = v.visivel();
  checa('área visível em coordenadas do papel acompanha o zoom', perto(vis.x, 500 - (515 - 40) / 1.75) && perto(vis.w, 900 / 1.75), JSON.stringify(vis));
  a.porVista(Bv); const w = api.vista();
  const p1 = w.paraTela(100, 200), p2 = w.paraTela(250, 260), q2 = w.paraPapel(p2.x, p2.y);
  checa('girado e espelhado: ida e volta continua certa', perto(q2.x, 250) && perto(q2.y, 260), JSON.stringify(q2));
  checa('girado e espelhado: distância escala pelo zoom', perto(Math.hypot(p2.x - p1.x, p2.y - p1.y), 1.25 * Math.hypot(150, 60), 1e-5));
  checa('a vista é refeita a cada leitura (sem guardar zoom antigo)', !perto(w.paraTela(0, 0).x, o.x) && w.z === 1.25 && w.flip === true && perto(w.rot, 30));
}

/* ---------- 2. ligação direta no Eizou, no núcleo e no overlay ---------- */
{
  const bj = fs.readFileSync(path.join(B, 'bancada.js'), 'utf8'), nj = fs.readFileSync(path.join(B, 'extras/nucleo.js'), 'utf8');
  const aj = fs.readFileSync(path.join(RAIZ, 'src/renderer/reguas/app.js'), 'utf8'), pj = fs.readFileSync(path.join(B, 'extras/perspectiva.js'), 'utf8');
  const vistaNucleo = nj.slice(nj.indexOf('function criaVista'), nj.indexOf('var api ='));
  checa('Eizou: vista e noPapel saem da mesma matriz aplicada ao desenhar', /function vistaRaw\(\)[\s\S]{0,700}matriz\(\)/.test(bj) && /function noPapel\(ev\)[\s\S]{0,300}vistaRaw\(\)/.test(bj) && /tx\.setTransform\(m\)[\s\S]{0,6000}EizouExtras\.desenha\(tx, V\.z/.test(bj));
  checa('Eizou expõe vista, arrasto da folha e redesenho imediato no pedido', /vista: vistaRaw/.test(bj) && /gestoFolha: function/.test(bj) && /moveVista: function \(dx, dy\)[\s\S]{0,120}desenha\(\)/.test(bj));
  checa('núcleo dos extras usa a vista no desenho e no ponteiro, sem timer na câmera', /vista: vistaDe/.test(nj) && /eventoParaPapel\(ev\)/.test(nj) && !/setInterval|setTimeout/.test(vistaNucleo));
  checa('modo ajustar deixa o arrasto da folha passar por cima da tampa', /podeArrastarFolha\(ev\)/.test(nj) && /api\.moveVista\(dx, dy\)/.test(nj));
  checa('overlay continua com T e oferece a mesma leitura', /function vistaOverlay\(\)/.test(aj) && /a: T\.e[\s\S]{0,80}e: T\.x, f: T\.y/.test(aj) && /vista: vistaOverlay/.test(aj) && /T: function \(\) \{ return \{ e: T\.e, x: T\.x, y: T\.y \}; \}/.test(aj));
  checa('perspectiva usa a câmera viva para achar e desenhar alças', /function mapa\(api\)[\s\S]{0,220}api\.vista && api\.vista\(\)/.test(pj) && !/getElementById\('area'\)/.test(pj) && !/setInterval|setTimeout/.test(pj));
  ['reguas.js', 'perspectiva.js', 'perspectiva-objetos.js', 'perspectiva-detectar.js'].forEach((f) => {
    const src = fs.readFileSync(path.join(B, 'extras', f), 'utf8');
    checa(f + ': ponteiro usa o zoom da vista atual', /api\.vista && api\.vista\(\)/.test(src));
  });
}

/* ---------- 3. perspectiva, réguas, objetos 3D e detecção: arrastar e desenhar nas duas vistas ---------- */
/* Carrega o módulo guardando o objeto registrado (o registra é interceptado antes do módulo rodar). */
function carregaMod(a, arquivo, id) {
  if (!a.ctx.EizouExtras) vm.runInContext(fs.readFileSync(path.join(B, 'extras/nucleo.js'), 'utf8'), a.ctx);
  let mod = null; const antigo = a.ctx.EizouExtras.registra;
  a.ctx.EizouExtras.registra = function (m) { if (m.id === id) mod = m; antigo(m); };
  vm.runInContext(fs.readFileSync(path.join(B, 'extras', arquivo + '.js'), 'utf8'), a.ctx);
  a.ctx.EizouExtras.registra = antigo;
  return { mod, api: a.ctx.EizouExtras.api };
}

/* perspectiva: ponto comum e ponto fora da tela (alça presa à borda) */
{
  const a = ambiente(A), carga = carregaMod(a, 'perspectiva', 'persp'), mod = carga.mod, api = carga.api, t = a.t;
  const o = api.opcoes('persp', { on: true, pts: [], linhas: 24, chao: false, cor: '#8a4fd1', opac: 45 });
  o.on = true; o.pts = [{ x: 0.5, y: 0.5 }]; mod.editar(true);
  let v = api.vista(), s = v.paraTela(500, 300), d = v.paraTela(600, 360);
  t.onpointerdown(evento(s.x, s.y)); t.onpointermove(evento(d.x, d.y)); t.onpointerup(evento(d.x, d.y));
  checa('perspectiva: arrastar ponto acerta o lugar na vista com zoom e arrasto', perto(o.pts[0].x, 0.6, 1e-5) && perto(o.pts[0].y, 0.6, 1e-5), JSON.stringify(o.pts[0]));
  a.porVista(Bv); v = api.vista(); s = v.paraTela(600, 360); d = v.paraTela(650, 330);
  t.onpointerdown(evento(s.x, s.y)); t.onpointermove(evento(d.x, d.y)); t.onpointerup(evento(d.x, d.y));
  checa('perspectiva: depois de girar e espelhar, o ponto continua debaixo do mouse', perto(o.pts[0].x, 0.65, 1e-5) && perto(o.pts[0].y, 0.55, 1e-5), JSON.stringify(o.pts[0]));

  a.porVista(Cv); v = api.vista(); o.pts = [{ x: 1.8, y: 0.5 }];
  const m = mod._t.mapa(api), longe = v.paraTela(1800, 300), h = mod._t.alcaDe(m, longe, null);
  checa('ponto fora da tela tem alça na borda, calculada pela vista viva', !!h && h.x < a.rect.right && h.x > a.rect.right - 45 && perto(h.y, 20 + 300));
  const p0 = m.papel(h.x, h.y), p1 = m.papel(h.x + 10, h.y), esperado = 1.8 + (p1.x - p0.x) * h.k / 1000;
  t.onpointerdown(evento(h.x, h.y)); t.onpointermove(evento(h.x + 10, h.y)); t.onpointerup(evento(h.x + 10, h.y));
  checa('perspectiva: arrastar a alça da borda move o ponto de verdade', perto(o.pts[0].x, esperado, 1e-5) && perto(o.pts[0].y, 0.5, 1e-5), JSON.stringify(o.pts[0]));

  const antes = JSON.stringify(o.pts), screenAntes = v.paraTela(o.pts[0].x * 1000, o.pts[0].y * 600);
  a.gestoFolha((ev) => ev.button === 1); a.movimentos.length = 0;
  t.onpointerdown(evento(100, 100, 1)); t.onpointermove(evento(130, 95)); t.onpointerup(evento(130, 95, 1));
  const agora = a.ctx.EizouExtras.api.vista().paraTela(o.pts[0].x * 1000, o.pts[0].y * 600);
  checa('modo ajustar: botão do meio arrasta a folha sem mover o ponto', a.movimentos.length === 1 && a.movimentos[0][0] === 30 && a.movimentos[0][1] === -5 && JSON.stringify(o.pts) === antes && perto(agora.x - screenAntes.x, 30) && perto(agora.y - screenAntes.y, -5), JSON.stringify({ mov: a.movimentos, pts: o.pts }));
  a.gestoFolha(null);
}

/* réguas: ponta da reta nas duas vistas */
{
  const a = ambiente(A), carga = carregaMod(a, 'reguas', 'reguas'), mod = carga.mod, api = carga.api, t = a.t;
  const o = api.opcoes('reguas', { on: true, lista: [], cor: '#13a37a', opac: 70 });
  o.on = true; o.lista = [{ tipo: 'reta', a: [0.2, 0.3], b: [0.7, 0.4] }]; mod.editar(true);
  let v = api.vista(), s = v.paraTela(200, 180), d = v.paraTela(250, 210);
  t.onpointerdown(evento(s.x, s.y)); t.onpointermove(evento(d.x, d.y)); t.onpointerup(evento(d.x, d.y));
  checa('réguas: ponta arrastada segue o zoom e o arrasto', perto(o.lista[0].a[0], 0.25, 1e-5) && perto(o.lista[0].a[1], 0.35, 1e-5), JSON.stringify(o.lista[0].a));
  a.porVista(Bv); v = api.vista(); s = v.paraTela(700, 240); d = v.paraTela(640, 300);
  t.onpointerdown(evento(s.x, s.y)); t.onpointermove(evento(d.x, d.y)); t.onpointerup(evento(d.x, d.y));
  checa('réguas: ponta certa com a vista girada e espelhada', perto(o.lista[0].b[0], 0.64, 1e-5) && perto(o.lista[0].b[1], 0.5, 1e-5), JSON.stringify(o.lista[0].b));
}

/* objetos 3D: pegar pelo meio e arrastar no chão, depois de trocar a vista */
{
  const a = ambiente(A), carga = carregaMod(a, 'perspectiva-objetos', 'perspObj'), mod = carga.mod, api = carga.api, t = a.t, T = mod._t;
  const o = api.opcoes('perspObj', T.PADRAO); o.on = true; o.segue = false; o.sel = 0; o.lista = [T.novo('caixa', 0, 6, 0)];
  mod.editar(true);
  function arrasta(v) {
    const ob = o.lista[0], K = T.camDe(o, a.D), c = T.proj(K, T.local(ob, 0, 0, 0));
    const s = v.paraTela(c.x, c.y), d = { x: s.x + 40, y: s.y - 12 }, alvo = v.paraPapel(d.x, d.y);
    const ini = T.noPlano(K, c.x, c.y, +ob.y || 0), q = T.noPlano(K, alvo.x, alvo.y, +ob.y || 0);
    const ex = ob.X + q[0] - ini[0], ez = ob.Z + q[2] - ini[2];
    t.onpointerdown(evento(s.x, s.y)); t.onpointermove(evento(d.x, d.y)); t.onpointerup(evento(d.x, d.y));
    return { ok: perto(ob.X, ex, 1e-4) && perto(ob.Z, ez, 1e-4), ex, ez, ob: { X: ob.X, Z: ob.Z } };
  }
  let r1 = arrasta(api.vista());
  checa('objetos 3D: pegar e arrastar no chão acerta na vista atual', r1.ok, JSON.stringify(r1));
  a.porVista(Bv); let r2 = arrasta(api.vista());
  checa('objetos 3D: continuam certos com zoom, giro e espelho novos', r2.ok, JSON.stringify(r2));
}

/* detecção: resultado fica no papel, não no zoom; Eizou não chama captura/worker/OCR */
{
  const a = ambiente(A); carregaMod(a, 'perspectiva-objetos', 'perspObj');
  const carga = carregaMod(a, 'perspectiva-detectar', 'perspDetecta'), mod = carga.mod, api = carga.api;
  const o = api.opcoes('perspObj', { on: true, cam: { modo: 'normal', hor: 45, foco: 100, incl: 0, giro: 0, alt: 1.6 }, lista: [], sel: -1, guias: true, opac: 70 });
  const r = { hor: 40, f: 600, incl: 0, giro: 0, dirA: [0, 0, 1] };
  /* usa a conta de aplicar do próprio módulo: a câmera e a caixa nascem em coordenadas do papel */
  const res = mod._t.aplica(api, r, 1000, 600, { x: 100, y: 50, w: 400, h: 300 });
  const antes = JSON.stringify({ cam: o.cam, X: res && res.caixa && res.caixa.X, Z: res && res.caixa && res.caixa.Z });
  a.porVista(Bv); api.desenha();
  const depois = JSON.stringify({ cam: o.cam, X: res && res.caixa && res.caixa.X, Z: res && res.caixa && res.caixa.Z });
  checa('detecção: resultado preso ao papel não muda com zoom, giro ou espelho', !!res && antes === depois, antes + ' × ' + depois);
  const pd = fs.readFileSync(path.join(B, 'extras/perspectiva-detectar.js'), 'utf8'), bj = fs.readFileSync(path.join(B, 'bancada.js'), 'utf8');
  checa('detectar no Eizou não usa captura, worker nem OCR', !/Worker|getUserMedia|OCR|ocr/i.test(pd) && /window\.reguasApi && window\.reguasApi\.capturaTela/.test(pd) && !/Worker|getUserMedia|ocr/i.test(bj));
  checa('detectar usa o quadro atual composto no próprio canvas quando não há GIF ref', /EizouAPI, D = api\.D\(\);[\s\S]{0,250}E\.compoe\(E\.Q\(\), cv, true\)/.test(pd));
}

console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
