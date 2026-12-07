/* Lista de estilos e aplicação das variáveis (usado pela barra e pela janela Aparência). */
(function (g) {
  var STY = {
    w7:        { n: 'Aero 2000',      d: 'Windows 7: vidro, reflexos e orbe', h: 208, s: 72 },
    aero:      { n: 'Frutiger Aero',  d: 'Aqua e verde, brilho e bolhas',     h: 195, s: 80 },
    aqua:      { n: 'Frutiger Aqua',  d: 'Água profunda e muitas bolhas',     h: 200, s: 90 },
    eco:       { n: 'Frutiger Eco',   d: 'Verdes, folhas e luz do sol',       h: 125, s: 55 },
    dark:      { n: 'Dark Aero',      d: 'Preto com raios de luz verde-limão', h: 95, s: 90 },
    technozen: { n: 'Technozen',      d: 'Calmo, limpo e minimalista',        h: 170, s: 40 },
    metro:     { n: 'Frutiger Metro', d: 'Plano, geométrico, cor viva',       h: 205, s: 85 },
    dorfic:    { n: 'DORFic',         d: 'Pôr do sol quente e nuvens',        h: 24,  s: 92 },
    aurora:    { n: 'Frutiger Aurora',d: 'Fitas de luz em movimento',         h: 160, s: 85 },
    cyber:     { n: 'Cyber',          d: 'Edgerunners: HUD vermelho e ciano',  h: 355, s: 90 },
    cmin:      { n: 'Cyber Mínimo',   d: 'Preto, contorno fino e coral',       h: 6,   s: 85 },
    papel:     { n: 'Papel',          d: 'Kraft, aquarela e tinta (seu wallpaper)', h: 40, s: 75 },
    bocchi:    { n: 'Bocchi',         d: 'Minimalista, uma cor só, faixas inclinadas', h: 330, s: 80 },
    bocchil:   { n: 'Bocchi claro',    d: 'O mesmo, em papel claro e tinta escura', h: 330, s: 80 },
    tatami:    { n: 'Tatami',         d: 'Psicodélico, cores chapadas e traço torto', h: 72, s: 92 },
    mosaico:   { n: 'Mosaico',        d: 'Balão vermelho, azulejos e flor amarela', h: 355, s: 100 },
    quadra:    { n: 'Quadra',         d: 'Preto, branco, limão e bolas de tênis', h: 100, s: 88 },
    dmc:       { n: 'DMC',            d: 'Vinho sujo, sangue e letras góticas', h: 355, s: 78 },
    xp:        { n: 'Windows XP',     d: 'Luna azul e botão Iniciar verde',    h: 218, s: 100 },
    dudu:      { n: 'Dudu',           d: 'Amarelo, vermelho e preto, traço de caneta torto', h: 52, s: 100 },
    jojo:      { n: 'JoJo',           d: 'Rosa x cobalto, contorno grosso e ゴゴゴ', h: 205, s: 85 },
    pop:       { n: 'Pop Fever',      d: 'Verde vivo, contorno branco e roxo, tudo colorido', h: 120, s: 70 },
    w7t:       { n: 'Aero 7 transparente', d: 'Windows 7: vidro quase invisível', h: 208, s: 72 },
    garden:    { n: 'Vector Garden',  d: 'Rosa, flores e borboletas',         h: 335, s: 75 },
    metal:     { n: 'Metal Heart',    d: 'Cromado petróleo e estilhaços',     h: 185, s: 80 },
    mononoke:  { n: 'Mononoke',       d: 'Chamas psicodélicas, ouro e olhos vermelhos', h: 300, s: 90 },
    cmin3:     { n: 'Cyber Mínimo · olho Dudu', d: 'O mesmo, com o rosto do Dudu de olhos fechados', h: 6, s: 85 },
    cmin2:     { n: 'Cyber Mínimo · olho Capri', d: 'O mesmo, com o olho da Capri', h: 6, s: 85 },
    capri:     { n: 'Capri HUD',      d: 'Edgerunners 2: painel ciano chanfrado',  h: 190, s: 90 },
    miami:     { n: 'Miami Vice',     d: 'Neon anos 80, pôr do sol rosa e ciano', h: 330, s: 100 },
    p5:        { n: 'Persona 5 · Joker', d: 'Vermelho e preto, o clássico', h: 355, s: 100 },
    p5skull  : { n: 'Persona 5 · Skull', d: 'Amarelo trovão e preto', h: 50, s: 100 },
    p5mona   : { n: 'Persona 5 · Mona', d: 'Azul e dourado, orelhas de gato', h: 220, s: 100 },
    p5panther: { n: 'Persona 5 · Panther', d: 'Rosa choque e garras', h: 335, s: 100 },
    p5fox    : { n: 'Persona 5 · Fox', d: 'Azul cobalto e branco, focinho de raposa', h: 230, s: 85 },
    p5queen  : { n: 'Persona 5 · Queen', d: 'Prata e vinho, coroa', h: 0, s: 5 },
    p5oracle : { n: 'Persona 5 · Oracle', d: 'Verde dados, hexágonos', h: 140, s: 70 },
    p5noir   : { n: 'Persona 5 · Noir', d: 'Dourado e preto, flor', h: 42, s: 85 },
    p5crow   : { n: 'Persona 5 · Crow', d: 'Vinho escuro e ouro, ponta de flecha', h: 350, s: 80 },
    p5violet : { n: 'Persona 5 · Violet', d: 'Roxo e rosa-claro, estrela dupla', h: 285, s: 65 },
    gameboy:   { n: 'Game Boy',       d: 'LCD verde de 4 tons e pixels grossos', h: 75, s: 70 },
    vhs:       { n: 'VHS',            d: 'Fita velha, tracking e cores sangrando', h: 355, s: 90 },
    w11:       { n: 'Windows 11',     d: 'Mica claro/escuro, cantos suaves e logo azul', h: 207, s: 100 },
    retrowave: { n: 'Retrowave',      d: 'Roxo-noite, grade neon e sol listrado', h: 305, s: 100 },
    vidro:     { n: 'Vidro fosco',    d: 'Simples, claro ou escuro',          h: 210, s: 25 },
    castelo:   { n: 'Castelo', d: 'Arte própria: castelo, coroa e Keyblade', h: 220, s: 70 }
  };
  function toHsl(hex) {
    var r = parseInt(hex.substr(1, 2), 16) / 255, gg = parseInt(hex.substr(3, 2), 16) / 255, b = parseInt(hex.substr(5, 2), 16) / 255,
      mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), l = (mx + mn) / 2, h = 0, s = 0, d = mx - mn;
    if (d) { s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (gg - b) / d + (gg < b ? 6 : 0) : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4; h *= 60; }
    return [h, s * 100, l * 100];
  }
  var HEX = /^#[0-9a-f]{6}$/i;
  // o: {estilo, cor (hex|null), wh/ws (matiz e saturação 0..1 do wallpaper), dark, alpha}
  // cor escolhida > cor do wallpaper > cor própria do estilo
  function hueSat(o) {
    var d = STY[o.estilo] || STY.vidro;
    if (o.cor && HEX.test(o.cor)) { var x = toHsl(o.cor); return [x[0], Math.max(30, Math.min(100, x[1]))]; }
    if (o.wh != null) return [o.wh, Math.max(45, Math.min(90, (o.ws || .6) * 100))];
    return [d.h, d.s];
  }
  // cursores do mouse: setas, "mãozinha" (anel de clique) e I-beam desenhados em SVG para cada estilo, na cor escolhida
  var CUR_CACHE = {};
  function cursors(id, h, sa) {
    var key = id + '|' + h + '|' + sa; if (CUR_CACHE[key]) return CUR_CACHE[key];
    var A = 'M3 2 L3 23 L8.4 18.2 L12 27 L16 25.2 L12.4 16.8 L19.6 16.4 Z', hs = function (l) { return 'hsl(' + h + ',' + sa + '%,' + l + '%)'; };
    var c1 = hs(52), c2 = hs(34), c3 = hs(80);
    var T = { fill: c1, stroke: '#fff', sw: 1.6, shadow: 'rgba(0,0,0,.3)', ring: c1, text: c2, textOut: '#fff', defs: '', extra: '' };
    if (id === 'xp') T = { fill: '#fff', stroke: '#000', sw: 1.2, shadow: 'rgba(0,30,90,.35)', ring: '#2d5fd1', text: '#000', textOut: '#fff', defs: '', extra: '' };
    else if (id === 'w7' || id === 'aero' || id === 'aqua') T = { fill: 'url(#g)', stroke: '#fff', sw: 1.5, shadow: 'rgba(0,50,90,.4)', ring: c1, text: c2, textOut: '#fff', defs: '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c3 + '"/><stop offset=".5" stop-color="' + c1 + '"/><stop offset=".51" stop-color="' + c2 + '"/><stop offset="1" stop-color="' + c1 + '"/></linearGradient>', extra: '<path d="M4.6 5 L4.6 15 L13 11.4 Z" fill="#fff" opacity=".55"/>' };
    else if (id === 'jojo') T = { fill: '#ff4fa3', stroke: '#150a2c', sw: 2.6, shadow: '#150a2c', sh: 2, ring: '#ff9a1f', text: '#ff4fa3', textOut: '#150a2c', defs: '', extra: '<path d="M6.5 8 L6.5 16" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' };
    else if (id === 'pop') T = { fill: 'url(#g)', stroke: '#fff', sw: 2, outer: '#6b2fb3', shadow: 'rgba(60,20,110,.35)', ring: '#3ddc84', text: '#6b2fb3', textOut: '#fff', defs: '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff4d6d"/><stop offset=".3" stop-color="#ffd23f"/><stop offset=".55" stop-color="#3ddc84"/><stop offset=".8" stop-color="#3d8bff"/><stop offset="1" stop-color="#a259ff"/></linearGradient>', extra: '' };
    else if (id === 'cyber') T = { fill: '#12040a', stroke: '#00e5ff', sw: 1.5, shadow: '#ff2a45', sh: 1.8, ring: '#ff2a45', text: '#00e5ff', textOut: '#12040a', defs: '', extra: '' };
    else if ((id === 'cmin' || id === 'cmin2' || id === 'cmin3')) T = { fill: '#111', stroke: '#ff6f5e', sw: 1.4, shadow: 'rgba(0,0,0,.4)', ring: '#ff6f5e', text: '#ff6f5e', textOut: '#111', defs: '', extra: '' };
    else if (id === 'dark') T = { fill: '#0a1a2a', stroke: c3, sw: 1.5, shadow: hs(50), sh: 1.4, ring: c3, text: c3, textOut: '#0a1a2a', defs: '', extra: '' };
    else if (id === 'bocchi' || id === 'bocchil') T = { fill: c1, stroke: '#111', sw: 2, shadow: 'rgba(0,0,0,.25)', ring: c1, text: c1, textOut: '#111', defs: '', extra: '<path d="M25 5 L26.3 8.2 L29.5 9.5 L26.3 10.8 L25 14 L23.7 10.8 L20.5 9.5 L23.7 8.2 Z" fill="' + c1 + '" stroke="#111" stroke-width="1.2" stroke-linejoin="round"/>' };
    else if (id === 'papel') T = { fill: '#e9d6ab', stroke: '#5b3a1e', sw: 1.8, shadow: 'rgba(91,58,30,.35)', ring: '#b3402b', text: '#5b3a1e', textOut: '#f6ecd2', defs: '', extra: '<path d="M6 9 L6 15 M8 8 L8 12" stroke="#b3402b" stroke-width="1.3" stroke-linecap="round" opacity=".7"/>' };
    else if (id === 'dmc') T = { fill: '#8a0f1d', stroke: '#e8c9a0', sw: 1.2, shadow: 'rgba(0,0,0,.5)', ring: '#c0182c', text: '#c0182c', textOut: '#e8c9a0', defs: '', extra: '' };
    else if (id === 'mosaico') T = { fill: '#ff1a2e', stroke: '#2a1f1f', sw: 2, shadow: '#2a1f1f', sh: 1.6, ring: '#ffd21f', text: '#ff1a2e', textOut: '#fff', defs: '', extra: '' };
    else if (id === 'quadra') T = { fill: '#d6ff3a', stroke: '#000', sw: 2, shadow: '#fff', sh: 1.6, ring: '#d6ff3a', text: '#000', textOut: '#d6ff3a', defs: '', extra: '' };
    else if (id === 'tatami') T = { fill: c1, stroke: '#1a1a1a', sw: 2.2, shadow: '#1a1a1a', sh: 2, ring: '#ff3b3b', text: c1, textOut: '#1a1a1a', defs: '', extra: '' };
    else if (id === 'w7t') T = { fill: 'rgba(255,255,255,.55)', stroke: '#fff', sw: 1.5, shadow: 'rgba(0,50,90,.4)', ring: c1, text: c2, textOut: '#fff', defs: '', extra: '' };
    else if (id === 'garden') T = { fill: '#ff8cc4', stroke: '#fff', sw: 1.8, shadow: 'rgba(150,40,90,.4)', ring: '#ffd54a', text: '#b0306f', textOut: '#fff', defs: '', extra: '<circle cx="6.5" cy="10" r="1.6" fill="#ffd54a"/>' };
    else if (id === 'metal') T = { fill: '#0b2a2e', stroke: '#bff6f2', sw: 1.5, shadow: hs(40), sh: 1.4, ring: '#bff6f2', text: '#bff6f2', textOut: '#04191c', defs: '', extra: '' };
    else if (id === 'mononoke') T = { fill: '#ff1f2d', stroke: '#e3b13a', sw: 2, shadow: '#1b0f3d', sh: 1.8, ring: '#33d6e0', text: '#ff1f2d', textOut: '#1b0f3d', defs: '', extra: '' };
    else if (id === 'capri') T = { fill: '#06141a', stroke: '#27e3ff', sw: 1.6, shadow: '#ff2a52', sh: 1.6, ring: '#ff2a52', text: '#27e3ff', textOut: '#06141a', defs: '', extra: '' };
    else if (/^p5/.test(id)) { var pc = {p5:'#e60012',p5skull:'#ffd400',p5mona:'#2d6bff',p5panther:'#ff2f86',p5fox:'#1f46d6',p5queen:'#c9ced8',p5oracle:'#27d36f',p5noir:'#d9a521',p5crow:'#a50f22',p5violet:'#8a3fd1'}[id] || '#e60012'; T = { fill: pc, stroke: '#fff', sw: 1.8, shadow: '#000', sh: 2, ring: '#fff', text: pc, textOut: '#000', defs: '', extra: '' }; }
    else if (id === 'gameboy') T = { fill: '#8bac0f', stroke: '#0f380f', sw: 2, shadow: '#306230', sh: 1.6, ring: '#306230', text: '#0f380f', textOut: '#9bbc0f', defs: '', extra: '' };
    else if (id === 'vhs') T = { fill: '#fff', stroke: '#000', sw: 1.4, shadow: '#ff2d3d', sh: 1.4, ring: '#ff2d3d', text: '#fff', textOut: '#000', defs: '', extra: '' };
    else if (id === 'w11') T = { fill: '#fff', stroke: '#000', sw: 1.2, shadow: 'rgba(0,0,0,.3)', ring: c1, text: c2, textOut: '#fff', defs: '', extra: '' };
    else if (id === 'retrowave') T = { fill: '#ff2bd6', stroke: '#00e5ff', sw: 1.6, shadow: '#2a0a4a', sh: 1.6, ring: '#ffe14d', text: '#ff2bd6', textOut: '#00e5ff', defs: '', extra: '' };
    else if (id === 'miami') T = { fill: '#ff4fa3', stroke: '#2de2e6', sw: 1.8, shadow: '#3a0a6a', sh: 1.8, ring: '#ffe14d', text: '#ff4fa3', textOut: '#2de2e6', defs: '', extra: '' };
    else if (id === 'castelo') T = { fill: '#10235a', stroke: '#facc15', sw: 1.6, shadow: '#7a1818', sh: 1.6, ring: '#facc15', text: '#facc15', textOut: '#10235a', defs: '', extra: '<path d=\"M6.5 8 L6.5 16\" stroke=\"#facc15\" stroke-width=\"1.6\" stroke-linecap=\"round\"/>' };
    else if (id === 'metro') T = { fill: '#fff', stroke: c2, sw: 1, shadow: c1, sh: 1.8, ring: c1, text: c2, textOut: '#fff', defs: '', extra: '' };
    var sh = T.sh == null ? 1.4 : T.sh;
    function arrow(dx, dy, ring) {
      var tr = 'translate(' + dx + ' ' + dy + ')';
      var body = (T.outer ? '<path d="' + A + '" transform="' + tr + '" fill="none" stroke="' + T.outer + '" stroke-width="' + (T.sw + 2.2) + '" stroke-linejoin="round"/>' : '') +
        '<path d="' + A + '" transform="translate(' + (dx + sh) + ' ' + (dy + sh) + ')" fill="' + T.shadow + '"/>' +
        '<path d="' + A + '" transform="' + tr + '" fill="' + T.fill + '" stroke="' + T.stroke + '" stroke-width="' + T.sw + '" stroke-linejoin="round"/>' +
        (T.extra ? '<g transform="' + tr + '">' + T.extra + '</g>' : '');
      if (ring) body = '<circle cx="' + (3 + dx) + '" cy="' + (2 + dy) + '" r="6.3" fill="none" stroke="#fff" stroke-width="4"/><circle cx="' + (3 + dx) + '" cy="' + (2 + dy) + '" r="6.3" fill="none" stroke="' + T.ring + '" stroke-width="2.2"/>' + body;
      return body;
    }
    function svg(inner, n) { n = n || 32; return "<svg xmlns='http://www.w3.org/2000/svg' width='" + n + "' height='" + n + "' viewBox='0 0 " + n + ' ' + n + "'><defs>" + T.defs + '</defs>' + inner + '</svg>'; }
    function url(sv, x, y) { return 'url("data:image/svg+xml,' + encodeURIComponent(sv) + '") ' + x + ' ' + y + ', auto'; }
    var ib = function (w, c) { return '<path d="M10.5 4.5 H21.5 M16 4.5 V27.5 M10.5 27.5 H21.5" fill="none" stroke="' + c + '" stroke-width="' + w + '" stroke-linecap="round"/>'; };
    var out = {
      a: url(svg(arrow(0, 0, false)), 3, 2),
      p: url(svg(arrow(7, 7, true), 40), 10, 9),
      t: url(svg(ib(5, T.textOut) + ib(2.2, T.text)), 16, 16)
    };
    return (CUR_CACHE[key] = out);
  }
  function apply(el, o) {
    o = o || {};
    var id = STY[o.estilo] ? o.estilo : 'vidro', hs = hueSat({ estilo: id, cor: o.cor, wh: o.wh, ws: o.ws }), st = el.style;
    el.setAttribute('data-sty', (id === 'cmin2' || id === 'cmin3') ? 'cmin' : /^p5/.test(id) ? 'p5' : id);
    if (/^p5/.test(id)) el.setAttribute('data-pv', id === 'p5' ? 'joker' : id.slice(2)); else el.removeAttribute('data-pv');
    if (id === 'cmin2' || id === 'capri') el.setAttribute('data-eye', 'capri'); else if (id === 'cmin3') el.setAttribute('data-eye', 'dudu'); else el.removeAttribute('data-eye');
    st.setProperty('--h', Math.round(hs[0])); st.setProperty('--s', Math.round(hs[1]));
    st.setProperty('--dk', o.dark ? 1 : 0);
    if (o.cor2 && HEX.test(o.cor2)) st.setProperty('--ac2', o.cor2); else st.removeProperty('--ac2');
    if (+o.alpha > 0 && +o.alpha <= 1) st.setProperty('--au', +o.alpha); else st.removeProperty('--au');
    try { var cu = cursors(id, Math.round(hs[0]), Math.round(hs[1])); st.setProperty('--cur-a', cu.a); st.setProperty('--cur-p', cu.p); st.setProperty('--cur-t', cu.t); } catch (e) {}
  }
  g.ESTILOS = STY; g.estiloApply = apply; g.estiloCursores = cursors; g.estiloHsl = toHsl;
  // janelas de menu (Modos, atalho): recebem o tema do main pelo mesmo canal das notas; p.menus liga/desliga
  g.estiloJanela = function () {
    var root = document.documentElement;
    function off() { root.classList.remove('wsty'); root.removeAttribute('data-sty'); root.removeAttribute('data-eye'); ['--h', '--s', '--dk', '--au', '--ac2', '--cur-a', '--cur-p', '--cur-t'].forEach(function (k) { root.style.removeProperty(k); }); }
    function on(p) { if (!p || !p.menus) { off(); return; } apply(root, { estilo: p.estilo, cor: p.cor, cor2: p.cor2, wh: p.wh, ws: p.ws }); root.classList.add('wsty'); }
    if (window.api && window.api.onNoteTheme) window.api.onNoteTheme(on);
  };
  // economia: com a janela oculta (barra fechada) as animações CSS ficam em pausa
  function pz() { try { document.documentElement.classList.toggle('pz', document.hidden); } catch (e) {} }
  try { document.addEventListener('visibilitychange', pz); pz(); } catch (e) {}
})(window);
