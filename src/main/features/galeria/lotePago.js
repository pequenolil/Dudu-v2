'use strict';
/**
 * @module galeria/lotePago
 * @description Marcação em lote por um modelo PAGO do OpenRouter (padrão: Gemini 2.5 Flash-Lite), com teto de gasto.
 *
 * - Várias imagens ao mesmo tempo, ajustando sozinho: começa com 8 pedidos simultâneos, sobe até 32 enquanto tudo dá
 *   certo e cai pela metade quando o fornecedor recusa (429/5xx).
 * - Para sozinho ao chegar no teto (em US$): antes de cada pedido reserva o custo máximo estimado, então não passa do teto.
 * - O custo vem do próprio OpenRouter (usage.cost); se não vier, calcula pelos preços do modelo.
 * - Pega as imagens sem marcação, das mais antigas para as mais novas (o WD vai das mais novas para as mais antigas:
 *   os dois trabalham juntos sem pegar a mesma imagem; marcador.ocupados guarda as que estão em andamento).
 *
 *   iniciar({ limite, modelo }) / parar() / estado()
 */
const banco = require('./banco');
/* módulo guardado depois da primeira chamada (estas funções são chamadas para cada uma das 50 mil imagens; o require
 * resolvia o caminho toda vez). Módulo ainda carregando (objeto vazio) não fica guardado. */
const _lazy = (f) => { let m = null; return () => { if (m) return m; const x = f(); if (x && Object.keys(x).length) m = x; return x; }; };
const config = _lazy(() => require('../../config-store'));
const marcador = _lazy(() => require('./marcador'));

const MODELO_PADRAO = 'google/gemini-2.5-flash-lite';
const MIN_PAR = 2, MAX_PAR = 32, PAR_INICIAL = 8;

let _st = { rodando: false, feitos: 0, falhas: 0, recusadas: 0, erro: '', erroN: 0, gasto: 0, limite: 0, modelo: '', paralelos: 0, inicio: 0, fim: 0, msg: '' };
let _parar = false, _reservado = 0, _emVoo = 0, _par = PAR_INICIAL, _seguidas = 0, _espera = 0, _errosSeguidos = 0;
const TENTATIVAS = 5;          // erro do fornecedor (não filtro): tenta a mesma imagem até 5 vezes antes de deixar para o WD
const ERROS_PARA_PARAR = 25;   // tantos erros seguidos sem nenhum acerto: para e mostra o motivo
let _precos = null;   // { prompt, completion, image } em US$ por token/imagem

let _fetch = (...a) => fetch(...a);
const _chave = () => { try { return require('../../ai/openrouter-client').chave(); } catch (_) { return ''; } };

function estado() { return Object.assign({}, _st, { paralelos: _st.rodando ? _par : 0, emVoo: _emVoo }); }

async function _carregaPrecos(modelo) {
  try {
    const r = await _fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(15000) });
    const d = await r.json();
    const m = ((d && d.data) || []).find((x) => x.id === modelo);
    if (!m) return null;
    const p = m.pricing || {};
    return { prompt: +p.prompt || 0, completion: +p.completion || 0, image: +p.image || 0, visao: /image/.test(JSON.stringify((m.architecture && (m.architecture.input_modalities || m.architecture.modality)) || '')) };
  } catch (_) { return null; }
}
/* custo máximo de um pedido (reserva): ~1500 tokens de entrada com a imagem + 700 de saída, com folga */
const _reserva = () => (_precos ? 1800 * _precos.prompt + 800 * _precos.completion + _precos.image : 0.002);
function _custo(usage) {
  if (usage && Number.isFinite(+usage.cost) && +usage.cost > 0) return +usage.cost;
  if (!_precos || !usage) return _reserva();
  return (+usage.prompt_tokens || 0) * _precos.prompt + (+usage.completion_tokens || 0) * _precos.completion + _precos.image;
}

/** Próxima imagem sem marcação (mais antiga primeiro), que ninguém está marcando. */
function _proxima() {
  const ocup = marcador().ocupados;
  let melhor = null;
  for (const i of banco.todos()) {
    if (i.ia || i.semMini || i.pagoFalhou || ocup.has(i.id) || (i.iaFalhou >= 2)) continue;
    if (!melhor || (i.add || 0) < (melhor.add || 0)) melhor = i;
  }
  return melhor;
}

const FILTRO = /content_filter|safety|prohibited|blocklist|spii|recitation|image_safety|refus|blocked the request|moderation|flagged/i;
function _erroDe(data, status) {
  const e = data && data.error;
  let msg = e ? (e.message || (typeof e === 'string' ? e : '')) : '';
  const raw = e && e.metadata && (e.metadata.raw || e.metadata.reason);
  if (raw) msg += ' — ' + (typeof raw === 'string' ? raw : JSON.stringify(raw));
  if (e && e.metadata && e.metadata.provider_name) msg = e.metadata.provider_name + ': ' + msg;
  return (String(msg || 'erro ' + status).replace(/\s+/g, ' ').trim() || 'erro ' + status).slice(0, 220);
}

async function _pedido(i) {
  const m = marcador();
  const fJ = require('./lentidao').medir('pago: abrir imagem');
  const b64 = await m._jpeg(i).catch(() => null);
  fJ();
  if (!b64) { i.semMini = true; banco.poe(i); return { ok: false, pular: true }; }
  let ctx = ''; try { ctx = require('./index').contextoIa(i); } catch (_) {}
  const body = {
    model: _st.modelo,
    messages: [{ role: 'system', content: m.PROMPT }, { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64 } }, { type: 'text', text: (ctx ? ctx + '\n' : '') + 'Catalogue esta imagem.' }] }],
    max_tokens: 900, temperature: 0.2, usage: { include: true }
  };
  let res, data;
  try {
    res = await _fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + _chave(), 'X-Title': 'Du-Du Galeria' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(60000)
    });
    data = await res.json().catch(() => null);
  } catch (_) { return { ok: false, rede: true }; }
  if (res.status === 401) return { ok: false, fatal: 'A chave do OpenRouter não foi aceita.' };
  if (res.status === 403) {   // a chave foi aceita, mas este pedido foi recusado
    const md = (data && data.error && data.error.metadata) || {};
    if (md.reasons || md.flagged_input) return { ok: false, filtro: true };                 // a moderação barrou esta imagem: o WD marca
    const msg = _erroDe(data, 403);
    if (/limit|budget|guardrail|workspace|spend/i.test(msg)) return { ok: false, fatal: 'O OpenRouter recusou por limite de gasto da conta ou da chave: ' + msg };
    if (FILTRO.test(msg)) return { ok: false, filtro: true };
    return { ok: false, erro: msg };                                                           // outro motivo: tenta de novo; se repetir muito, para e mostra
  }
  if (res.status === 402) return { ok: false, fatal: 'Acabou o crédito no OpenRouter.' };
  if (res.status === 404) return { ok: false, fatal: 'O OpenRouter não achou o modelo "' + _st.modelo + '".' };
  if (res.status === 429 || res.status >= 500) return { ok: false, freio: true };
  const custo = (data && data.usage) ? _custo(data.usage) : 0;
  const ch = data && data.choices && data.choices[0];
  if (!res.ok || !ch) {
    const msg = _erroDe(data, res.status);
    if (FILTRO.test(msg)) return { ok: false, custo, filtro: true };   // ex.: "Gemini blocked the request: PROHIBITED_CONTENT" — o WD marca
    return { ok: false, custo, erro: msg };
  }   // o OpenRouter às vezes manda o erro com status 200
  const fim = String(ch.native_finish_reason || ch.finish_reason || '');
  const txt = String((ch.message && ch.message.content) || '');
  const ia = m._parse(txt);
  if (!ia) {
    if (FILTRO.test(fim) || (ch.message && ch.message.refusal)) return { ok: false, custo, filtro: true };   // o fornecedor bloqueou esta imagem
    return { ok: false, custo, erro: /length|max_tokens/i.test(fim) ? 'resposta cortada (limite de tokens)' : txt.trim() ? 'resposta fora do formato' : 'resposta vazia' + (fim ? ' (' + fim + ')' : '') };
  }
  ia.t = Date.now(); ia.por = 'orPago'; ia.modelo = _st.modelo;
  await m._salvaIa(i, ia);
  return { ok: true, custo };
}

async function _trabalhador() {
  const m = marcador();
  for (;;) {
    if (_parar) return;
    if (_espera > Date.now()) { await new Promise((r) => setTimeout(r, _espera - Date.now())); continue; }
    if (_emVoo >= _par) { await new Promise((r) => setTimeout(r, 50)); continue; }
    const res = _reserva();
    if (_st.gasto + _reservado + res > _st.limite) { if (!_emVoo) return; await new Promise((r) => setTimeout(r, 100)); if (_st.gasto + _reservado + res > _st.limite) return; continue; }
    const i = _proxima();
    if (!i) return;
    m.ocupados.add(i.id); _emVoo++; _reservado += res;
    let r;
    try { r = await _pedido(i); } catch (e) { r = { ok: false, erro: 'erro interno: ' + String((e && e.message) || e).slice(0, 160) }; }
    finally { m.ocupados.delete(i.id); _emVoo--; _reservado -= res; }
    if (r.custo) _st.gasto += r.custo;
    if (r.fatal) { _st.msg = r.fatal; _parar = true; return; }
    if (r.ok) {
      _st.feitos++; _errosSeguidos = 0; delete i.pagoTent;
      if (++_seguidas >= 20 && _par < MAX_PAR) { _par = Math.min(MAX_PAR, _par + 2); _seguidas = 0; }   // tudo certo: mais por vez
    } else if (r.freio || r.rede) {
      _par = Math.max(MIN_PAR, Math.floor(_par / 2)); _seguidas = 0;                                  // fornecedor freou: metade
      _espera = Date.now() + 3000;
    } else if (r.filtro) {
      _st.recusadas++; i.pagoFalhou = true; i.pagoMotivo = 'filtro'; banco.poe(i);                       // bloqueada pelo fornecedor: o WD marca
    } else if (r.erro) {
      _st.erro = r.erro; _st.erroN++;
      i.pagoTent = (i.pagoTent || 0) + 1;
      if (i.pagoTent >= TENTATIVAS) { _st.falhas++; i.pagoFalhou = true; i.pagoMotivo = 'erro'; banco.poe(i); }   // desiste desta: o WD marca
      if (++_errosSeguidos >= ERROS_PARA_PARAR) { _st.msg = 'Parei: o OpenRouter devolveu erro ' + _errosSeguidos + ' vezes seguidas — ' + r.erro; _parar = true; return; }
      await new Promise((ok) => setTimeout(ok, 300));
    } else if (!r.pular) _st.falhas++;
    if (r.ok && _st.feitos % 25 === 0) { try { require('./index').aposMarcar(); } catch (_) {} }   // a janela atualiza os números
  }
}

/** Começa um lote pago. limite em US$ (máx. 50). */
async function iniciar(o = {}) {
  if (_st.rodando) return { ok: false, msg: 'Já tem um lote pago rodando.' };
  if (!_chave()) return { ok: false, msg: 'Coloque a chave do OpenRouter nas configurações do Du-Du primeiro.' };
  const limite = Math.max(0.01, Math.min(50, +o.limite || 3));
  const modelo = String(o.modelo || config().get('galeria.lotePago.modelo', MODELO_PADRAO) || MODELO_PADRAO).trim();
  if (!/^[\w.-]+\/[\w.:-]+$/.test(modelo)) return { ok: false, msg: 'Nome de modelo inválido.' };
  config().set('galeria.lotePago.modelo', modelo);
  config().set('galeria.lotePago.limite', limite);
  _precos = await _carregaPrecos(modelo);
  if (_precos && _precos.visao === false) return { ok: false, msg: 'O modelo "' + modelo + '" não lê imagens.' };
  for (const i of banco.todos()) {   // as que falharam por erro (não por filtro) num lote anterior ganham outra chance
    if (i.pagoFalhou && i.pagoMotivo !== 'filtro') { delete i.pagoFalhou; delete i.pagoMotivo; delete i.pagoTent; banco.poe(i); }
    else if (i.pagoTent) { delete i.pagoTent; banco.poe(i); }
  }
  _st = { rodando: true, feitos: 0, falhas: 0, recusadas: 0, erro: '', erroN: 0, gasto: 0, limite, modelo, paralelos: 0, inicio: Date.now(), fim: 0, msg: '' };
  _parar = false; _reservado = 0; _emVoo = 0; _par = PAR_INICIAL; _seguidas = 0; _espera = 0; _errosSeguidos = 0;
  (async () => {
    try { await Promise.all(Array.from({ length: MAX_PAR }, () => _trabalhador())); }
    finally {
      _st.rodando = false; _st.fim = Date.now();
      if (!_st.msg) _st.msg = _parar ? 'Parado.' : (_st.gasto + _reserva() > _st.limite ? 'Chegou no teto de US$ ' + _st.limite.toFixed(2) + '.' : 'Todas as imagens sem marcação foram marcadas.');
      config().set('galeria.lotePago.gastoTotal', Math.round(((+config().get('galeria.lotePago.gastoTotal', 0) || 0) + _st.gasto) * 10000) / 10000);
      config().set('galeria.lotePago.ultimo', { feitos: _st.feitos, gasto: Math.round(_st.gasto * 10000) / 10000, modelo, fim: _st.fim, msg: _st.msg, recusadas: _st.recusadas, falhas: _st.falhas, erro: _st.erro });
      try { require('./index').aposMarcar(); } catch (_) {}
    }
  })();
  return { ok: true, msg: 'Lote pago começou: até US$ ' + limite.toFixed(2) + ' com ' + modelo + '.' };
}
function parar() { if (_st.rodando) { _parar = true; _st.msg = 'Parado.'; } return { ok: true }; }

module.exports = { iniciar, parar, estado, MODELO_PADRAO, _teste: { setFetch: (f) => { _fetch = f; }, reset: () => { _st = Object.assign(_st, { rodando: false }); _parar = false; } } };
