'use strict';
/**
 * @module cloud-provider
 * @description Cloud TTS providers (ElevenLabs + Fish Audio) with fallback.
 * For users without GPU ("edição Amigos") or when XTTS is paused due to VRAM.
 */
const config = require('../config-store');
const state  = require('../state-store');

/* ---- Rate limiting (ElevenLabs) ---- */

function _elevenUsage() {
  const now = new Date();
  const mes = `${now.getFullYear()}-${now.getMonth()}`;
  const dia = now.toISOString().slice(0, 10);
  const eu = state.get('elevenUso', { mes: '', n: 0 });
  const ed = state.get('elevenDia', { dia: '', n: 0 });
  if (eu.mes !== mes) { eu.mes = mes; eu.n = 0; state.set('elevenUso', eu); }
  if (ed.dia !== dia) { ed.dia = dia; ed.n = 0; state.set('elevenDia', ed); }
  return { month: eu, day: ed };
}

function _elevenTrack(n) {
  const { month, day } = _elevenUsage();
  month.n += n; day.n += n;
  state.set('elevenUso', month); state.set('elevenDia', day);
}

function _elevenCanSpeak(n) {
  const limit = config.get('tts.eleven.dailyLimit', 10000);
  return (_elevenUsage().day.n + n) <= limit;
}

/**
 * Extrai o erro real de fetch (err.cause.code / err.cause.message).
 */
function _extraiErroReal(e) {
  if (!e) return '';
  const base = String(e.message || e);
  if (base === 'fetch failed' && e.cause) {
    const code = e.cause.code || '';
    const msg = e.cause.message || '';
    return code ? `${base} (${code})` : (msg ? `${base}: ${msg}` : base);
  }
  return base;
}

async function _fetch(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeout || 10000);
  try { return await fetch(url, { ...opts, signal: ctrl.signal }); }
  finally { clearTimeout(t); }
}

/** Retry com backoff exponencial para erros transitórios (HTTP 429, timeout, ECONNRESET).
 *  Expõe err.cause.code/message real ao lançar o erro. */
async function _fetchComRetry(url, opts = {}, maxRetries = 1) {
  let lastError = null;
  for (let tentativa = 0; tentativa <= maxRetries; tentativa++) {
    try {
      const res = await _fetch(url, opts);
      // HTTP 429 (rate limit): aguarda 600ms e tenta de novo
      if (res.status === 429 && tentativa < maxRetries) {
        await new Promise(r => setTimeout(r, 600));
        continue;
      }
      return res;
    } catch (e) {
      lastError = e;
      const msgReal = _extraiErroReal(e);
      // Timeout ou erro de rede: tenta de novo após 600ms
      const transitorio = /abort|timeout|ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed/i.test(msgReal);
      if (transitorio && tentativa < maxRetries) {
        await new Promise(r => setTimeout(r, 600));
        continue;
      }
      // Erro definitivo: lança com a mensagem real
      throw Object.assign(e, { message: msgReal });
    }
  }
  throw lastError || new Error('Erro desconhecido');
}

/* ---- ElevenLabs ---- */

async function _elevenSpeak(text) {
  const key = config.get('tts.eleven.key');
  const voiceId = config.get('tts.eleven.voiceId');
  if (!key) throw new Error('ElevenLabs: chave não configurada');
  if (!voiceId) throw new Error('ElevenLabs: voiceId não configurado');
  if (!_elevenCanSpeak(text.length))
    throw Object.assign(new Error('ElevenLabs: limite diário atingido'), { limitReached: true });

  const res = await _fetchComRetry(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_64`,
    { method: 'POST', timeout: 10000,
      headers: { 'Content-Type': 'application/json', 'xi-api-key': key },
      body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2',
        voice_settings: { stability: 0.5, similarity_boost: 0.75 } }) },
    1  // 1 retry
  );
  if (!res.ok) { const b = await res.text().catch(() => ''); throw Object.assign(new Error(`ElevenLabs HTTP ${res.status}: ${b.slice(0,200)}`), { status: res.status }); }
  _elevenTrack(text.length);
  return { buffer: Buffer.from(await res.arrayBuffer()), format: 'mp3' };
}

/* ---- Fish Audio ----
 * Mesmo endpoint, headers e payload do main.js antigo (fishGera):
 *   POST https://api.fish.audio/v1/tts
 *   headers: Authorization: Bearer <chave>, Content-Type: application/json, model: <s3-pro-free>
 *   body: { text, reference_id, format:'mp3', latency:'normal', prosody:{ speed, volume }, language? }
 *   speed = tts.speed (0.5..2), volume em dB = tts.fishVol (-20..10, padrão -6)
 */
const FISH_LANG = { pt: 'pt-BR', en: 'en-US', ja: 'ja-JP' };

async function _fishSpeak(text, lang = 'pt') {
  const key = config.get('tts.fish.key');
  if (!key) throw new Error('Fish Audio: chave não configurada');
  const voiceId = config.get('tts.fish.voiceId', '');
  if (!voiceId) throw new Error('Fish Audio: voiceId não configurado');
  const speed = Math.min(2, Math.max(0.5, +config.get('tts.speed', 1.15) || 1));
  const vol = Math.min(10, Math.max(-20, Number.isFinite(+config.get('tts.fishVol', -6)) ? +config.get('tts.fishVol', -6) : -6));
  const body = {
    text, reference_id: voiceId, format: 'mp3',
    // 'balanced' = 1º áudio bem mais cedo (padrão da Fish); 'normal' = um pouco mais estável e mais lento
    latency: String(config.get('tts.fish.latency', 'balanced') || 'balanced'),
    prosody: { speed, volume: vol }
  };
  const lg = FISH_LANG[lang];
  if (lg) body.language = lg;
  const res = await _fetchComRetry('https://api.fish.audio/v1/tts', {
    method: 'POST', timeout: 15000,
    headers: {
      Authorization: 'Bearer ' + String(key),
      'Content-Type': 'application/json',
      model: String(config.get('tts.fish.model', 's3-pro-free') || 's3-pro-free')
    },
    body: JSON.stringify(body) },
    1  // 1 retry
  );
  if (!res.ok) {
    const err = (res.status === 401 || res.status === 403) ? 'chave' : (res.status === 402 || res.status === 429) ? 'creditos' : 'http' + res.status;
    const b = await res.text().catch(() => '');
    throw Object.assign(new Error(`Fish HTTP ${res.status} (${err}): ${b.slice(0, 200)}`), { fishErro: err, status: res.status });
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 500) throw new Error('Fish Audio: resposta vazia');
  return { buffer: buf, format: 'mp3' };
}

/* ---- Public API ---- */

function _hasEleven() { return !!config.get('tts.eleven.key') && !!config.get('tts.eleven.voiceId'); }
function _hasFish()   { return !!config.get('tts.fish.key'); }
function hasProvider() { return _hasEleven() || _hasFish(); }

function preferredProvider() {
  // When called as the PRIMARY cloud provider (tts.provider is 'fish' or 'eleven'),
  // respect that setting. When called as FALLBACK from XTTS, use tts.fallbackProvider.
  const primary = config.get('tts.provider', 'fish');
  if ((primary === 'fish' || primary === 'eleven') && primary !== 'xtts') {
    if (primary === 'fish' && _hasFish()) return 'fish';
    if (primary === 'eleven' && _hasEleven()) return 'eleven';
  }
  // Fallback chain: use tts.fallbackProvider (default: 'eleven')
  const p = config.get('tts.fallbackProvider', 'eleven');
  if (p === 'fish' && _hasFish()) return 'fish';
  if (p === 'eleven' && _hasEleven()) return 'eleven';
  // Auto-detect: prefer Fish Audio, then ElevenLabs
  return _hasFish() ? 'fish' : 'eleven';
}

/**
 * Speak via cloud TTS with automatic fallback between ElevenLabs and Fish.
 * @param {string} text
 * @param {string} [lang='pt']
 * @returns {Promise<{ buffer: Buffer, local: false, format: 'mp3', provider: string }>}
 */
async function speak(text, lang = 'pt') {
  const pref = preferredProvider();
  const fish = (t) => _fishSpeak(t, lang);
  const primary = pref === 'eleven' && _hasEleven() ? _elevenSpeak : _hasFish() ? fish : null;
  const secondary = pref === 'eleven' ? (_hasFish() ? fish : null) : (_hasEleven() ? _elevenSpeak : null);

  if (primary) {
    try { const r = await primary(text); return { ...r, local: false, provider: pref }; }
    catch (e) {
      if (secondary) { const r = await secondary(text); return { ...r, local: false, provider: pref === 'eleven' ? 'fish' : 'eleven' }; }
      throw e;
    }
  }
  throw Object.assign(new Error('Nenhum provedor cloud de TTS configurado'), { user: true });
}

/**
 * Speak via a specific cloud provider (ignoring preferences/fallback).
 * @param {string} text
 * @param {string} [lang='pt']
 * @param {'eleven'|'fish'} provider
 * @returns {Promise<{ buffer: Buffer, local: false, format: 'mp3', provider: string }>}
 */
async function speakWithProvider(text, lang = 'pt', provider = 'fish') {
  if (provider === 'eleven' && _hasEleven()) {
    const r = await _elevenSpeak(text);
    return { ...r, local: false, provider: 'eleven' };
  }
  if (provider === 'fish' && _hasFish()) {
    const r = await _fishSpeak(text, lang);
    return { ...r, local: false, provider: 'fish' };
  }
  throw Object.assign(new Error(`Provedor ${provider} não configurado`), { user: true });
}

/** Fetch ElevenLabs subscription credits. */
async function elevenCredits() {
  const key = config.get('tts.eleven.key');
  if (!key) return { usado: 0, limite: 0, resta: 0, fonte: 'sem chave' };
  try {
    const res = await _fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': key }, timeout: 10000 });
    if (!res.ok) throw 0;
    const d = await res.json();
    return { usado: d.character_count||0, limite: d.character_limit||0, resta: (d.character_limit||0)-(d.character_count||0), reset: d.next_character_count_reset_unix, fonte: 'api' };
  } catch (_) { const { month } = _elevenUsage(); return { usado: month.n, limite: 10000, resta: 10000-month.n, fonte: 'local' }; }
}

/** Fetch available ElevenLabs voices. */
async function elevenVoices() {
  const key = config.get('tts.eleven.key');
  if (!key) return [];
  try {
    const res = await _fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': key }, timeout: 10000 });
    if (!res.ok) return [];
    const d = await res.json();
    return (d.voices||[]).map(v => ({ id: v.voice_id, nome: v.name }));
  } catch (_) { return []; }
}

/** F4: testa a chave de voz salva. eleven: consulta a assinatura (sem gastar); fish: sintetiza "oi" (2 caracteres). */
async function testar(prov) {
  if (prov === 'eleven') {
    if (!config.get('tts.eleven.key')) throw Object.assign(new Error('Sem chave do ElevenLabs salva.'), { user: true });
    const c = await elevenCredits();
    return 'ElevenLabs ok' + (c && c.limite ? ' (' + c.usado + ' de ' + c.limite + ' caracteres usados).' : '.');
  }
  if (!_hasFish()) throw Object.assign(new Error('Sem chave do Fish Audio salva.'), { user: true });
  await _fishSpeak('oi', 'pt');
  return 'Fish Audio ok: a voz respondeu.';
}

module.exports = { speak, speakWithProvider, hasProvider, preferredProvider, elevenCredits, elevenVoices, testar };
