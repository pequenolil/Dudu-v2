'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module fila-fala
 * @description Fila ÚNICA de falas do Du-Du (balão + voz), com prioridade. Uma fala por vez, nunca por cima.
 *
 * Antes, a barra, o chat do companheiro, os comentários de jogo e a voz do Windows tocavam cada um por
 * conta própria e se atropelavam; e o balão aparecia segundos antes da voz (enquanto o áudio era gerado).
 *
 * Prioridades (menor = mais importante):
 *   resposta   (0) o que você pediu (barra, chat, comando de voz): passa na frente e CORTA um comentário em andamento
 *   alerta     (1) lance que perde o sentido rápido (seu gol, sua morte, cartas/bigorna, pergunta "posso acompanhar?")
 *   comentario (2) comentários de jogo, olheiro, "veja comigo"
 *   ambiente   (3) avisos gerais e dicas sem pressa
 * Cada prioridade tem validade: um alerta que esperou demais é descartado (não fala "gol!" 30 s depois).
 *
 * Tempo de resposta:
 *   - o áudio começa a ser gerado assim que a fala entra na fila (as 2 próximas da fila são pré-geradas);
 *   - falas longas são divididas em frases: a 1ª toca enquanto as outras ainda são geradas;
 *   - o balão aparece junto com a voz; se o áudio demorar mais que ~1 s, o balão aparece antes (o texto não espera).
 *
 * Público:
 *   falar(texto, { prioridade, humor, balao, say, ms, origem }) -> Promise<{ falou, motivo? }>
 *   terminou(id)   — a barra avisa que aquele trecho acabou de tocar ('tts:fim')
 *   parar()        — corta tudo (fala atual e fila)
 *   estado()       — diagnóstico
 */

const PRIO = { resposta: 0, alerta: 1, comentario: 2, ambiente: 3 };
const VALIDADE_MS = { 0: 60_000, 1: 12_000, 2: 30_000, 3: 90_000 };
const MAX_FILA = 6;
const BALAO_ANTES_MS = 1000;   // áudio atrasou mais que isso: mostra o balão já
const PAUSA_ENTRE_MS = 250;

let _seq = 0;
let _fila = [];          // itens esperando
let _atual = null;       // item tocando
let _esperaFim = null;   // { id, resolve, timer }
let _deps = null;        // injetável nos testes
let _ultFim = 0;         // quando a última fala terminou (respiro curto entre falas seguidas)

function _d() {
  if (_deps) return _deps;
  return {
    tts: require('./tts-manager'),
    config: require('../config-store'),
    janela: () => { try { return require('../windows').getCommand(); } catch (_) { return null; } },
    balao: (texto, humor, ms) => { try { require('../features/companion').say(texto, humor || 'animado', false, ms); } catch (_e) { _avisaErro('fila-fala:48', _e); } },
    gratis: (texto) => { try { return require('./voz-gratis').falar(texto); } catch (_) { return Promise.resolve(); } }
  };
}
function _set(deps) { _deps = deps; }   // testes

/* ---- Texto ---- */

/** ~14 caracteres por segundo de fala + folga. */
const _duracaoMs = (t) => Math.min(40_000, 1500 + String(t || '').length * 72);

/** Divide em frases: a 1ª parte curta sai rápido; o resto vem em seguida. Texto curto fica inteiro. */
function _partes(texto) {
  const t = String(texto || '').replace(/\s+/g, ' ').trim();
  if (t.length <= 90) return [t];
  const frases = t.match(/[^.!?…]+[.!?…]+["”')\]]*|[^.!?…]+$/g) || [t];
  const out = []; let cur = '';
  for (const f of frases.map((x) => x.trim()).filter(Boolean)) {
    const lim = out.length === 0 ? 90 : 260;   // 1ª parte = a 1ª frase (curta): a voz começa enquanto o resto é gerado
    if (cur && (cur + ' ' + f).length > lim) { out.push(cur); cur = f; } else cur = cur ? cur + ' ' + f : f;
  }
  if (cur) out.push(cur);
  return out.length ? out : [t];
}

/* ---- Geração (com pré-geração das próximas) ---- */

function _gera(item) {
  if (item.audios) return;
  const { tts } = _d();
  item.audios = item.partes.map((p, i) => tts.speak(p, 'pt', i === 0 && item.prio === PRIO.resposta ? { timeoutMs: 8000 } : {}).then((r) => r || {}).catch(() => ({ falhou: true })));   // 1º pedaço da resposta: no máximo 8 s de silêncio
}
function _preGera() {
  if (_atual) _gera(_atual);
  _fila.slice(0, 2).forEach(_gera);
}

/* ---- Fila ---- */

function _ordena() { _fila.sort((a, b) => a.prio - b.prio || a.seq - b.seq); }
function _expirou(item) { return Date.now() - item.criado > VALIDADE_MS[item.prio]; }
function _balaoNoMudo() { try { return require('../config-store').get('dudu.mudoBalao', true) !== false; } catch (e) { return true; /* esperado: fora do app */ } }
function _encerra(item, r) { if (item && !item.fim) { item.fim = true; try { item.resolve(r); } catch (_) { /* esperado: a promessa já tinha sido resolvida */ } } }

/**
 * Põe uma fala na fila.
 * @param {string} texto
 * @param {{ prioridade?: 'resposta'|'alerta'|'comentario'|'ambiente', humor?: string, balao?: boolean,
 *           say?: Function, ms?: number, origem?: string }} [opts]
 * @returns {Promise<{ falou: boolean, motivo?: string }>}
 */
function falar(texto, opts = {}) {
  const t = String(texto || '').trim();
  if (!t) return Promise.resolve({ falou: false, motivo: 'vazio' });
  const prio = PRIO[opts.prioridade] != null ? PRIO[opts.prioridade] : PRIO.comentario;
  /* mudo (botão da barra / "cala a boca"): sem voz. 28/12 (pedido do Lucas: "se ele estiver mutado, faça com que ele
   * apareça com um balão de fala na tela, sempre que for falar"): tudo que ele ia falar sai num balão. Para voltar ao
   * jeito antigo (comentário automático some no mudo), config dudu.mudoBalao = false. */
  let mudo = false; try { mudo = require('../features/mudo').get(); } catch (_e) { _avisaErro('fila-fala:106', _e); }
  if (mudo && prio !== PRIO.resposta && !_balaoNoMudo()) return Promise.resolve({ falou: false, motivo: 'mudo' });
  /* desenhando concentrado (programa de desenho em tela cheia/maximizado): comentário automático espera; o que você
   * pediu, alertas/lembretes e os comentários do próprio desenho continuam */
  if (prio >= PRIO.comentario && opts.origem !== 'desenho') {
    let q = false; try { q = require('../features/modo-desenho').concentrado(); } catch (_e) { _avisaErro('fila-fala:111', _e); }
    if (q) return Promise.resolve({ falou: false, motivo: 'desenhando' });
  }
  // a mesma frase já está na fila ou tocando: não repete
  const igual = (_atual && _atual.texto === t ? _atual : null) || _fila.find((x) => x.texto === t);
  if (igual) return igual.promessa;
  let resolve; const promessa = new Promise((r) => { resolve = r; });
  const item = { id: ++_seq, seq: _seq, texto: t, prio, humor: opts.humor || 'animado', balao: opts.balao !== false,
    say: opts.say, ms: opts.ms || 0, origem: opts.origem || '', criado: Date.now(), partes: _partes(t), resolve, promessa };
  _fila.push(item); _ordena();
  // fila cheia: sai o menos importante (e mais velho)
  while (_fila.length > MAX_FILA) { const fora = _fila.pop(); _encerra(fora, { falou: false, motivo: 'fila-cheia' }); }
  // o que você pediu corta um comentário automático em andamento
  if (prio === PRIO.resposta && _atual && _atual.prio > PRIO.resposta) _interrompe();
  _preGera();
  _bombeia();
  return promessa;
}

function _interrompe() {
  const w = _d().janela();
  try { if (w && !w.isDestroyed()) w.webContents.send('tts:parar'); } catch (_e) { _avisaErro('fila-fala:132', _e); }
  if (_esperaFim) { clearTimeout(_esperaFim.timer); const r = _esperaFim.resolve; _esperaFim = null; r('cortado'); }
  if (_atual) { _atual.cortado = true; }
}

/** A barra avisa que o trecho terminou de tocar. */
function terminou(id, erro) {
  if (_esperaFim && _esperaFim.id === id) { clearTimeout(_esperaFim.timer); const r = _esperaFim.resolve; _esperaFim = null; r(erro ? 'erro' : 'fim'); }
}

function _esperaTocar(id, durMs) {
  return new Promise((resolve) => {
    _esperaFim = { id, resolve, timer: setTimeout(() => { if (_esperaFim && _esperaFim.id === id) { _esperaFim = null; resolve('tempo'); } }, durMs * 2 + 5000) };
  });
}

let _bombeando = false;
async function _bombeia() {
  if (_bombeando || _atual) return;
  _bombeando = true;
  try {
    while (!_atual && _fila.length) {
      const item = _fila.shift();
      if (_expirou(item)) { _encerra(item, { falou: false, motivo: 'expirou' }); continue; }
      _atual = item; _preGera();   // já conta como "a atual" (frase repetida não entra de novo durante o respiro)
      // respiro entre falas seguidas; se a fila estava parada, começa na hora
      const falta = PAUSA_ENTRE_MS - (Date.now() - _ultFim);
      if (falta > 0) await new Promise((ok) => setTimeout(ok, falta));
      if (_expirou(item) || item.cortado) { _encerra(item, { falou: false, motivo: item.cortado ? 'cortado' : 'expirou' }); _atual = null; continue; }
      let r;
      try { r = await _toca(item); } catch (e) { r = { falou: false, motivo: 'erro' }; }
      _encerra(item, r);
      _atual = null; _ultFim = Date.now();
      _ordena(); _preGera();
    }
  } finally { _bombeando = false; }
}

async function _toca(item) {
  const d = _d();
  const dur = item.ms || _duracaoMs(item.texto);
  let balaoMostrado = false;
  const mostraBalao = () => {
    if (balaoMostrado || !item.balao) return; balaoMostrado = true;
    if (item.say) { try { item.say(item.texto, item.humor, false, Math.max(dur, 4000)); } catch (_e) { _avisaErro('fila-fala:176', _e); } }
    else d.balao(item.texto, item.humor, Math.max(dur, 4000));
  };
  // voz desligada: só o balão
  let mudo = false; try { mudo = require('../features/mudo').get(); } catch (_e) { _avisaErro('fila-fala:180', _e); }
  if (mudo && _balaoNoMudo() && !item.say) item.balao = true;   // no mudo o balão aparece mesmo quando a fala ia só pela voz
  if (d.config.get('tts.enabled', true) === false || mudo) { mostraBalao(); return { falou: true, motivo: mudo ? 'mudo' : 'sem-voz' }; }
  _gera(item);
  const tBalao = setTimeout(mostraBalao, BALAO_ANTES_MS);
  try {
    for (let i = 0; i < item.partes.length; i++) {
      if (item.cortado) return { falou: false, motivo: 'cortado' };
      const r = await item.audios[i];
      if (item.cortado) return { falou: false, motivo: 'cortado' };
      if (i === 0 && item.prio > PRIO.resposta && Date.now() - item.criado > VALIDADE_MS[item.prio] + 5000) return { falou: false, motivo: 'expirou' };   // o áudio demorou tanto que o lance já passou
      if (i === 0) { clearTimeout(tBalao); mostraBalao(); }
      if (!r.audio) {   // provedor pago falhou / sem provedor: voz do Windows (espera terminar)
        await d.gratis(item.partes.slice(i).join(' '));
        return { falou: true, motivo: 'voz-gratis' };
      }
      const w = d.janela();
      if (!w || w.isDestroyed()) return { falou: false, motivo: 'sem-janela' };
      const parteId = item.id + ':' + i;
      const fim = _esperaTocar(parteId, _duracaoMs(item.partes[i]));
      const volume = +d.config.get('tts.volume', 1.0) || 1.0;  // 0.0-1.0
      w.webContents.send('tts:play', { id: parteId, audio: r.audio, local: !!r.local, tom: r.tom || 1, volume });
      const como = await fim;
      if (como === 'cortado') return { falou: false, motivo: 'cortado' };
      /* o player não conseguiu tocar esse trecho (áudio corrompido, travou sem começar, bloqueado):
       * em vez de ficar mudo, o que falta sai na voz do Windows */
      if (como === 'erro') {
        await d.gratis(item.partes.slice(i).join(' '));
        return { falou: true, motivo: 'voz-gratis' };
      }
    }
    return { falou: true };
  } finally { clearTimeout(tBalao); }
}

function parar() {
  const fila = _fila; _fila = [];
  fila.forEach((x) => _encerra(x, { falou: false, motivo: 'parado' }));
  if (_atual) _interrompe();
}

function estado() {
  return { tocando: _atual ? { texto: _atual.texto.slice(0, 60), prio: _atual.prio } : null, fila: _fila.map((x) => ({ texto: x.texto.slice(0, 40), prio: x.prio })) };
}

module.exports = { falar, terminou, parar, estado, PRIO, _partes, _set };
