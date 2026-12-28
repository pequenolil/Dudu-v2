'use strict';
/**
 * @module galeria/videos
 * @description Vídeos na Galeria (28/12, fila do Lucas). Um quadro do vídeo (a 1 s, ou o começo) vira a miniatura,
 * pelo ffmpeg em OUTRO processo — nunca pela miniatura do Windows, que lê vídeo dentro do Du-Du (ver
 * busca-arquivos/_miniVideo). Do mesmo jeito sai o tamanho (1920×1080) e a duração.
 *   EXT_VID                        -> regex das extensões aceitas
 *   ligado()                       -> config galeria.videos (padrão: ligado)
 *   quadro(arq, lado) -> Promise<{ jpg: Buffer|null, w, h, dur }>
 */
const { spawn } = require('child_process');
const EXT_VID = /\.(mp4|webm|mov|m4v|mkv|avi|wmv)$/i;
const ligado = () => { try { return require('../../config-store').get('galeria.videos', true) !== false; } catch (_) { return true; } };
function _ff() { try { return require('../bancada').ffmpeg() || 'ffmpeg'; } catch (_) { return 'ffmpeg'; } }
/* o que o ffmpeg conta no começo (stderr): "Duration: 00:01:02.50" e "Video: h264 ..., 1920x1080" */
function _info(txt) {
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(txt), v = /Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/.exec(txt);
  const rot = /rotate\s*:\s*(-?\d+)/.exec(txt) || /rotation of (-?\d+)/.exec(txt);
  let w = v ? +v[1] : 0, h = v ? +v[2] : 0;
  if (rot && Math.abs(+rot[1]) % 180 === 90) { const t = w; w = h; h = t; }   // vídeo de celular em pé
  return { w, h, dur: d ? (+d[1]) * 3600 + (+d[2]) * 60 + parseFloat(d[3]) : 0 };
}
function _uma(arq, lado, ss) {
  return new Promise((ok) => {
    let p; const out = []; let err = '';
    const fim = (r) => { clearTimeout(t); try { if (p) p.kill(); } catch (_) { /* esperado: já fechou */ } ok(r); };
    const t = setTimeout(() => fim({ jpg: null, err }), 8000);
    try {
      p = spawn(_ff(), ['-hide_banner', '-ss', String(ss), '-i', arq, '-frames:v', '1', '-vf', 'scale=' + lado + ':' + lado + ':force_original_aspect_ratio=decrease', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-q:v', '4', 'pipe:1'],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (_) { fim({ jpg: null, err: '' }); return; /* esperado: sem ffmpeg */ }
    p.stdout.on('data', (b) => out.push(b));
    p.stderr.on('data', (b) => { if (err.length < 20000) err += b; });
    p.on('error', () => fim({ jpg: null, err }));
    p.on('close', () => { const b = Buffer.concat(out); fim({ jpg: b.length > 200 ? b : null, err }); });
  });
}
async function quadro(arq, lado = 320) {
  let r = await _uma(arq, lado, 1);
  if (!r.jpg) r = await _uma(arq, lado, 0);   // vídeo de menos de 1 s
  const inf = _info(r.err || '');
  return { jpg: r.jpg, w: inf.w, h: inf.h, dur: Math.round(inf.dur * 10) / 10 };
}
module.exports = { EXT_VID, ligado, quadro, _info };
