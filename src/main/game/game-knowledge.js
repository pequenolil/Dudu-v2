'use strict';
/**
 * @module game-knowledge
 * @description Fetches real LoL/ARAM data. Never invents advice.
 * Cache TTL: 6 hours. Sources: Data Dragon + Blitz CDN.
 *
 * Public:
 *   getChampionData(name), getChampionFullData(name),
 *   getMatchupTip(my, op, lane, callText), getAramTip(champ, callText),
 *   getChampionTip(name), getGameTip(gameId), clearCache()
 */
const config = require('../config-store');

/* ---- Cache (6 h TTL) ---- */
const _cache = new Map();
const CACHE_TTL = 6 * 60 * 60 * 1000;
function _cached(k) { const e = _cache.get(k); return (e && Date.now()-e.ts<CACHE_TTL) ? e.data : null; }
function _store(k, d) { _cache.set(k, { data: d, ts: Date.now() }); return d; }

/* ---- HTTP helper ---- */
async function _fetchJson(url, ms = 8000) {
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), ms);
  try { const r = await fetch(url, { signal: ctrl.signal }); return r.ok ? r.json() : null; }
  catch (_) { return null; } finally { clearTimeout(t); }
}

/* ---- DDragon internals ---- */
let _ddVersion = null, _ddChampions = null;
async function _getVersion() {
  if (_ddVersion) return _ddVersion;
  const v = await _fetchJson('https://ddragon.leagueoflegends.com/api/versions.json');
  return v && v.length ? (_ddVersion = v[0]) : null;
}
async function _getChampions() {
  if (_ddChampions) return _ddChampions;
  const ver = await _getVersion(); if (!ver) return null;
  const d = await _fetchJson(`https://ddragon.leagueoflegends.com/cdn/${ver}/data/pt_BR/champion.json`);
  return d && d.data ? (_ddChampions = d.data) : null;
}
function _norm(n) { return String(n || '').toLowerCase().replace(/['"\s]/g, ''); }
function _findChamp(champs, name) {
  const needle = _norm(name);
  for (const [key, c] of Object.entries(champs)) {
    const cn = _norm(c.name);
    if (cn === needle || key.toLowerCase() === needle || cn.includes(needle) || needle.includes(cn))
      return { key, champ: c };
  }
  return null;
}

/* ---- getChampionData ---- */
async function getChampionData(championName) {
  if (!championName) return null;
  const ck = 'dd:champ:' + _norm(championName);
  const cached = _cached(ck); if (cached) return cached;
  const champs = await _getChampions(); if (!champs) return null;
  const found = _findChamp(champs, championName); if (!found) return null;
  const c = found.champ;
  return _store(ck, { id: found.key, name: c.name, title: c.title,
    tags: c.tags || [], blurb: c.blurb || '', partype: c.partype || '', info: c.info || {} });
}

/* ---- getChampionFullData (DDragon abilities) ---- */
async function getChampionFullData(championName) {
  if (!championName) return null;
  const ck = 'dd:full:' + _norm(championName);
  const cached = _cached(ck); if (cached) return cached;
  const base = await getChampionData(championName); if (!base) return null;
  const ver = await _getVersion();
  if (!ver) return _store(ck, Object.assign({}, base, { spells: null, passive: null }));
  const url = 'https://ddragon.leagueoflegends.com/cdn/' + ver + '/data/pt_BR/champion/' + base.id + '.json';
  const detail = await _fetchJson(url);
  const cd = detail && detail.data && detail.data[base.id];
  const spells = cd && cd.spells
    ? cd.spells.map(s => ({ id: s.id, name: s.name,
        description: s.description.replace(/<[^>]+>/g, '').slice(0, 100),
        cooldown: s.cooldownBurn, cost: s.costBurn }))
    : null;
  const passive = cd && cd.passive
    ? { name: cd.passive.name,
        description: cd.passive.description.replace(/<[^>]+>/g, '').slice(0, 100) }
    : null;
  return _store(ck, Object.assign({}, base, { spells, passive }));
}

/* ---- op.gg: build mais usada no ARAM / ARAM Mayhem (portado do Du-Du antigo: lolBuildOpgg) ----
 * Lê o HTML público da página do campeão (patch atual): 3 primeiros itens da build principal, uma
 * alternativa e as botas mais usadas. Os nomes vêm em inglês e são traduzidos pelo Data Dragon (pt_BR). */
function _httpGet(url, ms) {
  return new Promise((res) => {
    try {
      const rq = require('https').get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept': 'text/html', 'Accept-Language': 'en-US,en;q=0.8' }, timeout: ms || 8000 }, (r) => {
        if (r.statusCode !== 200) { r.resume(); return res({ status: r.statusCode, body: '' }); }
        let b = ''; r.setEncoding('utf8');
        r.on('data', (d) => { b += d; if (b.length > 3e6) rq.destroy(); });
        r.on('end', () => res({ status: 200, body: b })); r.on('error', () => res({ status: 0, body: '' }));
      });
      rq.on('timeout', () => { rq.destroy(); res({ status: 0, body: '' }); }); rq.on('error', () => res({ status: 0, body: '' }));
    } catch (_) { res({ status: 0, body: '' }); }
  });
}

let _itensPt = null, _itensPtV = '';
/** Mapa "nome em inglês" -> "nome em português" dos itens do patch (Data Dragon). */
async function _tradutorItens() {
  const ver = await _getVersion(); if (!ver) return null;
  if (_itensPt && _itensPtV === ver) return _itensPt;
  const [en, pt] = await Promise.all([
    _fetchJson('https://ddragon.leagueoflegends.com/cdn/' + ver + '/data/en_US/item.json', 15000),
    _fetchJson('https://ddragon.leagueoflegends.com/cdn/' + ver + '/data/pt_BR/item.json', 15000)
  ]);
  if (!en || !en.data || !pt || !pt.data) return null;
  const m = new Map();
  for (const id of Object.keys(en.data)) { const a = en.data[id], b = pt.data[id]; if (a && b && a.name && b.name) m.set(a.name.toLowerCase(), b.name); }
  _itensPt = m; _itensPtV = ver; return m;
}
const _pt = (tr, nome) => (tr && tr.get(String(nome || '').toLowerCase())) || nome;

const _opgg = new Map();
/**
 * @param {string} champName  nome do campeão (como no jogo)
 * @param {string} modo  gameMode da API ('ARAM' | 'KIWI') ou rótulo ('ARAM', 'ARAM Mayhem')
 * @returns {Promise<{ itens: string[][], botas: string, patch: string, modo: string }|null>}
 */
async function getOpggBuild(champName, modo) {
  const m = /KIWI|MAYHEM/i.test(String(modo || '')) ? 'aram-mayhem' : /ARAM/i.test(String(modo || '')) ? 'aram' : '';
  if (!m || !champName) return null;
  const esp = { 'nunu & willump': 'nunu', 'nunu e willump': 'nunu', 'renata glasc': 'renata' }, nm = String(champName).toLowerCase();
  const slug = esp[nm] || _semAcento(nm).replace(/[^a-z0-9]/g, ''); if (!slug) return null;
  const key = m + '/' + slug, hit = _opgg.get(key);
  if (hit && Date.now() - hit.t < CACHE_TTL) return hit.v;
  let v = null;
  try {
    const r = await _httpGet('https://op.gg/lol/modes/' + m + '/' + slug + '/build?l=en_US', 9000);
    const h = r.body, dec = (x) => String(x || '').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&');
    const i = h.indexOf('Core builds');
    if (i > 0) {
      const seg = h.slice(i, i + 80000);
      const rows = seg.split('</tr>').slice(1, 4).map((tr) => [...tr.matchAll(/<img alt="([^"]+)"[^>]*?item\//g)].map((x) => dec(x[1])).slice(0, 3)).filter((x) => x.length === 3);
      const bi = h.lastIndexOf('>Boots<', i), bo = bi > 0 ? (h.slice(bi, bi + 8000).match(/<img alt="([^"]+)"[^>]*?item\//) || [])[1] : '';
      const patch = (h.match(/Patch (\d+\.\d+)/) || [])[1] || '';
      if (rows.length) {
        const tr = await _tradutorItens().catch(() => null);
        v = { itens: rows.map((row) => row.map((x) => _pt(tr, x))), botas: bo ? _pt(tr, dec(bo)) : '', patch, modo: m === 'aram-mayhem' ? 'ARAM Mayhem' : 'ARAM' };
      }
    }
    console.log('[lol] op.gg ' + key + ' -> ' + (v ? v.itens[0].join(' > ') : '(sem dados, status ' + r.status + ')'));
  } catch (e) { console.warn('[lol] op.gg erro:', e && e.message); }
  _opgg.set(key, { t: v ? Date.now() : Date.now() - CACHE_TTL + 30 * 60000, v });   // falhou: tenta de novo em ~30 min
  return v;
}

/** Texto curto (para falar) a partir da build do op.gg. */
function _fraseOpgg(nome, ob, foco) {
  const [a, b, c] = ob.itens[0];
  let t = 'No ' + ob.modo + ', o ' + nome + ' mais usa ' + a + ', ' + b + ' e ' + c + (ob.botas ? ', com ' + ob.botas : '') + '.';
  if (foco !== 'itens' && ob.itens[1]) t += ' Alternativa: ' + ob.itens[1].join(', ') + '.';
  return t + ' (op.gg' + (ob.patch ? ', patch ' + ob.patch : '') + ')';
}

/* ---- Blitz CDN: matchup stats (6h) ---- */
async function _getBlitzMatchup(myChamp, opChamp, lane) {
  const ck = 'blitz:mu:' + _norm(myChamp) + ':' + _norm(opChamp) + ':' + lane;
  const cached = _cached(ck); if (cached !== null) return cached;
  const url = 'https://cdn.blitz.gg/blitz/cl/matchups/' + myChamp.toLowerCase() + '/' +
    opChamp.toLowerCase() + '/' + (lane || 'default').toLowerCase() + '.json';
  return _store(ck, await _fetchJson(url, 6000));
}

/* ---- Blitz CDN: ARAM builds/augments (6h) ---- */
async function _getBlitzAram(champName) {
  const ck = 'blitz:aram:' + _norm(champName);
  const cached = _cached(ck); if (cached !== null) return cached;
  return _store(ck,
    await _fetchJson('https://cdn.blitz.gg/blitz/cl/aram/' + champName.toLowerCase() + '.json', 6000));
}

/**
 * Matchup tip for Normal / Ranked lanes, levels 1-3.
 * @param {string} myChamp  @param {string} opChamp
 * @param {string} lane  — top|jungle|mid|adc|support
 * @param {Function} callText — async(system, msgs, opts) => string
 */
async function getMatchupTip(myChamp, opChamp, lane, callText) {
  if (!myChamp || !opChamp || !callText) return null;
  const ck = 'tip:mu:' + _norm(myChamp) + ':' + _norm(opChamp) + ':' + lane;
  const cached = _cached(ck); if (cached) return cached;
  const [myData, opData, blitz] = await Promise.all([
    getChampionFullData(myChamp), getChampionFullData(opChamp),
    _getBlitzMatchup(myChamp, opChamp, lane)
  ]);
  const parts = [];
  if (myData) {
    const labels = ['Q', 'W', 'E'];
    const sp = myData.spells
      ? myData.spells.slice(0, 3).map((s, i) =>
          labels[i] + ':' + s.name + '(' + s.description.slice(0, 50) + ')').join(' | ')
      : '';
    parts.push('SEU CAMPEÃO: ' + myData.name + '(' + myData.tags.join('/') + '). Passiva:' +
      (myData.passive ? myData.passive.name : 'N/A') + '. ' + sp);
  }
  if (opData) {
    const q = opData.spells && opData.spells[0];
    parts.push('OPONENTE: ' + opData.name + '(' + opData.tags.join('/') + '). Q:' +
      (q ? q.name + ' — ' + q.description.slice(0, 50) : 'N/A'));
  }
  if (blitz && blitz.winrate)
    parts.push('Win rate matchup: ' + (blitz.winrate * 100).toFixed(1) + '%');
  parts.push('LANE: ' + (lane || 'desconhecida'));
  if (parts.length < 2) return null;
  const sys = 'Você é o Du-Du, assistente de LoL. Dê UMA dica tática objetiva e curta (máx 2 frases) sobre como jogar os níveis 1 a 3 nesse matchup. Foque em mecânicas reais. Tom animado e direto.';
  try {
    const tip = await callText(sys, [{ role: 'user', content: parts.join('\n') }],
      { maxTokens: 150, timeout: 20000 });
    if (tip) return _store(ck, tip.trim());
  } catch (_) {}
  if (myData) return _store(ck, myData.name + ' vs ' + (opData ? opData.name : opChamp) +
    ': jogue seguro nos primeiros níveis. Fique atento ao burst do oponente no nível 2!');
  return null;
}


/**
 * ARAM / ARAM Mayhem tip via Blitz CDN + Claude (fallback DDragon).
 * @param {string} champName  @param {Function} callText
 */
async function getAramTip(champName, callText, modo) {
  if (!champName || !callText) return null;
  const mayhem = /KIWI|MAYHEM/i.test(String(modo || ''));
  const arena = /CHERRY|ARENA/i.test(String(modo || ''));   // Arena também passa por aqui (lol-module: ARAM_MODES)
  const ck = 'tip:aram:' + (mayhem ? 'mayhem:' : arena ? 'arena:' : '') + _norm(champName);
  const cached = _cached(ck); if (cached) return cached;
  const [fullData, opgg] = await Promise.all([
    getChampionFullData(champName), arena ? null : getOpggBuild(champName, mayhem ? 'KIWI' : 'ARAM').catch(() => null)   // build do ARAM não serve no Arena
  ]);
  // build do op.gg (o endereço do Blitz que estava aqui, cdn.blitz.gg/blitz/cl/aram, não é documentado em lugar nenhum)
  const parts = [];
  if (fullData) {
    const sp = fullData.spells
      ? fullData.spells.slice(0, 2).map((s, i) => ['Q', 'W'][i] + ':' + s.name).join(', ')
      : '';
    parts.push('CAMPEÃO: ' + fullData.name + ' — ' + fullData.tags.join('/') + '. ' + sp);
  }
  if (opgg) parts.push('BUILD MAIS USADA (op.gg, ' + opgg.modo + (opgg.patch ? ', patch ' + opgg.patch : '') + '): ' + opgg.itens[0].join(' > ') + (opgg.itens[1] ? '; alternativa: ' + opgg.itens[1].join(' > ') : '') + (opgg.botas ? '; botas: ' + opgg.botas : ''));
  if (!parts.length) return null;
  const nomeModo = mayhem ? 'ARAM Mayhem' : arena ? 'Arena' : 'ARAM';
  parts.push('MODO: ' + (mayhem ? 'ARAM Mayhem (com augments, sem runas)' : arena ? 'Arena (duplas, rodadas, com augments)' : 'ARAM'));
  const sys = 'Você é o Du-Du. Dê uma dica prática e direta (máx 2 frases) sobre como jogar esse campeão no ' + nomeModo + (arena ? ': como lutar em dupla nas rodadas. ' : ': qual build priorizar e como aproveitar o mapa aberto. ')
    + 'Se houver BUILD MAIS USADA, cite os itens dela com os nomes exatamente como estão escritos; não invente itens. Tom animado e breve.';
  try {
    const tip = await callText(sys, [{ role: 'user', content: parts.join('\n') }],
      { maxTokens: 150, timeout: 20000 });
    if (tip) return _store(ck, tip.trim());
  } catch (_) {}
  if (fullData) return _store(ck, 'No ARAM com ' + fullData.name + '(' + fullData.tags.join('/') +
    '): foque em ficar vivo e usar habilidades no cooldown. Itens de sustentação ajudam muito!');
  return null;
}

/* ---- Legacy ---- */
async function getChampionTip(championName) {
  const data = await getChampionData(championName); if (!data) return null;
  return data.name + ' (' + data.title + ') — Classe: ' +
    (data.tags.join('/') || 'desconhecido') + '. ' + data.blurb;
}

const GENERIC_TIPS = {
  rocket: [
    'Dica: Rotação é mais importante que mecânica. Volte para o gol quando não tiver boost.',
    'Dica: Colete os pads pequenos de boost (12 cada) em vez de sempre ir nos grandes.',
    'Dica: Não persiga a bola — posicione-se para onde ela vai ir.'
  ],
  mhwilds: [
    'Dica: Sempre coma antes de lutar. Refeições dão buffs enormos.',
    'Dica: Estude os padrões de ataque do monstro antes de atacar.',
    'Dica: Leve armadilhas e bombas de flash para capturar ao invés de matar.'
  ],
  valorant: [
    'Dica: Crosshair placement é tudo — mantenha a mira na altura da cabeça.',
    'Dica: Não corra e atire ao mesmo tempo; pare para disparar.',
    'Dica: Comunique informações de inimigos para o time.'
  ],
  genshin: [
    'Dica: Reações elementais fazem mais dano que ataques isolados. Combine elementos!',
    'Dica: Guarde Primogems para banners de personagens que você realmente quer.',
    'Dica: Complete as comissões diárias sempre — são a melhor fonte constante de Primogems.'
  ]
};

/* ---- Busca gratuita de lore via Steam + Wikipedia ---- */
let _gameLorecache = new Map();

async function _fetchSteamGameInfo(gameId) {
  try {
    const r = await _fetchJson(`https://store.steampowered.com/api/appdetails?appids=${gameId}`, 5000);
    if (!r || !r[gameId] || !r[gameId].data) return null;
    const d = r[gameId].data;
    return { name: d.name || '', genres: d.genres ? d.genres.map(g => g.description) : [], developers: d.developers || [] };
  } catch (_) { return null; }
}

async function _fetchWikipediaGameInfo(gameName) {
  try {
    const r = await _fetchJson(`https://pt.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(gameName)}`, 5000);
    if (!r || !r.extract) return null;
    return r.extract.slice(0, 200);
  } catch (_) { return null; }
}

async function _getGameLore(gameId, gameName) {
  const ck = 'game-lore:' + gameId;
  const cached = _gameLorecache.get(ck);
  if (cached && Date.now() - cached.ts < 86400000) return cached.data;
  
  let info = await _fetchSteamGameInfo(gameId);
  if (!info) info = { name: gameName, genres: [], developers: [] };
  
  let wiki = null;
  if (gameName) wiki = await _fetchWikipediaGameInfo(gameName);
  
  const result = { name: info.name || gameName, genres: info.genres, developers: info.developers, wiki };
  _gameLorecache.set(ck, { data: result, ts: Date.now() });
  return result;
}

function getGameTip(gameId, gameName) {
  const tips = GENERIC_TIPS[gameId];
  if (tips && tips.length) return tips[Math.floor(Math.random() * tips.length)];
  
  if (gameName) return `Dica: Aproveite ao máximo cada momento em ${gameName}. Estude os tutoriais e divirta-se!`;
  return null;
}

/* ---- Build atual (pesquisa no Google pelo Gemini) ----
 * As builds mudam a cada patch e o Du-Du não tinha fonte para elas: a pergunta caía no chat livre
 * e a IA respondia de memória (ou dizia que não sabia). Aqui o nome é validado nos dados oficiais da
 * Riot e a resposta vem de uma busca, com as fontes. Sem busca, diz que não achou (não inventa). */
const _semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const _chave = (s) => _semAcento(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const APELIDOS = { mf: 'missfortune', tf: 'twistedfate', asol: 'aurelionsol', j4: 'jarvaniv', jarvan: 'jarvaniv', ww: 'warwick', mundo: 'drmundo', lee: 'leesin', kog: 'kogmaw', cho: 'chogath', kha: 'khazix', vel: 'velkoz', rek: 'reksai', xin: 'xinzhao', yi: 'masteryi', wu: 'wukong', nunu: 'nunu' };

/**
 * Acha um campeão pelo nome que a pessoa falou (exato, apelido comum ou começo do nome com 4+ letras).
 * @returns {Promise<{ id: string, name: string }|null>} null = não é campeão (ou sem internet)
 */
async function acharCampeao(nome) {
  const champs = await _getChampions(); if (!champs) return null;
  let q = _chave(nome); if (q.length < 2) return null;
  if (APELIDOS[q]) q = APELIDOS[q];
  const lista = Object.entries(champs).map(([key, c]) => ({ id: key, name: c.name, k1: _chave(c.name), k2: _chave(key) }));
  const ex = lista.find((c) => c.k1 === q || c.k2 === q);
  if (ex) return { id: ex.id, name: ex.name };
  if (q.length >= 4) {
    const ini = lista.filter((c) => c.k1.startsWith(q) || c.k2.startsWith(q));
    if (ini.length === 1) return { id: ini[0].id, name: ini[0].name };
  }
  return null;
}

const MODOS_LOL = { KIWI: 'ARAM Mayhem', ARAM: 'ARAM', CHERRY: 'Arena', CLASSIC: "ranqueada (Summoner's Rift)", URF: 'URF', ARURF: 'URF', PRACTICETOOL: "ranqueada (Summoner's Rift)" };
/** "KIWI" -> "ARAM Mayhem"; texto dito pela pessoa ("mayhem", "aram", "mid"...) -> rótulo. */
function rotuloModo(m) {
  const t = String(m || '').trim(); if (!t) return '';
  if (MODOS_LOL[t.toUpperCase()]) return MODOS_LOL[t.toUpperCase()];
  const n = _semAcento(t).toLowerCase();
  if (/mayhem/.test(n)) return 'ARAM Mayhem';
  if (/aram/.test(n)) return 'ARAM';
  if (/arena/.test(n)) return 'Arena';
  if (/urf/.test(n)) return 'URF';
  const lanes = { top: 'top', mid: 'mid', meio: 'mid', jungle: 'jungle', selva: 'jungle', jg: 'jungle', adc: 'adc', bot: 'adc', atirador: 'adc', sup: 'suporte', suporte: 'suporte' };
  if (lanes[n]) return "ranqueada (Summoner's Rift), rota " + lanes[n];
  return "ranqueada (Summoner's Rift)";
}

/**
 * Build atual de um campeão, pesquisada no Google.
 * @param {string} nome  nome do campeão como a pessoa falou
 * @param {{ modo?: string, foco?: 'build'|'runas'|'itens' }} [opts]
 * @returns {Promise<{ ok: boolean, msg: string, campeao?: string }|null>} null = o nome não é de um campeão
 */
async function getBuild(nome, opts = {}) {
  const ch = await acharCampeao(nome); if (!ch) return null;
  const modo = rotuloModo(opts.modo) || "ranqueada (Summoner's Rift)";
  const foco = opts.foco || 'build';
  const ck = 'build:' + ch.id + ':' + modo + ':' + foco;
  const cached = _cached(ck); if (cached) return cached;
  const mayhem = /Mayhem/.test(modo), arena = /Arena/.test(modo);
  /* ARAM / ARAM Mayhem: build mais usada do op.gg (como o Du-Du antigo). Runas do ARAM e augments do
   * Mayhem não estão nessa leitura: esses pedidos seguem para a pesquisa abaixo. */
  if (/ARAM/.test(modo) && foco !== 'runas') {
    const ob = await getOpggBuild(ch.name, mayhem ? 'KIWI' : 'ARAM').catch(() => null);
    if (ob) return _store(ck, { ok: true, campeao: ch.name, fonte: 'op.gg', msg: _fraseOpgg(ch.name, ob, foco) });
  }
  const pedido = foco === 'runas'
    ? (mayhem ? 'O ARAM Mayhem não usa runas; diga isso e cite os 2 ou 3 augments mais recomendados.' : 'Diga a runa principal (keystone), a árvore secundária e os fragmentos mais usados.')
    : foco === 'itens'
      ? 'Diga o item inicial (se houver), as botas e os 3 itens principais, em ordem.'
      : 'Diga os 3 itens principais em ordem e as botas' + (mayhem || arena ? ', e 2 ou 3 augments recomendados (o modo não usa runas)' : ', e a runa principal') + '.';
  const sys = 'Você é o Du-Du, ajudante de League of Legends. Pesquise e responda em português do Brasil, em no máximo 3 frases curtas, '
    + 'sem listas, sem markdown e sem links (a resposta vai ser falada). Use nomes de itens/runas como aparecem no cliente em português quando souber. '
    + 'Use SÓ o que encontrar na pesquisa, do patch mais recente; se não encontrar dados confiáveis, responda exatamente: NAO_ACHEI.';
  const pergunta = 'Build atual do campeão ' + ch.name + ' no League of Legends, modo ' + modo + '. ' + pedido
    + ' Prefira fontes de estatística (op.gg, u.gg, blitz.gg, mobalytics, lolalytics, metasrc).';
  let r;
  try { r = await require('../ai/gemini-client').buscar(sys, pergunta, { maxTokens: 350 }); }
  catch (e) { return { ok: false, campeao: ch.name, msg: (e && e.user ? e.message : 'Não consegui pesquisar agora.') + ' Não vou chutar a build do ' + ch.name + '.' }; }
  const texto = String(r.texto || '').replace(/\s+/g, ' ').trim();
  if (!r.buscou || !texto || /NAO_ACHEI/i.test(texto)) {
    return { ok: false, campeao: ch.name, msg: 'Não achei uma build confiável do ' + ch.name + ' para ' + modo + ' agora, então não vou chutar.' };
  }
  const fontes = r.fontes.slice(0, 3);
  return _store(ck, { ok: true, campeao: ch.name, msg: texto.slice(0, 420) + (fontes.length ? ' (fontes: ' + fontes.join(', ') + ')' : '') });
}

function clearCache() { _cache.clear(); _gameLorecache.clear(); _ddVersion = null; _ddChampions = null; }

module.exports = {
  getChampionData, getChampionFullData,
  getMatchupTip, getAramTip,
  getChampionTip, getGameTip, _getGameLore, clearCache,
  acharCampeao, rotuloModo, getBuild, getOpggBuild
};

