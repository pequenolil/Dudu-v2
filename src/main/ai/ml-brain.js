'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module ml-brain
 * @description Camada OPCIONAL de Machine Learning local do Du-Du (desligada por padrão: mlEnabled=false).
 *
 * Só carrega o modelo de embeddings (@huggingface/transformers, ONNX, CPU) em segundo plano quando o
 * usuário liga o switch "Machine Learning Local" (ou diz "ativar machine learning"); ao desligar, o modelo
 * é liberado da RAM. O cache do modelo fica em <userData>/ml-cache (não vai dentro do .exe).
 *
 * Recursos:
 *   - Roteador semântico: intents base + frases aprendidas (learned-intents.json). Similaridade >= 0.74
 *     executa o comando local direto, sem gastar tokens.
 *   - Auto-aprendizado: learnUserPhrase(frase, comandoInterno) quando a IA resolveu uma frase nova.
 *   - Filtro anti-print repetido + cache visual: shouldAnalyzeScreen(jogo, imageBuffer), visual-cache.json.
 *   - Memória episódica: rememberEvent / recallMemories (game-memories.json).
 *   - Gestão de VRAM: unloadOllama() descarrega o modelo do Ollama (keep_alive: 0) quando um jogo entra em foco.
 *
 * Arquivos de dados: AppData\Roaming\dudu-v2\{learned-intents,visual-cache,game-memories}.json
 */
const fs   = require('fs');
const path = require('path');
const { app, nativeImage } = require('electron');
const crypto = require('crypto');
const config = require('../config-store');
const X = require('../utils/extras');
const vsig = require('../utils/visual-signature');
const intents = require('./ml-intents');

const MODEL_ID   = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const SIM_MIN    = 0.74;      // similaridade mínima para executar localmente
const DUVIDA_MIN = 0.55;      // D3: entre DUVIDA_MIN e SIM_MIN pergunta "Você quis dizer …?"
const DUVIDA_MARGEM = 0.05;   // ...desde que o 2º colocado (outro comando) fique pelo menos isso abaixo
const CACHE_SIM = 0.92;       // D6: cache semântico de respostas do chat
const OLLAMA_URL = 'http://127.0.0.1:11434';

let _extractor = null;       // pipeline carregado (null = descarregado)
let _mlLocal = false;        // true: a linha separada falhou e o modelo roda no processo principal
let _loading = null;         // Promise do carregamento em andamento
let _tf = null;              // módulo @huggingface/transformers (import dinâmico: é ESM)
let _unsubCfg = null;
let _baseVecs = null;        // [{ cmd, frase, vec }] das intents base (calculado uma vez por carga)
let _baseP = null;
let _learned = null;         // { itens: [{ frase, cmd, vec, n, t }] }
let _visual = null;          // { jogos: { [jogo]: { ult: sig, t, hints: [{ sig, dica, n, t }] } } }
let _mem = null;             // { itens: [{ jogo, contexto, resumo, t, vec }] }
let _neg = null;             // D3: { itens: [{ frase, cmd, vec, t }] } — "não era isso"
let _resp = null;            // D6: { itens: [{ q, vec, resp, t }] }
let _ultSigMem = new Map();  // D1: última assinatura por "jogo" quando o ML está desligado (sem gravar em disco)
const _ouvintes = new Set(); // D5: progresso/erro do carregamento do modelo
const _timers = new Map();   // debounce de gravação por arquivo

/* ------------------------------------------------------------------ */
/*  Arquivos de dados (AppData\Roaming\dudu-v2)                        */
/* ------------------------------------------------------------------ */

function dataDir() {
  let d;
  try { d = process.env.DUDU_DADOS || path.join(app.getPath('appData'), 'dudu-v2'); } catch (_) { d = app.getPath('userData'); }   // DUDU_DADOS: Galeria sozinha (galeria-app)
  try { fs.mkdirSync(d, { recursive: true }); } catch (_e) { _avisaErro('ml-brain:60', _e); }
  return d;
}
const _file = (n) => path.join(dataDir(), n);

function _readJson(name, def) {
  try { return Object.assign({}, def, JSON.parse(fs.readFileSync(_file(name), 'utf8').replace(/^\uFEFF/, ''))); }
  catch (_) { return def; }
}

/* Grava com debounce (1,5 s) e de forma atômica (tmp + rename). */
function _save(name, getObj) {
  clearTimeout(_timers.get(name));
  _timers.set(name, setTimeout(() => {
    try {
      const f = _file(name), tmp = f + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(getObj()), 'utf8');
      fs.renameSync(tmp, f);
    } catch (e) { console.error('[ml-brain] gravar ' + name + ':', e.message); }
  }, 1500));
}

function _flushAll() {
  for (const t of _timers.values()) clearTimeout(t);
  _timers.clear();
  const w = (n, o) => { try { if (o) fs.writeFileSync(_file(n), JSON.stringify(o), 'utf8'); } catch (_e) { _avisaErro('ml-brain:85', _e); } };
  w('learned-intents.json', _learned); w('visual-cache.json', _visual); w('game-memories.json', _mem);
  w('learned-negatives.json', _neg); w('resp-cache.json', _resp);
}

const learned  = () => _learned || (_learned = _readJson('learned-intents.json', { itens: [] }));
const visual   = () => _visual  || (_visual  = _readJson('visual-cache.json', { jogos: {} }));
const memories = () => _mem     || (_mem     = _readJson('game-memories.json', { itens: [] }));
const negatives = () => _neg    || (_neg     = _readJson('learned-negatives.json', { itens: [] }));
const respCache = () => _resp   || (_resp    = _readJson('resp-cache.json', { itens: [] }));

/* ------------------------------------------------------------------ */
/*  Modelo de embeddings (opt-in)                                      */
/* ------------------------------------------------------------------ */

const isEnabled = () => config.get('mlEnabled', false) === true;
const isReady = () => !!_extractor;

/* ---- D5: progresso do download/carregamento e erro (o index.js mostra no tray) ---- */

/** fn({ tipo: 'carregando'|'progresso'|'pronto'|'erro', pct?, msg? }) -> unsubscribe */
function onStatus(fn) { _ouvintes.add(fn); return () => _ouvintes.delete(fn); }
function _status(ev) { for (const fn of _ouvintes) { try { fn(ev); } catch (_e) { _avisaErro('ml-brain:107', _e); } } }
let _ultimoStatus = { tipo: 'parado' };
const status = () => _ultimoStatus;

/** Carrega o modelo em segundo plano. Nunca rejeita: devolve true/false. Chamar de novo = "tentar de novo". */
function load() {
  if (_extractor) return Promise.resolve(true);
  if (_pausaMem) return Promise.resolve(false);   // passou do teto de RAM: volta sozinho quando a memória baixar
  if (_loading) return _loading;
  _loading = (async () => {
    const arquivos = new Map();   // arquivo -> { loaded, total }
    let ultPct = -1;
    const emite = (ev) => { _ultimoStatus = ev; _status(ev); };
    emite({ tipo: 'carregando', pct: 0 });
    const progresso = (p) => {
      if (!p || p.status !== 'progress' || !p.file || !p.total) return;
      arquivos.set(p.file, { loaded: +p.loaded || 0, total: +p.total || 0 });
      let l = 0, t = 0;
      for (const a of arquivos.values()) { l += a.loaded; t += a.total; }
      const pct = t ? Math.floor((l / t) * 100) : 0;
      if (pct >= ultPct + 5 || pct === 100) { ultPct = pct; emite({ tipo: 'progresso', pct }); }   // de 5 em 5%
    };
    const cacheDir = path.join(app.getPath('userData'), 'ml-cache');   // fora do .exe
    try {
      let ex = null;
      /* O modelo calcula travando a linha de execução (cada busca e cada imagem nova da galeria paravam o Du-Du):
       * roda na linha separada 'ml'. Se ela não abrir ou não carregar, volta para o jeito antigo, aqui mesmo. */
      if (!_mlLocal) {
        try {
          const rem = require('../utils/ia-remoto');
          await rem.ml.carregar({ modelo: MODEL_ID, cacheDir }, progresso);
          ex = Object.assign(async (t) => {
            try { return { data: await rem.ml.embed(t) }; }
            catch (e) {
              /* a linha caiu (ou abriu outra sem o modelo): carrega de novo; este cálculo devolve null */
              if ((e && e.morto) || /não carregado/.test(String(e && e.message))) { if (_extractor === ex) { _extractor = null; setTimeout(() => load().catch((e) => _avisaErro('ml-brain:142', e)), 1000); } }
              throw e;
            }
          }, { dispose: () => rem.ml.soltar(), remoto: true });
          try { require('../features/galeria/lentidao').nota('modelo de sentido: pronto na linha separada'); } catch (_e) { _avisaErro('ml-brain:146', _e); }
        } catch (e) {
          console.error('[ml-brain] a linha separada falhou, rodando no processo principal:', e && e.message);
          try { require('../features/galeria/lentidao').nota('modelo de sentido: a linha separada FALHOU, vai rodar no principal (trava) — ' + ((e && (e.stack || e.message)) || e)); } catch (_e) { _avisaErro('ml-brain:149', _e); }
          _mlLocal = true;
          try { require('../utils/ia-remoto').linha('ml').encerrar(); } catch (_e) { _avisaErro('ml-brain:151', _e); }
        }
      }
      if (!ex) {
        _tf = _tf || await import('@huggingface/transformers');
        _tf.env.cacheDir = cacheDir;
        _tf.env.allowLocalModels = false;
        ex = await _tf.pipeline('feature-extraction', MODEL_ID, { dtype: 'q8', progress_callback: progresso });
      }
      if (!isEnabled()) { try { if (ex && ex.dispose) await ex.dispose(); } catch (_e) { _avisaErro('ml-brain:160', _e); } emite({ tipo: 'parado' }); return false; }   // desligado durante o download
      _extractor = ex;
      _baseP = null; _baseVecs = null;
      emite({ tipo: 'pronto', pct: 100 });
      return true;
    } catch (e) {
      console.error('[ml-brain] não consegui carregar o modelo:', e && e.message);
      _extractor = null;
      const offline = /fetch|network|ENOTFOUND|ECONN|ETIMEDOUT|getaddrinfo/i.test(String(e && e.message));
      emite({ tipo: 'erro', msg: offline ? 'Sem internet para baixar o modelo (~120 MB).' : 'Não consegui carregar o modelo de ML local.' });
      return false;
    } finally { _loading = null; }
  })();
  return _loading;
}

/** Libera o modelo da RAM. */
async function unload() {
  const ex = _extractor;
  _extractor = null; _baseVecs = null; _baseP = null;
  try { if (ex && typeof ex.dispose === 'function') await ex.dispose(); } catch (_e) { _avisaErro('ml-brain:180', _e); }
}

/* Teto de RAM (features/hardware.js): solta o modelo sem desligar a opção; quando a memória baixa, carrega de novo */
let _pausaMem = false;
async function pausaMemoria(on) {
  on = !!on;
  if (on === _pausaMem) return;
  _pausaMem = on;
  if (on) await unload(); else if (isEnabled()) load().catch((e) => _avisaErro('ml-brain:189', e));
}
const pausadoMemoria = () => _pausaMem;

/** Liga/desliga (grava mlEnabled; o onChange carrega ou libera o modelo). */
function setEnabled(on) {
  config.set('mlEnabled', !!on);
  if (on) load().catch((e) => _avisaErro('ml-brain:196', e)); else unload().catch((e) => _avisaErro('ml-brain:196', e));
  return !!on;
}

function init() {
  if (_unsubCfg) return;
  try {
    _unsubCfg = config.onChange('mlEnabled', (v) => { if (v) load().catch((e) => _avisaErro('ml-brain:203', e)); else unload().catch((e) => _avisaErro('ml-brain:203', e)); });
  } catch (_e) { _avisaErro('ml-brain:204', _e); }
  if (isEnabled()) {
    // Inicialização assíncrona com delay de 3s para não travar a abertura da barra
    setTimeout(() => { load().catch((e) => _avisaErro('ml-brain:207', e)); }, 3000);
  }
}

function shutdown() {
  try { if (_unsubCfg) { _unsubCfg(); _unsubCfg = null; } } catch (_e) { _avisaErro('ml-brain:212', _e); }
  _flushAll();
  unload().catch((e) => _avisaErro('ml-brain:214', e));
}

/* ------------------------------------------------------------------ */
/*  Embeddings                                                         */
/* ------------------------------------------------------------------ */

/** @returns {Promise<Float32Array|null>} vetor normalizado (null se o modelo não estiver carregado) */
async function embed(text) {
  const t = String(text || '').trim().slice(0, 300);
  if (!t || !_extractor) return null;
  let fim = null;
  try { fim = require('../features/galeria/lentidao').medir('sentido: calcular (' + (_extractor.remoto ? 'linha separada' : 'NO PRINCIPAL') + ')'); } catch (_e) { _avisaErro('ml-brain:226', _e); }
  try {
    const out = await _extractor(t, { pooling: 'mean', normalize: true });
    return Float32Array.from(out.data);
  } catch (_) { return null; }
  finally { if (fim) fim(); }
}

/** Similaridade de cosseno (vetores já normalizados -> produto escalar). */
function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

const _pack = (v) => Array.from(v, (x) => Math.round(x * 10000) / 10000);

/* ------------------------------------------------------------------ */
/*  Roteador semântico + auto-aprendizado                              */
/* ------------------------------------------------------------------ */

/* Intents base (D4): curadas + geradas da lista REAL de comandos do app (extras.CATALOGO), via ml-intents.
 * Os vetores ficam em cache no disco (base-vecs.json), invalidado se o modelo ou as frases mudarem. */
const BASE_INTENTS = intents.todas(X.CATALOGO);
const _baseHash = () => crypto.createHash('sha1').update(MODEL_ID + JSON.stringify(BASE_INTENTS)).digest('hex');

async function _base() {
  if (_baseVecs) return _baseVecs;
  if (_baseP) return _baseP;
  const ex = _extractor;
  _baseP = (async () => {
    const hash = _baseHash();
    const disco = _readJson('base-vecs.json', { hash: '', itens: [] });
    if (disco.hash === hash && Array.isArray(disco.itens) && disco.itens.length) {
      _baseVecs = disco.itens.map((i) => ({ cmd: i.cmd, frase: i.frase, vec: Float32Array.from(i.vec) }));
      return _baseVecs;
    }
    const out = [];
    for (const it of BASE_INTENTS) {
      for (const f of it.frases) {
        const vec = await embed(f);
        if (!vec) return null;
        out.push({ cmd: it.cmd, frase: f, vec });
      }
    }
    if (ex !== _extractor) return null;   // descarregado no meio do cálculo
    _baseVecs = out;
    _save('base-vecs.json', () => ({ hash, itens: out.map((o) => ({ cmd: o.cmd, frase: o.frase, vec: _pack(o.vec) })) }));
    return out;
  })().finally(() => { _baseP = null; });
  return _baseP;
}

/** O comando interno é seguro (não mexe na energia do PC)? */
function _seguro(cmd) {
  try { return !!cmd && X.comandoSeguro(cmd); } catch (_) { return false; }
}

/** Esta frase já foi marcada como "não era esse comando"? */
function _negado(v, cmd) {
  for (const n of negatives().itens) {
    if (n.cmd === cmd && n.vec && cosine(v, n.vec) >= 0.9) return true;
  }
  return false;
}

/**
 * Classifica a frase contra as intents (base + aprendidas), ignorando pares negados.
 * @returns {Promise<{ best: object|null, segundo: object|null }>}  best/segundo = { cmd, score, fonte, frase }
 *   segundo = melhor candidato de OUTRO comando (para a margem da dúvida)
 */
async function _classifica(texto) {
  if (!isEnabled() || !_extractor) return { best: null, segundo: null };
  const q = String(texto || '').trim();
  if (q.length < 3 || q.length > 160) return { best: null, segundo: null };
  const v = await embed(q);
  if (!v) return { best: null, segundo: null };
  const porCmd = new Map();   // cmd -> melhor candidato
  const considera = (c) => {
    if (_negado(v, c.cmd)) return;
    const cur = porCmd.get(c.cmd);
    if (!cur || c.score > cur.score) porCmd.set(c.cmd, c);
  };
  for (const b of (await _base()) || []) considera({ cmd: b.cmd, score: cosine(v, b.vec), fonte: 'base', frase: b.frase });
  for (const l of learned().itens) {
    if (l.vec) considera({ cmd: l.cmd, score: cosine(v, l.vec), fonte: 'aprendida', frase: l.frase, _ref: l });
  }
  const ord = Array.from(porCmd.values()).filter((c) => _seguro(c.cmd)).sort((a, b) => b.score - a.score);
  return { best: ord[0] || null, segundo: ord[1] || null };
}

/**
 * Roteador semântico: acha o comando local mais parecido com a frase (intents base + aprendidas).
 * @param {string} texto
 * @returns {Promise<{ cmd: string, score: number, fonte: 'base'|'aprendida', frase: string }|null>}
 */
async function routeIntent(texto) {
  const { best } = await _classifica(texto);
  if (!best || best.score < SIM_MIN) return null;
  if (best._ref) { best._ref.n = (best._ref.n || 1) + 1; best._ref.t = Date.now(); _save('learned-intents.json', learned); }
  delete best._ref;
  return best;
}

/**
 * D3: roteamento com faixa de dúvida.
 * @returns {Promise<{ tipo: 'executar'|'duvida', cmd: string, score: number }|null>}
 *   executar: score >= SIM_MIN;  duvida: DUVIDA_MIN <= score < SIM_MIN e margem >= DUVIDA_MARGEM sobre o 2º comando
 */
async function avaliaIntent(texto) {
  const { best, segundo } = await _classifica(texto);
  if (!best) return null;
  if (best.score >= SIM_MIN) {
    if (best._ref) { best._ref.n = (best._ref.n || 1) + 1; best._ref.t = Date.now(); _save('learned-intents.json', learned); }
    return { tipo: 'executar', cmd: best.cmd, score: best.score };
  }
  if (best.score >= DUVIDA_MIN && (!segundo || best.score - segundo.score >= DUVIDA_MARGEM)) {
    return { tipo: 'duvida', cmd: best.cmd, score: best.score };
  }
  return null;
}

/** D3: o usuário disse "não" para "Você quis dizer X?" — guarda o exemplo negativo. */
async function learnNegative(frase, cmd) {
  if (!isEnabled() || !_extractor) return false;
  const f = String(frase || '').trim().slice(0, 160), c = String(cmd || '').trim();
  if (!f || !c) return false;
  const vec = await embed(f);
  if (!vec) return false;
  const N = negatives();
  N.itens.push({ frase: f, cmd: c, vec: _pack(vec), t: Date.now() });
  if (N.itens.length > 300) N.itens.splice(0, N.itens.length - 300);
  _save('learned-negatives.json', negatives);
  return true;
}

/**
 * Auto-aprendizado: a IA resolveu uma frase que o regex não pegou, mapeando-a para uma ação local conhecida.
 * Guarda frase + vetor; da próxima vez (similaridade >= 0.74) roda direto, sem gastar tokens.
 * @param {string} fraseUsuario
 * @param {string} comandoInterno  texto do comando que o execLocal executou (ex.: "abrir diário")
 * @returns {Promise<boolean>} true se gravou/reforçou
 */
async function learnUserPhrase(fraseUsuario, comandoInterno) {
  if (!isEnabled() || !_extractor) return false;
  const frase = String(fraseUsuario || '').trim().replace(/\s+/g, ' ');
  const cmd = String(comandoInterno || '').trim();
  if (frase.length < 4 || frase.length > 160 || !cmd || cmd.length > 160 || !_seguro(cmd)) return false;
  if (X.norm(frase) === X.norm(cmd)) return false;   // já era o próprio comando
  const vec = await embed(frase);
  if (!vec) return false;
  const L = learned();
  for (const l of L.itens) {   // quase igual a uma já guardada: só reforça
    if (l.cmd === cmd && l.vec && cosine(vec, l.vec) >= 0.95) { l.n = (l.n || 1) + 1; l.t = Date.now(); _save('learned-intents.json', learned); return true; }
  }
  L.itens.push({ frase, cmd, vec: _pack(vec), n: 1, t: Date.now() });
  if (L.itens.length > 400) {   // mantém as mais usadas / recentes
    L.itens.sort((a, b) => (b.n || 1) - (a.n || 1) || (b.t || 0) - (a.t || 0));
    L.itens.length = 400;
  }
  _save('learned-intents.json', learned);
  return true;
}

/**
 * Aprendizado específico para frases de voz: registra a transcrição como um intent treinável.
 * Chamado quando um comando originado por voz é executado com sucesso.
 * @param {string} fraseVoz     texto da transcrição de voz
 * @param {string} comandoExec  comando que foi executado (ex.: "abrir diário", "ligar mixer")
 * @returns {Promise<boolean>} true se gravou
 */
async function learnVoicePhrase(fraseVoz, comandoExec) {
  return learnUserPhrase(fraseVoz, comandoExec);
}

/* ------------------------------------------------------------------ */
/*  Filtro anti-print repetido + cache visual                          */
/* ------------------------------------------------------------------ */

const SAME_MAX_DIFF = 6;             // diferença média (0-255) abaixo disso = tela praticamente igual
const HINT_MAX_DIFF = 10;            // diferença média abaixo disso = mesma situação já catalogada
const HINT_TTL = 14 * 24 * 3600 * 1000;

/** Assinatura visual compacta (Uint8Array de 144 níveis de cinza) — agora em utils/visual-signature (D1). */
function visualSignature(imageBuffer) { return vsig.signature(imageBuffer); }

const _arr = (s) => Array.from(s);

/**
 * Filtro anti-print repetido. Decide se vale enviar o print à IA.
 * D1: o filtro "tela igual" roda SEMPRE (não depende do ML); o reaproveitamento de dicas antigas
 * ('cache-visual') só com o ML ligado E opts.usarDicas !== false — comentários livres (tela, veja comigo)
 * passam usarDicas: false para não repetir piadas antigas.
 * @param {string} jogo
 * @param {Buffer|string} imageBuffer  JPEG/PNG (Buffer) ou base64
 * @param {{ usarDicas?: boolean }} [opts]
 * @returns {{ analisar: boolean, motivo: string, dica?: string, sig?: number[] }}
 *   motivo: 'sem-assinatura' | 'tela-igual' | 'cache-visual' | 'novo'
 */
function shouldAnalyzeScreen(jogo, imageBuffer, opts = {}) {
  const sig = vsig.signature(imageBuffer);
  if (!sig) return { analisar: true, motivo: 'sem-assinatura' };
  const nome = String(jogo || 'geral').toLowerCase().slice(0, 60);
  const agora = Date.now();
  if (!isEnabled()) {   // sem ML: só o filtro de tela igual, em memória (nada vai para o disco)
    const anterior = _ultSigMem.get(nome);
    _ultSigMem.set(nome, sig);
    if (anterior && vsig.diff(sig, anterior) < SAME_MAX_DIFF) return { analisar: false, motivo: 'tela-igual' };
    return { analisar: true, motivo: 'novo', sig: _arr(sig) };
  }
  const V = visual();
  const j = V.jogos[nome] || (V.jogos[nome] = { ult: null, t: 0, hints: [] });
  const anterior = j.ult;
  j.ult = _arr(sig); j.t = agora;
  _save('visual-cache.json', visual);
  if (anterior && vsig.diff(sig, anterior) < SAME_MAX_DIFF) return { analisar: false, motivo: 'tela-igual' };
  if (opts.usarDicas !== false) {
    j.hints = (j.hints || []).filter((h) => agora - (h.t || 0) < HINT_TTL);
    let best = null, bd = HINT_MAX_DIFF;
    for (const h of j.hints) { const d = vsig.diff(sig, h.sig); if (d < bd) { bd = d; best = h; } }
    if (best) { best.n = (best.n || 1) + 1; best.t = agora; return { analisar: false, motivo: 'cache-visual', dica: best.dica, sig: _arr(sig) }; }
  }
  return { analisar: true, motivo: 'novo', sig: _arr(sig) };
}

/** Cataloga a dica que a IA deu para esta tela (reaproveitada quando a situação se repete). */
function rememberVisualHint(jogo, sig, dica) {
  if (!isEnabled() || !sig || !dica) return;
  const nome = String(jogo || 'geral').toLowerCase().slice(0, 60);
  const j = visual().jogos[nome]; if (!j) return;
  j.hints = j.hints || [];
  j.hints.push({ sig: Array.from(sig), dica: String(dica).slice(0, 300), n: 1, t: Date.now() });
  if (j.hints.length > 40) { j.hints.sort((a, b) => (b.n || 1) - (a.n || 1) || (b.t || 0) - (a.t || 0)); j.hints.length = 40; }
  _save('visual-cache.json', visual);
}

/* ------------------------------------------------------------------ */
/*  Memória episódica de jogos                                         */
/* ------------------------------------------------------------------ */

/**
 * Guarda um episódio ("na última run de Hades você morreu no chefe 2").
 * @param {string} jogo
 * @param {string} contexto  situação (ex.: "ARAM Mayhem, Ahri, morreu 3x")
 * @param {string} resumo    o que vale lembrar
 */
async function rememberEvent(jogo, contexto, resumo) {
  if (!isEnabled()) return false;
  const j = String(jogo || '').trim().slice(0, 60), c = String(contexto || '').trim().slice(0, 200), r = String(resumo || '').trim().slice(0, 300);
  if (!j || !r) return false;
  const vec = _extractor ? await embed(j + '. ' + c + '. ' + r) : null;
  const M = memories();
  M.itens.push({ jogo: j.toLowerCase(), contexto: c, resumo: r, t: Date.now(), vec: vec ? _pack(vec) : null });
  if (M.itens.length > 300) M.itens.splice(0, M.itens.length - 300);
  _save('game-memories.json', memories);
  return true;
}

/* ---- Regras de quando uma lembrança pode ser citada (conserto do "3 a 7" do Rocket League) ----
 *  - a mesma lembrança volta no máximo 1x a cada 3 dias (derrota: 1x a cada 7 dias) e nunca 2x na sessão;
 *  - derrota só raramente (15% das vezes em que poderia), e o prompt pede para usar só como incentivo;
 *  - "esquece essa partida" marca a última como esquecida; "esquece as derrotas" desliga as derrotas
 *    (config lembrancas.semDerrotas; "pode lembrar das derrotas" volta). Nada é apagado do arquivo. */
const LEMBRA_INTERVALO = 3 * 24 * 3600 * 1000;
const RUIM_INTERVALO = 7 * 24 * 3600 * 1000;
const RUIM_CHANCE = 0.15;
const RE_RUIM = /\b(?:derrota|perd(?:eu|emos|i|endo|eram)|morreu|morri|morremos|tomamos|tomou|levamos|levou de|apanh|n[aã]o deu)/i;
let _sorte = Math.random;
const ehRuim = (m) => RE_RUIM.test(String((m && m.resumo) || ''));
const semDerrotas = () => config.get('lembrancas.semDerrotas', false) === true;

/** A lembrança `m` ({ resumo, ofT?, esquecida? }) pode ser oferecida agora? Também serve para games.ultimaSessao. */
function lembrancaCitavel(m, agora = Date.now()) {
  if (!m || !m.resumo || m.esquecida) return false;
  const ruim = ehRuim(m);
  if (ruim && semDerrotas()) return false;
  if (m.ofT && agora - m.ofT < (ruim ? RUIM_INTERVALO : LEMBRA_INTERVALO)) return false;
  if (ruim && _sorte() >= RUIM_CHANCE) return false;
  return true;
}

/** Texto para o prompt: derrota vem com o aviso de só usar para incentivar. */
function lembrancaTexto(m) {
  const r = String((m && m.resumo) || '').trim();
  return ehRuim(m) ? r + ' (foi uma derrota: se citar, só para animar, sem repetir o placar e nunca para zoar)' : r;
}

/**
 * Lembranças mais parecidas com a consulta (para callbacks de partidas/runs anteriores), já filtradas pelas regras
 * acima. As devolvidas ficam marcadas como oferecidas (ofT) para não voltarem tão cedo.
 * @param {string} jogo
 * @param {string} query
 * @param {number} [topK=2]
 * @returns {Promise<Array<{ contexto: string, resumo: string, t: number, score: number, ruim: boolean, texto: string }>>}
 */
async function recallMemories(jogo, query, topK = 2) {
  if (!isEnabled()) return [];
  const nome = String(jogo || '').toLowerCase().slice(0, 60);
  const agora = Date.now();
  const lista = memories().itens.filter((m) => m.jogo === nome && !m.esquecida);
  if (!lista.length) return [];
  const qv = _extractor ? await embed(String(jogo) + '. ' + String(query || '')) : null;
  const pont = lista.map((m) => ({
    m, contexto: m.contexto, resumo: m.resumo, t: m.t,
    score: qv && m.vec ? cosine(qv, m.vec) : (m.t / 1e13)   // sem vetor: as mais recentes
  }));
  pont.sort((a, b) => b.score - a.score);
  const out = pont.filter((x) => (!qv || x.score >= 0.3) && lembrancaCitavel(x.m, agora)).slice(0, Math.max(1, topK | 0));
  if (out.length) { for (const x of out) x.m.ofT = agora; _save('game-memories.json', memories); }
  return out.map((x) => ({ contexto: x.contexto, resumo: x.resumo, t: x.t, score: x.score, ruim: ehRuim(x.m), texto: lembrancaTexto(x.m) }));
}

/* "esquece essa partida": a lembrança que o Du-Du acabou de oferecer (até 3 h) ou, se nenhuma, a mais recente. */
const RECEM_OFERECIDA = 3 * 3600 * 1000;
function escolheLembranca(lista, agora = Date.now()) {
  const vivas = (lista || []).filter((m) => m && m.resumo && !m.esquecida);
  if (!vivas.length) return null;
  const recentes = vivas.filter((m) => m.ofT && agora - m.ofT < RECEM_OFERECIDA);
  if (recentes.length) return recentes.reduce((a, b) => ((b.ofT || 0) > (a.ofT || 0) ? b : a));
  return vivas.reduce((a, b) => ((b.t || 0) > (a.t || 0) ? b : a));
}
/** A lembrança de partida que "esquece essa partida" apagaria (o próprio objeto; não muda nada). */
const ultimaLembranca = () => escolheLembranca(memories().itens);
/** Marca como esquecida (nunca mais citada). Nada é apagado do arquivo. */
function marcaEsquecida(m) {
  if (!m) return false;
  m.esquecida = Date.now();
  _save('game-memories.json', memories);
  return true;
}

/* ------------------------------------------------------------------ */
/*  D6: cache semântico de respostas do chat (opcional, desligado)     */
/* ------------------------------------------------------------------ */

/* Perguntas que dependem do momento ou da tela nunca usam cache */
const RE_SEM_CACHE = /\b(?:hora|horas|horario|data|dia|hoje|agora|amanh|ontem|semana|m[eê]s|ano|tempo|clima|chuva|previs|tela|print|isso|aqui|ultim|pre[cç]o|cota[cç]|placar|jogo de hoje|not[ií]cia)/i;
const RESP_TTL = 7 * 24 * 3600 * 1000;
const cacheRespostasOn = () => isEnabled() && config.get('mlCacheRespostas', false) === true;

/** Resposta guardada para uma pergunta praticamente igual (similaridade >= 0.92). */
async function cacheBusca(pergunta) {
  if (!cacheRespostasOn() || !_extractor) return null;
  const q = String(pergunta || '').trim();
  if (q.length < 8 || RE_SEM_CACHE.test(X.norm(q))) return null;
  const v = await embed(q);
  if (!v) return null;
  const agora = Date.now();
  let best = null, bs = CACHE_SIM;
  for (const it of respCache().itens) {
    if (!it.vec || agora - (it.t || 0) > RESP_TTL) continue;
    const sc = cosine(v, it.vec);
    if (sc >= bs) { bs = sc; best = it; }
  }
  return best ? best.resp : null;
}

async function cacheGuarda(pergunta, resposta) {
  if (!cacheRespostasOn() || !_extractor) return false;
  const q = String(pergunta || '').trim(), r = String(resposta || '').trim();
  if (q.length < 8 || !r || RE_SEM_CACHE.test(X.norm(q))) return false;
  const v = await embed(q);
  if (!v) return false;
  const C = respCache();
  const agora = Date.now();
  C.itens = C.itens.filter((it) => agora - (it.t || 0) <= RESP_TTL);
  C.itens.push({ q: q.slice(0, 160), vec: _pack(v), resp: r.slice(0, 1200), t: agora });
  if (C.itens.length > 300) C.itens.splice(0, C.itens.length - 300);
  _save('resp-cache.json', respCache);
  return true;
}

/* ------------------------------------------------------------------ */
/*  Gestão de VRAM do Ollama                                           */
/* ------------------------------------------------------------------ */

/** Descarrega os modelos ativos do Ollama (keep_alive: 0) para liberar a VRAM para o jogo. Nunca lança. */
async function unloadOllama() {
  try {
    const r = await fetch(OLLAMA_URL + '/api/ps', { signal: AbortSignal.timeout(2000) });
    const j = await r.json();
    const modelos = (j.models || []).map((m) => m.name || m.model).filter(Boolean);
    await Promise.all(modelos.map((model) =>
      fetch(OLLAMA_URL + '/api/generate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, keep_alive: 0 }), signal: AbortSignal.timeout(15000)
      }).catch((e) => _avisaErro('ml-brain:613', e))));
    return modelos;
  } catch (_) { return []; }
}

module.exports = {
  MODEL_ID, SIM_MIN, DUVIDA_MIN, DUVIDA_MARGEM, BASE_INTENTS,
  init, shutdown, load, unload, setEnabled, isEnabled, isReady, onStatus, status,
  embed, cosine,
  routeIntent, avaliaIntent, learnUserPhrase, learnVoicePhrase, learnNegative,
  cacheBusca, cacheGuarda,
  visualSignature, shouldAnalyzeScreen, rememberVisualHint,
  rememberEvent, recallMemories, lembrancaCitavel, lembrancaTexto, escolheLembranca, ultimaLembranca, marcaEsquecida, ehRuim,
  _testeLembrancas: { sorte: (f) => { _sorte = f || Math.random; }, memorias: () => memories() },
  unloadOllama, pausaMemoria, pausadoMemoria
};
