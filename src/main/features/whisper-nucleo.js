'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module features/whisper-nucleo
 * @description Núcleo do Whisper local (Xenova/whisper-small, q8) via @huggingface/transformers, sem Electron.
 * Roda dentro do processo de voz (whisper-worker.js) e, só se esse processo não puder abrir, no processo principal.
 *
 *   criar({ cacheDir, threads }) -> { transcrever(f32, prompt, onProgress) -> Promise<{ texto, ms }>,
 *                                     liberar(), carregado(), carregando(), promptIgnorado() }
 */
const MODEL_ID = 'Xenova/whisper-small';   // small: bem mais preciso que o base
/* Codificador (a parte que "ouve" o áudio) em precisão total e decodificador em 8 bits: ~510 MB no 1º uso.
 * Antes os dois eram 8 bits (~250 MB); a compressão do codificador piora muito o reconhecimento do Whisper. */
const DTYPE = { encoder_model: 'fp32', decoder_model_merged: 'q8' };
const SR = 16000;

/** Alucinações típicas do Whisper em áudio quase mudo/curto. */
const ALUCINACAO = /^(?:obrigad[oa]\.?|tchau\.?|legendas? .*|amara\.org.*|\.+|\[.*\]|\(.*\)|m[uú]sica\.?|…)$/i;

function criar(cfg) {
  cfg = cfg || {};
  const threads = Math.max(1, Math.round(+cfg.threads) || 1);
  let _tf = null, _asr = null, _loading = null;
  const _promptIgnorado = true;   // o transformers.js não aplica "initial_prompt" (ver transcrever)

  async function _carregar(onProgress) {
    if (_asr) return _asr;
    if (_loading) return _loading;
    _loading = (async () => {
      try {
        _tf = _tf || await import('@huggingface/transformers');
        if (cfg.cacheDir) _tf.env.cacheDir = cfg.cacheDir;   // fora do .exe
        _tf.env.allowLocalModels = false;
        const arquivos = new Map();
        let ult = -1;
        _asr = await _tf.pipeline('automatic-speech-recognition', MODEL_ID, {
          dtype: DTYPE,
          /* Antes o onnxruntime usava TODOS os núcleos da CPU a cada frase: o PC inteiro ficava lento. */
          session_options: { intraOpNumThreads: threads, interOpNumThreads: 1 },
          progress_callback: (p) => {
            if (!onProgress || !p || p.status !== 'progress' || !p.file || !p.total) return;
            arquivos.set(p.file, { l: +p.loaded || 0, t: +p.total || 0 });
            let l = 0, t = 0;
            for (const a of arquivos.values()) { l += a.l; t += a.t; }
            const pct = t ? Math.floor((l / t) * 100) : 0;
            if (pct >= ult + 10 || pct === 100) { ult = pct; try { onProgress(pct); } catch (_e) { _avisaErro('whisper-nucleo:46', _e); } }
          }
        });
        return _asr;
      } finally { _loading = null; }
    })();
    return _loading;
  }

  /**
   * @param {Float32Array} amostras  PCM mono 16 kHz, já normalizado
   * @param {string} _prompt         vocabulário (não usado: o transformers.js ignora "initial_prompt" sem avisar)
   * @returns {Promise<{ texto: string, ms: number }>}
   */
  async function transcrever(amostras, _prompt, onProgress) {
    const asr = await _carregar(onProgress);
    const t0 = Date.now();
    const out = await asr(amostras, { language: 'portuguese', task: 'transcribe', chunk_length_s: 30 });
    let texto = String((out && (Array.isArray(out) ? out[0] && out[0].text : out.text)) || '').replace(/\s+/g, ' ').trim();
    if (ALUCINACAO.test(texto) && amostras.length < 2 * SR) texto = '';
    return { texto, ms: Date.now() - t0 };
  }

  async function liberar() {
    if (_loading) return;   // carregando agora: libera depois do próximo uso
    const a = _asr; _asr = null;
    try { if (a && a.dispose) await a.dispose(); } catch (_e) { _avisaErro('whisper-nucleo:72', _e); }
  }

  return { transcrever, liberar, carregado: () => !!_asr, carregando: () => !!_loading, promptIgnorado: () => _promptIgnorado };
}

module.exports = { criar, MODEL_ID, DTYPE };
