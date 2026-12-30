/* Estilo da barra do Lembretes aplicado ao Leitor. Lê o estilo escolhido (arquivo compartilhado) e pinta o app. */
(function () {
  var STY = { w7: [208, 72], aero: [195, 80], oasis: [200, 82], prata: [214, 18], aqua: [200, 90], eco: [125, 55], dark: [95, 90], technozen: [170, 40], metro: [205, 85], lamina: [100, 80], asfalto: [212, 20], dorfic: [24, 92], aurora: [160, 85], cyber: [355, 90], cmin: [6, 85], papel: [40, 75], bocchi: [330, 80], bocchil: [330, 80], tatami: [72, 92], mosaico: [355, 100], quadra: [100, 88], dmc: [355, 78], xp: [218, 100], jojo: [205, 85], pop: [120, 70], vidro: [210, 25], liquido: [215, 30], w7t: [208, 72], garden: [335, 75], metal: [185, 80], mononoke: [300, 90], miami: [330, 100], p5: [355, 100], p5skull: [50, 100], p5mona: [220, 100], p5panther: [335, 100], p5fox: [230, 85], p5queen: [0, 5], p5oracle: [140, 70], p5noir: [42, 85], p5crow: [350, 80], p5violet: [285, 65], capri: [190, 90], cmin2: [6, 85] };
  var RAD = { autom: 0, w7: 8, aero: 12, oasis: 18, prata: 9, aqua: 14, eco: 12, dark: 10, technozen: 14, metro: 0, lamina: 6, asfalto: 2, dorfic: 12, aurora: 14, cyber: 0, cmin: 2, papel: 4, bocchi: 2, bocchil: 2, tatami: 12, mosaico: 8, quadra: 0, dmc: 0, xp: 3, jojo: 6, pop: 16, vidro: 14, liquido: 18, w7t: 8, garden: 16, metal: 6, mononoke: 4, miami: 6, p5: 0, p5skull: 0, p5mona: 0, p5panther: 0, p5fox: 0, p5queen: 0, p5oracle: 0, p5noir: 0, p5crow: 0, p5violet: 0, capri: 0, cmin2: 2 };
  var HEX = /^#[0-9a-f]{6}$/i, root = document.documentElement, cur = null, on = true;
  try { on = localStorage.getItem('mg:du') !== '0'; } catch (e) {}
  function toHsl(hex) {
    var r = parseInt(hex.substr(1, 2), 16) / 255, g = parseInt(hex.substr(3, 2), 16) / 255, b = parseInt(hex.substr(5, 2), 16) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, h = 0, s = 0, d = mx - mn;
    if (d) { s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
    return [h, s * 100, l * 100];
  }
  function lum(h, s, l) { s /= 100; l /= 100; var a = s * Math.min(l, 1 - l), f = function (n) { var k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return .2126 * f(0) + .7152 * f(8) + .0722 * f(4); }
  function hueSat(p) {
    var d = STY[p.estilo] || STY.vidro;
    if (p.cor && HEX.test(p.cor)) { var x = toHsl(p.cor); return [x[0], Math.max(30, Math.min(100, x[1]))]; }
    if (p.wh != null) return [p.wh, Math.max(45, Math.min(90, (p.ws || .6) * 100))];
    return d;
  }
  function isDark() { return root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches; }
  function pal(id, H, S) {
    H = Math.round(H); S = Math.round(S);
    var h = function (l, s) { return 'hsl(' + H + ' ' + (s == null ? S : s) + '% ' + l + '%)'; };
    var dk = isDark(), o, al = 56, escolheu = !!root.dataset.theme;
    if (dk) o = { bg: h(9, 26), bar: h(13, 28), ink: h(94, 15), mute: h(65, 10), line: h(26, 22), stage: h(5, 30), cs: 'dark' };
    else o = { bg: h(93, 30), bar: h(97, 38), ink: h(14, 30), mute: h(42, 12), line: h(78, 28), stage: h(84, 24), cs: 'light' };
    o.rad = RAD[id] == null ? 10 : RAD[id]; o.bw = 1; o.font = '"Zen Maru Gothic"'; o.tt = 'none'; o.sh = '0 8px 20px rgba(0,0,0,.3)'; o.glow = 'none'; o.hs = null;
    if (!dk) al = 46;
    var acc = { h: H, s: Math.max(S, 40), l: al };
    switch (id) {
      case 'w7': case 'aero': case 'aqua': o.hs = 1; break;
      case 'dark': o = Object.assign(o, { bg: h(7, 40), bar: h(11, 45), ink: '#e8f1ff', mute: '#8da3c4', line: h(40, 60), stage: h(4, 40), cs: 'dark', glow: '0 0 10px ' + h(55, 95).replace(')', ' / .45)') }); acc.l = 58; break;
      case 'cyber': o = Object.assign(o, { bg: '#0b0508', bar: '#14070c', ink: '#ffe9ea', mute: '#d98a90', line: 'hsl(' + H + ' 90% 42%)', stage: '#050204', cs: 'dark', font: '"Bahnschrift","Segoe UI"', tt: 'uppercase', glow: '0 0 10px hsl(' + H + ' 90% 50% / .4)' }); acc.l = 55; break;
      case 'autom': o = Object.assign(o, { bg: '#d6d0b8', bar: '#cbc5ac', ink: '#4a473f', mute: '#7d796c', line: '#9b9684', stage: '#bfb9a1', cs: 'light', font: '"Segoe UI","Yu Gothic UI"' }); acc.l = 30; break;
      case 'cmin': o = Object.assign(o, { bg: '#0a0a0b', bar: '#111112', ink: '#f4f4ee', mute: '#8a8a86', line: '#2c2c2e', stage: '#050505', cs: 'dark', tt: 'uppercase' }); acc.l = 62; break;
      case 'dmc': o = Object.assign(o, { bg: '#120406', bar: '#1c070b', ink: '#e8c9a0', mute: '#a38368', line: '#5a1018', stage: '#090203', cs: 'dark', font: 'Georgia,"Times New Roman"' }); acc.l = 45; break;
      case 'mosaico': o = Object.assign(o, { bg: '#f4f3f1', bar: 'hsl(' + H + ' 100% 55%)', ink: '#2a1f1f', mute: '#7a6e6e', line: '#2a1f1f', stage: '#e9e5e1', cs: 'light', bw: 2, sh: '3px 3px 0 #2a1f1f' }); acc = { h: H, s: 100, l: 55 }; break;
      case 'p5': case 'p5skull': case 'p5mona': case 'p5panther': case 'p5fox': case 'p5queen': case 'p5oracle': case 'p5noir': case 'p5crow': case 'p5violet': { var PC = {p5:'#e60012',p5skull:'#ffd400',p5mona:'#2d6bff',p5panther:'#ff2f86',p5fox:'#1f46d6',p5queen:'#c9ced8',p5oracle:'#27d36f',p5noir:'#d9a521',p5crow:'#a50f22',p5violet:'#8a3fd1'}[id] || '#e60012'; o = Object.assign(o, { bg: '#0a0a0a', bar: '#0d0d0d', ink: '#fff', mute: '#c9c9c9', line: PC, stage: '#000', cs: 'dark', bw: 2, sh: '4px 4px 0 ' + PC }); acc = { h: STY[id][0], s: Math.max(55, STY[id][1]), l: 50 }; break; }
      case 'quadra': o = Object.assign(o, { bg: '#000', bar: '#0b0b0b', ink: '#fff', mute: '#b5b5b5', line: '#fff', stage: '#000', cs: 'dark', bw: 2, sh: '4px 4px 0 #d6ff3a' }); acc = { h: 72, s: 100, l: 61 }; break;
      case 'bocchi': o = Object.assign(o, { bg: 'hsl(' + H + ' 30% 6%)', bar: 'hsl(' + H + ' 30% 9%)', ink: 'hsl(' + H + ' 25% 92%)', mute: 'hsl(' + H + ' 14% 58%)', line: 'hsl(' + H + ' 20% 20%)', stage: 'hsl(' + H + ' 30% 4%)', cs: 'dark', bw: 2 }); acc.l = 54; break;
      case 'bocchil': o = Object.assign(o, { bg: 'hsl(' + H + ' 25% 94%)', bar: 'hsl(' + H + ' 25% 98%)', ink: 'hsl(' + H + ' 30% 8%)', mute: 'hsl(' + H + ' 12% 42%)', line: 'hsl(' + H + ' 30% 12%)', stage: 'hsl(' + H + ' 22% 85%)', cs: 'light', bw: 2 }); acc.l = 46; break;
      case 'papel': o = Object.assign(o, { bg: '#efe3c8', bar: '#f6ecd2', ink: 'hsl(30 30% 17%)', mute: 'hsl(30 18% 46%)', line: 'hsl(30 30% 62%)', stage: '#e2d3b0', cs: 'light', font: '"Yu Mincho","Hiragino Mincho ProN",Georgia,serif' }); acc = { h: 5, s: 52, l: 48 }; break;
      case 'tatami': o = Object.assign(o, { bg: 'hsl(' + H + ' 92% 90%)', bar: '#fffdf2', ink: '#1a1a1a', mute: '#555', line: '#1a1a1a', stage: 'hsl(' + H + ' 80% 82%)', cs: 'light', bw: 2, sh: '4px 4px 0 #1a1a1a' }); acc = { h: (H + 250) % 360, s: 100, l: 58 }; break;
      case 'jojo': o = Object.assign(o, { bg: 'hsl(232 70% 20%)', bar: 'hsl(232 75% 28%)', ink: '#fff', mute: '#c8c4ff', line: '#150a2c', stage: 'hsl(232 70% 12%)', cs: 'dark', bw: 3, sh: '5px 5px 0 #150a2c' }); acc = { h: 328, s: 100, l: 65 }; break;
      case 'pop': o = Object.assign(o, { bg: 'hsl(' + H + ' 70% 92%)', bar: '#fff', ink: '#3a1470', mute: '#7a55b0', line: '#6b2fb3', stage: 'hsl(' + H + ' 60% 84%)', cs: 'light', bw: 2, sh: '4px 4px 0 #6b2fb3' }); acc.l = 45; break;
      case 'xp': o = Object.assign(o, { bg: '#ece9d8', bar: '#ece9d8', ink: '#000', mute: '#555', line: '#7a96df', stage: '#d4d0c8', cs: 'light', font: 'Tahoma,"Segoe UI",Verdana' }); acc = { h: 218, s: 70, l: 46 }; break;
      case 'metro': o.bw = 1; break;
    }
    /* Botão "Tema" (claro/escuro): vários estilos da barra têm cores fixas (p5, cyber, xp, papel…). Se a pessoa
     * escolheu o contrário do estilo, usa as cores claras/escuras na cor do estilo (antes o botão não mudava nada). */
    if (escolheu && o.cs !== (dk ? 'dark' : 'light')) {
      var keep = { rad: o.rad, bw: o.bw, font: o.font, tt: o.tt };
      o = dk ? { bg: h(9, 26), bar: h(13, 28), ink: h(94, 15), mute: h(65, 10), line: h(26, 22), stage: h(5, 30), cs: 'dark' }
             : { bg: h(93, 30), bar: h(97, 38), ink: h(14, 30), mute: h(42, 12), line: h(78, 28), stage: h(84, 24), cs: 'light' };
      o = Object.assign(o, keep, { sh: '0 8px 20px rgba(0,0,0,.3)', glow: 'none', hs: null });
      acc.l = dk ? 58 : 46;
    }
    o.acc = 'hsl(' + acc.h + ' ' + acc.s + '% ' + acc.l + '%)'; o.onacc = lum(acc.h, acc.s, acc.l) > .5 ? '#111' : '#fff';
    return o;
  }
  var st = document.createElement('style'); st.id = 'du-tema'; document.head.appendChild(st);
  var SEL = 'html[data-du]:not(#du)';
  function paint() {
    if (!on || !cur) { root.removeAttribute('data-du'); st.textContent = ''; return; }
    var id = STY[cur.estilo] ? cur.estilo : 'vidro', hs = hueSat(cur), o = pal(id, hs[0], hs[1]);
    root.setAttribute('data-du', id);
    var A = SEL + ' ';
    st.textContent = SEL + '{--bg:' + o.bg + ';--bar:' + o.bar + ';--ink:' + o.ink + ';--mute:' + o.mute + ';--line:' + o.line + ';--stage:' + o.stage + ';--acc:' + o.acc + ';--on-acc:' + o.onacc + ';--rad:' + o.rad + 'px;--bw:' + o.bw + 'px;--tt:' + o.tt + ';--dsh:' + o.sh + ';--glow:' + o.glow + ';--font:' + o.font + ';color-scheme:' + o.cs + '}' +
      A + 'body{font-family:var(--font),"Zen Maru Gothic",system-ui,sans-serif}' +
      A + 'button,' + A + '.btn,' + A + '#q,' + A + '#cats select{border-radius:var(--rad);border-width:var(--bw)}' +
      A + 'header,' + A + 'footer{box-shadow:var(--glow);border-width:0 0 var(--bw) 0;border-style:solid}' + A + 'footer{border-width:var(--bw) 0 0 0}' +
      A + 'header h1{text-transform:var(--tt);letter-spacing:.04em}' +
      A + '.cv,' + A + '.th canvas,' + A + '#bgp{border-radius:var(--rad);border-width:var(--bw)}' +
      A + '.open:hover .cv,' + A + '.open:focus-visible .cv{box-shadow:var(--dsh)}' +
      A + '#bgp{box-shadow:var(--dsh)}' +
      (o.hs ? A + 'header,' + A + 'footer{background:linear-gradient(180deg,color-mix(in srgb,#fff 45%,var(--bar)),var(--bar))}' : '') +
      A + 'body.tint header,' + A + 'body.tint footer{background:color-mix(in srgb,var(--bar) 88%,var(--acc))}';
  }
  function set(p) { cur = p && typeof p === 'object' ? p : null; paint(); }
  try { new MutationObserver(paint).observe(root, { attributes: true, attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', paint); } catch (e) {}
  var cb = document.getElementById('duon');
  if (cb) { cb.checked = on; cb.addEventListener('change', function () { on = cb.checked; try { localStorage.setItem('mg:du', on ? '1' : '0'); } catch (e) {} paint(); }); }
  if (window.leitorApi && leitorApi.tema) { leitorApi.tema().then(set).catch(function () {}); leitorApi.onTema(set); }
  window.DuTema = { set: set };
})();
