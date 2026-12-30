'use strict';
/**
 * Detectar perspectiva (28/12): com retas tiradas de uma câmera conhecida, os pontos de fuga e a conta da câmera
 * (lente, horizonte, giro, 3º ponto) voltam aos valores certos. A parte de achar as retas na imagem precisa de um
 * canvas de verdade (foi conferida no navegador com uma cena desenhada: horizonte, lente e giro exatos).
 *   node tests/eizou-persp-detectar.js
 */
const path = require('path'), fs = require('fs'), vm = require('vm');
const B = path.join(__dirname, '..', 'src/renderer/bancada');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { ruim++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const ctx = { console: { warn() {}, log() {} }, setInterval() {}, setTimeout: (f) => f(), localStorage: { getItem: () => null, setItem() {} },
  document: { readyState: 'loading', getElementById: () => null, addEventListener() {} }, addEventListener() {}, Math, Float32Array, Uint8Array };
ctx.window = ctx;
const W = 1200, H = 800, D = { w: W, h: H, quadros: [{ id: 'q', dur: 1 }] };
ctx.EizouAPI = { D: () => D, V: () => ({ z: 1 }), Q: () => 0, desenha() {}, msg() {}, noPapel: () => ({ x: 0, y: 0 }) };
vm.createContext(ctx);
['nucleo.js', 'perspectiva-objetos.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(B, 'extras', f), 'utf8'), ctx));
const P = ctx.PerspObjetos;
let det = null;
const mods = []; const reg = ctx.EizouExtras.registra; ctx.EizouExtras.registra = (m) => { mods.push(m); reg(m); };
vm.runInContext(fs.readFileSync(path.join(B, 'extras', 'perspectiva-detectar.js'), 'utf8'), ctx);
det = mods.find((m) => m.id === 'perspDetecta');
checa('módulo registrado', !!det && !!det._t && !!P);
const T = det._t;

function seg(K, A, Bp) {
  const a = P.proj(K, A), b = P.proj(K, Bp); if (!a || !b) return null;
  const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 20) return null;
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, dx: (b.x - a.x) / L, dy: (b.y - a.y) / L, L };
}
function cena(cam, yaw) {
  const K = P.camDe({ cam }, D), a = yaw * Math.PI / 180, ex = [Math.cos(a), 0, Math.sin(a)], ez = [-Math.sin(a), 0, Math.cos(a)];
  const L = (x, y, z) => [ex[0] * x + ez[0] * z, y, 10 + ex[2] * x + ez[2] * z], S = [];
  [[-6, -2, 3, 3, 6], [-1, 1, 4, 3, 9], [5, -1, 3, 4, 5]].forEach(([x0, z0, w, d, h]) => {
    for (let y = 0; y <= h; y += 1.5) { S.push(seg(K, L(x0, y, z0), L(x0 + w, y, z0))); S.push(seg(K, L(x0, y, z0), L(x0, y, z0 + d))); }
    [[x0, z0], [x0 + w, z0], [x0, z0 + d]].forEach(([x, z]) => S.push(seg(K, L(x, 0, z), L(x, h, z))));
  });
  return S.filter(Boolean);
}
let semente = 11; const rnd = () => { semente = (semente * 16807) % 2147483647; return semente / 2147483647; };
const perto = (a, b, t) => Math.abs(a - b) <= t;

let s = cena({ modo: 'normal', hor: 40, foco: 100, incl: 0, giro: 0, alt: 1.6 }, 30), c = T.camera(T.achaPontos(s, rnd), W, H);
checa('2 pontos: horizonte e lente certos', c && !c.tres && perto(c.hor, 40, 0.5) && perto(c.f, 800, 8), JSON.stringify(c));
s = cena({ modo: 'normal', hor: 45, foco: 120, incl: 0, giro: 6, alt: 1.6 }, 25); c = T.camera(T.achaPontos(s, rnd), W, H);
checa('câmera girada: o giro volta', c && perto(c.giro, 6, 0.3) && perto(c.f, 960, 10) && perto(c.hor, 45, 0.6), JSON.stringify(c));
s = cena({ modo: 'normal', hor: 50, foco: 80, incl: 15, giro: 0, alt: 1.6 }, 35); c = T.camera(T.achaPontos(s, rnd), W, H);
checa('olhando para baixo: acha o 3º ponto e a inclinação', c && c.tres && perto(c.incl, 15, 1) && perto(c.f, 640, 15), JSON.stringify(c));
/* v2: pedaços de um traço viram uma reta; grupos que não podem ser perpendiculares não viram câmera */
const pd = (x1, y1, x2, y2) => { const L = Math.hypot(x2 - x1, y2 - y1); return { x1, y1, x2, y2, mx: (x1 + x2) / 2, my: (y1 + y2) / 2, dx: (x2 - x1) / L, dy: (y2 - y1) / L, L }; };
const juntos = T.juntaRetas([pd(100, 100, 200, 101), pd(215, 101.2, 300, 102), pd(310, 102, 400, 103.1), pd(100, 300, 400, 200)], Math.hypot(W, H));
checa('junta os pedaços de um traço numa reta só', juntos.length === 2 && Math.abs(juntos.find((s) => s.L > 250 && Math.abs(s.dy) < 0.1).L - 300) < 3, JSON.stringify(juntos.map((s) => Math.round(s.L))));
const grupo = (v, n) => ({ v, segs: [], peso: n, vertical: 0.1, soma: n, id: Math.random() });
const mesmoLado = T.montaCamera(grupo([1500, 300, 1], 100), grupo([2600, 310, 1], 90), null, W, H);
checa('dois pontos do mesmo lado do meio não viram 2 pontos (não são perpendiculares)', mesmoLado === null);
const ss = T.solucoes([grupo([2000, 300, 1], 100), grupo([-500, 305, 1], 80), Object.assign(grupo([600, 4000, 1], 60), { vertical: 0.99 })], W, H);
checa('várias soluções, a melhor primeiro, com nota de certeza', ss.length >= 2 && ss[0].score >= ss[1].score && ss[0].conf > 0 && ss[0].conf <= 1, JSON.stringify(ss.map((r) => [r.chave, r.tres, Math.round(r.conf * 100)])));

/* modo assistido (28/12): pares de linhas postos em cima das arestas de uma caixa vista por uma câmera conhecida
 * devolvem a câmera (horizonte e lente), e com o par vertical também a inclinação */
function assTeste(cam, vert) {
  const o = ctx.EizouExtras.api.opcoes('perspObj', P.PADRAO); o.lista = []; o.cam = Object.assign({}, P.PADRAO.cam, cam);
  const K = P.camDe(o, D), cx = P.novo('caixa', 0.5, 9, 0); cx.yaw = 30; cx.w = 3; cx.d = 3; cx.h = 4;
  const pr = (x, y, z) => { const q = P.proj(K, P.local(cx, x, y, z)); return [q.x, q.y]; };
  const a = T.assOpc(ctx.EizouExtras.api); a.vert = vert;
  a.pares = [[[pr(-1.5, 0, 1.5), pr(1.5, 0, 1.5)], [pr(-1.5, 4, 1.5), pr(1.5, 4, 1.5)]], [[pr(1.5, 0, -1.5), pr(1.5, 0, 1.5)], [pr(1.5, 4, -1.5), pr(1.5, 4, 1.5)]], [[pr(-1.5, 0, 1.5), pr(-1.5, 4, 1.5)], [pr(1.5, 0, -1.5), pr(1.5, 4, -1.5)]]];
  o.cam = Object.assign({}, P.PADRAO.cam, { hor: 10, foco: 300 }); o.lista = [cx];   // bagunça a câmera antes
  T.assInicia(ctx.EizouExtras.api); T.assCalcula(ctx.EizouExtras.api, true); return o.cam;
}
let ca = assTeste({ modo: 'normal', hor: 42, foco: 110, incl: 0, giro: 0, alt: 1.6, cx: 50 }, false);
checa('assistido, 2 pares: horizonte e lente voltam', perto(ca.hor, 42, 0.6) && perto(ca.foco, 110, 2), JSON.stringify(ca));
ca = assTeste({ modo: 'normal', hor: 50, foco: 90, incl: 14, giro: 0, alt: 1.6, cx: 50 }, true);
checa('assistido, com verticais: a inclinação volta', perto(ca.incl, 14, 1) && perto(ca.foco, 90, 3), JSON.stringify(ca));
checa('sem retas: não inventa câmera', T.camera(T.achaPontos([], rnd), W, H) === null);

/* aplicar: ajusta a câmera e a grade de Perspectiva, mas não cria mais caixa 3D sozinha */
const api = ctx.EizouExtras.api, o = api.opcoes('perspObj', P.PADRAO); o.lista = [];
s = cena({ modo: 'normal', hor: 40, foco: 100, incl: 0, giro: 0, alt: 1.6 }, 30); c = T.camera(T.achaPontos(s, rnd), W, H);
T.aplica(api, c, W, H);
const grade = api.opcoes('persp', { on: true, pts: [], linhas: 24, chao: false, cor: '#8a4fd1', opac: 45 });
checa('aplicar: câmera e grade ajustadas, sem criar caixa 3D', perto(o.cam.hor, 40, 1) && perto(o.cam.foco, 100, 2) && o.lista.length === 0 && grade.on && grade.chao && grade.pts.length === 2, JSON.stringify({ cam: o.cam, lista: o.lista.length, pts: grade.pts }));
/* o botão “Ajustar grid pelos traços” mexe só na grade (nem câmera, nem caixa) */
const camGrade = JSON.stringify(o.cam);
T.aplica(api, c, W, H, null, null, true);
checa('modo só grade: não cria caixa e não mexe na câmera 3D', o.lista.length === 0 && JSON.stringify(o.cam) === camGrade && grade.pts.length === 2, JSON.stringify({ cam: o.cam, lista: o.lista.length }));
const s3 = cena({ modo: 'normal', hor: 50, foco: 80, incl: 15, giro: 0, alt: 1.6 }, 35), c3 = T.camera(T.achaPontos(s3, rnd), W, H), p3 = T.pontosDaGrade(c3, W, H, null, D);
checa('grade detectada com 3 pontos: inclui o ponto vertical', p3 && p3.length === 3, JSON.stringify(p3 && p3.length));
/* o modo assistido também não cria caixa quando não existe nenhuma */
const oSemCaixa = api.opcoes('perspObj', P.PADRAO); oSemCaixa.lista = []; T.assOpc(api).pares = null; T.assInicia(api);
checa('ajustar pelas linhas sem caixa: usa referência na memória e não cria objeto', oSemCaixa.lista.length === 0 && !!T.assOpc(api).pares);
/* nas réguas por cima da tela: a imagem é um pedaço da tela (o centro da lente vai para o meio do pedaço) */
o.lista = []; T.aplica(api, c, W, H, { x: 300, y: 100, w: 600, h: 400 });
const K2 = P.camDe(o, D), a30 = 30 * Math.PI / 180, vpTela = P.proj(K2, [Math.cos(a30) * 1e6, 1.6, Math.sin(a30) * 1e6]);
checa('pedaço da tela: o ponto de fuga cai no lugar certo da tela', vpTela && perto(vpTela.y, 100 + 320 / 2, 2) && perto(vpTela.x, 300 + (600 + 800 / Math.tan(a30)) / 2, 6), JSON.stringify(vpTela));
const ri = fs.readFileSync(path.join(B, '..', 'reguas', 'index.html'), 'utf8'), rm = fs.readFileSync(path.join(__dirname, '..', 'src/main/features/reguas/index.js'), 'utf8');
checa('réguas: carrega o detectar e tira a foto sem as réguas (proteção de captura)', /perspectiva-detectar\.js/.test(ri) && /setContentProtection\(true\)/.test(rm) && /'reguas:captura'/.test(rm));
const bi = fs.readFileSync(path.join(B, 'index.html'), 'utf8');
checa('carrega no Eizou depois dos objetos', /perspectiva-objetos\.js[\s\S]*perspectiva-detectar\.js/.test(bi) && /compoe: function \(qi, cv, fundo\)/.test(fs.readFileSync(path.join(B, 'bancada.js'), 'utf8')));

/* 29/12 (vídeo do Lucas): a moldura do quadrinho não é perspectiva, e 3 retas soltas não dão "certeza alta" */
{
  const w = 1000, h = 300, mold = [pd(10, 5, 980, 6), pd(8, 295, 990, 294), pd(6, 8, 7, 290)], piso = [pd(300, 150, 500, 190), pd(320, 200, 560, 260), pd(350, 120, 600, 160)];
  checa('moldura do quadrinho sai da conta', T.semMoldura(mold.concat(piso), w, h).length === 3);
  checa('uma linha só perto da borda não é moldura (fica)', T.semMoldura([mold[0]].concat(piso), w, h).length === 4);
  const g = (n) => ({ segs: new Array(n).fill(0) });
  checa('certeza cresce com o número de retas do grupo', T.firmeza(g(3)) < T.firmeza(g(4)) && T.firmeza(g(4)) < T.firmeza(g(10)) && T.firmeza(g(3)) < 0.2);
  checa('reta que passa por cima do ponto de fuga não conta', T.passaPor(pd(0, 0, 100, 0), [50, 0, 1]) && !T.passaPor(pd(0, 0, 100, 0), [500, 0, 1]));
  const u = det.limpa; checa('Limpar das réguas esquece as retas coloridas', typeof u === 'function' && /EizouExtras\.limpa\(\); window\.EizouExtras\.remonta/.test(fs.readFileSync(path.join(B, '..', 'reguas', 'app.js'), 'utf8')));
  T.detectaImagem; u(); checa('depois do Limpar não sobra detecção', T.ultima() === null);
}
console.log('\n' + ok + ' ok, ' + ruim + ' falha(s)');
process.exit(ruim ? 1 : 0);
