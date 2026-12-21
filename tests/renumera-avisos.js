'use strict';
/**
 * Corrige o "arquivo:linha" dos avisos `_avisaErro('nome:123', e)` depois de editar um arquivo
 * (linhas inseridas ou apagadas deslocam os números). Mantém as quebras de linha (CRLF/LF) de cada arquivo.
 *   node tests/renumera-avisos.js
 * O `npm test` acusa quando algum número ficou errado.
 */
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
function lista(dir, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) lista(p, acc); else if (/\.js$/.test(e.name) && !/aviso-erro\.js$/.test(e.name)) acc.push(p);
  }
  return acc;
}

let total = 0;
for (const f of lista(path.join(RAIZ, 'src'), [])) {
  const txt = fs.readFileSync(f, 'utf8');
  if (!txt.includes('_avisaErro(')) continue;
  const nl = txt.includes('\r\n') ? '\r\n' : '\n';
  let n = 0;
  const linhas = txt.split(/\r?\n/).map((l, i) => l.replace(/_avisaErro\('([a-z-]+):([^']+)'/g, (m, nome, num) => {
    if (num === String(i + 1)) return m;
    n++; return "_avisaErro('" + nome + ':' + (i + 1) + "'";
  }));
  if (n) { fs.writeFileSync(f, linhas.join(nl), 'utf8'); total += n; console.log(path.relative(RAIZ, f) + ': ' + n + ' corrigido(s)'); }
}
console.log(total ? total + ' número(s) corrigido(s).' : 'Tudo certo, nenhum número errado.');
