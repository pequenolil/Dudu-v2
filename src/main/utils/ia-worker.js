'use strict';
/**
 * @module ia-worker
 * @description Roda os modelos de IA locais (onnxruntime) fora do processo principal.
 *
 * O onnxruntime-node calcula de forma síncrona: run() e o carregamento do modelo seguram a linha de execução até
 * terminar (um lote do WD ou carregar os 470 MB do modelo travava o Du-Du inteiro por segundos). Aqui, numa linha
 * separada, ele pode demorar o quanto for sem congelar janelas, busca e mouse da galeria.
 *
 * Mensagens (ia-remoto.js manda; cada uma com id, a resposta volta com o mesmo id):
 *   ortCriar { arq, opc }            -> { sid, inputNames, outputNames, inputMetadata }
 *   ortRodar { sid, feeds }          -> { nome: { type, dims, data } }
 *   ortSoltar { sid }
 *   mlCarregar { modelo, cacheDir }  -> true   (manda { progresso } enquanto baixa)
 *   mlEmbed { texto }                -> Float32Array
 *   mlSoltar
 */
const { parentPort, workerData } = require('worker_threads');
const { pathToFileURL } = require('url');
const path = require('path');

const MOD_ORT = (workerData && workerData.ortModulo) || 'onnxruntime-node';
const MOD_TF = (workerData && workerData.tfModulo) || '@huggingface/transformers';

let _ort = null, _tf = null, _ex = null, _seq = 0;
let _clipProc = null, _clipVis = null;   // CLIP (busca por imagem): processador e a parte de visão do modelo
let _poseProc = null, _poseMdl = null;   // VitPose (28/12, Eizou › Rastrear o corpo): pontos do corpo numa imagem
let _clipTok = null, _clipTxt = null, _clipTxtP = null;    // CLIP, parte de texto (sugerir tag: compara uma frase com as imagens)
const _sessoes = new Map();

const _clone = (x) => { try { return JSON.parse(JSON.stringify(x == null ? null : x)); } catch (_) { return null; } };
const _copia = (d) => (ArrayBuffer.isView(d) ? new d.constructor(d) : d);   // a memória do onnxruntime pode não ser transferível

async function _trata(m) {
  switch (m.tipo) {
    case 'ortCriar': {
      _ort = _ort || require(MOD_ORT);
      const s = await _ort.InferenceSession.create(m.arq, m.opc || {});
      const sid = ++_seq;
      _sessoes.set(sid, s);
      return { val: { sid, inputNames: [...s.inputNames], outputNames: [...s.outputNames], inputMetadata: _clone(s.inputMetadata) } };
    }
    case 'ortRodar': {
      const s = _sessoes.get(m.sid);
      if (!s) throw new Error('sessão do modelo fechada');
      const feeds = {};
      for (const [k, t] of Object.entries(m.feeds || {})) feeds[k] = new _ort.Tensor(t.type, t.data, t.dims);
      const r = await s.run(feeds);
      const out = {}, tr = [];
      for (const [k, t] of Object.entries(r)) {
        const data = _copia(t.data);
        out[k] = { type: t.type, dims: t.dims ? [...t.dims] : [], data };
        if (data && data.buffer) tr.push(data.buffer);
      }
      return { val: out, tr };
    }
    case 'ortSoltar': {
      const s = _sessoes.get(m.sid); _sessoes.delete(m.sid);
      if (s) { try { await s.release(); } catch (_) {} }
      return { val: true };
    }
    case 'mlCarregar': {
      if (!_tf) {
        const alvo = path.isAbsolute(MOD_TF) ? pathToFileURL(MOD_TF).href : MOD_TF;
        _tf = await import(alvo);
      }
      _tf.env.cacheDir = m.cacheDir;
      _tf.env.allowLocalModels = false;
      _ex = await _tf.pipeline('feature-extraction', m.modelo, {
        dtype: 'q8',
        progress_callback: (p) => {
          if (p && p.status === 'progress' && p.file) parentPort.postMessage({ id: m.id, progresso: { status: p.status, file: p.file, loaded: +p.loaded || 0, total: +p.total || 0 } });
        }
      });
      return { val: true };
    }
    case 'mlEmbed': {
      if (!_ex) throw new Error('modelo de sentido não carregado');
      const out = await _ex(String(m.texto || ''), { pooling: 'mean', normalize: true });
      const f = Float32Array.from(out.data);
      return { val: f, tr: [f.buffer] };
    }
    case 'mlSoltar': {
      const ex = _ex; _ex = null;
      if (ex && typeof ex.dispose === 'function') { try { await ex.dispose(); } catch (_) {} }
      return { val: true };
    }
    case 'imgCarregar': {   // CLIP: transforma uma imagem num vetor de "como ela parece" (busca imagem com imagem)
      if (!_tf) {
        const alvo = path.isAbsolute(MOD_TF) ? pathToFileURL(MOD_TF).href : MOD_TF;
        _tf = await import(alvo);
      }
      _tf.env.cacheDir = m.cacheDir;
      _tf.env.allowLocalModels = false;
      const prog = (p) => { if (p && p.status === 'progress' && p.file) parentPort.postMessage({ id: m.id, progresso: { status: p.status, file: p.file, loaded: +p.loaded || 0, total: +p.total || 0 } }); };
      _clipProc = await _tf.AutoProcessor.from_pretrained(m.modelo, { progress_callback: prog });
      _clipVis = await _tf.CLIPVisionModelWithProjection.from_pretrained(m.modelo, {
        dtype: 'q8', progress_callback: prog,
        session_options: { intraOpNumThreads: Math.max(1, Math.min(4, +m.threads || 2)), interOpNumThreads: 1 }   // não toma o processador inteiro
      });
      return { val: true };
    }
    case 'imgEmbed': {
      if (!_clipVis) throw new Error('modelo de imagem não carregado');
      const buf = require('fs').readFileSync(m.arq);
      const im = await _tf.RawImage.fromBlob(new Blob([buf]));
      const ent = await _clipProc(im);
      const { image_embeds } = await _clipVis(ent);
      const f = Float32Array.from(image_embeds.data);
      let n = 0; for (let k = 0; k < f.length; k++) n += f[k] * f[k];
      n = Math.sqrt(n) || 1; for (let k = 0; k < f.length; k++) f[k] /= n;
      return { val: f, tr: [f.buffer] };
    }
    case 'imgTexto': {   // CLIP, parte de texto: frases (em inglês) → vetores no mesmo espaço das imagens
      if (!_tf) {
        const alvo = path.isAbsolute(MOD_TF) ? pathToFileURL(MOD_TF).href : MOD_TF;
        _tf = await import(alvo);
      }
      if (!_clipTxt) {
        /* vários pedidos ao mesmo tempo (o "Quero desenhar" busca as partes juntas): carrega o modelo uma vez só */
        if (!_clipTxtP) _clipTxtP = (async () => {
          _tf.env.cacheDir = m.cacheDir;
          _tf.env.allowLocalModels = false;
          const prog = (p) => { if (p && p.status === 'progress' && p.file) parentPort.postMessage({ id: m.id, progresso: { status: p.status, file: p.file, loaded: +p.loaded || 0, total: +p.total || 0 } }); };
          const tok = await _tf.AutoTokenizer.from_pretrained(m.modelo, { progress_callback: prog });
          const mdl = await _tf.CLIPTextModelWithProjection.from_pretrained(m.modelo, {
            dtype: 'q8', progress_callback: prog,
            session_options: { intraOpNumThreads: Math.max(1, Math.min(4, +m.threads || 2)), interOpNumThreads: 1 }
          });
          _clipTok = tok; _clipTxt = mdl;
        })().finally(() => { _clipTxtP = null; });
        await _clipTxtP;
      }
      const textos = (Array.isArray(m.textos) ? m.textos : [m.textos]).map((t) => String(t || '').slice(0, 300));
      const ent = _clipTok(textos, { padding: true, truncation: true });
      const { text_embeds } = await _clipTxt(ent);
      const D = text_embeds.dims[text_embeds.dims.length - 1], dados = text_embeds.data, out = [];
      for (let r = 0; r < textos.length; r++) {
        const f = Float32Array.from(dados.subarray(r * D, (r + 1) * D));
        let n = 0; for (let k = 0; k < D; k++) n += f[k] * f[k];
        n = Math.sqrt(n) || 1; for (let k = 0; k < D; k++) f[k] /= n;
        out.push(f);
      }
      return { val: out, tr: out.map((f) => f.buffer) };
    }
    case 'poseCarregar': {   // VitPose: 17 pontos do corpo (padrão COCO) de uma pessoa na imagem
      if (!_tf) { const alvo = path.isAbsolute(MOD_TF) ? pathToFileURL(MOD_TF).href : MOD_TF; _tf = await import(alvo); }
      if (_poseMdl) return { val: true };
      _tf.env.cacheDir = m.cacheDir; _tf.env.allowLocalModels = false;
      const prog = (p) => { if (p && p.status === 'progress' && p.file) parentPort.postMessage({ id: m.id, progresso: { status: p.status, file: p.file, loaded: +p.loaded || 0, total: +p.total || 0 } }); };
      _poseProc = await _tf.AutoImageProcessor.from_pretrained(m.modelo, { progress_callback: prog });
      const so = { intraOpNumThreads: Math.max(1, Math.min(4, +m.threads || 2)), interOpNumThreads: 1 };
      try { _poseMdl = await _tf.VitPoseForPoseEstimation.from_pretrained(m.modelo, { dtype: 'q8', progress_callback: prog, session_options: so }); }
      catch (e) { _poseMdl = await _tf.VitPoseForPoseEstimation.from_pretrained(m.modelo, { dtype: 'fp32', progress_callback: prog, session_options: so }); }   // sem a versão leve: a cheia
      return { val: true };
    }
    case 'poseRodar': {
      if (!_poseMdl) throw new Error('modelo do corpo não carregado');
      const im = await _tf.RawImage.fromBlob(new Blob([require('fs').readFileSync(m.arq)]));
      const ent = await _poseProc(im);
      const { heatmaps } = await _poseMdl(ent);
      /* o ponto de cada parte = o máximo do mapa de calor, refinado pela média em volta dele (o pós-processamento da
       * biblioteca faz a média do mapa INTEIRO, o que puxa todo ponto para o meio) */
      const [, nc, H, W] = heatmaps.dims, d = heatmaps.data, kp = [];
      for (let c = 0; c < nc; c++) {
        const o = c * H * W; let mx = -Infinity, bx = 0, by = 0;
        for (let i = 0; i < H * W; i++) if (d[o + i] > mx) { mx = d[o + i]; bx = i % W; by = (i / W) | 0; }
        let sx = 0, sy = 0, s = 0;
        for (let y = Math.max(0, by - 2); y <= Math.min(H - 1, by + 2); y++) for (let x = Math.max(0, bx - 2); x <= Math.min(W - 1, bx + 2); x++) { const v = Math.max(0, d[o + y * W + x]); sx += (x + 0.5) * v; sy += (y + 0.5) * v; s += v; }
        const px = s ? sx / s : bx + 0.5, py = s ? sy / s : by + 0.5;
        kp.push([px * im.width / W, py * im.height / H, Math.max(0, Math.min(1, mx))]);
      }
      return { val: { kp, w: im.width, h: im.height } };
    }
    case 'poseSoltar': { const x = _poseMdl; _poseMdl = null; _poseProc = null; if (x && typeof x.dispose === 'function') { try { await x.dispose(); } catch (_) { /* esperado: já solto */ } } return { val: true }; }
    case 'imgSoltar': {
      const v = _clipVis, tx = _clipTxt; _clipVis = null; _clipProc = null; _clipTxt = null; _clipTok = null;
      for (const x of [v, tx]) if (x && typeof x.dispose === 'function') { try { await x.dispose(); } catch (_) {} }
      return { val: true };
    }
    default: throw new Error('pedido desconhecido: ' + m.tipo);
  }
}

/* um pedido de cada vez, na ordem em que chegaram (o modelo não roda dois cálculos juntos mesmo) */
let _fila = Promise.resolve();
parentPort.on('message', (m) => {
  _fila = _fila.then(async () => {
    try {
      const { val, tr } = await _trata(m);
      parentPort.postMessage({ id: m.id, ok: true, val }, tr || []);
    } catch (e) {
      parentPort.postMessage({ id: m.id, ok: false, erro: String((e && e.message) || e).slice(0, 500) });
    }
  });
});
parentPort.postMessage({ pronto: true });
