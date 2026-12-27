'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');
/**
 * @module editor-barra
 * @description Editor da barra (repensado em 27/12): em vez de vestir o mascote, a pessoa monta a própria barra.
 * O estilo base continua dando as variáveis CSS; o editor grava só as trocas por cima (appearance.extra:
 * arredondamento, borda, sombra, fonte) mais cor, claro/escuro, transparência e enfeites (que já existiam).
 * "Meus estilos": vários visuais salvos com nome (appearance.meusEstilos), para trocar rápido e mandar a um amigo
 * (exportar/importar um arquivo .dudu-estilo.json).
 */
const config = () => require('../config-store');
const state = () => require('../state-store');
const EXTRA = ['rad', 'borda', 'sombra', 'fonte'];
const okVal = (v) => typeof v === 'string' && v.length > 0 && v.length < 200 && !/[;{}<>]/.test(v);

function _limpaExtra(x) {
  const o = {};
  if (x && typeof x === 'object') for (const k of EXTRA) if (okVal(x[k])) o[k] = x[k];
  return Object.keys(o).length ? o : null;
}
const HEX = /^#[0-9a-f]{6}$/i;
function _limpaLook(l) {
  l = l && typeof l === 'object' ? l : {};
  const o = {};
  if (typeof l.estilo === 'string' && /^[a-z0-9]{1,20}$/.test(l.estilo)) o.estilo = l.estilo;
  o.cor = typeof l.cor === 'string' && HEX.test(l.cor) ? l.cor : null;
  o.cor2 = typeof l.cor2 === 'string' && HEX.test(l.cor2) ? l.cor2 : null;
  o.dark = !!l.dark;
  o.alpha = Math.max(0, Math.min(1, +l.alpha || 0));
  o.ja = !!l.ja;
  o.limpo = l.limpo !== false;
  o.extra = _limpaExtra(l.extra);
  return o;
}
/** O visual de agora (o que a barra mostra). */
function atual() {
  const c = config();
  return _limpaLook({ estilo: state().get('barEstilo') || c.get('appearance.style', 'cmin'), cor: c.get('appearance.cor', null), cor2: c.get('appearance.cor2', null),
    dark: c.get('appearance.dark', false), alpha: c.get('appearance.alpha', 0), ja: c.get('appearance.ja', false), limpo: c.get('appearance.limpo', true), extra: c.get('appearance.extra', null) });
}
/** Grava o visual (vira o da barra). */
function aplicar(look) {
  const o = _limpaLook(look), c = config();
  if (o.estilo) { state().set('barEstilo', o.estilo); c.set('appearance.style', o.estilo); }
  c.set('appearance.cor', o.cor); c.set('appearance.cor2', o.cor2); c.set('appearance.dark', o.dark);
  c.set('appearance.alpha', o.alpha); c.set('appearance.ja', o.ja); c.set('appearance.limpo', o.limpo); c.set('appearance.extra', o.extra);
  return atual();
}
/** O payload que a barra entende (cmd:theme), a partir de um visual (para a prévia, sem gravar). */
function payload(look) {
  const base = require('../utils/bar-look').buildLook();
  const o = _limpaLook(look);
  return Object.assign(base, o, { estilo: o.estilo || base.estilo });
}

function meus() { const v = config().get('appearance.meusEstilos', []); return (Array.isArray(v) ? v : []).filter((x) => x && x.nome && x.look).slice(0, 30); }
function salvarComo(nome, look) {
  const n = String(nome || '').trim().slice(0, 40);
  if (!n) return { ok: false, msg: 'Dê um nome ao estilo.' };
  const L = meus().filter((x) => x.nome.toLowerCase() !== n.toLowerCase());
  L.push({ nome: n, look: _limpaLook(look || atual()) });
  config().set('appearance.meusEstilos', L.slice(-30));
  return { ok: true, msg: 'Estilo “' + n + '” salvo.', meus: meus() };
}
function apagar(nome) { config().set('appearance.meusEstilos', meus().filter((x) => x.nome !== nome)); return meus(); }
function usar(nome) {
  const x = meus().find((m) => m.nome.toLowerCase() === String(nome || '').toLowerCase().trim());
  if (!x) return { ok: false, msg: 'Não achei o estilo “' + nome + '”.' };
  return { ok: true, look: aplicar(x.look), msg: 'Usando o estilo “' + x.nome + '”.' };
}
function exportarTexto(nome, look) { return JSON.stringify({ tipo: 'dudu-estilo', v: 1, nome: String(nome || 'Meu estilo').slice(0, 40), look: _limpaLook(look || atual()) }, null, 2); }
function importarTexto(txt) {
  let o = null;
  try { o = JSON.parse(String(txt || '')); } catch (e) { return { ok: false, msg: 'Esse arquivo não é um estilo do Du-Du.' }; }
  if (!o || o.tipo !== 'dudu-estilo' || !o.look) return { ok: false, msg: 'Esse arquivo não é um estilo do Du-Du.' };
  return salvarComo(o.nome || 'Estilo importado', o.look);
}

module.exports = { EXTRA, atual, aplicar, payload, meus, salvarComo, apagar, usar, exportarTexto, importarTexto, _limpaLook };
