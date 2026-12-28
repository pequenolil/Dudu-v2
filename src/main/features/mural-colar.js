'use strict';
/**
 * @module features/mural-colar
 * @description Ctrl+V no Mural (28/12, pedido do Lucas: "copiar imagens pra dentro do mural sem depender da Galeria").
 * O navegador não entrega arquivos copiados no Explorer; aqui o Du-Du lê a área de transferência do Windows:
 *   - arquivos copiados (CF_HDROP: todos; FileNameW: o primeiro) → caminhos;
 *   - senão, uma imagem (print, "copiar imagem") → data:image/png.
 * Devolve { caminhos: [] } ou { imagem: 'data:…' } ou {}.
 */
const fs = require('fs');

/** DROPFILES: pFiles (uint32) no começo, fWide (uint32) no byte 16; depois nomes separados por \0 e um \0 a mais no fim. */
function _hdrop(buf) {
  if (!buf || buf.length < 22) return [];
  const ini = buf.readUInt32LE(0), wide = buf.readUInt32LE(16) !== 0;
  if (ini < 20 || ini >= buf.length) return [];
  const txt = wide ? buf.slice(ini).toString('utf16le') : buf.slice(ini).toString('latin1');
  return txt.split('\u0000').filter(Boolean).slice(0, 50);
}

function ler() {
  const { clipboard } = require('electron');
  let cams = [];
  try { cams = _hdrop(clipboard.readBuffer('CF_HDROP')); } catch (e) { cams = []; /* esperado: formato não existe */ }
  if (!cams.length) {
    try { const n = clipboard.readBuffer('FileNameW').toString('utf16le').replace(/\u0000+$/g, '').split('\u0000')[0]; if (n) cams = [n]; } catch (e) { /* esperado: sem arquivo copiado */ }
  }
  cams = cams.filter((c) => { try { return fs.statSync(c).isFile(); } catch (e) { return false; /* esperado: caminho que não existe */ } });
  if (cams.length) return { caminhos: cams };
  try { const im = clipboard.readImage(); if (im && !im.isEmpty()) return { imagem: im.toDataURL() }; } catch (e) { /* esperado: sem imagem */ }
  return {};
}

module.exports = { ler, _hdrop };
