'use strict';
/* Troca a mensagem de um erro. Alguns erros (o AbortError do fetch, que é um DOMException) só têm "message" para
 * leitura: Object.assign(e, { message }) lançava "Cannot set property message ... which has only a getter" e
 * escondia o erro de verdade. Nesse caso cria um Error novo com a mensagem e os campos que o resto do código lê. */
function _comMensagem(e, msg) {
  try { if (e && typeof e === 'object') { e.message = msg; if (e.message === msg) return e; } } catch (_) { /* esperado: erro congelado não aceita mudar a mensagem */ }
  const n = new Error(msg);
  for (const k of ['name', 'status', 'code']) { try { if (e && e[k] != null) n[k] = e[k]; } catch (_) { /* esperado: propriedade só de leitura; copia o que der */ } }
  n.cause = e;
  return n;
}

/**
 * @module ai-router
 * @description Unified AI routing with configurable fallback chain.
 *
 * Replaces the v1 callAI / callClaude / callGeminiJson / callClaudeTxt /
 * callClaudeVisao / callClaudeVisaoLeve / callClaudeTxtLeve functions.
 *
 * E5: UMA cadeia para tudo (JSON, texto, visão):
 *   provedor escolhido -> Gemini (grátis) -> Claude -> OpenRouter -> Ollama (só texto/JSON)
 * Cada provedor tem um DISJUNTOR: erro de serviço (sem conexão, timeout, 429/5xx, sobrecarga, sem crédito,
 * chave recusada) abre o disjuntor por 5 min e a chamada segue para o próximo; quem estiver aberto é pulado.
 * Erro que não é de serviço (ex.: pedido que a IA não entendeu) também tenta o próximo, mas sem abrir o disjuntor.
 */
const config  = require('../config-store');
const claude  = require('./claude-client');
const gemini  = require('./gemini-client');
const openrouter = require('./openrouter-client');
const ollama  = require('./ollama-client');
/* IAs grátis no formato da OpenAI (Groq, Cerebras, NVIDIA): com chave, vão NA FRENTE da cadeia (ai.livres, padrão ligado) */
const livre   = require('./livre-client');

const uerr = (msg) => Object.assign(new Error(msg), { user: true });

const ORDEM_PADRAO = ['gemini', 'claude', 'openrouter', 'ollama'];
const DISJUNTOR_MS = 5 * 60_000;
const _aberto = { claude: 0, gemini: 0, openrouter: 0, ollama: 0, groq: 0, cerebras: 0, nvidia: 0 };   // aberto até (timestamp)
const _ultimoErro = { claude: '', gemini: '', openrouter: '', ollama: '', groq: '', cerebras: '', nvidia: '' };
/** As grátis com chave, na ordem de uso (vazio se ai.livres = false). */
const _livres = () => (livre.ligadas() ? livre.PROVEDORES.filter((p) => livre.tem(p)) : []);

/* ---- Provider detection ---- */

function _provider() {
  const p = config.get('ai.provider', 'auto');
  // If 'auto' (default), auto-detect based on available keys
  if (p === 'auto' || !['claude', 'gemini', 'ollama', 'openrouter'].includes(p)) {
    // auto-detect: prioritize OpenRouter if key is configured (highest priority)
    if (openrouter.hasKey())               return 'openrouter';
    if (config.get('ai.claude.key'))      return 'claude';
    if (gemini.hasKey())                   return 'gemini';
    return 'ollama';
  }
  return p;
}

/** Is a cloud API configured (not ollama-only)? */
function hasCloudProvider() {
  return !!config.get('ai.claude.key') || gemini.hasKey() || openrouter.hasKey() || _livres().length > 0;
}

/** O provedor tem chave/está ligado? (independe do disjuntor) */
function _configurado(p) {
  if (p === 'claude') return !!config.get('ai.claude.key') && !claude.isBlocked();
  if (p === 'gemini') return gemini.hasKey();
  if (p === 'openrouter') return openrouter.hasKey();
  if (p === 'ollama') return !ollama.isOff();
  if (livre.PROVEDORES.includes(p)) return livre.ligadas() && livre.tem(p);
  return false;
}

/** Erro de infraestrutura/conta (abre o disjuntor) x erro do pedido (só passa para o próximo). */
function _erroDeServico(e) {
  if (!e) return false;
  if (claude.isServiceError(e)) return true;
  return /sem conex|timeout|demorou|erro \d|\b(?:429|5\d\d)\b|overloaded|sobrecarregad|limite|cr[eé]dito|credit|billing|balance|n[aã]o (?:foi )?aceita|desativad|em pausa|rate|ollama|modelo local|descarregad|desligad|resposta inv[aá]lida/i.test(String(e.message || e));
}

/**
 * Cadeia de provedores para esta chamada.
 * @param {string} primeiro  provedor preferido
 * @param {{ visao?: boolean }} [opts]
 */
/* Grátis x pago ("ai.ordem" no config.json), só quando há chave do Gemini e outro provedor escolhido:
 *   'intercalar' (padrão): um pedido vai primeiro para o Gemini grátis, o seguinte para o provedor escolhido
 *                          (ex.: Haiku 5.5 no OpenRouter), alternando; a contagem é separada por tarefa.
 *   'gratis':              sempre o Gemini primeiro.
 *   'escolhido':           sempre o provedor escolhido primeiro (o jeito antigo; "ai.gratisPrimeiro": false também).
 * Em qualquer modo, se o primeiro falhar ou estiver sem cota, o mesmo pedido segue para o outro.
 * opts.preferir: fixa o provedor (o cérebro usa para ficar no mesmo durante as etapas de um pedido). */
function _ordem() {
  const o = config.get('ai.ordem', '');
  if (['intercalar', 'gratis', 'escolhido'].includes(o)) return o;
  return config.get('ai.gratisPrimeiro', true) === false ? 'escolhido' : 'intercalar';
}
const _vez = {};
function _primeiro(escolhido, opts) {
  if (opts.preferir && _configurado(opts.preferir)) return opts.preferir;
  if (escolhido === 'ollama' || escolhido === 'gemini' || !gemini.hasKey()) return escolhido;
  const ord = _ordem();
  if (ord === 'gratis') return 'gemini';
  if (ord !== 'intercalar' || opts.contar === false) return escolhido;
  const k = opts.tarefa || 'geral';
  _vez[k] = (_vez[k] || 0) + 1;
  return _vez[k] % 2 ? 'gemini' : escolhido;
}
function _cadeia(primeiro, opts = {}) {
  primeiro = _primeiro(primeiro, opts);
  /* as grátis primeiro (opts.preferir fixa um provedor: aí ele vai na frente de tudo); visão só nas que enxergam */
  const gratis = _livres().filter((p) => !opts.visao || livre.temVisao(p));
  const frente = opts.preferir && _configurado(opts.preferir) ? [opts.preferir] : [];
  const lista = [...frente, ...gratis, primeiro, ...ORDEM_PADRAO].filter((p, i, a) => p && a.indexOf(p) === i);
  return lista.filter((p) => !(opts.visao && p === 'ollama') && _configurado(p));
}
/* chamadas das grátis para um tipo de pedido: { groq: () => ..., cerebras: ..., nvidia: ... } */
function _chamadasLivres(fn) {
  const o = {};
  for (const p of livre.PROVEDORES) o[p] = () => fn(p);
  return o;
}

/**
 * Extrai o erro real de fetch (err.cause.code / err.cause.message).
 */
function _extraiErroReal(e) {
  if (!e) return '';
  const base = String(e.message || e);
  if (base === 'fetch failed' && e.cause) {
    const code = e.cause.code || '';
    const msg = e.cause.message || '';
    return code ? `${base} (${code})` : (msg ? `${base}: ${msg}` : base);
  }
  return base;
}

/**
 * Tenta cada provedor da cadeia; pula disjuntor aberto (a menos que todos estejam abertos).
 * Adiciona 1 retry automático (~600ms) em erros de rede (fetch failed / ECONNRESET / ETIMEDOUT).
 * @param {string[]} cadeia
 * @param {Object<string, Function>} chamadas  provedor -> () => Promise
 */
async function _executa(cadeia, chamadas) {
  const agora = Date.now();
  let fila = cadeia.filter((p) => chamadas[p] && _aberto[p] <= agora);
  /* todos abertos, ou só sobrou o Ollama (28/12, Otaene: as da internet estavam em pausa e o Ollama nem instalado →
   * "fetch failed (ECONNREFUSED)"): tenta todas assim mesmo, na ordem (podem ter voltado) */
  if (!fila.length || fila.every((p) => p === 'ollama')) fila = cadeia.filter((p) => chamadas[p]);
  if (!fila.length) throw uerr('Nenhum provedor de IA disponível.');
  let ultimo = null;
  for (const p of fila) {
    let erroRetry = null;
    // Tenta até 2 vezes (1 retry) em caso de erro de rede
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      try {
        const r = await chamadas[p]();
        _aberto[p] = 0; _ultimoErro[p] = '';
        return r;
      } catch (e) {
        erroRetry = e;
        const msgReal = _extraiErroReal(e);
        // Erro de rede transitório? Aguarda ~600ms e tenta de novo
        /* só erro de rede RÁPIDO repete; timeout não (repetir dobrava a espera do chat: 20 s + 20 s por provedor) */
        const erroRede = !/timeout|demorou|abort/i.test(msgReal) && /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND/i.test(msgReal);
        if (erroRede && tentativa === 0) {
          await new Promise(r => setTimeout(r, 600));
          continue;
        }
        // Falhou definitivamente: guarda o erro real e sai do retry.
        // O Ollama é o último da fila e, sem ele instalado, falha com "fetch failed (ECONNREFUSED)": esse erro
        // escondia o motivo de verdade (chave recusada, cota do Gemini...). Guarda o 1º erro de nuvem.
        const e2 = _comMensagem(e, msgReal);
        if (!(p === 'ollama' && ultimo)) ultimo = e2;
        _ultimoErro[p] = msgReal.slice(0, 160);
        if (_erroDeServico(e)) _aberto[p] = Date.now() + DISJUNTOR_MS;
        break;
      }
    }
  }
  if (ultimo && /ECONNREFUSED/.test(ultimo.message || '') && fila[fila.length - 1] === 'ollama' && fila.length === 1) {
    ultimo = uerr('o Ollama (IA local) não está aberto neste PC. Cole uma chave grátis (Groq ou Gemini) nas Configurações › IA, ou abra o Ollama.');
  }
  throw ultimo || uerr('Nenhum provedor de IA disponível.');
}

/* ---- Public: JSON call (router / command parsing) ---- */

/**
 * Route a JSON-structured AI call through the fallback chain.
 * @param {string} system
 * @param {string} text
 * @param {object} [opts]
 * @returns {Promise<object>}
 */
async function callJson(system, text, opts = {}) {
  opts = { tarefa: 'json', ...opts };   // modelo por tarefa (ai.<provedor>.tarefas); sem configuração = o modelo normal
  return _executa(_cadeia(_provider(), opts), {
    ..._chamadasLivres((p) => livre.callJson(p, system, text, opts)),
    gemini:     () => gemini.callJson(system, text, opts),
    claude:     () => claude.callJson(system, text, opts),
    openrouter: () => openrouter.callJson(system, text, opts),
    ollama:     () => ollama.callJson(system, text, opts)
  });
}

/* ---- Public: free-form text ---- */

/**
 * Route a text AI call through the fallback chain.
 * @param {string} system
 * @param {Array<{role:string,content:string}>} msgs
 * @param {object} [opts]
 * @returns {Promise<string>}
 */
async function callText(system, msgs, opts = {}) {
  opts = { tarefa: 'conversa', ...opts };
  return _executa(_cadeia(_provider(), opts), {
    ..._chamadasLivres((p) => livre.callText(p, system, msgs, opts)),
    gemini:     () => gemini.callText(system, msgs, opts),
    claude:     () => claude.callText(system, msgs, opts),
    openrouter: () => openrouter.callText(system, msgs, opts),
    ollama:     () => ollama.callText(system, msgs, opts)
  });
}

/* ---- Public: text (light tasks — prefer free models) ---- */

async function callTextLight(system, msgs, opts = {}) {
  opts = { tarefa: 'leve', ...opts };
  return _executa(_cadeia('gemini'), {
    ..._chamadasLivres((p) => livre.callText(p, system, msgs, opts)),
    gemini:     () => gemini.callText(system, msgs, { ...opts, light: true }),
    claude:     () => claude.callText(system, msgs, opts),
    openrouter: () => openrouter.callText(system, msgs, opts),
    ollama:     () => ollama.callText(system, msgs, opts)
  });
}

/* ---- Public: vision ---- */

/* Toda chamada de visão passa por aqui: teto diário (F8) e contagem por origem (C7). */
function _contaVisao(opts) {
  const contador = require('../utils/visao-contador');
  const hoje = contador.podeHoje();
  if (!hoje.ok) throw uerr('Cheguei no teto diário de ' + hoje.teto + ' prints para a IA. Amanhã volto a olhar (ou aumente ai.visao.tetoDiario).');
  contador.registra(opts && opts.origem);
}

function _chamadasVisao(system, text, base64Jpeg, o, leve) {
  const msgs = [{ role: 'user', content: String(text).slice(0, 6000) }];
  return {
    ..._chamadasLivres((p) => livre.call(p, system, msgs, { ...o, image: base64Jpeg })),
    gemini:     () => gemini.call(system, msgs, { ...o, image: base64Jpeg, light: !!leve }),
    claude:     () => claude.callVision(system, text, base64Jpeg, o),
    openrouter: () => openrouter.call(system, msgs, { ...o, image: base64Jpeg })
  };
}

async function callVision(system, text, base64Jpeg, opts = {}) {
  // Visão reduzida para jogos/análises rápidas: max_tokens = 220
  const o = { tarefa: 'visao', ...opts, maxTokens: opts.maxTokens || (opts.vision ? 220 : 1000) };
  const cadeia = _cadeia(_provider(), { visao: true, tarefa: o.tarefa, preferir: o.preferir });
  if (!cadeia.length) throw uerr('Para olhar a tela preciso de uma API de IA (Gemini, Claude ou OpenRouter).');
  _contaVisao(opts);
  return _executa(cadeia, _chamadasVisao(system, text, base64Jpeg, o, false));
}

/** Vision preferring free models */
async function callVisionLight(system, text, base64Jpeg, opts = {}) {
  const o = { tarefa: 'visao', ...opts, maxTokens: opts.maxTokens || 220 };
  const cadeia = _cadeia('gemini', { visao: true });
  if (!cadeia.length) throw uerr('Para olhar a tela preciso de uma API de IA (Gemini, Claude ou OpenRouter).');
  _contaVisao(opts);
  return _executa(cadeia, _chamadasVisao(system, text, base64Jpeg, o, true));
}

/* ---- Public: ferramentas (tool calling) — o cérebro da barra (ai/cerebro.js) ----
 * Mesma cadeia e disjuntores do resto; o Ollama fica de fora (modelos pequenos erram a escolha de ferramenta).
 * @returns {Promise<{ texto: string, chamadas: Array<{id,nome,args}>, provedor: string, modelo: string, bruto?: object }>} */
function temFerramentas() { return _cadeia(_provider(), { contar: false }).some((p) => p !== 'ollama'); }
async function callTools(system, msgs, tools, opts = {}) {
  opts = { tarefa: 'acoes', ...opts };
  const cadeia = _cadeia(_provider(), opts).filter((p) => p !== 'ollama');
  if (!cadeia.length) throw uerr('Nenhuma IA na nuvem configurada para entender pedidos.');
  return _executa(cadeia, {
    ..._chamadasLivres((p) => livre.callTools(p, system, msgs, tools, opts)),
    gemini:     () => gemini.callTools(system, msgs, tools, opts),
    claude:     () => claude.callTools(system, msgs, tools, opts),
    openrouter: () => openrouter.callTools(system, msgs, tools, opts)
  });
}

/* ---- Warm-up / preconnect (called when bar opens) ---- */

function warmup() {
  const prov = _provider();
  if (prov === 'ollama') ollama.warmup();
  else if (prov === 'claude') claude.preconnect();
}

/* ---- Provider info ---- */

function currentProvider() { return _provider(); }

/** F8: estado de cada provedor (configurado, disjuntor aberto até, último erro). */
function estadoProvedores() {
  const agora = Date.now();
  const out = {};
  for (const p of [...livre.PROVEDORES, ...ORDEM_PADRAO]) {
    out[p] = { configurado: _configurado(p), abertoAte: _aberto[p] > agora ? _aberto[p] : 0, ultimoErro: _ultimoErro[p] };
  }
  return out;
}

module.exports = {
  callJson, callText, callTextLight,
  callVision, callVisionLight, callTools, temFerramentas,
  warmup, currentProvider, hasCloudProvider, estadoProvedores
};
