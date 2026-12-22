'use strict';
/**
 * Cursores do Du-Du: os 17 do Windows em todos os estilos (cursores.zip + aplicar-cursores.ps1) e, dentro das
 * janelas, um cursor do estilo para cada ação (estilos.js → variáveis --cur-*).   node tests/cursores-tema.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };

const WIN = ['Arrow', 'Help', 'AppStarting', 'Wait', 'Crosshair', 'IBeam', 'NWPen', 'No', 'SizeNS', 'SizeWE', 'SizeNWSE', 'SizeNESW', 'SizeAll', 'UpArrow', 'Hand', 'Pin', 'Person'];

/* zip: lê só o diretório central (mesmo jeito do features/cursores.js) */
const zipPath = path.join(RAIZ, 'assets/cursores/cursores.zip');
const nomes = new Set();
try {
  const b = fs.readFileSync(zipPath);
  let i = b.length - 22; while (i >= 0 && b.readUInt32LE(i) !== 0x06054b50) i--;
  const n = b.readUInt16LE(i + 10); let p = b.readUInt32LE(i + 16);
  for (let k = 0; k < n; k++) { const ln = b.readUInt16LE(p + 28), le = b.readUInt16LE(p + 30), lc = b.readUInt16LE(p + 32); nomes.add(b.toString('utf8', p + 46, p + 46 + ln)); p += 46 + ln + le + lc; }
} catch (e) { checa('lê o cursores.zip', false, e.message); }
const estilos = [...new Set([...nomes].map((f) => f.split('/')[0]))];
const faltam = [];
for (const e of estilos) for (const c of WIN) if (!nomes.has(e + '/' + c + '.cur')) faltam.push(e + '/' + c);
checa(`cursores.zip: os 17 cursores do Windows em todos os ${estilos.length} estilos`, estilos.length >= 41 && !faltam.length, faltam.slice(0, 5).join(', '));
checa('ocupado e segundo plano animados (.ani) em todos', estilos.every((e) => nomes.has(e + '/Wait.ani') && nomes.has(e + '/AppStarting.ani')));

const ps1 = fs.readFileSync(path.join(RAIZ, 'assets/cursores/aplicar-cursores.ps1'), 'utf8');
const lista = (/\$nomes = @\(([^)]*)\)/.exec(ps1) || [])[1] || '';
checa('aplicar-cursores.ps1 troca os 17 (inclui Selecionar local e Selecionar pessoa)', WIN.every((c) => lista.includes('"' + c + '"')));

/* estilos.js (as duas cópias): cursores de dentro das janelas */
for (const rel of ['src/renderer/shared/estilos.js', 'src/renderer/estilos.js']) {
  const props = {};
  const el = { style: { setProperty: (k, v) => { props[k] = v; }, removeProperty: (k) => { delete props[k]; } }, setAttribute() {}, removeAttribute() {} };
  const win = { document: { documentElement: { classList: { toggle() {}, add() {}, remove() {} } }, addEventListener() {}, hidden: false } };
  win.window = win;
  try { vm.runInNewContext(fs.readFileSync(path.join(RAIZ, rel), 'utf8'), win); } catch (e) { checa(rel + ' carrega', false, e.message); continue; }
  const ids = Object.keys(win.ESTILOS);
  const ruins = [];
  for (const id of ids) {
    const t = win.estiloCursoresTema(id);
    if (!t || Object.keys(t).length < 29) { ruins.push(id + ' (sem tema)'); continue; }
    for (const [k, v] of Object.entries(t)) {
      const m = /^url\("data:image\/svg\+xml,([^"]+)"\) \d+ \d+, [a-z-]+$/.exec(v);
      if (!m) { ruins.push(id + ':' + k); continue; }
      const sv = decodeURIComponent(m[1]);
      if (/%[BTS]%/.test(sv) || !/^<svg [^>]*width="32"/.test(sv) || !sv.endsWith('</svg>')) ruins.push(id + ':' + k);
    }
  }
  checa(`${rel}: cada um dos ${ids.length} estilos tem os 29 cursores (os 17 + agarrar, lupa, copiar...)`, !ruins.length, ruins.slice(0, 5).join(', '));
  win.estiloApply(el, { estilo: 'aqua' });
  checa(`${rel}: aplicar o estilo põe --cur-grab, --cur-zoom-in, --cur-progress... na janela`, ['--cur-a', '--cur-p', '--cur-t', '--cur-grab', '--cur-grabbing', '--cur-zoom-in', '--cur-progress', '--cur-no', '--cur-pin'].every((k) => props[k]));
  win.estiloTiraCursores(el);
  checa(`${rel}: tirar o estilo limpa todos os --cur-*`, !Object.keys(props).some((k) => k.startsWith('--cur-')));
}
const bloco = (f) => { const s = fs.readFileSync(path.join(RAIZ, f), 'utf8'); return s.slice(s.indexOf('/* CURSORES-TEMA:INICIO'), s.indexOf('/* CURSORES-TEMA:FIM')); };
checa('as duas cópias do estilos.js têm os mesmos modelos', bloco('src/renderer/shared/estilos.js') === bloco('src/renderer/estilos.js'));

/* nenhuma folha de estilo ficou com cursor fixo (sem o do estilo) */
const fixos = [];
(function anda(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) { anda(p); continue; }
    if (!/\.(html|css)$/.test(f.name)) continue;
    const s = fs.readFileSync(p, 'utf8');
    const r = /cursor\s*:\s*(pointer|default|text|grab|grabbing|zoom-in|zoom-out|[a-z]*-resize|move|wait|progress|not-allowed|help|crosshair|copy|alias|no-drop|cell|context-menu)(?![\w-])/g;
    let m; while ((m = r.exec(s))) fixos.push(path.relative(RAIZ, p) + ': ' + m[0]);
  }
})(path.join(RAIZ, 'src/renderer'));
checa('nas janelas, todo cursor usa o do estilo (cursor:var(--cur-...))', !fixos.length, fixos.slice(0, 4).join(' | '));

console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
