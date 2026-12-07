'use strict';
// Extrai os exemplos de comandos.html (listas D = Exemplos e S = Estruturas) sem abrir o HTML.
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'comandos.html'), 'utf8');
const ini = html.indexOf('var D=[');
const fim = html.indexOf('var LITE=');
const trecho = html.slice(ini, fim);
const fake = { getElementById: () => ({}), createElement: () => ({}) };
const ctx = new Function('document', 'location', 'URLSearchParams', trecho + '; return { D: D, S: S };');
const r = ctx(fake, { search: '' }, URLSearchParams);
const itens = [];
for (const [tipo, lista] of [['exemplo', r.D], ['estrutura', r.S]]) {
  for (const grupo of lista) for (const c of grupo[1]) {
    for (const cmd of String(c[0]).split(' | ')) itens.push({ tipo, grupo: grupo[0], cmd: cmd.trim(), desc: c[1] });
  }
}
const unicos = [...new Map(itens.map((x) => [x.cmd, x])).values()];
module.exports = { exemplos: unicos };
if (require.main === module) console.log(JSON.stringify(unicos, null, 1));
