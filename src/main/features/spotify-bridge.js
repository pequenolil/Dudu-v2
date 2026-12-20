'use strict';
/**
 * @module spotify-bridge
 * @description Spotify integration bridge for Du-Du v2 (mini player spotify.html).
 *
 * Lógica do spotify.js do protótipo, adaptada à v2:
 *   - OAuth PKCE (sem segredo), callback em http://127.0.0.1:8898/callback
 *   - Tokens criptografados com safeStorage (mesma regra do config-store: 'e:' / 'p:')
 *   - Formatos de retorno exatos que spotify.html espera:
 *       estado(): { st:'needid'|'login'|'idle'|'ok'|'erro', ... }
 *       cmd(a, v): { ok, msg? }      (a = toggle|next|prev|seek|volume|like|snapshot|restore|play)
 *   - Canais de janela (setBloom/setPin/setMini/getArt) ficam em state-store.
 *
 * Public surface:
 *   init() / shutdown()
 *   getState()  → Promise<estado>      (sp:state)
 *   command(a, v) → Promise<{ok,msg}>  (sp:cmd)
 *   setClientId(id) → boolean          (sp:setid)
 *   startLogin() → Promise<{ok,msg}>   (sp:login)  — abre o navegador e espera o callback
 *   reset()                            (sp:reset)
 *   getArtBase64(url)                  (sp:art)
 *   setBloom(on) / setPin(on) / setMini(on)
 */
const http   = require('http');
const crypto = require('crypto');
const { safeStorage } = require('electron');
const { shell } = require('electron');
const state  = require('../state-store');

/* Porta e redirect fixos (o app do usuário no dashboard do Spotify usa esta URI). */
const PORT     = 8898;
const REDIR    = 'http://127.0.0.1:' + PORT + '/callback';
const SCOPES   = 'user-read-playback-state user-modify-playback-state user-library-read user-library-modify';
const POLL_MS  = 3000;
const SPOT_KEY = 'spotify';   // estado persistido em state.json (campo "spotify")

let _tok = null;            // { access, refresh, exp } (descriptografado em memória)
let _clientId = '';
let _lastId = null, _liked = false, _lastPlaying = false;
let _srv = null;
let _pollTimer = null;
let _lastEstado = null;

const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const form = (o) => new URLSearchParams(o).toString();

/* Criptografia: mesma regra do config-store (safeStorage; cai para texto puro se indisponível). */
function _enc(obj) {
  const j = JSON.stringify(obj);
  try { if (safeStorage && safeStorage.isEncryptionAvailable()) return 'e:' + safeStorage.encryptString(j).toString('base64'); } catch (_) {}
  return 'p:' + j;
}
function _dec(s) {
  try {
    if (!s) return null;
    if (s[0] === 'e') return JSON.parse(safeStorage.decryptString(Buffer.from(s.slice(2), 'base64')));
    return JSON.parse(String(s).slice(2));
  } catch (_) { return null; }
}

function _loadState() {
  const sp = state.get(SPOT_KEY, {}) || {};
  _clientId = String(sp.clientId || '');
  _tok = _dec(sp.tok);
}
function _saveTok(t) {
  _tok = t || null;
  const sp = state.get(SPOT_KEY, {}) || {};
  state.set(SPOT_KEY, Object.assign({}, sp, { clientId: _clientId, tok: t ? _enc(t) : null }));
}

async function _fetch(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeout || 15000);
  try { return await fetch(url, { ...opts, signal: ctrl.signal }); }
  finally { clearTimeout(t); }
}

async function _tokenCall(body) {
  const r = await _fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(body)
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, j };
}

/* Token válido (renova se estiver perto de expirar). */
async function _access() {
  if (!_tok) return null;
  if (_tok.exp - 30000 > Date.now()) return _tok.access;
  const { ok, j } = await _tokenCall({ grant_type: 'refresh_token', refresh_token: _tok.refresh, client_id: _clientId });
  if (!ok) { if (j && j.error === 'invalid_grant') _saveTok(null); return null; }
  _saveTok({ access: j.access_token, refresh: j.refresh_token || _tok.refresh, exp: Date.now() + (j.expires_in || 3600) * 1000 });
  return _tok.access;
}

/* Chamada à Web API. Devolve { status, body, erro }. */
async function _api(method, path, query, jbody) {
  const a = await _access();
  if (!a) return { status: 401 };
  const url = 'https://api.spotify.com' + path + (query ? '?' + form(query) : '');
  const headers = jbody ? { Authorization: 'Bearer ' + a, 'Content-Type': 'application/json' } : { Authorization: 'Bearer ' + a };
  const r = await _fetch(url, { method, headers, body: jbody ? JSON.stringify(jbody) : undefined });
  let body = null, erro = null;
  if (r.status === 200) { try { body = await r.json(); } catch (_) {} }
  else if (r.status >= 400) {
    try { const j = await r.json(); erro = j && j.error ? { msg: j.error.message || '', reason: j.error.reason || '' } : null; } catch (_) {}
  }
  return { status: r.status, body, erro };
}

/* ---- Login (PKCE): abre o navegador e espera o callback na porta 8898 ---- */
function login() {
  return new Promise((resolve) => {
    if (!_clientId) return resolve({ ok: false, msg: 'Falta o Client ID.' });
    if (_srv) { try { _srv.close(); } catch (_) {} _srv = null; }
    const ver  = b64u(crypto.randomBytes(48));
    const chal = b64u(crypto.createHash('sha256').update(ver).digest());
    const st   = b64u(crypto.randomBytes(12));
    let done = false;
    const fim = (r) => {
      if (done) return;
      done = true; clearTimeout(to);
      try { _srv && _srv.close(); } catch (_) {}
      _srv = null; resolve(r);
    };
    const to = setTimeout(() => fim({ ok: false, msg: 'Tempo esgotado. Tente de novo.' }), 180000);
    const srv = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1:' + PORT);
      if (u.pathname !== '/callback') { res.writeHead(404); return res.end(); }
      const code = u.searchParams.get('code');
      const spErr = u.searchParams.get('error');   // ex.: access_denied
      const ok = u.searchParams.get('state') === st && code;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<meta charset="utf-8"><body style="font:16px system-ui;text-align:center;padding:60px">' +
        (ok ? 'Pronto! Pode fechar esta aba e voltar ao Du-Du.'
            : 'Não deu certo' + (spErr ? ' (' + String(spErr).replace(/[<>&"]/g, '') + ')' : '') + '. Volte ao Du-Du e tente de novo.') + '</body>');
      if (!ok) {
        return fim({ ok: false, msg: spErr ? 'O Spotify devolveu o erro "' + spErr + '".' : 'Login cancelado ou inválido (state diferente).' });
      }
      try {
        const { ok: k, j } = await _tokenCall({ grant_type: 'authorization_code', code, redirect_uri: REDIR, client_id: _clientId, code_verifier: ver });
        if (!k) return fim({ ok: false, msg: 'O Spotify recusou: ' + ((j && (j.error_description || j.error)) || 'erro') });
        _saveTok({ access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000 });
        _startPoll(); fim({ ok: true });
      } catch (e) { fim({ ok: false, msg: 'Falha de rede ao trocar o código: ' + ((e && e.message) || e) }); }
    });
    _srv = srv;
    /* Se o login anterior acabou de fechar, a porta pode levar um instante para liberar: tenta mais 2 vezes. */
    let tent = 0;
    const abre = () => {
      srv.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && ++tent <= 2) return setTimeout(abre, 400);
        fim({ ok: false, msg: err && err.code === 'EADDRINUSE'
          ? 'A porta ' + PORT + ' está ocupada por outro programa.'
          : 'Não consegui abrir a porta ' + PORT + ': ' + ((err && err.message) || err) });
      });
      srv.listen(PORT, '127.0.0.1', () => {
        const q = form({ client_id: _clientId, response_type: 'code', redirect_uri: REDIR, scope: SCOPES,
          code_challenge_method: 'S256', code_challenge: chal, state: st });
        Promise.resolve()
          .then(() => shell.openExternal('https://accounts.spotify.com/authorize?' + q))
          .catch((e) => fim({ ok: false, msg: 'Não consegui abrir o navegador: ' + ((e && e.message) || e) }));
      });
    };
    abre();
  });
}

/* ---- Estado do player (formato exato do spotify.html: setup/show/tick) ---- */
async function estado() {
  if (!_clientId) return { st: 'needid', redir: REDIR };
  if (!_tok) return { st: 'login', redir: REDIR };
  let r;
  try { r = await _api('GET', '/v1/me/player', { additional_types: 'episode' }); }
  catch (e) { return { st: 'erro', msg: 'Sem conexão com o Spotify: ' + ((e && e.message) || e) }; }
  if (r.status === 401) return { st: 'login', redir: REDIR };
  if (r.status === 429) return { st: 'erro', msg: 'Spotify pediu para esperar um pouco.' };
  if (r.status === 204 || !r.body || !r.body.item) return { st: 'idle' };
  if (r.status !== 200) return { st: 'erro', msg: 'Erro ' + r.status + ' no Spotify.' };
  const b = r.body, it = b.item;
  _lastPlaying = !!b.is_playing;
  if (it.id !== _lastId) {
    _lastId = it.id; _liked = false;
    if (_lastPlaying && it.name) {   // diário automático: música nova tocando
      const quem = it.artists ? it.artists.map((a) => a.name).join(', ') : (it.show ? it.show.name : '');
      try { require('./diary').autoLog('musica', it.name + (quem ? ' — ' + quem : '')); } catch (_) {}
    }
    if (it.type === 'track' && it.id) {
      try {
        let c = await _api('GET', '/v1/me/library/contains', { uris: 'spotify:track:' + it.id });
        if (c.status === 404 || c.status === 405 || c.status === 410) c = await _api('GET', '/v1/me/tracks/contains', { ids: it.id });
        if (c.status === 200 && Array.isArray(c.body)) _liked = !!c.body[0];
      } catch (_) {}
    }
  }
  const imgs = (it.album && it.album.images) || it.images || [];
  const art = (imgs.find((i) => i.width && i.width <= 320) || imgs[imgs.length - 1] || {}).url || null;
  const pos = Math.max(0, (b.progress_ms || 0) +
    (_lastPlaying && b.timestamp ? Math.max(0, Math.min(8000, Date.now() - b.timestamp)) : 0));
  return {
    st: 'ok', id: it.id, tipo: it.type, title: it.name,
    artist: it.artists ? it.artists.map((a) => a.name).join(', ') : (it.show ? it.show.name : ''),
    art, playing: _lastPlaying, pos,
    vol: b.device && typeof b.device.volume_percent === 'number' ? b.device.volume_percent : null,
    dur: it.duration_ms || 0, liked: _liked, device: b.device ? b.device.name : ''
  };
}

const erroMsg = (s, e) => (s === 403
  ? (e && e.reason === 'PREMIUM_REQUIRED' ? 'O Spotify diz que precisa de Premium nesta conta.' : 'Spotify recusou: ' + ((e && (e.msg || e.reason)) || 'sem detalhe') + '.')
  : s === 404 ? 'Nenhum aparelho ativo: abra o Spotify em algum lugar.'
  : s === 429 ? 'Calma, o Spotify pediu para esperar.'
  : s === 401 ? 'Entre de novo no Spotify.'
  : 'Erro ' + s + ' no Spotify.');

/* ---- Comandos do player (sp:cmd). Retorno { ok, msg? } como o spotify.html espera. ---- */
async function command(a, arg) {
  let r;
  if (a === 'next') r = await _api('POST', '/v1/me/player/next');
  else if (a === 'prev') r = await _api('POST', '/v1/me/player/previous');
  else if (a === 'toggle') {
    r = await _api('PUT', _lastPlaying ? '/v1/me/player/pause' : '/v1/me/player/play');
    if (r.status < 300) _lastPlaying = !_lastPlaying;
  }
  else if (a === 'seek') r = await _api('PUT', '/v1/me/player/seek', { position_ms: Math.max(0, Math.round(+arg || 0)) });
  else if (a === 'volume') r = await _api('PUT', '/v1/me/player/volume', { volume_percent: Math.max(0, Math.min(100, Math.round(+arg || 0))) });
  else if (a === 'like') {
    if (!_lastId) return { ok: false, msg: 'Nada tocando para curtir.' };
    const mt = _liked ? 'DELETE' : 'PUT';
    r = await _api(mt, '/v1/me/library', { uris: 'spotify:track:' + _lastId });
    if (r.status === 404 || r.status === 405 || r.status === 410) r = await _api(mt, '/v1/me/tracks', { ids: _lastId });
    if (r.status < 300) { _liked = !_liked; return { ok: true, liked: _liked, msg: _liked ? 'Salva nas músicas curtidas.' : 'Removida das curtidas.' }; }
  }
  else if (a === 'snapshot') {   // guarda o que está tocando agora (o tour devolve no final)
    const s = await _api('GET', '/v1/me/player', { additional_types: 'episode' });
    const b = s.body, it = b && b.item;
    if (s.status !== 200 || !it) return { ok: true, snap: null };
    return { ok: true, snap: { uri: it.uri, ctx: (b.context && b.context.uri) || null, pos: b.progress_ms || 0,
      playing: !!b.is_playing, shuffle: !!b.shuffle_state, vol: b.device && b.device.volume_percent, dev: (b.device && b.device.id) || null } };
  }
  else if (a === 'restore') {   // arg: snap (ou null = nada tocava antes: pausa)
    const sn = arg;
    if (!sn || !sn.uri) { r = await _api('PUT', '/v1/me/player/pause'); if (r.status < 300) _lastPlaying = false; return { ok: true, msg: 'Pausei, como estava antes.' }; }
    await _api('PUT', '/v1/me/player/shuffle', { state: sn.shuffle ? 'true' : 'false' });
    const comCtx = sn.ctx && /^spotify:(playlist|album|artist|user)/.test(sn.ctx);
    r = await _api('PUT', '/v1/me/player/play', null, comCtx ? { context_uri: sn.ctx, offset: { uri: sn.uri }, position_ms: sn.pos } : { uris: [sn.uri], position_ms: sn.pos });
    if (r.status === 400 && comCtx) r = await _api('PUT', '/v1/me/player/play', null, { uris: [sn.uri], position_ms: sn.pos });
    if ((r.status === 404 || r.status === 403) && sn.dev) r = await _api('PUT', '/v1/me/player/play', { device_id: sn.dev }, { uris: [sn.uri], position_ms: sn.pos });
    if (r.status < 300) {
      _lastPlaying = true;
      if (!sn.playing) { await _api('PUT', '/v1/me/player/pause'); _lastPlaying = false; }
      if (typeof sn.vol === 'number') await _api('PUT', '/v1/me/player/volume', { volume_percent: sn.vol });
      return { ok: true, msg: 'Voltei pra música que estava tocando.' };
    }
  }
  else return { ok: false, msg: 'Comando desconhecido.' };
  return r.status < 300 ? { ok: true } : { ok: false, msg: erroMsg(r.status, r.erro) };
}


/* ---- Tocar a pedido (cérebro da barra): "toque um álbum do meu spotify", "minhas curtidas", "toca Jão" ----
 * o: { o_que: 'album_salvo' | 'curtidas' | 'busca', busca?: string, tipo?: 'musica'|'album'|'artista'|'playlist' }
 * Devolve { ok, msg } ou { ok:false, semLogin:true } (Spotify não conectado no mini player). */
const _sorteia = (n) => Math.floor(Math.random() * n);
const _nomes = (l) => (l || []).map((a) => a && a.name).filter(Boolean).join(', ');
const _semAcento = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
async function _play(body) {
  let r = await _api('PUT', '/v1/me/player/play', null, body);
  if (r.status === 404) {   // nenhum aparelho ativo: abre o app do Spotify e toca no primeiro aparelho que aparecer
    try { shell.openExternal('spotify:'); } catch (_) {}
    for (let k = 0; k < 8 && r.status === 404; k++) {
      await new Promise((ok) => setTimeout(ok, 1500));
      const d = await _api('GET', '/v1/me/player/devices');
      const dev = d.status === 200 && d.body && (d.body.devices || []).find((x) => !x.is_restricted);
      if (dev) r = await _api('PUT', '/v1/me/player/play', { device_id: dev.id }, body);
    }
  }
  if (r.status < 300) _lastPlaying = true;
  return r;
}
async function _total(path) {
  const t = await _api('GET', path, { limit: 1 });
  return t.status === 200 && t.body ? { n: +t.body.total || 0 } : { erro: erroMsg(t.status, t.erro) };
}
async function tocar(o) {
  o = o || {};
  if (!_clientId || !(await _access())) return { ok: false, semLogin: true, msg: 'O Spotify não está conectado no Du-Du: abra o mini player do Spotify e entre na sua conta.' };
  let body = null, nome = '';
  if (o.o_que === 'album_salvo') {
    const t = await _total('/v1/me/albums');
    if (t.erro) return { ok: false, msg: t.erro };
    if (!t.n) return { ok: false, msg: 'Você não tem álbuns salvos no Spotify.' };
    const r = await _api('GET', '/v1/me/albums', { limit: 1, offset: _sorteia(t.n) });
    const al = r.body && r.body.items && r.body.items[0] && r.body.items[0].album;
    if (!al) return { ok: false, msg: erroMsg(r.status, r.erro) };
    body = { context_uri: al.uri }; nome = 'o álbum ' + al.name + ' (' + _nomes(al.artists) + ')';
  } else if (o.o_que === 'curtidas') {
    const t = await _total('/v1/me/tracks');
    if (t.erro) return { ok: false, msg: t.erro };
    if (!t.n) return { ok: false, msg: 'Você ainda não curtiu nenhuma música no Spotify.' };
    const r = await _api('GET', '/v1/me/tracks', { limit: 50, offset: _sorteia(Math.max(1, t.n - 49)) });
    const uris = ((r.body && r.body.items) || []).map((i) => i && i.track && i.track.uri).filter(Boolean);
    if (!uris.length) return { ok: false, msg: erroMsg(r.status, r.erro) };
    for (let i = uris.length - 1; i > 0; i--) { const j = _sorteia(i + 1); [uris[i], uris[j]] = [uris[j], uris[i]]; }
    body = { uris }; nome = 'suas músicas curtidas, embaralhadas';
  } else {
    const q = String(o.busca || '').trim().slice(0, 100);
    if (!q) return { ok: false, msg: 'Faltou dizer o que tocar.' };
    const tipo = { musica: 'track', album: 'album', artista: 'artist', playlist: 'playlist' }[o.tipo] || '';
    const r = await _api('GET', '/v1/search', { q, type: tipo || 'artist,track,album,playlist', limit: 5 });   // limite máximo da busca agora é 10
    if (r.status !== 200 || !r.body) return { ok: false, msg: erroMsg(r.status, r.erro) };
    const L = (k) => ((r.body[k] && r.body[k].items) || []).filter(Boolean);
    const art = L('artists'), trk = L('tracks'), alb = L('albums'), pl = L('playlists');
    let it = null, k = '';
    if (tipo === 'track') { it = trk[0]; k = 'track'; }
    else if (tipo === 'album') { it = alb[0]; k = 'album'; }
    else if (tipo === 'artist') { it = art[0]; k = 'artist'; }
    else if (tipo === 'playlist') { it = pl[0]; k = 'playlist'; }
    else if (art[0] && _semAcento(art[0].name) === _semAcento(q)) { it = art[0]; k = 'artist'; }   // nome exato de artista: toca o artista
    else if (trk[0]) { it = trk[0]; k = 'track'; }
    else if (alb[0]) { it = alb[0]; k = 'album'; }
    else if (pl[0]) { it = pl[0]; k = 'playlist'; }
    if (!it) return { ok: false, msg: 'Não achei “' + q + '” no Spotify.' };
    body = k === 'track' ? { uris: [it.uri] } : { context_uri: it.uri };
    nome = k === 'track' ? '“' + it.name + '”, de ' + _nomes(it.artists) : k === 'artist' ? it.name : k === 'album' ? 'o álbum ' + it.name + ' (' + _nomes(it.artists) + ')' : 'a playlist ' + it.name;
    if (k === 'artist') await _api('PUT', '/v1/me/player/shuffle', { state: 'true' });
  }
  const r = await _play(body);
  return r.status < 300 ? { ok: true, msg: 'Tocando ' + nome + '.' } : { ok: false, msg: erroMsg(r.status, r.erro) };
}
/** Álbuns salvos (nome e artista), para a IA escolher um pelo clima do pedido. */
async function meusAlbuns(limite) {
  if (!_clientId || !(await _access())) return { ok: false, semLogin: true, msg: 'O Spotify não está conectado no Du-Du.' };
  const r = await _api('GET', '/v1/me/albums', { limit: Math.max(1, Math.min(50, +limite || 50)) });
  if (r.status !== 200 || !r.body) return { ok: false, msg: erroMsg(r.status, r.erro) };
  return { ok: true, total: +r.body.total || 0, albuns: (r.body.items || []).map((i) => i && i.album).filter(Boolean).map((a) => a.name + ' — ' + _nomes(a.artists)) };
}
/** O que está tocando agora, em uma linha (contexto para a IA). Rápido: desiste em 1,5 s. */
async function tocandoAgora() {
  if (!_clientId || !_tok) return null;
  try {
    const e = await Promise.race([estado(), new Promise((ok) => setTimeout(() => ok(null), 1500))]);
    if (!e || e.st !== 'ok') return null;
    return (e.playing ? 'tocando' : 'pausado') + ': ' + e.title + (e.artist ? ' — ' + e.artist : '') + (e.vol != null ? ' (volume ' + e.vol + '%)' : '');
  } catch (_) { return null; }
}
const conectado = () => !!(_clientId && _tok);

/* ---- Ciclo de vida ---- */
function _startPoll() {
  if (_pollTimer) return;
  _pollTimer = setInterval(() => { estado().then((s) => { _lastEstado = s; }).catch(() => {}); }, POLL_MS);
}
function _stopPoll() { if (_pollTimer) { clearInterval(_pollTimer); _pollTimer = null; } }

async function init() {
  _loadState();
  if (_tok) _startPoll();
}
function shutdown() {
  _stopPoll();
  try { if (_srv) { _srv.close(); _srv = null; } } catch (_) {}
}

/* Versões "seguras" para o ipc-registry: nunca lançam; o erro real volta no formato que o spotify.html mostra. */
const _msgErro = (e) => String((e && e.message) || e || 'erro desconhecido');
async function safeState() {
  try { return await estado(); } catch (e) { return { st: 'erro', msg: 'Erro no Spotify: ' + _msgErro(e) }; }
}
async function safeCommand(a, v) {
  try { return await command(a, v); } catch (e) { return { ok: false, msg: 'Erro no Spotify: ' + _msgErro(e) }; }
}
async function safeLogin() {
  try { return await login(); } catch (e) { return { ok: false, msg: 'Erro ao entrar no Spotify: ' + _msgErro(e) }; }
}

/* sp:setid: aceita só Client ID de 32 caracteres hexadecimais (formato do Spotify). */
function setClientId(id) {
  const v = String(id || '').trim();
  if (!/^[0-9a-f]{32}$/i.test(v)) return false;   // aceita maiúsculas/minúsculas, sem espaços nas bordas
  _clientId = v;
  _saveTok(null);   // trocar o Client ID invalida o login anterior
  return true;
}

/* sp:reset: apaga o login e o Client ID (o usuário escolhe outro). */
function reset() {
  _stopPoll();
  _tok = null; _clientId = ''; _lastId = null; _liked = false; _lastPlaying = false;
  state.set(SPOT_KEY, {});
  return true;
}

/* sp:art: baixa a capa no processo principal (sem CORS) e entrega como data URL (só scdn.co). */
let _art = { u: '', d: null };
async function getArtBase64(u) {
  u = String(u || '');
  if (!/^https:\/\/[a-z0-9.-]+\.scdn\.co\//i.test(u)) return null;
  if (_art.u === u) return _art.d;
  try {
    const r = await _fetch(u, { timeout: 8000 });
    if (!r.ok) return null;
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length > 2e6) return null;
    _art = { u, d: 'data:' + (r.headers.get('content-type') || 'image/jpeg').split(';')[0] + ';base64,' + b.toString('base64') };
    return _art.d;
  } catch (_) { return null; }
}

/* Preferências do player (guardadas em state.json). */
/* Sem argumento (undefined): só devolve o valor salvo (o spotify.html consulta assim ao abrir). */
function setBloom(on) { if (on === undefined) return !!state.get('spotBloom', false); state.set('spotBloom', !!on); return !!on; }
function setPin(on)   { if (on === undefined) return !!state.get('spotPin', false);   state.set('spotPin', !!on);   return !!on; }
function setMini(on)  { if (on === undefined) return !!state.get('spotMini', false);  state.set('spotMini', !!on);  return !!on; }

module.exports = {
  init, shutdown, PORT, REDIR,
  getState: estado, command, startLogin: login, setClientId, reset,
  safeState, safeCommand, safeLogin,
  getArtBase64, setBloom, setPin, setMini,
  tocar, meusAlbuns, tocandoAgora, conectado
};


