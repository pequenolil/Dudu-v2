// Dicas de animação do Eizou (28/12): cada dica tem texto próprio, livro e página válidos, e os gatilhos apontam para dicas que existem.
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'bancada', 'dicas.js'), 'utf8');
const ok = (c, m) => { if (!c) { console.error('FALHOU: ' + m); process.exit(1); } console.log('ok - ' + m); };
const el = () => ({ style: {}, appendChild() {}, addEventListener() {}, set textContent(v) {}, set innerHTML(v) {} });
const ctx = { window: {}, localStorage: { getItem: () => null, setItem() {} }, document: { createElement: el, head: { appendChild() {} }, addEventListener() {}, body: { appendChild() {} } }, setTimeout };
ctx.window.addEventListener = () => {};
vm.createContext(ctx); vm.runInContext(src.replace(/window\./g, 'window.'), ctx);
const E = ctx.window.EizouDicas;
ok(E && E.TIPS.length >= 30, 'tem ' + (E && E.TIPS.length) + ' dicas');
const ids = new Set(); let tudo = true;
for (const t of E.TIPS) { if (ids.has(t.id)) tudo = false; ids.add(t.id); if (!E.LIVROS[t.livro] || !(t.pdf > 0) || t.txt.length < 60 || t.txt.length > 420) { tudo = false; console.error(t.id); } }
ok(tudo, 'ids únicos, livro conhecido, página e texto curto');
ok(E.TIPS.every(t => t.pdf <= (t.livro === 'ask' ? 346 : 548)), 'páginas dentro do PDF');
const g = src.match(/var GATILHO = (\{[\s\S]*?\});/)[1];
const G = vm.runInNewContext('(' + g + ')');
ok(Object.values(G).flat().every(i => ids.has(i)), 'gatilhos apontam para dicas que existem');
ok(!/[A-Z]{3,} [A-Z]{3,} [A-Z]{3,}/.test(E.TIPS.map(t => t.txt).join(' ')), 'nenhum trecho em caixa alta copiado do livro');
