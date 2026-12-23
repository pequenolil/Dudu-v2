'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module features/whisper-stt
 * @description Transcrição de voz LOCAL com Whisper (Xenova/whisper-small: codificador fp32 + decodificador q8) via @huggingface/transformers.
 *
 * - O renderer grava (MediaRecorder / escuta contínua), converte para PCM mono 16 kHz Float32 e manda os bytes por IPC.
 * - O modelo roda num PROCESSO SEPARADO (whisper-worker.js, prioridade abaixo do normal, só parte dos núcleos).
 *   Antes rodava aqui no processo principal: cada frase travava o mouse do PC inteiro (ver whisper-worker.js).
 *   É carregado sob demanda (1º uso baixa ~510 MB para <userData>/ml-cache; depois é offline), roda uma
 *   transcrição por vez e, depois de 30 s parado, o processo é fechado (a RAM volta toda).
 * - Nada de áudio é gravado em disco nem enviado para a internet (só o download do modelo, 1 vez) — EXCETO com a
 *   voz pela nuvem: com chave da Groq (ai.groq.key) e voz.nuvem ligado (padrão), a frase vai para o Whisper da Groq
 *   (grátis: ~2.000 frases/8 h de áudio por dia) e o modelo local nem carrega (~1 GB de RAM a menos). Se a Groq
 *   falhar (sem internet, cota), cai para o Whisper local como antes.
 *
 * Public surface:
 *   transcrever(bytes, { onProgress }) -> Promise<string>   texto em pt-BR ('' se não entendeu)
 *   pronto()                           -> boolean           modelo já está na RAM
 *   liberar()                          -> Promise<void>
 *   status()                           -> { modelo, carregado, carregando, ... } (comando "status voz")
 */
const path = require('path');
const os = require('os');
const { app, utilityProcess } = require('electron');
const { MODEL_ID } = require('./whisper-nucleo');

const SR = 16000;
const MAX_SEG = 60 * SR;      // no máximo 60 s por pedido
const MIN_SEG = 0.25 * SR;    // menos que isso nem tenta
const IDLE_MS = 30 * 1000;   // sem uso por 30 s: fecha o processo de voz (libera a RAM do modelo)
const IDLE_DUDU_MS = 10 * 1000;   // depois de ouvir "Dudu": fecha 10 s após a última frase (liberarLogo)
const RMS_SILENCIO = 0.0015;   // abaixo disso é silêncio/ruído de fundo: nem manda para o Whisper
const PICO_ALVO = 0.9;         // o pico do áudio é levado até aqui
const GANHO_MAX = 10;          // limite seguro: nunca amplifica mais que 10x (não vira só chiado)
/* Âncora de vocabulário: puxa o modelo para o português e para os nomes que o Du-Du usa. */
const INITIAL_PROMPT = 'Du-Du, Dudu, abrir diário, mixer de sons, Spotify, YouTube Music, Balatro, League of Legends, Rocket League, modo gamer, lembretes, pomodoro.';
let _ultErro = '', _ultMs = 0, _promptIgnorado = false;
/* + nomes dos jogos instalados (Steam/Epic): ajuda o Whisper a escrever "Balatro", "Hades II"… certinho */
let _promptCache = '', _promptAt = 0;
function _prompt() {
  if (_promptCache && Date.now() - _promptAt < 10 * 60_000) return _promptCache;
  let extra = '';
  try {
    const nomes = require('./game-launcher').appsIndex().filter((a) => a.steam || a.epic).map((a) => a.nome);
    extra = [...new Set(nomes)].slice(0, 25).join(', ');
  } catch (_e) { _avisaErro('whisper:47', _e); }
  _promptCache = (INITIAL_PROMPT + (extra ? ' Jogos: ' + extra + '.' : '')).slice(0, 600);
  _promptAt = Date.now();
  return _promptCache;
}

let _idleT = null;

/* ---- Voz pela nuvem (Whisper da Groq) ---- */
const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_MODELOS = ['whisper-large-v3', 'whisper-large-v3-turbo'];
let _nuvemPausa = 0, _nuvemUlt = '', _nuvemErro = '';
let _fetchNuvem = (...a) => fetch(...a);
function _nuvemLigada() {
  try {
    const config = require('../config-store');
    return config.get('voz.nuvem', true) !== false && !!String(config.get('ai.groq.key', '') || '').trim() && Date.now() >= _nuvemPausa;
  } catch (_) { return false; }
}
/** PCM Float32 16 kHz mono -> WAV 16 bits (o que a API aceita). */
function _wav(f32) {
  const n = f32.length, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, f32[i])); buf.writeInt16LE(v < 0 ? Math.round(v * 32768) : Math.round(v * 32767), 44 + i * 2); }
  return buf;
}
/** Transcreve pela Groq. null = não deu (aí usa o local). */
async function _transcreveNuvem(amostras, prompt) {
  const config = require('../config-store');
  const chave = String(config.get('ai.groq.key', '') || '').trim();
  const wav = _wav(amostras);
  for (const modelo of GROQ_MODELOS) {
    const t0 = Date.now();
    try {
      const fd = new FormData();
      fd.append('file', new Blob([wav], { type: 'audio/wav' }), 'fala.wav');
      fd.append('model', modelo); fd.append('language', 'pt'); fd.append('temperature', '0'); fd.append('response_format', 'json');
      if (prompt) fd.append('prompt', prompt.slice(0, 600));
      const r = await _fetchNuvem(GROQ_URL, { method: 'POST', headers: { authorization: 'Bearer ' + chave }, body: fd, signal: AbortSignal.timeout(20000) });
      const j = await r.json().catch(() => null);
      if (r.status === 401 || r.status === 403) { _nuvemErro = 'chave da Groq recusada'; _nuvemPausa = Date.now() + 30 * 60000; return null; }
      if (r.status === 429) { _nuvemErro = 'limite da Groq (429)'; _nuvemPausa = Date.now() + 2 * 60000; return null; }
      if (r.status === 404) { _nuvemErro = 'modelo ' + modelo + ' não existe mais'; continue; }
      if (!r.ok) { _nuvemErro = 'Groq ' + r.status + (j && j.error && j.error.message ? ': ' + String(j.error.message).slice(0, 120) : ''); return null; }
      _ultMs = Date.now() - t0; _nuvemUlt = modelo; _nuvemErro = ''; _ultErro = '';
      return String((j && j.text) || '').trim();
    } catch (e) {
      _nuvemErro = 'sem conexão com a Groq'; _nuvemPausa = Date.now() + 60000; return null;
    }
  }
  return null;
}

/** Buffer / Uint8Array / ArrayBuffer (vindo do IPC) -> Float32Array copiado e alinhado. null se inválido. */
function _paraFloat32(bytes) {
  let u8 = null;
  if (bytes instanceof ArrayBuffer) u8 = new Uint8Array(bytes);
  else if (ArrayBuffer.isView(bytes)) u8 = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!u8 || u8.byteLength < 4) return null;
  const n = Math.floor(u8.byteLength / 4);
  const copia = new ArrayBuffer(n * 4);
  new Uint8Array(copia).set(u8.subarray(0, n * 4));
  return new Float32Array(copia);
}

/**
 * Normaliza o volume (in-place): amplifica áudio baixo até o pico-alvo, com ganho limitado, e nunca atenua.
 * @param {Float32Array} f
 * @returns {boolean} false = silêncio real (RMS baixo demais): não vale transcrever
 */
function _normaliza(f) {
  let pico = 0, soma = 0;
  for (let i = 0; i < f.length; i++) { const v = f[i]; const a = v < 0 ? -v : v; if (a > pico) pico = a; soma += v * v; }
  const rms = Math.sqrt(soma / f.length);
  if (rms < RMS_SILENCIO || pico < 0.004) return false;
  const ganho = Math.min(GANHO_MAX, PICO_ALVO / pico);
  if (ganho > 1.05) for (let i = 0; i < f.length; i++) f[i] *= ganho;
  return true;
}

let _curto = false;   // ouviu "Dudu": o próximo fechamento é em 10 s, não 30 s
function _agendaLiberar() {
  clearTimeout(_idleT);
  _idleT = setTimeout(() => { liberar().catch((e) => _avisaErro('whisper:132', e)); }, _curto ? IDLE_DUDU_MS : IDLE_MS);
  if (_idleT.unref) _idleT.unref();
}

/* ---- Processo de voz (utilityProcess) ---- */
const _threads = () => Math.max(1, Math.min(4, Math.floor(((os.cpus() || []).length || 2) / 2)));   // metade dos núcleos, no máximo 4
let _filho = null, _filhoP = null, _semFilho = false, _quedas = 0;
const _fechados = new WeakSet();
/* fechando o Du-Du: o processo de voz sai junto (código 0), não é queda (antes ia para os erros do relatório) */
let _saindo = false;
try { app.on('before-quit', () => { _saindo = true; }); } catch (_) { /* esperado: fora do Electron (testes) não há app */ }   // processos que o próprio Du-Du fechou (não contam como queda)
let _carregado = false, _seq = 0;
const _pend = new Map();   // id -> { resolve, reject, onProgress }

/** Abre o processo de voz (uma vez). Resolve com ele, ou null se não abriu (aí usa o modo antigo, no processo principal). */
function _garanteFilho() {
  if (_semFilho || !utilityProcess) return Promise.resolve(null);
  if (_filho) return Promise.resolve(_filho);
  if (_filhoP) return _filhoP;
  _filhoP = new Promise((resolve) => {
    let ok = false, f;
    try {
      f = utilityProcess.fork(path.join(__dirname, 'whisper-worker.js'), [], { serviceName: 'Du-Du voz (Whisper)', stdio: 'pipe' });
    } catch (e) {
      console.error('[whisper] não abri o processo de voz (' + (e && e.message) + '): usando o processo principal');
      _semFilho = true; _filhoP = null; return resolve(null);
    }
    const desiste = setTimeout(() => {
      if (ok) return;
      console.error('[whisper] o processo de voz não respondeu: usando o processo principal');
      _semFilho = true;
      try { f.kill(); } catch (_) { /* esperado: o processo já tinha saído */ }
    }, 15000);
    if (f.stdout) f.stdout.on('data', (d) => console.log('[whisper-proc]', String(d).trim()));
    if (f.stderr) f.stderr.on('data', (d) => console.error('[whisper-proc]', String(d).trim()));
    f.on('message', (m) => {
      if (!m) return;
      if (m.tipo === 'oi') {
        ok = true; clearTimeout(desiste);
        f.postMessage({ tipo: 'config', cacheDir: path.join(app.getPath('userData'), 'ml-cache'), threads: _threads() });
        _filho = f; _filhoP = null; resolve(f);
        return;
      }
      const p = _pend.get(m.id);
      if (!p) return;
      if (m.tipo === 'progresso') { if (p.onProgress) { try { p.onProgress(m.pct); } catch (_e) { _avisaErro('whisper:177', _e); } } return; }
      if (m.tipo !== 'resultado') return;
      _pend.delete(m.id);
      if (m.ok) { _carregado = true; _quedas = 0; _ultMs = +m.ms || 0; _promptIgnorado = !!m.promptIgnorado; _ultErro = ''; p.resolve(String(m.texto || '')); }
      else { _ultErro = String(m.erro || 'erro'); p.reject(new Error(_ultErro)); }
    });
    f.on('exit', (code) => {
      clearTimeout(desiste);
      if (_filho === f) { _filho = null; _carregado = false; }   // (um processo novo pode já ter aberto: não mexe nele)
      for (const [id, p] of _pend) {
        if (p.filho !== f) continue;
        _pend.delete(id);
        p.reject(new Error('o processo de voz fechou (código ' + code + ')'));
      }
      if (!ok) { _filhoP = null; _semFilho = true; return resolve(null); }   // nem chegou a abrir: modo antigo
      if (!_fechados.has(f) && !_saindo) { _quedas++; console.error('[whisper] o processo de voz caiu (código ' + code + ', ' + _quedas + 'ª vez)'); }
    });
  });
  return _filhoP;
}

/* Modo antigo (só se o processo de voz não abrir): roda aqui, mas ainda com menos núcleos. */
let _local = null, _filaLocal = Promise.resolve();
function _transcreveLocal(amostras, prompt, onProgress) {
  if (!_local) _local = require('./whisper-nucleo').criar({ cacheDir: path.join(app.getPath('userData'), 'ml-cache'), threads: _threads() });
  const run = async () => {
    const r = await _local.transcrever(amostras, prompt, onProgress);
    _ultMs = r.ms; _promptIgnorado = _local.promptIgnorado(); _ultErro = '';
    return r.texto;
  };
  const p = _filaLocal.then(run, run);
  _filaLocal = p.catch(() => { /* esperado: o erro já chega a quem pediu; aqui só mantém a fila andando */ });
  return p;
}

/**
 * Transcreve PCM mono 16 kHz (Float32, bytes crus). Uma por vez (fila no processo de voz).
 * @param {ArrayBuffer|Uint8Array|Buffer} bytes
 * @param {{ onProgress?: (pct:number)=>void }} [opts]
 * @returns {Promise<string>}
 */
async function transcrever(bytes, opts) {
  opts = opts || {};
  const f32 = _paraFloat32(bytes);
  if (!f32 || f32.length < MIN_SEG) return '';
  const amostras = f32.length > MAX_SEG ? f32.slice(0, MAX_SEG) : f32;
  if (!_normaliza(amostras)) return '';   // silêncio real: sem custo de modelo e sem alucinação
  const prompt = _prompt();
  if (_nuvemLigada()) {   // voz pela nuvem: o Whisper local nem carrega
    const t = await _transcreveNuvem(amostras, prompt);
    if (t != null) return t;
    console.warn('[whisper] voz pela nuvem falhou (' + _nuvemErro + '): usando o Whisper do PC');
  }
  clearTimeout(_idleT);
  try {
    if (_quedas >= 3) throw new Error('o processo de voz caiu várias vezes; reinicie o Du-Du');
    const f = await _garanteFilho();
    if (!f) return await _transcreveLocal(amostras, prompt, opts.onProgress);
    return await new Promise((resolve, reject) => {
      const id = ++_seq;
      _pend.set(id, { resolve, reject, onProgress: opts.onProgress, filho: f });
      if (_filho !== f) { _pend.delete(id); return reject(new Error('o processo de voz fechou')); }   // fechou no meio do caminho
      try { f.postMessage({ tipo: 'transcrever', id, pcm: amostras, prompt }); }
      catch (e) { _pend.delete(id); reject(e); }
    });
  } catch (e) {
    _ultErro = String((e && e.message) || e);
    throw e;
  } finally { _agendaLiberar(); }
}

const pronto = () => _carregado || !!(_local && _local.carregado());

/** Fecha o processo de voz (a RAM do modelo volta toda). Com transcrição na fila, deixa para depois. */
/** Ouviu "Dudu": fecha o processo de voz 10 s depois da última frase (se a pessoa continuar falando, o prazo recomeça). */
function liberarLogo() {
  _curto = true;
  _agendaLiberar();
}

async function liberar() {
  clearTimeout(_idleT); _idleT = null;
  if (_pend.size) { _agendaLiberar(); return; }
  _curto = false;
  if (_filho) {
    const f = _filho;
    _fechados.add(f);
    _filho = null; _carregado = false;
    try { f.kill(); } catch (_) { /* esperado: o processo já tinha saído */ }
    console.log('[whisper] processo de voz fechado (modelo liberado da RAM)');
  }
  if (_local) { await _local.liberar(); console.log('[whisper] modelo liberado da RAM'); }
}

/** Estado do Whisper para o comando "status voz". */
function status() {
  return {
    modelo: MODEL_ID + ' (codificador fp32, decodificador q8)', carregado: pronto(), carregando: _pend.size > 0 && !_carregado,
    initialPrompt: !_promptIgnorado, ultMs: _ultMs, ultErro: _ultErro,
    processo: _semFilho ? 'principal (modo antigo)' : (_filho ? 'separado, prioridade baixa, ' + _threads() + ' núcleo(s)' : 'fechado'),
    nuvem: _nuvemLigada() ? 'Groq (' + (_nuvemUlt || GROQ_MODELOS[0]) + ')' : (_nuvemErro ? 'pausada: ' + _nuvemErro : 'desligada'), nuvemErro: _nuvemErro
  };
}

module.exports = { transcrever, pronto, liberar, liberarLogo, status, MODEL_ID, INITIAL_PROMPT,
  _teste: { setFetch: (f) => { _fetchNuvem = f; }, wav: _wav, reset: () => { _nuvemPausa = 0; _nuvemErro = ''; _nuvemUlt = ''; } } };
