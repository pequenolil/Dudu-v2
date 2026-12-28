'use strict';
/**
 * @module galeria/imagem
 * @description Leitura barata de imagens para a Galeria do Du-Du.
 *
 *   dimensoes(caminho)          -> { w, h } | null   (lê só o cabeçalho: png, jpg, gif, webp, bmp)
 *   miniatura(caminho, lado)    -> Promise<NativeImage|null>  (miniatura do Windows: abre webp/gif/bmp também)
 *   analisa(img)                -> { hash, cores }  (dHash de 64 bits em hex + até 5 cores dominantes)
 *   hamming(a, b)               -> nº de bits diferentes entre dois hashes (64 se faltar um)
 *   distCor(hexA, hexB)         -> distância RGB 0..441
 *
 * Nada aqui grava em disco nem chama rede.
 */
const fs = require('fs');

const EXT_IMG = /\.(png|jpe?g|gif|webp|bmp|avif)$/i;

/* ---------------- dimensões pelo cabeçalho ---------------- */

function _lePrefixo(caminho, n) {
  let fd = null;
  try {
    fd = fs.openSync(caminho, 'r');
    const buf = Buffer.alloc(n);
    const lidos = fs.readSync(fd, buf, 0, n, 0);
    return buf.subarray(0, lidos);
  } catch (_) { return null; }
  finally { if (fd !== null) { try { fs.closeSync(fd); } catch (_) {} } }
}

function dimensoesDoBuffer(b) {
  if (!b || b.length < 26) return null;
  // PNG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  // GIF
  if (b.toString('ascii', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  // BMP
  if (b[0] === 0x42 && b[1] === 0x4d) return { w: Math.abs(b.readInt32LE(18)), h: Math.abs(b.readInt32LE(22)) };
  // WEBP
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' && b.length >= 30) {
    const tipo = b.toString('ascii', 12, 16);
    if (tipo === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (tipo === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
    if (tipo === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
    return null;
  }
  // JPEG: percorre os marcadores até um SOFn
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      if (len < 2) return null;
      i += 2 + len;
    }
  }
  return null;
}

function dimensoes(caminho) {
  const d = dimensoesDoBuffer(_lePrefixo(caminho, 256 * 1024));
  return d && d.w > 0 && d.h > 0 ? d : null;
}

/* ---------------- miniatura ---------------- */

async function miniatura(caminho, lado = 320) {
  const { nativeImage } = require('electron');
  /* vídeo (28/12): um quadro pelo ffmpeg fora do Du-Du; a miniatura do Windows leria o vídeo aqui dentro */
  if (require('./videos').EXT_VID.test(String(caminho || ''))) {
    const q = await require('./videos').quadro(caminho, lado);
    if (!q.jpg) return null;
    const ni = nativeImage.createFromBuffer(q.jpg); return ni && !ni.isEmpty() ? ni : null;
  }
  try {
    const img = await nativeImage.createThumbnailFromPath(caminho, { width: lado, height: lado });
    if (img && !img.isEmpty()) return img;
  } catch (_) { /* sem miniatura do Windows: tenta abrir direto (png/jpg) */ }
  try {
    const img = nativeImage.createFromPath(caminho);
    if (!img || img.isEmpty()) return null;
    const { width, height } = img.getSize();
    if (Math.max(width, height) <= lado) return img;
    return width >= height ? img.resize({ width: lado, quality: 'good' }) : img.resize({ height: lado, quality: 'good' });
  } catch (_) { return null; }
}

/* ---------------- análise: dHash + cores ---------------- */

/** bitmap BGRA -> luma por pixel */
function _luma(px, i) { return 0.114 * px[i] + 0.587 * px[i + 1] + 0.299 * px[i + 2]; }

/** dHash a partir de um bitmap BGRA 9x8 */
function dhashDeBitmap(px) {
  let hex = '';
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) {
      const a = _luma(px, (y * 9 + x) * 4), b = _luma(px, (y * 9 + x + 1) * 4);
      byte = (byte << 1) | (a > b ? 1 : 0);
    }
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

const _hex2 = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');

/** Cores dominantes de um bitmap BGRA: baldes de 4 bits por canal; devolve até `max` cores com fração >= 4%. */
function coresDeBitmap(px, max = 5) {
  const baldes = new Map();
  let total = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] < 128) continue;   // transparente
    const k = ((px[i + 2] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i] >> 4);
    let s = baldes.get(k);
    if (!s) { s = { r: 0, g: 0, b: 0, n: 0 }; baldes.set(k, s); }
    s.r += px[i + 2]; s.g += px[i + 1]; s.b += px[i]; s.n++; total++;
  }
  if (!total) return [];
  // junta baldes vizinhos parecidos (distância < 40) para não sair 5 tons do mesmo azul
  const lista = [...baldes.values()].sort((a, b) => b.n - a.n).map((s) => ({ r: s.r / s.n, g: s.g / s.n, b: s.b / s.n, n: s.n }));
  const finais = [];
  for (const c of lista) {
    const igual = finais.find((f) => Math.hypot(f.r - c.r, f.g - c.g, f.b - c.b) < 40);
    if (igual) {
      const n = igual.n + c.n;
      igual.r = (igual.r * igual.n + c.r * c.n) / n; igual.g = (igual.g * igual.n + c.g * c.n) / n; igual.b = (igual.b * igual.n + c.b * c.n) / n; igual.n = n;
    } else finais.push({ ...c });
  }
  return finais.sort((a, b) => b.n - a.n)
    .filter((c) => c.n / total >= 0.04)
    .slice(0, max)
    .map((c) => ({ c: '#' + _hex2(c.r) + _hex2(c.g) + _hex2(c.b), r: Math.round((c.n / total) * 100) / 100 }));
}

function analisa(img) {
  try {
    if (!img || img.isEmpty()) return { hash: null, cores: [] };
    const hash = dhashDeBitmap(img.resize({ width: 9, height: 8, quality: 'good' }).toBitmap());
    const cores = coresDeBitmap(img.resize({ width: 32, height: 32, quality: 'good' }).toBitmap());
    return { hash, cores };
  } catch (_) { return { hash: null, cores: [] }; }
}

const _bits = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
function hamming(a, b) {
  if (!a || !b || a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += _bits[parseInt(a[i], 16) ^ parseInt(b[i], 16)];
  return d;
}

function _rgb(hex) {
  const h = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function distCor(a, b) {
  const x = _rgb(a), y = _rgb(b);
  if (!x || !y) return 999;
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

module.exports = { EXT_IMG, dimensoes, dimensoesDoBuffer, miniatura, analisa, dhashDeBitmap, coresDeBitmap, hamming, distCor };
