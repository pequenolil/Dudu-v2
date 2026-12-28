'use strict';
/**
 * Mural › módulos (28/12): desenho à mão, vídeo/áudio, comentários, minimapa, páginas, tabelas, exportar PNG/PDF.
 *   node tests/mural-extras.js
 */
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = path.join(__dirname, '..', 'src');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) ok++; else { ruim++; console.log('FALHA', n, d || ''); } };
const html = fs.readFileSync(path.join(R, 'renderer/mural.html'), 'utf8');
const MODS = ['extras', 'desenho', 'midia', 'comentarios', 'minimapa', 'pagina', 'tabela', 'exportar'];
checa('mural.html carrega os módulos depois do script dele', MODS.every((m) => html.indexOf('src="mural/' + m + '.js"') > html.indexOf('window.MuralAPI = {')));
for (const m of MODS) { let e = null; try { new vm.Script(fs.readFileSync(path.join(R, 'renderer/mural', m + '.js'), 'utf8')); } catch (x) { e = x.message; } checa('mural/' + m + '.js: JavaScript válido', !e, e); }
checa('mural só chama os módulos se existirem (tirar não quebra)', /if \(window\.MuralExtras\) MuralExtras\.decora/.test(html) && /window\.MuralTipos && MuralTipos\[c\.tipo\]/.test(html));
/* página: o texto vira HTML só pelas regras dela — nada de HTML de verdade passa */
const stub = { addEventListener() {}, createElement: () => ({ style: {}, appendChild() {} }), head: { appendChild() {} }, getElementById: () => null };
const ctx = { window: {}, document: stub, console, setTimeout, localStorage: { getItem: () => null, setItem() {} }, requestAnimationFrame: () => 0, innerWidth: 1000, innerHeight: 800 };
ctx.window = ctx; ctx.window.addEventListener = () => {}; vm.createContext(ctx);
for (const m of ['extras', 'pagina', 'tabela', 'midia']) vm.runInContext(fs.readFileSync(path.join(R, 'renderer/mural', m + '.js'), 'utf8'), ctx);
const h = ctx.__muralPagina.html('# Oi\n<img src=x onerror=alert(1)>\n- item **forte**\n[x] feito');
checa('página: título, lista, negrito e tarefa', /<h2>Oi<\/h2>/.test(h) && /<li>item <b>forte<\/b><\/li>/.test(h) && /checked/.test(h));
checa('página: HTML de fora não passa', !/<img/.test(h) && /&lt;img/.test(h));
const c = { cols: [{ id: 'a', tipo: 'numero' }], linhas: [{ v: { a: 3 } }, { v: { a: 10 } }, { v: { a: 1 } }], ord: { col: 'a', dir: -1 } };
checa('tabela: ordena número do maior para o menor', ctx.__muralTabela.ordem(c).map((r) => r.v.a).join() === '10,3,1');
checa('vídeo: acha o id do YouTube', ctx.__muralMidia.ytId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3') === 'dQw4w9WgXcQ' && ctx.__muralMidia.ytId('https://youtu.be/dQw4w9WgXcQ') === 'dQw4w9WgXcQ' && !ctx.__muralMidia.ytId('https://x.com/a'));
const tipo = ctx.MuralExtras.tipoDoArquivo({ nome: 'cena.MP4' }) === 'midia' && ctx.MuralExtras.tipoDoArquivo({ nome: 'musica.mp3' }) === 'midia' && ctx.MuralExtras.tipoDoArquivo({ nome: 'doc.pdf' }) === '';
checa('vídeo e som soltos viram player; o resto continua arquivo', tipo);
/* PDF de uma página */
const pdf = require(path.join(R, 'main/features/mural-pdf.js')).jpegParaPdf(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 800, 600);
const t = pdf.toString('latin1');
checa('PDF: cabeçalho, página do tamanho da imagem e xref no lugar', t.startsWith('%PDF-1.4') && /\/MediaBox \[0 0 600 450\]/.test(t) && t.indexOf('xref') === +t.match(/startxref\n(\d+)/)[1]);
const ipc = fs.readFileSync(path.join(R, 'main/ipc/janelas-v1.js'), 'utf8'), pre = fs.readFileSync(path.join(R, 'preload/preload.js'), 'utf8');
checa('exportar aceita PDF (IPC e preload)', /o\.fmt === 'pdf'/.test(ipc) && /exportar: \(nome, o\) => ipcRenderer\.invoke\('mural:exportar', nome, o\)/.test(pre));
checa('jeito PureRef: rodinha aproxima, Alt/meio arrastam a tela, direito arrasta a janela, Z + arrastar, botão 🖱️', /var NAV_PR = true/.test(html) && /NAV_PR && !ev\.shiftKey/.test(html) && /dirDown\.pegou = true; movendoJanela = true/.test(html) && /tipo: "zoomz"/.test(html) && /id="zNav"/.test(html));
const ex = fs.readFileSync(path.join(R, 'renderer/mural/extras.js'), 'utf8');
checa('barra da esquerda sem rolagem: Mapa, Página e Tabela no ⋯ Mais', /if \(!b\.mais\)/.test(ex) && ['minimapa', 'pagina', 'tabela'].every((m) => /mais: true/.test(fs.readFileSync(path.join(R, 'renderer/mural', m + '.js'), 'utf8'))));
console.log(ok + ' ok, ' + ruim + ' falha(s)');
process.exit(ruim ? 1 : 0);
