'use strict';
/**
 * Fase E (redesenho janela por janela): Configurações, boas-vindas, Lembretes, Mixer e Diário na mesma estrutura —
 * título e busca em cima, conteúdo, ações embaixo; o básico à mostra e o avançado recolhido; ícones de linha.
 *   node tests/faseE-janelas.js
 */
const fs = require('fs');
const path = require('path');
const R = (f) => fs.readFileSync(path.join(path.resolve(__dirname, '..'), f), 'utf8');
let ok = 0, falhas = 0;
const checa = (nome, c) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome); } };
const cfg = R('src/renderer/config.html');
checa('Configurações: cabeçalho fixo com busca (Ctrl+F, Esc limpa) que acha em todos os grupos', /<header id="topo">/.test(cfg) && /id="q" type="search"/.test(cfg) && /function busca\(q\)/.test(cfg) && /e\.ctrlKey&&\(e\.key==="f"/.test(cfg) && /e\.key==="Escape"&&Q\.value/.test(cfg));
checa('Configurações: "Mais usados" à mostra e avançadas recolhidas em cada grupo (lembra o que abriu)', /var RAP=\[/.test(cfg) && /var ADV=\{mlCache:1,modo100:1/.test(cfg) && /cfg\.avancadas/.test(cfg) && /Mostrar avançadas \("\+nAdv\+"\)/.test(cfg));
checa('Configurações: ícones de linha na cor do texto (no lugar dos emojis) e rodapé com backup e reiniciar', /var ICO=\{/.test(cfg) && !/\["🎨","Aparência"/.test(cfg) && /<footer id="pe">/.test(cfg) && /data-pe="reiniciar"/.test(cfg));
const obH = R('src/renderer/onboarding/index.html'), obJ = R('src/renderer/onboarding/renderer.js'), obC = R('src/renderer/onboarding/styles.css');
checa('Boas-vindas: barrinha de progresso, Enter avança e foco no primeiro campo', /id="prog"/.test(obH) && /function progresso\(id\)/.test(obJ) && /e\.key !== 'Enter'/.test(obJ));
checa('Boas-vindas: o passo final cabe na janela (atalho Ctrl+Alt+L, o que experimentar, beta recolhido) e rola se crescer', /<kbd>Ctrl<\/kbd>/.test(obH) && /<details class="beta">/.test(obH) && !/style="margin-top: 2rem/.test(obH) && /overflow-y: auto/.test(obC));
const nt = R('src/renderer/notes.html');
checa('Lembretes: ícones de linha no cabeçalho e campo rápido no rodapé (escreve do seu jeito + Enter)', /id="pin"[^>]*><svg/.test(nt) && /id="qai"/.test(nt) && /async function criaDoTexto\(campo\)/.test(nt) && /#f\.open~#qa,#sp\.open~#qa\{display:none\}/.test(nt));
const mx = R('src/renderer/mixer.html');
checa('Mixer: ícones de linha, busca com muitos sons e glitches recolhidos', /var PLAY='<svg/.test(mx) && /id="filtro"/.test(mx) && /<details class="mestre" id="gl"/.test(mx) && /\[hidden\]\{display:none!important\}/.test(mx));
checa('Diário: lupa em linha (sem emoji)', !/<span aria-hidden="true">🔍<\/span>/.test(R('src/renderer/diario.html')));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
