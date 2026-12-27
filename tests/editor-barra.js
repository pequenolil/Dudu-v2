'use strict';
/**
 * Editor da barra (27/12): trocas por cima do estilo base (cantos, borda, sombra, fonte), meus estilos, exportar/importar,
 * prévia sem gravar.   node tests/editor-barra.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { falhas++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const cfg = { 'appearance.style': 'xp' }, st = { barEstilo: 'xp' };
const orig = Module._load;
Module._load = function (req, parent, ...r) {
  if (/config-store$/.test(req)) return { get: (k, d) => (k in cfg ? JSON.parse(JSON.stringify(cfg[k])) : d), set: (k, v) => { cfg[k] = v == null ? v : JSON.parse(JSON.stringify(v)); } };
  if (/state-store$/.test(req)) return { get: (k, d) => (k in st ? st[k] : d), set: (k, v) => { st[k] = v; } };
  if (/bar-look$/.test(req)) return { buildLook: () => ({ estilo: st.barEstilo, voz: {}, gv: {} }) };
  return orig.call(this, req, parent, ...r);
};
const E = require(path.join(RAIZ, 'src/main/features/editor-barra.js'));
let a = E.aplicar({ estilo: 'metro', cor: '#ff0000', dark: true, alpha: 0.3, extra: { rad: '0px', sombra: 'none', fonte: 'Georgia, serif' } });
checa('aplicar grava estilo base + trocas', st.barEstilo === 'metro' && cfg['appearance.cor'] === '#ff0000' && cfg['appearance.dark'] === true && cfg['appearance.extra'].rad === '0px' && a.extra.fonte === 'Georgia, serif');
a = E.aplicar({ estilo: 'metro', extra: { rad: 'x; background:url(evil)', borda: '<b>' } });
checa('valor estranho não entra (sem ; { } < >)', a.extra === null && cfg['appearance.extra'] === null);
checa('estilo com nome estranho é ignorado', E._limpaLook({ estilo: '../x' }).estilo === undefined);
const p = E.payload({ estilo: 'w7', extra: { rad: '22px' } });
checa('prévia: monta o visual sem gravar', p.estilo === 'w7' && p.extra.rad === '22px' && st.barEstilo === 'metro');
E.aplicar({ estilo: 'dark', extra: { borda: '3px solid red' } });
let s = E.salvarComo('Jogo');
E.aplicar({ estilo: 'papel' });
E.salvarComo('Trabalho');
checa('meus estilos: salva vários', E.meus().map((x) => x.nome).join(',') === 'Jogo,Trabalho');
const u = E.usar('jogo');
checa('usar um estilo salvo', u.ok && st.barEstilo === 'dark' && cfg['appearance.extra'].borda === '3px solid red');
const txt = E.exportarTexto('Jogo', E.atual());
E.apagar('Jogo');
checa('apagar', E.meus().length === 1);
const im = E.importarTexto(txt);
checa('exportar → importar volta igual', im.ok && E.meus().some((x) => x.nome === 'Jogo' && x.look.extra.borda === '3px solid red'));
checa('importar arquivo que não é estilo recusa', !E.importarTexto('{"a":1}').ok && !E.importarTexto('lixo').ok);
const leia = (f) => fs.readFileSync(path.join(RAIZ, f), 'utf8');
for (const f of ['src/renderer/estilos.js', 'src/renderer/shared/estilos.js']) checa('apply aplica as trocas (' + f + ')', /var ex = o\.extra/.test(leia(f)) && /'--rad', borda: '--pbd', sombra: '--psh', fonte: '--fonte'/.test(leia(f)));
checa('a fonte escolhida vale nas duas cópias do CSS', ['src/renderer/estilos.css', 'src/renderer/shared/estilos.css'].every((f) => /html\[data-fonte\] \.pill/.test(leia(f))));
checa('o visual da barra leva as trocas (bar-look, index, aplicar)', /extra: config\.get\('appearance\.extra', null\)/.test(leia('src/main/utils/bar-look.js')) && /extra:\s+config\.get\('appearance\.extra', null\)/.test(leia('src/main/index.js')) && /extra: config\.get\('appearance\.extra', null\), gv/.test(leia('src/main/ipc/janelas-v1.js')));
checa('janela, botão na Aparência e comando na barra', /function openEditorBarra\(\)/.test(leia('src/main/windows.js')) && /abreEditor/.test(leia('src/renderer/aparencia.html')) && /editor da barra/.test(leia('src/main/ipc/barra.js')));
const ed = leia('src/renderer/editor-barra.html');
checa('editor no jeito de editor de avatar: prévia grande + partes em cartões com prévia', /id="grande"/.test(ed) && /var PARTES = \[/.test(ed) && /function barra\(texto\)/.test(ed) && !/estiloJanela\(\)/.test(ed));
const gr = leia('src/renderer/guarda-roupa.html');
let sint = true; try { new Function((gr.match(/<script>([\s\S]*?)<\/script>/) || [])[1]); new Function((ed.match(/<script>([\s\S]*?)<\/script>/) || [])[1]); } catch (e) { sint = false; }
checa('guarda-roupa do Du-Du 3D: Du-Du de verdade, roupas, expressões, tamanho e lado', sint && /Dudu3D\.criar/.test(gr) && /G\.vestir\(r\.id\)/.test(gr) && /function vestir\(r, windows\)/.test(leia('src/main/features/companion.js')) && /function openGuardaRoupa\(\)/.test(leia('src/main/windows.js')) && /windows\.openGuardaRoupa\(\)/.test(leia('src/main/ipc/barra.js')));
const win = leia('src/main/windows.js');
checa('engrenagem solta ao lado da barra; Configurações e Tarefas fora da roda', /function _mostraEng\(\)/.test(win) && /engrenagem\.html/.test(win) && !/RODA_PADRAO = \[[^\]]*'config'/.test(win) && !/RODA_PADRAO = \[[^\]]*'tarefas'/.test(win) && /roda\.semConfig/.test(win) && /dockAbrir\('config'\)/.test(leia('src/renderer/dock/engrenagem.html')));
console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
