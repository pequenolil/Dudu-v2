'use strict';
/**
 * @module visual-signature
 * @description Assinatura visual barata de um print (miniatura 16x9 em tons de cinza = 144 números).
 *
 * Não depende do Machine Learning local: roda sempre (D1). Usada para:
 *   - não reenviar à IA uma tela praticamente igual à anterior (economia de tokens);
 *   - o olheiro decidir se a cena mudou o bastante para valer um print novo;
 *   - detectar tela preta (jogo em tela cheia EXCLUSIVA: o print sai todo preto).
 *
 *   signature(jpegB64OuBuffer)  -> Uint8Array(144) | null
 *   diff(a, b)                  -> diferença média 0..255 (255 se faltar uma das duas)
 *   stats(sig)                  -> { media, desvio } do brilho
 *   ehTelaPreta(sig)            -> boolean
 */
const { nativeImage } = require('electron');

const SIG_W = 16, SIG_H = 9;

function signature(imageBuffer) {
  try {
    const buf = Buffer.isBuffer(imageBuffer) ? imageBuffer : Buffer.from(String(imageBuffer || ''), 'base64');
    if (!buf.length) return null;
    const img = nativeImage.createFromBuffer(buf);
    if (img.isEmpty()) return null;
    const px = img.resize({ width: SIG_W, height: SIG_H, quality: 'good' }).toBitmap();   // BGRA
    const sig = new Uint8Array(SIG_W * SIG_H);
    for (let i = 0; i < sig.length; i++) {
      const o = i * 4;
      sig[i] = Math.round(0.114 * px[o] + 0.587 * px[o + 1] + 0.299 * px[o + 2]);
    }
    return sig;
  } catch (_) { return null; }
}

function diff(a, b) {
  if (!a || !b || a.length !== b.length) return 255;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

function stats(sig) {
  if (!sig || !sig.length) return { media: 0, desvio: 0 };
  let s = 0;
  for (const v of sig) s += v;
  const media = s / sig.length;
  let q = 0;
  for (const v of sig) q += (v - media) * (v - media);
  return { media, desvio: Math.sqrt(q / sig.length) };
}

/** Tela praticamente toda preta e uniforme (o que o Windows entrega de um jogo em tela cheia exclusiva). */
function ehTelaPreta(sig) {
  if (!sig) return false;
  const { media, desvio } = stats(sig);
  return media < 6 && desvio < 3;
}

module.exports = { signature, diff, stats, ehTelaPreta, SIG_W, SIG_H };
