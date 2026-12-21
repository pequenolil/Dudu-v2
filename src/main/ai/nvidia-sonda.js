'use strict';
/**
 * @module ai/nvidia-sonda
 * @description Descobre o que a chave da NVIDIA (ai.nvidia.key) libera de verdade, sem a pessoa fazer nada: roda sozinha
 * ~40 s depois de abrir o Du-Du quando a chave é nova (ou a última sonda tem mais de 7 dias), e grava o resultado no log
 * ("[nvidia-sonda] ...") e em state.nvidiaSonda. Serve para decidir a busca pelo sentido na nuvem (embeddings) e a
 * Ref 3D (TRELLIS) — o Claude não consegue chamar a API da NVIDIA de fora do PC.
 *
 * Gasta poucos pedidos (~5; o grátis aceita ~40 por minuto): lista de modelos, 1 embedding de texto, 1 de imagem e
 * 1-2 pedidos ao TRELLIS (imagem → 3D). Se o TRELLIS devolver um .glb, ele fica em <userData>/nvidia-sonda.glb.
 * Nenhuma imagem da pessoa sai do PC: a imagem de teste é uma bolinha desenhada aqui.
 */
const crypto = require('crypto');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const _lazy = (f) => { let m = null; return () => m || (m = f()); };
const config = _lazy(() => require('../config-store'));
const state = _lazy(() => require('../state-store'));

const BASE = 'https://integrate.api.nvidia.com/v1';
const TRELLIS_URLS = ['https://ai.api.nvidia.com/v1/genai/microsoft/trellis', 'https://ai.api.nvidia.com/v1/genai/microsoft/trellis.2'];
const EMBED_PREF = [/nvclip/i, /nemotron.*embed/i, /llama.*embed/i, /nv-?embed/i, /embed/i];
const IDADE_MAX = 7 * 24 * 3600000;
const VERSAO = 3;   // subir quando a sonda mudar: roda de novo uma vez

let _fetch = (...a) => fetch(...a);
let _rodando = false;
const _log = (s) => console.log('[nvidia-sonda] ' + s);

const _chave = () => String(config().get('ai.nvidia.key', '') || '').trim();
const _hash = (k) => crypto.createHash('sha256').update(k).digest('hex').slice(0, 12);

/** PNG 256x256 de uma bolinha laranja sombreada em fundo branco (imagem de teste, gerada aqui). */
function _pngBolinha(n = 256) {
  const linhas = Buffer.alloc((n * 3 + 1) * n);
  const c = n / 2, r = n * 0.36;
  for (let y = 0; y < n; y++) {
    const o = y * (n * 3 + 1);
    linhas[o] = 0;
    for (let x = 0; x < n; x++) {
      const dx = x - c, dy = y - c, d = Math.sqrt(dx * dx + dy * dy);
      let R = 255, G = 255, B = 255;
      if (d < r) {
        const z = Math.sqrt(Math.max(0, r * r - d * d)) / r;
        const luz = Math.max(0.15, (-dx * 0.5 - dy * 0.6 + z * r * 0.6) / r);
        R = Math.min(255, Math.round(240 * luz + 15)); G = Math.min(255, Math.round(130 * luz + 10)); B = Math.round(40 * luz);
      }
      linhas[o + 1 + x * 3] = R; linhas[o + 2 + x * 3] = G; linhas[o + 3 + x * 3] = B;
    }
  }
  const crcT = (() => { const t = []; for (let i = 0; i < 256; i++) { let k = i; for (let j = 0; j < 8; j++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1; t[i] = k >>> 0; } return t; })();
  const crc = (b) => { let k = 0xffffffff; for (const v of b) k = crcT[(k ^ v) & 255] ^ (k >>> 8); return (k ^ 0xffffffff) >>> 0; };
  const bloco = (tipo, dados) => { const t = Buffer.from(tipo, 'ascii'); const l = Buffer.alloc(4); l.writeUInt32BE(dados.length); const cc = Buffer.alloc(4); cc.writeUInt32BE(crc(Buffer.concat([t, dados]))); return Buffer.concat([l, t, dados, cc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco('IHDR', ihdr), bloco('IDAT', zlib.deflateSync(linhas)), bloco('IEND', Buffer.alloc(0))]);
}

async function _pede(url, corpo, ms) {
  const t0 = Date.now();
  const r = await _fetch(url, {
    method: corpo ? 'POST' : 'GET',
    headers: Object.assign({ authorization: 'Bearer ' + _chave(), accept: 'application/json' }, corpo ? { 'content-type': 'application/json' } : {}),
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(ms || 30000)
  });
  const txt = await r.text().catch(() => '');
  let j = null; try { j = JSON.parse(txt); } catch (_) { /* não é JSON */ }
  return { status: r.status, ok: r.ok, j, txt, ms: Date.now() - t0, tipo: (r.headers && r.headers.get && r.headers.get('content-type')) || '' };
}
const _erroDe = (r) => (r.j && ((r.j.error && (r.j.error.message || r.j.error)) || r.j.detail || r.j.title || r.j.message)) || String(r.txt || '').slice(0, 160);

/** Procura um .glb (base64) em qualquer lugar da resposta do TRELLIS. */
function _achaGlb(j) {
  const visto = new Set();
  const anda = (v) => {
    if (!v || visto.has(v)) return null;
    if (typeof v === 'string') { if (v.length > 200) { const b = Buffer.from(v.replace(/^data:[^,]*,/, ''), 'base64'); if (b.slice(0, 4).toString('ascii') === 'glTF') return b; } return null; }
    if (typeof v !== 'object') return null;
    visto.add(v);
    for (const x of Array.isArray(v) ? v : Object.values(v)) { const b = anda(x); if (b) return b; }
    return null;
  };
  return anda(j);
}

async function rodar(opts) {
  opts = opts || {};
  const k = _chave();
  if (!k) return { ok: false, msg: 'sem chave da NVIDIA' };
  if (_rodando) return { ok: false, msg: 'já está rodando' };
  _rodando = true;
  const R = { quando: Date.now(), chave: _hash(k), versao: VERSAO };
  try {
    /* 1) modelos */
    try {
      const r = await _pede(BASE + '/models');
      if (r.status === 401 || r.status === 403) { R.chaveOk = false; R.erro = 'chave recusada (' + r.status + ')'; _log('chave recusada pela NVIDIA (' + r.status + '): ' + _erroDe(r)); return R; }
      const ids = ((r.j && r.j.data) || []).map((m) => String(m.id || ''));
      R.chaveOk = true;
      R.modelos = { total: ids.length, embed: ids.filter((i) => /embed|nvclip/i.test(i)), visao: ids.filter((i) => /vl\b|vision|vlm|-vl-|scout|maverick|pixtral|gemma-3/i.test(i)).slice(0, 25), tresD: ids.filter((i) => /trellis|3d/i.test(i)) };
      _log('modelos da conta: ' + ids.join(', '));
      _log('chave ok; ' + ids.length + ' modelos. embeddings: ' + (R.modelos.embed.join(', ') || 'nenhum') + ' | 3D na lista: ' + (R.modelos.tresD.join(', ') || 'nenhum'));
    } catch (e) { R.erro = 'sem conexão: ' + (e && e.message); _log('não consegui falar com a NVIDIA: ' + (e && e.message)); return R; }

    const png = _pngBolinha();
    const dataUrl = 'data:image/png;base64,' + png.toString('base64');

    /* 2) embeddings (texto e imagem) */
    const emb = R.modelos.embed.slice().sort((a, b) => EMBED_PREF.findIndex((x) => x.test(a)) - EMBED_PREF.findIndex((x) => x.test(b)));
    R.embed = [];
    for (const modelo of emb.slice(0, 4)) {
      const e = { modelo };
      try {
        const t = await _pede(BASE + '/embeddings', { model: modelo, input: ['menina de vestido vermelho correndo na chuva'], input_type: 'query', encoding_format: 'float', truncate: 'END' });
        const v = t.j && t.j.data && t.j.data[0] && t.j.data[0].embedding;
        e.texto = Array.isArray(v) ? { ok: true, dim: v.length, ms: t.ms } : { ok: false, status: t.status, erro: String(_erroDe(t)).slice(0, 160) };
      } catch (x) { e.texto = { ok: false, erro: String(x && x.message) }; }
      try {
        const t = await _pede(BASE + '/embeddings', { model: modelo, input: [dataUrl], input_type: 'passage', encoding_format: 'float', modality: ['image'] });
        const v = t.j && t.j.data && t.j.data[0] && t.j.data[0].embedding;
        e.imagem = Array.isArray(v) ? { ok: true, dim: v.length, ms: t.ms } : { ok: false, status: t.status, erro: String(_erroDe(t)).slice(0, 160) };
      } catch (x) { e.imagem = { ok: false, erro: String(x && x.message) }; }
      R.embed.push(e);
      _log('embedding ' + modelo + ': texto ' + (e.texto.ok ? 'ok (' + e.texto.dim + ' dim, ' + e.texto.ms + ' ms)' : 'falhou ' + (e.texto.status || '') + ' ' + (e.texto.erro || '')) +
        ' | imagem ' + (e.imagem.ok ? 'ok (' + e.imagem.dim + ' dim)' : 'falhou ' + (e.imagem.status || '') + ' ' + (e.imagem.erro || '')));
      if (e.texto.ok && e.imagem.ok) break;
    }

    /* 3) TRELLIS com imagem própria; se falhar, com a imagem de exemplo da NVIDIA (para saber se é o endpoint ou a imagem) */
    if (opts.sem3d) return R;
    R.trellis = [];
    for (const url of TRELLIS_URLS) {
      for (const imagem of [dataUrl, 'data:image/png;example_id,0']) {
        const t = { url: url.replace(/^.*microsoft\//, ''), imagem: imagem.startsWith('data:image/png;base64') ? 'própria' : 'exemplo' };
        try {
          const r = await _pede(url, { mode: 'image', image: imagem, slat_cfg_scale: 3, ss_cfg_scale: 7.5, slat_sampling_steps: 25, ss_sampling_steps: 25, seed: 0 }, 240000);
          t.status = r.status; t.ms = r.ms;
          const glb = r.ok ? _achaGlb(r.j) : null;
          if (glb) {
            t.ok = true; t.bytes = glb.length;
            try { const { app } = require('electron'); fs.writeFileSync(path.join(app.getPath('userData'), 'nvidia-sonda.glb'), glb); t.salvo = true; } catch (_) { t.salvo = false; }
          } else {
            t.ok = false;
            t.erro = r.ok ? 'resposta sem .glb: ' + (r.j ? 'chaves ' + Object.keys(r.j).join(',') : String(r.txt).slice(0, 120)) : String(_erroDe(r)).slice(0, 200);
          }
        } catch (x) { t.ok = false; t.erro = String(x && x.message); }
        R.trellis.push(t);
        _log('3D ' + t.url + ' com imagem ' + t.imagem + ': ' + (t.ok ? 'ok, .glb de ' + Math.round(t.bytes / 1024) + ' KB em ' + Math.round(t.ms / 1000) + ' s' : 'falhou ' + (t.status || '') + ' ' + t.erro));
        if (t.ok || t.status === 404) break;   // deu certo, ou esse endereço nem existe
      }
      if (R.trellis.some((t) => t.ok && t.imagem === 'própria')) break;
    }
    return R;
  } finally {
    _rodando = false;
    try { state().set('nvidiaSonda', R); } catch (_) { /* sem state no teste */ }
  }
}

/** Ao abrir o Du-Du: roda se a chave é nova ou a sonda é velha. */
function agendar(ms) {
  const t = setTimeout(() => {
    try {
      const k = _chave();
      if (!k) return;
      const ult = state().get('nvidiaSonda');
      if (ult && ult.chave === _hash(k) && Date.now() - (ult.quando || 0) < IDADE_MAX && ult.chaveOk !== undefined && ult.versao === VERSAO) return;
      rodar().catch((e) => _log('erro: ' + (e && e.message)));
    } catch (e) { _log('erro: ' + (e && e.message)); }
  }, ms == null ? 40000 : ms);
  if (t.unref) t.unref();
}

module.exports = { rodar, agendar, _teste: { setFetch: (f) => { _fetch = f; }, png: _pngBolinha, achaGlb: _achaGlb } };
