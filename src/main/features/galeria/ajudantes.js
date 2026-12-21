'use strict';
/**
 * @module galeria/ajudantes
 * @description Ajudantes grátis da nuvem para marcar a Galeria. Com um deles ligado, a IA local (WD Tagger/Ollama) NÃO
 * roda (pedido do Lucas: ela pesa no PC) — o marcador para e solta a placa; com os dois desligados, ela volta:
 *
 *  - Gemini (cota grátis do dia): só os modelos Flash-Lite, várias imagens por pedido (galeria.ajuda.geminiLote, 1–8,
 *    padrão 4), um pedido a cada ~5 s (o plano grátis aceita ~15 por minuto). Para quando chega perto do limite do dia
 *    de cada modelo (deixa galeria.ajuda.geminiReserva pedidos, padrão 40, para a conversa do Du-Du) ou quando o Google
 *    diz que acabou; volta sozinho depois da meia-noite do Pacífico (quando o Google zera a cota).
 *  - NVIDIA (build.nvidia.com, chave ai.nvidia.key): sem cota por dia, ~40 pedidos por minuto; aqui no máximo ~30
 *    (um a cada 2 s), uma imagem por pedido. Modelo: galeria.ajuda.nvidiaModelo, ou o primeiro da lista que existir.
 *    Os termos da NVIDIA dizem que o acesso grátis é para desenvolvimento e testes.
 *
 * O que eles pegam, nessa ordem (das mais antigas para as mais novas; marcador.ocupados impede que dois peguem a mesma): 1) imagens sem marcação; 2) fotos que o WD marcou mal (fotoPend); 3) descrições
 * que ficaram para o Ollama (descPend) — aí só a descrição entra, as tags do WD ficam.
 *
 *   ligar(qual, on) / estado() / iniciar() / parar() / salvarChaveNvidia(k)
 */
const banco = require('./banco');

const _lazy = (f) => { let m = null; return () => { if (m) return m; const x = f(); if (x && Object.keys(x).length) m = x; return x; }; };
const config = _lazy(() => require('../../config-store'));
const marcador = _lazy(() => require('./marcador'));
const gemini = _lazy(() => require('../../ai/gemini-client'));
const _emJogo = () => { try { return require('../../game/game-overlay').isGameMode(); } catch (_) { return false; } };

const GEMINI_MODELOS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const NVIDIA_MODELOS = ['mistralai/mistral-small-4-119b-2603', 'nvidia/nemotron-nano-12b-v2-vl', 'meta/llama-3.2-11b-vision-instruct'];
/* a NVIDIA aposenta modelos (410 "end of life"): o resto da fila vem da lista de modelos da conta, nesta preferência */
const NVIDIA_VISAO_PREF = [/mistral-small/i, /nemotron.*-vl/i, /gemma-3-12b/i, /cosmos-reason/i, /nemotron.*omni/i, /llama-4-maverick/i, /llama-4-scout/i, /qwen.*vl/i, /gemma-3/i, /pixtral/i, /llama-3\.2-\d+b-vision/i, /phi-4-multimodal/i, /(-vl\b|vision|-vlm)/i];
const NVIDIA_MODELS_URL = 'https://integrate.api.nvidia.com/v1/models';
const NVIDIA_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const PAUSA_GEMINI_MS = 5000, PAUSA_NVIDIA_MS = 2000;
const ERROS_PARA_PAUSAR = 8;

let _fetch = (...a) => fetch(...a);
let _dorme = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t.unref) t.unref(); });
let _agora = () => Date.now();

const _dia = () => new Date(_agora()).toLocaleDateString('sv-SE', { timeZone: 'America/Los_Angeles' });
function _meiaNoitePT() {
  const pt = new Date(new Date(_agora()).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const falta = (24 * 3600 - (pt.getHours() * 3600 + pt.getMinutes() * 60 + pt.getSeconds())) * 1000;
  return _agora() + Math.max(60000, falta) + 5 * 60000;
}

const AJ = {};
for (const id of ['gemini', 'nvidia']) AJ[id] = { id, rodando: false, parar: false, pausaAte: 0, motivo: '', erro: '', erroN: 0, seguidos: 0, hoje: { dia: '', imagens: 0, pedidos: 0 }, total: 0, modelo: '' };

const ligado = (id) => config().get('galeria.ajuda.' + id, false) === true;
const _loteGemini = () => { const v = Math.round(+config().get('galeria.ajuda.geminiLote', 4)); return Number.isFinite(v) ? Math.max(1, Math.min(8, v)) : 4; };
const _reservaGemini = () => { const v = Math.round(+config().get('galeria.ajuda.geminiReserva', 40)); return Number.isFinite(v) ? Math.max(0, Math.min(400, v)) : 40; };
const _temGemini = () => { const k = config().get('ai.gemini.key', ''); return Array.isArray(k) ? k.some((x) => String(x).trim()) : !!String(k || '').trim(); };
const _chaveNvidia = () => String(config().get('ai.nvidia.key', '') || '').trim();
const _tem = (id) => (id === 'gemini' ? _temGemini() : !!_chaveNvidia());

function _conta(a, imagens) {
  if (a.hoje.dia !== _dia()) a.hoje = { dia: _dia(), imagens: 0, pedidos: 0 };
  a.hoje.pedidos++; a.hoje.imagens += imagens; a.total += imagens;
}

/** Modelos Flash-Lite com cota sobrando hoje (deixando a reserva para a conversa). */
function _geminiLivres() {
  const reserva = _reservaGemini();
  return GEMINI_MODELOS.filter((m) => {
    let c = { uso: 0, limite: 0, bloqueadoAte: 0 };
    try { c = gemini().cotaHoje(m); } catch (_) {}
    if (c.bloqueadoAte > _agora()) return false;
    return !(c.limite > 0) || c.uso < c.limite - reserva;
  });
}
/** Quantos pedidos ainda cabem hoje no Gemini (pelos limites conhecidos; null se não souber). */
function _geminiRestam() {
  const reserva = _reservaGemini();
  let n = 0;
  for (const m of GEMINI_MODELOS) {
    let c; try { c = gemini().cotaHoje(m); } catch (_) { return null; }
    if (!(c.limite > 0)) return null;
    if (c.bloqueadoAte > _agora()) continue;
    n += Math.max(0, c.limite - reserva - c.uso);
  }
  return n;
}

/* ---------- o que pegar ---------- */
const _falhouAj = (i, id) => (i.ajFalhou && i.ajFalhou[id]) >= 2;
function _escolhe(n, id) {
  const ocup = marcador().ocupados;
  const sem = [], foto = [], desc = [];
  for (const i of banco.todos()) {
    if (i.semMini || ocup.has(i.id) || _falhouAj(i, id)) continue;
    if (!i.ia) { if (!(i.iaFalhou >= 2)) sem.push(i); }
    else if (i.ia.por === 'wd' && i.ia.fotoPend) foto.push(i);
    else if (i.ia.por === 'wd' && i.ia.descPend && !(i.ia.descFalhou >= 2)) desc.push(i);
  }
  const velhas = (a, b) => (a.add || 0) - (b.add || 0);
  const out = [];
  for (const l of [sem, foto, desc]) { if (out.length >= n) break; l.sort(velhas); for (const i of l) { if (out.length >= n) break; out.push(i); } }
  return out;
}

/** Grava o resultado: sem marcação ou foto → a marcação inteira; só faltava a descrição → só a descrição. */
async function _grava(i, ia, id, modelo) {
  const m = marcador();
  if (i.ia && i.ia.por === 'wd' && !i.ia.fotoPend && i.ia.descPend) {
    if (!ia.desc) return false;
    i.ia.desc = ia.desc; delete i.ia.descPend; delete i.ia.descFalhou; i.ia.descPor = id;
    banco.poe(i);
    return true;
  }
  const classe = i.ia && i.ia.classe;
  ia.t = _agora(); ia.por = id; ia.modelo = modelo;
  if (i.ia && i.ia.wdVisto) { ia.wdVisto = true; if (classe) ia.classe = classe; }
  await m._salvaIa(i, ia);
  return true;
}
const _sozinhas = new Set();   // ids que o Gemini vai ver uma por pedido (estavam num lote recusado pelo filtro)
function _falhou(i, id) { i.ajFalhou = Object.assign({}, i.ajFalhou, { [id]: ((i.ajFalhou && i.ajFalhou[id]) || 0) + 1 }); banco.poe(i); }

/* ---------- Gemini: várias por pedido ---------- */
const _promptLote = (n) => marcador().PROMPT.replace('Olhe a imagem e responda SÓ com JSON neste formato:',
  'Você vai receber ' + n + ' imagens, numeradas na ordem em que chegaram. Para CADA uma, faça o JSON abaixo, e responda SÓ com {"imagens":[ ... ]} com os ' + n + ' objetos na mesma ordem das imagens. Formato de cada objeto:');
function _lerLote(txt, n) {
  const s = String(txt || '');
  let j = null;
  try { j = JSON.parse(s); } catch (_) { const a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a >= 0 && b > a) { try { j = JSON.parse(s.slice(a, b + 1)); } catch (_e) { j = null; } } }
  if (!j) { const a = s.indexOf('['), b = s.lastIndexOf(']'); if (a >= 0 && b > a) { try { j = { imagens: JSON.parse(s.slice(a, b + 1)) }; } catch (_) { j = null; } } }
  const l = j && (Array.isArray(j) ? j : Array.isArray(j.imagens) ? j.imagens : null);
  if (!l) return null;
  const m = marcador();
  return Array.from({ length: n }, (_, k) => (l[k] && typeof l[k] === 'object' ? m._parse(JSON.stringify(l[k])) : null));
}

async function _rodadaGemini(a) {
  if (!_geminiLivres().length) { a.pausaAte = _meiaNoitePT(); a.motivo = 'cota'; return; }
  let lote = _escolhe(_loteGemini(), 'gemini');
  const sozinha = lote.find((i) => _sozinhas.has(i.id));   // estava num lote que o filtro recusou: vai sozinha para achar a culpada
  if (sozinha) lote = [sozinha];
  if (!lote.length) { a.motivo = 'em-dia'; a.pausaAte = _agora() + 60000; return; }
  const m = marcador();
  for (const i of lote) m.ocupados.add(i.id);
  try {
    const imgs = [], itens = [];
    for (const i of lote) { const b = await m._jpeg(i).catch(() => null); if (b) { imgs.push(b); itens.push(i); } else { i.semMini = true; banco.poe(i); } }
    if (!itens.length) return;
    let txt;
    try {
      txt = await gemini().call(itens.length > 1 ? _promptLote(itens.length) : m.PROMPT,
        [{ role: 'user', content: itens.length > 1 ? 'Catalogue estas ' + itens.length + ' imagens.' : 'Catalogue esta imagem.' }],
        { images: imgs, json: true, modelos: _geminiLivres(), maxTokens: 300 + 260 * itens.length, mediaResolution: 'MEDIA_RESOLUTION_LOW', tarefa: 'visao' });
    } catch (e) {
      const msg = String((e && e.message) || e);
      a.erro = msg.slice(0, 200);
      if (/filtro de segurança/i.test(msg)) {   // uma imagem do lote o Google não aceita: separa, sem travar a fila
        if (itens.length > 1) for (const i of itens) _sozinhas.add(i.id);
        else { _sozinhas.delete(itens[0].id); _falhou(itens[0], 'gemini'); _falhou(itens[0], 'gemini'); console.warn('[ajudantes] gemini: o filtro do Google recusou ' + (itens[0].nome || itens[0].id) + ' (fica para a NVIDIA)'); }
        a.motivo = ''; return;
      }
      if (/por hoje/i.test(msg)) { a.pausaAte = _meiaNoitePT(); a.motivo = 'cota'; return; }
      if (/limite|429/i.test(msg)) { a.pausaAte = _agora() + 65000; a.motivo = 'minuto'; return; }
      if (/geminiKey|não foi aceita/i.test(msg)) { a.pausaAte = _agora() + 30 * 60000; a.motivo = 'chave'; return; }
      a.pausaAte = _agora() + 30000; a.motivo = 'erro'; a.erroN++;
      if (++a.seguidos >= ERROS_PARA_PAUSAR) { a.pausaAte = _agora() + 10 * 60000; a.seguidos = 0; }
      return;
    }
    _conta(a, 0);
    const lidas = itens.length > 1 ? _lerLote(txt, itens.length) : [m._parse(txt)];
    let ok = 0;
    for (let k = 0; k < itens.length; k++) {
      const ia = lidas && lidas[k];
      _sozinhas.delete(itens[k].id);
      if (ia && await _grava(itens[k], ia, 'gemini', 'Gemini Flash-Lite')) ok++;
      else _falhou(itens[k], 'gemini');
    }
    a.hoje.imagens += ok; a.total += ok;
    if (ok) { a.seguidos = 0; a.erro = ''; a.motivo = ''; } else { a.erro = 'resposta fora do formato'; a.erroN++; }
    try { require('./index').aposMarcar(); } catch (_) {}
  } finally { for (const i of lote) m.ocupados.delete(i.id); }
}

/* ---------- NVIDIA: uma por pedido ---------- */
let _nvModelos = null;   // fila de modelos ainda não descartados (404)
let _nvDescartados = new Set();   // modelos que deram 404/410 nesta sessão
/** Fila de modelos com visão: o escolhido em galeria.ajuda.nvidiaModelo, ou os da conta (lista /models) na ordem de preferência. */
async function _nvLista() {
  const c = String(config().get('galeria.ajuda.nvidiaModelo', '') || '').trim();
  if (c && !_nvDescartados.has(c)) return [c];
  let ids = null;
  try {
    const r = await _fetch(NVIDIA_MODELS_URL, { headers: { authorization: 'Bearer ' + _chaveNvidia(), accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    const j = r.ok ? await r.json().catch(() => null) : null;
    if (j && Array.isArray(j.data)) ids = j.data.map((m) => String(m.id || '')).filter(Boolean);
  } catch (_) { /* sem lista: usa a fixa */ }
  const fila = [];
  const poe = (id) => { if (id && !_nvDescartados.has(id) && !fila.includes(id)) fila.push(id); };
  if (ids) {
    for (const m of NVIDIA_MODELOS) if (ids.includes(m)) poe(m);
    for (const re of NVIDIA_VISAO_PREF) for (const id of ids) if (re.test(id) && !/embed|rerank|guard|safety|parse|ocr|clip|reward/i.test(id) && !/reasoning/i.test(id)) poe(id);
    for (const re of NVIDIA_VISAO_PREF) for (const id of ids) if (re.test(id) && /reasoning/i.test(id)) poe(id);   // os que "pensam" gastam a resposta pensando: só no fim
    console.log('[ajudantes] nvidia: modelos com visão na conta: ' + (fila.slice(0, 6).join(', ') || 'nenhum'));
  } else for (const m of NVIDIA_MODELOS) poe(m);
  return fila;
}

async function _rodadaNvidia(a) {
  if (!_nvModelos || !_nvModelos.length) {
    _nvModelos = await _nvLista();
    if (!_nvModelos.length) { a.erro = 'nenhum modelo com visão disponível na conta'; a.pausaAte = _agora() + 6 * 3600000; a.motivo = 'sem-modelo'; _nvModelos = null; return; }
  }
  const [i] = _escolhe(1, 'nvidia');
  if (!i) { a.motivo = 'em-dia'; a.pausaAte = _agora() + 60000; return; }
  const m = marcador();
  m.ocupados.add(i.id);
  try {
    const b64 = await m._jpeg(i).catch(() => null);
    if (!b64) { i.semMini = true; banco.poe(i); return; }
    const modelo = _nvModelos[0];
    a.modelo = modelo;
    let res, data;
    try {
      res = await _fetch(NVIDIA_URL, {
        method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', authorization: 'Bearer ' + _chaveNvidia() },
        body: JSON.stringify({ model: modelo, max_tokens: 700, temperature: 0.2, stream: false,
          messages: [{ role: 'system', content: m.PROMPT }, { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64 } }, { type: 'text', text: 'Catalogue esta imagem.' }] }] }),
        signal: AbortSignal.timeout(90000)
      });
      data = await res.json().catch(() => null);
    } catch (_) { a.erro = 'sem conexão com a NVIDIA'; a.pausaAte = _agora() + 30000; a.motivo = 'erro'; return; }
    const em = String((data && (data.detail || (data.error && (data.error.message || data.error)) || data.title)) || '').slice(0, 200);
    if (res.status === 401 || res.status === 403) { a.erro = 'a chave da NVIDIA não foi aceita' + (em ? ' (' + em + ')' : ''); a.pausaAte = _agora() + 30 * 60000; a.motivo = 'chave'; return; }
    if (res.status === 404 || res.status === 410 || /end of life|no longer available|deprecated/i.test(em) || (res.status === 400 && /model|not found|does not exist/i.test(em))) {
      _nvModelos.shift(); _nvDescartados.add(modelo); a.erro = 'modelo ' + modelo + ' não disponível (' + res.status + ')';
      console.warn('[ajudantes] nvidia: ' + modelo + ' saiu do ar (' + res.status + '); próximo: ' + (_nvModelos[0] || 'nenhum'));
      if (!_nvModelos.length) { a.pausaAte = _agora() + 6 * 3600000; a.motivo = 'sem-modelo'; _nvModelos = null; }
      return;
    }
    if (res.status === 429) { a.pausaAte = _agora() + 60000; a.motivo = 'minuto'; a.erro = 'limite por minuto'; return; }
    if (!res.ok) {
      a.erro = 'NVIDIA ' + res.status + (em ? ': ' + em : ''); a.erroN++; a.motivo = 'erro';
      a.pausaAte = _agora() + (res.status >= 500 ? 20000 : 5000);
      if (res.status < 500) _falhou(i, 'nvidia');
      else if (_nvModelos.length > 1 && _nvModelos[0] === modelo) {   // fora do ar nesse modelo: tenta o próximo, este vai para o fim da fila
        _nvModelos.push(_nvModelos.shift());
        console.warn('[ajudantes] nvidia: ' + modelo + ' deu ' + res.status + '; tentando ' + _nvModelos[0]);
      }
      if (++a.seguidos >= ERROS_PARA_PAUSAR) { a.pausaAte = _agora() + 10 * 60000; a.seguidos = 0; }
      return;
    }
    _conta(a, 0);
    const ch = data && data.choices && data.choices[0];
    const ia = m._parse(String((ch && ch.message && ch.message.content) || ''));
    if (ia && await _grava(i, ia, 'nvidia', modelo)) { a.hoje.imagens++; a.total++; a.seguidos = 0; a.erro = ''; a.motivo = ''; }
    else { _falhou(i, 'nvidia'); a.erro = 'resposta fora do formato'; a.erroN++; }
    try { require('./index').aposMarcar(); } catch (_) {}
  } finally { m.ocupados.delete(i.id); }
}

/* ---------- laço ---------- */
/** Escreve no log quando o ajudante para por algum motivo (uma vez por motivo+erro, para não encher o log). */
function _registraPausa(a) {
  const chave = a.pausaAte > _agora() && a.motivo && a.motivo !== 'em-dia' ? a.motivo + '|' + a.erro : '';
  if (chave === (a._ultLog || '')) return;
  a._ultLog = chave;
  if (!chave) { console.log('[ajudantes] ' + a.id + ' voltou a marcar'); return; }
  const ate = new Date(a.pausaAte).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  console.warn('[ajudantes] ' + a.id + ' pausado (' + a.motivo + ') até ' + ate + (a.erro ? ': ' + a.erro : '') + (a.id === 'gemini' ? ' · usados hoje: ' + GEMINI_MODELOS.map((m) => m + ' ' + ((gemini().cotaHoje && gemini().cotaHoje(m).uso) || 0)).join(', ') : ''));
}
async function _laco(id) {
  const a = AJ[id];
  if (a.rodando) return;
  a.rodando = true; a.parar = false;
  try {
    while (!a.parar && ligado(id)) {
      if (!_tem(id)) { a.motivo = 'sem-chave'; break; }
      if (_emJogo()) { a.motivo = 'jogo'; await _dorme(30000); continue; }
      if (a.pausaAte > _agora()) { await _dorme(Math.min(a.pausaAte - _agora(), 60000)); continue; }
      const t0 = _agora();
      try { await (id === 'gemini' ? _rodadaGemini(a) : _rodadaNvidia(a)); }
      catch (e) { a.erro = 'erro interno: ' + String((e && e.message) || e).slice(0, 160); a.pausaAte = _agora() + 30000; }
      _registraPausa(a);
      const pausa = id === 'gemini' ? PAUSA_GEMINI_MS : PAUSA_NVIDIA_MS;
      const resta = pausa - (_agora() - t0);
      if (resta > 0) await _dorme(resta);
    }
  } finally { a.rodando = false; }
}

function iniciar() { for (const id of Object.keys(AJ)) if (ligado(id) && _tem(id)) _laco(id); }
function parar() { for (const a of Object.values(AJ)) a.parar = true; }

function ligar(id, on) {
  if (!AJ[id]) return { ok: false, msg: 'Ajudante desconhecido.' };
  config().set('galeria.ajuda.' + id, !!on);
  const a = AJ[id];
  if (on) {
    if (!_tem(id)) return { ok: false, msg: id === 'gemini' ? 'Falta a chave do Gemini nas configurações do Du-Du.' : 'Cole a chave da NVIDIA primeiro.' };
    a.pausaAte = 0; a.seguidos = 0; a.motivo = '';
    if (id === 'nvidia') _nvModelos = null;
    _laco(id);
  } else a.parar = true;
  /* com os dois desligados a IA local volta; ligado um, o marcador para e solta a placa */
  try { const m = marcador(); if (!algumLigado()) m.acorda(); else m._vigiar(); } catch (_) {}
  return { ok: true, estado: estado() };
}
/** Algum ajudante ligado e com chave: a IA local (WD/Ollama) fica desligada. */
function algumLigado() { return Object.keys(AJ).some((id) => ligado(id) && _tem(id)); }

function salvarChaveNvidia(k) {
  const v = String(k || '').trim();
  if (v && !/^nvapi-[\w-]{20,}$/.test(v)) return { ok: false, msg: 'Essa não parece uma chave da NVIDIA (começa com "nvapi-").' };
  config().set('ai.nvidia.key', v);
  AJ.nvidia.pausaAte = 0; AJ.nvidia.motivo = ''; _nvModelos = null; _nvDescartados = new Set();
  if (v) { try { require('../../ai/nvidia-sonda').agendar(5000); } catch (_) { /* sonda é extra */ } }
  if (v && ligado('nvidia')) _laco('nvidia');
  return { ok: true, msg: v ? 'Chave da NVIDIA guardada.' : 'Chave da NVIDIA apagada.' };
}

/** Chave do Gemini colada na janela da Galeria: só quando ainda não tem nenhuma (não troca a que a conversa usa). */
function salvarChaveGemini(k) {
  const v = String(k || '').trim();
  /* AIza… (formato antigo) ou AQ.… (a "chave de autenticação" que o AI Studio gera desde 2026) */
  if (!/^(?:AIza[\w-]{30,}|AQ\.[\w.-]{20,})$/.test(v)) return { ok: false, msg: 'Essa não parece uma chave do Gemini (começa com "AQ." ou "AIza").' };
  if (_temGemini()) return { ok: false, msg: 'Já tem uma chave do Gemini nas configurações do Du-Du.' };
  config().set('ai.gemini.key', v);
  AJ.gemini.pausaAte = 0; AJ.gemini.motivo = '';
  if (ligado('gemini')) { _laco('gemini'); try { marcador()._vigiar(); } catch (_) {} }
  return { ok: true, msg: 'Chave do Gemini guardada.' };
}

function estado() {
  const out = {};
  for (const [id, a] of Object.entries(AJ)) {
    if (a.hoje.dia !== _dia()) a.hoje = { dia: _dia(), imagens: 0, pedidos: 0 };
    out[id] = { ligado: ligado(id), temChave: _tem(id), rodando: a.rodando, motivo: a.motivo, pausaAte: a.pausaAte > _agora() ? a.pausaAte : 0,
      erro: a.erro, erroN: a.erroN, hoje: a.hoje.imagens, pedidosHoje: a.hoje.pedidos, total: a.total, modelo: a.modelo };
  }
  out.gemini.porPedido = _loteGemini();
  out.gemini.restamPedidos = _geminiRestam();
  out.gemini.restamImagens = out.gemini.restamPedidos == null ? null : out.gemini.restamPedidos * out.gemini.porPedido;
  return out;
}

module.exports = { iniciar, parar, ligar, estado, salvarChaveNvidia, salvarChaveGemini, algumLigado, GEMINI_MODELOS, NVIDIA_MODELOS,
  _teste: { setFetch: (f) => { _fetch = f; }, setDorme: (f) => { _dorme = f; }, setAgora: (f) => { _agora = f; }, AJ, _escolhe, _lerLote, _rodadaGemini, _rodadaNvidia, _geminiLivres, reset: () => { for (const a of Object.values(AJ)) Object.assign(a, { parar: true, pausaAte: 0, motivo: '', erro: '', erroN: 0, seguidos: 0, total: 0, hoje: { dia: '', imagens: 0, pedidos: 0 } }); _nvModelos = null; } } };
