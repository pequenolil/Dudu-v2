'use strict';
/* Tracking das réguas › etapa 3 (30/12/2026): worker do acompanhamento automático.
 * Roda o rastreio-nucleo.js fora da tela. Guarda a foto inicial e uma recente (para quando o desenho muda),
 * recebe os pixels da área marcada, converte para cinza e devolve só o resultado pequeno.
 * 30/12 (rápido): além da foto cheia, guarda uma versão reduzida (~190 px no maior lado). Quando o zoom
 * muda, a busca completa acha o lugar nessa reduzida (~25 ms) e `achaPerto` na foto cheia (raio 24 px)
 * refina em ~20 ms; se não der, cai no `acha()` cheio de sempre. A precisão final é da foto cheia.
 * Módulo separado: apagar o arquivo e a chamada em rastreio.js desliga o acompanhamento. */
if (typeof importScripts === 'function') importScripts('rastreio-nucleo.js');

var N = null;
function nucleo() {
  if (N) return N;
  if (typeof RastreioNucleo !== 'undefined') N = RastreioNucleo;
  else if (typeof self !== 'undefined' && self.RastreioNucleo) N = self.RastreioNucleo;
  if (!N) throw new Error('O rastreio-nucleo.js não carregou no worker.');
  return N;
}

var inicial = null, recente = null, ultima = null;
var LADO_REDUZIDO = 190, RAIO_REFINO = 24;

function cinzaDeRgba(u8, w, h) {
  var n = w * h, g = new Float32Array(n);
  for (var i = 0, j = 0; i < n; i++, j += 4) g[i] = (u8[j] * 77 + u8[j + 1] * 150 + u8[j + 2] * 29) >> 8;
  return g;
}

function bytesDe(dado) {
  if (!dado) return null;
  if (dado.buffer) return new Uint8Array(dado.buffer, dado.byteOffset || 0, dado.byteLength || dado.length);
  if (typeof dado.byteLength === 'number') return new Uint8Array(dado);   // ArrayBuffer transferido pelo postMessage
  return dado;
}

function fatorReducao(w, h) {
  var k = Math.max(2, Math.ceil(Math.max(w, h) / LADO_REDUZIDO));
  var teto = Math.floor(Math.min(w, h) / 16);
  if (teto >= 2 && k > teto) k = teto;
  return k;
}

/* Média de blocos k × k (mantém o traço e o cinza do papel). */
function reduzCinza(g, w, h, k) {
  var W = Math.floor(w / k), H = Math.floor(h / k);
  if (W < 8 || H < 8) return null;
  var o = new Float32Array(W * H), kk = k * k;
  for (var y = 0; y < H; y++) {
    for (var x = 0; x < W; x++) {
      var s = 0, x0 = x * k, y0 = y * k;
      for (var j = 0; j < k; j++) {
        var base = (y0 + j) * w + x0;
        for (var i = 0; i < k; i++) s += g[base + i];
      }
      o[y * W + x] = s / kk;
    }
  }
  return { g: o, w: W, h: H };
}

function prepararDe(rgba, w, h, k) {
  var u8 = bytesDe(rgba);
  if (!u8 || !(w > 0) || !(h > 0) || u8.length < w * h * 4) throw new Error('A foto veio vazia ou com tamanho errado.');
  var cinza = cinzaDeRgba(u8, w, h);
  var kk = k > 0 ? k : fatorReducao(w, h);
  var red = reduzCinza(cinza, w, h, kk);
  var pc = red ? nucleo().preparar(red.g, red.w, red.h) : null;
  return { w: w, h: h, k: kk, p: nucleo().preparar(cinza, w, h), pc: pc };
}

/* Busca completa rápida: acha na reduzida e refina na cheia; se qualquer passo falhar, usa o acha() cheio. */
function achaRapido(ref, atual, escala) {
  var nucleoOk = nucleo();
  if (ref.pc && atual.pc && escala > 0) {
    var c = nucleoOk.acha(ref.pc, atual.pc, escala);
    if (c && c.ok) {
      var k = ref.k || 1;
      var f = nucleoOk.achaPerto(ref.p, atual.p, { e: c.escala, x: c.x * k, y: c.y * k }, escala, RAIO_REFINO);
      if (f && f.ok) return f;
    }
  }
  return nucleoOk.acha(ref.p, atual.p, escala);
}

function resultadoDe(r) {
  return { ok: !!r.ok, x: r.x, y: r.y, escala: r.escala, nota: r.nota, folga: r.folga || 0, motivo: r.motivo || '' };
}

function trata(m) {
  var id = m && m.id;
  try {
    if (!m || !m.tipo) return;
    if (m.tipo === 'iniciar') {
      inicial = prepararDe(m.rgba, m.w, m.h, 0);
      recente = null; ultima = null;
      self.postMessage({ tipo: 'resposta', id: id, acao: 'iniciar', ok: true, w: m.w, h: m.h, k: inicial.k });
      return;
    }
    if (m.tipo === 'conta') {
      if (!inicial) throw new Error('Nenhuma foto inicial preparada.');
      var usarRecente = m.alvo === 'recente' && !!recente;
      var ref = usarRecente ? recente : inicial;
      var atual = prepararDe(m.rgba, m.w, m.h, ref.k);
      var r;
      if (m.modo === 'perto') r = nucleo().achaPerto(ref.p, atual.p, m.ultima || { e: 1, x: 0, y: 0 }, m.escala, m.raio || 40);
      else r = achaRapido(ref, atual, m.escala);
      if (r && r.ok) ultima = atual;   // falha não estraga a última foto boa para promover
      var out = resultadoDe(r);
      out.tipo = 'resposta'; out.id = id; out.acao = 'conta'; out.alvo = usarRecente ? 'recente' : 'inicial';
      self.postMessage(out);
      return;
    }
    if (m.tipo === 'promover') {
      if (!ultima) throw new Error('Nenhuma foto atual para guardar.');
      recente = ultima;
      self.postMessage({ tipo: 'resposta', id: id, acao: 'promover', ok: true });
      return;
    }
    if (m.tipo === 'limpar') {
      inicial = null; recente = null; ultima = null;
    }
  } catch (e) {
    self.postMessage({ tipo: 'resposta', id: id, acao: (m && m.tipo) || '', ok: false, erro: (e && e.message) || String(e) });
  }
}

if (typeof self !== 'undefined') self.onmessage = function (ev) { trata(ev.data); };
