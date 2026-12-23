/* Gera as figurinhas da barra do Du-Du 3D (assets/personagens/3d/sprites/<roupa>/<estado>.webp) a partir dos .glb,
 * com o mesmo player do mascote (src/renderer/companion/dudu3d.js). Rode de novo quando trocar os .glb.
 *   npx playwright install chromium   (uma vez)
 *   node ferramentas/dudu3d/figurinhas.js
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const RAIZ = path.resolve(__dirname, '../..');
const D3 = path.join(RAIZ, 'assets/personagens/3d');
/* estado do app -> [animação, fração da duração, extra] */
const EST = {
  idle: ['idle', 0], pensando: ['pensando', .45], ok: ['ok', .55], erro: ['erro', .45], feliz: ['feliz', .5], sono: ['dormindo', .4],
  surpresa: ['surpresa', .35], confuso: ['confuso', .4], animado: ['animado', .5], triste: ['triste', .45], bravo: ['bravo', .5],
  timido: ['timido', .45], sonolento: ['sonolento', .5], assustado: ['assustado', .5], rindo: ['rindo', .5], carinho: ['carinho', .5],
  tonto: ['tonto', .4], concentrado: ['concentrado', .5], mudo: ['mudo', .5], falando: ['idle', 0, { fala: .35 }], pisca: ['idle', 0, { pisca: .12 }],
  ouvindo: ['ouvindo', .5], entediado: ['entediado', .5]
};
const ROUPAS = ['marinheiro', 'beisebol', 'praia', 'praia_camisa', 'tenista'];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--allow-file-access-from-files'].concat(process.env.CHROME ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []) });
  const p = await b.newPage({ viewport: { width: 240, height: 272 } });
  p.on('pageerror', (e) => console.log('ERRO', e.message));
  const pagina = path.join(__dirname, 'pagina.html');
  fs.writeFileSync(pagina, '<!doctype html><body style="margin:0"><canvas id="c" style="width:240px;height:272px"></canvas><script src="' +
    'file://' + path.join(RAIZ, 'src/renderer/companion/dudu3d.js').replace(/\\/g, '/') + '"></script></body>');
  await p.goto('file://' + pagina.replace(/\\/g, '/'));
  for (const r of ROUPAS) {
    const glb = path.join(D3, 'dudu_' + r + '.glb');
    if (!fs.existsSync(glb)) continue;
    fs.mkdirSync(path.join(D3, 'sprites', r), { recursive: true });
    await p.evaluate(async (u) => { if (window.__p) window.__p.destroi(); window.__p = await Dudu3D.criar(document.getElementById('c'), u, { parado: true }); }, 'file://' + glb.replace(/\\/g, '/'));
    /* desenha todas, recorta todas pela mesma caixa (centrada, pé no chão) para nenhuma pular de tamanho na barra */
    const saidas = await p.evaluate((EST) => {
      const c = document.getElementById('c'), quadros = [];
      let x0 = 1e9, y0 = 1e9, x1 = -1;
      for (const [e, [a, f, x]] of Object.entries(EST)) {
        window.__p.foto(a, window.__p.duracao(a) * f, x || null);
        const k = document.createElement('canvas'); k.width = c.width; k.height = c.height; const g = k.getContext('2d'); g.drawImage(c, 0, 0);
        const d = g.getImageData(0, 0, k.width, k.height).data;
        for (let y = 0; y < k.height; y++) for (let xx = 0; xx < k.width; xx++) if (d[(y * k.width + xx) * 4 + 3] > 8) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; }
        quadros.push([e, k]);
      }
      const W = c.width, meio = W / 2, h = Math.max(meio - x0, x1 + 1 - meio) + 4, L = Math.max(0, Math.round(meio - h)), T = Math.max(0, y0 - 4);
      const w = Math.min(W, Math.round(meio + h)) - L, alt = c.height - T;
      const corpo = quadros.map(([e, k]) => { const o = document.createElement('canvas'); o.width = w; o.height = alt; o.getContext('2d').drawImage(k, L, T, w, alt, 0, 0, w, alt); return [e, o.toDataURL('image/webp', 0.92)]; });
      /* só a cabeça (para a barra, como o desenho de sempre do Du-Du, que é só a cabeça): do topo até y = 0,62 do
       * modelo (ombros), ±0,5 unidade em volta do meio; mesma caixa para todos os rostos */
      const px = (yM) => Math.round(c.height - (yM + 0.1) / 1.7 * c.height), uX = c.width / 1.5;
      const cT = T, cB = px(0.62), cL = Math.max(0, Math.round(meio - 0.5 * uX)), cW = Math.min(W, Math.round(meio + 0.5 * uX)) - cL;
      const DESCE = { sono: 0.42 };   // dormindo: sentado, a cabeça fica mais baixa
      const cabeca = quadros.map(([e, k]) => { const o = document.createElement('canvas'), d = Math.round((DESCE[e] || 0) * c.height / 1.7); o.width = cW; o.height = cB - cT; o.getContext('2d').drawImage(k, cL, cT + d, cW, cB - cT, 0, 0, cW, cB - cT); return [e, o.toDataURL('image/webp', 0.92)]; });
      return { corpo, cabeca };
    }, EST);
    for (const [e, url] of saidas.corpo) fs.writeFileSync(path.join(D3, 'sprites', r, e + '.webp'), Buffer.from(url.split(',')[1], 'base64'));
    fs.mkdirSync(path.join(D3, 'sprites', r, 'cabeca'), { recursive: true });
    for (const [e, url] of saidas.cabeca) fs.writeFileSync(path.join(D3, 'sprites', r, 'cabeca', e + '.webp'), Buffer.from(url.split(',')[1], 'base64'));
    console.log('ok', r);
  }
  fs.unlinkSync(pagina);
  await b.close();
})();
