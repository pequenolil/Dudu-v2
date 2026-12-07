'use strict';
/**
 * @module audio-validator-worker
 * @description Worker thread for WAV audio analysis.
 * Receives { id, wavBuf, textLen, rmsThreshold, maxSilenceMs }
 * Returns  { id, result: { ok, trimmedBuffer, reason } }
 */
const { parentPort } = require('worker_threads');

function parseWav(buf) {
  if (buf.length < 44) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF') return null;
  if (buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  let offset = 12, fmt = null, dataOffset = 0, dataSize = 0;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const sz = buf.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      fmt = { audioFormat: buf.readUInt16LE(offset+8), numChannels: buf.readUInt16LE(offset+10),
        sampleRate: buf.readUInt32LE(offset+12), byteRate: buf.readUInt32LE(offset+16),
        bitsPerSample: buf.readUInt16LE(offset+22) };
    } else if (id === 'data') { dataOffset = offset + 8; dataSize = sz; break; }
    offset += 8 + sz + (sz % 2);
  }
  return fmt && dataOffset ? { fmt, dataOffset, dataSize } : null;
}

function toFloat32(buf, fmt, off, size) {
  const bps = fmt.bitsPerSample / 8;
  const n = Math.floor(size / bps);
  const s = new Float32Array(n);
  if (fmt.bitsPerSample === 16) { for (let i = 0; i < n; i++) s[i] = buf.readInt16LE(off + i*2) / 32768; }
  else if (fmt.bitsPerSample === 32 && fmt.audioFormat === 3) { for (let i = 0; i < n; i++) s[i] = buf.readFloatLE(off + i*4); }
  else if (fmt.bitsPerSample === 8) { for (let i = 0; i < n; i++) s[i] = (buf[off+i] - 128) / 128; }
  else return null;
  return s;
}

function rms(s, a, b) { let sum = 0; for (let i = a; i < b; i++) sum += s[i]*s[i]; return b > a ? Math.sqrt(sum/(b-a)) : 0; }

function findVoiceStart(s, thr, win) {
  for (let i = 0; i < s.length - win; i += win) if (rms(s, i, i+win) > thr) return Math.max(0, i - win);
  return 0;
}

function detectLoop(s, sr) {
  const c = sr;
  if (s.length < c * 3) return false;
  const m = Math.floor(s.length/2), a = Math.max(0, m - Math.floor(c/2));
  const c1 = s.subarray(a, a+c), c2 = s.subarray(a+c, a+c*2);
  if (c2.length < c) return false;
  let dot=0, n1=0, n2=0;
  for (let i = 0; i < c; i++) { dot += c1[i]*c2[i]; n1 += c1[i]*c1[i]; n2 += c2[i]*c2[i]; }
  const d = Math.sqrt(n1*n2);
  return d > 0 && (dot/d) > 0.92;
}

parentPort.on('message', (msg) => {
  try {
    const buf = Buffer.from(msg.wavBuf);
    const p = parseWav(buf);
    if (!p) { parentPort.postMessage({ id: msg.id, result: { ok: false, trimmedBuffer: null, reason: 'invalid-wav' } }); return; }
    const { fmt, dataOffset, dataSize } = p;
    if (dataSize / fmt.byteRate < 0.15) { parentPort.postMessage({ id: msg.id, result: { ok: false, trimmedBuffer: null, reason: 'too-short' } }); return; }
    const samples = toFloat32(buf, fmt, dataOffset, dataSize);
    if (!samples) { parentPort.postMessage({ id: msg.id, result: { ok: true, trimmedBuffer: buf, reason: null } }); return; }
    if (rms(samples, 0, samples.length) < msg.rmsThreshold) { parentPort.postMessage({ id: msg.id, result: { ok: false, trimmedBuffer: null, reason: 'whisper' } }); return; }
    if (detectLoop(samples, fmt.sampleRate)) { parentPort.postMessage({ id: msg.id, result: { ok: false, trimmedBuffer: null, reason: 'hallucination' } }); return; }
    const win = Math.floor(fmt.sampleRate * 0.02);
    const vs = findVoiceStart(samples, msg.rmsThreshold * 2, win);
    const maxSil = Math.floor((msg.maxSilenceMs / 1000) * fmt.sampleRate * fmt.numChannels);
    let out = buf;
    if (vs > maxSil) {
      const trim = vs * (fmt.bitsPerSample / 8);
      const newDs = dataSize - trim;
      const nb = Buffer.alloc(dataOffset + newDs);
      buf.copy(nb, 0, 0, dataOffset);
      buf.copy(nb, dataOffset, dataOffset + trim, dataOffset + dataSize);
      nb.writeUInt32LE(nb.length - 8, 4);
      nb.writeUInt32LE(newDs, dataOffset - 4);
      out = nb;
    }
    parentPort.postMessage({ id: msg.id, result: { ok: true, trimmedBuffer: out, reason: null } });
  } catch (e) { parentPort.postMessage({ id: msg.id, error: e.message }); }
});
