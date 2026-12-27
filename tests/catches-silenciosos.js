'use strict';
/**
 * Torneira dos erros em silêncio: conta os catches que engolem o erro sem registrar nada, em src/ (.js e .html).
 * Faz parte do npm test (tests/run-checks.js) e falha se o total passar de LIMITE.
 *
 * Conta como silencioso:
 *   catch (_) {}              catch {}              .catch(() => {})              .catch(function () {})
 *   e os mesmos com um comentário dentro que NÃO comece com "esperado:".
 * Não conta:
 *   catch (_e) { _avisaErro('arquivo:linha', _e); }       (registra no log: utils/aviso-erro.js)
 *   catch (_) { /* esperado: motivo curto *\/ }            (falhar é normal e não muda nada; o motivo fica escrito)
 *   catch que faz alguma coisa (return, valor padrão…).
 *
 * A cada bloco limpo, baixe LIMITE para o novo total (o próprio teste avisa quando dá para baixar).
 *   node tests/catches-silenciosos.js           → total e os 15 arquivos com mais
 *   node tests/catches-silenciosos.js --todos   → lista arquivo:linha de cada um
 */
const fs = require('fs');
const path = require('path');

const LIMITE = 876;   // 23/12/2026: 1016 antes; 935 depois do bloco 1 (voz, cérebro, atualização); 927 com a camada de dados. Baixe a cada bloco.; 876 com o windows.js (bloco 2, 27/12)

const RAIZ = path.resolve(__dirname, '..');
/* código de terceiros, empacotado: não é nosso para mexer */
const IGNORAR = [/[\\/]renderer[\\/]leitor[\\/]index\.html$/];

const CORPO = String.raw`\{(\s*(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)?\s*)\}`;
const RE = new RegExp(
  String.raw`\bcatch\s*(?:\(\s*[\w$]*\s*\))?\s*` + CORPO +
  String.raw`|\.catch\(\s*(?:\(\s*[\w$]*\s*\)|[\w$]+)\s*=>\s*` + CORPO + String.raw`\s*\)` +
  String.raw`|\.catch\(\s*function\s*\(\s*[\w$]*\s*\)\s*` + CORPO + String.raw`\s*\)`, 'g');

function arquivos(dir, acc) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) arquivos(p, acc);
    else if (/\.(?:js|html)$/.test(e.name) && !IGNORAR.some((r) => r.test(p))) acc.push(p);
  }
  return acc;
}

/** Os catches silenciosos de um texto: [{ linha, trecho }] */
function noTexto(txt) {
  const achados = [];
  RE.lastIndex = 0;
  let m;
  while ((m = RE.exec(txt))) {
    const corpo = (m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]) || '';
    if (/^\s*(?:\/\*|\/\/)\s*esperado:/i.test(corpo)) continue;              // marcado com o motivo
    const ini = txt.lastIndexOf('\n', m.index) + 1;
    const antes = txt.slice(ini, m.index);
    if (/^\s*(?:\*|\/\*|\/\/)/.test(antes) || /(^|[^:'"\\])\/\//.test(antes)) continue;   // está num comentário
    achados.push({ linha: txt.slice(0, m.index).split('\n').length, trecho: m[0].replace(/\s+/g, ' ').slice(0, 60) });
  }
  return achados;
}

function contar(raiz) {
  const src = path.join(raiz || RAIZ, 'src');
  const porArquivo = [];
  let total = 0;
  for (const f of arquivos(src, [])) {
    const a = noTexto(fs.readFileSync(f, 'utf8'));
    if (a.length) { porArquivo.push({ arquivo: path.relative(raiz || RAIZ, f).replace(/\\/g, '/'), n: a.length, achados: a }); total += a.length; }
  }
  porArquivo.sort((x, y) => y.n - x.n || (x.arquivo < y.arquivo ? -1 : 1));
  return { total, porArquivo };
}

module.exports = { contar, noTexto, LIMITE };

if (require.main === module) {
  const r = contar();
  if (process.argv.includes('--todos')) for (const a of r.porArquivo) for (const x of a.achados) console.log(a.arquivo + ':' + x.linha + '  ' + x.trecho);
  else for (const a of r.porArquivo.slice(0, 15)) console.log(String(a.n).padStart(4) + '  ' + a.arquivo);
  console.log('\nCatches silenciosos: ' + r.total + ' (limite ' + LIMITE + ')');
  if (r.total > LIMITE) { console.log('FALHA: subiu. Registre com _avisaErro ou marque "esperado: motivo".'); process.exit(1); }
  if (r.total < LIMITE) console.log('Dá para baixar o LIMITE para ' + r.total + '.');
}
