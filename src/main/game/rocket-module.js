'use strict';
/**
 * @module rocket-module
 * @description Rocket League: placar e lances AO VIVO pela Stats API oficial da Psyonix (sem print),
 * com o olheiro de tela como reserva quando a API não está ligada.
 *
 * A Stats API transmite JSON por um WebSocket local (ws://127.0.0.1:49124) durante as partidas, depois de
 * ativada no <instalação>\TAGame\Config\TAStatsAPI.ini (seção [TAGame.MatchStatsExporter_TA], PacketSendRate > 0).
 * "ativar estatísticas do rocket league" escreve esse arquivo (vale depois de reabrir o jogo).
 *
 * Reações (frases prontas, na hora, sem IA): gol seu / do seu time / do adversário, assistência, defesa,
 * demolição, travessão, prorrogação e fim de partida (com placar). Só com a sessão do game-coach para o
 * Rocket League (você respondeu "sim") ou com o modo 100%. "quieto no rocket league" cala até fechar o jogo.
 *
 * Público (mesma API de antes + novidades):
 *   start() / stop() / comenta(forca) / setMudo(bool) / setOn(bool) / status()
 *   apiAtiva()           — true com a Stats API conectada (o olheiro de tela do RL fica parado)
 *   ativarStatsApi()     — escreve o .ini; { ok, msg }
 *   handleCommand(text)  — { msg, humor } | null
 */
const fs     = require('fs');
const path   = require('path');
const config = require('../config-store');

const CFG_PADRAO = { on: true, gap: 4, maxFalas: 8, chance: [60, 100], porta: 49124, gapApiS: 12 };
const SECAO = '[TAGame.MatchStatsExporter_TA]';

function _cfg() { return Object.assign({}, CFG_PADRAO, config.get('games.rocketLeague', {}) || {}); }
const _teste = () => config.get('games.modoTeste', false) === true;

/* ---- Estado ---- */
let _ws = null, _wsTimer = null, _rodando = false, _conectado = false;
let _mudo = false;
let _m = null;   // partida: { guid, eu, meuTime, placar:[a,b], ot, ultFala, n, stats }
let _avisouIni = false;

/* ---- Falar ---- */
function _sessaoOk() {
  if (_teste()) return true;
  try { const s = require('./game-coach').session(); return !!(s && s.id === 'rocket'); } catch (_) { return false; }
}
function _diz(txt, humor, opts = {}) {
  if (!txt || _mudo || !_cfg().on || !_sessaoOk()) return;
  const agora = Date.now();
  if (!opts.sempre && !_teste() && _m && agora - (_m.ultFala || 0) < _cfg().gapApiS * 1000) return;   // não atropela
  if (_m) { _m.ultFala = agora; _m.n = (_m.n || 0) + 1; }
  try { require('./game-overlay').showBriefly('companion', 6000); } catch (_) {}
  try { require('../tts/falar').falar(txt, humor || 'animado', { ms: 6000, prioridade: opts.sempre ? 'alerta' : 'comentario' }); } catch (_) {}   // gol/fim = alerta (fura a fila)
}
const _um = (arr) => arr[Math.floor(Math.random() * arr.length)];

/* ---- Quem sou eu? A câmera da partida segue o seu carro (Game.Target) quando você está jogando. ---- */
function _atualizaEu(d) {
  const g = d.Game || {}, nome = (config.get('games.rocketLeague.nome', '') || '').trim();
  if (!_m) return;
  if (nome) { const p = (d.Players || []).find((x) => String(x.Name).toLowerCase() === nome.toLowerCase()); if (p) { _m.eu = p.Name; _m.meuTime = p.TeamNum; return; } }
  if (g.Target && g.Target.Name && !g.bReplay) {
    _m.votos = _m.votos || {};
    _m.votos[g.Target.Name] = (_m.votos[g.Target.Name] || 0) + 1;
    const melhor = Object.keys(_m.votos).sort((a, b) => _m.votos[b] - _m.votos[a])[0];
    if (melhor) { _m.eu = melhor; const p = (d.Players || []).find((x) => x.Name === melhor); _m.meuTime = p ? p.TeamNum : g.Target.TeamNum; }
  }
}
const _ehEu = (p) => !!(_m && _m.eu && p && p.Name === _m.eu);
const _doMeuTime = (n) => !!(_m && _m.meuTime != null && +n === +_m.meuTime);

/* ---- Eventos da Stats API ---- */
function _evento(ev, d) {
  d = d || {};
  if (ev === 'MatchCreated' || ev === 'MatchInitialized') {
    if (!_m || (d.MatchGuid && _m.guid !== d.MatchGuid) || ev === 'MatchCreated') _m = { guid: d.MatchGuid || '', placar: [0, 0], ot: false, n: 0, ultFala: 0 };
    return;
  }
  if (!_m) _m = { guid: d.MatchGuid || '', placar: [0, 0], ot: false, n: 0, ultFala: 0 };
  switch (ev) {
    case 'UpdateState': {
      _atualizaEu(d);
      const g = d.Game || {};
      for (const t of g.Teams || []) if (t.TeamNum === 0 || t.TeamNum === 1) _m.placar[t.TeamNum] = +t.Score || 0;
      _m.tempo = +g.TimeSeconds || 0;
      const eu = (d.Players || []).find(_ehEu); if (eu) _m.stats = { gols: eu.Goals, assist: eu.Assists, defesas: eu.Saves, chutes: eu.Shots, demos: eu.Demos, pontos: eu.Score };
      if (g.bOvertime && !_m.ot) { _m.ot = true; _diz(_um(['Prorrogação! Próximo gol decide!', 'Vai pra prorrogação, segura o coração!', 'Overtime! Agora é tudo ou nada.']), 'animado', { sempre: true }); }
      return;
    }
    case 'GoalScored': {
      const sc = d.Scorer || {}, as = d.Assister || null, vel = Math.round(+d.GoalSpeed || 0);
      if (_m.meuTime == null) return;   // ainda não sei qual é o seu time
      const nosso = _doMeuTime(sc.TeamNum);
      if (_ehEu(sc)) _diz(_um(['GOLAÇO SEU! ' + (vel ? vel + ' km/h!' : ''), 'É seu! Que gol!', 'Você marcou! Comemora!']).trim(), 'feliz', { sempre: true });
      else if (as && _ehEu(as)) _diz(_um(['Assistência sua! Bela jogada com ' + sc.Name + '.', 'Que passe! Gol do ' + sc.Name + ' com assistência sua.']), 'feliz', { sempre: true });
      else if (nosso) _diz(_um(['Gol do time! ' + sc.Name + ' mandou pra rede.', 'Boa, ' + sc.Name + '! Gol nosso.']), 'feliz');
      else _diz(_um(['Gol deles... bora buscar.', 'Tomamos um. Respira e volta.', 'Gol do ' + sc.Name + '. Nada perdido ainda!']), 'triste');
      return;
    }
    case 'StatfeedEvent': {
      const n = String(d.EventName || ''), alvo = d.MainTarget || {}, seg = d.SecondaryTarget || null;
      if (/Save/i.test(n) && _ehEu(alvo)) _diz(/Epic/i.test(n) ? _um(['DEFESAÇA! Que milagre!', 'Defesa épica sua!']) : _um(['Boa defesa!', 'Segurou! Defesa sua.']), 'feliz');
      else if (/Demolish/i.test(n) && _ehEu(alvo)) _diz(_um(['Demoliu! Tchau, ' + (seg ? seg.Name : 'adversário') + '.', 'Explodiu o carro dele!']), 'animado');
      else if (/Demolish/i.test(n) && seg && _ehEu(seg)) _diz(_um(['Te demoliram... volta rápido!', 'Bateram em você, respawn e bora.']), 'triste');
      else if (/HatTrick/i.test(n) && _ehEu(alvo)) _diz('Hat-trick! Três gols seus!', 'feliz', { sempre: true });
      return;
    }
    case 'CrossbarHit': {
      const t = (d.BallLastTouch && d.BallLastTouch.Player) || {};
      if (_ehEu(t)) _diz(_um(['Na trave! Foi por pouco.', 'Travessão! Quase!']), 'surpresa');
      return;
    }
    case 'MatchEnded': {
      if (_m.meuTime == null) return;
      const venceu = _doMeuTime(d.WinnerTeamNum), [a, b] = _m.placar, nos = _m.meuTime === 0 ? a : b, eles = _m.meuTime === 0 ? b : a;
      const st = _m.stats, extra = st && (st.gols || st.defesas) ? ' Você fez ' + (st.gols || 0) + ' gol(s) e ' + (st.defesas || 0) + ' defesa(s).' : '';
      _diz((venceu ? _um(['Vitória! ', 'Ganhamos! ', 'É vitória! ']) : _um(['Derrota, mas foi boa. ', 'Não deu dessa vez. ', 'Perdemos essa. '])) + nos + ' a ' + eles + '.' + extra, venceu ? 'feliz' : 'triste', { sempre: true });
      try { require('../ai/ml-brain').rememberEvent('Rocket League', 'partida', (venceu ? 'Vitória' : 'Derrota') + ' por ' + nos + ' a ' + eles + '.' + extra).catch(() => {}); } catch (_) {}
      return;
    }
    case 'MatchDestroyed': _m = null; return;
    default: return;
  }
}

/* ---- Conexão (WebSocket local; reconecta enquanto o Rocket League estiver aberto) ---- */
function _ligado() { try { const g = require('./game-detector').current(); return !!(g && g.id === 'rocket'); } catch (_) { return false; } }
function _conecta() {
  if (_ws || !_rodando || !_ligado()) return;
  /* O main do Electron 33 é Node 20, sem WebSocket global: antes saía aqui em silêncio e a Stats API nunca conectava */
  const WS = require('../utils/ws-mini');
  let ws;
  try { ws = new WS('ws://127.0.0.1:' + (+_cfg().porta || 49124)); } catch (_) { return; }
  _ws = ws;
  ws.onopen = () => { _conectado = true; console.log('[rocket] Stats API conectada'); };
  ws.onmessage = (e) => {
    try {
      const raw = typeof e.data === 'string' ? e.data : Buffer.from(e.data).toString('utf8');
      const msg = JSON.parse(raw);
      const data = typeof msg.Data === 'string' ? JSON.parse(msg.Data) : msg.Data;   // a doc diz objeto; aceita texto também
      if (msg.Event) _evento(msg.Event, data);
    } catch (_) {}
  };
  const fim = () => { if (_ws === ws) { _ws = null; if (_conectado) console.log('[rocket] Stats API desconectada'); _conectado = false; } };
  ws.onclose = fim; ws.onerror = () => { try { ws.close(); } catch (_) {} fim(); };
}
function _vigia() {
  if (!_ligado()) { if (_ws) { try { _ws.close(); } catch (_) {} } _m = null; _mudo = false; return; }
  if (!_ws) _conecta();
  // jogo aberto há um tempo e a API não responde: avisa UMA vez como ligar
  if (!_conectado && !_avisouIni && _sessaoOk()) {
    const ini = _iniInfo();
    if (ini && !ini.ativo) {
      _avisouIni = true;
      _diz('Dica: dá pra eu acompanhar o placar e os gols ao vivo, sem olhar a tela. Diga “ativar estatísticas do rocket league” e reabra o jogo.', 'ok', { sempre: true });
    }
  }
}

/* ---- .ini da Stats API ---- */
function _pastaInstalacao() {
  try {
    const a = require('../features/game-launcher').rocketFallback();
    if (a && a.exe) return path.resolve(path.dirname(a.exe), '..', '..');   // ...\Binaries\Win64\RocketLeague.exe -> raiz
  } catch (_) {}
  for (const p of ['C:\\Program Files\\Epic Games\\rocketleague', 'C:\\Program Files (x86)\\Epic Games\\rocketleague', 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\rocketleague']) {
    try { if (fs.existsSync(path.join(p, 'TAGame'))) return p; } catch (_) {}
  }
  return null;
}
/** @returns {{ arquivo: string, ativo: boolean, texto: string }|null} */
function _iniInfo() {
  const raiz = _pastaInstalacao(); if (!raiz) return null;
  const dir = path.join(raiz, 'TAGame', 'Config');
  const ta = path.join(dir, 'TAStatsAPI.ini'), def = path.join(dir, 'DefaultStatsAPI.ini');
  const arquivo = fs.existsSync(ta) ? ta : (fs.existsSync(def) ? def : ta);
  let texto = ''; try { texto = fs.readFileSync(arquivo, 'utf8'); } catch (_) {}
  const sec = texto.split(SECAO)[1] || '';
  const rate = +((sec.match(/^\s*PacketSendRate\s*=\s*([\d.]+)/m) || [])[1] || 0);
  const web = (sec.match(/^\s*WebPort\s*=\s*(\d+)/m) || [])[1];
  return { arquivo, ativo: texto.includes(SECAO) && rate > 0 && web !== '0', texto, porta: web ? +web : 49124 };
}
function ativarStatsApi() {
  const info = _iniInfo();
  if (!info) return { ok: false, msg: 'Não achei a pasta de instalação do Rocket League.' };
  if (info.ativo) return { ok: true, msg: 'A Stats API do Rocket League já está ativada (' + info.arquivo + '). Se o jogo estava aberto quando ativou, reabra.' };
  const bloco = SECAO + '\r\nPacketSendRate=2\r\nPort=49123\r\nWebPort=49124\r\n';
  let novo;
  if (info.texto.includes(SECAO)) {
    const [antes, depois] = info.texto.split(SECAO);
    let sec = depois, resto = '';
    const prox = depois.search(/^\s*\[/m); if (prox > 0) { sec = depois.slice(0, prox); resto = depois.slice(prox); }
    const ajusta = (s, k, v) => (new RegExp('^\\s*' + k + '\\s*=.*$', 'm').test(s) ? s.replace(new RegExp('^(\\s*' + k + '\\s*=).*$', 'm'), '$1' + v) : s.replace(/\s*$/, '\r\n' + k + '=' + v + '\r\n'));
    sec = ajusta(ajusta(sec, 'PacketSendRate', '2'), 'WebPort', '49124');
    novo = antes + SECAO + sec + resto;
  } else novo = (info.texto ? info.texto.replace(/\s*$/, '\r\n\r\n') : '') + bloco;
  try {
    try { if (info.texto) fs.writeFileSync(info.arquivo + '.dudu-backup', info.texto, 'utf8'); } catch (_) {}
    fs.writeFileSync(info.arquivo, novo, 'utf8');
    return { ok: true, msg: 'Ativei a Stats API do Rocket League. Reabra o jogo: a partir daí eu acompanho o placar e os gols ao vivo, sem olhar a tela.' };
  } catch (e) {
    const perm = e && (e.code === 'EPERM' || e.code === 'EACCES');
    return { ok: false, msg: (perm ? 'O Windows não deixou eu mexer na pasta do jogo (precisa de administrador). ' : 'Não consegui escrever o arquivo. ')
      + 'Para ativar você mesmo: abra ' + info.arquivo + ' e adicione no final: ' + SECAO + ' PacketSendRate=2 WebPort=49124 — depois reabra o jogo.' };
  }
}

/* ---- API pública ---- */
function start() {
  if (_rodando) return;
  _rodando = true;
  _wsTimer = setInterval(_vigia, 5000);
  if (_wsTimer.unref) _wsTimer.unref();
}
function stop() {
  _rodando = false;
  if (_wsTimer) { clearInterval(_wsTimer); _wsTimer = null; }
  if (_ws) { try { _ws.close(); } catch (_) {} _ws = null; }
}
function apiAtiva() { return _conectado; }

/** "comenta o placar": com a API, responde na hora pelos dados; sem ela, pelo print. */
async function comenta(forca) {
  if (_conectado && _m && _m.meuTime != null) {
    const [a, b] = _m.placar, nos = _m.meuTime === 0 ? a : b, eles = _m.meuTime === 0 ? b : a;
    const min = Math.floor((_m.tempo || 0) / 60), s = String(Math.floor((_m.tempo || 0) % 60)).padStart(2, '0');
    return (nos > eles ? 'Vencendo' : nos < eles ? 'Perdendo' : 'Empatado') + ': ' + nos + ' a ' + eles + (_m.ot ? ', na prorrogação.' : ', faltando ' + min + ':' + s + '.');
  }
  return require('./olheiro').analisar('rocket', { forca: !!forca });
}

function setMudo(v) { _mudo = !!v; try { require('./olheiro').setMudo(v); } catch (_) {} }
function setOn(v) { config.set('games.rocketLeague', Object.assign({}, _cfg(), { on: !!v })); }

function status() {
  let s = {}; try { s = require('./olheiro').status(); } catch (_) {}
  const ini = _iniInfo();
  return { ativa: !!(s.ativa && s.perfil === 'rocket'), mudo: _mudo, falas: s.falas, on: _cfg().on, statsApi: _conectado, iniAtivo: !!(ini && ini.ativo) };
}

/**
 * Comandos: "quieto no rocket league", "pode falar no rocket league", "comentários do rocket league ligar/desligar",
 * "comenta o placar do rocket league", "ativar estatísticas do rocket league", "status do rocket league".
 */
function handleCommand(text) {
  const X = require('../utils/extras');
  const t = X.norm(text);
  if (/^(?:ativar|ativa|ligar|liga|habilitar) (?:as |a )?(?:estatisticas|stats ?api|api(?: de estatisticas)?|placar ao vivo) (?:do |no )?(?:rocket ?league|rl)$/.test(t)) {
    const r = ativarStatsApi(); return { msg: r.msg, humor: r.ok ? 'feliz' : 'confuso' };
  }
  if (/^status (?:do |no )?(?:rocket ?league|rl)$/.test(t)) {
    const s = status();
    return { msg: 'Rocket League: ' + (s.statsApi ? 'placar ao vivo conectado' : s.iniAtivo ? 'Stats API ativada no jogo (conecta com a partida aberta)' : 'Stats API desligada (diga “ativar estatísticas do rocket league”)') + '; comentários ' + (s.on ? 'ligados' : 'desligados') + (s.mudo ? ', quieto nesta sessão' : '') + '.', humor: 'ok' };
  }
  const l = X.parseRl(text); if (!l) return null;
  if (typeof l.mudo === 'boolean') { setMudo(l.mudo); return { msg: l.mudo ? 'Tá bom, fico quieto no Rocket League até você fechar o jogo.' : 'Voltei a comentar o Rocket League.', humor: 'ok' }; }
  if (typeof l.on === 'boolean') { setOn(l.on); return { msg: l.on ? 'Comentários do Rocket League ligados.' : 'Comentários do Rocket League desligados.', humor: 'ok' }; }
  if (l.agora) {
    comenta(true).then((r) => { if (r) { try { require('../tts/falar').falar(r, 'animado', { forcar: true, prioridade: 'resposta' }); } catch (_) {} } }).catch(() => {});
    return { msg: 'Olhando a partida…', humor: 'pensando' };
  }
  return null;
}

module.exports = { start, stop, comenta, setMudo, setOn, status, apiAtiva, ativarStatsApi, handleCommand, _evento, _iniInfo };
