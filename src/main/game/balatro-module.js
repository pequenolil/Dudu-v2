'use strict';
/**
 * @module balatro-module
 * @description Balatro: o Du-Du lê a SUA RUN pelo arquivo de save (sem print) e comenta.
 *
 * O save fica em %APPDATA%\Balatro\<1|2|3>\save.jkr: deflate puro com uma tabela Lua ("return {...}").
 * O leitor abaixo só interpreta DADOS (texto, número, true/false/nil, tabelas) — nada é executado.
 * Só lê: o arquivo nunca é alterado.
 *
 * Reações (com a sessão do game-coach para o Balatro ou o modo 100%): Joker novo (e com o que combina),
 * Joker que saiu, próximo Boss Blind, Ante novo, run vencida e fim da run.
 * Comandos: "meus jokers", "analisa minha run" / "que joker combina com meu build", "qual mão eu jogo".
 *
 * Público: start(), stop(), ativo(), lerRun(), handleCommand(text), parseLua(texto), resumoRun(run)
 */
const fs   = require('fs');
const path = require('path');
const zlib = require('zlib');
const config = require('../config-store');

/* ---------------------------------------------------------------- */
/*  Leitor de tabela Lua (só dados)                                 */
/* ---------------------------------------------------------------- */

function parseLua(txt) {
  const s = String(txt || ''); let i = 0;
  const erro = (m) => { throw new Error('save do Balatro: ' + m + ' (posição ' + i + ')'); };
  const ws = () => { for (;;) { while (i < s.length && /\s/.test(s[i])) i++; if (s.startsWith('--', i)) { while (i < s.length && s[i] !== '\n') i++; } else break; } };
  function str() {
    const q = s[i++]; let out = '';
    while (i < s.length && s[i] !== q) {
      let c = s[i++];
      if (c === '\\') {
        const e = s[i++];
        if (e === 'n') c = '\n'; else if (e === 't') c = '\t'; else if (e === 'r') c = '\r'; else if (e === '\n') c = '\n';
        else if (/\d/.test(e)) { let d = e; while (d.length < 3 && /\d/.test(s[i])) d += s[i++]; c = String.fromCharCode(+d); }
        else c = e;   // \\ \" \'
      }
      out += c;
    }
    if (s[i] !== q) erro('texto sem fim');
    i++; return out;
  }
  function num() {
    const m = /^[-+]?(?:0x[0-9a-f]+|inf|nan|(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/i.exec(s.slice(i, i + 64));
    if (!m) erro('valor inesperado');
    i += m[0].length;
    const t = m[0].toLowerCase();
    if (/inf/.test(t)) return t[0] === '-' ? -Infinity : Infinity;
    if (/nan/.test(t)) return NaN;
    return /0x/.test(t) ? parseInt(t, 16) : parseFloat(t);
  }
  function val() {
    ws(); const c = s[i];
    if (c === '{') return tab();
    if (c === '"' || c === "'") return str();
    if (s.startsWith('true', i)) { i += 4; return true; }
    if (s.startsWith('false', i)) { i += 5; return false; }
    if (s.startsWith('nil', i)) { i += 3; return null; }
    return num();
  }
  function tab() {
    i++; const obj = {}; let pos = 1, soLista = true;
    for (;;) {
      ws(); if (s[i] === '}') { i++; break; }
      let k;
      if (s[i] === '[') { i++; k = val(); ws(); if (s[i] !== ']') erro('esperava ]'); i++; ws(); if (s[i] !== '=') erro('esperava ='); i++; }
      else {
        const m = /^[A-Za-z_][A-Za-z0-9_]*\s*=(?!=)/.exec(s.slice(i, i + 80));
        if (m) { k = m[0].replace(/\s*=$/, ''); i += m[0].length; } else k = pos++;
      }
      if (typeof k !== 'number') soLista = false;
      obj[k] = val();
      ws(); if (s[i] === ',' || s[i] === ';') i++;
    }
    if (soLista) { const ks = Object.keys(obj); if (ks.length && ks.every((x, n) => +x === n + 1)) return ks.map((x) => obj[x]); }
    return obj;
  }
  ws(); if (s.startsWith('return', i)) i += 6;
  return val();
}

/* ---------------------------------------------------------------- */
/*  Save -> run                                                     */
/* ---------------------------------------------------------------- */

function _pastaBalatro() { try { return path.join(require('electron').app.getPath('appData'), 'Balatro'); } catch (_) { return null; } }

/** O save.jkr mais recente (perfis 1, 2 e 3). */
function arquivoSave() {
  const raiz = config.get('games.balatro.pasta', '') || _pastaBalatro(); if (!raiz) return null;
  let melhor = null;
  for (const p of ['1', '2', '3']) {
    const f = path.join(raiz, p, 'save.jkr');
    try { const st = fs.statSync(f); if (!melhor || st.mtimeMs > melhor.mtime) melhor = { arquivo: f, mtime: st.mtimeMs }; } catch (_) {}
  }
  return melhor;
}

const _lista = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []);
const _nomeBlind = (k) => String(k || '').replace(/^bl_/, '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const _nomeCarta = (c) => (c && c.ability && c.ability.name) || (c && c.save_fields && String(c.save_fields.center || '').replace(/^j_/, '').replace(/_/g, ' ')) || '?';

/** Lê o save e devolve um resumo da run (ou null). */
function lerRun(arquivo) {
  const a = arquivo || (arquivoSave() || {}).arquivo; if (!a) return null;
  let raw; try { raw = fs.readFileSync(a); } catch (_) { return null; }
  let txt; try { txt = zlib.inflateRawSync(raw).toString('utf8'); } catch (_) { try { txt = zlib.inflateSync(raw).toString('utf8'); } catch (e) { return null; } }
  let d; try { d = parseLua(txt); } catch (e) { console.warn('[balatro]', e.message); return null; }
  if (!d || typeof d !== 'object') return null;
  const G = d.GAME || {}, areas = d.cardAreas || {}, rr = G.round_resets || {};
  const jokers = _lista(areas.jokers && areas.jokers.cards).map((c) => ({
    chave: (c.save_fields && c.save_fields.center) || '', nome: _nomeCarta(c),
    edicao: c.edition ? Object.keys(c.edition).find((k) => c.edition[k] === true && k !== 'type') || c.edition.type || '' : '',
    id: (c.save_fields && c.save_fields.center || '') + ':' + (c.sort_id != null ? c.sort_id : c.ID || '')
  }));
  const loja = ['shop_jokers', 'shop_vouchers', 'shop_booster'].flatMap((k) => _lista(areas[k] && areas[k].cards))
    .map((c) => ({ nome: _nomeCarta(c), tipo: (c.ability && c.ability.set) || '', custo: +c.cost || 0 }));
  const maos = Object.entries(G.hands || {}).filter(([, h]) => !h || h.visible !== false)   // mãos ainda escondidas pelo jogo ficam de fora
    .map(([nome, h]) => ({ nome, nivel: +((h || {}).level) || 1, jogadas: +((h || {}).played) || 0 }))
    .sort((x, y) => y.nivel - x.nivel || y.jogadas - x.jogadas);
  return {
    ante: +rr.ante || +G.round_resets_ante || 0, rodada: +G.round || 0, dinheiro: +G.dollars || 0,
    blindAtual: G.blind_on_deck || '', boss: _nomeBlind(rr.blind_choices && rr.blind_choices.Boss),
    blindNome: (d.BLIND && d.BLIND.name) || '', venceu: G.won === true, estado: d.STATE,
    jokers, limiteJokers: +((areas.jokers && areas.jokers.config && areas.jokers.config.card_limit) || 5),
    consumiveis: _lista(areas.consumeables && areas.consumeables.cards).map(_nomeCarta),
    maos: maos.slice(0, 4), deck: (d.BACK && d.BACK.name) || '', stake: +G.stake || 0, loja
  };
}

/** Texto curto da run para a IA. */
function resumoRun(r) {
  if (!r) return '';
  return 'Ante ' + r.ante + ', rodada ' + r.rodada + ', $' + r.dinheiro + (r.deck ? ', baralho ' + r.deck : '') + '. '
    + 'Jokers (' + r.jokers.length + '/' + r.limiteJokers + '): ' + (r.jokers.map((j) => j.nome + (j.edicao ? ' (' + j.edicao + ')' : '')).join(', ') || 'nenhum') + '. '
    + (r.consumiveis.length ? 'Consumíveis: ' + r.consumiveis.join(', ') + '. ' : '')
    + 'Mãos mais fortes: ' + r.maos.map((m) => m.nome + ' nível ' + m.nivel + ' (' + m.jogadas + ' jogadas)').join('; ') + '. '
    + (r.boss ? 'Próximo Boss Blind: ' + r.boss + '. ' : '')
    + (r.loja && r.loja.length ? 'Na loja agora: ' + r.loja.map((x) => x.nome + ' (' + x.tipo + ', $' + x.custo + ')').join(', ') + '. ' : '');
}

/* ---------------------------------------------------------------- */
/*  Vigia da run                                                    */
/* ---------------------------------------------------------------- */

let _timer = null, _ult = null, _mtime = 0, _ultFala = 0, _mudo = false, _leu = false;
const _teste = () => config.get('games.modoTeste', false) === true;
function _jogoAberto() { try { const g = require('./game-detector').current(); return !!(g && g.id === 'balatro'); } catch (_) { return false; } }
function _sessaoOk() {
  if (_teste()) return true;
  try { const s = require('./game-coach').session(); return !!(s && s.id === 'balatro'); } catch (_) { return false; }
}
function ativo() { return _leu && _jogoAberto(); }

const SYS = 'Você é o Du-Du, mascote brincalhão assistindo a pessoa jogar Balatro. Responda em português do Brasil, em no máximo 170 caracteres, '
  + 'uma ou duas frases, sem listas, sem emojis e sem markdown. Use só os dados informados e o que você sabe com certeza sobre os Jokers do Balatro; '
  + 'cite os Jokers pelo nome como aparecem no jogo. Se não tiver certeza de um efeito, não invente: comente de forma geral.';

async function _ia(pedido, run, maxTokens) {
  const ai = require('../ai/ai-router');
  const r = await ai.callTextLight(SYS, [{ role: 'user', content: resumoRun(run) + '\n' + pedido }], { maxTokens: maxTokens || 220 });
  return String(r || '').replace(/\s+/g, ' ').trim().slice(0, 240);
}

function _fala(txt, humor, sempre, prioridade) {
  if (!txt || _mudo || !_sessaoOk()) return;
  if (!sempre && !_teste() && Date.now() - _ultFala < 20000) return;
  _ultFala = Date.now();
  try { require('./game-overlay').showBriefly('companion', 7000); } catch (_) {}
  try { require('../tts/falar').falar(txt, humor || 'animado', { ms: 7000, prioridade: prioridade || 'comentario' }); } catch (_) {}
}
async function _comenta(pedido, reserva, run, humor, sempre) {
  if (_mudo || !_sessaoOk()) return;
  let t = '';
  try { t = await _ia(pedido, run); } catch (_) {}
  _fala(t || reserva, humor, sempre);
}

function _compara(a, b) {
  if (!b) return;
  if (!a) { console.log('[balatro] run lida: ' + resumoRun(b).slice(0, 160)); return; }
  const idsA = new Set(a.jokers.map((j) => j.id)), idsB = new Set(b.jokers.map((j) => j.id));
  const novos = b.jokers.filter((j) => !idsA.has(j.id)), sairam = a.jokers.filter((j) => !idsB.has(j.id));
  if (b.venceu && !a.venceu) { _fala('VOCÊ VENCEU A RUN! Ante 8 derrotado! Endless agora?', 'feliz', true, 'alerta'); return; }
  if (b.ante > a.ante) { _fala(b.ante >= 8 ? 'Ante 8! A reta final, capricha!' : 'Ante ' + b.ante + '! Subindo.', 'animado'); }
  if (novos.length) {
    const n = novos.map((j) => j.nome).join(' e ');
    _comenta('Acabei de pegar: ' + n + '. Comente se combina com os outros Jokers e as mãos fortes, ou o que buscar agora.', 'Pegou ' + n + '! Boa.', b, 'feliz');
    return;
  }
  if (sairam.length && !novos.length) { _fala('Saiu ' + sairam.map((j) => j.nome).join(' e ') + ' do seu time de Jokers.', 'ok'); return; }
  if (b.boss && b.boss !== a.boss) {
    _comenta('O próximo Boss Blind é ' + b.boss + '. Diga o que ele faz e uma dica curta para enfrentá-lo com estes Jokers.', 'O Boss deste Ante é ' + b.boss + '. Atenção!', b, 'surpresa');
  }
}

function _tick() {
  if (!_jogoAberto()) { if (_ult) console.log('[balatro] jogo fechado'); _ult = null; _mtime = 0; _leu = false; _mudo = false; return; }
  const s = arquivoSave();
  if (!s) {
    if (_ult) {   // o save some quando a run termina
      const r = _ult; _ult = null; _mtime = 0;
      if (!r.venceu) _comenta('A run acabou (perdi). Faça um comentário curto e gentil sobre até onde cheguei e uma lição.', 'Fim da run no Ante ' + r.ante + '. Bora de novo!', r, 'triste', true);
    }
    return;
  }
  if (s.mtime === _mtime) return;
  _mtime = s.mtime;
  const r = lerRun(s.arquivo); if (!r) return;
  _leu = true;
  const a = _ult; _ult = r;
  _compara(a, r);
}

function start() {
  if (_timer) return;
  _timer = setInterval(() => { try { _tick(); } catch (e) { console.warn('[balatro]', e && e.message); } }, 2000);
  if (_timer.unref) _timer.unref();
}
function stop() { if (_timer) { clearInterval(_timer); _timer = null; } }

/* ---------------------------------------------------------------- */
/*  Comandos                                                        */
/* ---------------------------------------------------------------- */

function _responde(promessa, msgEspera) {
  promessa.then((t) => { if (t) { try { require('../tts/falar').falar(t, 'animado', { forcar: true, prioridade: 'resposta' }); } catch (_) {} } }).catch(() => {});
  return { msg: msgEspera, humor: 'pensando' };
}
function handleCommand(text) {
  const X = require('../utils/extras'), t = X.norm(text);
  if (/^(?:quieto|fica quieto|silencio|cala a boca) no balatro$/.test(t)) { _mudo = true; return { msg: 'Fico quieto no Balatro até você fechar o jogo.', humor: 'ok' }; }
  if (/^(?:pode falar|volta a falar|pode comentar) no balatro$/.test(t)) { _mudo = false; return { msg: 'Voltei a comentar o Balatro.', humor: 'feliz' }; }
  const pedeJokers = /^(?:meus|quais (?:sao )?(?:os )?meus) (?:jokers|curingas)$/.test(t);
  const pedeAnalise = /^(?:analisa|analise|comenta|comente)(?: a)? (?:minha )?run(?: do balatro)?$|^que (?:joker|curinga) (?:combina|eu pego|devo pegar)(?: com (?:o )?meu (?:build|deck|time))?$|^o que eu (?:faco|compro) no balatro$/.test(t);
  const pedeMao = /^(?:qual|que) mao (?:eu )?(?:jogo|devo jogar|jogar)(?: no balatro)?$/.test(t);
  if (!pedeJokers && !pedeAnalise && !pedeMao) return null;
  const r = (arquivoSave() && lerRun()) || null;
  if (!r) return { msg: 'Não achei uma run do Balatro em andamento (o save fica em %APPDATA%\\Balatro).', humor: 'confuso' };
  if (pedeJokers) return { msg: r.jokers.length ? 'Seus Jokers (' + r.jokers.length + '/' + r.limiteJokers + '): ' + r.jokers.map((j) => j.nome + (j.edicao ? ' (' + j.edicao + ')' : '')).join(', ') + '. Ante ' + r.ante + ', $' + r.dinheiro + '.' : 'Você ainda não tem Jokers nesta run. Ante ' + r.ante + ', $' + r.dinheiro + '.', humor: 'ok' };
  if (pedeMao) return _responde(_ia('Qual tipo de mão eu devo priorizar agora, considerando os níveis das mãos e os Jokers? Responda direto.', r), 'Olhando sua run…');
  return _responde(_ia('Analise minha run: o que o meu build faz bem, o que falta e que tipo de Joker eu devo procurar na loja. Direto e útil.', r, 300), 'Analisando sua run…');
}

module.exports = { start, stop, ativo, lerRun, arquivoSave, handleCommand, parseLua, resumoRun };
