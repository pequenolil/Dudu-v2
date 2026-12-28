'use strict';
/**
 * @module mural-pdf
 * @description PDF de uma página com uma imagem JPEG (28/12, "exportar o mural em PDF"). Feito à mão (o formato é
 * simples) para não precisar de biblioteca: a página tem o tamanho da imagem (96 ppp → pontos de 72).
 */
function jpegParaPdf(jpeg, largura, altura) {
  const W = Math.max(1, Math.round(largura * 0.75 * 100) / 100), H = Math.max(1, Math.round(altura * 0.75 * 100) / 100);
  const partes = [], ofs = [];
  let tam = 0;
  const poe = (b) => { const buf = Buffer.isBuffer(b) ? b : Buffer.from(b, 'binary'); partes.push(buf); tam += buf.length; };
  const obj = (n, corpo) => { ofs[n] = tam; poe(n + ' 0 obj\n'); if (Array.isArray(corpo)) corpo.forEach(poe); else poe(corpo); poe('\nendobj\n'); };
  poe('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
  obj(4, ['<< /Type /XObject /Subtype /Image /Width ' + largura + ' /Height ' + altura + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n', jpeg, '\nendstream']);
  const conteudo = 'q ' + W + ' 0 0 ' + H + ' 0 0 cm /Im0 Do Q';
  obj(5, '<< /Length ' + conteudo.length + ' >>\nstream\n' + conteudo + '\nendstream');
  const xref = tam;
  let x = 'xref\n0 6\n0000000000 65535 f \n';
  for (let i = 1; i <= 5; i++) x += String(ofs[i]).padStart(10, '0') + ' 00000 n \n';
  poe(x + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  return Buffer.concat(partes);
}
module.exports = { jpegParaPdf };
