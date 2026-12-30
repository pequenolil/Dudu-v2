/* Ícones de pasta e de tipo de arquivo para a lista da barra, no estilo do visual ativo.
 * Entram quando o Windows não tem miniatura de verdade (pasta, documento, zip, arquivo sem prévia…).
 *
 * Famílias (escolhidas pelo data-sty do visual):
 *   linha  — traço limpo com o tom do visual por dentro (padrão)
 *   bloco  — chapado, traço grosso e sombra dura deslocada (P5, Pop, JoJo, DMC, Metro…)
 *   brilho — degradê com reflexo, jeitão Windows XP/7/Aero
 *   neon   — só o contorno, aceso, com brilho (Cyber, Retrowave, Miami…)
 *   tinta  — traço de pincel tremido, papel (Papel, Castelo, Mononoke, Tatami…)
 *   pixel  — desenho de 12×12 pontos (Game Boy)
 * As cores vêm das variáveis do próprio visual (--ittx texto, --itsel destaque), então cada tema pinta do seu jeito.
 */
(function () {
  'use strict';
  var FAMILIA = {
    p5: 'bloco', pop: 'bloco', jojo: 'bloco', jojo4: 'bloco', dmc: 'bloco', metro: 'bloco', lamina: 'bloco', asfalto: 'bloco', kh: 'bloco', miguel: 'bloco', metal: 'bloco',
    xp: 'brilho', w7: 'brilho', w7t: 'brilho', aero: 'brilho', oasis: 'brilho', prata: 'brilho', aqua: 'brilho', vidro: 'brilho', capri: 'brilho', liquido: 'brilho', eco: 'brilho',
    cyber: 'neon', cmin: 'neon', retrowave: 'neon', miami: 'neon', technozen: 'neon', vhs: 'neon', aurora: 'neon',
    papel: 'tinta', castelo: 'tinta', mononoke: 'tinta', garden: 'tinta', tatami: 'tinta', quadra: 'tinta', chaveiro: 'tinta', mosaico: 'tinta', bocchi: 'tinta', bocchil: 'tinta',
    gameboy: 'pixel', autom: 'bloco',
    xprosa: 'brilho', estrela: 'brilho', riacho: 'brilho', sigilo: 'brilho', penas: 'brilho', nanquim: 'brilho', indigo: 'brilho', galax: 'brilho', lilas: 'brilho', sepia: 'brilho'
  };

  var TIPOS = [
    ['imagem', /\.(png|jpe?g|gif|webp|bmp|jfif|heic|avif|tiff?|ico|svg)$/i],
    ['desenho', /\.(psd|psb|clip|csp|kra|pur|sai2?|xcf|procreate|ora)$/i],
    ['video', /\.(mp4|mkv|mov|avi|webm|wmv|flv|m4v|ts)$/i],
    ['audio', /\.(mp3|wav|flac|ogg|m4a|aac|opus|wma|mid)$/i],
    ['pdf', /\.pdf$/i],
    ['planilha', /\.(xlsx?|csv|ods)$/i],
    ['doc', /\.(docx?|odt|rtf|txt|md|log|pptx?|odp)$/i],
    ['zip', /\.(zip|rar|7z|tar|gz|bz2)$/i],
    ['programa', /\.(exe|msi|bat|cmd|lnk|url|appref-ms)$/i],
    ['modelo', /\.(blend|fbx|obj|glb|gltf|stl|3mf)$/i],
    ['fonte', /\.(ttf|otf|woff2?)$/i],
    ['codigo', /\.(js|ts|py|json|html?|css|lua|c|cpp|cs|java|ini|xml|ya?ml)$/i]
  ];
  function tipoDe(it) {
    if (it.ehPasta) return 'pasta';
    if (it.ehPrograma) return 'programa';
    var n = String(it.nome || it.caminho || '');
    for (var i = 0; i < TIPOS.length; i++) if (TIPOS[i][1].test(n)) return TIPOS[i][0];
    return 'arquivo';
  }

  /* ---- desenhos em vetor (24×24): b = corpo (tem preenchimento), d = detalhes (só traço), t = texto ---- */
  var FOLHA = 'M6.5 2.8h7.6l4.6 4.6v12.6a1.6 1.6 0 0 1-1.6 1.6H6.5a1.6 1.6 0 0 1-1.6-1.6V4.4a1.6 1.6 0 0 1 1.6-1.6z';
  var DOBRA = 'M14 2.9v3.6a1 1 0 0 0 1 1h3.6';
  var V = {
    pasta: { b: ['M2.8 7.2a2 2 0 0 1 2-2h4.1l2.1 2.2h8.2a2 2 0 0 1 2 2v8.4a2 2 0 0 1-2 2H4.8a2 2 0 0 1-2-2z'], d: ['M2.8 10.2h18.4'], brilho: 'M4 8.8h16v3H4z' },
    arquivo: { b: [FOLHA], d: [DOBRA] },
    imagem: { b: [FOLHA], d: [DOBRA, 'M7.6 18.2l3-3.8 2.3 2.6 1.6-1.9 2.4 3.1', 'M9.6 11.1a1.3 1.3 0 1 0 0.01 0'] },
    desenho: { b: [FOLHA], d: [DOBRA, 'M8 18.4l0.9-2.9 5.7-5.7 2 2-5.7 5.7z', 'M13.4 11l2 2'] },
    video: { b: [FOLHA], d: [DOBRA], f: ['M10 11.2v6l5-3z'] },
    audio: { b: [FOLHA], d: [DOBRA, 'M10.8 17.4V10.6l4.8-1.2v6.2', 'M10.8 17.4a1.5 1.5 0 1 1-3 0a1.5 1.5 0 1 1 3 0z', 'M15.6 15.6a1.5 1.5 0 1 1-3 0a1.5 1.5 0 1 1 3 0z'] },
    pdf: { b: [FOLHA], d: [DOBRA, 'M7.8 17.6h8.4'], t: 'PDF' },
    planilha: { b: [FOLHA], d: [DOBRA, 'M7.8 10.6h8.4v7.6H7.8z', 'M7.8 13.1h8.4M7.8 15.6h8.4M11 10.6v7.6'] },
    doc: { b: [FOLHA], d: [DOBRA, 'M7.8 11h8.4M7.8 13.6h8.4M7.8 16.2h5.4'] },
    zip: { b: [FOLHA], d: [DOBRA, 'M11.4 3v1.6M12.6 4.6v1.6M11.4 6.2v1.6M12.6 7.8v1.6M11.4 9.4v1.6', 'M10.6 12.4h2.8v4.4h-2.8z', 'M10.6 14.6h2.8'] },
    programa: { b: ['M3.2 5.2h17.6a1.4 1.4 0 0 1 1.4 1.4v11a1.4 1.4 0 0 1-1.4 1.4H3.2a1.4 1.4 0 0 1-1.4-1.4v-11a1.4 1.4 0 0 1 1.4-1.4z'], d: ['M1.9 8.8h20.2', 'M8.5 12.6l-2 1.8 2 1.8M11.3 16.4l1.6-4M15.5 12.6l2 1.8-2 1.8'] },
    modelo: { b: ['M12 2.8l8 4.5v9.4l-8 4.5-8-4.5V7.3z'], d: ['M4 7.3l8 4.5 8-4.5M12 11.8v9.4'] },
    fonte: { b: [FOLHA], d: [DOBRA], t: 'Aa' },
    codigo: { b: [FOLHA], d: [DOBRA, 'M10 11.4l-2.4 2.6 2.4 2.6M14 11.4l2.4 2.6-2.4 2.6'] }
  };

  /* ---- Game Boy: 12×12 pontos. # = contorno, o = cheio, . = vazio ---- */
  var PX = {
    pasta: ['............', '.####.......', '#oooo#####..', '#oooooooo#..', '##########..', '#oooooooooo#', '#oooooooooo#', '#oooooooooo#', '#oooooooooo#', '#oooooooooo#', '############', '............'],
    arquivo: ['..######....', '..#oooo##...', '..#oooo#o#..', '..#oooo####.', '..#ooooooo#.', '..#ooooooo#.', '..#ooooooo#.', '..#ooooooo#.', '..#ooooooo#.', '..#ooooooo#.', '..#########.', '............'],
    imagem: ['############', '#oooooooooo#', '#oo##ooooo.#', '#oo##oooooo#', '#ooooooo#oo#', '#oooooo###o#', '#oo#oo#####.', '#o###########', '#############', '#oooooooooo#', '############', '............'],
    video: ['############', '#.#.#.#.#.##', '############', '#oooo#ooooo#', '#oooo##oooo#', '#oooo###ooo#', '#oooo##oooo#', '#oooo#ooooo#', '############', '#.#.#.#.#.##', '############', '............'],
    audio: ['......####..', '....###..#..', '....#....#..', '....#....#..', '....#....#..', '....#...##..', '....#..###..', '..###..###..', '.####...#...', '.####.......', '..##........', '............'],
    doc: ['..######....', '..#oooo##...', '..#oooo#o#..', '..#oooo####.', '..#o#####o#.', '..#ooooooo#.', '..#o#####o#.', '..#ooooooo#.', '..#o####oo#.', '..#ooooooo#.', '..#########.', '............'],
    zip: ['############', '#ooooo#oooo#', '#oooo#ooooo#', '#ooooo#oooo#', '#oooo#ooooo#', '#oooo##oooo#', '#oooo##oooo#', '#oooo##oooo#', '#oooooooooo#', '#oooooooooo#', '############', '............'],
    desenho: ['.........##.', '........#oo#', '.......#oo#.', '......#oo#..', '.....#oo#...', '....#oo#....', '...#oo#.....', '..####......', '..###.......', '.##.........', '.#..........', '............'],
    programa: ['############', '#.#.#oooooo#', '############', '#oooooooooo#', '#o#ooooooooo', '#oo#ooooooo#', '#o#oo####oo#', '#oooooooooo#', '#oooooooooo#', '#oooooooooo#', '############', '............']
  };
  var PX_ALIAS = { pdf: 'doc', planilha: 'doc', fonte: 'doc', codigo: 'doc', modelo: 'zip' };

  var NS = 'http://www.w3.org/2000/svg';
  function el(n, a) { var e = document.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); return e; }

  /* filtros e degradê usados por todos os ícones (uma vez por página) */
  var _defs = false, _defsEl = null;
  function garanteDefs() {
    if (_defs) return;
    _defs = true;
    var s = el('svg', { width: '0', height: '0', 'aria-hidden': 'true', style: 'position:absolute;width:0;height:0;overflow:hidden' });
    var d = el('defs', {});
    _defsEl = d;
    var g = el('linearGradient', { id: 'icBrilho', x1: '0', y1: '0', x2: '0', y2: '1' });
    g.appendChild(el('stop', { offset: '0', 'class': 'icb0' }));
    g.appendChild(el('stop', { offset: '1', 'class': 'icb1' }));
    d.appendChild(g);
    var gp = el('linearGradient', { id: 'icPastaG', x1: '0', y1: '0', x2: '0', y2: '1' });
    gp.appendChild(el('stop', { offset: '0', 'class': 'icp0' }));
    gp.appendChild(el('stop', { offset: '1', 'class': 'icp1' }));
    d.appendChild(gp);
    var f = el('filter', { id: 'icTinta', x: '-10%', y: '-10%', width: '120%', height: '120%' });
    f.appendChild(el('feTurbulence', { type: 'fractalNoise', baseFrequency: '0.9', numOctaves: '1', seed: '3', result: 'r' }));
    f.appendChild(el('feDisplacementMap', { 'in': 'SourceGraphic', in2: 'r', scale: '1.1' }));
    d.appendChild(f);
    s.appendChild(d);
    (document.body || document.documentElement).appendChild(s);
  }

  function familia() { return FAMILIA[document.documentElement.getAttribute('data-sty') || ''] || 'linha'; }

  /** span com o ícone do item (pasta, imagem, pdf…) no estilo do visual. tam = lado em px (44, 34…). */
  function elemento(it, tam) {
    garanteDefs();
    var tipo = tipoDe(it), fam = familia();
    var box = document.createElement('span');
    box.className = 'icone k-' + tipo + ' fam-' + fam + (it.aberta ? ' aberta' : '');
    box.setAttribute('aria-hidden', 'true');
    if (tam) { box.style.width = box.style.height = tam + 'px'; }
    var svg;
    if (fam === 'pixel') {
      var m = PX[tipo] || PX[PX_ALIAS[tipo]] || PX.arquivo;
      svg = el('svg', { viewBox: '0 0 12 12', 'shape-rendering': 'crispEdges' });
      for (var y = 0; y < 12; y++) for (var x = 0; x < 12; x++) {
        var c = (m[y] || '')[x];
        if (c === '#' || c === 'o') svg.appendChild(el('rect', { x: x, y: y, width: '1', height: '1', 'class': c === '#' ? 'p1' : 'p2' }));
      }
    } else {
      var v = V[tipo] || V.arquivo;
      svg = el('svg', { viewBox: '0 0 24 24' });
      var grupo = el('g', fam === 'tinta' ? { filter: 'url(#icTinta)' } : {});
      (v.b || []).forEach(function (p) { grupo.appendChild(el('path', { d: p, 'class': 'b' })); });
      if (fam === 'brilho') {
        /* reflexo na metade de cima, recortado pelo próprio corpo */
        var idc = 'icClip' + tipo;
        if (!document.getElementById(idc)) {
          var cp = el('clipPath', { id: idc }); (v.b || []).forEach(function (p) { cp.appendChild(el('path', { d: p })); });
          if (_defsEl) _defsEl.appendChild(cp);
        }
        grupo.appendChild(el('rect', { x: '0', y: '0', width: '24', height: tipo === 'pasta' ? '11' : '10', 'class': 'h', 'clip-path': 'url(#' + idc + ')' }));
      }
      (v.d || []).forEach(function (p) { grupo.appendChild(el('path', { d: p, 'class': 'd' })); });
      (v.f || []).forEach(function (p) { grupo.appendChild(el('path', { d: p, 'class': 'f' })); });
      if (v.t) { var t = el('text', { x: '12', y: v.t === 'PDF' ? '14.6' : '16.2', 'text-anchor': 'middle', 'class': 't' }); t.textContent = v.t; grupo.appendChild(t); }
      svg.appendChild(grupo);
    }
    box.appendChild(svg);
    return box;
  }

  window.duduIcones = { elemento: elemento, tipoDe: tipoDe, familia: familia };
})();
