'use strict';
/**
 * @module visao-contador
 * @description Conta os prints enviados à IA de visão e aplica os limites (C7 / F8).
 *
 * Toda chamada de visão passa pelo ai-router, que chama registra(origem). Os limites:
 *   games.visao.maxPorHora   (padrão 40)  — prints do olheiro de jogo por hora
 *   games.visao.maxPorSessao (padrão 150) — prints do olheiro por sessão de jogo
 *   ai.visao.tetoDiario      (padrão 300) — teto diário de chamadas de visão de TODO o app (0 = sem teto)
 *
 *   registra(origem)            — conta um print enviado ('jogo' | 'tela' | 'veja-comigo' | 'lol-cartas' | ...)
 *   podeJogo(sessaoKey)         — { ok, motivo } antes do olheiro tirar print
 *   podeHoje()                  — { ok, usados, teto } (o ai-router recusa acima do teto)
 *   iniciaSessao(key) / fimSessao(key)
 *   resumo()                    — números para a janela "Tokens & Créditos"
 */
const config = require('../config-store');
const state  = require('../state-store');

const HORA = 3600_000;
let _ultimaHora = [];            // timestamps dos prints de jogo na última hora
const _sessoes = new Map();      // key -> n prints
let _sessaoAtual = null;
let _onEnvio = null;             // F2: aviso de que um print foi para a IA (o tray pisca)

const _hoje = () => new Date().toISOString().slice(0, 10);

function _dia() {
  let d = state.get('visao.dia', null);
  if (!d || d.data !== _hoje()) d = { data: _hoje(), total: 0, porOrigem: {} };
  return d;
}

function _limites() {
  const g = config.get('games.visao', {}) || {};
  const teste = config.get('games.modoTeste', false) === true;   // modo 100%: até 200/h e sem limite por sessão (o teto diário continua)
  const hora = Number.isFinite(+g.maxPorHora) ? +g.maxPorHora : 40, sessao = Number.isFinite(+g.maxPorSessao) ? +g.maxPorSessao : 150;
  return {
    maxPorHora: teste ? Math.max(hora, 200) : hora,
    maxPorSessao: teste ? 0 : sessao,
    tetoDiario: Number.isFinite(+config.get('ai.visao.tetoDiario', 300)) ? +config.get('ai.visao.tetoDiario', 300) : 300
  };
}

function _limpaHora() {
  const corte = Date.now() - HORA;
  _ultimaHora = _ultimaHora.filter((t) => t > corte);
}

function registra(origem) {
  const o = String(origem || 'outro');
  const d = _dia();
  d.total++;
  d.porOrigem[o] = (d.porOrigem[o] || 0) + 1;
  try { state.set('visao.dia', d); } catch (_) {}
  try { if (_onEnvio) _onEnvio(o); } catch (_) {}
  if (o === 'jogo' || o === 'lol-cartas') {
    _ultimaHora.push(Date.now());
    if (_sessaoAtual) _sessoes.set(_sessaoAtual, (_sessoes.get(_sessaoAtual) || 0) + 1);
  }
}

function podeHoje() {
  const { tetoDiario } = _limites();
  const usados = _dia().total;
  return { ok: !tetoDiario || usados < tetoDiario, usados, teto: tetoDiario };
}

function podeJogo(sessaoKey) {
  const L = _limites();
  _limpaHora();
  if (L.maxPorHora > 0 && _ultimaHora.length >= L.maxPorHora) return { ok: false, motivo: 'limite-hora' };
  const k = sessaoKey || _sessaoAtual;
  if (k && L.maxPorSessao > 0 && (_sessoes.get(k) || 0) >= L.maxPorSessao) return { ok: false, motivo: 'limite-sessao' };
  if (!podeHoje().ok) return { ok: false, motivo: 'teto-diario' };
  return { ok: true, motivo: '' };
}

function iniciaSessao(key) { _sessaoAtual = key || null; if (key && !_sessoes.has(key)) _sessoes.set(key, 0); }
function fimSessao(key) { if (!key || key === _sessaoAtual) _sessaoAtual = null; }

function onEnvio(fn) { _onEnvio = typeof fn === 'function' ? fn : null; }

function resumo() {
  const L = _limites();
  _limpaHora();
  const d = _dia();
  return {
    hoje: d.total, porOrigem: d.porOrigem, tetoDiario: L.tetoDiario,
    jogoUltimaHora: _ultimaHora.length, maxPorHora: L.maxPorHora,
    sessao: _sessaoAtual ? (_sessoes.get(_sessaoAtual) || 0) : null, maxPorSessao: L.maxPorSessao
  };
}

module.exports = { registra, podeJogo, podeHoje, iniciaSessao, fimSessao, resumo, onEnvio };
