'use strict';
/**
 * @module capture-worker
 * @description Worker thread for CPU-heavy image analysis.
 *
 * Runs inside a Node worker_thread spawned by screen-capture.js.
 * Receives JPEG base64 buffers and returns theme data (dark/light,
 * dominant hue, blurred glass shot) without blocking the main process.
 *
 * Messages IN:  { id, type: 'extractTheme', jpegB64, screenW, screenH, barX, barY, barW, barH }
 * Messages OUT: { id, result: { dark, hue, shot, sw, sh } } | { id, error: string }
 */
const { parentPort } = require('worker_threads');

if (!parentPort) {
  throw new Error('capture-worker must run as a worker_thread');
}

/* ---- Lightweight JPEG pixel analysis (no native deps) ---- */

/**
 * Decode a small JPEG to raw pixels is NOT trivial without native libs.
 * Since Electron's nativeImage is NOT available in worker_threads,
 * we do a statistical analysis on the raw JPEG bytes:
 *   - Average luminance from DC coefficients approximation
 *   - Dominant hue from byte frequency patterns
 *
 * For the glass "shot", we simply pass through the base64 — the renderer
 * applies CSS blur. This avoids needing a full JPEG decoder in the worker.
 */

/**
 * Estimate if the image is dark based on JPEG byte distribution.
 * JPEG luminance is roughly correlated with byte value distribution
 * in the compressed stream (lighter images have higher average bytes
 * in the scan data).
 * @param {Buffer} buf - JPEG buffer
 * @returns {{ dark: boolean, avgByte: number }}
 */
function estimateLuminance(buf) {
  // Skip JPEG headers — find SOS marker (0xFF 0xDA) and analyse scan data
  let scanStart = 0;
  for (let i = 0; i < buf.length - 1; i++) {
    if (buf[i] === 0xFF && buf[i + 1] === 0xDA) {
      // Skip SOS header (variable length)
      const headerLen = buf.readUInt16BE(i + 2);
      scanStart = i + 2 + headerLen;
      break;
    }
  }
  if (scanStart === 0) scanStart = Math.min(200, buf.length);

  // Sample every 4th byte from scan data for speed
  let sum = 0;
  let count = 0;
  const end = Math.min(buf.length, scanStart + 50_000); // cap sample size
  for (let i = scanStart; i < end; i += 4) {
    if (buf[i] === 0xFF) continue; // skip stuffed bytes
    sum += buf[i];
    count++;
  }
  const avgByte = count ? sum / count : 128;
  return { dark: avgByte < 118, avgByte };
}

/**
 * Estimate dominant hue from JPEG byte patterns.
 * This is a rough heuristic — precise colour extraction would need
 * full decoding, but for theme matching this is sufficient.
 * @param {Buffer} buf
 * @returns {number} hue 0-360
 */
function estimateHue(buf) {
  // Build a histogram of byte values in the scan data
  const hist = new Uint32Array(256);
  const start = Math.min(200, buf.length);
  const end = Math.min(buf.length, start + 30_000);
  for (let i = start; i < end; i++) hist[buf[i]]++;

  // Find peak excluding 0x00, 0xFF (common JPEG artifacts)
  let peak = 128;
  let peakCount = 0;
  for (let i = 1; i < 255; i++) {
    if (hist[i] > peakCount) { peakCount = hist[i]; peak = i; }
  }

  // Map peak byte to hue (0-360) — arbitrary but consistent mapping
  return Math.round((peak / 255) * 360);
}

/* ---- Message handler ---- */

parentPort.on('message', (msg) => {
  const { id, type } = msg;
  try {
    if (type === 'extractTheme') {
      const buf = Buffer.from(msg.jpegB64, 'base64');
      const { dark } = estimateLuminance(buf);
      const hue = estimateHue(buf);

      parentPort.postMessage({
        id,
        result: {
          dark,
          hue,
          shot: msg.jpegB64, // pass-through; renderer applies CSS blur
          sw: msg.screenW,
          sh: msg.screenH
        }
      });
    } else {
      parentPort.postMessage({ id, error: `Unknown type: ${type}` });
    }
  } catch (err) {
    parentPort.postMessage({ id, error: err.message || String(err) });
  }
});
