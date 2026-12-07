'use strict';
/**
 * @module lol-module
 * @description League of Legends integration for Du-Du v2.
 *
 * Features:
 *   - Comentários com os dados REAIS da partida (game/lol-contexto.js, porte do Du-Du antigo):
 *     início (~20 s, todo modo), dica de rota na Summoner's Rift (~50 s; ~75 s se o jogo não informar a rota),
 *     reação à sua morte / ao seu abate e dicas aos 8/15/25 min — com sorteio por partida, no máximo
 *     games.lol.maxFalas falas e games.lol.gapMin minutos entre elas.
 *   - ARAM Mayhem: comenta as cartas (augments) na escolha do começo e, nos níveis 7/11/15, ENQUANTO você
 *     está morto (é só então que dá para escolher).
 *   - Chat commands (handleCommand): silence/unsilence LoL for the match,
 *     manual card comment, turn LoL comments on/off.
 *   - Falls back to generic LoL tips when API or internet unavailable.
 *   - Uses https.request with rejectUnauthorized:false for self-signed cert.
 *
 * Public:
 *   start(companionSay)  — subscribe to the game-coach session (gated by games.lol.enabled)
 *   stop()               — cleanup
 *   isInMatch()          — boolean
 *   handleCommand(text)  — { msg, humor } | null
 */
const https     = require('https');
const config    = require('../config-store');
const knowledge = require('./game-knowledge');
const overlay   = require('./game-overlay');
const coach     = require('./game-coach');
const detector  = require('./game-detector');
const companion = require('../features/companion');
const ml        = require('../ai/ml-brain');
const aiRouter  = require('../ai/ai-router');
const { falar } = require('../tts/falar');

/* ---- Live Client Data API (cert autoassinado da Riot: rejectUnauthorized:false, como o main.js antigo) ---- */
const LOL_HOST = '127.0.0.1';
const LOL_PORT = 2999;
/* https://127.0.0.1:2999/liveclientdata/allgamedata */
const LOL_BASE = 'https://' + LOL_HOST + ':' + LOL_PORT + '/liveclientdata';
const DETECT_MS = 12_000;   // detecção da partida pela API (independe do foco da janela)

/* ---- ARAM Mayhem ---- */
const CARD_LEVELS  = [3, 7, 11, 15];  // níveis em que o Mayhem oferece cartas
const MAYHEM_MODE  = 'KIWI';          // gameMode do ARAM Mayhem (premissa: não testada num PC com LoL)
const ARAM_MODES   = ['ARAM', 'CHERRY', MAYHEM_MODE, 'PRACTICETOOL'];
const TICK_MS      = 5000;            // leitura da partida (eventos, tempo, cartas) com a sessão ativa
const ctx          = require('./lol-contexto');

let _matchTimer    = null;
let _tickTimer     = null;  // leitura da partida a cada 5 s (com a sessão do game-coach ativa)
let _tickBusy      = false;
let _matchStart    = 0;
let _tipsGiven     = new Set();
let _companionSay  = null;
let _inMatch       = false;
let _gameMode      = '';    // e.g. 'CLASSIC' | 'ARAM' | 'KIWI' (ARAM Mayhem)
let _unsubSession  = null;
let _cardsDone     = new Set(); // níveis de carta já comentados nesta partida
let _cardBusy      = false;
let _matchChance   = 100;       // % sorteada por partida para as falas automáticas
let _muted         = false;     // "fica quieto no lol" até a partida acabar
/* Estado das falas da partida (zerado a cada partida): */
let _lm = _novoLm();
function _novoLm() { return { init: false, inicio: false, lane: false, n: 0, ult: 0, evt: -1, tempos: new Set(), pos: '', falhasCartas: 0, semCartas: false }; }
/* Modo teste ("modo teste do lol"): todas as chances em 100%, sem intervalo entre falas e sem limite por partida. */
const TESTE = { chanceMorte: 100, chanceKill: 100, chanceTempo: 100, gapMin: 0, maxFalas: 999 };
const _teste = () => config.get('games.lol.modoTeste', false) === true || config.get('games.modoTeste', false) === true;   // do LoL ou o modo 100% geral
const _lolCfg = (k, d) => { if (_teste() && k in TESTE) return TESTE[k]; const v = config.get('games.lol.' + k, d); return v == null ? d : v; };
const _sorteioPartida = () => (_teste() ? 100 : _sortePct(config.get('games.lol.chancePerMatch', [50, 100])));

/* ---- HTTPS fetch helper (self-signed cert via native https module) ---- */

function _lolFetch(endpoint, timeoutMs) {
  if (!timeoutMs) timeoutMs = 2500;
  return new Promise(function(resolve) {
    try {
      const rq = https.request({
        host: LOL_HOST, port: LOL_PORT, path: '/liveclientdata/' + endpoint,
        rejectUnauthorized: false, timeout: timeoutMs
      }, function(res) {
        if (res.statusCode !== 200) { res.resume(); return resolve(null); }
        let raw = '';
        res.on('data', function(c) { raw += c; });
        res.on('end', function() {
          try { resolve(JSON.parse(raw)); } catch (_) { resolve(null); }
        });
      });
      rq.on('timeout', function() { rq.destroy(); resolve(null); });
      rq.on('error', function() { resolve(null); });
      rq.end();
    } catch (_) { resolve(null); }
  });
}

/* allgamedata: { activePlayer, allPlayers, events, gameData: { gameMode, gameTime, ... } } */
async function _allGame() {
  const g = await _lolFetch('allgamedata');
  return g && g.gameData ? g : null;
}

/* Nome do jogador local dentro de allPlayers (riotId / summonerName / riotIdGameName). */
function _meIn(g) {
  const ap = (g && g.activePlayer) || {};
  return ((g && g.allPlayers) || []).find(function(p) {
    return (ap.riotId && p.riotId === ap.riotId) ||
           (ap.summonerName && p.summonerName === ap.summonerName) ||
           (ap.riotIdGameName && p.riotIdGameName === ap.riotIdGameName);
  }) || null;
}

const _sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function _enabled() { return config.get('games.lol.enabled', true) !== false; }
function _cardsOn() { return config.get('games.lol.autoCards', true) !== false; }

function _sortePct(chance) {
  const a = Math.min(chance[0], chance[1]), b = Math.max(chance[0], chance[1]);
  return Math.round(a + Math.random() * (b - a));
}

/* ---- Jogador local: activeplayer (nível, nome) + playerlist (time, posição, morte) ---- */
async function _getMe() {
  const g = await _allGame();   // allgamedata: activePlayer + allPlayers + gameData numa chamada só
  if (!g) return null;
  const me = _meIn(g);
  if (!me) return null;
  return { ap: g.activePlayer || {}, all: g.allPlayers || [], me, g };
}

/* ---- Determine lane from player list ---- */
function _laneFromTeamPosition(pos) {
  if (!pos) return '';
  const p = pos.toUpperCase();
  if (p === 'TOP') return 'top';
  if (p === 'JUNGLE') return 'jungle';
  if (p === 'MIDDLE' || p === 'MID') return 'mid';
  if (p === 'BOTTOM' || p === 'ADC') return 'adc';
  if (p === 'UTILITY' || p === 'SUPPORT' || p === 'SUP') return 'support';
  return pos.toLowerCase();
}

/* ---- Find opponent in same lane ---- */
function _findOpponent(allPlayers, myTeam, myLane, myChampName) {
  if (!allPlayers || !allPlayers.length || !myLane) return null;
  for (const p of allPlayers) {
    if (p.team === myTeam) continue; // skip teammates
    const pLane = _laneFromTeamPosition(p.position || p.teamPosition || '');
    if (pLane === myLane && p.championName !== myChampName)
      return p.championName;
  }
  // BOT lane: if adc, opponent might be support-tagged; take first enemy in bot
  if (myLane === 'adc' || myLane === 'support') {
    for (const p of allPlayers) {
      if (p.team === myTeam) continue;
      const pLane = _laneFromTeamPosition(p.position || p.teamPosition || '');
      if (pLane === 'adc' || pLane === 'support') return p.championName;
    }
  }
  return null;
}

function _say(text, prioridade) {
  if (!_companionSay || !text) return;
  /* Balão por cima do LoL (League of Legends.exe em tela cheia/sem borda): screen-saver + visível em tela cheia */
  try { companion.showBriefly(8000); } catch (_) {}
  overlay.showBriefly('companion', 8000);
  falar(text, 'animado', { say: _companionSay, prioridade: prioridade || 'comentario' });   // balão + voz pela fila única (respeita tts.enabled)
}


/* ---- Lifecycle ---- */

/* Detecção da partida: consulta a Live Client Data API (127.0.0.1:2999) como o main.js antigo,
 * sem depender de a janela do LoL estar em foco. Ao entrar na partida, pergunta uma vez
 * ("quer que eu acompanhe?") pelo game-coach. */
let _detectTimer = null;
let _miss = 0;

async function _detect() {
  if (!_enabled() || !coach.isEnabled()) return;
  const g = await _allGame();
  if (!g) {
    if (_inMatch && ++_miss >= 3) _onMatchEnd();
    return;
  }
  _miss = 0;
  if (_inMatch) return;
  _onMatchStart(g);
}

function _onMatchStart(g) {
  _inMatch = true; _matchStart = Date.now();
  _resetMatchState();
  _gameMode = (g.gameData && g.gameData.gameMode) || '';
  _matchChance = _sorteioPartida();
  try { overlay.hideAll(); companion.setGameMode(true); } catch (_) {}   // balão só aparece por cima do jogo ao falar
  try { coach.liberaVram(); } catch (_) {}                                 // ML local: libera a VRAM do Ollama para o jogo
  /* pergunta UMA vez por partida (a detecção só chama isto na transição "sem partida" -> "partida") */
  try { coach.offerMatch('lol', 'League of Legends', 'lol:' + _matchStart); } catch (_) {}
  const s = coach.session();
  if (s && s.id === 'lol') _startMatchPolling();   // já estava acompanhando (ex.: reiniciou o módulo)
}

/* Resumo da partida para a memória episódica (atualizado a cada checagem de 30 s). */
let _snap = null;
function _guardaSnap(g, me) {
  if (!g || !me) return;
  const sc = me.scores || {};
  _snap = { champ: me.championName || '', modo: (g.gameData && g.gameData.gameMode) || _gameMode || '',
    min: Math.floor((Number(g.gameData && g.gameData.gameTime) || 0) / 60), k: sc.kills | 0, d: sc.deaths | 0, a: sc.assists | 0 };
}

function _onMatchEnd() {
  if (_snap && _snap.champ && _snap.min >= 5) {   // memória episódica: callback para as próximas partidas
    const s = _snap;
    ml.rememberEvent('League of Legends', (s.modo || 'partida') + ' com ' + s.champ,
      'Na última partida de ' + (s.modo || 'LoL') + ' com ' + s.champ + ' você terminou ' + s.k + '/' + s.d + '/' + s.a + ' em ' + s.min + ' min.').catch(() => {});
  }
  _snap = null;
  _inMatch = false; _miss = 0; _matchStart = 0;
  _stopMatchPolling();
  _resetMatchState();
  try { coach.endSession('lol'); } catch (_) {}
  try { if (!detector.isActive()) { overlay.restoreAll(); companion.setGameMode(false); } } catch (_) {}
}

/* Só age com a sessão do game-coach ativa para 'lol' (o usuário confirmou "sim" na partida). */
function _onSession(s) {
  if (s && s.id === 'lol' && _enabled()) _startMatchPolling();
  else _stopMatchPolling();
}

function _startMatchPolling() {
  if (!_enabled()) return;
  if (!_matchTimer) _matchTimer = setInterval(() => _checkMatch().catch(() => {}), 30_000);
  if (!_tickTimer) _tickTimer = setInterval(() => _tick().catch(() => {}), TICK_MS);
  _checkMatch().catch(() => {});
}

/* Para só os timers da sessão (a detecção da partida continua rodando). */
function _stopMatchPolling() {
  if (_matchTimer) { clearInterval(_matchTimer); _matchTimer = null; }
  if (_tickTimer) { clearInterval(_tickTimer); _tickTimer = null; }
  _paraBigorna();
}

/**
 * Start LoL integration.
 * Always subscribes to game events; games.lol.enabled is checked when a match starts,
 * so turning LoL comments on or off by chat works without restarting.
 * @param {Function} companionSay - fn(text, humor) to show companion message
 */
function start(companionSay) {
  _companionSay = companionSay || (() => {});
  if (!_unsubSession) _unsubSession = coach.onSession(_onSession);
  if (!_detectTimer) {   // a API do LoL responde só com a partida aberta: consulta barata a cada 12 s
    _detectTimer = setInterval(() => _detect().catch(() => {}), DETECT_MS);
    _detect().catch(() => {});
  }
  _onSession(coach.session());   // sessão já ativa quando o módulo sobe
}

/** Stop LoL integration and cleanup. */
function stop() {
  if (_detectTimer) { clearInterval(_detectTimer); _detectTimer = null; }
  _stopMatchPolling();
  _inMatch = false; _resetMatchState();
  if (_unsubSession) { _unsubSession(); _unsubSession = null; }
  _companionSay = null;
}

/** @returns {boolean} Whether currently in a LoL match */
function isInMatch() { return _inMatch; }

/* ---- Comandos de chat ---- */

function _norm(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const RE_MUDO    = /^(?:fica quieto|fique quieto|fica calado|fique calado|cala a boca|silencio|modo silencio)(?: no| na| do)? (?:lol|league)$/;
const RE_FALA    = /^(?:pode falar|pode voltar a falar|volta a falar|pode comentar)(?: no| na| do)? (?:lol|league)$/;
const RE_LOL_OFF = /^comentarios? do (?:lol|league) (?:desligar|desliga|desativar|off)$/;
const RE_LOL_ON  = /^comentarios? do (?:lol|league) (?:ligar|liga|ativar|on)$/;
const RE_CARTAS  = /\b(?:cartas?|cartinhas?)\b/;
const RE_BIGORNA = /\b(?:bigornas?|anvils?)\b/;   // "qual atributo da bigorna", "bigorna"
const RE_LOL_ALVO = /\b(?:mayhem|lol|league)\b/;  // só intercepta se citar o LoL ou o Mayhem
const RE_TESTE   = /^(?:(ligar|ativar|desligar|desativar) )?(?:o )?(?:modo (?:de )?)?teste(?: do| no| de)? (?:lol|league)(?: (ligar|ligado|on|ativar|desligar|desligado|off|desativar))?$/;
const RE_ANALISA = /^(?:analisa|analise|analisar|comenta|comente)(?: a)? (?:composicao|partida)(?: inimiga| do time| dos times)?(?: do lol| no lol)?$|^(?:qual (?:e )?)?(?:a )?minha funcao(?: nessa partida| na partida| no lol)?$/;
const RE_POS     = /^(?:eu )?(?:(?:estou|to|tou) jogando|estou|to|tou|vou|sou|vou ficar|vou jogar|jogando)(?: de| no| na| como)? (top|topo|jungle|jungler|selva|mid|meio|bot|bottom|adc|atirador|suporte|support|sup)(?: no lol| no league| hoje| agora)?$/;

/**
 * Trata comandos de texto ligados ao LoL. Devolve { msg, humor } ou null se não for para o LoL.
 * @param {string} text
 * @returns {{ msg: string, humor: string }|null}
 */
function handleCommand(text) {
  const t = _norm(text);
  if (!t) return null;

  if (RE_LOL_OFF.test(t)) {
    config.set('games.lol.enabled', false);
    _stopMatchPolling();
    return { msg: 'Comentários do LoL desligados. Diga “comentários do lol ligar” para voltar.', humor: 'ok' };
  }
  if (RE_LOL_ON.test(t)) {
    config.set('games.lol.enabled', true);
    const s = coach.session();
    if (s && s.id === 'lol') _startMatchPolling();
    return { msg: 'Comentários do LoL ligados.', humor: 'feliz' };
  }
  if (RE_MUDO.test(t)) {
    _muted = true;
    return { msg: 'Fico quieto no LoL até a partida acabar.', humor: 'ok' };
  }
  if (RE_FALA.test(t)) {
    _muted = false;
    return { msg: 'Pode deixar, volto a comentar o LoL.', humor: 'feliz' };
  }
  const mt = t.match(RE_TESTE);
  if (mt) {
    const on = !/^(?:des|off)/.test(mt[2] || mt[1] || '');
    config.set('games.lol.modoTeste', on);
    _matchChance = _sorteioPartida();   // vale já na partida em andamento
    return on
      ? { msg: 'Modo teste do LoL ligado: comento sempre (início, rota, morte, abate, 8/15/25 min e cartas), sem intervalo e sem limite por partida. Gasta mais IA. Para voltar ao normal: “desligar modo teste do lol”.', humor: 'animado' }
      : { msg: 'Modo teste do LoL desligado: voltei às chances normais.', humor: 'ok' };
  }
  if (RE_ANALISA.test(t)) {
    if (!_inMatch) return { msg: 'Não estou vendo uma partida de LoL agora.', humor: 'ok' };
    _allGame().then((g) => ctx.comentar('agora', g, '', { pos: _lm.pos })).then((r) => _say(r, 'resposta')).catch(() => {});
    return { msg: 'Analisando a partida…', humor: 'pensando' };
  }
  const mp = t.match(RE_POS);
  if (mp) {
    const k = mp[1];
    _lm.pos = /^(?:top|topo)$/.test(k) ? 'TOP' : /^(?:jungle|jungler|selva)$/.test(k) ? 'JUNGLE' : /^(?:mid|meio)$/.test(k) ? 'MIDDLE' : /^(?:bot|bottom|adc|atirador)$/.test(k) ? 'BOTTOM' : 'UTILITY';
    if (_inMatch && /CLASSIC/i.test(_gameMode || '')) {
      _lm.lane = true;
      _allGame().then((g) => ctx.comentar('lane', g, '', { pos: _lm.pos })).then((r) => _say(r, 'resposta')).catch(() => {});
      return { msg: 'Anotei a sua rota. Já te digo como jogar os primeiros níveis.', humor: 'ok' };
    }
    return { msg: 'Anotei a sua rota para a próxima partida.', humor: 'ok' };
  }
  if ((RE_CARTAS.test(t) && RE_LOL_ALVO.test(t)) || RE_BIGORNA.test(t)) {
    if (!_inMatch) return { msg: 'Não estou vendo uma partida de LoL agora.', humor: 'ok' };
    if ((_gameMode || '').toUpperCase() !== MAYHEM_MODE) {
      return { msg: 'As cartas são do ARAM Mayhem, e esta partida não é dele.', humor: 'ok' };
    }
    // pedido manual: sempre responde; a análise roda em segundo plano
    _getMe()
      .then((info) => _comentaCartas(true, info))
      .then((txt) => _say(txt, 'resposta'))
      .catch(() => {});
    return { msg: 'Olhando as cartas…', humor: 'pensando' };
  }
  return null;
}

/**
 * Partida em andamento agora (consulta direta à API local do LoL; não depende da sessão do game-coach).
 * @returns {Promise<{ campeao: string, modo: string }|null>} modo = gameMode da API (ex.: 'ARAM', 'KIWI', 'CLASSIC')
 */
async function partidaAgora() {
  const g = await _allGame(); if (!g) return null;
  const me = _meIn(g);
  const modo = (g.gameData && g.gameData.gameMode) || _gameMode || '';
  if (modo) console.log('[lol] gameMode informado pela API: ' + modo);   // confere se o Mayhem é mesmo "KIWI"
  return { campeao: (me && me.championName) || '', modo };
}

/** Recalcula o sorteio da partida em andamento (o modo 100% ligado/desligado vale na hora). */
function atualizaSorteio() { if (_inMatch) _matchChance = _sorteioPartida(); }

module.exports = { start, stop, isInMatch, handleCommand, partidaAgora, atualizaSorteio };


/* ---- ARAM Mayhem: cartas ---- */

/**
 * Tira um print da tela e pede à IA a carta que o Du-Du escolheria.
 * @param {boolean} forca  true = pedido manual (sempre responde); false = automático (silencia se não achar cartas)
 * @param {object|null} info  retorno de _getMe()
 * @returns {Promise<string>} '' quando não há nada a dizer
 */
async function _comentaCartas(forca, info) {
  /* Perfil 'lol-cartas' do olheiro: filtro de janela sensível, print de ~960 px do monitor do jogo,
   * aviso de tela preta (tela cheia exclusiva) e contagem/limites de prints. */
  const campeao = (info && info.me && info.me.championName) || 'o seu campeão';
  return require('./olheiro').analisar('lol-cartas', { forca: !!forca, ctx: { campeao } });
}

/* ---- Regular match check (every 30 s) ---- */
function _resetMatchState() {
  _tipsGiven.clear();
  _gameMode = '';
  _cardsDone.clear();
  _muted = false;
  const pos = _lm.pos;   // a rota dita antes da partida ("estou jogando mid") vale para a próxima
  _lm = _novoLm(); _lm.pos = pos;
}

async function _checkMatch() {
  const g = await _allGame();
  const gameData = g && g.gameData;
  if (!gameData || !gameData.gameTime) {
    if (_inMatch && ++_miss >= 3) _onMatchEnd();
    return;
  }
  _miss = 0;
  try { _guardaSnap(g, _meIn(g)); } catch (_) {}

  if (!_inMatch) {   // sessão aceita antes de a detecção marcar a partida
    _inMatch = true; _matchStart = Date.now();
    _resetMatchState();
    _gameMode = gameData.gameMode || '';
    _matchChance = _sorteioPartida();
  }
}

/* ---- Leitura da partida a cada 5 s (porte do lolTick do Du-Du antigo) ---- */
const _rand = () => Math.random() * 100;
function _pode() { return _lm.n < (+_lolCfg('maxFalas', 6) || 6) && Date.now() - _lm.ult > (+_lolCfg('gapMin', 3) || 0) * 60000; }

async function _fala(tipo, g, extra) {
  if (_muted || !_companionSay) { console.log('[lol] fala ' + tipo + ' ignorada (quieto)'); return; }
  if (tipo !== 'lane') _lm.n++;
  _lm.ult = Date.now();
  try {
    const r = await ctx.comentar(tipo, g, extra, { pos: _lm.pos });
    console.log('[lol] fala ' + tipo + ' -> ' + (r ? r.slice(0, 120) : '(vazio)'));
    if (r && !_muted) _say(r, tipo === 'morte' || tipo === 'kill' ? 'alerta' : 'comentario');
  } catch (e) { console.warn('[lol] fala ' + tipo + ' erro:', e && e.message); }
}

async function _tick() {
  if (_tickBusy || !_inMatch) return;
  _tickBusy = true;
  try {
    const g = await _allGame(); if (!g || !g.gameData) return;
    const t = +g.gameData.gameTime || 0, evs = (g.events && g.events.Events) || [];
    if (g.gameData.gameMode) _gameMode = g.gameData.gameMode;
    const modo = String(_gameMode || '').toUpperCase();
    const timings = (_lolCfg('timings', [8, 15, 25]) || []).map(Number).filter((x) => x > 0);
    if (!_lm.init) {   // entrou no meio da partida (aceitou tarde, reiniciou): não repete o que já passou
      _lm.init = true;
      _lm.evt = evs.reduce((a, e) => Math.max(a, e.EventID || 0), -1);
      _lm.inicio = t > 150;
      _lm.lane = modo !== 'CLASSIC' || t > 240;
      _lm.tempos = new Set(timings.filter((m) => m * 60 < t - 90));
      const me0 = ctx.eu(g);
      console.log('[lol] partida modo=' + (modo || '?') + ' mapa=' + (g.gameData.mapNumber || '?') + ' t=' + Math.round(t) + 's eu=' + (me0 ? me0.championName + ' pos=' + (me0.position || '(vazia)') : 'não identificado') + ' sorteio=' + _matchChance + '%');
    }
    // 1. comentário de início (qualquer modo)
    if (!_lm.inicio && t >= 20) { _lm.inicio = true; await _fala('inicio', g); return; }
    // 2. cartas do ARAM Mayhem
    if (modo === MAYHEM_MODE) { _cartasTick(g, t); _vigiaBigorna(g); }
    // 3. dica de rota na Summoner's Rift (com ou sem a rota informada pelo jogo)
    if (!_lm.lane && modo === 'CLASSIC') {
      const me = ctx.eu(g), temPos = !!(_lm.pos || (me && me.position && me.position !== 'NONE'));
      if ((temPos && t >= 50) || (!temPos && t >= 75)) { _lm.lane = true; await _fala('lane', g); return; }
    }
    // 4. sua morte / seu abate
    const novos = evs.filter((e) => (e.EventID || 0) > _lm.evt);
    if (novos.length) _lm.evt = Math.max(...novos.map((e) => e.EventID || 0));
    const me = ctx.eu(g);
    const nomeDe = (n) => { const p = (g.allPlayers || []).find((x) => ctx.ehEle(n, x)); return p ? p.championName : ''; };
    for (const e of novos) {
      if (e.EventName !== 'ChampionKill' || !me) continue;
      if (ctx.ehEle(e.VictimName, me)) {
        if (_rand() < (+_lolCfg('chanceMorte', 25)) * _matchChance / 100 && _pode()) { await _fala('morte', g, nomeDe(e.KillerName)); return; }
      } else if (ctx.ehEle(e.KillerName, me)) {
        if (_rand() < (+_lolCfg('chanceKill', 15)) * _matchChance / 100 && _pode()) { await _fala('kill', g, nomeDe(e.VictimName)); return; }
      }
    }
    // 5. dicas por tempo (só dentro de 90 s depois do minuto marcado)
    for (const m of timings) {
      if (t >= m * 60 && !_lm.tempos.has(m)) {
        _lm.tempos.add(m);
        if (t < m * 60 + 90 && _rand() < (+_lolCfg('chanceTempo', 50)) * _matchChance / 100 && _pode()) { await _fala('tempo', g); return; }
      }
    }
  } finally { _tickBusy = false; }
}

/* ---- ARAM Mayhem: cartas (augments) ----
 * Regras da Riot: a 1ª escolha é no começo da partida; as outras chegam nos níveis 7, 11 e 15 e só
 * podem ser escolhidas com o campeão MORTO. Antes o print saía depois de renascer (sem cartas na tela). */
function _cartasTick(g, t) {
  if (_muted || !_cardsOn() || _lm.semCartas || _cardBusy) return;
  const me = ctx.eu(g); if (!me) return;
  const niv = +me.level || 0;
  if (!_lm.cartasIni) {   // entrou no meio da partida: as escolhas que já passaram não contam
    _lm.cartasIni = true;
    if (t > 120) CARD_LEVELS.forEach((L) => { if (niv >= L) _cardsDone.add(L); });
  }
  if (!_cardsDone.has(CARD_LEVELS[0]) && t >= 30) {   // escolha do começo da partida
    _cardsDone.add(CARD_LEVELS[0]);
    _cartaAuto(me, [3000, 6000, 10000], null).catch(() => {});
    return;
  }
  const pend = CARD_LEVELS.slice(1).filter((L) => niv >= L && !_cardsDone.has(L));
  if (pend.length && me.isDead) _cartaAuto(me, [4000, 5000, 5000, 5000, 5000, 5000, 5000, 5000], Math.min(...pend)).catch(() => {});
}

/**
 * Tira prints até achar as cartas. nivel = null: escolha do começo; número: só enquanto estiver morto.
 * @param {object} me  jogador local
 * @param {number[]} esperas  espera antes de cada tentativa
 */
async function _cartaAuto(me, esperas, nivel) {
  _cardBusy = true;
  try {
    if (_rand() >= _matchChance) { if (nivel) _cardsDone.add(nivel); console.log('[lol] cartas: sorteio pulou'); return; }
    for (let k = 0; k < esperas.length; k++) {
      await _sleep(esperas[k]);
      if (_muted || !_inMatch) return;
      if (nivel) { const g2 = await _allGame(), e2 = g2 && ctx.eu(g2); if (!e2 || !e2.isDead) break; }   // renasceu: as cartas fecharam
      const txt = await _comentaCartas(false, { me });
      console.log('[lol] cartas ' + (nivel || 'início') + ' tentativa ' + (k + 1) + ' -> ' + (txt ? txt.slice(0, 80) : 'sem cartas na tela'));
      if (txt) { if (nivel) _cardsDone.add(nivel); _lm.falhasCartas = 0; _say(txt, 'alerta'); return; }
    }
    if (++_lm.falhasCartas >= 3) { _lm.semCartas = true; console.log('[lol] cartas: 3 tentativas sem achar; paro nesta partida'); }
  } finally { _cardBusy = false; }
}

/* ---- ARAM Mayhem: Bigorna de Atributos ----
 * Comprar uma bigorna abre uma escolha de 3 atributos, como as cartas. A API local não avisa a compra:
 * enquanto você está morto (é quando a loja abre), confere a cada 1,5 s o ouro e o inventário — o ouro
 * caiu e nenhum item novo apareceu = comprou uma bigorna. Aí tira o print e comenta a escolha. */
const BIGORNA_MS = 1500, QUEDA_MIN = 250;
let _bigT = null;
function _paraBigorna() { if (_bigT) { clearInterval(_bigT); _bigT = null; } _lm.loja = null; }
function _fotoLoja(g) {
  const me = ctx.eu(g); if (!me) return null;
  const itens = {};
  for (const i of me.items || []) { const k = String(i.itemID || i.displayName || ''); itens[k] = (itens[k] || 0) + (+i.count || 1); }
  const nomes = (me.items || []).map((i) => String(i.displayName || '')).join(' ');
  return { ouro: +((g.activePlayer || {}).currentGold) || 0, itens, nomes, morto: !!me.isDead, me };
}
/** Comprou uma bigorna entre as duas fotos? */
function _comprouBigorna(a, b) {
  if (!a || !b) return false;
  if (/bigorna|anvil/i.test(b.nomes) && !/bigorna|anvil/i.test(a.nomes)) return true;   // se ela aparecer no inventário
  if (b.ouro > a.ouro - QUEDA_MIN) return false;                                       // não gastou ouro
  return !Object.keys(b.itens).some((k) => (b.itens[k] || 0) > (a.itens[k] || 0));     // gastou e nada novo apareceu
}
function _vigiaBigorna(g) {
  if (_muted || !_cardsOn()) { _paraBigorna(); return; }
  const f = _fotoLoja(g); if (!f) return;
  if (!f.morto) { _paraBigorna(); return; }   // a loja só abre morto
  if (_bigT) return;
  _lm.loja = f;
  _bigT = setInterval(async () => {
    try {
      const g2 = await _allGame(), f2 = g2 && _fotoLoja(g2);
      if (!f2 || !f2.morto || !_inMatch) { _paraBigorna(); return; }
      const antes = _lm.loja; _lm.loja = f2;
      if (_comprouBigorna(antes, f2) && !_cardBusy) {
        console.log('[lol] bigorna: ouro ' + antes.ouro + ' -> ' + f2.ouro + ' sem item novo');
        if (_rand() >= _matchChance) { console.log('[lol] bigorna: sorteio pulou'); return; }
        _bigornaAuto(f2.me).catch(() => {});
      }
    } catch (_) {}
  }, BIGORNA_MS);
  if (_bigT.unref) _bigT.unref();
}
async function _bigornaAuto(me) {
  _cardBusy = true;
  try {
    for (const espera of [600, 1500, 2500]) {
      await _sleep(espera);
      if (_muted || !_inMatch) return;
      const txt = await _comentaCartas(false, { me });
      console.log('[lol] bigorna -> ' + (txt ? txt.slice(0, 80) : 'sem opções na tela'));
      if (txt) { _say(txt, 'alerta'); return; }
    }
  } finally { _cardBusy = false; }
}
