'use strict';
/* Troca a mensagem de um erro. Alguns erros (o AbortError do fetch, que é um DOMException) só têm "message" para
 * leitura: Object.assign(e, { message }) lançava "Cannot set property message ... which has only a getter" e
 * escondia o erro de verdade. Nesse caso cria um Error novo com a mensagem e os campos que o resto do código lê. */
function _comMensagem(e, msg) {
  try { if (e && typeof e === 'object') { e.message = msg; if (e.message === msg) return e; } } catch (_) { /* esperado: erro congelado não aceita mudar a mensagem */ }
  const n = new Error(msg);
  for (const k of ['name', 'status', 'code']) { try { if (e && e[k] != null) n[k] = e[k]; } catch (_) { /* esperado: propriedade só de leitura; copia o que der */ } }
  n.cause = e;
  return n;
}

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

/* 28/12: no PC do Lucas o Fish falhava às vezes com SELF_SIGNED_CERT_IN_CHAIN: algo no caminho (antivírus que confere
 * HTTPS, VPN, proxy) põe um certificado próprio que o Windows conhece mas o fetch do Node não. O net.fetch do Electron
 * usa a rede do Chromium, com os certificados e o proxy do Windows (como o navegador). A verificação do certificado
 * continua ligada; fora do Electron (testes) usa o fetch normal. */
function _fetchDoApp() {
  try { const { net, app } = require('electron'); if (net && typeof net.fetch === 'function' && app && app.isReady && app.isReady()) return net.fetch.bind(net); } catch (e) { /* esperado: fora do Electron */ }
  return fetch;
}
async function _fetch(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeout || 10000);
  const { timeout: _t, ...resto } = opts;
  try { return await _fetchDoApp()(url, { ...resto, signal: ctrl.signal }); }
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
      // Só erro de rede rápido vale repetir; timeout/abort não (a fala já esperou demais)
      const transitorio = !/abort|timeout/i.test(msgReal) && /ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed/i.test(msgReal);
      if (transitorio && tentativa < maxRetries) {
        await new Promise(r => setTimeout(r, 600));
        continue;
      }
      // Erro definitivo: lança com a mensagem real
      throw _comMensagem(e, msgReal);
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

/* Modelos que contas grátis conseguem usar. Se o modelo configurado der HTTP 402 (sem crédito),
 * tenta estes na ordem antes de desistir, e guarda o que funcionou em tts.fish.model. */
const FISH_MODELOS_GRATIS = ['s3-pro-free', 's2.1-pro-free'];
const FISH_MODELO_PADRAO = FISH_MODELOS_GRATIS[0];
const _ehGratis = (m) => /-free$/i.test(String(m || ''));

function _fishKey()   { return String(config.get('tts.fish.key', '') || ''); }
function _fishVoz()   { return config.normalizaFishVoz(config.get('tts.fish.voiceId', '') || ''); }
function _fishModelo(){ return String(config.get('tts.fish.model', FISH_MODELO_PADRAO) || FISH_MODELO_PADRAO).trim(); }

/** Erro do Fish com tipo, para o aviso ao usuário e o "status voz". */
function _erroFish(tipo, status, detalhe) {
  return Object.assign(new Error(`Fish ${status ? 'HTTP ' + status + ' ' : ''}(${tipo})${detalhe ? ': ' + detalhe : ''}`),
    { fishErro: tipo, status: status || 0 });
}

/** Classifica a resposta de erro do Fish: chave | creditos | limite | voz | modelo | http<código>. */
function _tipoErroFish(status, corpo) {
  const b = String(corpo || '').toLowerCase();
  if (status === 401 || status === 403) return 'chave';
  if (status === 402) return 'creditos';
  if (status === 429) return 'limite';
  if (status === 404) return 'voz';                                      // reference_id que não existe
  if (status === 400 && /reference|voice/.test(b)) return 'voz';
  if (status === 400 && /model/.test(b)) return 'modelo';
  return 'http' + status;
}

/* 28/12: o s3-pro-free passou a recusar prosody.volume (HTTP 400: "does not support custom prosody volume control").
 * Nos modelos grátis o volume não vai (o volume do Du-Du continua valendo no player); se o Fish recusar outra parte da
 * prosódia, _fishSpeak tenta de novo sem prosódia nenhuma. */
async function _fishPede(text, lang, modelo, key, voz, semProsodia) {
  const speed = Math.min(2, Math.max(0.5, +config.get('tts.speed', 1.15) || 1));
  const vol = Math.min(10, Math.max(-20, Number.isFinite(+config.get('tts.fishVol', -6)) ? +config.get('tts.fishVol', -6) : -6));
  const body = {
    text, format: 'mp3',
    // 'balanced' = 1º áudio bem mais cedo (padrão da Fish); 'normal' = um pouco mais estável e mais lento
    latency: String(config.get('tts.fish.latency', 'balanced') || 'balanced'),
    prosody: _ehGratis(modelo) ? { speed } : { speed, volume: vol }
  };
  if (semProsodia) delete body.prosody;
  if (voz) body.reference_id = voz;
  const lg = FISH_LANG[lang];
  if (lg) body.language = lg;
  /* 28/12: o grátis do Fish anda passando de 10 s; com 10 s o pedido era cortado e nem ia para o cache. Nos grátis
   * espera até 30 s (sem repetir): a fala da vez já caiu para a reserva pelo limite da fila, mas o áudio chega e fica
   * no cache para a próxima. */
  const gratis = _ehGratis(modelo);
  return _fetchComRetry('https://api.fish.audio/v1/tts', {
    method: 'POST', timeout: gratis ? 30000 : 10000,
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', model: modelo },
    body: JSON.stringify(body) },
    gratis ? 0 : 1  // 1 retry (só erro de rede rápido); no grátis, nenhum (já espera bastante)
  );
}

async function _fishSpeak(text, lang = 'pt') {
  const key = _fishKey();
  if (!key) throw _erroFish('sem-chave', 0, 'chave não configurada');
  const voz = _fishVoz();
  /* 28/12: campo vazio = a voz padrão do próprio Fish (como a dica das Configurações diz); antes dava erro */
  if (voz && !/^[0-9a-f]{32}$/.test(voz)) throw _erroFish('voz', 0, 'Voice ID inválido: ' + voz.slice(0, 40));

  let modelo = _fishModelo();
  let res = await _fishPede(text, lang, modelo, key, voz);

  /* Conta grátis com modelo pago (s1, speech-1.6, s2-pro…): 402. Tenta os grátis antes de cair na voz do Windows. */
  /* 400 falando de "model": o modelo guardado não serve para essa conta ou para essa voz (o Fish troca os nomes de vez
   * em quando). Tenta os grátis atuais antes de desistir, como no 402. */
  let corpo400 = '';
  if (res.status === 400 && res.clone) { corpo400 = await res.clone().text().catch(() => ''); }
  if (res.status === 400 && /prosody|speed|volume/i.test(corpo400)) {
    const r2 = await _fishPede(text, lang, modelo, key, voz, true).catch(() => null);
    if (r2) { if (r2.ok) console.warn('[tts] Fish: modelo "' + modelo + '" não aceita a prosódia; indo sem ela.'); res = r2; corpo400 = r2.status === 400 && r2.clone ? await r2.clone().text().catch(() => '') : ''; }
  }
  const modelo400 = res.status === 400 && _tipoErroFish(400, corpo400) === 'modelo';
  if (modelo400) {
    for (const m of FISH_MODELOS_GRATIS.filter((x) => x !== modelo)) {
      const r2 = await _fishPede(text, lang, m, key, voz).catch(() => null);
      if (r2 && r2.ok) { console.warn(`[tts] Fish: modelo "${modelo}" recusado (400); usando "${m}".`); config.set('tts.fish.model', m); res = r2; modelo = m; break; }
    }
  }
  if (res.status === 402 && !_ehGratis(modelo)) {
    for (const m of FISH_MODELOS_GRATIS) {
      const r2 = await _fishPede(text, lang, m, key, voz).catch(() => null);
      if (r2 && r2.ok) {
        console.warn(`[tts] Fish: modelo "${modelo}" sem crédito (402); trocando para "${m}" (grátis).`);
        config.set('tts.fish.model', m);
        res = r2; modelo = m;
        break;
      }
      if (r2 && r2.status !== 402 && r2.status !== 400 && r2.status !== 404) { res = r2; break; }   // erro de outro tipo (chave, voz…): esse é o que importa
    }
  }

  if (!res.ok) {
    const b = await res.text().catch(() => '');
    /* 28/12: a resposta inteira vai para o log (o aviso da tela corta). O Fish não devolve a chave na resposta. */
    console.warn('[tts] Fish HTTP ' + res.status + ' (modelo ' + modelo + ', voz ' + voz.slice(0, 6) + '…): ' + String(b).replace(/\s+/g, ' ').slice(0, 400));
    throw _erroFish(_tipoErroFish(res.status, b), res.status, b.slice(0, 200));
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 500) throw _erroFish('vazio', res.status, 'resposta sem áudio');
  return { buffer: buf, format: 'mp3', modelo };
}

/**
 * Explica em português simples o que deu errado com a voz (para o balão, a barra, o "Testar" e o "status voz").
 * @param {Error} e
 * @returns {string}
 */
function explicaErro(e) {
  if (!e) return 'A voz não respondeu.';
  const tipo = e.fishErro || '';
  const st = e.status || 0;
  if (tipo === 'sem-chave') return 'Falta a chave do Fish Audio. Cole a chave em Configurações → Provedor TTS.';
  if (tipo === 'chave' || st === 401 || st === 403) return 'O Fish Audio recusou a chave (HTTP ' + (st || 401) + '). Copie a chave de novo no site e cole em Configurações.';
  if (tipo === 'creditos' || st === 402) return 'Sua conta do Fish Audio está sem créditos (HTTP 402), e o modelo grátis também não respondeu. Tente de novo mais tarde.';
  if (tipo === 'limite' || st === 429) return 'O Fish Audio pediu para esperar: limite de uso por minuto (HTTP 429). Já volta.';
  if (tipo === 'voz') return 'O Voice ID do Fish não é válido' + (st ? ' (HTTP ' + st + ')' : '') + '. Em Configurações, cole o endereço da voz ou o ID de 32 caracteres, ou apague o campo para usar a voz padrão.';
  if (tipo === 'modelo') { const det = (/\):\s*([\s\S]+)$/.exec(String(e.message || '')) || [])[1] || ''; return 'O Fish Audio recusou essa voz (HTTP ' + st + '). Costuma ser voz privada ou apagada, ou uma voz que não funciona no modelo grátis: no site, abra a voz, veja se ela está pública e se tem o botão de usar pela API, ou escolha outra.' + (det ? ' Resposta do Fish: ' + det.replace(/\s+/g, ' ').slice(0, 140) : ''); }
  if (tipo === 'vazio') return 'O Fish Audio respondeu sem áudio.';
  if (e.timeout || /timeout|abort/i.test(String(e.message))) return 'O Fish Audio demorou demais para responder (o modelo grátis às vezes fica lento).';
  if (/ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed/i.test(String(e.message))) return 'Sem conexão com o Fish Audio (internet ou firewall).';
  if (/ElevenLabs/.test(String(e.message))) return 'O ElevenLabs falhou: ' + String(e.message).slice(0, 120);
  return 'A voz falhou: ' + String(e.message || e).slice(0, 120);
}

/** Diagnóstico do Fish para o "status voz" (nunca mostra a chave). */
function fishInfo() {
  const voz = _fishVoz();
  return { temChave: !!_fishKey(), voz, vozValida: /^[0-9a-f]{32}$/.test(voz), modelo: _fishModelo() };
}

/* ---- Public API ---- */

function _hasEleven() { return !!config.get('tts.eleven.key') && !!config.get('tts.eleven.voiceId'); }
function _hasFish()   { return !!_fishKey(); }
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
      /* 28/12: essa troca era silenciosa (o Lucas ouvia o ElevenLabs achando que era a voz local) */
      if (secondary) console.warn('[tts] ' + (pref === 'eleven' ? 'ElevenLabs' : 'Fish') + ' falhou (' + String(e && e.message || e).slice(0, 160) + (e && e.cause && e.cause.code ? ', ' + e.cause.code : '') + '); falando com o ' + (pref === 'eleven' ? 'Fish' : 'ElevenLabs') + '.');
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

/** Fetch ElevenLabs subscription credits (cache de 60 s: a janela Tokens & Créditos atualiza a cada 5 s). */
let _elevenCredCache = null;
async function elevenCredits() {
  const key = config.get('tts.eleven.key');
  if (!key) return { usado: 0, limite: 0, resta: 0, fonte: 'sem chave' };
  if (_elevenCredCache && _elevenCredCache.key === key && Date.now() - _elevenCredCache.t < 60_000) return _elevenCredCache.v;
  const r = await _elevenCreditsAgora(key);
  _elevenCredCache = { key, t: Date.now(), v: r };
  return r;
}
async function _elevenCreditsAgora(key) {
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
  try {
    const r = await _fishSpeak('oi', 'pt');
    return 'Fish Audio ok: a voz respondeu (modelo ' + r.modelo + ').';
  } catch (e) { throw Object.assign(new Error(explicaErro(e)), { user: true }); }
}

module.exports = { speak, speakWithProvider, hasProvider, preferredProvider, elevenCredits, elevenVoices, testar, explicaErro, fishInfo };
