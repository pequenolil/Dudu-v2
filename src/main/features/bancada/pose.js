'use strict';
/**
 * @module bancada/pose
 * @description Eizou › Rastrear o corpo (28/12, fila do Lucas — no lugar do DWPose, que precisa de Python): o VitPose
 * pelo @huggingface/transformers, que o Du-Du já tem, numa linha separada (utils/ia-remoto, linha 'pose'). Acha 17
 * pontos do corpo (nariz, olhos, orelhas, ombros, cotovelos, pulsos, quadris, joelhos, tornozelos) de UMA pessoa em
 * cada quadro do GIF. Na 1ª vez baixa o modelo (~100 MB) para AppData\ml-cache; depois funciona sem internet.
 *   quadro(png, caixa?, aoBaixar?) -> { ok, kp: [[x, y, confiança] × 17], w, h }
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const MODELO = 'onnx-community/vitpose-base-simple';
let _carregando = null, _pronto = false;
const rem = () => require('../../utils/ia-remoto');
function _cache() { try { return path.join(require('electron').app.getPath('userData'), 'ml-cache'); } catch (_) { return path.join(os.tmpdir(), 'dudu-ml-cache'); } }
function prepara(aoBaixar) {
  if (_pronto && rem().linha('pose').vivo()) return Promise.resolve(true);
  if (_carregando) return _carregando;
  const arqs = new Map();
  _carregando = rem().pose.carregar({ modelo: MODELO, cacheDir: _cache(), threads: 2 }, (p) => {
    arqs.set(p.file, p); let l = 0, t = 0; for (const a of arqs.values()) { l += a.loaded; t += a.total; }
    if (aoBaixar && t) aoBaixar(Math.floor((l / t) * 100));
  }).then(() => { _pronto = true; return true; }).finally(() => { _carregando = null; });
  return _carregando;
}
async function quadro(png, caixa, aoBaixar) {
  if (!png || !png.length || png.length > 40 * 1024 * 1024) return { ok: false, msg: 'Quadro inválido.' };
  try { await prepara(aoBaixar); }
  catch (e) { return { ok: false, msg: 'Não consegui carregar o modelo do corpo (precisa de internet na 1ª vez): ' + String((e && e.message) || e).slice(0, 120) }; }
  const arq = path.join(os.tmpdir(), 'eizou-pose-' + process.pid + '-' + Date.now().toString(36) + '.png');
  try {
    fs.writeFileSync(arq, png);
    const cx = Array.isArray(caixa) && caixa.length === 4 && caixa.every((v) => Number.isFinite(+v)) ? caixa.map(Number) : undefined;
    const r = await rem().pose.rodar(arq, cx);
    return { ok: true, kp: r.kp, w: r.w, h: r.h };
  } catch (e) { return { ok: false, msg: 'O modelo do corpo falhou neste quadro: ' + String((e && e.message) || e).slice(0, 120) }; }
  finally { try { fs.unlinkSync(arq); } catch (e) { /* esperado: já apagado */ } }
}
module.exports = { quadro, prepara, MODELO };
