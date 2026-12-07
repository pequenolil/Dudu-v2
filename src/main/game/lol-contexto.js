'use strict';
/**
 * @module lol-contexto
 * @description Comentários de partida do LoL com os dados REAIS da partida (porte do lolDados / lolCamp /
 * lolComenta do main.js antigo).
 *
 * A IA recebe: modo e tempo de jogo; você, aliados e inimigos (campeão, classe, posição, nível, placar,
 * itens); os itens completos do patch para o mapa da partida (Data Dragon, pt_BR); no ARAM/Mayhem a build
 * mais usada do op.gg; na dica de rota, as habilidades do seu campeão e do oponente, os feitiços e as selvas.
 * Ela só pode usar esses dados (nada de informação escondida: só o que você já vê na tela).
 *
 * Público:
 *   comentar(tipo, g, extra, opts) -> Promise<string>   tipo: 'inicio' | 'agora' | 'tempo' | 'morte' | 'kill' | 'lane'
 *   eu(g), ehEle(nome, p), dadosPatch(), habilidades(rawChampionName), montar(tipo, g, extra, opts)
 */
const fs   = require('fs');
const path = require('path');

/* ---- Data Dragon: campeões e itens do patch, guardados em disco por patch ---- */

async function _json(url, ms) {
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), ms || 10000);
  try { const r = await fetch(url, { signal: ctrl.signal }); return r.ok ? await r.json() : null; }
  catch (_) { return null; } finally { clearTimeout(t); }
}

function _arquivo() {
  try { return path.join(require('electron').app.getPath('userData'), 'lol-ddragon.json'); } catch (_) { return null; }
}

let _dados = null;
const MAPAS = ['11', '12', '30'];   // Summoner's Rift, Howling Abyss (ARAM/Mayhem), Arena

/** @returns {Promise<{ v: string, champs: object, itens: { [mapa: string]: string[] } }|null>} */
async function dadosPatch() {
  const f = _arquivo();
  if (!_dados && f) { try { _dados = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) {} }
  const vs = await _json('https://ddragon.leagueoflegends.com/api/versions.json', 8000);
  const v = Array.isArray(vs) && vs[0];
  if (!v) return _dados;   // sem internet: usa o que já estava guardado
  if (_dados && _dados.v === v && _dados.itens && !Array.isArray(_dados.itens)) return _dados;
  const B = 'https://ddragon.leagueoflegends.com/cdn/' + v + '/data/pt_BR/';
  const [ch, it] = await Promise.all([_json(B + 'champion.json', 15000), _json(B + 'item.json', 15000)]);
  if (!ch || !ch.data || !it || !it.data) return _dados;
  const champs = {};
  for (const k in ch.data) {
    const d = ch.data[k], o = { nome: d.name, tags: d.tags || [], ataque: (d.info || {}).attack, magia: (d.info || {}).magic, defesa: (d.info || {}).defense };
    champs[d.id] = o; champs[d.name] = o;
  }
  const itens = {};
  for (const m of MAPAS) {
    itens[m] = Object.values(it.data)
      .filter((x) => x.gold && x.gold.purchasable && x.gold.total >= 1000 && !x.into && x.maps && x.maps[m] && x.name)
      .map((x) => x.name + ' (' + x.gold.total + '): ' + String(x.plaintext || '').slice(0, 70))
      .slice(0, 160);
  }
  _dados = { v, champs, itens };
  if (f) { try { fs.writeFileSync(f, JSON.stringify(_dados)); } catch (_) {} }
  return _dados;
}

const _hab = new Map();
/** Habilidades do campeão no patch atual, em texto curto. rawChampionName vem da API ("game_character_displayname_Jayce"). */
async function habilidades(raw) {
  const id = String(raw || '').replace(/^game_character_displayname_/i, '');
  if (!id) return '';
  if (_hab.has(id)) return _hab.get(id);
  let out = '';
  try {
    const d = await dadosPatch(); if (!d || !d.v) return '';
    const j = await _json('https://ddragon.leagueoflegends.com/cdn/' + d.v + '/data/pt_BR/champion/' + encodeURIComponent(id) + '.json', 10000);
    const c = j && j.data && j.data[id];
    if (c) out = 'Passiva ' + c.passive.name + '; ' + c.spells.map((sp, i) => 'QWER'[i] + ' ' + sp.name + ' (recarga ' + sp.cooldownBurn + 's, custo ' + sp.costBurn + '): ' + String(sp.description || '').replace(/<[^>]+>/g, '').slice(0, 120)).join('; ');
  } catch (_) {}
  if (out) _hab.set(id, out);
  return out;
}

/* ---- Jogadores ---- */

/** O jogador local dentro de allPlayers. */
function eu(g) {
  const ap = (g && g.activePlayer) || {};
  return ((g && g.allPlayers) || []).find((p) => (ap.riotId && p.riotId === ap.riotId) || (ap.summonerName && p.summonerName === ap.summonerName) || (ap.riotIdGameName && p.riotIdGameName === ap.riotIdGameName)) || null;
}
/** O nome de um evento (KillerName/VictimName) é deste jogador? */
function ehEle(n, p) {
  return !!(n && p && (n === p.riotIdGameName || n === p.summonerName || n === p.riotId || n === String(p.riotId || '').split('#')[0]));
}

/* ---- Modo da partida ---- */

const MODO = {
  CLASSIC: { nome: "Summoner's Rift (normal ou ranqueada)", mapa: '11', nota: '' },
  KIWI: { nome: 'ARAM Mayhem', mapa: '12', nota: 'ARAM Mayhem: um único corredor, com augments e sem runas; só dá para comprar ao morrer ou na base.' },
  ARAM: { nome: 'ARAM', mapa: '12', nota: 'ARAM: um único corredor; só dá para comprar ao morrer ou na base.' },
  CHERRY: { nome: 'Arena', mapa: '30', nota: 'Arena: duplas lutando em rodadas contra outras duplas, com augments; use os itens da Arena.' },
  PRACTICETOOL: { nome: 'Modo Treino', mapa: '11', nota: 'Modo Treino: não há partida de verdade nem time inimigo real; foque em combo, ordem de habilidades e build.' }
};
function modoDe(g) {
  const m = String((g && g.gameData && g.gameData.gameMode) || '').toUpperCase();
  if (MODO[m]) return Object.assign({ id: m }, MODO[m]);
  if (/MAYHEM/.test(m)) return Object.assign({ id: 'KIWI' }, MODO.KIWI);
  if (/ARAM/.test(m)) return Object.assign({ id: 'ARAM' }, MODO.ARAM);
  return { id: m || '?', nome: m ? 'modo ' + m : 'modo desconhecido', mapa: String((g && g.gameData && g.gameData.mapNumber) || '11'), nota: '' };
}

/* ---- Contexto + pedido (porte do lolComenta) ---- */

const POS = { TOP: 'topo', JUNGLE: 'selva', MIDDLE: 'meio', BOTTOM: 'atirador (bot)', UTILITY: 'suporte' };

const PEDIDO = {
  inicio: 'A partida acabou de começar. Analise a composição inimiga (tipo de dano físico/mágico, controle, mobilidade) e diga qual a função do meu campeão nessa partida e uma ideia de primeiro item ou build, usando a lista de itens do patch. Se houver BUILD MAIS USADA, baseie os 3 primeiros itens nela (cite os nomes em português, como aparecem no jogo) e só mude se a composição inimiga pedir; nunca sugira item sem relação com a função do campeão.',
  agora: 'Analise a composição inimiga e diga qual a função do meu campeão nessa partida e uma ideia de build, usando a lista de itens do patch. Se houver BUILD MAIS USADA, baseie os 3 primeiros itens nela (cite os nomes em português, como aparecem no jogo) e só mude se a composição inimiga pedir; nunca sugira item sem relação com a função do campeão.',
  tempo: 'Dê uma dica curta para esta fase da partida (objetivos, build ou postura), considerando a composição e o placar. Se falar de itens e houver BUILD MAIS USADA, prefira os itens dela (nomes em português).',
  morte: 'Eu acabei de morrer{extra}. Diga em uma frase o que evitar ou ajustar no meu item ou na minha posição, sem culpar ninguém.',
  lane: "Estamos na Summoner's Rift (partida normal ou ranqueada). Explique de forma prática como devo jogar os 3 primeiros níveis contra o meu oponente de lane: ordem de habilidades nos níveis 1 a 3, quem leva vantagem na troca em cada nível, quando trocar ou recuar, como cuidar da onda de tropas, e o que muda por causa da minha selva e da selva inimiga (risco de gank e ajuda). Se eu for atirador ou suporte, fale da dupla inimiga.",
  kill: 'Eu acabei de abater {extra}. Reaja em uma frase curta e, se fizer sentido, diga o próximo passo.'
};
const LIMITES = { kill: [90, 600], morte: [140, 800], tempo: [170, 1200], lane: [380, 2000], inicio: [200, 1500], agora: [200, 1500] };

/**
 * Monta o texto de contexto e o pedido.
 * @param {string} tipo
 * @param {object} g      allgamedata da API local
 * @param {string} [extra] nome do campeão que te abateu / que você abateu
 * @param {{ pos?: string }} [opts] pos: rota dita pela pessoa ("estou jogando mid") quando o jogo não informa
 * @returns {Promise<{ sys: string, user: string, lim: number, maxTk: number }>}
 */
async function montar(tipo, g, extra, opts = {}) {
  const d = await dadosPatch().catch(() => null);
  const md = modoDe(g), me = eu(g), P = (g && g.allPlayers) || [];
  const info = (p) => {
    const raw = String(p.rawChampionName || '').replace(/^game_character_displayname_/i, '');
    const c = d && d.champs && (d.champs[raw] || d.champs[p.championName]);
    return p.championName + (c ? ' [' + c.tags.join('/') + '; ataque ' + c.ataque + ', magia ' + c.magia + ', defesa ' + c.defesa + ']' : '');
  };
  const sc = (p) => (p.scores ? ' ' + p.scores.kills + '/' + p.scores.deaths + '/' + p.scores.assists : '');
  const itensDe = (p) => (p.items || []).map((i) => i.displayName).join(', ');
  const meu = me ? P.filter((p) => p.team === me.team) : [], ini = me ? P.filter((p) => p.team !== me.team) : P;

  let t = 'Tempo de jogo: ' + Math.floor(((g && g.gameData && g.gameData.gameTime) || 0) / 60) + ' min. Modo: ' + md.nome + '.\n';
  if (md.nota) t += md.nota + '\n';
  t += 'EU: ' + (me ? info(me) + (me.position && me.position !== 'NONE' ? ', posição ' + me.position : '') + ', nível ' + me.level + sc(me) + ', itens: ' + (itensDe(me) || 'nenhum') : '(não identificado)') + '\n';
  if (md.id !== 'PRACTICETOOL') {
    t += 'ALIADOS: ' + (meu.filter((p) => p !== me).map((p) => info(p) + (p.position && p.position !== 'NONE' ? ' ' + p.position : '') + sc(p)).join('; ') || '?') + '\n';
    t += 'INIMIGOS: ' + (ini.map((p) => info(p) + (p.position && p.position !== 'NONE' ? ' ' + p.position : '') + sc(p) + (itensDe(p) ? ' itens: ' + itensDe(p) : '')).join('; ') || '?') + '\n';
  }

  let [lim, maxTk] = LIMITES[tipo] || LIMITES.agora;
  if (tipo === 'lane') {
    const sp = (p) => { const x = p.summonerSpells || {}; return [x.summonerSpellOne, x.summonerSpellTwo].filter(Boolean).map((y) => y.displayName).join('+'); };
    const selva = (p) => p.position === 'JUNGLE' || /smite|golpear/i.test(sp(p) + ' ' + JSON.stringify(p.summonerSpells || {}));
    const mp = opts.pos || (me && me.position && me.position !== 'NONE' ? me.position : '') || '';
    const dupla = mp === 'BOTTOM' || mp === 'UTILITY';
    const opp = ini.filter((p) => mp && !selva(p) && (dupla ? (p.position === 'BOTTOM' || p.position === 'UTILITY') : p.position === mp));
    const minhaSelva = meu.filter((p) => p !== me && selva(p)), selvaIni = ini.filter(selva);
    t += 'LANE: minha posição: ' + (POS[mp] || 'não informada pelo jogo (deduza pela composição e pelos feitiços; se não der para ter certeza, diga qual lane você supõe)') + '; meus feitiços: ' + (me ? sp(me) : '?') + '.\n';
    t += 'OPONENTE(S) DE LANE: ' + (opp.map((p) => p.championName + ' (feitiços ' + sp(p) + ')').join('; ') || 'não identificado (use os inimigos da composição)') + '.\n';
    t += 'MINHA SELVA: ' + (minhaSelva.map((p) => p.championName).join(', ') || 'não identificada') + '. SELVA INIMIGA: ' + (selvaIni.map((p) => p.championName).join(', ') || 'não identificada') + '.\n';
    const ids = []; if (me) ids.push(me); opp.slice(0, 2).forEach((p) => ids.push(p));
    for (const p of ids) { const h = await habilidades(p.rawChampionName || p.championName); if (h) t += 'HABILIDADES de ' + p.championName + ' (patch ' + (d ? d.v : '') + '): ' + h + '\n'; }
  }
  if (me && (tipo === 'inicio' || tipo === 'agora' || tipo === 'tempo' || tipo === 'morte') && (md.id === 'ARAM' || md.id === 'KIWI')) {
    try {
      const ob = await require('./game-knowledge').getOpggBuild(me.championName, md.id);
      if (ob) t += 'BUILD MAIS USADA (op.gg, ' + ob.modo + (ob.patch ? ', patch ' + ob.patch : '') + ') para ' + me.championName + ': 3 primeiros itens ' + ob.itens[0].join(' > ') + (ob.itens[1] ? '; alternativa: ' + ob.itens[1].join(' > ') : '') + (ob.botas ? '; botas mais usadas: ' + ob.botas : '') + '.\n';
    } catch (_) {}
  }
  if (tipo === 'inicio' || tipo === 'agora' || tipo === 'tempo') {
    const lista = (d && d.itens && (d.itens[md.mapa] || d.itens['11'])) || [];
    if (lista.length) t += 'ITENS COMPLETOS DO PATCH ' + (d ? d.v : '') + ' neste mapa (nome (preço): descrição): ' + lista.join(' | ') + '\n';
  }
  let pedido = (PEDIDO[tipo] || PEDIDO.agora).replace('{extra}', extra ? (tipo === 'morte' ? ' para ' + extra : extra) : (tipo === 'kill' ? 'um inimigo' : ''));
  if (md.id === 'PRACTICETOOL' && (tipo === 'inicio' || tipo === 'agora' || tipo === 'tempo')) pedido = 'Estou no Modo Treino com este campeão. Dê uma dica prática para treinar: combo principal, ordem de habilidades e a build (usando a lista de itens do patch).';
  if (md.id === 'CHERRY' && (tipo === 'inicio' || tipo === 'agora')) pedido = 'Estamos na Arena (duplas). Diga a função do meu campeão junto com a minha dupla contra as duplas inimigas e uma ideia de item da Arena, usando a lista de itens; nunca sugira item sem relação com a função do campeão.';

  let nome = '';
  try { nome = require('../state-store').get('nomeUsuario', '') || ''; } catch (_) {}
  const sys = 'Você é o Du-Du, companheiro' + (nome ? ' do ' + nome : '') + ' enquanto ele joga League of Legends. Responda em português do Brasil, em NO MÁXIMO ' + lim
    + ' caracteres (' + (lim > 200 ? 'duas ou três frases' : lim <= 140 ? 'uma frase curta' : 'uma ou duas frases') + '), sem listas, sem emojis e sem markdown. Seja útil e leve. '
    + 'Use só os dados informados; não invente números nem informações escondidas (só composição, itens e placar que ele já vê na tela).';
  return { sys, user: t + '\n' + pedido, lim, maxTk };
}

/**
 * Pede o comentário à IA. Falas curtas (abate, morte, tempo) vão para o modelo leve.
 * @returns {Promise<string>} '' quando não há o que dizer
 */
async function comentar(tipo, g, extra, opts = {}) {
  if (!g || !g.gameData) return '';
  const m = await montar(tipo, g, extra, opts);
  const ai = require('../ai/ai-router');
  const leve = tipo === 'kill' || tipo === 'morte' || tipo === 'tempo';
  const r = await (leve ? ai.callTextLight : ai.callText)(m.sys, [{ role: 'user', content: m.user }], { maxTokens: m.maxTk });
  return String(r || '').replace(/\s+/g, ' ').trim().slice(0, m.lim + 60);
}

module.exports = { comentar, montar, eu, ehEle, dadosPatch, habilidades, modoDe };
