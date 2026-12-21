'use strict';
/**
 * @module olheiro
 * @description "Olheiro" genérico: o Du-Du assiste QUALQUER jogo acompanhado pela tela (C4).
 *
 * Com uma sessão do game-coach ativa e o jogo em foco, a cada ~10–15 s:
 *   1. filtro de janela (podeCapturar: desconhecida/sensível = sem print) e limites (visao-contador);
 *   2. print LOCAL de ~960 px do monitor do jogo (C5) e assinatura visual 16x9 (sem depender do ML);
 *   3. tela preta (tela cheia exclusiva) -> avisa UMA vez para usar "janela sem borda" (C6);
 *   4. só envia à IA (callVisionLight, maxTokens ~120) se a cena mudou bastante desde o último envio,
 *      respeitando o intervalo mínimo do perfil e o número de falas; a IA recebe as 3 últimas falas
 *      e responde exatamente NADA quando não há o que dizer;
 *   5. fala (balão + voz).
 *
 * Perfis: 'generico' (qualquer jogo), 'rocket' (Rocket League), 'lol-cartas' (cartas do ARAM Mayhem,
 * disparado pelo lol-module) e 'lol' (sem olheiro periódico: o lol-module já cuida do LoL).
 *
 * Memória de partida (C8): no fim da sessão guarda um resumo curto (ml.rememberEvent com o ML ligado,
 * e sempre o último resumo por jogo no state); no começo da próxima, o resumo entra no prompt.
 *
 * Public:
 *   start() / stop()
 *   analisar(perfilId, { forca, ctx })  -> Promise<string>  ('' = nada a dizer; o chamador fala)
 *   setMudo(bool) / status()
 */
const config    = require('../config-store');
const state     = require('../state-store');
const coach     = require('./game-coach');
const detector  = require('./game-detector');
const overlay   = require('./game-overlay');
const windowDetect = require('../capture/window-detect');
const capture   = require('../capture/screen-capture');
const aiRouter  = require('../ai/ai-router');
const vsig      = require('../utils/visual-signature');
const contador  = require('../utils/visao-contador');
const { falar } = require('../tts/falar');

const TICK_MIN_MS = 10_000, TICK_MAX_MS = 15_000;
const LARGURA = 960;

/* "Você é Du-Du" (sem "o"): não puxa o universo-dudu.txt inteiro (prompt-builder.withUniverse) em cada print de jogo */
const SISTEMA_BASE = 'Você é Du-Du, um mascote amigo e brincalhão que assiste o jogador jogar. ';
const REGRAS_FALA = 'Se comentar: português do Brasil, no máximo 160 caracteres, uma ou duas frases curtas, sem listas, sem emojis e sem markdown; ' +
  'use só o que dá para ver na imagem, sem inventar nomes ou números. Se não houver nada que valha uma fala, responda exatamente: NADA.';

const PERFIS = {
  generico: {
    periodico: true, minGapS: 60, limiarCena: 14, maxFalas: 12, gapFalaMin: 3, chance: [70, 100],
    prompt: (c) => SISTEMA_BASE + 'O jogo é ' + c.jogo + '. Olhe o print da tela. ' +
      'Só comente algo que valha a pena: vitória ou derrota, tela de resultado/placar, chefe, conquista, momento épico ou uma morte engraçada. ' +
      'Jogo normal sem nada especial, menu, carregamento, inventário ou tela parada: responda exatamente NADA. ' + REGRAS_FALA
  },
  rocket: {
    periodico: true, minGapS: 45, limiarCena: 12,
    // valores do config antigo do rocket-module (games.rocketLeague): on, gap (min), maxFalas, chance
    cfg: () => Object.assign({ on: true, gap: 4, maxFalas: 8, chance: [60, 100] }, config.get('games.rocketLeague', {}) || {}),
    prompt: (c) => SISTEMA_BASE + 'O jogo é Rocket League. Olhe o print da tela. ' +
      (c.forca ? 'Comente o que estiver visível (placar, resultado, estatísticas, replay ou menu). '
               : 'Só comente se a tela mostrar: fim de partida/placar, prorrogação, gol marcado ou sofrido em replay, ou resultado de uma série. Jogo normal, menu comum, carregando ou tela preta: responda exatamente NADA. ') +
      REGRAS_FALA
  },
  'lol-cartas': {
    periodico: false, origem: 'lol-cartas', nada: /^SEM_CARTAS\b/i, maxTokens: 200,
    prompt: (c) => 'Você é Du-Du, um mascote brincalhão que acompanha uma partida de League of Legends no modo ARAM Mayhem. ' +
      'Na imagem aparecem as cartas do Mayhem para escolher: augments ou, se for uma Bigorna de Atributos, 3 opções de atributo. Leia só o texto das cartas que estiver visível, escolha a que você pegaria para ' + (c.campeao || 'o seu campeão') +
      ' e explique em uma ou duas frases curtas, divertidas, em português do Brasil, sem listas e sem markdown. ' +
      'Não invente nomes de cartas que não estejam escritos na imagem. Se não houver cartas na imagem, responda exatamente: SEM_CARTAS.'
  },
  lol: { periodico: false }
};

let _unsub = null;
let _timer = null;
let _busy = false;
let _s = null;   // sessão do olheiro

function _perfilDe(id) { return PERFIS[id] ? id : 'generico'; }
const _teste = () => { try { return coach.modoTeste(); } catch (_) { return false; } };   // "modo teste" (modo 100%)

function _sorte(ch) {
  const a = Math.min(ch[0], ch[1]), b = Math.max(ch[0], ch[1]);
  return Math.round(a + Math.random() * (b - a));
}

function _pausado() {
  const ate = +state.get('pausa.jogoAte', 0) || 0;   // F3: "Pausar por 1 hora" no tray
  return ate > Date.now();
}

/* ---- Memória de partida (C8) ---- */

async function _lembranca(s) {
  try {
    const ml = require('../ai/ml-brain');
    if (ml.isEnabled() && ml.isReady()) {
      const m = await ml.recallMemories(s.name, 'última sessão de ' + s.name, 1);   // já filtra (intervalo, derrotas, esquecidas)
      return m && m[0] && m[0].resumo ? String(m[0].texto || m[0].resumo).slice(0, 320) : '';
    }
  } catch (_) {}
  // sem ML: a última sessão guardada, com as mesmas regras (não repetir tão cedo, derrota raramente, esquecida nunca)
  try {
    const ml = require('../ai/ml-brain');
    const u = Object.assign({}, state.get('games.ultimaSessao', {}) || {});
    const r = u[s.id];
    if (!r || !ml.lembrancaCitavel(r)) return '';
    u[s.id] = Object.assign({}, r, { ofT: Date.now() });
    state.set('games.ultimaSessao', u);
    return String(ml.lembrancaTexto(r)).slice(0, 320);
  } catch (_) { return ''; }
}

function _guardaResumo(s) {
  if (!s || s.id === 'lol') return;   // LoL: o lol-module já guarda o placar da partida
  const min = Math.round((Date.now() - s.inicio) / 60000);
  if (min < 3 && !s.falas.length) return;
  const resumo = ('Na última sessão de ' + s.name + ' (' + min + ' min)' +
    (s.falas.length ? ', eu comentei: ' + s.falas.slice(-2).join(' / ') : ', não teve nada marcante') + '.').slice(0, 300);
  const u = Object.assign({}, state.get('games.ultimaSessao', {}) || {});
  u[s.id] = { t: Date.now(), resumo };
  try { state.set('games.ultimaSessao', u); } catch (_) {}
  try { require('../ai/ml-brain').rememberEvent(s.name, 'sessao', resumo).catch(() => {}); } catch (_) {}
  if (s.perfil === 'generico' && (s.falas.length || min >= 10)) { try { require('./perfil-jogo').lembrar(s.id, resumo); } catch (_) {} }
}

/* ---- Captura + IA ---- */

/** O processo em foco é o do jogo da sessão? */
function _ehOJogo(fg, s) {
  if (!fg) return false;
  if (s.pid && fg.pid) return fg.pid === s.pid;
  const alvo = String(s.processName || (detector.current() || {}).processName || '').toLowerCase();
  return !!alvo && String(fg.processName || '').toLowerCase() === alvo;
}

/**
 * Tira o print e pede a leitura à IA.
 * @param {string} perfilId
 * @param {{ forca?: boolean, ctx?: object, chk?: object, shot?: { b64: string } }} [opts]
 *   chk/shot: o tick já filtrou a janela e tirou o print local — reaproveita (um print só)
 * @returns {Promise<string>} '' se não há nada a dizer
 */
async function analisar(perfilId, opts = {}) {
  const P = PERFIS[_perfilDe(perfilId)];
  const forca = !!opts.forca;
  try {
    const chk = opts.chk || await windowDetect.podeCapturar({ timeoutMs: 5000 });
    if (!chk.ok) return forca ? 'Não tirei o print: não consegui confirmar que a janela em foco é segura.' : '';
    if (!forca) {
      const lim = contador.podeJogo(_s && _s.key);
      if (!lim.ok) return '';
    } else if (!contador.podeHoje().ok) {
      return 'Já usei o teto diário de prints. Dá para aumentar em ai.visao.tetoDiario.';
    }
    const shot = opts.shot || await capture.captureScreen({ width: LARGURA, quality: 70, janela: chk.fg });
    const b64 = shot && shot.b64;
    if (!b64) return forca ? 'Não consegui tirar o print da tela.' : '';
    const sig = vsig.signature(b64);
    if (vsig.ehTelaPreta(sig)) {
      const g = detector.current();
      overlay.avisaTelaCheiaExclusiva((g && g.id) || perfilId, g && g.name, 'tela-preta');
      return forca ? 'O print saiu preto: o jogo deve estar em tela cheia exclusiva. Use "janela sem borda".' : '';
    }
    const ctx = Object.assign({ forca, jogo: (_s && _s.name) || 'o jogo' }, opts.ctx || {});
    let sys = (perfilId === 'generico' && _s && _s.perfilJogo)
      ? SISTEMA_BASE + require('./perfil-jogo').promptOlheiro(_s.perfilJogo) + REGRAS_FALA   // perfil pesquisado do jogo
      : P.prompt(ctx);
    if (_teste() && P.periodico) sys += ' MODO TESTE: comente o que estiver acontecendo na tela agora, mesmo que seja comum; só responda NADA em menu, carregamento ou tela parada.';
    if (_s && _s.falas.length) sys += ' Não repita o que você já disse: ' + _s.falas.slice(-3).join(' | ') + '.';
    if (_s && _s.lembranca) {   // oferecida uma vez só por sessão (antes ia em todo print e o Du-Du repetia a mesma lembrança)
      sys += ' Lembrança da sessão anterior (use só se combinar, como callback): ' + _s.lembranca;
      _s.lembranca = '';
    }
    const r = String(await aiRouter.callVisionLight(sys, 'Print do jogo agora.', b64,
      { maxTokens: P.maxTokens || 120, origem: P.origem || 'jogo' }) || '').replace(/\s+/g, ' ').trim();
    if (_s) { _s.ultEnvio = Date.now(); _s.ultSig = sig; }
    if (!r || /^NADA\b/i.test(r) || (P.nada && P.nada.test(r))) {
      return forca && perfilId === 'lol-cartas' ? 'Não achei cartas do Mayhem na tela agora.' : '';
    }
    return r.slice(0, 240);
  } catch (_) {
    return forca ? 'Não consegui analisar a tela agora.' : '';
  }
}

async function _tick() {
  if (_busy || !_s) return;
  const P = PERFIS[_s.perfil];
  if (!P.periodico || _s.mudo || _pausado()) return;
  if (P.cfg && P.cfg().on === false) return;
  if (!detector.isFocused()) return;              // alt-tab: pausa (C2)
  // jogos com dados diretos (sem print): Rocket League pela Stats API, Balatro pelo save
  if (_s.id === 'rocket') { try { if (require('./rocket-module').apiAtiva()) return; } catch (_) {} }
  if (_s.id === 'balatro') { try { if (require('./balatro-module').ativo()) return; } catch (_) {} }
  _busy = true;
  try {
    const agora = Date.now();
    const cfg = P.cfg ? P.cfg() : P;
    const teste = _teste(), rit = (_s.perfilJogo && _s.perfilJogo.ritmo) || null;
    if (!teste && _s.nFalas >= (cfg.maxFalas || P.maxFalas || 10)) return;   // já falou o bastante nesta sessão

    const chk = await windowDetect.podeCapturar({ timeoutMs: 5000 });
    if (!chk.ok || !_ehOJogo(chk.fg, _s)) return;
    if (chk.fg.exclusive) overlay.avisaTelaCheiaExclusiva(_s.id, _s.name, 'exclusiva');   // C6 (uma vez por jogo)

    // print LOCAL + assinatura: decide sem gastar tokens (e detecta a tela preta mesmo sem poder falar)
    const shot = await capture.captureScreen({ width: LARGURA, quality: 70, janela: chk.fg });
    const sig = vsig.signature(shot && shot.b64);
    if (!sig) return;
    if (vsig.ehTelaPreta(sig)) {
      if (++_s.pretas >= 2) overlay.avisaTelaCheiaExclusiva(_s.id, _s.name, 'tela-preta');
      return;
    }
    _s.pretas = 0;

    // regras de fala e de custo
    // modo teste: sem intervalo entre falas, print a cada ~20 s, sorteio 100%; perfil do jogo: ritmo pesquisado
    const gapFala = teste ? 0 : ((rit && rit.falarMin) || cfg.gap || P.gapFalaMin || 3);
    const gapEnvio = teste ? 20 : ((rit && rit.olharS) || P.minGapS);
    if (agora - _s.ultFala < gapFala * 60000) return;
    if (agora - _s.ultEnvio < gapEnvio * 1000) return;
    if (_s.ultSig && vsig.diff(sig, _s.ultSig) < (teste ? Math.min(P.limiarCena, 8) : P.limiarCena)) return;   // cena quase igual à última enviada
    if (!contador.podeJogo(_s.key).ok) return;
    if (!teste && Math.random() * 100 >= _s.chance) { _s.ultSig = sig; _s.ultEnvio = agora; return; }   // sorteio da sessão

    const r = await analisar(_s.perfil, { chk: { ok: true, fg: chk.fg }, shot });
    if (!_s || !r) return;
    _s.nFalas++; _s.ultFala = Date.now();
    _s.falas.push(r.slice(0, 80)); if (_s.falas.length > 3) _s.falas.shift();
    falar(r, 'animado');
  } catch (_) {
  } finally {
    _busy = false;
  }
}

function _agenda() {
  if (_timer) clearTimeout(_timer);
  _timer = null;
  if (!_s) return;
  _timer = setTimeout(() => { _tick().finally(_agenda); }, TICK_MIN_MS + Math.random() * (TICK_MAX_MS - TICK_MIN_MS));
}

function _onSession(sess) {
  if (_s && (!sess || sess.id !== _s.id)) {
    _guardaResumo(_s);
    contador.fimSessao(_s.key);
    _s = null;
  }
  if (_timer) { clearTimeout(_timer); _timer = null; }
  if (!sess) return;
  if (!_s) {
    const perfil = _perfilDe(sess.id);
    const P = PERFIS[perfil];
    const cfg = P.cfg ? P.cfg() : P;
    _s = {
      id: sess.id, name: sess.name, perfil, key: sess.id + ':' + (sess.since || Date.now()),
      processName: sess.processName || '', pid: sess.pid || 0, inicio: Date.now(),
      falas: [], nFalas: 0, ultFala: 0, ultEnvio: 0, ultSig: null, pretas: 0, mudo: false,
      chance: _sorte(cfg.chance || [100, 100]), lembranca: ''
    };
    contador.iniciaSessao(_s.key);
    const s = _s;
    _lembranca(s).then((l) => { if (_s === s) s.lembranca = l; }).catch(() => {});
    if (perfil === 'generico') {   // perfil do jogo: do disco ou pesquisado agora (1ª vez), em segundo plano
      require('./perfil-jogo').garantir({ id: sess.id, name: sess.name, processName: sess.processName })
        .then((p) => {
          if (!p || _s !== s) return;
          s.perfilJogo = p;
          if (p._novo) falar('Dei uma pesquisada sobre ' + p.nome + ': agora sei o que vale comentar.', 'animado');
        }).catch(() => {});
    }
  }
  _agenda();
}

function start() {
  if (_unsub) return;
  _unsub = coach.onSession(_onSession);
  _onSession(coach.session());
}

function stop() {
  if (_unsub) { _unsub(); _unsub = null; }
  _onSession(null);
}

function setMudo(v) { if (_s) _s.mudo = !!v; }

function status() {
  return { iniciado: !!_unsub, ativa: !!_s, jogo: _s && _s.name, perfil: _s && _s.perfil, mudo: !!(_s && _s.mudo), falas: _s ? _s.nFalas : 0, prints: contador.resumo() };
}

function iniciado() { return !!_unsub; }

module.exports = { start, stop, iniciado, analisar, setMudo, status, PERFIS, _tick };
