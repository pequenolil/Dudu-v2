'use strict';
/* Lições passo a passo (renderer/aprender.html): todas têm passos com título e texto, "Tentar" põe o comando na barra. */
const path = require('path');
const fs = require('fs');
const RAIZ = path.join(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, extra) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (extra ? ' — ' + extra : '')); } };
const html = fs.readFileSync(path.join(RAIZ, 'src/renderer/aprender.html'), 'utf8');
const m = /var LICOES = (\[[\s\S]*?\n\]);/.exec(html);
let L = null; try { L = new Function('return ' + m[1])(); } catch (e) { L = null; }
checa('as lições carregam', Array.isArray(L) && L.length >= 5);
checa('cada lição tem id, nome e passos com título e texto', L && L.every((l) => l.id && l.nome && l.passos.length >= 2 && l.passos.every((p) => p.t && p.p)));
const reg = fs.readFileSync(path.join(RAIZ, 'src/main/ipc-registry.js'), 'utf8') + fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8');
checa('"Tentar" põe o comando na barra; "aprender X" abre na lição', /a\.startsWith\('tentar:'\)/.test(reg) && /windows\.preencherBarra/.test(reg) && /windows\.openAprender\(L\)/.test(reg));
const ids = L ? L.map((l) => l.id) : [];
const mapa = /const L = (\{[^}]+\})/.exec(reg);
let destinos = []; try { destinos = Object.values(new Function('return ' + mapa[1])()); } catch (_) {}
checa('todo "aprender <assunto>" aponta para uma lição que existe', destinos.length && destinos.every((d) => ids.includes(d)), JSON.stringify(destinos));
const win = fs.readFileSync(path.join(RAIZ, 'src/main/windows.js'), 'utf8');
checa('janela das lições e o preencher da barra existem', /function openAprender\(licao\)/.test(win) && /function preencherBarra\(texto\)/.test(win) && /cmd:preencher/.test(win));
const rd = fs.readFileSync(path.join(RAIZ, 'src/renderer/command/renderer.js'), 'utf8');
checa('barra: recebe o comando da lição e mostra dicas nas primeiras listas', /onCmdPreencher/.test(rd) && /function _dicaDaVez/.test(rd));
const cfgHtml = fs.readFileSync(path.join(RAIZ, 'src/renderer/config.html'), 'utf8');   // na tela principal das Configurações (não na de chaves)
const botoes = [...cfgHtml.matchAll(/data-aprender="([^"]*)"/g)].map((x) => x[1]);
checa('Configurações: botões das lições no topo (fora da janela de chaves) (cada um aponta para uma lição que existe) e o guia rápido', botoes.length >= 5 && botoes.every((b) => !b || ids.includes(b)) && /data-guia/.test(cfgHtml) && !/data-aprender/.test(fs.readFileSync(path.join(RAIZ, 'src/renderer/settings/index.html'), 'utf8')) && /tutorial: {2}\(\) => windows\.openTutorial\(\)/.test(reg), JSON.stringify(botoes));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
