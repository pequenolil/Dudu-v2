'use strict';
/**
 * @module perfil-jogo
 * @description Perfil automático por jogo: na 1ª vez que um jogo SEM módulo próprio é acompanhado, o Du-Du
 * pesquisa o jogo (Google, pelo Gemini) e guarda um perfil em userData/jogos/<jogo>.json — o que vale
 * comentar, o que ignorar, como reconhecer na tela, termos, dicas confirmadas, política de spoiler e ritmo.
 * O olheiro usa o perfil no lugar do pedido genérico. No fim de cada sessão o resumo entra na memória do
 * perfil (callbacks nas próximas sessões).
 *
 * É DADO, não código: nada gerado pela IA é executado.
 *
 * Público:
 *   garantir(sess, { forcar })  -> Promise<perfil|null>   lê do disco ou gera (uma vez; falha: tenta de novo em 6 h)
 *   ler(id), listar(), apagar(id), lembrar(id, fato)
 *   promptOlheiro(perfil)       -> texto para o pedido do olheiro
 *   handleCommand(textoNormalizado) -> { msg, humor } | null
 */
const fs   = require('fs');
const path = require('path');

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'jogo';
const dir  = () => path.join(require('electron').app.getPath('userData'), 'jogos');
const _arq = (id) => path.join(dir(), slug(id) + '.json');

const _gerando = new Map();   // slug -> Promise
const _falhou  = new Map();   // slug -> quando falhou
const SEIS_H = 6 * 3600_000;

/* ---- Disco ---- */

function ler(id) {
  try { return JSON.parse(fs.readFileSync(_arq(id), 'utf8')); } catch (_) { return null; }
}
function salvar(p) {
  try {
    fs.mkdirSync(dir(), { recursive: true });
    const f = _arq(p.id);
    fs.writeFileSync(f + '.tmp', JSON.stringify(p, null, 1), 'utf8');
    fs.renameSync(f + '.tmp', f);
    return true;
  } catch (e) { console.warn('[perfil] salvar:', e && e.message); return false; }
}
function listar() {
  try {
    return fs.readdirSync(dir()).filter((f) => f.endsWith('.json'))
      .map((f) => { try { return JSON.parse(fs.readFileSync(path.join(dir(), f), 'utf8')); } catch (_) { return null; } })
      .filter(Boolean).sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
  } catch (_) { return []; }
}
function apagar(id) { try { fs.unlinkSync(_arq(id)); return true; } catch (_) { return false; } }

/** Acha um perfil salvo pelo nome dito ("elden ring", "balatro"). */
function achar(nome) {
  const q = norm(nome).replace(/[^a-z0-9 ]/g, ''); if (q.length < 2) return null;
  const L = listar();
  return L.find((p) => norm(p.nome).replace(/[^a-z0-9 ]/g, '') === q || slug(p.id) === slug(q))
    || L.find((p) => norm(p.nome).includes(q) && q.length >= 4) || null;
}

/** Guarda um fato na memória do perfil (máx. 20, os mais recentes). */
function lembrar(id, fato) {
  const p = ler(id); if (!p || !fato) return false;
  p.memoria = (Array.isArray(p.memoria) ? p.memoria : []).concat({ t: Date.now(), fato: String(fato).slice(0, 240) }).slice(-20);
  return salvar(p);
}

/* ---- Geração (pesquisa + IA) ---- */

const SYS = 'Você monta o PERFIL de um videogame para o Du-Du, um mascote que assiste a pessoa jogar olhando prints da tela de tempos em tempos. '
  + 'Pesquise o jogo e responda SOMENTE um objeto JSON (sem markdown, sem texto antes ou depois), em português do Brasil, com estas chaves: '
  + '"reconhecido" (true se achou o jogo), "nome" (nome oficial), "genero" (curto), "resumo" (até 300 caracteres: do que se trata e como se joga), '
  + '"comentar" (lista de até 8 situações VISÍVEIS NA TELA que valem um comentário de amigo, típicas desse jogo), '
  + '"ignorar" (lista de até 6 telas/situações em que é melhor ficar quieto), '
  + '"pistasTela" (lista de até 6 pistas visuais para reconhecer essas situações: textos, barras, ícones, telas típicas), '
  + '"termos" (lista de até 10 termos do jogo, como aparecem em português quando houver tradução oficial), '
  + '"dicas" (lista de até 6 dicas gerais e corretas, sem spoiler de história), '
  + '"spoiler" ("evitar" se o jogo tem história ou segredos; "livre" se não), '
  + '"ritmo" ({"olharS": segundos entre olhadas, de 20 a 180; "falarMin": minutos entre falas, de 1 a 6} — jogos de ação rápida pedem menos falas; jogos por turnos permitem mais). '
  + 'Use só o que a pesquisa confirmar. Se não achar o jogo, responda {"reconhecido": false}.';

const _lista = (x, max, len) => (Array.isArray(x) ? x : []).map((s) => String(s || '').replace(/\s+/g, ' ').trim()).filter(Boolean).map((s) => s.slice(0, len || 140)).slice(0, max);
const _entre = (n, a, b, d) => { n = +n; return Number.isFinite(n) ? Math.max(a, Math.min(b, Math.round(n))) : d; };

function _json(txt) {
  const s = String(txt || ''), i = s.indexOf('{'), j = s.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(s.slice(i, j + 1)); } catch (_) { return null; }
}

/**
 * Pesquisa o jogo e monta o perfil (não salva).
 * @param {{ id: string, name: string, processName?: string }} sess
 */
async function gerar(sess) {
  const pergunta = 'Videogame: "' + sess.name + '"' + (sess.processName ? ' (o executável no PC se chama ' + sess.processName + ')' : '')
    + '. Monte o perfil pedido, com base em fontes atuais (wiki do jogo, Steam, guias).';
  const r = await require('../ai/gemini-client').buscar(SYS, pergunta, { maxTokens: 1500 });
  const j = _json(r.texto);
  if (!j) throw Object.assign(new Error('a resposta da pesquisa não veio no formato esperado'), { user: true });
  if (j.reconhecido === false) throw Object.assign(new Error('a pesquisa não achou esse jogo'), { user: true });
  if (!r.buscou) throw Object.assign(new Error('a IA respondeu sem pesquisar'), { user: true });
  const agora = Date.now(), rit = j.ritmo || {};
  return {
    versao: 1, id: sess.id, nome: String(j.nome || sess.name).slice(0, 80), processo: sess.processName || '',
    genero: String(j.genero || '').slice(0, 60), resumo: String(j.resumo || '').replace(/\s+/g, ' ').slice(0, 320),
    comentar: _lista(j.comentar, 8), ignorar: _lista(j.ignorar, 6), pistasTela: _lista(j.pistasTela, 6),
    termos: _lista(j.termos, 10, 40), dicas: _lista(j.dicas, 6, 200),
    spoiler: j.spoiler === 'livre' ? 'livre' : 'evitar',
    ritmo: { olharS: _entre(rit.olharS, 20, 180, 60), falarMin: _entre(rit.falarMin, 1, 6, 3) },
    fontes: (r.fontes || []).slice(0, 6), criado: agora, atualizado: agora, memoria: []
  };
}

/**
 * Perfil do jogo: do disco ou gerado agora (uma geração por vez por jogo).
 * @param {{ id: string, name: string, processName?: string }} sess
 * @param {{ forcar?: boolean }} [opts]  forcar: pesquisa de novo mesmo com perfil salvo (mantém a memória)
 * @returns {Promise<object|null>} perfil (com _novo = true quando acabou de ser criado) ou null
 */
function garantir(sess, opts = {}) {
  if (!sess || !sess.id || !sess.name) return Promise.resolve(null);
  const k = slug(sess.id);
  if (!opts.forcar) { const p = ler(sess.id); if (p) return Promise.resolve(p); }
  if (_gerando.has(k)) return _gerando.get(k);
  if (!opts.forcar && _falhou.has(k) && Date.now() - _falhou.get(k) < SEIS_H) return Promise.resolve(null);
  const pr = (async () => {
    try {
      const novo = await gerar(sess);
      const ant = ler(sess.id);
      if (ant) { novo.memoria = Array.isArray(ant.memoria) ? ant.memoria : []; novo.criado = ant.criado || novo.criado; }
      if (!salvar(novo)) return null;
      _falhou.delete(k);
      console.log('[perfil] ' + (ant ? 'atualizado' : 'criado') + ': ' + novo.nome + ' (' + novo.genero + ') fontes: ' + novo.fontes.join(', '));
      return Object.assign({ _novo: !ant }, novo);
    } catch (e) {
      _falhou.set(k, Date.now());
      console.warn('[perfil] não consegui montar o perfil de ' + sess.name + ': ' + (e && e.message));
      if (opts.forcar) throw e;
      return null;
    } finally { _gerando.delete(k); }
  })();
  _gerando.set(k, pr);
  return pr;
}

/* ---- Pedido do olheiro ---- */

function _sorteia(arr, n) { return arr.slice().sort(() => Math.random() - 0.5).slice(0, n); }

/** Instruções específicas do jogo para o pedido do olheiro (vai entre o "Você é Du-Du…" e as regras de fala). */
function promptOlheiro(p) {
  if (!p) return '';
  let t = 'O jogo é ' + p.nome + (p.genero ? ' (' + p.genero + ')' : '') + '. ';
  if (p.resumo) t += 'Sobre o jogo: ' + p.resumo + ' ';
  t += 'Olhe o print da tela. ';
  if (p.comentar && p.comentar.length) t += 'Vale comentar: ' + p.comentar.join('; ') + '. ';
  if (p.ignorar && p.ignorar.length) t += 'Fique quieto (responda NADA) em: ' + p.ignorar.join('; ') + '. ';
  if (p.pistasTela && p.pistasTela.length) t += 'Como reconhecer na tela: ' + p.pistasTela.join('; ') + '. ';
  if (p.termos && p.termos.length) t += 'Use os termos do jogo quando couber: ' + p.termos.join(', ') + '. ';
  if (p.dicas && p.dicas.length) t += 'Dicas confirmadas que você pode citar se combinarem com a cena: ' + _sorteia(p.dicas, 3).join(' | ') + '. ';
  if (p.spoiler !== 'livre') t += 'Não dê spoiler de história, chefes, áreas ou segredos que ainda não apareceram na tela. ';
  const mem = (p.memoria || []).slice(-3).map((m) => m.fato);
  if (mem.length) t += 'Do que já aconteceu em sessões anteriores (use só se combinar, como callback): ' + mem.join(' | ') + '. ';
  return t;
}

/* ---- Comandos ---- */

function _jogoAtual() {
  try { const g = require('./game-detector').current(); return g ? { id: g.id, name: g.name, processName: g.processName } : null; } catch (_) { return null; }
}
function _alvo(nome) {
  const p = achar(nome); if (p) return { perfil: p, sess: { id: p.id, name: p.nome, processName: p.processo } };
  const g = _jogoAtual(), q = norm(nome);
  if (g && (norm(g.name).includes(q) || q.includes(norm(g.name)) || slug(g.id) === slug(q))) return { perfil: ler(g.id), sess: g };
  return null;
}
function _falarDepois(msg, humor) { try { require('../tts/falar').falar(msg, humor || 'ok', { forcar: true, prioridade: 'resposta' }); } catch (_) {} }

/**
 * @param {string} t texto já normalizado (minúsculas, sem acento, sem pontuação final)
 * @returns {{ msg: string, humor: string }|null}
 */
function handleCommand(t) {
  let m;
  if (/^(?:perfis de jogos?|perfis dos jogos|jogos que voce (?:conhece|pesquisou|aprendeu)|que jogos voce conhece)$/.test(t)) {
    const L = listar();
    return { msg: L.length ? 'Jogos que eu já pesquisei: ' + L.map((p) => p.nome + ((p.memoria || []).length ? ' (' + p.memoria.length + ' lembranças)' : '')).join(', ') + '. Para ver um: “o que você sabe sobre ' + L[0].nome + '”.' : 'Ainda não pesquisei nenhum jogo. Eu pesquiso sozinho na primeira vez que acompanho um jogo novo.', humor: 'ok' };
  }
  if ((m = t.match(/^(?:o que (?:voce )?sabe (?:sobre|do|da|de)|perfil (?:do|da|de))(?: o| a)? (.{2,50})$/))) {
    const a = _alvo(m[1]); if (!a) return null;   // não é um jogo conhecido: deixa para o chat
    const p = a.perfil;
    if (!p) return { msg: 'Ainda não pesquisei sobre ' + a.sess.name + '. Diga “atualizar perfil do ' + a.sess.name + '” e eu pesquiso agora.', humor: 'ok' };
    return { msg: p.nome + (p.genero ? ' (' + p.genero + ')' : '') + ': ' + p.resumo + (p.comentar.length ? ' Eu comento: ' + p.comentar.slice(0, 4).join('; ') + '.' : '') + ((p.memoria || []).length ? ' Lembranças guardadas: ' + p.memoria.length + '.' : '') + (p.fontes.length ? ' (fontes: ' + p.fontes.slice(0, 3).join(', ') + ')' : ''), humor: 'ok' };
  }
  if ((m = t.match(/^(?:atualizar|atualiza|atualize|refazer|refaz|refaca|pesquisar|pesquisa|pesquise)(?: de novo)?(?: o)? perfil (?:do|da|de)(?: o| a)? (.{2,50})$/))) {
    const a = _alvo(m[1]);
    if (!a) return { msg: 'Não achei esse jogo. Abra o jogo e diga de novo (ou use o nome como eu conheço: “perfis de jogos”).', humor: 'confuso' };
    garantir(a.sess, { forcar: true })
      .then((p) => _falarDepois(p ? 'Pronto, pesquisei ' + p.nome + ' de novo.' : 'Não consegui pesquisar ' + a.sess.name + ' agora.', p ? 'feliz' : 'confuso'))
      .catch((e) => _falarDepois('Não consegui pesquisar ' + a.sess.name + ': ' + String((e && e.message) || e).slice(0, 80) + '.', 'confuso'));
    return { msg: 'Pesquisando ' + a.sess.name + '… te aviso quando terminar.', humor: 'pensando' };
  }
  if ((m = t.match(/^(?:esquecer|esquece|esqueca|apagar|apaga|apague)(?: o)? perfil (?:do|da|de)(?: o| a)? (.{2,50})$/))) {
    const p = achar(m[1]); if (!p) return { msg: 'Não tenho perfil desse jogo.', humor: 'ok' };
    apagar(p.id);
    return { msg: 'Apaguei o perfil de ' + p.nome + ' (e as lembranças dele). Na próxima vez que você jogar, eu pesquiso de novo.', humor: 'ok' };
  }
  return null;
}

module.exports = { garantir, gerar, ler, listar, apagar, achar, lembrar, promptOlheiro, handleCommand, slug };
