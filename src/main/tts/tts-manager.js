'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module tts-manager
 * @description Unified TTS orchestrator for Du-Du v2.
 *
 * Replaces v1's elevenFala/falarSo/vozCfg pipeline with a single entry point
 * that routes through XTTS (local) → Cloud (ElevenLabs/Fish) with:
 *   - Disk cache (MD5 de provedor|voz|texto)
 *   - Fallback gratuito (SAPI) sem cache quando o provedor pago falha/recusa a chave; prewarm() no boot
 *   - Audio validation in Worker thread
 *   - VRAM-aware provider switching
 *   - Periodic VRAM checks via task-queue
 *
 * Usage:
 *   const tts = require('./tts-manager');
 *   await tts.init();
 *   const { audio, local, tom } = await tts.speak('Olá!', 'pt');
 */
const config   = require('../config-store');
const state    = require('../state-store');
const queue    = require('../scheduler/task-queue');
const xtts     = require('./xtts-provider');
const cloud    = require('./cloud-provider');
const cache    = require('./tts-cache');
const validator = require('./audio-validator');

let _vramTimer = null;
const VRAM_CHECK_INTERVAL = 60_000;

/* Serialização de chamadas speak() para evitar concorrência e falso fallback */
let _filaSpeak = Promise.resolve();
let _ultimoFallbackMotivo = null;  // rastreamento do último fallback para SAPI

/* ---- Fish lento (relato do Lucas e da めいか, 24/12): o modelo grátis às vezes passa do limite do 1º pedaço e a
 * fala caía para a voz reserva. Agora: o limite do 1º pedaço acompanha o tempo que o Fish vem levando, o pedido que
 * passou do limite continua e vai para o cache (a mesma fala sai do Fish na próxima vez), e 2 limites estourados
 * seguidos trocam por 30 min para o outro modelo grátis. */
const FISH_GRATIS = ['s3-pro-free', 's2.1-pro-free'];
const _fishMs = [];                // últimas respostas do Fish (ms), só as geradas agora (não as do cache)
let _timeoutsSeguidos = 0;
let _troca = null;                 // { de, para, ate } troca temporária de modelo
let _agoraT = () => Date.now();    // testes trocam
function _mediana(a) { if (!a.length) return 0; const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; }
/** Limite do 1º pedaço: o pedido (8 s) ou 1,5× o tempo típico do Fish, no máximo 14 s. */
function _limitePrimeiro(base) { const m = _mediana(_fishMs); return Math.round(Math.min(14000, Math.max(base, m * 1.5))); }
function _registraFish(ms, marca) {
  _fishMs.push(ms); if (_fishMs.length > 8) _fishMs.shift();
  if (ms >= 5000) console.log('[tts] Fish demorou ' + (ms / 1000).toFixed(1) + ' s' + (marca && marca.expirou ? ' (passou do limite; ficou no cache)' : ''));
  if (!(marca && marca.expirou)) _timeoutsSeguidos = 0;
}
function _registraTimeout() {
  _timeoutsSeguidos++;
  if (_timeoutsSeguidos < 2 || _troca) return;
  const atual = String(config.get('tts.fish.model', FISH_GRATIS[0]) || FISH_GRATIS[0]);
  const i = FISH_GRATIS.indexOf(atual);
  if (i < 0) return;                 // modelo pago escolhido pela pessoa: não mexe
  const para = FISH_GRATIS[(i + 1) % FISH_GRATIS.length];
  _troca = { de: atual, para, ate: _agoraT() + 30 * 60 * 1000 };
  config.set('tts.fish.model', para);
  _timeoutsSeguidos = 0; _fishMs.length = 0;
  console.warn('[tts] Fish lento (2 limites seguidos): usando o modelo "' + para + '" por 30 min.');
}
function _talvezDesfazTroca() {
  if (!_troca || _agoraT() < _troca.ate) return;
  if (String(config.get('tts.fish.model', '')) === _troca.para) config.set('tts.fish.model', _troca.de);   // se a pessoa trocou nesse meio-tempo, respeita
  console.log('[tts] volta ao modelo "' + _troca.de + '" do Fish.');
  _troca = null; _fishMs.length = 0;
}

/* ---- Init / shutdown ---- */

/**
 * Initialise the TTS subsystem.
 * Starts XTTS server if configured and GPU is available.
 */
async function init() {
  // Default provider is now 'fish' (Fish Audio). XTTS local is opt-in.
  const provider = config.get('tts.provider', 'fish');
  if (provider === 'xtts' && state.get('xttsAuto', false) && config.get('tts.xtts.autoStart', false)) {
    // Start XTTS in background via task queue (non-blocking)
    queue.enqueue('xtts-start', () => xtts.start(), { priority: 'normal' });
  }
  // Periodic VRAM check
  _vramTimer = setInterval(() => {
    queue.enqueue('tts-vram-check', () => xtts.vramCheck(), { priority: 'low' });
  }, VRAM_CHECK_INTERVAL);
}

/** Shut down TTS (call before app.quit). */
function shutdown() {
  if (_vramTimer) { clearInterval(_vramTimer); _vramTimer = null; }
  xtts.stop();
  validator.destroy();
}

/* 28/12: o Fish (grátis) falhou ou demorou e a voz local (XTTS) está ligada e pronta: ela fala no lugar da voz do
 * Windows (no PC do Lucas não há voz do Windows em português, então a reserva ficava muda). Não vai para o cache. */
async function _tentaXtts(text, lang, motivo) {
  try {
    if (!xtts.isReady()) return null;
    const r = await xtts.speak(text, lang);
    if (!r || !r.buffer) return null;
    console.warn('[tts] ' + motivo + ': usando a voz local (XTTS) no lugar da voz do Windows.');
    return { audio: r.buffer.toString('base64'), local: true, tom: xtts.pitchRate(), cache: false, provider: 'xtts', fallback: true };
  } catch (e) { _avisaErro('tts-manager:106', e); return null; }
}

/* ---- Provider selection ---- */

/**
 * Determine current effective provider.
 * @returns {'xtts'|'eleven'|'fish'|'off'}
 */
function currentProvider() {
  const pref = config.get('tts.provider', 'fish');
  if (pref === 'xtts' && xtts.isReady()) return 'xtts';
  if (pref === 'xtts' && xtts.isPaused() && cloud.hasProvider()) return cloud.preferredProvider();
  if (pref === 'eleven' || pref === 'fish') return cloud.hasProvider() ? cloud.preferredProvider() : 'off';
  if (cloud.hasProvider()) return cloud.preferredProvider();
  return 'off';
}

/* ---- Main speak function ---- */

/**
 * Generate TTS audio for the given text.
 * Serializa as chamadas para evitar concorrência (prewarm + saudação simultâneos caindo no fallback).
 * @param {string} text
 * @param {string} [lang='pt']
 * @returns {Promise<{ audio: string, local: boolean, tom: number, cache: boolean, provider: string }>}
 *   audio = base64-encoded audio data
 */
async function speak(text, lang = 'pt', opts = {}) {
  // Serializa: aguarda a chamada anterior terminar antes de continuar
  const anterior = _filaSpeak;
  let resolver;
  _filaSpeak = new Promise(r => { resolver = r; });
  
  try {
    await anterior;
    // Tempo-limite rígido (12 s por padrão) para o Fish Audio não travar a fila. opts.timeoutMs: o 1º pedaço de uma
    // resposta usa menos (fila-fala), para a voz do Windows entrar antes de um silêncio longo.
    _talvezDesfazTroca();
    const ehFish = currentProvider() === 'fish';
    const lim = Math.max(3000, Math.min(20000, opts.timeoutMs && ehFish ? _limitePrimeiro(+opts.timeoutMs) : (+opts.timeoutMs || 12000)));
    const marca = { expirou: false };   // o pedido segue depois do limite; a marca diz que ele já não conta como "rápido"
    let tm = null;
    const t0 = Date.now();
    try {
      const r = await Promise.race([
        _speakInterno(text, lang, Object.assign({}, opts, { _marca: marca })),
        new Promise((_, reject) => { tm = setTimeout(() => reject(Object.assign(
          new Error('Timeout na síntese de voz (' + Math.round(lim / 1000) + 's)'),
          { timeout: true }
        )), lim); })
      ]);
      /* 28/12: uma linha por fala no log (quem falou, se veio do cache, quanto demorou), para achar lentidão */
      if (!opts.prewarm && r) console.log('[tts] fala: ' + (r.provider || '?') + (r.cache ? ' (cache)' : '') + (r.fallback ? ' (reserva)' : '') + ', ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s, ' + text.length + ' letras');
      return r;
    } catch (e) {
      /* Demorou demais: em vez de rejeitar (e deixar cada chamador decidir, às vezes sem voz nenhuma),
       * devolve o mesmo resultado de fallback do resto do app: voz do Windows. */
      if (e && e.timeout && !opts.prewarm) {
        marca.expirou = true;
        if (ehFish) _registraTimeout();
        _ultimoFallbackMotivo = { motivo: 'Timeout (' + Math.round(lim / 1000) + 's)', provider: currentProvider() + '→sapi', t: Date.now(), explicacao: cloud.explicaErro(e) };
        _avisaFalhaVoz(e);
        const rx = await _tentaXtts(text, lang, 'Fish demorou');
        if (rx) return rx;
        return { audio: null, local: false, tom: 1.0, cache: false, provider: 'sapi', fallback: true };
      }
      throw e;
    } finally { clearTimeout(tm); }
  } finally {
    if (resolver) resolver();
  }
}

/** Implementação interna de speak(), agora serializada. */
async function _speakInterno(text, lang = 'pt', opts = {}) {
  if (!text || !text.trim()) throw new Error('Texto vazio');

  const pref = config.get('tts.provider', 'fish');
  const useXtts = pref === 'xtts' && xtts.isReady();
  const provider = useXtts ? 'xtts' : currentProvider();
  const voiceId = _voiceOf(provider, useXtts);
  const ext = useXtts ? 'wav' : 'mp3';

  // Cache lookup (chave = provedor + voz + texto)
  const { hit, filePath } = cache.lookup(provider, voiceId, lang, text, ext);
  if (hit) {
    const b64 = cache.readBase64(filePath);
    if (b64) {
      return {
        audio: b64, local: useXtts, tom: useXtts ? xtts.pitchRate() : 1.0,
        cache: true, provider
      };
    }
  }

  // Generate
  let result;
  try {
    if (useXtts) {
      try {
        result = await xtts.speak(text, lang);
      } catch (e) {
        // Fallback to cloud if XTTS fails
        const motivo = 'XTTS falhou: ' + String(e && e.message || e).slice(0, 80);
        _ultimoFallbackMotivo = { motivo, provider: 'xtts→cloud', t: Date.now() };
        console.warn('[tts] ' + motivo);
        if (cloud.hasProvider()) result = await cloud.speak(text, lang);
        else throw e;
      }
    } else if (cloud.hasProvider()) {
      const t0 = _agoraT();
      result = await cloud.speak(text, lang);
      if ((result.provider || provider) === 'fish') _registraFish(_agoraT() - t0, opts._marca);
    } else {
      throw Object.assign(new Error('Nenhum provedor de voz disponível'), { user: true });
    }
  } catch (e) {
    /* Provedor pago falhou (401/403, sem crédito, rede…): cascata de fallback automático.
     * Esse áudio NÃO passa pelo cache (só o que o provedor pago gerou é guardado). */
    if (!useXtts && cloud.hasProvider() && !opts.prewarm) {
      const status = e && (e.status || 0);
      const motivoRaw = status === 402 ? 'HTTP 402 (sem créditos)' :
                        status === 404 || (e && e.fishErro === 'voz') ? (status ? 'HTTP ' + status + ' ' : '') + '(Voice ID inválido)' :
                        status === 429 ? 'HTTP 429 (rate limit)' :
                        status === 401 || status === 403 ? 'HTTP ' + status + ' (chave recusada)' :
                        e && e.timeout ? 'Timeout' :
                        /timeout|abort/i.test(String(e && e.message)) ? 'Timeout' :
                        /ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed/i.test(String(e && e.message)) ? 'Erro de rede' :
                        String(e && e.message || e).slice(0, 80);
      
      // Cascata: fish falhou → tenta eleven (se configurado) → SAPI
      // Se o provedor principal JÁ for eleven, vai direto para SAPI
      const isFallbackCandidato = pref === 'fish' && provider === 'fish';
      if (isFallbackCandidato) {
        const elevenKey = config.get('tts.eleven.key');
        const elevenVoiceId = config.get('tts.eleven.voiceId');
        if (elevenKey && elevenVoiceId) {
          console.warn('[tts] Fish falhou (' + motivoRaw + '), tentando ElevenLabs...');
          try {
            // Força o fallback para ElevenLabs
            const r = await cloud.speakWithProvider(text, lang, 'eleven');
            _ultimoFallbackMotivo = { motivo: motivoRaw, provider: 'fish→eleven', t: Date.now(), explicacao: cloud.explicaErro(e) };
            _avisaFalhaVoz(e);
            
            // Guarda no cache como 'eleven'
            const elevenVoice = config.get('tts.eleven.voiceId', '');
            const k = cache.lookup('eleven', elevenVoice, lang, text, 'mp3');
            cache.store(k.filePath, r.buffer);
            
            return {
              audio: r.buffer.toString('base64'),
              local: false, tom: 1.0, cache: false,
              provider: 'eleven', fallback: true
            };
          } catch (e2) {
            // ElevenLabs também falhou: cai para SAPI
            const motivoEleven = (e2 && e2.status) ? 'HTTP ' + e2.status : String(e2 && e2.message || e2).slice(0, 80);
            console.warn('[tts] ElevenLabs também falhou (' + motivoEleven + '), usando SAPI.');
            _ultimoFallbackMotivo = { motivo: motivoRaw + ' → eleven: ' + motivoEleven, provider: 'fish→eleven→sapi', t: Date.now(), explicacao: cloud.explicaErro(e) };
            _avisaFalhaVoz(e);
            return { audio: null, local: false, tom: 1.0, cache: false, provider: 'sapi', fallback: true };
          }
        }
      }
      
      // Fallback direto para SAPI (fish sem configuração de eleven, ou eleven principal falhou)
      _ultimoFallbackMotivo = { motivo: motivoRaw, provider: provider + '→sapi', t: Date.now(), explicacao: cloud.explicaErro(e) };
      console.warn('[tts] fallback SAPI: ' + motivoRaw);
      _avisaFalhaVoz(e);
      { const rx = await _tentaXtts(text, lang, provider + ' falhou'); if (rx) return rx; }
      return { audio: null, local: false, tom: 1.0, cache: false, provider: 'sapi', fallback: true };
    }
    throw e;
  }

  // Cache: guarda sob o provedor/voz que REALMENTE gerou (o cloud pode ter trocado Fish <-> ElevenLabs)
  const real = result.provider || provider;
  const k = real === provider ? { filePath } : cache.lookup(real, _voiceOf(real, false), lang, text, ext);
  cache.store(k.filePath, result.buffer);

  return {
    audio: result.buffer.toString('base64'),
    local: result.local !== undefined ? result.local : false,
    tom: (result.local && useXtts) ? xtts.pitchRate() : 1.0,
    cache: false,
    provider: real
  };
}

function _voiceOf(provider, useXtts) {
  if (useXtts || provider === 'xtts') return config.get('tts.xtts.speakerRef', 'gohan_animada');
  return provider === 'eleven' ? config.get('tts.eleven.voiceId', '') : config.get('tts.fish.voiceId', '');
}

/* ---- Avisos de falha da voz paga: UMA vez por execução de cada tipo ---- */

const _avisados = new Set();   // um aviso por tipo de erro (chave, creditos, voz…) por execução

function _avisa(msg) {
  try { require('../features/companion').say(msg, 'timido', false, 9000); } catch (_e) { _avisaErro('tts:306', _e); }
  try {
    const c = require('../windows').getCommand();
    if (c && !c.isDestroyed()) c.webContents.send('cmd:voz-status', msg);
  } catch (_e) { _avisaErro('tts:310', _e); }
}

function _avisaFalhaVoz(e) {
  const status = e && (e.status || 0);
  const tipo = (e && e.fishErro) || (status === 401 || status === 403 ? 'chave' : e && e.timeout ? 'timeout' : 'outro');
  console.warn('[tts] voz paga falhou, usando a voz do Windows:', e && e.message);
  if (_avisados.has(tipo)) return;
  _avisados.add(tipo);
  /* Diz O QUE deu errado (antes só dava pra descobrir com "status voz") */
  _avisa(cloud.explicaErro(e) + ' Por enquanto uso a voz do Windows.');
}

/** Chave/voz nova salva: volta a avisar se ela também falhar. */
function resetAvisos() { _avisados.clear(); }

/* ---- Prewarm: pré-gera as falas fixas (vão para o cache; a 1ª vez que usar já sai instantânea) ---- */

const FALAS_FIXAS = [
  'Oi! Tudo bem?',
  'Pois não? Pode falar…',
  'Pronto, feito!',
  'Beleza, já estou fazendo isso.',
  /* "enchimentos": quando um pedido por voz demora, a barra fala um destes na hora (já vêm do cache) */
  'Hmm, deixa eu ver…',
  'Peraí…',
  'Só um instante…'
];
const ENCHIMENTOS = FALAS_FIXAS.slice(-3);

/**
 * Gera as falas fixas em segundo plano, uma de cada vez. Só roda com provedor pago configurado,
 * voz ligada e fora de jogo; erro de qualquer fala é ignorado em silêncio (sem aviso, sem fallback).
 */
async function prewarm() {
  try {
    if (config.get('tts.enabled', true) === false || config.get('tts.prewarm', true) === false) return 0;
    if (!cloud.hasProvider() || currentProvider() === 'off') return 0;
    let n = 0;
    for (const f of FALAS_FIXAS) {
      try { if (require('../game/game-detector').isActive()) break; } catch (_e) { _avisaErro('tts:350', _e); }
      try { await speak(f, 'pt', { prewarm: true }); n++; } catch (_) { break; }   // falhou: não insiste
    }
    return n;
  } catch (_) { return 0; }
}

/* ---- Status / info ---- */

/** @returns {{ provider: string, xttsStatus: string, cloudAvailable: boolean, cacheCount: number, ultimoFallback?: object }} */
function status() {
  const st = {
    provider: currentProvider(),
    xttsStatus: xtts.status(),
    cloudAvailable: cloud.hasProvider(),
    cacheCount: cache.count()
  };
  if (_ultimoFallbackMotivo) st.ultimoFallback = _ultimoFallbackMotivo;
  try { st.fish = cloud.fishInfo(); } catch (_e) { _avisaErro('tts:368', _e); }
  st.fishTempo = { mediana: _mediana(_fishMs), n: _fishMs.length, limite1: _limitePrimeiro(8000), timeoutsSeguidos: _timeoutsSeguidos, troca: _troca };
  return st;
}

module.exports = { init, shutdown, speak, status, currentProvider, prewarm, resetAvisos, FALAS_FIXAS, ENCHIMENTOS,
  _limitePrimeiro, _registraFish, _registraTimeout, _talvezDesfazTroca, _teste: { reset: () => { _fishMs.length = 0; _timeoutsSeguidos = 0; _troca = null; }, relogio: (f) => { _agoraT = f; } } };
