'use strict';
/**
 * Fase 0, parte 3 (27/12): registro de mudanças dos dados e "voltar para esta versão".
 *   node tests/dados-historico.js
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { falhas++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-'));
const fora = fs.mkdtempSync(path.join(os.tmpdir(), 'fora-'));
const D = require(path.join(RAIZ, 'src/main/dados.js'));
D._teste.define(dir); D._teste.janela(0);
D.gravar('murais/geral.json', { v: 1 });
checa('primeira gravação: nada para guardar ainda', D.historico().length === 0);
D.gravar('murais/geral.json', { v: 2 });
D.gravar('murais/geral.json', { v: 3 });
const H = D.historico();
checa('cada gravação guarda a versão de antes (mais nova primeiro)', H.length === 2 && H[0].rel === 'murais/geral.json', JSON.stringify(H));
const r = D.restaurar(H[1].id);   // a versão { v: 1 }
checa('voltar para uma versão grava ela de volta', r.ok && D.ler('murais/geral.json', null).v === 1, JSON.stringify(r));
checa('a versão de antes de voltar também fica guardada (dá para desfazer o desfazer)', D.historico().length === 3);
D._teste.janela(60000);
D.gravar('murais/geral.json', { v: 4 }); D.gravar('murais/geral.json', { v: 5 });
checa('gravações seguidas do mesmo arquivo juntam numa versão', D.historico().length === 3);
D._teste.janela(0);
D.gravar(path.join(fora, 'x.json'), { a: 1 }); D.gravar(path.join(fora, 'x.json'), { a: 2 });
checa('arquivo fora da pasta de dados não entra no histórico', !D.historico().some((x) => /x\.json/.test(x.rel)));
for (let i = 0; i < 90; i++) D.gravar('t.json', { i });
const n = fs.readdirSync(path.join(dir, 'historico')).filter((f) => f !== 'indice.json').length;
checa('fica com as últimas 80 versões (apaga as cópias velhas)', D.historico().length === 80 && n === 80, D.historico().length + ' / ' + n);
checa('versão que não existe mais', !D.restaurar('nada').ok);
const set = fs.readFileSync(path.join(RAIZ, 'src/renderer/settings/index.html'), 'utf8');
checa('Configurações → Desfazer mudanças', /id="histSec"/.test(set) && /H\.restaurar\(x\.id, true\)/.test(fs.readFileSync(path.join(RAIZ, 'src/renderer/settings/atalhos.js'), 'utf8')));
fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(fora, { recursive: true, force: true });
console.log(`\n${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);
