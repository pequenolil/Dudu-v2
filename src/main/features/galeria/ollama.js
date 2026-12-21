'use strict';
/**
 * @module galeria/ollama
 * @description Fala com o Ollama local (http://127.0.0.1:11434) para marcar imagens na placa de vídeo da pessoa:
 * grátis, sem limite por dia e sem a imagem sair do PC.
 *   galeria.ollama        (false) — usar o Ollama quando ele estiver aberto (desligado por padrão desde a 2.3.3)
 *   galeria.ollamaModelo  ('')    — modelo escolhido; vazio = escolhe sozinho (gemma3:4b se tiver, senão o primeiro com visão)
 *   galeria.ollamaUrl     (http://127.0.0.1:11434)
 */
const config = () => require('../../config-store');

/* quanto tempo o modelo fica na placa depois do último pedido (antes 15 min). Marcando imagens em sequência ele não
 * sai, porque cada pedido renova o prazo; parado, libera a placa em 5 min. */
const SOLTA = '5m';
const base = () => String(config().get('galeria.ollamaUrl', 'http://127.0.0.1:11434') || 'http://127.0.0.1:11434').replace(/\/+$/, '');

async function _req(metodo, caminho, corpo, ms) {
  const r = await fetch(base() + caminho, {
    method: metodo,
    headers: corpo ? { 'Content-Type': 'application/json' } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(ms || 5000)
  });
  const txt = await r.text();
  let j = null; try { j = JSON.parse(txt); } catch (_) {}
  if (!r.ok) throw new Error('Ollama ' + r.status + ': ' + String((j && j.error) || txt).slice(0, 200));
  return j || {};
}

/* nomes de famílias com visão, para Ollama antigo que não informa "capabilities" */
const VISAO_NOME = /gemma3|qwen2\.5vl|qwen2\.5-vl|qwen3-vl|qwen3\.5|llava|bakllava|llama3\.2-vision|llama4|minicpm-v|moondream|granite3\.2-vision|mistral-small3\.[12]|smolvlm/i;
const _visao = new Map();   // nome -> true/false (cache do /api/show)

async function _temVisao(m) {
  if (_visao.has(m.name)) return _visao.get(m.name);
  let v = null;
  try {
    const s = await _req('POST', '/api/show', { model: m.name }, 8000);
    if (Array.isArray(s.capabilities)) v = s.capabilities.includes('vision');
  } catch (_) {}
  if (v === null) {
    const fam = (m.details && m.details.families) || [];
    v = fam.some((f) => /clip|mllama/i.test(f)) || VISAO_NOME.test(m.name);
  }
  _visao.set(m.name, v);
  return v;
}

let _st = { online: false, modelos: [], t: 0 };

/** { online, modelos: [{ nome, tamanho (bytes), visao }] } — guarda por 20 s. */
async function status(forcar) {
  if (!forcar && Date.now() - _st.t < 20000) return _st;
  try {
    const j = await _req('GET', '/api/tags', null, 2500);
    const modelos = [];
    for (const m of (j.models || [])) modelos.push({ nome: m.name, tamanho: m.size || 0, visao: await _temVisao(m) });
    _st = { online: true, modelos, t: Date.now() };
  } catch (_) {
    _st = { online: false, modelos: [], t: Date.now() };
  }
  return _st;
}
const ultimoStatus = () => _st;

/** Modelo que o marcador usa agora (ou '' se não houver nenhum com visão). */
function modelo() {
  const vis = _st.modelos.filter((m) => m.visao).map((m) => m.nome);
  const esc = String(config().get('galeria.ollamaModelo', '') || '');
  if (esc && vis.includes(esc)) return esc;
  return vis.find((n) => /^gemma3:4b/.test(n)) || vis[0] || '';
}

/** Manda a imagem e devolve o texto da resposta (JSON pedido no prompt). */
async function chama(prompt, b64, ctx, nomeModelo) {
  const j = await _req('POST', '/api/chat', {
    model: nomeModelo,
    messages: [
      { role: 'system', content: prompt },
      { role: 'user', content: 'Catalogue esta imagem.' + (ctx ? '\n' + ctx : ''), images: [b64] }
    ],
    stream: false,
    format: 'json',
    keep_alive: SOLTA,
    options: { temperature: 0.2, num_predict: 700 }
  }, 180000);   // a primeira chamada inclui carregar o modelo na placa
  const txt = (j.message && j.message.content) || '';
  if (!txt.trim()) throw new Error('Ollama respondeu vazio.');
  return txt;
}

/** Pedido só de texto, resposta em JSON (ex.: "Quero desenhar…" quebrando o pedido em partes). */
async function textoJson(prompt, texto, nomeModelo, ms = 60000, maxTokens = 400) {
  const j = await _req('POST', '/api/chat', {
    model: nomeModelo,
    messages: [{ role: 'system', content: prompt }, { role: 'user', content: String(texto || '').slice(0, 600) }],
    stream: false, format: 'json', keep_alive: SOLTA,
    options: { temperature: 0.2, num_predict: maxTokens }
  }, ms);
  const txt = (j.message && j.message.content) || '';
  if (!txt.trim()) throw new Error('Ollama respondeu vazio.');
  return txt;
}

/** O modelo já está na memória da placa? (/api/ps) — carregar do zero leva de 5 s a mais de 30 s. null = não deu para saber. */
async function carregado(nomeModelo) {
  try {
    const j = await _req('GET', '/api/ps', null, 1500);
    return (j.models || []).some((m) => m.name === nomeModelo || m.model === nomeModelo);
  } catch (_) { return null; }
}
/** Carrega o modelo na placa em segundo plano (sem gerar nada), para o próximo pedido sair rápido. */
async function aquecer(nomeModelo) {
  if (!nomeModelo) return;
  try { await _req('POST', '/api/generate', { model: nomeModelo, keep_alive: SOLTA }, 120000); } catch (_) {}
}

/** Tira o modelo da memória da placa (para liberar a VRAM num jogo). */
async function descarregar(nomeModelo) {
  if (!nomeModelo) return;
  try { await _req('POST', '/api/generate', { model: nomeModelo, keep_alive: 0 }, 10000); } catch (_) {}
}

module.exports = { status, ultimoStatus, modelo, chama, textoJson, carregado, aquecer, descarregar, _reset: () => { _st = { online: false, modelos: [], t: 0 }; _visao.clear(); } };
