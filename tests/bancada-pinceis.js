'use strict';
/**
 * Bancada, 27/12: motor de pincéis (carimbos numa curva, sub-ferramentas), importar pincéis do Clip Studio (.sut, lidos
 * por um leitor de SQLite próprio), menu Editar no jeito do Clip Studio e linha do tempo por camada.
 *   node tests/bancada-pinceis.js
 */
const fs = require('fs');
const path = require('path');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome); } };
const ler = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');

/* leitor de SQLite: tabelas, linhas (com páginas interiores) e BLOB grande (páginas de transbordo) */
const sq = require('../src/main/features/bancada/sqlite-leitor');
const db = sq.abre(fs.readFileSync(path.join(__dirname, 'fixtures', 'pincel-csp.sut')));
const tabs = db.tabelas().map((t) => t.nome);
checa('SQLite: acha as tabelas do .sut', ['Node', 'Variant', 'MaterialFile'].every((t) => tabs.includes(t)));
const nodes = db.linhas('Node');
checa('SQLite: lê todas as linhas (b-tree com páginas interiores) e texto com acento', nodes.length === 401 && nodes[0].NodeName === 'Lápis de teste' && nodes[400].NodeName === 'n399');
const mf = db.linhas('MaterialFile')[0];
checa('SQLite: BLOB grande inteiro (transbordo)', Buffer.isBuffer(mf.FileData) && mf.FileData.slice(0, 4).toString() === 'HEAD' && mf.FileData.slice(-4).toString() === 'TAIL');
let recusou = false; try { sq.abre(Buffer.from('não é banco nenhum, só um texto qualquer comprido o bastante para passar de cem bytes.................................')); } catch (e) { recusou = true; }
checa('SQLite: recusa arquivo que não é banco', recusou);

/* importador do Clip Studio */
const csp = require('../src/main/features/bancada/csp');
const p = csp.ler(path.join(__dirname, 'fixtures', 'pincel-csp.sut'));
checa('CSP: nome, ferramenta, tamanho, opacidade, espaço e dureza', p.nome === 'Lápis de teste' && p.ferr === 'lapis' && p.tam === 7 && p.opac === 70 && Math.abs(p.espaco - 0.2) < 1e-9 && Math.abs(p.dureza - 0.8) < 1e-9);
checa('CSP: a ponta vira PNG', /^data:image\/png;base64,iVBORw0KGgo/.test(p.ponta));
const achados = csp.procurar([__dirname]);
checa('CSP: procura .sut nas pastas', achados.some((a) => a.nome === 'pincel-csp'));
checa('CSP: sabe onde o Clip Studio guarda (AppData\\CELSYSUserData e Documentos\\CELSYS)', csp._pastasCsp().some((x) => /CELSYSUserData/.test(x)) && csp._pastasCsp().some((x) => /Documents[\\/]CELSYS|Documentos[\\/]CELSYS/.test(x)));

/* motor e tela */
const pin = ler('src/renderer/bancada/pinceis.js'), bj = ler('src/renderer/bancada/bancada.js'), html = ler('src/renderer/bancada/index.html');
let sint = true; try { new Function(pin); new Function(bj); } catch (e) { sint = false; }
checa('motor de pincéis e Bancada sem erro de sintaxe', sint);
checa('motor: carimbos espaçados numa curva, pressão, pontas finas, estabilizador e grão', /Traco\.prototype\.desenha/.test(pin) && /espaco/.test(pin) && /afina/.test(pin) && /Traco\.prototype\.poe/.test(pin) && /function aplicaGrao/.test(pin));
const nPin = (pin.match(/\{ id: '[a-zA-Z]+', ferr:/g) || []).length;
checa('sub-ferramentas: 12 pincéis prontos e painel Sub-ferramenta', nPin >= 12 && /id="subs"/.test(html) && /function listaSubs/.test(bj) && /<script src="pinceis\.js">/.test(html));
checa('pincel com ponta importada (máscara pintada com a cor)', /function mascaraDe/.test(pin) && /pin\.mascara/.test(pin) && /janelaCsp/.test(bj));
checa('Editar: recortar, colar no lugar, apagar fora, preencher, transformar, resolução, papel, girar o papel, brilho→transparência, cor de desenho, cor da tela',
  ['recorta', 'colaNoLugar', 'apagaFora', 'preenche', 'trH', 'resolucao', 'papel', 'recortaSel', 'pD', 'brilhoOp', 'corDesenho', 'corTela'].every((c) => html.includes('data-cmd="' + c + '"')) && /function redimensiona2/.test(bj) && /setTransform\(1, 0, 0, 1, 0, 0\); return n;/.test(bj));
checa('linha do tempo por camada (miniatura de cada célula)', /id="porCamada"/.test(html) && /function grade\(\)/.test(bj) && /function miniCel/.test(bj));
checa('cebola (força, cor, até 5), mesa de luz, decalcar (mover/girar a cebola), folhear (F9) e ida-e-volta', /id="cebOp"/.test(html) && /id="cebCor"/.test(html) && /id="mesa"/.test(html) && /id="decalca"/.test(html) && /id="folhear"/.test(html) && /id="vaivem"/.test(html) && /function folhearComeca/.test(bj) && /tipo: 'dec'/.test(bj) && /var MESA = null/.test(bj));
const prel = ler('src/preload/preload.js'), idx = ler('src/main/features/bancada/index.js');
checa('IPC dos pincéis do Clip Studio', ['cspProcurar', 'cspEscolher', 'cspImportar', 'pinceis', 'pincelApagar'].every((c) => prel.includes(c + ':')) && /bancada:cspImportar/.test(idx));
console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
