'use strict';
/**
 * Leitor mínimo de SQLite, só leitura, sem dependência (27/12). Serve para abrir os pincéis do Clip Studio (.sut), que
 * são bancos SQLite com as configurações e a imagem da ponta. O Electron 33 ainda não tem node:sqlite e não dá para
 * instalar pacote no PC do Lucas pela sessão, então isto segue o formato oficial do arquivo
 * (https://www.sqlite.org/fileformat.html): cabeçalho de 100 bytes, páginas de b-tree de tabela (0x0D folha, 0x05
 * interior), registros com tipos seriais e páginas de transbordo para BLOBs grandes. Não lê índices nem WITHOUT ROWID
 * (não precisa), e não escreve nada.
 *
 *   const db = abre(buffer); db.tabelas() -> [{ nome, sql, raiz }]; db.linhas('Tabela') -> [{ coluna: valor, ... }]
 */

function varint(b, o) {
  let v = 0n;
  for (let i = 0; i < 9; i++) {
    const c = b[o + i];
    if (i === 8) { v = (v << 8n) | BigInt(c); return [v, 9]; }
    v = (v << 7n) | BigInt(c & 0x7f);
    if (!(c & 0x80)) return [v, i + 1];
  }
  return [v, 9];
}
const num = (big) => (big <= BigInt(Number.MAX_SAFE_INTEGER) && big >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(big) : big);

function abre(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 100 || buf.toString('latin1', 0, 15) !== 'SQLite format 3') throw new Error('não é um banco SQLite');
  let tamPag = buf.readUInt16BE(16); if (tamPag === 1) tamPag = 65536;
  const reserva = buf[20], util = tamPag - reserva;
  const enc = buf.readUInt32BE(56);   // 1 utf8, 2 utf16le, 3 utf16be
  const pagina = (n) => { const o = (n - 1) * tamPag; if (o < 0 || o + tamPag > buf.length) throw new Error('página fora do arquivo: ' + n); return o; };
  const texto = (b) => (enc === 2 ? b.toString('utf16le') : enc === 3 ? Buffer.from(b).swap16().toString('utf16le') : b.toString('utf8'));

  /* conteúdo de uma célula de folha de tabela, juntando as páginas de transbordo */
  function payload(base, o, total) {
    const X = util - 35, M = Math.floor(((util - 12) * 32) / 255) - 23;
    let local = total;
    if (total > X) { const K = M + ((total - M) % (util - 4)); local = K <= X ? K : M; }
    const partes = [buf.subarray(base + o, base + o + local)];
    let falta = total - local;
    if (falta > 0) {
      let prox = buf.readUInt32BE(base + o + local), guarda = 0;
      while (prox && falta > 0 && guarda++ < 200000) {
        const p = pagina(prox), n = Math.min(falta, util - 4);
        partes.push(buf.subarray(p + 4, p + 4 + n)); falta -= n; prox = buf.readUInt32BE(p);
      }
    }
    return Buffer.concat(partes);
  }
  function registro(p) {
    let [tamCab, k] = varint(p, 0); tamCab = Number(tamCab);
    const tipos = []; let o = k;
    while (o < tamCab) { const [t, n] = varint(p, o); tipos.push(Number(t)); o += n; }
    const vals = []; o = tamCab;
    for (const t of tipos) {
      if (t === 0) vals.push(null);
      else if (t >= 1 && t <= 6) {
        const n = [0, 1, 2, 3, 4, 6, 8][t]; let v = 0n;
        for (let i = 0; i < n; i++) v = (v << 8n) | BigInt(p[o + i]);
        if (p[o] & 0x80) v -= 1n << BigInt(n * 8);
        vals.push(num(v)); o += n;
      } else if (t === 7) { vals.push(p.readDoubleBE(o)); o += 8; }
      else if (t === 8) vals.push(0); else if (t === 9) vals.push(1);
      else if (t >= 12 && t % 2 === 0) { const n = (t - 12) / 2; vals.push(Buffer.from(p.subarray(o, o + n))); o += n; }
      else if (t >= 13) { const n = (t - 13) / 2; vals.push(texto(p.subarray(o, o + n))); o += n; }
      else vals.push(null);
    }
    return vals;
  }
  /* percorre a b-tree de tabela a partir da raiz e devolve [rowid, valores] */
  function varre(raiz, cada) {
    const pilha = [raiz]; let guarda = 0;
    while (pilha.length && guarda++ < 1000000) {
      const n = pilha.pop(), base = pagina(n), h = base + (n === 1 ? 100 : 0), tipo = buf[h], cel = buf.readUInt16BE(h + 3);
      if (tipo === 0x05) {
        const filhos = [];
        for (let i = 0; i < cel; i++) filhos.push(buf.readUInt32BE(base + buf.readUInt16BE(h + 12 + i * 2)));
        filhos.push(buf.readUInt32BE(h + 8));
        for (let i = filhos.length - 1; i >= 0; i--) pilha.push(filhos[i]);
      } else if (tipo === 0x0d) {
        for (let i = 0; i < cel; i++) {
          let o = buf.readUInt16BE(h + 8 + i * 2);
          const [tot, a] = varint(buf, base + o); o += a;
          const [rowid, b2] = varint(buf, base + o); o += b2;
          cada(num(rowid), registro(payload(base, o, Number(tot))));
        }
      }   // índices (0x02/0x0a) não interessam
    }
  }
  function tabelas() {
    const L = [];
    varre(1, (_id, v) => { if (v[0] === 'table') L.push({ nome: v[1], raiz: v[3], sql: v[4] || '' }); });
    return L;
  }
  function colunas(sql) {
    const m = String(sql).match(/\(([\s\S]*)\)/); if (!m) return [];
    const cols = []; let nivel = 0, atual = '';
    for (const ch of m[1]) { if (ch === '(') nivel++; if (ch === ')') nivel--; if (ch === ',' && !nivel) { cols.push(atual); atual = ''; } else atual += ch; }
    if (atual.trim()) cols.push(atual);
    return cols.map((c) => c.trim()).filter((c) => !/^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i.test(c))
      .map((c) => { const t = c.match(/^["`[]?([^"`\]\s]+)["`\]]?\s*(.*)$/); return { nome: t ? t[1] : c, tipo: t ? t[2] : '' }; });
  }
  function linhas(nome, limite) {
    const t = tabelas().find((x) => x.nome === nome); if (!t) return [];
    const cols = colunas(t.sql), pk = cols.findIndex((c) => /INTEGER\s+PRIMARY\s+KEY/i.test(c.tipo)), L = [];
    try {
      varre(t.raiz, (id, v) => {
        if (limite && L.length >= limite) return;
        const o = {}; cols.forEach((c, i) => { o[c.nome] = i === pk && v[i] == null ? id : v[i]; }); o._rowid = id; L.push(o);
      });
    } catch (e) { if (!L.length) throw e; }   // arquivo cortado no fim: fica com o que deu para ler
    return L;
  }
  return { tabelas, linhas, colunas };
}

module.exports = { abre };
