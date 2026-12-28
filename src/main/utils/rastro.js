'use strict';
/**
 * @module utils/rastro
 * @description "Onde o Du-Du estava quando caiu" (28/12, pedido do Lucas depois do travamento do "2026").
 * Um travamento de verdade (o Windows derruba o processo) não deixa nada no log: o log simplesmente para. Então,
 * antes de cada coisa arriscada (miniatura do Windows, ícone de programa, busca de arquivos…), o Du-Du escreve UMA
 * linha num arquivo pequeno: "o que estou fazendo agora". Ao fechar direito, escreve "fechou bem".
 * Na próxima vez que abrir, se a última linha não for "fechou bem", o Du-Du caiu fazendo aquilo — e sugere mandar
 * o relatório com essa linha (vigia-problemas), sem ninguém precisar procurar arquivo.
 *
 *   iniciar()          lê como terminou a vez passada e começa a vez nova (index.js, depois do single-instance)
 *   marca(acao)        "estou fazendo isto" (síncrono e barato: sobrescreve uma linha)
 *   fechouBem()        ao sair normalmente
 *   quedaAnterior()    { acao, quando, ultimas } da vez passada que caiu, ou null
 */
const fs = require('fs');
const path = require('path');

let _arq = null, _queda = null, _ult = [], _ligado = false;
const MAX = 12;   // últimas ações (vão juntas no relatório)
const limpa = (s) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/c:\\users\\[^\\]+/gi, '%USERPROFILE%').slice(0, 240);

function _caminho() {
  if (_arq) return _arq;
  try { _arq = path.join(require('electron').app.getPath('userData'), 'rastro.txt'); }
  catch (e) { _arq = path.join(require('os').tmpdir(), 'dudu-rastro.txt'); /* esperado: fora do Electron (testes) */ }
  return _arq;
}
function _grava() {
  try { fs.writeFileSync(_caminho(), _ult.join('\n')); } catch (e) { /* esperado: disco cheio/sem permissão — o rastro é só ajuda */ }
}

function iniciar(arq) {
  if (arq) _arq = arq;
  let txt = '';
  try { txt = fs.readFileSync(_caminho(), 'utf8'); } catch (e) { txt = ''; /* esperado: primeira vez */ }
  const L = txt.split('\n').filter(Boolean);
  const ultima = L[L.length - 1] || '';
  if (L.length && !/\|fechou bem$/.test(ultima)) {
    const [t, ...resto] = ultima.split('|');
    _queda = { acao: resto.join('|'), quando: +t || 0, ultimas: L.slice(-MAX).map((l) => { const [tt, ...r] = l.split('|'); return new Date(+tt || 0).toISOString().slice(11, 19) + ' ' + r.join('|'); }) };
  } else _queda = null;
  _ult = [Date.now() + '|abriu'];
  _ligado = true;
  _grava();
  return _queda;
}
function marca(acao) {
  if (!_ligado) return;
  _ult.push(Date.now() + '|' + limpa(acao));
  if (_ult.length > MAX) _ult.splice(0, _ult.length - MAX);
  _grava();
}
/** terminou a coisa arriscada: volta para "parado" (assim uma queda depois não culpa a última miniatura) */
function pronto() { if (_ligado) marca('parado'); }
function fechouBem() { if (!_ligado) return; _ult.push(Date.now() + '|fechou bem'); _grava(); _ligado = false; }
function quedaAnterior() { return _queda; }

module.exports = { iniciar, marca, pronto, fechouBem, quedaAnterior };
