'use strict';
/**
 * @module features/whisper-nucleo
 * @description Núcleo do Whisper local (Xenova/whisper-small, q8) via @huggingface/transformers, sem Electron.
 * Roda dentro do processo de voz (whisper-worker.js) e, só se esse processo não puder abrir, no processo principal.
 *
 *   criar({ cacheDir, threads }) -> { transcrever(f32, prompt, onProgress) -> Promise<{ texto, ms }>,
 *                                     liberar(), carregado(), carregando(), promptIgnorado() }
 */
const MODEL_ID = 'Xenova/whisper-small';   // small (q8): bem mais preciso que o base, ~250 MB no 1º uso
const SR = 16000;

/** Alucinações típicas do Whisper em áudio quase mudo/curto. */
const ALUCINACAO = /^(?:obrigad[oa]\.?|tchau\.?|legendas? .*|amara\.org.*|\.+|\[.*\]|\(.*\)|m[uú]sica\.?|…)$/i;

function criar(cfg) {
  cfg = cfg || {};
  const threads = Math.max(1, Math.round(+cfg.threads) || 1);
  let _tf = null, _asr = null, _loading = null, _promptIgnorado = false;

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
          dtype: 'q8',
          /* Antes o onnxruntime usava TODOS os núcleos da CPU a cada frase: o PC inteiro ficava lento. */
          session_options: { intraOpNumThreads: threads, interOpNumThreads: 1 },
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

  /**
   * @param {Float32Array} amostras  PCM mono 16 kHz, já normalizado
   * @param {string} prompt          âncora de vocabulário (initial_prompt)
   * @returns {Promise<{ texto: string, ms: number }>}
   */
  async function transcrever(amostras, prompt, onProgress) {
    const asr = await _carregar(onProgress);
    const t0 = Date.now();
    const base = { language: 'portuguese', task: 'transcribe', chunk_length_s: 30 };
    let out;
    try {
      out = await asr(amostras, (_promptIgnorado || !prompt) ? base : Object.assign({ initial_prompt: prompt }, base));
    } catch (e) {
      if (_promptIgnorado || !prompt) throw e;
      /* esta versão do transformers.js não aceitou o prompt: refaz sem ele e não tenta de novo */
      _promptIgnorado = true;
      out = await asr(amostras, base);
    }
    let texto = String((out && (Array.isArray(out) ? out[0] && out[0].text : out.text)) || '').replace(/\s+/g, ' ').trim();
    if (ALUCINACAO.test(texto) && amostras.length < 2 * SR) texto = '';
    return { texto, ms: Date.now() - t0 };
  }

  async function liberar() {
    if (_loading) return;   // carregando agora: libera depois do próximo uso
    const a = _asr; _asr = null;
    try { if (a && a.dispose) await a.dispose(); } catch (_) {}
  }

  return { transcrever, liberar, carregado: () => !!_asr, carregando: () => !!_loading, promptIgnorado: () => _promptIgnorado };
}

module.exports = { criar, MODEL_ID };
