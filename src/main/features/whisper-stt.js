'use strict';
/**
 * @module features/whisper-stt
 * @description Transcrição de voz LOCAL com Whisper (Xenova/whisper-small, q8) via @huggingface/transformers.
 *
 * - O renderer grava (MediaRecorder / escuta contínua), converte para PCM mono 16 kHz Float32 e manda os bytes por IPC.
 * - Aqui o modelo é carregado sob demanda (1º uso baixa ~250 MB para <userData>/ml-cache; depois é offline),
 *   roda uma transcrição por vez e é liberado da RAM depois de 5 min parado.
 * - Nada de áudio é gravado em disco nem enviado para a internet (só o download do modelo, 1 vez).
 *
 * Public surface:
 *   transcrever(bytes, { onProgress }) -> Promise<string>   texto em pt-BR ('' se não entendeu)
 *   pronto()                           -> boolean           modelo já está na RAM
 *   liberar()                          -> Promise<void>
 *   status()                           -> { modelo, carregado, carregando, ... } (comando "status voz")
 */
const path = require('path');
const { app } = require('electron');

const MODEL_ID = 'Xenova/whisper-small';   // small (q8): bem mais preciso que o base, ~250 MB no 1º uso
const SR = 16000;
const MAX_SEG = 60 * SR;      // no máximo 60 s por pedido
const MIN_SEG = 0.25 * SR;    // menos que isso nem tenta
const IDLE_MS = 2 * 60 * 1000;   // sem uso por 2 min: libera o modelo (~1 GB) da RAM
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
  } catch (_) {}
  _promptCache = (INITIAL_PROMPT + (extra ? ' Jogos: ' + extra + '.' : '')).slice(0, 600);
  _promptAt = Date.now();
  return _promptCache;
}

let _tf = null, _asr = null, _loading = null, _idleT = null;
let _fila = Promise.resolve();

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

function _agendaLiberar() {
  clearTimeout(_idleT);
  _idleT = setTimeout(() => { liberar().catch(() => {}); }, IDLE_MS);
  if (_idleT.unref) _idleT.unref();
}

async function _carregar(onProgress) {
  if (_asr) return _asr;
  if (_loading) return _loading;
  _loading = (async () => {
    try {
      _tf = _tf || await import('@huggingface/transformers');
      _tf.env.cacheDir = path.join(app.getPath('userData'), 'ml-cache');   // fora do .exe
      _tf.env.allowLocalModels = false;
      const arquivos = new Map();
      let ult = -1;
      _asr = await _tf.pipeline('automatic-speech-recognition', MODEL_ID, {
        dtype: 'q8',
        progress_callback: (p) => {
          if (!onProgress || !p || p.status !== 'progress' || !p.file || !p.total) return;
          arquivos.set(p.file, { l: +p.loaded || 0, t: +p.total || 0 });
          let l = 0, t = 0;
          for (const a of arquivos.values()) { l += a.l; t += a.t; }
          const pct = t ? Math.floor((l / t) * 100) : 0;
          if (pct >= ult + 10 || pct === 100) { ult = pct; try { onProgress(pct); } catch (_) {} }
        }
      });
      return _asr;
    } finally { _loading = null; }
  })();
  return _loading;
}

/** Alucinações típicas do Whisper em áudio quase mudo/curto. */
const ALUCINACAO = /^(?:obrigad[oa]\.?|tchau\.?|legendas? .*|amara\.org.*|\.+|\[.*\]|\(.*\)|m[uú]sica\.?|…)$/i;

/**
 * Transcreve PCM mono 16 kHz (Float32, bytes crus). Uma por vez (fila).
 * @param {ArrayBuffer|Uint8Array|Buffer} bytes
 * @param {{ onProgress?: (pct:number)=>void }} [opts]
 * @returns {Promise<string>}
 */
function transcrever(bytes, opts) {
  opts = opts || {};
  const run = async () => {
    const f32 = _paraFloat32(bytes);
    if (!f32 || f32.length < MIN_SEG) return '';
    const amostras = f32.length > MAX_SEG ? f32.subarray(0, MAX_SEG) : f32;
    if (!_normaliza(amostras)) return '';   // silêncio real: sem custo de modelo e sem alucinação
    let asr;
    try { asr = await _carregar(opts.onProgress); } catch (e) { _ultErro = String(e && e.message || e); throw e; }
    try {
      const t0 = Date.now();
      const base = { language: 'portuguese', task: 'transcribe', chunk_length_s: 30 };
      let out;
      try {
        out = await asr(amostras, _promptIgnorado ? base : Object.assign({ initial_prompt: _prompt() }, base));
      } catch (e) {
        if (_promptIgnorado) { _ultErro = String(e && e.message || e); throw e; }
        /* esta versão do transformers.js não aceitou o prompt: refaz sem ele e não tenta de novo */
        _promptIgnorado = true;
        out = await asr(amostras, base);
      }
      _ultMs = Date.now() - t0;
      let texto = String((out && (Array.isArray(out) ? out[0] && out[0].text : out.text)) || '').replace(/\s+/g, ' ').trim();
      if (ALUCINACAO.test(texto) && amostras.length < 2 * SR) texto = '';
      return texto;
    } finally { _agendaLiberar(); }
  };
  const p = _fila.then(run, run);
  _fila = p.catch(() => {});   // um erro não trava a fila
  return p;
}

const pronto = () => !!_asr;

async function liberar() {
  clearTimeout(_idleT); _idleT = null;
  if (_loading) return;   // carregando agora: libera depois do próximo uso
  const a = _asr; _asr = null;
  try { if (a && a.dispose) await a.dispose(); } catch (_) {}
  console.log('[whisper] modelo liberado da RAM');
}

/** Estado do Whisper para o comando "status voz". */
function status() {
  return { modelo: MODEL_ID + ' (q8)', carregado: !!_asr, carregando: !!_loading, initialPrompt: !_promptIgnorado, ultMs: _ultMs, ultErro: _ultErro };
}

module.exports = { transcrever, pronto, liberar, status, MODEL_ID, INITIAL_PROMPT };
