'use strict';
/**
 * @module galeria/lentidao
 * @description Registro de travadas da Galeria (para achar o que deixa a busca lenta no PC de verdade).
 *
 * - Um relógio confere a cada 50 ms se o processo principal ficou parado; se ficou mais de 150 ms, anota a travada
 *   junto com as tarefas que estavam rodando ou que terminaram nesse intervalo.
 * - Tarefas marcadas com `medir(nome)` (busca, gravação do banco, vetores, WD...) ficam numa lista curta das recentes.
 * - A janela da galeria também manda as travadas dela (longtask) e o tempo de cada busca até aparecer na tela.
 * - Grava em %AppData%/dudu-v2/galeria/lentidao.log (no máximo ~300 KB; o antigo vira lentidao.old.log).
 */
const fs = require('fs');
const path = require('path');

const LIMIAR = 150, PASSO = 50, MAX_LOG = 300 * 1024;
let _arq = null, _timer = null, _ult = 0, _buf = [], _gravaT = null;
const _recentes = [];   // { nome, ini, fim, ms }
const _abertas = new Map();
let _seq = 0;
let _aoTravar = null;   // features/vigia-problemas: sugere o relatório quando trava demais
function aoTravar(fn) { _aoTravar = typeof fn === 'function' ? fn : null; }
const _avisaTrava = (ms, onde) => { if (_aoTravar) { try { _aoTravar(ms, onde); } catch (_) { /* esperado: a vigia nunca pode derrubar o registro */ } } };

const _agora = () => Number(process.hrtime.bigint() / 1000000n);
const _hora = () => new Date().toTimeString().slice(0, 8);

function _escreve(linha) {
  if (!_arq) return;
  _buf.push(_hora() + ' ' + linha);
  if (_gravaT) return;
  _gravaT = setTimeout(() => {
    _gravaT = null;
    const txt = _buf.join('\n') + '\n'; _buf = [];
    try {
      try { if (fs.statSync(_arq).size > MAX_LOG) fs.renameSync(_arq, _arq.replace(/\.log$/, '.old.log')); } catch (_) {}
      fs.appendFile(_arq, txt, () => {});
    } catch (_) {}
  }, 1000);
}

/** Começa a medir uma tarefa; devolve a função que termina. Tarefas curtas (< 30 ms) só entram na lista das recentes. */
function medir(nome) {
  const id = ++_seq, ini = _agora();
  _abertas.set(id, { nome, ini });
  return (extra) => {
    _abertas.delete(id);
    const fim = _agora(), ms = fim - ini;
    if (ms >= 30) {
      _recentes.push({ nome: nome + (extra ? ' ' + extra : ''), ini, fim, ms });
      if (_recentes.length > 60) _recentes.shift();
    }
    if (ms >= 300) _escreve('lento ' + ms + 'ms: ' + nome + (extra ? ' ' + extra : ''));
    return ms;
  };
}
/** Mede uma função síncrona. */
function sinc(nome, fn) { const f = medir(nome); try { return fn(); } finally { f(); } }

function _tique() {
  const t = _agora(), atraso = t - _ult - PASSO;
  _ult = t;
  if (atraso < LIMIAR) return;
  const ini = t - atraso - PASSO;
  const quem = _recentes.filter((r) => r.fim >= ini).map((r) => r.nome + ' ' + r.ms + 'ms');
  const rodando = [..._abertas.values()].map((a) => a.nome + ' (' + (t - a.ini) + 'ms, ainda)');
  _escreve('TRAVOU ' + atraso + 'ms · ' + ([...quem, ...rodando].join(' | ') || 'sem tarefa marcada'));
  _avisaTrava(atraso, 'principal');
}

function ligar(pasta) {
  if (_timer) return;
  try { _arq = path.join(pasta, 'lentidao.log'); } catch (_) { return; }
  _ult = _agora();
  _timer = setInterval(_tique, PASSO);
  if (_timer.unref) _timer.unref();
  _escreve('--- Du-Du aberto ---');
}
function desligar() { clearInterval(_timer); _timer = null; }

/** O que a janela da galeria manda: { tipo:'busca', texto, ms, n } ou { tipo:'longtask', ms, onde } */
function daJanela(o) {
  if (!o || typeof o !== 'object') return;
  const ms = Math.round(+o.ms || 0);
  if (o.tipo === 'busca') _escreve('janela: busca "' + String(o.texto || '').slice(0, 40) + '" → ' + ms + 'ms até aparecer (' + (+o.n || 0) + ' resultados; principal ' + Math.round(+o.principal || 0) + 'ms)');
  else if (o.tipo === 'longtask' && ms >= 100) { _escreve('janela TRAVOU ' + ms + 'ms' + (o.onde ? ' · ' + String(o.onde).slice(0, 80) : '')); _avisaTrava(ms, 'janela'); }
}

/** Anota um fato no registro (ex.: a linha separada da IA abriu ou falhou, e por quê). */
function nota(texto) { _escreve(String(texto).replace(/\s+/g, ' ').slice(0, 400)); }

module.exports = { ligar, desligar, medir, sinc, daJanela, nota, aoTravar, _teste: { tique: _tique, recentes: _recentes, setUlt: (v) => { _ult = v; }, buf: () => _buf } };
