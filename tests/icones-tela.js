'use strict';
/**
 * Tela Ícones (28/12): trocar ícone, voltar, pacote .zip, SVG limpo e os botões da barra nos estilos novos.
 *   node tests/icones-tela.js
 */
const fs = require('fs'), path = require('path'), os = require('os');
const R = path.join(__dirname, '..');
const L = (p) => fs.readFileSync(path.join(R, p), 'utf8');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) ok++; else { ruim++; console.log('FALHA', n, d || ''); } };
const I = require(path.join(R, 'src/main/features/icones.js'));
const sujo = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><foreignObject><iframe src="x"></iframe></foreignObject><image href="https://mal.com/a.png"/><rect style="fill:url(https://x/y)" onclick="z()"/><use href="#a"/></svg>';
const limpo = I.limpaSvg(sujo);
checa('SVG: sem script, eventos, foreignObject e links de fora', !/script|onload|onclick|foreignObject|iframe|mal\.com|https:\/\/x/i.test(limpo) && /href="#a"/.test(limpo), limpo);
checa('lista: 16 programas e 4 botões da barra', I.PROGRAMAS.length === 16 && I.BARRA.length === 4);
/* pacote: o zip do backup lê o que escreve, e o importar recusa nome esquisito */
const B = require(path.join(R, 'src/main/features/backup.js'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ico-')), zip = path.join(tmp, 'p.zip');
const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
(async () => {
  await B._zip(zip, [{ nome: 'icones.json', buf: Buffer.from(JSON.stringify({ tipo: 'dudu-icones', versao: 1, programas: { galeria: 'programas/galeria.png', '../x': 'programas/../x.png' }, barra: { micb: 'barra/micb.png' } })) }, { nome: 'programas/galeria.png', buf: png }, { nome: 'barra/micb.png', buf: png }]);
  const z = await B._lerZip(zip); checa('zip: 3 entradas de volta', z.entradas.length === 3); await z.fechar();
  const src = L('src/main/features/icones.js');
  checa('importar: só ids conhecidos e nomes programas|barra/<id>.<ext>', /LUGAR\[l\]\.ids\(\)\.includes\(id\)/.test(src) && /\^\(programas\|barra\)\\\/\[a-z0-9_-\]\{1,60\}/.test(src));
  const kit = L('src/renderer/shared/icones-kit.js'), k2 = L('src/renderer/shared/icones-kit-2000.js');
  checa('barra: estilos novos ganham botões e os trocados valem na hora', /registraBotoes/.test(kit) && /TROCA\['barra\.' \+ id\]/.test(kit) && /IK\.registraBotoes\('k2000_' \+ k/.test(k2));
  const ap = fs.readFileSync(path.join(R, 'src/renderer/aparencia.html'));
  checa('Aparência: botão Ícones (o arquivo continua com BOM e CRLF)', ap.slice(0, 3).toString('hex') === 'efbbbf' && /id="abreIcones"/.test(ap.toString()) && /\r\n/.test(ap.toString()));
  checa('janela, IPC, preload e "ícones" na barra', /function openIcones/.test(L('src/main/windows.js')) && /'icones:trocar'/.test(src) && /icones: \{/.test(L('src/preload/preload.js')) && /windows\.openIcones\(\)/.test(L('src/main/ipc/barra.js')) && /_passo\('icones'/.test(L('src/main/index.js')));
  const ht = L('src/renderer/icones.html');
  checa('tela não usa a classe .ic (o estilos.css esconde .ic)', !/class="ic"|\.ic\{/.test(ht) && /icn/.test(L('src/renderer/icones-tela.js')));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(ok + ' ok, ' + ruim + ' falha(s)');
  process.exit(ruim ? 1 : 0);
})();
