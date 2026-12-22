'use strict';
/**
 * @module features/busca-arquivos/espiar
 * @description "o pdf que fala de aluguel": quando o nome não basta, dá uma olhada leve no TEXTO dos candidatos mais
 * prováveis (uns 40: o tipo pedido, nas pastas de sempre, os mais novos), só na hora do pedido, sem guardar nada.
 * Lê sem instalar nada: txt/md/csv/html/srt…, docx/xlsx/pptx/odt (zip com XML dentro) e pdf (o texto dos streams;
 * pdf escaneado é foto e não tem texto). Roda no processo separado da busca (indice-worker.js).
 */
const fs = require('fs');
const zlib = require('zlib');

const TEXTO = ['txt', 'md', 'csv', 'log', 'srt', 'ass', 'json', 'html', 'htm', 'rtf', 'ini', 'xml', 'tex', 'js', 'py', 'ts', 'css', 'lua'];
const OFFICE = ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'];
const PDF = ['pdf'];
const ESPIAVEIS = new Set([...TEXTO, ...OFFICE, ...PDF]);
const MAX_LER = 2 * 1024 * 1024;   // no máximo 2 MB de cada arquivo
const MAX_TXT = 400 * 1024;        // e 400 mil letras de texto

const tira = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

async function _le(caminho, max) {
  const fh = await fs.promises.open(caminho, 'r');
  try { const st = await fh.stat(); const n = Math.min(st.size, max || MAX_LER); const b = Buffer.alloc(n); await fh.read(b, 0, n, 0); return { b, total: st.size }; } finally { await fh.close(); }
}

/* ---------- zip (docx/xlsx/pptx/odt) sem biblioteca ---------- */
function _zipEntradas(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return [];
  const n = buf.readUInt16LE(eocd + 10), ini = buf.readUInt32LE(eocd + 16);
  const out = [];
  let p = ini;
  for (let k = 0; k < n && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; k++) {
    const metodo = buf.readUInt16LE(p + 10), comp = buf.readUInt32LE(p + 20), ln = buf.readUInt16LE(p + 28), le = buf.readUInt16LE(p + 30), lc = buf.readUInt16LE(p + 32), loc = buf.readUInt32LE(p + 42);
    out.push({ nome: buf.toString('utf8', p + 46, p + 46 + ln), metodo, comp, loc });
    p += 46 + ln + le + lc;
  }
  return out;
}
function _zipLe(buf, e) {
  if (e.loc + 30 > buf.length || buf.readUInt32LE(e.loc) !== 0x04034b50) return null;
  const ini = e.loc + 30 + buf.readUInt16LE(e.loc + 26) + buf.readUInt16LE(e.loc + 28);
  const dados = buf.subarray(ini, ini + e.comp);
  try { return e.metodo === 0 ? dados : e.metodo === 8 ? zlib.inflateRawSync(dados, { maxOutputLength: 8 * 1024 * 1024 }) : null; } catch (_) { return null; }
}
const _xmlTexto = (x) => String(x).replace(/<\/(w:p|a:p|text:p|si|row)>/g, '\n').replace(/<(w:tab|text:tab)\/>/g, ' ').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
function textoOffice(buf) {
  const ents = _zipEntradas(buf);
  const quer = ents.filter((e) => /^(word\/document\.xml|word\/(header|footer)\d*\.xml|xl\/sharedStrings\.xml|ppt\/slides\/slide\d+\.xml|ppt\/notesSlides\/notesSlide\d+\.xml|content\.xml)$/.test(e.nome));
  quer.sort((a, b) => (a.nome.match(/\d+/) || [0])[0] - (b.nome.match(/\d+/) || [0])[0]);
  let t = '';
  for (const e of quer) { const x = _zipLe(buf, e); if (x) t += _xmlTexto(x.toString('utf8')) + '\n'; if (t.length > MAX_TXT) break; }
  return t;
}

/* ---------- pdf: o texto dos streams (Tj/TJ) ---------- */
function _pdfStr(s) {
  return s.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (m, c) => (/^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ({ n: '\n', r: '\r', t: '\t', b: '', f: '', '(': '(', ')': ')', '\\': '\\' })[c]));
}
function _hexStr(h) {
  h = h.replace(/\s+/g, ''); if (h.length % 2) h += '0';
  const b = Buffer.from(h, 'hex');
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) { let s = ''; for (let i = 2; i + 1 < b.length; i += 2) s += String.fromCharCode(b.readUInt16BE(i)); return s; }
  if (b.length && b.length % 2 === 0 && b.some((x, i) => i % 2 === 0 && x === 0)) { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(b.readUInt16BE(i)); return s; }
  return b.toString('latin1');
}
function _ops(conteudo) {
  let t = '';
  const re = /\[((?:\\.|[^\]\\])*)\]\s*TJ|\(((?:\\.|[^)\\])*)\)\s*(?:Tj|'|")|<([0-9a-fA-F\s]+)>\s*Tj|(T\*|ET|Td|TD)/g;
  let m;
  while ((m = re.exec(conteudo)) && t.length < MAX_TXT) {
    if (m[1] != null) { const partes = m[1].match(/\((?:\\.|[^)\\])*\)|<[0-9a-fA-F\s]+>|-?\d+(?:\.\d+)?/g) || []; for (const p of partes) { if (p[0] === '(') t += _pdfStr(p.slice(1, -1)); else if (p[0] === '<') t += _hexStr(p.slice(1, -1)); else if (+p < -200) t += ' '; } }
    else if (m[2] != null) t += _pdfStr(m[2]);
    else if (m[3] != null) t += _hexStr(m[3]);
    else t += m[4] === 'ET' ? '\n' : ' ';
  }
  return t;
}
function textoPdf(buf) {
  let t = '';
  let p = 0;
  const s = buf.toString('latin1');
  while (t.length < MAX_TXT) {
    const i = s.indexOf('stream', p); if (i < 0) break;
    let ini = i + 6; if (s[ini] === '\r') ini++; if (s[ini] === '\n') ini++;
    const fim = s.indexOf('endstream', ini); if (fim < 0) break;
    const dict = s.slice(Math.max(0, i - 400), i);
    const dados = buf.subarray(ini, fim);
    let c = null;
    if (/\/FlateDecode/.test(dict)) { try { c = zlib.inflateSync(dados, { maxOutputLength: 4 * 1024 * 1024 }); } catch (_) { try { c = zlib.inflateSync(dados.subarray(0, dados.length - 1)); } catch (_e) { c = null; } } }
    else if (!/\/(Filter|Subtype\s*\/Image)/.test(dict)) c = dados;
    if (c && !/\/Subtype\s*\/Image/.test(dict)) { const cs = c.toString('latin1'); if (/Tj|TJ/.test(cs)) t += _ops(cs) + '\n'; }
    p = fim + 9;
  }
  return t;
}

async function texto(caminho) {
  const ext = caminho.slice(caminho.lastIndexOf('.') + 1).toLowerCase();
  if (!ESPIAVEIS.has(ext)) return '';
  const { b } = await _le(caminho, ext === 'pdf' || OFFICE.includes(ext) ? MAX_LER * 4 : MAX_TXT);
  if (OFFICE.includes(ext)) return textoOffice(b);
  if (ext === 'pdf') return textoPdf(b);
  let t = b.toString('utf8');
  if (/^(html?|xml)$/.test(ext)) t = t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
  if (ext === 'rtf') t = t.replace(/\\[a-z]+-?\d* ?|[{}]/gi, ' ');
  return t;
}

/** trecho de ~90 letras em volta da 1ª palavra achada */
function trecho(t, palavras) {
  const tt = tira(t);
  let i = -1, w = '';
  for (const p of palavras) { const k = tt.indexOf(tira(p)); if (k >= 0 && (i < 0 || k < i)) { i = k; w = p; } }
  if (i < 0) return '';
  const a = Math.max(0, i - 40), b = Math.min(t.length, i + w.length + 50);
  return (a ? '…' : '') + t.slice(a, b).replace(/\s+/g, ' ').trim() + (b < t.length ? '…' : '');
}

/**
 * candidatos: [{ caminho, quando }] já na ordem de preferência. Lê até `max` deles (em paralelo, pouco) e devolve os que
 * têm TODAS as palavras no texto (ou no nome), com o trecho. Para em `ms`.
 */
async function procura(candidatos, palavras, o) {
  o = o || {};
  const max = o.max || 40, ms = o.ms || 2500, t0 = Date.now();
  const pal = palavras.map(tira).filter(Boolean);
  if (!pal.length) return [];
  const fila = candidatos.slice(0, max), achou = [];
  let lidos = 0;
  const um = async () => {
    while (fila.length && Date.now() - t0 < ms) {
      const c = fila.shift();
      try {
        const t = await texto(c.caminho);
        lidos++;
        if (!t) continue;
        const tt = tira(t), nome = tira(c.caminho.slice(c.caminho.lastIndexOf(require('path').sep) + 1));
        if (pal.every((p) => tt.includes(p) || nome.includes(p))) achou.push(Object.assign({}, c, { trecho: trecho(t, palavras), porConteudo: true }));
      } catch (_) { /* sem permissão, aberto por outro programa… */ }
    }
  };
  await Promise.all([um(), um(), um()]);
  return Object.assign(achou, { lidos });
}

module.exports = { ESPIAVEIS, TEXTO, OFFICE, texto, textoPdf, textoOffice, trecho, procura, tira };
