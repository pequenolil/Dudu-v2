'use strict';
/**
 * @module watch-together
 * @description "Veja comigo": o Du-Du assiste junto (filme, episódio, vídeo, jogo de alguém, live).
 *
 * Porte do vejaComigoCmd / vcTick do Du-Du antigo (main.js, 4432-4538) para a arquitetura do v2:
 *   - olha a tela de tempos em tempos, comenta de vez em quando (balão + voz);
 *   - mantém um RESUMO CORRIDO da história (reescrito a cada olhada, tamanho fixo: o custo não cresce);
 *   - salva em userData/assistidos/<título>.json: dá para listar, pedir o resumo sem gastar API
 *     e retomar ("veja comigo <título>" continua de onde parou);
 *   - na 1ª vez, copia os resumos que o Du-Du antigo guardou (pasta "assistidos" dele).
 *
 * Comandos (o parser já existe em utils/extras.js -> parseSystem, tipo 'vejaComigo'):
 *   "veja comigo [título]" / "assista comigo a cada 30 segundos"   -> op 'ligar'
 *   "parar de assistir"                                            -> op 'desligar'
 *   "o que já assistimos"                                          -> op 'listar'
 *   "resumo do filme" / "resumo de <título>"                       -> op 'resumo'
 *   "esquecer assistido <título>"                                  -> op 'esquecer'
 *
 * config (games.watchTogether.*):
 *   intervalSeconds (40)        segundos entre olhadas
 *   intervalSecondsInGame (45)  mínimo com jogo aberto (pesa menos no FPS)
 *   talkCooldownSeconds (100)   intervalo mínimo entre comentários falados
 *   captureWidth (960)          largura do print (640-1600)
 *   pagoACada (5)               a cada N olhadas usa a IA principal (resumo melhor); as outras vão
 *                               primeiro para o Gemini grátis. 0 = sempre a grátis.
 *   soPlayers (false)           true = só olha quando a janela da frente for um player de vídeo
 *   pastaAntiga ('')            pasta "assistidos" do Du-Du antigo, se não estiver nos lugares padrão
 *
 * API pública: command(a), start(opts), stop(aviso), tick(), isActive(), status(), list(), shutdown()
 */

const fs   = require('fs');
const path = require('path');
const { app } = require('electron');

const config    = require('../config-store');
const queue     = require('../scheduler/task-queue');
const capture   = require('../capture/screen-capture');
const winDetect = require('../capture/window-detect');
const aiRouter  = require('../ai/ai-router');
const { falar } = require('../tts/falar');

/* ---------------------------------------------------------------- */
/*  Configuração                                                    */
/* ---------------------------------------------------------------- */

const cfg = (k, d) => { try { return config.get('games.watchTogether.' + k, d); } catch (_) { return d; } };
const MAX_HORAS = 5;
const MAX_FALHAS = 4;
const RESUMO_MAX = 600;

const VIDEO_PROCESSES = new Set([
  'stremio', 'netflix', 'mpv', 'vlc', 'mpc-hc', 'mpc-hc64', 'mpc-be', 'mpc-be64', 'wmplayer',
  'movies', 'films', 'primevideo', 'disneyplus', 'crunchyroll', 'funimation',
  'potplayer', 'potplayermini', 'potplayermini64', 'bs.player', 'kmplayer', 'gomplayer', 'daum potplayer'
]);
const VIDEO_TITLE = /stremio|netflix|prime video|disney|crunchyroll|funimation|youtube|twitch|max\b|globoplay/i;

/* O próprio Du-Du em primeiro plano (barra aberta etc.): não vale a olhada. */
const PROPRIO = /^(?:du-?du|electron)$/i;

/* ---------------------------------------------------------------- */
/*  Título pela janela (grátis, sem IA)                             */
/* ---------------------------------------------------------------- */

const SUFIXOS = /\s*[-–—|]\s*(?:google chrome|mozilla firefox|microsoft​? edge|opera|brave|vivaldi|youtube|netflix|prime video|disney\+?|crunchyroll|funimation|stremio|vlc media player|vlc|mpv|potplayer|mpc-hc|mpc-be|filmes e tv|movies & tv|twitch)\s*$/i;

function _programaDoTitulo(title) {
  let t = String(title || '').trim();
  for (let i = 0; i < 4 && SUFIXOS.test(t); i++) t = t.replace(SUFIXOS, '').trim();
  t = t.replace(/^\(\d+\)\s*/, '').replace(/\.(?:mkv|mp4|avi|webm|mov)$/i, '').trim();
  if (!t || /^(?:netflix|youtube|prime video|disney\+?|crunchyroll|stremio|vlc media player|mpv|nova guia|new tab|twitch)$/i.test(t)) return '';
  return t.slice(0, 130);
}

/* ---------------------------------------------------------------- */
/*  Disco: userData/assistidos/*.json                               */
/* ---------------------------------------------------------------- */

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const dir  = () => path.join(app.getPath('userData'), 'assistidos');
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'sem-titulo';
const fmtMin = (m) => { m = Math.round(+m || 0); return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min'; };

let _migrou = false;
/** Copia (sem apagar a origem) os resumos que o Du-Du antigo guardou, se a pasta do v2 ainda não existe. */
function _migraAntigo() {
  if (_migrou) return; _migrou = true;
  try {
    if (fs.existsSync(dir()) && fs.readdirSync(dir()).some((f) => f.endsWith('.json'))) return;
    const appData = app.getPath('appData');
    const cands = [
      cfg('pastaAntiga', ''),
      ...['lembretes-postit', 'Lembretes Postit', 'lembretes', 'DuDu-antigo'].map((n) => path.join(appData, n, 'assistidos')),
      'C:\\Lembretes Postit\\lembretes-postit\\lembretes-postit\\assistidos'   // Du-Du antigo rodando por "npm start" guardava ao lado do main.js
    ].filter(Boolean);
    for (const c of cands) {
      let fsList; try { fsList = fs.readdirSync(c).filter((f) => f.endsWith('.json')); } catch (_) { continue; }
      if (!fsList.length) continue;
      fs.mkdirSync(dir(), { recursive: true });
      for (const f of fsList) { try { fs.copyFileSync(path.join(c, f), path.join(dir(), f)); } catch (_) {} }
      console.log('[veja-comigo] importei ' + fsList.length + ' resumo(s) do Du-Du antigo de ' + c);
      return;
    }
  } catch (e) { console.warn('[veja-comigo] migração:', e && e.message); }
}

function list() {
  _migraAntigo();
  try {
    return fs.readdirSync(dir()).filter((f) => f.endsWith('.json')).map((f) => {
      try { return Object.assign({ _f: f }, JSON.parse(fs.readFileSync(path.join(dir(), f), 'utf8'))); } catch (_) { return null; }
    }).filter(Boolean).sort((a, b) => (b.atualizado || 0) - (a.atualizado || 0));
  } catch (_) { return []; }
}

/** Acha um assistido pelo nome (metade das palavras batendo) ou pelo número da lista. */
function _acha(q) {
  const L = list(); if (!L.length) return null;
  q = String(q || '').trim(); if (!q) return L[0];
  if (/^\d{1,2}$/.test(q)) return L[+q - 1] || null;
  const w = norm(q).split(/[^a-z0-9]+/).filter((x) => x.length > 1); if (!w.length) return L[0];
  let best = null, bs = 0;
  for (const l of L) { const t = norm(l.titulo); const s = w.filter((x) => t.includes(x)).length / w.length; if (s > bs) { bs = s; best = l; } }
  return bs >= 0.5 ? best : null;
}

function _salva(v) {
  try {
    if (!v.titulo || !v.resumo) return;
    fs.mkdirSync(dir(), { recursive: true });
    const dados = {
      titulo: v.titulo, criado: v.criado || Date.now(), atualizado: Date.now(),
      minutos: Math.round(v.minTotal + (Date.now() - v.t0) / 60000),
      resumo: v.resumo, marcos: (v.marcos || []).slice(-40)
    };
    const f = path.join(dir(), slug(v.titulo) + '.json');
    fs.writeFileSync(f + '.tmp', JSON.stringify(dados, null, 1), 'utf8');
    fs.renameSync(f + '.tmp', f);
  } catch (e) { console.warn('[veja-comigo] salvar:', e && e.message); }
}

/** Retoma: se já existe um resumo salvo desse título, continua dele. */
function _carrega(v) {
  try {
    const f = path.join(dir(), slug(v.titulo) + '.json');
    if (!fs.existsSync(f)) return false;
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    v.resumo = d.resumo || ''; v.marcos = d.marcos || []; v.criado = d.criado || v.criado; v.minTotal = +d.minutos || 0;
    return true;
  } catch (_) { return false; }
}

/* ---------------------------------------------------------------- */
/*  Prompt                                                          */
/* ---------------------------------------------------------------- */

function _nomeUsuario() {
  try { const n = require('../state-store').get('nomeUsuario', ''); if (n) return n; } catch (_) {}
  const k = config.get('nome', ''); return (Array.isArray(k) ? k[0] : k) || '';
}

const SYS = (nome) =>
  'Você é o Du-Du, um mascote amigo brincalhão, esperançoso e determinado' + (nome ? ' de ' + nome : '') +
  ', assistindo um filme, episódio, vídeo ou jogo JUNTO com a pessoa, olhando a tela dela de tempos em tempos. ' +
  'Você NÃO ouve o áudio: entenda a história pelas imagens e pelas LEGENDAS que aparecerem. ' +
  'Responda SEMPRE neste formato, em uma linha só: COMENTÁRIO ||| RESUMO ||| TÍTULO. ' +
  '(1) COMENTÁRIO: UM comentário curto (até 160 caracteres), em português, como um amigo assistindo junto (a cena, o clima, uma reação), ' +
  'sem repetir os seus últimos comentários, sem spoilers do que não apareceu; se não houver nada novo ou bom a dizer, escreva só PULAR. ' +
  '(2) RESUMO: reescreva o resumo corrido do que aconteceu ATÉ AGORA (personagens, o que está acontecendo, o ponto atual), ' +
  'juntando o resumo anterior com o que viu agora, em no máximo 500 caracteres; se a cena não trouxe nada novo, repita o anterior. ' +
  '(3) TÍTULO: o nome do filme/episódio/vídeo/jogo se der para saber (pelo título da janela, legendas ou abertura), senão ?. ' +
  'Se a tela mostrar senha, dado bancário, documento pessoal ou conversa privada, responda exatamente: PULAR ||| (resumo anterior) ||| ?. ' +
  'Sem emojis, sem sermão.';

function _parseResposta(raw) {
  const p = String(raw || '').replace(/\s+/g, ' ').trim().split('|||').map((x) => x.trim());
  const limpa = (s) => String(s || '').replace(/^["“”']+|["“”']+$/g, '');
  if (p.length < 2) return { com: limpa(p[0]), res: '', tit: '' };
  return {
    com: limpa((p[0] || '').replace(/^COMENT[ÁA]RIO:?\s*/i, '')),
    res: (p[1] || '').replace(/^RESUMO:?\s*/i, ''),
    tit: limpa((p[2] || '').replace(/^T[ÍI]TULO:?\s*/i, ''))
  };
}

/* ---------------------------------------------------------------- */
/*  Sessão                                                          */
/* ---------------------------------------------------------------- */

/** @type {null|{titulo,seg,gap,t0,minTotal,resumo,marcos,ult,ultFala,n,falhas,ultMarco,criado,timer,avisouPreto}} */
let _vc = null;

function _emJogo() {
  try { return !!require('../scheduler/game-throttle').currentGame(); } catch (_) { return false; }
}

function _agenda(v, ms) {
  if (_vc !== v) return;
  if (v.timer) clearTimeout(v.timer);
  const seg = _emJogo() ? Math.max(v.seg, +cfg('intervalSecondsInGame', 45) || 45) : v.seg;
  v.timer = setTimeout(() => {
    // Com jogo em foco o task-queue só roda prioridade high: a olhada pedida pela pessoa precisa passar.
    queue.enqueue('watch-together-tick', () => _tick(v), { priority: _emJogo() ? 'high' : 'low', dedupe: true })
      .catch(() => {});
  }, ms != null ? ms : seg * 1000);
}

/** Esconde o companheiro durante o print (senão o balão do próprio Du-Du entra na imagem). */
async function _semCompanheiro(fn) {
  let win = null, op = null;
  try {
    win = require('../windows').getCompanion();
    if (win && !win.isDestroyed() && win.isVisible()) { op = win.getOpacity(); win.setOpacity(0); await new Promise((r) => setTimeout(r, 200)); }
  } catch (_) { win = null; }
  try { return await fn(); }
  finally { if (win && op != null) { try { if (!win.isDestroyed()) win.setOpacity(op); } catch (_) {} } }
}

async function _tick(v) {
  if (_vc !== v) return;
  if (Date.now() - v.t0 > MAX_HORAS * 3600000) { stop('Assisti por ' + MAX_HORAS + ' horas, vou dar uma pausa! Diga “veja comigo” para continuar.'); return; }

  try {
    const chk = await winDetect.podeCapturar({ timeoutMs: 4000 });
    const fg = chk.fg;
    if (!chk.ok || !fg) return _agenda(v);                                     // janela sensível ou sem título: pula esta olhada
    if (PROPRIO.test(String(fg.processName || ''))) return _agenda(v);         // a barra do Du-Du está na frente
    const ehVideo = VIDEO_PROCESSES.has(String(fg.processName || '').toLowerCase()) || VIDEO_TITLE.test(fg.title || '');
    if (cfg('soPlayers', false) && !ehVideo) return _agenda(v);

    const larg = Math.max(640, Math.min(1600, +cfg('captureWidth', 960) || 960));
    const cap = await _semCompanheiro(() => capture.captureScreen({ width: larg, quality: 70, janela: fg }));
    const b64 = cap && cap.b64;
    if (!b64) throw new Error('print vazio');

    // tela preta = jogo/vídeo em tela cheia exclusiva (o Windows não deixa capturar)
    try {
      const vsig = require('../utils/visual-signature'), sig = vsig.signature(b64);
      if (sig && vsig.ehTelaPreta(sig)) {
        if (!v.avisouPreto) {
          v.avisouPreto = true;
          falar('Minha tela ficou preta: deve estar em tela cheia exclusiva. Coloca em janela sem bordas que eu consigo ver.', 'confuso', { ms: 9000, forcar: true });
        }
        return _agenda(v);
      }
    } catch (_) {}

    // cena praticamente igual à anterior (pausado, menu, créditos parados): não gasta
    try {
      if (!require('../ai/ml-brain').shouldAnalyzeScreen('veja-comigo', b64, { usarDicas: false }).analisar) return _agenda(v);
    } catch (_) {}

    const nome = _nomeUsuario();
    const min = Math.round(v.minTotal + (Date.now() - v.t0) / 60000);
    const tituloJanela = ehVideo ? _programaDoTitulo(fg.title) : String(fg.title || '').slice(0, 130);
    const msg = 'Assistindo há ' + min + ' min' + (v.titulo ? ' — ' + v.titulo : '') +
      (tituloJanela ? '. Título da janela: ' + tituloJanela : '') + '.\n' +
      'Resumo até agora: ' + (v.resumo || '(ainda nada)') + '\n' +
      'Seus últimos comentários: ' + (v.ult.length ? v.ult.join(' / ') : '(nenhum)');

    const pc = +cfg('pagoACada', 5) || 0;
    const principal = pc > 0 && v.n % pc === pc - 1;    // a 5ª, 10ª… olhada usa a IA principal (resumo melhor)
    const raw = await (principal ? aiRouter.callVision : aiRouter.callVisionLight)(SYS(nome), msg, b64, { maxTokens: 400, origem: 'veja-comigo' });

    v.falhas = 0; v.n++;
    const { com, res, tit } = _parseResposta(raw);

    if (res && !/^\(?resumo anterior\)?$/i.test(res)) v.resumo = res.slice(0, RESUMO_MAX);

    // título descoberto agora: se já assistimos antes, junta com o resumo salvo
    if (!v.titulo && tit && tit !== '?' && tit.length > 1 && tit.length < 80) {
      v.titulo = tit;
      const ant = { titulo: tit, minTotal: 0 };
      if (_carrega(ant)) {
        v.resumo = ((ant.resumo || '') + ' ' + (v.resumo || '')).trim().slice(-RESUMO_MAX);
        v.marcos = ant.marcos || []; v.criado = ant.criado || v.criado; v.minTotal = ant.minTotal || 0;
      }
    }
    if (!v.titulo && v.n >= 6) v.titulo = 'Sem título ' + new Date().toLocaleDateString('pt-BR') + ' ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    const minAgora = Math.round(v.minTotal + (Date.now() - v.t0) / 60000);
    if (minAgora - v.ultMarco >= 10 && v.resumo) { v.ultMarco = minAgora; v.marcos.push({ min: minAgora, t: v.resumo }); }
    _salva(v);

    if (com && !/^PULAR\b/i.test(com) && Date.now() - v.ultFala >= v.gap * 1000) {
      v.ultFala = Date.now();
      v.ult = v.ult.concat(com.slice(0, 120)).slice(-3);
      falar(com.slice(0, 220), 'animado', { ms: 8000, forcar: true });   // forcar: foi você quem pediu o "veja comigo"
    }
  } catch (e) {
    const m = String((e && e.message) || e);
    console.warn('[veja-comigo]', m);
    if (/teto di[aá]rio|preciso de uma API/i.test(m)) { stop(m); return; }   // sem cota/sem IA: não adianta insistir
    v.falhas++;
    if (v.falhas >= MAX_FALHAS) { stop('Tive problemas para assistir (' + m.slice(0, 80) + '). Parei; o resumo ficou salvo.'); return; }
  }
  _agenda(v);
}

/* ---------------------------------------------------------------- */
/*  API pública                                                     */
/* ---------------------------------------------------------------- */

/**
 * Liga o "veja comigo".
 * @param {{ titulo?: string, seg?: number }} [opts]
 * @returns {{ msg: string, retomou: boolean, jaAtivo?: boolean }}
 */
function start(opts = {}) {
  const seg = Math.max(15, Math.min(300, +opts.seg || +cfg('intervalSeconds', 40) || 40));
  const gap = Math.max(30, +cfg('talkCooldownSeconds', 100) || 100);
  if (_vc) {
    _vc.seg = seg; _agenda(_vc);
    return { jaAtivo: true, retomou: false, msg: 'Já estou assistindo com você' + (_vc.titulo ? ' (' + _vc.titulo + ')' : '') + '. Agora olho a cada ' + seg + ' s.' };
  }
  const v = {
    titulo: opts.titulo ? String(opts.titulo).trim().slice(0, 80) : '', seg, gap, t0: Date.now(), minTotal: 0,
    resumo: '', marcos: [], ult: [], ultFala: Date.now() - gap * 1000 + 25000,   // 1º comentário falado ~25 s depois de ligar
    n: 0, falhas: 0, ultMarco: 0, criado: Date.now(), timer: null, avisouPreto: false
  };
  const ex = v.titulo ? _acha(v.titulo) : null; if (ex) v.titulo = ex.titulo;   // já assistimos algo com esse nome: continua dele
  const retomou = v.titulo ? _carrega(v) : false;
  v.ultMarco = Math.round(v.minTotal);
  _vc = v;
  _agenda(v, 4000);
  return {
    retomou,
    msg: 'Beleza, vou assistir com você' + (v.titulo ? ' (' + v.titulo + ')' : '') + '! ' +
      (retomou ? 'Continuo de onde paramos: já tenho o resumo de ' + fmtMin(v.minTotal) + '. ' : '') +
      'Olho a tela a cada ' + seg + ' s, comento de vez em quando e guardo um resumo. Para parar: “parar de assistir”. Legendas na tela me ajudam a entender a história.'
  };
}

/** Para e salva. Com `aviso`, fala o aviso (usado quando para sozinho). */
function stop(aviso) {
  const v = _vc; if (!v) return false;
  if (v.timer) clearTimeout(v.timer);
  _vc = null;
  if (v.resumo && !v.titulo) v.titulo = 'Sem título ' + new Date().toLocaleDateString('pt-BR');
  _salva(v);
  if (aviso) falar(aviso, 'ok', { ms: 8000, forcar: true });
  return true;
}

/** Olhada imediata (teste). */
async function tick() {
  if (!_vc) return;
  if (_vc.timer) clearTimeout(_vc.timer);
  await queue.enqueue('watch-together-manual', () => _tick(_vc), { priority: 'high', dedupe: false });
}

function isActive() { return !!_vc; }

function status() {
  return _vc
    ? { active: true, titulo: _vc.titulo, resumo: _vc.resumo, olhadas: _vc.n, comentarios: _vc.ult.slice(), minutos: Math.round(_vc.minTotal + (Date.now() - _vc.t0) / 60000) }
    : { active: false };
}

/** Chamado no before-quit: não perde o resumo da sessão aberta. */
function shutdown() { try { stop(); } catch (_) {} }

/**
 * Roteador dos comandos vindos de extras.parseSystem ({ tipo: 'vejaComigo', op, ... }).
 * @returns {{ msg: string, humor?: string, voz?: boolean }}
 */
function command(a = {}) {
  if (a.op === 'ligar') {
    if (!aiRouter.hasCloudProvider()) return { msg: 'Para assistir com você eu preciso de uma IA ligada (Gemini, Claude ou OpenRouter).', humor: 'erro' };
    const r = start({ titulo: a.titulo, seg: a.seg });
    return { msg: r.msg, humor: 'feliz', voz: true };
  }
  if (a.op === 'desligar') {
    const t = _vc && _vc.titulo;
    if (!stop()) return { msg: 'Eu não estava assistindo nada.', humor: 'ok' };
    return { msg: 'Parei de assistir' + (t ? ' (' + t + ')' : '') + '. O resumo ficou salvo: diga “resumo do filme” quando quiser, ou “veja comigo ' + (t || '<título>') + '” para continuar.', humor: 'ok', voz: true };
  }
  if (a.op === 'listar') {
    const L = list();
    if (!L.length) return { msg: 'Ainda não guardei nada do que assistimos. Diga “veja comigo” numa sessão e eu anoto.', humor: 'ok' };
    return { msg: L.slice(0, 12).map((l, i) => (i + 1) + '. ' + l.titulo + ' (' + fmtMin(l.minutos) + ', ' + new Date(l.atualizado || Date.now()).toLocaleDateString('pt-BR') + ')').join('\n') + '\nPara ver um: “resumo de <título>”.', humor: 'ok' };
  }
  if (a.op === 'resumo') {
    if (_vc && !a.arg) {
      return _vc.resumo
        ? { msg: (_vc.titulo ? _vc.titulo + ': ' : '') + _vc.resumo, humor: 'ok', voz: true }
        : { msg: 'Ainda estou vendo, não fechei um resumo. Pergunte daqui a pouco.', humor: 'ok' };
    }
    const l = _acha(a.arg);
    if (!l) return { msg: a.arg ? 'Não achei “' + a.arg + '” no que assistimos. Diga “o que já assistimos” para ver a lista.' : 'Ainda não guardei nada do que assistimos.', humor: 'ok' };
    return { msg: l.titulo + ' (' + fmtMin(l.minutos) + '): ' + l.resumo, humor: 'ok', voz: true };
  }
  if (a.op === 'esquecer') {
    const l = a.arg ? _acha(a.arg) : null;
    if (!l) return { msg: 'Qual? Diga “esquecer assistido <título>” (veja a lista em “o que já assistimos”).', humor: 'ok' };
    try { fs.unlinkSync(path.join(dir(), l._f)); } catch (_) { return { msg: 'Não consegui apagar esse resumo.', humor: 'erro' }; }
    return { msg: 'Apaguei o resumo de “' + l.titulo + '”.', humor: 'ok' };
  }
  return { msg: 'Não entendi o comando do “veja comigo”.', humor: 'confuso' };
}

module.exports = { command, start, stop, tick, isActive, status, list, shutdown, _parseResposta, _programaDoTitulo };
