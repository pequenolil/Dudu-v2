'use strict';
const { avisa: _avisaErro } = require('../../utils/aviso-erro');
/**
 * @module galeria/estilos
 * @description Categoria "Estilo" da Galeria (sugestão do Prognosis, 26/12; feita em 27/12). As tags do WD Tagger dizem
 * O QUE aparece; aqui é a ESTÉTICA (y2k, streetwear, gótico, cottagecore…). Usa o CLIP que a Galeria já tem
 * (texto → imagem, tudo no PC): para cada estilo, as imagens que se destacam bem acima da média ganham o estilo.
 * Guardado à parte (galeria/estilos.json) — não mexe nas tags. A pessoa corrige à mão (tira ou põe), e a correção vale
 * mais que o cálculo. Estilos próprios: nome + descrição em inglês (o CLIP lê inglês).
 */
const path = require('path');
const banco = require('./banco');
const dados = () => require('../../dados');

const BASE = [
  { id: 'y2k', nome: 'Y2K', en: 'y2k aesthetic, early 2000s fashion, glossy chrome, pastel, butterflies' },
  { id: 'streetwear', nome: 'Streetwear', en: 'streetwear fashion, oversized hoodie, sneakers, urban street style' },
  { id: 'gotico', nome: 'Gótico', en: 'gothic aesthetic, black clothes, lace, dark makeup, victorian goth' },
  { id: 'cottagecore', nome: 'Cottagecore', en: 'cottagecore aesthetic, countryside, flowers, linen dress, cozy cottage' },
  { id: 'minimalista', nome: 'Minimalista', en: 'minimalist design, clean simple composition, lots of empty space' },
  { id: 'artnouveau', nome: 'Art nouveau', en: 'art nouveau illustration, mucha style, ornamental flowing lines' },
  { id: 'cyberpunk', nome: 'Cyberpunk', en: 'cyberpunk, neon lights, futuristic city, high tech' },
  { id: 'vaporwave', nome: 'Vaporwave', en: 'vaporwave aesthetic, pink and teal, retro 80s 90s, greek statue, glitch' },
  { id: 'darkacademia', nome: 'Dark academia', en: 'dark academia aesthetic, old library, tweed, autumn, classic books' },
  { id: 'kawaii', nome: 'Kawaii', en: 'kawaii cute style, pastel colors, cute characters, sweet' },
  { id: 'grunge', nome: 'Grunge', en: 'grunge aesthetic, 90s, flannel, ripped jeans, distressed' },
  { id: 'punk', nome: 'Punk', en: 'punk fashion, leather jacket, studs, mohawk, safety pins' },
  { id: 'techwear', nome: 'Techwear', en: 'techwear, black tactical clothing, straps, functional futuristic outfit' },
  { id: 'fantasia', nome: 'Fantasia', en: 'fantasy art, magic, medieval, dragons, epic fantasy illustration' },
  { id: 'retro', nome: 'Retrô', en: 'retro vintage style, 60s 70s, faded film colors' },
  { id: 'aquarela', nome: 'Aquarela', en: 'watercolor painting, soft washes of color' },
  { id: 'pixelart', nome: 'Pixel art', en: 'pixel art, 8-bit, 16-bit video game sprite' },
  { id: 'animeclassico', nome: 'Anime anos 90', en: '90s anime screenshot, cel shading, retro anime' },
  { id: 'lineart', nome: 'Lineart', en: 'black and white line art, ink drawing, sketch' },
  { id: 'pastel', nome: 'Tons pastel', en: 'soft pastel color palette, light dreamy colors' },
  /* catálogo grande (27/12, ideia do Lucas: "pesquisar por todos os estilos/estéticas do mundo"): movimentos de arte,
   * técnicas, estéticas de moda e internet, anime/jogos e fotografia. Cada um com 1–2 descrições em inglês separadas por
   * " | " (a nota é a média das duas). A barra lateral só mostra os estilos que tiverem imagem. */
  { id: 'impressionismo', nome: 'Impressionismo', en: 'impressionist painting, visible brush strokes, monet style light | impressionism oil painting' },
  { id: 'expressionismo', nome: 'Expressionismo', en: 'expressionist painting, distorted shapes, intense emotional colors' },
  { id: 'cubismo', nome: 'Cubismo', en: 'cubist painting, fragmented geometric shapes, picasso style' },
  { id: 'surrealismo', nome: 'Surrealismo', en: 'surrealist art, dreamlike impossible scene, dali style' },
  { id: 'popart', nome: 'Pop art', en: 'pop art, bold flat colors, halftone dots, warhol lichtenstein comic style' },
  { id: 'artdeco', nome: 'Art déco', en: 'art deco design, geometric gold ornament, 1920s glamour poster' },
  { id: 'barroco', nome: 'Barroco', en: 'baroque painting, dramatic chiaroscuro lighting, rich dark oil painting' },
  { id: 'renascenca', nome: 'Renascença', en: 'renaissance painting, classical figures, old master fresco' },
  { id: 'ukiyoe', nome: 'Ukiyo-e', en: 'ukiyo-e japanese woodblock print, hokusai style waves | edo period woodblock' },
  { id: 'sumie', nome: 'Sumi-e (tinta)', en: 'sumi-e ink wash painting, black ink brush, asian calligraphy style' },
  { id: 'bauhaus', nome: 'Bauhaus', en: 'bauhaus design, primary colors, simple geometric shapes, modernist poster' },
  { id: 'construtivismo', nome: 'Construtivismo', en: 'russian constructivism poster, red black diagonal typography' },
  { id: 'abstrato', nome: 'Abstrato', en: 'abstract art, non representational shapes and colors' },
  { id: 'brutalismo', nome: 'Brutalismo', en: 'brutalist architecture, raw concrete massive blocks' },
  { id: 'memphis', nome: 'Memphis', en: 'memphis design, 80s squiggles, bold pattern, colorful geometric shapes' },
  { id: 'oleo', nome: 'Pintura a óleo', en: 'oil painting on canvas, thick paint texture' },
  { id: 'gouache', nome: 'Guache', en: 'gouache painting, flat opaque matte colors, illustration' },
  { id: 'impasto', nome: 'Impasto', en: 'impasto painting, very thick textured paint strokes' },
  { id: 'carvao', nome: 'Carvão/grafite', en: 'charcoal drawing, graphite pencil sketch, smudged shading' },
  { id: 'nanquim', nome: 'Nanquim/hachura', en: 'pen and ink illustration, crosshatching, etching style' },
  { id: 'marcador', nome: 'Marcador (copic)', en: 'copic marker illustration, marker coloring, alcohol markers' },
  { id: 'lapiscor', nome: 'Lápis de cor', en: 'colored pencil drawing, soft pencil texture' },
  { id: 'gravura', nome: 'Gravura/linóleo', en: 'linocut print, woodcut, bold carved lines' },
  { id: 'risografia', nome: 'Risografia', en: 'risograph print, grainy two color print, misregistration' },
  { id: 'colagem', nome: 'Colagem', en: 'collage art, cut paper, mixed media scrapbook' },
  { id: 'vetor', nome: 'Vetor flat', en: 'flat vector illustration, clean shapes, no outlines, corporate art style' },
  { id: 'pinturadigital', nome: 'Pintura digital', en: 'digital painting, painterly concept art, artstation' },
  { id: 'conceptart', nome: 'Concept art', en: 'concept art, environment design, matte painting, keyframe' },
  { id: 'render3d', nome: '3D / render', en: '3d render, octane, blender cgi | 3d model render' },
  { id: 'lowpoly', nome: 'Low poly', en: 'low poly 3d art, faceted triangles' },
  { id: 'isometrico', nome: 'Isométrico', en: 'isometric illustration, isometric pixel room' },
  { id: 'claymation', nome: 'Massinha', en: 'claymation, clay figures, stop motion plasticine' },
  { id: 'celshading', nome: 'Cel shading', en: 'cel shaded illustration, hard shadows, flat anime coloring' },
  { id: 'mangapb', nome: 'Mangá P&B', en: 'black and white manga page, screentone, comic panels' },
  { id: 'animeatual', nome: 'Anime moderno', en: 'modern anime key visual, high quality anime illustration' },
  { id: 'ghibli', nome: 'Estilo Ghibli', en: 'studio ghibli style background, hand painted anime scenery' },
  { id: 'chibi', nome: 'Chibi', en: 'chibi character, super deformed cute big head' },
  { id: 'shoujo', nome: 'Shoujo', en: 'shoujo manga style, sparkles, flowers, big shiny eyes' },
  { id: 'cartoonocidental', nome: 'Cartoon', en: 'western cartoon style, rubber hose, 2d cartoon network style' },
  { id: 'quadrinhos', nome: 'Quadrinhos (HQ)', en: 'american comic book art, bold inks, superhero comic coloring' },
  { id: 'livroinfantil', nome: 'Livro infantil', en: "children's book illustration, whimsical storybook" },
  { id: 'tarot', nome: 'Tarô/ornamentado', en: 'tarot card illustration, ornate border, mystical symbols' },
  { id: 'psicodelico', nome: 'Psicodélico', en: 'psychedelic art, swirling vivid rainbow colors, trippy' },
  { id: 'lofi', nome: 'Lo-fi', en: 'lofi aesthetic, cozy room at night, chill vibe illustration' },
  { id: 'liminal', nome: 'Liminal', en: 'liminal space, empty eerie hallway, backrooms' },
  { id: 'weirdcore', nome: 'Weirdcore/dreamcore', en: 'weirdcore dreamcore aesthetic, surreal low quality nostalgic' },
  { id: 'frutigeraero', nome: 'Frutiger Aero', en: 'frutiger aero aesthetic, glossy bubbles, water, green nature, 2000s tech' },
  { id: 'synthwave', nome: 'Synthwave', en: 'synthwave retrowave, neon grid sunset, 80s outrun' },
  { id: 'solarpunk', nome: 'Solarpunk', en: 'solarpunk city, green plants, sunny futuristic utopia' },
  { id: 'steampunk', nome: 'Steampunk', en: 'steampunk, brass gears, victorian machinery, goggles' },
  { id: 'dieselpunk', nome: 'Dieselpunk', en: 'dieselpunk, 1940s industrial machines, art deco war' },
  { id: 'horror', nome: 'Terror', en: 'horror art, creepy dark disturbing, body horror' },
  { id: 'darkfantasy', nome: 'Fantasia sombria', en: 'dark fantasy art, grim, souls-like gothic monsters' },
  { id: 'scifi', nome: 'Ficção científica', en: 'science fiction art, spaceships, sci-fi technology' },
  { id: 'mecha', nome: 'Mecha', en: 'mecha robot, giant mechanical armor, gundam style' },
  { id: 'kawaiidark', nome: 'Yami kawaii', en: 'yami kawaii, pastel goth, cute creepy' },
  { id: 'lolita', nome: 'Lolita (moda)', en: 'lolita fashion, frilly dress, petticoat, bows, rococo' },
  { id: 'harajuku', nome: 'Harajuku/decora', en: 'harajuku decora fashion, colorful layered accessories' },
  { id: 'jfashion', nome: 'Visual kei', en: 'visual kei, j-rock fashion, dramatic hair and makeup' },
  { id: 'oldmoney', nome: 'Old money', en: 'old money aesthetic, elegant classic preppy, beige tennis' },
  { id: 'boho', nome: 'Boho', en: 'boho bohemian style, earthy tones, macrame, flowy' },
  { id: 'militar', nome: 'Militar', en: 'military uniform, soldier gear, camouflage' },
  { id: 'esportivo', nome: 'Esportivo', en: 'sportswear, athletic outfit, jersey' },
  { id: 'tradicionaljp', nome: 'Kimono/tradicional', en: 'traditional japanese clothing, kimono, yukata, hakama' },
  { id: 'fotografia', nome: 'Foto', en: 'photograph, real life photo, dslr' },
  { id: 'filme35', nome: 'Filme 35mm', en: '35mm film photo, film grain, analog photography' },
  { id: 'polaroid', nome: 'Polaroid', en: 'polaroid instant photo, faded flash' },
  { id: 'pretoebranco', nome: 'Preto e branco', en: 'black and white photograph, monochrome' },
  { id: 'neonnoir', nome: 'Noir', en: 'film noir, dramatic shadows, detective, rain' },
  { id: 'cinematografico', nome: 'Cinematográfico', en: 'cinematic film still, widescreen movie shot, color grading' },
  { id: 'cores_vivas', nome: 'Cores vibrantes', en: 'vibrant saturated colors, bold colorful' },
  { id: 'dessaturado', nome: 'Dessaturado', en: 'desaturated muted colors, washed out palette' },
  { id: 'monocromatico', nome: 'Monocromático', en: 'monochromatic single color palette illustration' },
  { id: 'vermelhopreto', nome: 'Vermelho e preto', en: 'red and black color scheme, limited palette' },
  { id: 'glitch', nome: 'Glitch', en: 'glitch art, datamosh, rgb split, digital corruption' },
  { id: 'arteascii', nome: 'Grafite/street art', en: 'graffiti street art, spray paint mural' },
  { id: 'tatuagem', nome: 'Tattoo flash', en: 'traditional tattoo flash design, bold lines' },
  { id: 'arteoriental', nome: 'Arte chinesa', en: 'traditional chinese painting, gongbi, ink and color' },
  { id: 'mosaico', nome: 'Mosaico/vitral', en: 'stained glass, mosaic tiles' }
];
const Z_MIN = 2.2;      // quantos desvios acima da média para contar
const POR_IMG = 2;      // no máximo 2 estilos calculados por imagem
let _st = null, _rodando = false;
const _arq = () => path.join(banco.dir(), 'estilos.json');
let _vet = () => require('./vetImg');   // testes trocam
let _cfg = () => require('../../config-store');

function _ler() {
  if (!_st) {
    const o = dados().ler(_arq(), null);
    _st = o && typeof o === 'object' ? o : {};
    _st.porImg = _st.porImg && typeof _st.porImg === 'object' ? _st.porImg : {};
    _st.manual = _st.manual && typeof _st.manual === 'object' ? _st.manual : {};
  }
  return _st;
}
function _grava() { try { dados().gravar(_arq(), _ler()); } catch (e) { _avisaErro('galeria-estilos:135', e); } }
const _id = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 30);

function proprios() { const v = _cfg().get('galeria.estilosProprios', []); return (Array.isArray(v) ? v : []).filter((x) => x && x.id && x.nome && x.en).slice(0, 30); }
function todos() { const p = proprios(); const ids = new Set(p.map((x) => x.id)); return BASE.filter((b) => !ids.has(b.id)).concat(p.map((x) => Object.assign({ proprio: true }, x))); }
function addProprio(nome, en) {
  const n = String(nome || '').trim().slice(0, 30), e = String(en || '').trim().slice(0, 160), id = 'p' + _id(n);
  if (!n || !e || id.length < 2) return { ok: false, msg: 'Dê um nome e uma descrição em inglês.' };
  const L = proprios().filter((x) => x.id !== id); L.push({ id, nome: n, en: e });
  _cfg().set('galeria.estilosProprios', L);
  return { ok: true, id, msg: 'Estilo “' + n + '” criado. Recalcule para achar as imagens.' };
}
function tiraProprio(id) { _cfg().set('galeria.estilosProprios', proprios().filter((x) => x.id !== id)); const s = _ler(); for (const k of Object.keys(s.porImg)) s.porImg[k] = s.porImg[k].filter((e) => e !== id); _grava(); return { ok: true }; }

/** Os estilos de uma imagem: calculados + postos à mão − tirados à mão. */
function de(id) {
  const s = _ler(), m = s.manual[id] || {};
  const set = new Set((s.porImg[id] || []).filter((e) => !(m.tira || []).includes(e)));
  for (const e of m.add || []) set.add(e);
  return [...set];
}
function tem(id, est) { return de(id).includes(est); }
/** Correção à mão: on=true põe, on=false tira. */
function marca(id, est, on) {
  const s = _ler(), m = s.manual[id] || (s.manual[id] = { add: [], tira: [] });
  m.add = (m.add || []).filter((e) => e !== est); m.tira = (m.tira || []).filter((e) => e !== est);
  const calc = (s.porImg[id] || []).includes(est);
  if (on && !calc) m.add.push(est);
  if (!on && calc) m.tira.push(est);
  if (!m.add.length && !m.tira.length) delete s.manual[id];
  _grava();
  return de(id);
}
/** Lista para a barra lateral: cada estilo com quantas imagens tem. */
function lista() {
  const cont = {};
  for (const i of banco.todos()) for (const e of de(i.id)) cont[e] = (cont[e] || 0) + 1;
  return { estilos: todos().map((x) => ({ id: x.id, nome: x.nome, proprio: !!x.proprio, n: cont[x.id] || 0 })), calculado: _ler().quando || 0, rodando: _rodando };
}

/** Calcula com o CLIP: para cada estilo, nota de todas as imagens; fica com quem passa de média + Z_MIN·desvio. */
async function calcular(aoAndar) {
  if (_rodando) return { ok: false, msg: 'Já estou calculando os estilos.' };
  _rodando = true;
  try {
    const E = todos(), notas = new Map();   // id -> [{e, z}]
    let feitos = 0;
    const st0 = _ler();
    for (const e of E) {
      /* 1) texto: a média das descrições (separadas por " | ") */
      const partes = String(e.en).split('|').map((x) => x.trim()).filter(Boolean).slice(0, 3), soma0 = new Map();
      for (const p of partes) {
        const r = await _vet().porTexto(p, 1e9);
        if (!r || !r.ok) return { ok: false, msg: (r && r.msg) || 'A busca por imagem ainda não está pronta.' };
        for (const x of r.lista || []) soma0.set(x.id, (soma0.get(x.id) || 0) + x.nota / partes.length);
      }
      /* 2) exemplos: as imagens que a pessoa pôs à mão nesse estilo viram uma "imagem média" do estilo; com 2 ou mais,
       * a nota mistura texto e parecença com os exemplos (com 5+, os exemplos pesam mais). É o "olhar as refs". */
      const ex = Object.entries(st0.manual || {}).filter(([, m]) => (m.add || []).includes(e.id)).map(([id]) => _vet().vetor && _vet().vetor(id)).filter(Boolean);
      let L = [...soma0.entries()].map(([id, nota]) => ({ id, nota }));
      if (ex.length >= 2 && _vet().maisParecidas) {
        const D = ex[0].length, pv = new Float32Array(D); for (const v of ex) for (let k = 0; k < D; k++) pv[k] += v[k];
        let nn = 0; for (let k = 0; k < D; k++) nn += pv[k] * pv[k]; nn = Math.sqrt(nn) || 1; for (let k = 0; k < D; k++) pv[k] /= nn;
        const porEx = new Map(_vet().maisParecidas(pv, { lim: 1e9, min: -1 }).map((x) => [x.id, x.nota]));
        const zs = (arr) => { let s = 0, q = 0; for (const v of arr) { s += v; q += v * v; } const m = s / arr.length; return [m, Math.sqrt(Math.max(1e-9, q / arr.length - m * m))]; };
        const [mt, dt] = zs(L.map((x) => x.nota)), vals = [...porEx.values()], [me, de2] = zs(vals.length ? vals : [0]), w = ex.length >= 5 ? 0.7 : 0.5;
        L = L.map((x) => ({ id: x.id, nota: (1 - w) * (x.nota - mt) / dt + w * (((porEx.get(x.id) || me) - me) / de2) }));
      }
      if (L.length < 20) return { ok: false, msg: 'Poucas imagens preparadas para a busca por imagem ainda (' + L.length + ').' };
      let soma = 0, q = 0;
      for (const x of L) { soma += x.nota; q += x.nota * x.nota; }
      const media = soma / L.length, dp = Math.sqrt(Math.max(1e-9, q / L.length - media * media));
      for (const x of L) {
        const z = (x.nota - media) / dp;
        if (z >= Z_MIN) { const a = notas.get(x.id) || []; a.push({ e: e.id, z }); notas.set(x.id, a); }
      }
      feitos++;
      if (aoAndar) { try { aoAndar(feitos, E.length); } catch (er) { /* esperado: janela fechou */ } }
      await new Promise((ok) => setTimeout(ok, 30));   // folga: o Du-Du continua leve
    }
    const porImg = {};
    for (const [id, a] of notas) porImg[id] = a.sort((x, y) => y.z - x.z).slice(0, POR_IMG).map((x) => x.e);
    const s = _ler(); s.porImg = porImg; s.quando = Date.now(); _grava();
    return { ok: true, n: Object.keys(porImg).length, msg: 'Estilos calculados: ' + Object.keys(porImg).length + ' imagens ganharam um estilo.' };
  } catch (e) { _avisaErro('galeria-estilos:219', e); return { ok: false, msg: 'Não consegui calcular os estilos agora.' }; }
  finally { _rodando = false; }
}

module.exports = { BASE, todos, proprios, addProprio, tiraProprio, de, tem, marca, lista, calcular,
  _teste: { vet: (f) => { _vet = f; }, cfg: (f) => { _cfg = f; }, zera: () => { _st = null; } } };
