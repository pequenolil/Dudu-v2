'use strict';
/**
 * Tracking das réguas › etapa 2 (30/12/2026): realinhar com 2 cliques (com T normal e já ajustado) e a
 * transformação T no desenho das réguas (app.js). Também confere os ganchos de corte/foto com T.
 *   node tests/reguas-rastreio.js
 */
const path = require('path'), fs = require('fs'), vm = require('vm');
const RAIZ = path.resolve(__dirname, '..');
const NUC = require(path.join(RAIZ, 'docs/tracking/rastreio-nucleo.js'));
let ok = 0, falhas = 0;
const checa = (nome, cond, det) => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const perto = (a, b, e) => Math.abs(a - b) <= (e || 1e-9);
const junta = (T, p) => ({ x: T.e * p.x + T.x, y: T.e * p.y + T.y });
const inverte = (T) => ({ e: 1 / T.e, x: -T.x / T.e, y: -T.y / T.e });

/* ---------- 1. realinhar com 2 cliques (rastreio.js do renderer) ---------- */
let RTR = null;
{
  const mods = [];
  const ctx = { console, Math, isFinite, setTimeout, clearTimeout, document: { addEventListener() {} },
    RastreioNucleo: NUC,
    reguasApi: { rastreioFonte() {}, rastreioSalvar() {}, editar() {}, aoModo() {} },
    EizouExtras: { registra(m) { mods.push(m); }, api: {} } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'src/renderer/reguas/rastreio.js'), 'utf8'), ctx);
  RTR = ctx.RastreioReguas;
  const R = ctx.RastreioReguas && ctx.RastreioReguas.realinha;
  const M = ctx.RastreioReguas && ctx.RastreioReguas.mesmoAlinhamento;
  checa('módulo do tracking registra e expõe o realinhar', !!R && typeof M === 'function' && mods.some((m) => m.id === 'tracking' && m.painel && m.desenha));
  if (M) {
    checa('nada mudou: mesmo alinhamento é detectado', M({ e: 1, x: 0, y: -1 }, { e: 1, x: 0, y: 0 }) && M({ e: 2, x: 10, y: 20 }, { e: 2.002, x: 10.5, y: 20.4 }));
    checa('nada mudou: alinhamento diferente passa', !M({ e: 1.5, x: 0, y: 0 }, { e: 1, x: 0, y: 0 }) && !M({ e: 1, x: 40, y: 0 }, { e: 1, x: 0, y: 0 }) && !M(null, { e: 1, x: 0, y: 0 }));
  }
  if (R) {
    /* T normal: dois pontos na folha (que é a tela), depois zoom 1,5× e a folha andou */
    const a1 = { x: 100, y: 100 }, a2 = { x: 300, y: 100 };
    const T1 = { e: 1.5, x: -20, y: 35 };
    const b1 = junta(T1, a1), b2 = junta(T1, a2);
    const r = R(a1, a2, b1, b2);
    checa('T normal: escala e deslocamento certos', r && perto(r.e, 1.5, 1e-9) && perto(r.x, -20, 1e-9) && perto(r.y, 35, 1e-9), JSON.stringify(r));
    const q1 = junta(r, a1), q2 = junta(r, a2);
    checa('T normal: os dois pontos vão para o lugar novo', perto(q1.x, b1.x, 1e-6) && perto(q1.y, b1.y, 1e-6) && perto(q2.x, b2.x, 1e-6) && perto(q2.y, b2.y, 1e-6), JSON.stringify([q1, q2]));

    /* já alinhado antes (T0): os primeiros cliques viram pixels da folha; os segundos são pixels da tela */
    const T0 = { e: 2, x: -50, y: 30 }, inv = inverte(T0);
    const s1 = { x: 150, y: 230 }, s2 = { x: 350, y: 430 };
    const p1 = junta(inv, s1), p2 = junta(inv, s2);
    const T2 = { e: 1.2, x: 40, y: -10 };
    const c1 = junta(T2, p1), c2 = junta(T2, p2);
    const r2 = R(p1, p2, c1, c2);
    checa('com T já ajustado: novo T fica certo', r2 && perto(r2.e, 1.2, 1e-9) && perto(r2.x, 40, 1e-9) && perto(r2.y, -10, 1e-9), JSON.stringify(r2));
    const w1 = junta(r2, p1), w2 = junta(r2, p2);
    checa('com T já ajustado: os dois pontos vão para o lugar novo', perto(w1.x, c1.x, 1e-6) && perto(w1.y, c1.y, 1e-6) && perto(w2.x, c2.x, 1e-6) && perto(w2.y, c2.y, 1e-6), JSON.stringify([w1, w2]));

    checa('pontos no mesmo lugar: recusa', R({ x: 10, y: 10 }, { x: 10, y: 10 }, { x: 20, y: 20 }, { x: 30, y: 30 }) === null && R({ x: 10, y: 10 }, { x: 20, y: 10 }, { x: 5, y: 5 }, { x: 5, y: 5 }) === null);
  }
}

/* ---------- 2. transformação T no desenho (app.js) ---------- */
{
  const ops = [], chamadas = [], raf = { cb: null };
  const ctx2d = { setTransform(...a) { ops.push(['set', ...a]); }, clearRect(...a) { ops.push(['clear', ...a]); }, transform(...a) { ops.push(['trans', ...a]); } };
  const tela = { width: 0, height: 0, getContext() { return ctx2d; } };
  const msgEl = { style: {}, textContent: '' };
  const ctx = { console, Math, isFinite, setTimeout() { return 0; }, clearTimeout() {},
    innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    requestAnimationFrame(fn) { raf.cb = fn; return 1; },
    addEventListener() {}, document: { getElementById(id) { return id === 'tela' ? tela : msgEl; }, addEventListener() {} },
    reguasApi: { gravar() {} },
    EizouExtras: { registra() {}, desenha(tx, z, tocando) { chamadas.push({ z, tocando }); }, pintaOlho() {}, remonta() {}, limpa() {} } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'src/renderer/reguas/app.js'), 'utf8'), ctx);
  const G = ctx.Reguas, A = ctx.EizouAPI;
  checa('app.js expõe T e aplicaT', G && typeof G.T === 'function' && typeof G.aplicaT === 'function' && G.T().e === 1 && G.T().x === 0 && G.T().y === 0);
  checa('aplicaT aceita a transformação', G.aplicaT({ e: 1.5, x: 30, y: -20 }) === true);
  if (raf.cb) raf.cb();
  const tr = ops.find((o) => o[0] === 'trans');
  checa('desenha aplica T no canvas e passa T.e como z', tr && tr[1] === 1.5 && tr[4] === 1.5 && tr[5] === 30 && tr[6] === -20 && chamadas.length === 1 && chamadas[0].z === 1.5, JSON.stringify({ tr, chamadas }));
  checa('V.z acompanha T.e', A.V().z === 1.5);
  const p = A.noPapel({ clientX: 180, clientY: 130 });
  checa('noPapel desfaz T', perto(p.x, 100) && perto(p.y, 100), JSON.stringify(p));
  const copia = G.T(); copia.e = 9;
  checa('T lido é cópia (não muda por fora)', G.T().e === 1.5);
  checa('aplicaT recusa valor inválido', G.aplicaT({ e: 0, x: 0, y: 0 }) === false && G.aplicaT({ e: 1, x: NaN, y: 0 }) === false && G.T().e === 1.5);
  checa('aplicaT volta ao normal', G.aplicaT({ e: 1, x: 0, y: 0 }) === true);
  if (raf.cb) raf.cb();
  const p0 = A.noPapel({ clientX: 12.5, clientY: 7 });
  checa('normal: V.z = 1 e noPapel = tela', A.V().z === 1 && perto(p0.x, 12.5) && perto(p0.y, 7), JSON.stringify(p0));
  checa('T não vai para D.extras', !('T' in (A.D().extras || {})) && !JSON.stringify(A.D().extras || {}).includes('"x":30'));
}

/* ---------- 3. ganchos de T no corte e na foto ---------- */
{
  const pj = fs.readFileSync(path.join(RAIZ, 'src/renderer/bancada/extras/perspectiva.js'), 'utf8');
  const po = fs.readFileSync(path.join(RAIZ, 'src/renderer/bancada/extras/perspectiva-objetos.js'), 'utf8');
  const pd = fs.readFileSync(path.join(RAIZ, 'src/renderer/bancada/extras/perspectiva-detectar.js'), 'utf8');
  checa('perspectiva e objetos 3D não cortam no overlay', /!editando && !window\.EizouOverlay\) tx\.clip\(\)/.test(pj) && /!editando && !window\.EizouOverlay\) tx\.clip\(\)/.test(po));
  checa('detectar perspectiva converte a área por T só na foto', /T\.e \* r\.x \+ T\.x/.test(pd) && /regiaoDaFoto\(api, r\)/.test(pd));
}

/* ---------- 4. acompanhamento automático no Clip (etapa 3) ---------- */
{
  const nucleoDoc = fs.readFileSync(path.join(RAIZ, 'docs/tracking/rastreio-nucleo.js'));
  const nucleoCopia = fs.readFileSync(path.join(RAIZ, 'src/renderer/reguas/rastreio-nucleo.js'));
  checa('cópia do núcleo é idêntica à de docs/tracking', Buffer.compare(nucleoDoc, nucleoCopia) === 0);
  const API = RTR;
  checa('módulo expõe as contas da etapa 3', API && typeof API.compoeT === 'function' && typeof API.inverteT === 'function' &&
    typeof API.converteT === 'function' && typeof API.resultadoVale === 'function' && typeof API.contaFalha === 'function' &&
    typeof API.decideConta === 'function' && typeof API.analisaJanela === 'function' && typeof API.normalizaArea === 'function');
  if (API) {
    const A = { e: 2, x: 10, y: -5 }, B = { e: 1.5, x: 30, y: 20 };
    const AB = API.compoeT(A, B);
    const p = { x: 7, y: 11 }, peloComposto = junta(AB, p), emDuas = junta(A, junta(B, p));
    checa('compor T: a depois de b', AB && perto(AB.e, 3) && perto(AB.x, 70) && perto(AB.y, 35) &&
      perto(peloComposto.x, emDuas.x, 1e-9) && perto(peloComposto.y, emDuas.y, 1e-9));
    const inv = API.inverteT(A), volta = junta(API.compoeT(A, inv), p);
    checa('inverter T: volta ao mesmo ponto', inv && perto(volta.x, p.x, 1e-9) && perto(volta.y, p.y, 1e-9));
    checa('inverter T recusa valor inválido', API.inverteT({ e: 0, x: 0, y: 0 }) === null && API.inverteT({ e: 1, x: NaN, y: 0 }) === null);

    const sf = 1.25, ofs = { x: 100 * sf, y: 60 * sf }, r = { escala: 2, x: 100, y: -40 };
    const S = API.converteT(r, ofs, sf);
    checa('converte pixels com sf e ofs', S && perto(S.e, 2) && perto(S.x, -20) && perto(S.y, -92) && perto(S.x, (100 + 100 * sf * (1 - 2)) / sf), JSON.stringify(S));
    const base = { e: 1.5, x: 30, y: -20 }, total = API.converteT(r, ofs, sf, base);
    checa('converte e compõe com Tbase', total && perto(total.e, 3) && perto(total.x, 40) && perto(total.y, -132), JSON.stringify(total));
    const igual = API.converteT({ escala: 1, x: 0, y: 0 }, ofs, sf, base);
    checa('resultado igual à referência mantém Tbase', igual && perto(igual.e, base.e) && perto(igual.x, base.x) && perto(igual.y, base.y));
    checa('converte recusa valor inválido', API.converteT({ escala: 0, x: 0, y: 0 }, ofs, sf) === null &&
      API.converteT(r, ofs, 0) === null && API.converteT({ escala: 1, x: NaN, y: 0 }, ofs, sf) === null);

    const ped = { sessao: 2, zoom: 1.2, alvoAtivo: 'inicial' };
    checa('resultado vale só na mesma sessão, zoom e referência',
      API.resultadoVale(ped, { sessao: 2, zoom: 1.2, alvoAtivo: 'inicial' }) &&
      !API.resultadoVale(ped, { sessao: 2, zoom: 1.21, alvoAtivo: 'inicial' }) &&
      !API.resultadoVale(ped, { sessao: 3, zoom: 1.2, alvoAtivo: 'inicial' }) &&
      !API.resultadoVale(ped, { sessao: 2, zoom: 1.2, alvoAtivo: 'recente' }) &&
      !API.resultadoVale(null, ped));

    checa('contar falhas: congela na 6ª', API.contaFalha(0).n === 1 && !API.contaFalha(0).congela &&
      API.contaFalha(3).n === 4 && !API.contaFalha(3).congela &&
      API.contaFalha(4).n === 5 && !API.contaFalha(4).congela && API.contaFalha(5).n === 6 && API.contaFalha(5).congela);
    checa('decidir a conta: zoom/forçar procura tudo; mesma foto não faz nada',
      API.decideConta({ zoomMudou: true }) === 'tudo' && API.decideConta({ forcarTudo: true }) === 'tudo' &&
      API.decideConta({ mesmoQuadro: true }) === 'nada' && API.decideConta({}) === 'perto' && API.decideConta(null) === 'nada');

    const titulo = 'Illustration 20261229* (5000 x 3000px 300dpi 21.0%)  - CLIP STUDIO PAINT PRO';
    checa('nome do documento no título', API.nomeDocumento(titulo) === 'illustration 20261229' &&
      API.nomeDocumento(titulo.replace('*', '')) === 'illustration 20261229' && API.nomeDocumento('Sem parênteses') === '');
    const baseDoc = { w: 5000, h: 3000, nome: 'illustration 20261229' };
    const area = { x: 100, y: 60, w: 1200, h: 800, sf: 1, rect: { x: 0, y: 0, w: 1920, h: 1080 }, monitor: { x: 0, y: 0, w: 1920, h: 1080 } };
    const info = (extra) => Object.assign({ ok: true, titulo: titulo.replace('*', ''), sf: 1, ehClip: true, ehDuDu: false,
      rect: { x: 0, y: 0, w: 1920, h: 1080 }, monitor: { x: 0, y: 0, w: 1920, h: 1080 } }, extra || {});
    checa('janela: Clip normal acompanha', API.analisaJanela(info(), area, baseDoc).frente === 'clip' && !API.analisaJanela(info(), area, baseDoc).perdeu);
    checa('janela: Du-Du na frente pausa sem perder', API.analisaJanela(info({ ehClip: false, ehDuDu: true }), area, baseDoc).frente === 'dudu' && !API.analisaJanela(info({ ehClip: false, ehDuDu: true }), area, baseDoc).perdeu);
    checa('janela: outro programa pausa sem perder', API.analisaJanela(info({ ehClip: false, ehDuDu: false }), area, baseDoc).frente === 'outro' && !API.analisaJanela(info({ ehClip: false, ehDuDu: false }), area, baseDoc).perdeu);
    checa('janela: outro documento ou tamanho perde a folha',
      API.analisaJanela(info({ titulo: titulo.replace('Illustration 20261229', 'Outro desenho') }), area, baseDoc).perdeu &&
      API.analisaJanela(info({ titulo: 'Doc (4000 x 3000px 300dpi 21.0%) - CLIP STUDIO PAINT' }), area, baseDoc).perdeu);
    const tituloZoom = 'Illustration 20261229* (5000 x 3000px 300dpi 25.0%)  - CLIP STUDIO PAINT PRO';
    checa('janela: zoom novo não perde a folha', !API.analisaJanela(info({ titulo: tituloZoom }), area, baseDoc).perdeu &&
      perto(API.analisaJanela(info({ titulo: tituloZoom }), area, baseDoc).doc.zoom, 0.25, 1e-9));
    const semTitulo = API.analisaJanela(info({ titulo: 'Sem zoom - CLIP STUDIO PAINT' }), area, baseDoc);
    checa('janela: título nativo sem zoom não perde sozinho (o OCR do título confere)', !semTitulo.perdeu && semTitulo.frente === 'clip' && semTitulo.semTitulo === true);
    const ocr1 = API.leTituloTexto('Illustration 20261229 (5000 x 300dpi 19.9%) - CLIP STUDIO PAINT PRO');
    const ocr2 = API.leTituloTexto('Illustration 20261229 (3000 x 3000px 300dpi 20,2%) - CLIP STUDIO PAINT PRO');
    checa('OCR do título: lê o zoom mesmo sem o "px" e o nome do documento',
      ocr1 && ocr1.w === 5000 && perto(ocr1.zoom, 0.199, 1e-9) && ocr1.nome === 'illustration 20261229' &&
      ocr2 && perto(ocr2.zoom, 0.202, 1e-9) && ocr2.nome === 'illustration 20261229' &&
      API.leTituloTexto('Sem zoom - CLIP STUDIO PAINT') === null && API.leTituloTexto('') === null);
    checa('OCR do título: zoom só vale se confirmado (16.2% x 162% não fecham)',
      API.mesmoZoomOcr(0.162, 0.162) && API.mesmoZoomOcr(0.162, 0.1622) && !API.mesmoZoomOcr(0.162, 1.62) && !API.mesmoZoomOcr(0.162, 0.182) && !API.mesmoZoomOcr(NaN, 0.162));
    checa('OCR do título: dígito errado no nome ("2026122?") não vira outro documento; nome diferente vira',
      API.palavraDocumento(API.leTituloTexto('Illustration 2026122? (5000 x 300dpi 20.2%) - CLIP STUDIO PAINT PRO').nome) === 'illustration' &&
      API.palavraDocumento(API.leTituloTexto('Illustration 20261229* (5000 x 300dpi 20.2%) - CLIP STUDIO PAINT PRO').nome) === 'illustration' &&
      API.palavraDocumento('20261229') === '' && API.palavraDocumento('Capa (5000 x 3000px 300dpi 20.2%) - CLIP STUDIO PAINT PRO') === 'capa');
    const docSemPx = { w: 5000, h: 0, nome: 'illustration 20261229' };
    const ocrTitulo = 'Illustration 20261229 (5000 x 300dpi 20.2%) - CLIP STUDIO PAINT PRO';
    checa('OCR do título: título desenhado sem título nativo não perde; quem confere documento é o OCR',
      !API.analisaJanela(info({ titulo: ocrTitulo }), area, docSemPx).perdeu &&
      API.analisaJanela(info({ titulo: ocrTitulo }), area, docSemPx).semTitulo === true);
    const capTeste = { rect: { x: 0, y: 0, w: 1920, h: 1080 }, borda: { esq: 8, dir: 8, topo: 8, base: 8 }, kx: 1, ky: 1, vw: 1936, vh: 1096, monitor: { x: 0, y: 0 } };
    const reg = API.regiaoDaCaptura({ x: 360, y: 277, w: 1013, h: 604 }, 1, capTeste, 1936, 1096);
    checa('região da captura: soma a borda preta e o canto do monitor',
      reg && reg.sx === 368 && reg.sy === 285 && reg.w === 1013 && reg.h === 604, JSON.stringify(reg));
    const reg2 = API.regiaoDaCaptura({ x: 100, y: 60, w: 400, h: 300 }, 1.25, { rect: { x: 100, y: 50, w: 1536, h: 864 }, borda: { esq: 8, dir: 8, topo: 8, base: 8 }, kx: 1, ky: 1, vw: 1552, vh: 880, monitor: { x: 0, y: 0 } }, 1552, 880);
    checa('região da captura: usa o retângulo visível da janela do Clip quando não é maximizado',
      reg2 && reg2.sx === 8 + (100 * 1.25 - 100) && reg2.sy === 8 + (60 * 1.25 - 50) && reg2.w === Math.round(400 * 1.25) && reg2.h === Math.round(300 * 1.25), JSON.stringify(reg2));
    checa('região da captura: recusa área fora da captura', API.regiaoDaCaptura({ x: 3000, y: 0, w: 100, h: 100 }, 1, capTeste, 1936, 1096) === null);
    checa('janela: mudar tamanho/lugar, monitor ou escala perde a folha',
      API.analisaJanela(info({ rect: { x: 10, y: 0, w: 1920, h: 1080 } }), area, baseDoc).perdeu &&
      API.analisaJanela(info({ rect: { x: 0, y: 0, w: 1600, h: 900 } }), area, baseDoc).perdeu &&
      API.analisaJanela(info({ sf: 1.25 }), area, baseDoc).perdeu &&
      API.analisaJanela(info({ monitor: { x: 1920, y: 0, w: 1920, h: 1080 } }), area, baseDoc).perdeu);
    checa('janela: sem leitura não inventa perda', API.analisaJanela(null, area, baseDoc).frente === 'semLeitura' && !API.analisaJanela(null, area, baseDoc).perdeu);

    const n = API.normalizaArea({ x0: 300, y0: 500, x1: 100, y1: 200 });
    checa('normaliza área arrastada em qualquer direção', n && n.x === 100 && n.y === 200 && n.w === 200 && n.h === 300);
  }
}

/* ---------- 5. worker do acompanhamento (protocolo e recente) ---------- */
{
  const codigo = fs.readFileSync(path.join(RAIZ, 'src/renderer/reguas/rastreio-worker.js'), 'utf8');
  checa('worker carrega o núcleo com importScripts', /importScripts\('rastreio-nucleo\.js'\)/.test(codigo));
  const W = 192, H = 192;
  const montaWorker = () => {
    const recebidas = [], importados = [];
    const ctx = { postMessage: (m) => recebidas.push(m) };
    ctx.self = ctx;
    ctx.importScripts = (a) => { importados.push(a); };
    const nucleoCod = fs.readFileSync(path.join(RAIZ, 'src/renderer/reguas/rastreio-nucleo.js'), 'utf8');
    /* new Function no mesmo contexto (vm deixava o cálculo ~40x mais lento nos testes): module sombreado
     * para o núcleo registrar em self.RastreioNucleo como no worker de verdade. */
    const roda = new Function('self', 'importScripts', 'postMessage', 'module', nucleoCod + '\n' + codigo);
    roda(ctx, ctx.importScripts, ctx.postMessage, undefined);
    return { ctx, recebidas, importados, envia(msg) { recebidas.length = 0; ctx.onmessage({ data: msg }); return recebidas[recebidas.length - 1] || null; } };
  };
  let sd = 17;
  const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const papel = new Float32Array(W * H).fill(240);
  for (let k = 0; k < 20; k++) {
    let x = 10 + rnd() * (W - 20), y = 10 + rnd() * (H - 20), a = rnd() * 6.28;
    for (let i = 0; i < 55; i++) {
      a += (rnd() - 0.5) * 0.7; x += Math.cos(a) * 1.8; y += Math.sin(a) * 1.8;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const px = Math.round(x + dx), py = Math.round(y + dy);
        if (px >= 0 && py >= 0 && px < W && py < H) papel[py * W + px] = Math.min(papel[py * W + px], 35);
      }
    }
  }
  const vista = (T) => {
    const u8 = new Uint8ClampedArray(W * H * 4);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const px = Math.round((i - T.x) / T.e), py = Math.round((j - T.y) / T.e);
      const v = (px >= 0 && py >= 0 && px < W && py < H) ? papel[py * W + px] : 240;
      const k = (j * W + i) * 4; u8[k] = v; u8[k + 1] = v; u8[k + 2] = v; u8[k + 3] = 255;
    }
    return u8;
  };
  const ref = vista({ e: 1, x: 0, y: 0 }), T1 = { e: 1, x: 12, y: -9 };
  const vista1 = vista(T1), T2 = { e: 1, x: 5, y: -4 }, vista2 = vista(T2);
  const w = montaWorker();
  const ini = w.envia({ tipo: 'iniciar', id: 1, w: W, h: H, rgba: ref.buffer });
  checa('worker: iniciar prepara a foto inicial', ini && ini.tipo === 'resposta' && ini.id === 1 && ini.acao === 'iniciar' && ini.ok === true && ini.w === W && ini.h === H && w.importados.includes('rastreio-nucleo.js'), JSON.stringify(ini));
  const c1 = w.envia({ tipo: 'conta', id: 2, w: W, h: H, rgba: vista1.buffer, modo: 'tudo', escala: 1, alvo: 'inicial', ultima: { e: 1, x: 0, y: 0 }, raio: 40 });
  checa('worker: conta acha a posição (aceita ArrayBuffer transferido)', c1 && c1.tipo === 'resposta' && c1.id === 2 && c1.acao === 'conta' && c1.alvo === 'inicial' && c1.ok === true &&
    Math.abs(c1.x - T1.x) < 2 && Math.abs(c1.y - T1.y) < 2 && Math.abs(c1.escala - 1) < 0.01 && c1.nota > 0.5, JSON.stringify(c1));
  const pr = w.envia({ tipo: 'promover', id: 3 });
  checa('worker: promover guarda a foto recente', pr && pr.tipo === 'resposta' && pr.id === 3 && pr.acao === 'promover' && pr.ok === true, JSON.stringify(pr));
  const c2 = w.envia({ tipo: 'conta', id: 4, w: W, h: H, rgba: vista2.buffer, modo: 'perto', escala: 1, alvo: 'recente', ultima: { e: 1, x: 0, y: 0 }, raio: 40 });
  checa('worker: conta perto usa a foto recente', c2 && c2.id === 4 && c2.acao === 'conta' && c2.alvo === 'recente' && c2.ok === true &&
    Math.abs(c2.x - (T2.x - T1.x)) < 2 && Math.abs(c2.y - (T2.y - T1.y)) < 2 && c2.nota > 0.4, JSON.stringify(c2));
  /* 30/12 (rápido): procura completa em imagem reduzida + refino na cheia (achaRapido) */
  const T3 = { e: 1.3, x: -22, y: -15 };
  const cz = w.envia({ tipo: 'conta', id: 21, w: W, h: H, rgba: vista(T3).buffer, modo: 'tudo', escala: 1.3, alvo: 'inicial', ultima: { e: 1, x: 0, y: 0 }, raio: 40 });
  checa('worker: busca rápida com zoom novo (reduzida + refino) acerta dentro de 2 px',
    cz && cz.tipo === 'resposta' && cz.id === 21 && cz.acao === 'conta' && cz.ok === true &&
    Math.abs(cz.x - T3.x) < 2 && Math.abs(cz.y - T3.y) < 2 && Math.abs(cz.escala - 1.3) < 0.02 && cz.nota > 0.5, JSON.stringify(cz));
  const wd = montaWorker();
  wd.envia({ tipo: 'iniciar', id: 1, w: W, h: H, rgba: ref.buffer });
  const cd = wd.envia({ tipo: 'conta', id: 2, w: W, h: H, rgba: vista(T3).buffer, modo: 'tudo', escala: 1.3, alvo: 'inicial', ultima: { e: 1, x: 0, y: 0 }, raio: 40 });
  checa('worker: zoom com arrasto pequeno acerta dentro de 2 px (busca rápida estável)',
    cd && cd.ok === true && Math.abs(cd.x - T3.x) < 2 && Math.abs(cd.y - T3.y) < 2 && Math.abs(cd.escala - 1.3) < 0.02, JSON.stringify(cd));
  const T4 = { e: 1.15, x: 62, y: 50 };
  const wb = montaWorker();
  wb.envia({ tipo: 'iniciar', id: 1, w: W, h: H, rgba: ref.buffer });
  const cb = wb.envia({ tipo: 'conta', id: 2, w: W, h: H, rgba: vista(T4).buffer, modo: 'tudo', escala: 1.15, alvo: 'inicial', ultima: { e: 1, x: 0, y: 0 }, raio: 40 });
  checa('worker: zoom com arrasto maior acerta dentro de 2 px (busca rápida estável)',
    cb && cb.ok === true && Math.abs(cb.x - T4.x) < 2 && Math.abs(cb.y - T4.y) < 2 && Math.abs(cb.escala - 1.15) < 0.02, JSON.stringify(cb));
  const we = montaWorker();
  we.envia({ tipo: 'iniciar', id: 1, w: W, h: H, rgba: ref.buffer });
  const ce1 = we.envia({ tipo: 'conta', id: 2, w: W, h: H, rgba: vista1.buffer, modo: 'tudo', escala: 1, alvo: 'inicial', ultima: { e: 1, x: 0, y: 0 }, raio: 40 });
  const cef = we.envia({ tipo: 'conta', id: 3, w: W, h: H, rgba: vista({ e: 1, x: 500, y: 500 }).buffer, modo: 'tudo', escala: 1, alvo: 'inicial', ultima: { e: 1, x: 0, y: 0 }, raio: 40 });
  const pep = we.envia({ tipo: 'promover', id: 4 });
  const cep = we.envia({ tipo: 'conta', id: 5, w: W, h: H, rgba: vista1.buffer, modo: 'perto', escala: 1, alvo: 'recente', ultima: { e: 1, x: 0, y: 0 }, raio: 40 });
  checa('worker: falha não estraga a última foto boa usada para promover',
    ce1 && ce1.ok === true && cef && cef.ok === false && pep && pep.ok === true && cep && cep.ok === true &&
    Math.abs(cep.x) < 1 && Math.abs(cep.y) < 1, JSON.stringify({ ce1, cef, pep, cep }));
  const w2 = montaWorker();
  const cedo = w2.envia({ tipo: 'conta', id: 1, w: W, h: H, rgba: ref.buffer, modo: 'tudo', escala: 1, alvo: 'inicial' });
  checa('worker: conta antes de iniciar avisa erro', cedo && cedo.tipo === 'resposta' && cedo.acao === 'conta' && cedo.ok === false && /foto inicial/i.test(cedo.erro || ''), JSON.stringify(cedo));
}

/* ---------- 6. ganchos da etapa 3 (preload, main, HTML e sem captura no laço) ---------- */
{
  const pre = fs.readFileSync(path.join(RAIZ, 'src/preload/reguas-preload.js'), 'utf8');
  const main = fs.readFileSync(path.join(RAIZ, 'src/main/features/reguas/rastreio.js'), 'utf8');
  const html = fs.readFileSync(path.join(RAIZ, 'src/renderer/reguas/index.html'), 'utf8');
  const rend = fs.readFileSync(path.join(RAIZ, 'src/renderer/reguas/rastreio.js'), 'utf8');
  checa('preload: rastreioFonte aceita título e retângulo, e o OCR do título existe',
    /rastreioFonte:\s*\(titulo,\s*comRect\)\s*=>\s*ipcRenderer\.invoke\('reguas:rastreio-fonte',\s*titulo,\s*comRect\)/.test(pre) &&
    /rastreioJanela:\s*\(tela\)\s*=>\s*ipcRenderer\.invoke\('reguas:rastreio-janela',\s*tela\)/.test(pre) &&
    /rastreioOcr:\s*\(url\)\s*=>\s*ipcRenderer\.invoke\('reguas:rastreio-ocr',\s*url\)/.test(pre) &&
    /rastreioOcrFim:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('reguas:rastreio-ocr-fim'\)/.test(pre));
  checa('main: reguas:rastreio-janela usa janelaAtual e lê o foreground com escala',
    /h\('reguas:rastreio-janela',\s*\(_e,\s*tela\)\s*=>\s*janelaAtual\(tela\)\)/.test(main) &&
    /getForegroundWindow\(\{\s*timeoutMs:\s*2000\s*\}\)/.test(main) && /scaleFactor/.test(main) && /ehClip/.test(main) && /ehDuDu/.test(main));
  checa('main: fonteClip devolve o retângulo visível da janela e o OCR fica em módulo separado',
    /_rectDaFonte/.test(main) && /janelasRetangulos/.test(main) && /require\('\.\/rastreio-ocr'\)\.iniciar\(h\)/.test(main));
  let ocrMod = '';
  try { ocrMod = fs.readFileSync(path.join(RAIZ, 'src/main/features/reguas/rastreio-ocr.js'), 'utf8'); } catch (_) { /* esperado: módulo opcional do OCR */ }
  checa('OCR: módulo separado usa Windows.Media.Ocr num PowerShell e expõe os canais',
    /Windows\.Media\.Ocr\.OcrEngine/.test(ocrMod) && /reguas:rastreio-ocr/.test(ocrMod) && /reguas:rastreio-ocr-fim/.test(ocrMod) &&
    /EncodedCommand/.test(ocrMod) && /powerShell\.exe|powershell\.exe/i.test(ocrMod));
  checa('acompanhamento: lê o título pelo OCR, avisa se não conseguir e fecha o OCR ao desligar',
    /R\.rastreioOcr\(/.test(rend) && /lerDocOcr/.test(rend) && /fechaOcr\(\)/.test(rend) && /rastreioOcrFim/.test(rend) &&
    /preparaCaptura/.test(rend) && /medeBordaCaptura/.test(rend) && /Não consegui ler o tamanho e o zoom no título do Clip/.test(rend));
  checa('OCR: recorte em alta qualidade e 2ª variante quando o "%" sai errado',
    /imageSmoothingQuality = 'high'/.test(rend) && /recortaTitulo\(true, v\)/.test(rend) &&
    /if \(v === 0\) return tenta\(1\)/.test(rend) && /function ocrDoTitulo/.test(rend));
  checa('conta: entrega para converteT com `escala` (não o objeto com `e`) e aplica T',
    /converteT\(\{\s*escala:\s*rel\.e,\s*x:\s*rel\.x,\s*y:\s*rel\.y\s*\}/.test(rend) &&
    !/converteT\(rel,/.test(rend) && /window\.Reguas\.aplicaT\(total\)/.test(rend));
  checa('conta: descarta resultado que chegou depois de o título mudar (zoom/doc novo)',
    /var stAgora = recortaTitulo\(false\)/.test(rend) && /stAgora\.sig !== trOcrSigFeita/.test(rend));
  const worker = fs.readFileSync(path.join(RAIZ, 'src/renderer/reguas/rastreio-worker.js'), 'utf8');
  checa('rápido: espera ~80 ms de zoom estável antes de buscar e descarta busca velha',
    /TR_ESTAVEL_MS = 80/.test(rend) && /Date\.now\(\) - trZoomMudouEm < TR_ESTAVEL_MS/.test(rend) && /trZoomMudouEm = Date\.now\(\)/.test(rend));
  checa('OCR: todo zoom novo é confirmado numa 2ª leitura antes de aplicar (não perde a folha por 16.2→162%)',
    /function mesmoZoomOcr/.test(rend) && /trOcrPendente = \{ sig: esperado, zoom: doc\.zoom, verificaEm: Date\.now\(\) \+ 60 \}/.test(rend) &&
    /mesmoZoomOcr\(p\.zoom, doc\.zoom\)/.test(rend) && /mesmoZoomOcr\(a\.zoom, b\.zoom\)/.test(rend));
  const iCheca = rend.indexOf('function checaTituloOcr');
  const iFimCheca = rend.indexOf('function capturaArea', iCheca);
  const blocoCheca = iCheca >= 0 && iFimCheca > iCheca ? rend.slice(iCheca, iFimCheca) : '';
  const iConf = blocoCheca.indexOf('mesmoZoomOcr(p.zoom, doc.zoom)');
  const iMarca = blocoCheca.indexOf('trOcrSigFeita = esperado');
  checa('OCR rápido-3: só marca o título como lido depois de confirmar; espera a 2ª leitura e falha tenta de novo sem zoom velho',
    iConf >= 0 && iMarca > iConf && blocoCheca.indexOf('trOcrSigFeita = esperado', iMarca + 1) < 0 &&
    /if \(trOcrPendente && Date\.now\(\) < trOcrPendente\.verificaEm\) return true;/.test(blocoCheca) &&
    /Tentando de novo/.test(blocoCheca) && /trOcrSigFeita = esperado;[\s\S]{0,90}aplicaDocTitulo\(doc, s\)/.test(blocoCheca) &&
    !/Tentando de novo/.test(blocoCheca.slice(0, iMarca)) &&
    (blocoCheca.match(/agendaPasso\(s, 150\)/g) || []).length >= 2);
  checa('rápido: worker guarda reduzida, acha nela e refina na cheia com achaPerto',
    /function reduzCinza/.test(worker) && /LADO_REDUZIDO = 190/.test(worker) && /function achaRapido/.test(worker) &&
    /nucleoOk\.acha\(ref\.pc, atual\.pc, escala\)/.test(worker) && /RAIO_REFINO = 24/.test(worker) &&
    /nucleoOk\.achaPerto\(ref\.p, atual\.p, \{ e: c\.escala, x: c\.x \* k, y: c\.y \* k \}, escala, RAIO_REFINO\)/.test(worker));
  checa('volta estável: worker sem atalho direto e mantendo a foto boa quando a conta falha',
    !/RAIO_DIRETO/.test(worker) && !/NOTA_DIRETA/.test(worker) &&
    /function achaRapido\(ref, atual, escala\)/.test(worker) &&
    /achaRapido\(ref, atual, m\.escala\)/.test(worker) && /if \(r && r\.ok\) ultima = atual/.test(worker));
  checa('HTML: CSP libera worker-src self e carrega o núcleo antes do rastreio',
    /worker-src 'self'/.test(html) && /<script src="rastreio-nucleo\.js"><\/script>\s*<script src="rastreio\.js"><\/script>/.test(html));
  checa('laço do acompanhamento não usa reguas:captura nem proteção de captura',
    !/reguas:captura/.test(rend) && !/setContentProtection/.test(rend) && !/reguas:captura/.test(main) && !/setContentProtection/.test(main));
  checa('acompanhamento: falha repete a busca e o estado perdido clareia o desenho',
    /if \(!d\.ok\)[\s\S]{0,700}trForcarTudo = true[\s\S]{0,200}falhaConta/.test(rend) &&
    /fase === 'perdido' \? '0\.42'/.test(rend) && /function perdeFolha/.test(rend));
  checa('estável: só desiste na 6ª falha e mantém a última posição boa enquanto tenta de novo',
    /TR_FALHAS = 6/.test(rend) && /function contaFalha\(n\) \{ var x = \(n \|\| 0\) \+ 1; return \{ n: x, congela: x >= 6 \}; \}/.test(rend) &&
    /if \(!d\.ok\)[\s\S]{0,900}mantém trUltimaT\/trUltimaRel\/trUltimoOk\/trB na última posição boa[\s\S]{0,200}trForcarTudo = true[\s\S]{0,120}falhaConta/.test(rend) &&
    /if \(r && r\.ok\) ultima = atual/.test(worker));
  checa('acompanhamento: aviso de estado fica na tela fora do painel', /trBadge/.test(rend) && /position:fixed/.test(rend));
}

console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
