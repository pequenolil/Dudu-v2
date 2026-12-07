'use strict';
/**
 * @module ws-mini
 * @description Cliente WebSocket mínimo (só ws:// local, sem dependência), com a mesma cara do WebSocket do navegador:
 *   const ws = new WsMini('ws://127.0.0.1:49124');
 *   ws.onopen / ws.onmessage({ data }) / ws.onclose / ws.onerror / ws.close()
 *
 * Por quê: o Electron 33 roda o processo principal em Node 20, que NÃO tem WebSocket global
 * (só a partir do Node 22). O rocket-module testava `typeof WebSocket !== 'function'` e desistia em
 * silêncio — a Stats API do Rocket League nunca conectava. Usa o WebSocket global quando existir.
 *
 * Suporta: handshake, quadros de texto/binário (com continuação), ping→pong, close. Envio de texto (send).
 */
const net = require('net');
const crypto = require('crypto');

class WsMini {
  constructor(url) {
    const u = new URL(url);
    if (u.protocol !== 'ws:') throw new Error('ws-mini: só ws:// é suportado');
    this.onopen = null; this.onmessage = null; this.onclose = null; this.onerror = null;
    this.readyState = 0;   // 0 conectando, 1 aberto, 2 fechando, 3 fechado
    this._buf = Buffer.alloc(0);
    this._frag = [];        // partes de uma mensagem fragmentada
    this._fragOp = 0;
    this._aberto = false;
    const key = crypto.randomBytes(16).toString('base64');
    this._aceite = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    const sock = net.connect({ host: u.hostname, port: +u.port || 80 });
    this._sock = sock;
    sock.setNoDelay(true);
    sock.on('connect', () => {
      sock.write(
        'GET ' + (u.pathname || '/') + (u.search || '') + ' HTTP/1.1\r\n' +
        'Host: ' + u.host + '\r\n' +
        'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
        'Sec-WebSocket-Key: ' + key + '\r\nSec-WebSocket-Version: 13\r\n\r\n');
    });
    sock.on('data', (d) => { try { this._recebe(d); } catch (e) { this._erro(e); } });
    sock.on('error', (e) => this._erro(e));
    sock.on('close', () => this._fechou());
  }

  _erro(e) {
    try { if (this.onerror) this.onerror(e); } catch (_) {}
    try { this._sock.destroy(); } catch (_) {}
  }

  _fechou() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    try { if (this.onclose) this.onclose({}); } catch (_) {}
  }

  _recebe(d) {
    this._buf = Buffer.concat([this._buf, d]);
    if (!this._aberto) {
      const fim = this._buf.indexOf('\r\n\r\n');
      if (fim < 0) return;
      const cab = this._buf.slice(0, fim).toString('latin1');
      this._buf = this._buf.slice(fim + 4);
      if (!/^HTTP\/1\.1 101/.test(cab) || cab.indexOf(this._aceite) < 0) throw new Error('ws-mini: handshake recusado');
      this._aberto = true; this.readyState = 1;
      try { if (this.onopen) this.onopen({}); } catch (_) {}
    }
    for (;;) {
      const b = this._buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, mascarado = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f, p = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); p = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); p = 10; }
      let mask = null;
      if (mascarado) { if (b.length < p + 4) return; mask = b.slice(p, p + 4); p += 4; }
      if (b.length < p + len) return;
      let carga = b.slice(p, p + len);
      this._buf = b.slice(p + len);
      if (mask) { carga = Buffer.from(carga); for (let i = 0; i < carga.length; i++) carga[i] ^= mask[i & 3]; }
      if (op === 0x8) { this._envia(0x8, Buffer.alloc(0)); this.readyState = 2; try { this._sock.end(); } catch (_) {} return; }
      if (op === 0x9) { this._envia(0xA, carga); continue; }   // ping -> pong
      if (op === 0xA) continue;                                 // pong
      if (op === 0x1 || op === 0x2) { this._fragOp = op; this._frag = [carga]; }
      else if (op === 0x0) this._frag.push(carga);
      else continue;
      if (fin) {
        const tudo = Buffer.concat(this._frag); this._frag = [];
        const data = this._fragOp === 0x1 ? tudo.toString('utf8') : tudo;
        try { if (this.onmessage) this.onmessage({ data }); } catch (_) {}
      }
    }
  }

  /* Cliente SEMPRE mascara o que envia (RFC 6455). */
  _envia(op, carga) {
    if (this.readyState > 1 && op !== 0x8) return;
    const len = carga.length;
    const cab = len < 126 ? Buffer.from([0x80 | op, 0x80 | len])
      : len < 65536 ? Buffer.from([0x80 | op, 0x80 | 126, len >> 8, len & 255])
      : (() => { const h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 0x80 | 127; h.writeBigUInt64BE(BigInt(len), 2); return h; })();
    const mask = crypto.randomBytes(4), m = Buffer.from(carga);
    for (let i = 0; i < m.length; i++) m[i] ^= mask[i & 3];
    try { this._sock.write(Buffer.concat([cab, mask, m])); } catch (_) {}
  }

  send(texto) { this._envia(0x1, Buffer.from(String(texto), 'utf8')); }

  close() {
    if (this.readyState >= 2) return;
    if (this.readyState === 1) this._envia(0x8, Buffer.alloc(0));
    this.readyState = 2;
    try { this._sock.end(); } catch (_) {}
    setTimeout(() => { try { this._sock.destroy(); } catch (_) {} }, 1000).unref();
  }
}

/** WebSocket global (Node 22+/navegador) ou este cliente mínimo. */
module.exports = (typeof globalThis.WebSocket === 'function') ? globalThis.WebSocket : WsMini;
module.exports.WsMini = WsMini;
