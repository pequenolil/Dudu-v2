'use strict';
const { avisa: _avisaErro } = require('./aviso-erro');   // erros que antes sumiam em silêncio vão para o log

const { spawn, execFile } = require('child_process');
const { shell, clipboard, screen } = require('electron');   // screen: resolução do monitor no "wallpaper" (faltava: o comando quebrava)
const fs = require('fs');
const path = require('path');
const X = require('./extras');

const config = require('../config-store');
const state = require('../state-store');
const windows = require('../windows');
const companion = require('../features/companion');
const pomodoro = require('../features/pomodoro');
const screenComments = require('../features/screen-comments');
const mixer = require('../features/sound-mixer');
const diary = require('../features/diary');
const spotify = require('../features/spotify-bridge');
const aiRouter = require('../ai/ai-router');
const gameCoach = require('../game/game-coach');
const lolModule = require('../game/lol-module');
const launcher = require('../features/game-launcher');

/* Nomes legíveis dos provedores de IA (ai-router.currentProvider()). */
const PROV_NOME = { gemini: 'Gemini', claude: 'Claude', openrouter: 'OpenRouter', ollama: 'Ollama (local)' };

/* "status ia": provedor que o ai-router está usando agora, com o modelo quando houver e saldo se OpenRouter. */
function statusIa() {
  const p = aiRouter.currentProvider();
  const nome = PROV_NOME[p] || p;
  const modelo = p === 'gemini' ? config.get('ai.gemini.model', '')
    : p === 'claude' ? config.get('ai.claude.model', '')
    : p === 'openrouter' ? config.get('ai.openrouter.model', '')
    : config.get('ai.ollama.modelLarge', '');
  const cloud = aiRouter.hasCloudProvider();
  
  let msg = 'IA ativa: ' + nome + (modelo ? ' (' + modelo + ')' : '');
  
  // Se OpenRouter está ativo, mostra o saldo de crédito
  if (p === 'openrouter') {
    try {
      const openrouter = require('../ai/openrouter-client');
      const usage = openrouter.usageInfo();
      if (usage && usage.real && usage.formatted) {
        msg += ' — Saldo: ' + usage.formatted;
      }
    } catch (_e) { _avisaErro('executor:47', _e); }
  }
  
  msg += (cloud ? '.' : ' — sem chave de nuvem, só o modelo local.');
  
  return { msg, humor: 'ok' };
}

/* "quanto tempo falta" / "status do foco": tempo restante do pomodoro, lido do próprio pomodoro.status(). */
function statusFoco() {
  const s = pomodoro.status();
  const fmt = (sec) => {
    const m = Math.floor(sec / 60), r = sec % 60;
    return m > 0 ? m + ' min ' + String(r).padStart(2, '0') + ' s' : r + ' s';
  };
  if (!s) return { msg: 'Não consegui ler o foco agora.', humor: 'erro' };
  if (!s.running && s.elapsed === 0) return { msg: 'Nenhum foco rodando. Diga “foco 25” para começar.', humor: 'ok' };
  return { msg: s.label + (s.running ? '' : ' (pausado)') + ': faltam ' + fmt(s.remain) + '. Ciclos concluídos: ' + s.cycles + '.', humor: 'feliz' };
}

const PROGS_BUILTIN = {
  stremio: { nome: 'Stremio', abrir: 'stremio:///', busca: 'stremio:///search?search={q}' },
  spotify: { nome: 'Spotify', abrir: 'spotify:', busca: 'spotify:search:{q}' },
  steam: { nome: 'Steam', abrir: 'steam://open/main', busca: 'steam://openurl/https://store.steampowered.com/search/?term={q}' },
  epic: { nome: 'Epic Games', abrir: 'com.epicgames.launcher://store' },
  youtube:      { nome: 'YouTube',      abrir: 'https://www.youtube.com/',    busca: 'https://www.youtube.com/results?search_query={q}' },
  google:       { nome: 'Google',       abrir: 'https://www.google.com/',     busca: 'https://www.google.com/search?q={q}' },
  wikipedia:    { nome: 'Wikipedia',    abrir: 'https://pt.wikipedia.org/',   busca: 'https://pt.wikipedia.org/w/index.php?search={q}' },
  github:       { nome: 'GitHub',       abrir: 'https://github.com/',         busca: 'https://github.com/search?q={q}' },
  twitch:       { nome: 'Twitch',       abrir: 'https://www.twitch.tv/',      busca: 'https://www.twitch.tv/search?term={q}' },
  netflix:      { nome: 'Netflix',      abrir: 'https://www.netflix.com/',    busca: 'https://www.netflix.com/search?q={q}' },
  crunchyroll:  { nome: 'Crunchyroll',  abrir: 'https://www.crunchyroll.com/',busca: 'https://www.crunchyroll.com/search?q={q}' },
  amazon:       { nome: 'Amazon',       abrir: 'https://www.amazon.com.br/',  busca: 'https://www.amazon.com.br/s?k={q}' },
  mercadolivre: { nome: 'Mercado Livre',abrir: 'https://www.mercadolivre.com.br/', busca: 'https://www.mercadolivre.com.br/jm/search?as_word={q}' },
  reddit:       { nome: 'Reddit',       abrir: 'https://www.reddit.com/',     busca: 'https://www.reddit.com/search/?q={q}' },
  pinterest:    { nome: 'Pinterest',    abrir: 'https://br.pinterest.com/',   busca: 'https://br.pinterest.com/search/pins/?q={q}' }
};

function programs() {
  const out = {};
  for (const k of Object.keys(PROGS_BUILTIN)) out[k] = Object.assign({}, PROGS_BUILTIN[k]);
  const user = config.get('programas', {});
  if (user && typeof user === 'object') {
    for (const k of Object.keys(user)) {
      const v = user[k], key = X.norm(k);
      if (!v || typeof v !== 'object' || !key || key.length > 30) continue;
      out[key] = Object.assign({}, out[key] || {}, { nome: (out[key] && out[key].nome) || k }, v);
    }
  }
  return out;
}

const SEARCH_VERB = '(?:procurar|procura|pesquisar|pesquisa|buscar|busca|achar|acha|encontrar|encontra|ver|assistir|tocar|toca|ouvir|ouve|escutar|colocar|coloca|botar|bota|reproduzir|reproduz|procure|pesquise|busque|ache|encontre|veja|assista|toque|ou[cç]a|escute|coloque|bote|reproduza|perguntar|pergunta|pergunte|abrir|abre|abra)';
const PRE_P = '(?:(?:oi|ol[aá]|opa|ei|por favor|pf|pfv)\\s+)*(?:(?:eu\\s+)?(?:quero|queria|gostaria de|vou|vamos|bora|pode|podia|poderia|consegue|d[aá] pra)\\s+)*(?:me\\s+)?';

function localProgramCmd(text) {
  const t = X.norm(text);
  if (!t || t.length > 140) return null;
  const names = Object.keys(programs()).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  if (!names) return null;
  const cleanQ = (q) => q.replace(/^(?:(?:o|a|os|as|um|uma|pelo|pela)\s+)+/, '').replace(/\s+(?:e|no|na|em|de|do|da)$/, '').replace(/\s+/g, ' ').trim();
  /* Pinterest: "imagens de gato no pinterest", "referências de quarto gamer no app do pinterest", "pinterest cyberpunk" */
  {
    const app = /\b(?:app|aplicativo)\s+(?:do\s+)?pinterest\b/.test(t);
    const tp = t.replace(/\b(?:no|na|pelo)\s+(?:app|aplicativo)\s+(?:do\s+)?pinterest$/, 'no pinterest');
    let mp = tp.match(new RegExp('^' + PRE_P + '(?:(?:' + SEARCH_VERB + '|mostra|mostre|mostrar|traz|traga|trazer)\\s+)?(?:(?:umas?|algumas|as)\\s+)?(?:imagens?|fotos?|figuras?|refer[eê]ncias?|ideias?|inspira[cç](?:ao|oes)|wallpapers?|papeis de parede|pins?)\\s+(?:de|do|da|dos|das|com|pra|para)\\s+(.+?)\\s+(?:no|na|pelo)\\s+pinterest$'))
      || tp.match(/^pinterest\s+(?!$)(.+)$/);
    if (mp && !/^(?:abrir|abre|abra)$/.test(mp[1])) { const qp = cleanQ(mp[1]).slice(0, 100); if (qp) return { tipo: 'busca', prog: 'pinterest', q: qp, app }; }
    if (app && /^(?:abrir|abre|abra|iniciar|inicia)?\s*(?:o\s+)?(?:app|aplicativo)\s+(?:do\s+)?pinterest$/.test(t)) return { tipo: 'abrir', prog: 'pinterest', app: true };
  }
  let m = t.match(new RegExp('^' + PRE_P + SEARCH_VERB + '\\s+(.+?)(?:\\s+(?:no|na|em|pelo|pela|dentro do|dentro da))?\\s+(' + names + ')$'));
  let q = m && m[1], prog = m && m[2];
  if (!m) {
    const m2 = t.match(new RegExp('^(?:no|na|em)\\s+(' + names + ')\\s+' + PRE_P + SEARCH_VERB + '\\s+(.+)$'));
    if (m2) { q = m2[2]; prog = m2[1]; m = m2; }
  }
  if (m) {
    q = cleanQ(q).slice(0, 100);
    if (q && !/^(?:o|a|os|as|um|uma)$/.test(q)) return { tipo: 'busca', prog: X.norm(prog), q };
  }
  m = t.match(new RegExp('^' + PRE_P + '(?:abrir|abre|abra|iniciar|inicia|executar|executa)\\s+(?:(?:o|a)\\s+)?(' + names + ')$'));
  if (m) return { tipo: 'abrir', prog: X.norm(m[1]) };
  m = t.match(new RegExp('^' + PRE_P + '(?:(?:o|a)\\s+)?(' + names + ')$'));
  if (m) return { tipo: 'abrir', prog: X.norm(m[1]) };
  const g = t.match(new RegExp('^' + PRE_P + '(?:pesquisar|pesquisa|pesquise|buscar|busca|busque|procurar|procura|procure|googlar|googla)\\s+(?:por\\s+)?(.+)$'));
  if (g) { const q2 = cleanQ(g[1]).slice(0, 100); return q2 ? { tipo: 'busca', prog: 'google', q: q2 } : null; }
  return null;
}

function openUrl(u) {
  const nav = config.get('navegador');
  if (nav && /^https?:/i.test(u)) {
    try { const ch = spawn(String(nav), [u], { detached: true, stdio: 'ignore' }); ch.on('error', () => shell.openExternal(u)); ch.unref(); return Promise.resolve(); } catch (e) {}
  }
  return shell.openExternal(u);
}

/* Pinterest: o app de Windows (Microsoft Store) é um app web que pega os links do pinterest.com.
 * Decide pela janela: app do Pinterest ABERTO -> a busca vai para ele (pelo Windows, que entrega o link ao app);
 * app fechado -> abre no navegador (direto no navegador padrão, senão o Windows mandaria para o app instalado).
 * "no app do pinterest" força o app (abre se estiver fechado). "abrir pinterest" abre o app se estiver instalado. */
const RE_NAVEGADOR = /[-–—]\s*(?:google chrome|microsoft[\s\u200b]*edge|mozilla firefox|firefox|opera(?: gx)?|brave|vivaldi|chromium)\s*$/i;
async function pinterestAberto() {
  try {
    const ws = await require('../capture/window-detect').janelasVisiveis({ timeoutMs: 4000 });
    if (!ws) return false;
    return ws.some((w) => /pinterest/i.test(w.title) && !RE_NAVEGADOR.test(w.title)
      && /^(?:msedge|chrome|applicationframehost|pinterest|pwahelper|msedgewebview2)$/i.test(w.processName || ''));
  } catch (_) { return false; }
}
let _navPadrao = undefined;
/* .exe do navegador padrão (UserChoice de https -> comando do ProgId). null se não achar. */
async function navegadorPadrao() {
  if (_navPadrao !== undefined) return _navPadrao;
  _navPadrao = null;
  try {
    const q = (args) => new Promise((ok) => execFile('reg', args, { windowsHide: true, timeout: 5000 }, (e, so) => ok(e ? '' : String(so || ''))));
    const uc = await q(['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId']);
    const prog = (uc.match(/ProgId\s+REG_SZ\s+(\S+)/i) || [])[1];
    if (prog) {
      const cmd = await q(['query', 'HKCR\\' + prog + '\\shell\\open\\command', '/ve']);
      const exe = (cmd.match(/REG_(?:EXPAND_)?SZ\s+"([^"]+\.exe)"/i) || cmd.match(/REG_(?:EXPAND_)?SZ\s+(\S+\.exe)/i) || [])[1];
      if (exe && require('fs').existsSync(exe)) _navPadrao = exe;
    }
  } catch (_e) { _avisaErro('executor:171', _e); }
  return _navPadrao;
}
async function abreNoNavegador(url) {
  if (config.get('navegador')) return openUrl(url);
  const exe = await navegadorPadrao();
  if (exe) { try { const ch = spawn(exe, [url], { detached: true, stdio: 'ignore' }); ch.on('error', () => shell.openExternal(url)); ch.unref(); return; } catch (_e) { _avisaErro('executor:177', _e); } }
  return shell.openExternal(url);
}
async function _runPinterest(c, p) {
  let app = null;
  try { app = launcher.find('pinterest', { estrito: true }); } catch (_e) { _avisaErro('executor:182', _e); }
  const url = c.tipo === 'busca' ? String(p.busca).replace('{q}', encodeURIComponent(c.q)) : p.abrir;
  if (c.tipo !== 'busca') {
    if (app) { await launcher.run(app); try { require('../features/diary').autoLog('app', 'Abriu Pinterest'); } catch (_e) { _avisaErro('executor:185', _e); } return { msg: 'Abrindo o app do Pinterest…', humor: 'feliz' }; }
    await abreNoNavegador(url); return { msg: 'Abrindo o Pinterest no navegador…', humor: 'feliz' };
  }
  const aberto = await pinterestAberto();
  if (aberto) { await shell.openExternal(url); return { msg: 'Procurando “' + c.q + '” no app do Pinterest…', humor: 'feliz' }; }
  if (c.app) {
    if (app) { await shell.openExternal(url); return { msg: 'Abrindo o app do Pinterest com “' + c.q + '”…', humor: 'feliz' }; }
    await abreNoNavegador(url);
    return { msg: 'Não achei o app do Pinterest instalado, então procurei “' + c.q + '” no site.', humor: 'ok' };
  }
  await abreNoNavegador(url);
  return { msg: 'Procurando imagens de “' + c.q + '” no Pinterest (navegador)…', humor: 'feliz' };
}

async function runProgram(c) {
  const p = programs()[c.prog] || {}, nome = p.nome || c.prog;
  const abrir = async () => {
    if (p.exe) { const ch = spawn(String(p.exe), [], { detached: true, stdio: 'ignore' }); ch.on('error', () => {}); ch.unref(); return true; }
    if (p.abrir) { await openUrl(p.abrir); return true; }
    return false;
  };
  try {
    if (c.prog === 'pinterest') return await _runPinterest(c, p);
    if (c.tipo === 'busca' && p.busca) {
      await openUrl(String(p.busca).replace('{q}', encodeURIComponent(c.q)));
      return { msg: 'Procurando “' + c.q + '” no ' + nome + '…' };
    }
    if (!(await abrir())) throw new Error('Não sei onde está o ' + nome + '. Ponha o caminho do .exe em "programas" nas configurações.');
    try { require('../features/diary').autoLog('app', 'Abriu ' + nome); } catch (_e) { _avisaErro('executor:213', _e); }
    return { msg: 'Abrindo ' + nome + '…' };
  } catch (e) {
    throw e;
  }
}

const NUMW_APP = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
const APP_VERB = '(?:iniciar|inicia|inicie|executar|executa|execute|rodar|roda|rode|jogar|joga|jogue|lan[cç]ar|lan[cç]a|lance)';
const keyOf = (s) => X.norm(s).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/* ---- Varredura de jogos e atalhos: features/game-launcher.js ----
 * Fontes: Steam, Epic (manifestos .item), atalhos .lnk/.url (Menu Iniciar e Area de Trabalho),
 * registro do Windows (Uninstall + WOW6432Node) e fallback direto para o Rocket League. */

/**
 * Interpreta "abrir/iniciar/jogar <nome>" e procura o jogo/programa em features/game-launcher.js
 * (Steam, Epic, atalhos .lnk/.url, registro do Windows e fallback do Rocket League).
 * @param {string} text
 * @param {{ cedo?: boolean }} [opts]  cedo: chamado ANTES do leitor de manga; so aceita nome exato/apelido
 */
function localAppCmd(text, opts) {
  opts = opts || {};
  const t = X.norm(text);
  if (!t || t.length > 80) return null;
  const VB = '(?:abrir|abre|abra|' + APP_VERB.slice(3);
  const L = t.match(new RegExp('^' + PRE_P + '(?:' + VB + '\\s+)?(?:(?:o|a|meu|minha|o meu|a minha)\\s+)*(league of legends|liga das lendas|lol|league)$'));
  if (L && (/legends|lendas/.test(L[1]) || new RegExp('^' + PRE_P + VB + '\\s').test(t))) {
    return { nome: 'League of Legends', riot: 'league_of_legends' };
  }
  const m = t.match(new RegExp('^' + PRE_P + '(?:' + VB + '\\s+)?(?:(?:o|a|os|as|no|na|um|uma)\\s+)?(.+)$'));
  if (!m) return null;
  const comVerbo = new RegExp('^' + PRE_P + VB + '\\s').test(t);
  const soAbrir = comVerbo && new RegExp('^' + PRE_P + '(?:abrir|abre|abra)\\s').test(t);
  const semVerbo = !comVerbo;
  let q = keyOf(m[1]);
  if (semVerbo && (q.length < 4 || /^(?:abrir|abre|abra|ler|le|leia|continu|retom|pesquis|procur|busc|toc|ouv|assist|ver|colo|bot|pergunt|lembr|criar)/.test(q))) return null;
  // apelidos do usuario ("apelidos" no config.json: { "rl": "Rocket League" })
  const ap = config.get('apelidos', null);
  if (ap && typeof ap === 'object') for (const k of Object.keys(ap)) if (X.norm(k) === q) { q = X.norm(ap[k]); break; }
  if (!q || /\b(volume|vol|tomo|capitulo|cap)\b/.test(q) || /\bpor dia\b|\b\d+ ?h\b|\bminutos?\b/.test(q)) return null;
  // "abrir X" disputa com o leitor de manga: antes dele so vale nome exato; com verbo de jogo (jogar/iniciar...) vale a busca ampla
  return launcher.find(q, { estrito: !!(opts.cedo && soAbrir) || (opts.cedo && semVerbo), semVerbo });
}

/* Abre o que foi encontrado (Steam, Epic, Riot, .lnk/.url, .exe ou pasta): ver features/game-launcher.js */
function runApp(a) { return launcher.run(a); }

async function runSistema(a) {
  switch (a.tipo) {
    case 'volume': {
      const W = '$w=New-Object -ComObject WScript.Shell;';
      if (a.op === 'mute') { await psHidden(W + '$w.SendKeys([char]173)'); return { msg: 'Mudo alternado.' }; }
      if (a.op === 'up') { await psHidden(W + '1..' + Math.round(a.n / 2) + '|%{$w.SendKeys([char]175)}'); return { msg: 'Volume aumentado.' }; }
      if (a.op === 'down') { await psHidden(W + '1..' + Math.round(a.n / 2) + '|%{$w.SendKeys([char]174)}'); return { msg: 'Volume diminuído.' }; }
      await psHidden(W + '1..50|%{$w.SendKeys([char]174)};' + (a.n >= 2 ? '1..' + Math.round(a.n / 2) + '|%{$w.SendKeys([char]175)}' : ''));
      return { msg: 'Volume em ' + a.n + '%.' };
    }
    case 'bloquear': execFile('rundll32.exe', ['user32.dll,LockWorkStation'], () => {}); return { msg: 'Bloqueando…' };
    case 'desligar': { const sg = a.seg || a.min * 60; execFile('shutdown', ['/s', '/t', String(sg)], { windowsHide: true }, () => {}); return { msg: 'O PC desliga em ' + (a.seg ? a.seg + ' segundos' : a.min + ' min') + '. Para cancelar: “cancelar desligamento”.' }; }
    case 'reiniciar': execFile('shutdown', ['/r', '/t', String(a.seg || 30)], { windowsHide: true }, () => {}); return { msg: 'O PC reinicia em ' + (a.seg || 30) + ' segundos. Para cancelar: “cancelar desligamento”.' };
    case 'cancelar-desligar': execFile('shutdown', ['/a'], { windowsHide: true }, () => {}); return { msg: 'Desligamento cancelado.' };
    case 'pasta': {
      let p = a.caminho;
      if (!p) throw new Error('Não achei essa pasta.');
      const err = await shell.openPath(p); if (err) throw new Error('Não consegui abrir a pasta.');
      return { msg: 'Abrindo ' + (a.nome || 'pasta') + '…' };
    }
    case 'print': shell.openExternal('ms-screenclip:'); return { msg: 'Selecione a área da captura.' };
    default: return { msg: 'Comando do sistema executado.' };
  }
}

const psHidden = (cmd) => new Promise((res) => { try { execFile('powershell', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', cmd], { windowsHide: true, timeout: 20000 }, () => res()); } catch (e) { res(); } });

async function runWallpaper(a) {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), sf = d.scaleFactor || 1;
  const w = Math.round(d.size.width * sf), h = Math.round(d.size.height * sf);
  const sites = (a.sites && a.sites.length ? a.sites : ['wallhaven', 'pinterest', 'google']).slice(0, 6);
  for (const s of sites) { await openUrl(X.wallpaperUrl(a, w, h, s)); if (sites.length > 1) await new Promise((r) => setTimeout(r, 350)); }
  const res = (a.w || w) + '×' + (a.h || h);
  return { msg: 'Wallpapers' + (a.q ? ' de ' + a.q : ' em destaque') + ' em ' + res + ' · ' + sites.map((s) => X.WP_SITES[s] || s).join(', ') + '…' };
}

/* Toca um som real de assets/sons no player.html (mesmo caminho do mix:toggle do mixer). */
async function tocarNoPlayer(nome) {
  const { pathToFileURL } = require('url');
  const urls = mixer.getFiles(nome).map((p) => pathToFileURL(p).href);
  if (!urls.length) return false;
  const vol = mixer.getState().volumes[nome] != null ? mixer.getState().volumes[nome] : 0.4;
  const w = await windows.getPlayerWin();
  if (!w || w.isDestroyed()) return false;
  await w.webContents.executeJavaScript('window.tocar(' + JSON.stringify(nome) + ',' + JSON.stringify(urls) + ',' + vol + ')');
  mixer.toggle(nome);
  return true;
}

async function runSom(so, demo) {
  if (so.tipo === 'mixer') { windows.openMixer(); return { msg: 'Abri o mixer de sons.' }; }
  if (so.tipo === 'tocar') {
    const q = String(so.q || '').trim();
    const nome = X.matchSom(q, mixer.getState().sons);
    if (nome) {
      if (mixer.getState().ativos.includes(nome)) return { msg: 'O som ' + nome + ' já está tocando.' };
      const ok = await tocarNoPlayer(nome);
      return ok ? { msg: 'Tocando ' + nome + ' no mixer.', humor: 'feliz' } : { msg: 'Não consegui tocar ' + nome + '.' };
    }
    if (!q) return { msg: 'Diga o nome de um som do mixer ou de uma música.' };
    // não é um som da pasta assets/sons: busca no Spotify (música)
    await shell.openExternal('spotify:search:' + encodeURIComponent(q));
    return { msg: 'Não tenho esse som na pasta. Procurei “' + q + '” no Spotify.', humor: 'ok' };
  }
  if (so.tipo === 'parar') {
    /* "desliga o pc", "para o timer": não é um som do mixer -> deixa os outros comandos tratarem (antes virava "Sons parados.") */
    if (so.q && !X.matchSom(String(so.q), mixer.getState().sons)) return null;
    mixer.stopAll();
    try { const w = await windows.getPlayerWin(); if (w && !w.isDestroyed()) await w.webContents.executeJavaScript('window.parar()'); } catch (_e) { _avisaErro('executor:329', _e); }
    return { msg: 'Sons parados.' };
  }
  if (so.tipo === 'vol') {
    mixer.setVolume(so.q, so.n / 100);
    return { msg: 'Volume de ' + (so.q || 'master') + ' em ' + so.n + '%.' };
  }
  return null;
}

async function runAparencia(ap) {
  if (ap.tipo === 'janela') { windows.openAparencia(); return { msg: 'Abrindo a aparência…' }; }
  if (ap.tipo === 'estilo') {
    state.set('barEstilo', ap.id);
    config.set('appearance.style', ap.id);
    const look = { estilo: ap.id, cor: config.get('appearance.cor', null), cor2: config.get('appearance.cor2', null), dark: config.get('appearance.dark', false), alpha: config.get('appearance.alpha', 0), voz: config.get('tts', null), ja: config.get('appearance.ja', false), gv: config.get('appearance.gv', {}) };
    windows.broadcast('cmd:theme', look);
    companion.syncTheme(look);
    return { msg: 'Estilo alterado para ' + ap.id + '.', humor: 'feliz' };
  }
  return null;
}

/* ---- Comandos de janela e de saldo (ligados aqui para a barra, o Tray e a voz usarem o mesmo caminho) ---- */

/* Anota o saldo comprado em US$ (zera a contagem, como o setBudget do claude-client). */
function claudeSetSaldo(valor) {
  const claude = require('../ai/claude-client');
  if (!(valor > 0 && valor <= 10000)) return { msg: 'Quanto você tem de saldo? Diga "saldo da claude 5".', humor: 'ok' };
  return { msg: claude.setBudget({ valor }), humor: 'feliz' };
}

/* "saldo da claude 5" | "tokens da claude" | "zerar contagem da claude" (como o comando.html antigo). */
function claudeCmd(text) {
  // X.norm() troca "," e "." por espaço, então o parser do extras não aceita decimal ("10,5"/"10.5").
  // Aqui tratamos o valor com decimal primeiro; o resto (inteiro, reset, resumo) segue o parseUsoClaude.
  const raw = String(text || '').trim().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\$/g, ' ').replace(/\s+/g, ' ').trim();
  const dec = raw.match(/^(?:saldo|credito|creditos|orcamento) (?:da |de |na )?(?:claude|api|ia) (?:e |de |agora e )?(?:us )?(\d{1,5}[.,]\d{1,2}|\d{1,5})(?: dolares?| usd| reais)?$/);
  if (dec) return claudeSetSaldo(parseFloat(dec[1].replace(',', '.')));
  const u = X.parseUsoClaude(text);
  if (!u) return null;
  const claude = require('../ai/claude-client');
  if (u.valor != null) {
    const msg = claude.setBudget({ valor: u.valor });
    return { msg, humor: 'feliz' };
  }
  if (u.reset) return { msg: claude.setBudget({ reset: true }), humor: 'ok' };
  // "tokens da claude": resumo do mês e do saldo estimado
  const i = claude.usageInfo();
  const f = (n) => Math.round(n).toLocaleString('pt-BR');
  const usd = (n) => 'US$ ' + Number(n).toFixed(2).replace('.', ',');
  if (!i.active) return { msg: 'A IA da Claude não está em uso (falta a chave da Claude nas configurações).', humor: 'sono' };
  const mes = new Date().toLocaleDateString('pt-BR', { month: 'long' });
  let t = i.remaining != null
    ? 'Restam ' + usd(i.remaining) + ' de ' + usd(i.budget) + ' na Claude (estimado pelo que o Du-Du usou desde ' + String(i.since || '').split('-').reverse().join('/') + '). '
    : 'Sem preço para o modelo ' + i.model + ' (ponha "ai.claude.price" nas configurações para ver o saldo). ';
  t += 'Em ' + mes + ': ' + f(i.total) + ' tokens (' + f(i.ent) + ' de entrada, ' + f(i.sai) + ' de saída) em ' + f(i.n) + ' chamadas. Recarregou? Diga "saldo da claude 10".';
  return { msg: t, humor: 'ok' };
}

/* "comandos", "lista de comandos", "ajuda" -> abre a janela de comandos (com o termo, se houver). */
function listaComandosCmd(text) {
  if (X.parseAjudaCompleta(text) || X.parseAjuda(text)) {
    windows.openComandos('');
    return { msg: 'Abri a lista de comandos.', humor: 'feliz' };
  }
  const lc = X.parseListaCmd(text);
  if (lc) {
    windows.openComandos(lc.termo);
    return { msg: 'Abri a lista de comandos de ' + lc.termo + ' (' + lc.n + ').', humor: 'feliz' };
  }
  return null;
}

/* "notas", "lembretes", "quadro de lembretes" -> abre o quadro de post-its (notes.html). */
const NOTAS_RE = /^(?:(?:abrir|abre|abra|mostrar|mostra|mostre|ver|veja|quadro de|meus?|minhas?)\s+)*(?:o\s+|a\s+)?(?:quadro\s+de\s+)?(?:notas?|lembretes?|post[- ]?its?|quadro de lembretes)$/;
function notasCmd(text) {
  const t = X.norm(text).replace(/[.!?]+$/, '').trim();
  if (!NOTAS_RE.test(t)) return null;
  windows.openNotes();
  return { msg: 'Abri o quadro de lembretes.', humor: 'feliz' };
}

/* "abrir <mangá> volume N" / "ler <série> 3" -> leitor de mangá / PDF (leitor-pdf.js + janela do leitor).
 * Mesma regra do localLeitorCmd do main.js antigo: série sem números de tempo ("lembrete", "timer" ficam de fora). */
const LEITOR_VERBO = /^(?:oi |ola |opa |ei |por favor |pf |pfv )*(?:(?:eu )?(?:quero|vou|pode|consegue) )*(?:me |nos )?(?:abrir|abre|abra|ler|le|leia|continuar|continua|continue|retomar|retoma|retome)\b\s*/;
const LEITOR_NAO = /\b\d+\s*(?:h|hr|hrs|hora|horas|min|mins|minuto|minutos|segundos)\b|por dia|todo dia|todos os dias|a cada|lembr|avis|timer|cronometr|\bmeta\b|diari|semanal|amanha|hoje|segunda|terca|quarta feira|quinta|sexta|sabado|domingo/;
const NUMW_LEITOR = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
function leitorCmd(text) {
  let t = X.norm(text).replace(/[#]/g, ' vol ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 120 || LEITOR_NAO.test(t) || !LEITOR_VERBO.test(t)) return null;
  t = t.replace(LEITOR_VERBO, '').replace(/\b(?:pra mim|para mim|por favor|pfv|pf|agora|ai|meu|minha)\b/g, ' ').replace(/\s+/g, ' ').trim();
  let vol = null, m;
  const NUMRE = '(\\d{1,4}|' + Object.keys(NUMW_LEITOR).join('|') + ')';
  if ((m = t.match(new RegExp('\\b(?:o\\s+|a\\s+)?(?:volume|vol|tomo|livro|edicao|numero|v|n)\\s*' + NUMRE + '\\b')))) { vol = /^\d+$/.test(m[1]) ? +m[1] : NUMW_LEITOR[m[1]]; t = t.replace(m[0], ' '); }
  else if ((m = t.match(/^(.*[^\d\s])\s+(\d{1,4})$/)) && !(+m[2] >= 1900 && +m[2] <= 2099)) { vol = +m[2]; t = m[1]; }
  t = t.replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:de|do|da|dos|das|o|a|os|as|um|uma)\s+)+/, '')
    .replace(/^(?:manga|mangas|livro|hq|gibi|quadrinho|serie|colecao)\s+(?:(?:de|do|da)\s+)?/, '')
    .replace(/(?:\s+(?:de|do|da|no|na))+$/, '').trim();
  if (!t || t.length > 60 || t.split(' ').length > 6 || /^(?:leitor|biblioteca|app|aplicativo|programa|volume|pomodoro|foco|timer|cronometro)$/.test(t)) return null;
  if (vol != null && !(vol >= 1 && vol <= 9999)) return null;
  return { serie: t, vol };
}
/* "abra o site do Jovem Nerd no Vivaldi", "abrir jovemnerd.com.br", "abre o youtube no firefox".
 * Site conhecido (youtube, twitch...) ou endereço com ponto vai direto; nome solto vai pelo "estou com sorte"
 * do DuckDuckGo (abre o primeiro resultado). Navegador citado no fim: usa ele; senão, o padrão. */
const NAVS = {
  vivaldi: { nome: 'Vivaldi', re: /vivaldi/i }, chrome: { nome: 'Chrome', re: /chrome\.exe/i }, 'google chrome': { nome: 'Chrome', re: /chrome\.exe/i },
  edge: { nome: 'Edge', re: /msedge/i }, 'microsoft edge': { nome: 'Edge', re: /msedge/i }, firefox: { nome: 'Firefox', re: /firefox/i },
  'opera gx': { nome: 'Opera GX', re: /opera/i }, opera: { nome: 'Opera', re: /opera/i }, brave: { nome: 'Brave', re: /brave/i }, arc: { nome: 'Arc', re: /\barc\.exe/i }
};
const NAV_RE = '(?:' + Object.keys(NAVS).sort((a, b) => b.length - a.length).join('|') + ')';
const ABRIR_RE = '^(?:du ?du )?(?:(?:oi|ola|opa|ei|por favor|pf|pfv) )*(?:(?:eu )?(?:quero|vou|pode|consegue) )*(?:me )?(?:abrir|abre|abra|entrar|entra|entre|acessar|acessa|acesse|ir|va|vai)\\s+(?:(?:no|na|em|pro|pra|para o|para a)\\s+)?';
function siteCmd(text) {
  const raw = String(text || '').trim().replace(/[.!?]+$/, '');
  const t = X.norm(raw);
  if (!t || t.length > 140) return null;
  let nav = null, resto = t;
  const mn = t.match(new RegExp('^(.+?)\\s+(?:no|na|pelo|pela|com o|com a|usando o|usando a)\\s+(?:navegador\\s+)?(' + NAV_RE + ')$'));
  if (mn) { nav = mn[2]; resto = mn[1]; }
  const m = resto.match(new RegExp(ABRIR_RE + '(.+)$'));
  if (!m) return null;
  let alvo = m[1].trim(), site = false;
  const ms = alvo.match(/^(?:o |a )?(?:site|pagina|pag|portal|endereco|link)\s+(?:oficial\s+)?(?:do |da |de |dos |das )?(.+)$/);
  if (ms) { alvo = ms[1].trim(); site = true; }
  /* endereço com ponto: pega do texto original (o norm troca "." por espaço) */
  const dom = raw.match(/(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)/i);
  if (dom && /\.(?:pdf|exe|txt|png|jpe?g|gif|webp|docx?|xlsx?|pptx?|zip|rar|7z|mp3|mp4|mkv|lnk|bat|cbz|cbr|epub|ini|json|log)$/i.test(dom[1].replace(/\/.*$/, ''))) return null;
  if (dom) return { url: (/^https?:/i.test(dom[0]) ? dom[0] : 'https://' + dom[1]), nome: dom[1].replace(/\/.*$/, ''), nav };
  if (!site && !nav) return null;   // "abrir bleach" sem "site" nem navegador: não é com este comando
  alvo = alvo.replace(/\s+(?:pra mim|por favor|agora)$/, '').trim();
  if (!alvo || alvo.length > 60) return null;
  const k = alvo.replace(/^(?:o|a)\s+/, '').replace(/\s+/g, '');
  const p = PROGS_BUILTIN[k] || PROGS_BUILTIN[alvo];
  if (p && /^https?:/.test(p.abrir || '')) return { url: p.abrir, nome: p.nome, nav };
  if (!site) return null;            // "abrir X no vivaldi" sem "site": só vale para sites conhecidos ou endereços
  const nomeBonito = (String(raw).match(new RegExp('(?:site|p[aá]gina|portal|endere[cç]o|link)\\s+(?:oficial\\s+)?(?:d[oa]s?\\s+|de\\s+)?(.{1,60}?)(?:\\s+(?:no|na|pelo|pela|com o|com a|usando o|usando a)\\s+(?:navegador\\s+)?\\S+(?:\\s+gx)?)?$', 'i')) || [])[1] || alvo;
  return { url: 'https://duckduckgo.com/?q=' + encodeURIComponent('\\' + alvo), nome: nomeBonito.trim(), nav };
}
let _navsInst = null;
/* .exe dos navegadores instalados (registro StartMenuInternet do usuário e da máquina). */
async function navegadoresInstalados() {
  if (_navsInst) return _navsInst;
  const q = (args) => new Promise((ok) => execFile('reg', args, { windowsHide: true, timeout: 6000 }, (e, so) => ok(e ? '' : String(so || ''))));
  const out = [];
  for (const raiz of ['HKCU\\Software\\Clients\\StartMenuInternet', 'HKLM\\SOFTWARE\\Clients\\StartMenuInternet', 'HKLM\\SOFTWARE\\WOW6432Node\\Clients\\StartMenuInternet']) {
    const so = await q(['query', raiz, '/s', '/ve']);
    for (const ln of so.split(/\r?\n/)) {
      const exe = (ln.match(/REG_(?:EXPAND_)?SZ\s+"([^"]+\.exe)"/i) || ln.match(/REG_(?:EXPAND_)?SZ\s+(\S+\.exe)/i) || [])[1];
      if (exe && !out.includes(exe)) { try { if (fs.existsSync(exe)) out.push(exe); } catch (_e) { _avisaErro('executor:480', _e); } }
    }
  }
  _navsInst = out;
  return out;
}
async function runSite(c) {
  let nomeNav = '', usado = false;
  if (c.nav) {
    const n = NAVS[c.nav]; nomeNav = n.nome;
    const exe = (await navegadoresInstalados()).find((e) => n.re.test(e) && !(c.nav === 'opera' && /gx/i.test(e)) );
    if (exe) { try { const ch = spawn(exe, [c.url], { detached: true, stdio: 'ignore' }); ch.on('error', () => shell.openExternal(c.url)); ch.unref(); usado = true; } catch (_e) { _avisaErro('executor:491', _e); } }
  }
  if (!usado) await abreNoNavegador(c.url);
  const onde = c.nav ? (usado ? ' no ' + nomeNav : ' (não achei o ' + nomeNav + ' instalado, usei o navegador padrão)') : '';
  return { msg: 'Abrindo o site ' + (/^(?:o|a|os|as) /i.test(c.nome) ? 'd' : 'do ') + c.nome.replace(/^(?:o|a) /i, (s) => s.toLowerCase()) + onde + '…', humor: 'feliz' };
}

/* ---- Entender o pedido com IA (ai/intencao.js): executa a decisão pelos mesmos comandos de sempre ---- */
async function _execDecisao(d, textoOrig) {
  if (!d) return null;
  const I = require('../ai/intencao');
  if (d.app === 'comando') return await execLocal(d.texto, 'intencao');
  if (d.app === 'site') {
    const nav = d.navegador && NAVS[d.navegador] ? d.navegador : null;
    return await runSite({ url: d.url || 'https://duckduckgo.com/?q=' + encodeURIComponent('\\' + d.nome), nome: d.nome, nav });
  }
  if (d.app === 'leitor') {
    const s = String(d.serie || '').trim().slice(0, 80), v = parseInt(d.volume, 10);
    if (!s) return null;
    windows.openLeitor(s, v >= 1 && v <= 9999 ? v : null);
    return { msg: 'Abrindo ' + s + (v >= 1 && v <= 9999 ? ' volume ' + v : '') + ' no leitor…', humor: 'feliz' };
  }
  if (d.app === 'lembretes') { const r = require('../features/lembrete-interpreta').valida(d); return r ? await _criaLembrete(r) : null; }
  if (d.app === 'varios') {
    const msgs = []; let algum = false;
    for (const it of d.itens || []) {
      const r = await _execDecisao(it, textoOrig);
      if (r) { algum = true; if (r.msg || r.error) msgs.push(r.msg || r.error); }
    }
    return algum ? { msg: msgs.join(' '), humor: 'feliz' } : null;
  }
  if (d.app === 'pergunta') { I.setPendente({ texto: textoOrig, pergunta: d.pergunta, opcoes: d.opcoes }); return { msg: d.pergunta, humor: 'confuso' }; }
  return null;   // conversa: segue para o chat do Du-Du
}
/* Site escolhido pelo cérebro (ai/cerebro.js): mesmo caminho do "abra o site do X no Vivaldi". */
async function abrirSite(d) {
  const nome = String((d && d.nome) || '').trim().slice(0, 60);
  if (!nome) return { error: 'Faltou o nome do site.' };
  const url = typeof d.url === 'string' && /^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][^\s]*)?$/i.test(d.url.trim()) ? d.url.trim() : null;
  const nv = d.navegador ? X.norm(d.navegador) : '';
  return await runSite({ url: url || 'https://duckduckgo.com/?q=' + encodeURIComponent('\\' + nome), nome, nav: NAVS[nv] ? nv : null });
}
/* Atalho instantâneo: frase curta e exata que a barra resolve sozinha, sem gastar uma chamada de IA.
 * Só TESTA (não executa nada). O resto vai para o cérebro, que entende o contexto. */
const ATALHO_RE = /^(?:du ?du )?(?:spotify|mixer|leitor|diario|abrir diario|comandos|todos os comandos|ajuda|tour|status ia|status (?:do |de )?(?:machine learning|aprendizado de maquina|ml)|vram|youtube music|mutar|desmutar|captura de tela|print|volume \d{1,3}|calar|cala a boca|pode falar|pomodoro|sair do modo foco)$/;
/* "quero desenhar um samurai na chuva" / "refs pra desenhar…" / "me ajuda a desenhar…": refs de cada parte direto no Board */
const RE_DESENHAR = /^(?:du ?du[,:]? )?(?:eu )?(?:(?:quero|queria|preciso) desenhar|me ajuda(?:r)? a desenhar|(?:refs?|referencias?) (?:pra|para) desenhar) \S.{2,}/;
/* "uso de memória" / "quanto de ram você está usando" (só "memória" ou "ram" sozinho não conta) */
const _eMemoria = (tNorm) => /^(?:du[ -]?du,? )?(?:(?:ver |mostrar |mostra |me mostra |status (?:da |de )?)?(?:o |a )?(?:uso|consumo|gasto)? ?(?:de |da )?(?:memoria|ram)(?: do du[ -]?du)?|quanto (?:de )?(?:memoria|ram) (?:voce|vc|o du[ -]?du) (?:esta |ta )?(?:usando|gastando|usa|gasta|consome|consumindo))$/.test(tNorm) && !/^(?:du[ -]?du,? )?(?:a |o )?(?:memoria|ram)$/.test(tNorm);
function atalhoRapido(text) {
  const tNorm = X.norm(text).replace(/[.!?]+$/, '').trim();
  if (!tNorm) return false;
  if (ATALHO_RE.test(tNorm) || NOTAS_RE.test(tNorm) || _telaDuDu(tNorm)) return true;
  if (RE_DESENHAR.test(tNorm)) return true;
  /* "uso de memória": antes ia para a IA da nuvem, que respondia sobre VRAM em vez de medir o Du-Du */
  if (_eMemoria(tNorm)) return true;
  /* "quando eu abrir X, faça Y", "gatilhos", "apagar gatilho 2" */
  try { if (require('../features/gatilhos').parse(text)) return true; } catch (_e) { _avisaErro('executor:548', _e); }
  try { if (require('../features/lembra-metas').parse(text)) return true; } catch (_e) { _avisaErro('executor:549', _e); }
  try { if (require('../features/lembra-partidas').parse(text)) return true; } catch (_e) { _avisaErro('executor:550', _e); }
  /* "texto da tela", "traduzir", "corrigir inglês: …", "modo inglês" */
  try { if (require('../features/texto').parse(text)) return true; } catch (_e) { _avisaErro('executor:552', _e); }
  /* tarefas, listas, folga, trabalho e pausas ("tarefa @casa lavar louça", "listas", "feito 2"): comandos exatos, rodam direto */
  try { const g = X.parseGuarda(text); if (g && g.tipo) return true; } catch (_e) { _avisaErro('executor:554', _e); }
  /* "upar atualização" (publicar, só no código-fonte): comando exato; a IA não pode responder no lugar dele */
  try { if (require('../features/release-publisher').parseComando(text)) return true; } catch (_e) { _avisaErro('executor:556', _e); }
  try { if (X.calc(text)) return true; } catch (_e) { _avisaErro('executor:557', _e); }
  try { if (X.parseFoco(text)) return true; } catch (_e) { _avisaErro('executor:558', _e); }
  try {
    const so = X.parseSom(text);
    if (so && (so.tipo === 'mixer' || so.tipo === 'lista')) return true;
    if (so && (so.tipo === 'tocar' || so.tipo === 'parar') && so.q && X.matchSom(String(so.q), mixer.getState().sons)) return true;   // som da pasta do mixer, pelo nome
  } catch (_e) { _avisaErro('executor:563', _e); }
  return false;
}
/* Decide e executa; o que deu certo fica guardado para a mesma frase ser na hora da próxima vez. */
async function _porIntencao(text, extra) {
  const I = require('../ai/intencao');
  const d = await I.decidir(text, extra);
  if (!d) return null;
  const r = await _execDecisao(d, text);
  if (r && !r.error && d.app !== 'pergunta') { if (!d.guardada) I.lembrar(text, d); I.setUltima(text); }
  return r;
}
/* Antes de tudo: resposta a uma pergunta do Du-Du ("o site ou o mangá?") e "não era isso". */
async function _respostaIntencao(text, tNorm) {
  const I = require('../ai/intencao');
  const pd = I.pendente();
  if (pd) {
    I.setPendente(null);
    if (/^(?:nao|nenhum|nenhuma|cancela|cancelar|deixa|deixa pra la|esquece|nada)$/.test(tNorm)) return { msg: 'Beleza, deixei quieto.', humor: 'ok' };
    let esc = null;
    if (/^(?:(?:o|a) )?(?:1|um|uma|primeir[oa])(?: opcao)?$/.test(tNorm)) esc = pd.opcoes[0];
    else if (/^(?:(?:o|a) )?(?:2|dois|duas|segund[oa])(?: opcao)?$/.test(tNorm)) esc = pd.opcoes[1];
    if (esc) {
      const r = await _execDecisao(esc, pd.texto);
      if (r && !r.error) { I.lembrar(pd.texto, esc); I.setUltima(pd.texto); }
      return r || { msg: 'Não consegui fazer isso.', humor: 'confuso' };
    }
    if (tNorm.split(' ').length <= 8 && !I.precisaDecidir(text)) {
      const r = await _porIntencao(pd.texto, 'Você perguntou: "' + pd.pergunta + '". A pessoa respondeu: "' + String(text).slice(0, 120) + '". Escolha a ação certa (não pergunte de novo).');
      if (r) return r;
    }
  }
  const ult = I.ultima();
  if (ult && /^(?:nao )?(?:nao (?:era|e|foi|eh) (?:isso|esse|essa|bem isso)|errou|errado|(?:ta|esta) errado|nao foi isso que eu pedi)$/.test(tNorm)) {
    I.esquecer(ult); I.setUltima(null);
    return { msg: 'Foi mal! Esqueci essa. Me diz de outro jeito que eu tento de novo.', humor: 'triste' };
  }
  return null;
}

/* Telas do Du-Du que se abrem pelo nome. "modos" sozinho também abre (os outros nomes sozinhos podem ser outros comandos). */
const TELAS = [
  [/^(?:os |meus )?modos(?: salvos)?$/, 'os modos', () => windows.openModos()],
  [/^(?:as )?(?:novidades|o que mudou|o que (?:tem|ha) de novo|notas da (?:versao|atualizacao))(?: do du ?du| da atualizacao| da versao)?$/, 'as novidades',
    () => windows.openNovidades(require('./auto-updater').novidadesRecentes(3))],
  [/^(?:as |minhas )?(?:listas? (?:de )?)?tarefas$/, 'as tarefas', () => windows.openTarefas()],
  [/^(?:o )?(?:horario (?:de |da )?)?folga$/, 'o horário de folga', () => windows.openFolga()],
  [/^(?:as |a )?(?:configuracoes|configuracao|config|ajustes)(?: do du ?du)?$/, 'as configurações', () => windows.openConfig()],
  [/^(?:o )?(?:tutorial|guia(?: rapido)?)$/, 'o guia rápido', () => windows.openTutorial()],
  [/^(?:os )?(?:tokens|creditos|tokens e creditos)$/, 'os tokens e créditos', () => windows.openTokens()],
  [/^(?:o )?atalho(?: da barra)?$/, 'o atalho da barra', () => windows.openShortcut()],
  [/^(?:os |meus )?programas(?: mapeados| cadastrados| salvos)?$/, 'os programas mapeados', () => windows.openProgramas()],
  [/^(?:a |minha )?galeria(?: do du ?du| de imagens| de refs?| de referencias)?$/, 'a galeria', () => windows.openGaleria()],
  [/^(?:as )?chaves(?: (?:de|da|das) (?:api|ia|ias))?$/, 'as chaves de IA', () => windows.openSettings()],
  [/^(?:o |a )?(?:tela )?(?:liga ?(?:\/|e|-)? ?desliga|ligar ?(?:\/|e|-)? ?desligar)(?: (?:os |dos |de )?(?:modos|recursos))?$/, 'o Liga/Desliga modos', () => windows.openLigaDesliga()]
];
const SEM_VERBO = new Set(['os modos', 'as novidades', 'os programas mapeados', 'o Liga/Desliga modos', 'as configurações', 'a galeria']);
function _telaDuDu(tNorm) {
  const t = String(tNorm || '').replace(/^(?:du ?du[, ]+)/, '').replace(/[.!?]+$/, '').trim();
  const m = t.match(/^(?:(?:abrir|abre|abra|mostrar|mostra|mostre|ver|exibir|exibe)\s+)(.+)$/);
  const nome = m ? m[1].replace(/^(?:a |o |os |as )?tela (?:de |do |da |dos |das )?/, '') : t;
  for (const [re, rotulo, abre] of TELAS) {
    if (!re.test(nome)) continue;
    if (!m && !SEM_VERBO.has(rotulo)) return null;   // sem "abrir": só os nomes que não confundem com outros comandos
    return { nome: rotulo, abre };
  }
  return null;
}

function abreLeitorCmd(text) {
  const l = leitorCmd(text);
  if (!l) return null;
  /* "abrir X" (com ou sem volume) só vai pro leitor se X for um mangá/PDF da sua biblioteca. Com "ler"/"continuar"
   * continua indo direto. Antes qualquer "abra <coisa>" virava leitor (até "... foco de 25" virava volume 25). */
  const lerVerbo = /^(?:(?:oi|ola|opa|ei|por favor|pf|pfv) )*(?:(?:eu )?(?:quero|vou|pode|consegue) )*(?:me |nos )?(?:ler|le|leia|continuar|continua|continue|retomar|retoma|retome)\b/.test(X.norm(text));
  if (!lerVerbo) {
    let tem = false; try { tem = require('../features/leitor-pdf').temSerie(l.serie); } catch (_e) { _avisaErro('executor:639', _e); }
    if (!tem) return null;
  }
  windows.openLeitor(l.serie, l.vol);
  return { msg: 'Abrindo ' + l.serie + (l.vol ? ' volume ' + l.vol : '') + ' no leitor…', humor: 'feliz' };
}


/* Feedback e reporte de bugs */
async function reportarBug(text) {
  const feedback = require('../features/feedback-webhook');
  const patterns = [
    /^(reportar\s+bug|bug|reclamar|reclama[cç][aã]o|feedback|sugest[aã]o)\s+(.+)$/i
  ];
  /* "mandar log" / "enviar log": relatório de bug só com o log anexado (e onde caiu, se caiu) */
  if (/^(mandar|enviar|manda|envia)\s+(o\s+)?log(s)?(\s+(pro|para o)\s+lucas)?$/i.test(String(text).trim())) {
    const r = await feedback.sendFeedback('mandei o log pelo comando "mandar log"', 'bug');
    return r.ok ? { msg: r.msg, humor: 'feliz' } : { error: r.msg, humor: 'triste' };
  }
  for (const p of patterns) {
    const m = text.match(p);
    if (m && m[2]) {
      const msg = String(m[2] || '').trim();
      const tipo = /^reclam/i.test(m[1]) ? 'reclamar' : (/^(feedback|sugest)/i.test(m[1]) ? 'feedback' : 'bug');   // título/cor do embed no Discord
      const result = await feedback.sendFeedback(msg, tipo);
      return result.ok 
        ? { msg: result.msg, humor: 'feliz' } 
        : { error: result.msg, humor: 'triste' };
    }
  }
  return null;
}

/* ---- Quadro de lembretes (notes.html): roda código na janela já carregada ---- */
/**
 * Abre o quadro (se preciso), espera carregar e roda `js` lá dentro (ou manda o formulário preenchido, `fill`).
 * @returns {Promise<*>} o valor do script, ou null se não deu
 */
function _noQuadro(js, fill) {
  return new Promise((resolve) => {
    let feito = false;
    const fim = (v) => { if (!feito) { feito = true; resolve(v); } };
    try { windows.openNotes(); } catch (_) { return fim(null); }
    const n = windows.getNotes();
    if (!n || n.isDestroyed()) return fim(null);
    const roda = () => {
      if (n.isDestroyed()) return fim(null);
      if (fill) { try { n.webContents.send('cmd:fill', fill); fim(true); } catch (_) { fim(null); } return; }
      n.webContents.executeJavaScript(js, true).then(fim, () => fim(null));
    };
    if (n.webContents.isLoading()) n.webContents.once('did-finish-load', roda); else roda();
    setTimeout(() => fim(null), 8000);
  });
}

/** Cria o lembrete direto no quadro (antes só preenchia o formulário e ele nunca era criado se você não clicasse em Adicionar). */
async function _criaLembrete(r) {
  const LI = require('../features/lembrete-interpreta');
  const res = await _noQuadro('window.lembAdd ? window.lembAdd(' + JSON.stringify(r) + ') : null');
  if (res && res.ok) return { msg: 'Criei o lembrete ' + LI.descreve(r) + '. Está no quadro de lembretes.', humor: 'feliz' };
  await _noQuadro(null, r);   // não deu para criar direto: deixa o formulário preenchido para conferir
  return { msg: 'Preparei o lembrete “' + r.name + '” no quadro para você conferir e clicar em Adicionar.', humor: 'ok' };
}

/* "criar lembrete X", "lembrete X", "novo aviso X" (pedido explícito): se nem o analisador local nem a IA entenderem,
 * abre o formulário com o nome em vez de deixar o pedido cair na conversa com a IA. */
const RE_LEMBRETE_EXPLICITO = /^(?:du ?du[, ]+)?(?:(?:criar|cria|crie|novo|nova|adicionar|adiciona|adicione|anotar|anota|anote|marcar|marca|marque|colocar|coloca|coloque|fazer|faz|faca)\s+(?:um\s+|uma\s+|o\s+)?)?(?:lembrete|aviso|alarme)\b\s*(?:de\s+|para\s+|pra\s+|:\s*)?/i;

/* Apelido e agenda (extras.parseSystem / parseAvisoPontual). Devolve { msg } ou null. */
async function rotasExtras(text) {
  const mn = X.parseSystem(text);
  if (mn && mn.tipo === 'meuNome') {
    if (mn.op === 'definir') { state.set('nomeUsuario', mn.nome.slice(0, 30)); return { msg: 'Pode deixar, vou te chamar de ' + mn.nome.slice(0, 30) + '.', humor: 'feliz' }; }
    if (mn.op === 'esquecer') { state.set('nomeUsuario', ''); return { msg: 'Ok, não uso mais o seu nome.', humor: 'ok' }; }
    const n = state.get('nomeUsuario', ''); return { msg: n ? 'Te chamo de ' + n + '.' : 'Ainda não tenho um apelido para você. Diga “me chama de” e o nome.', humor: 'ok' };
  }
  const av = X.parseAvisoPontual(text, Date.now());
  if (av) {
    if (av.listar) return { msg: 'Os avisos marcados aparecem no quadro de lembretes (“notas”).', humor: 'ok' };
    if (av.cancelar) {   // antes respondia "Cancelei" sem apagar nada
      const r = await _noQuadro('window.lembApagar ? window.lembApagar(' + JSON.stringify(av.cancelar) + ') : null');
      if (!r) return { error: 'Não consegui abrir o quadro de lembretes agora.', humor: 'triste' };
      if (!r.n) return { msg: av.cancelar === 'todos' ? 'Não há avisos únicos marcados.' : 'Não achei “' + av.cancelar + '” no quadro de lembretes.', humor: 'confuso' };
      if (av.cancelar === 'todos') return { msg: 'Cancelei ' + r.n + (r.n === 1 ? ' aviso único' : ' avisos únicos') + '. Os lembretes repetidos continuam (apague cada um pelo nome).', humor: 'ok' };
      return { msg: 'Apaguei “' + (r.nomes[0] || av.cancelar) + '” do quadro de lembretes.', humor: 'ok' };
    }
    if (av.texto && av.ts) {
      const r = require('../features/lembrete-interpreta').local(text);   // aviso único (não repete nos outros dias)
      if (r) return await _criaLembrete(r);
    }
  }
  const g = X.parseGuarda(text);
  if (g) { const r = rotaGuarda(g); if (r) return r; }   // tarefas, folga, trabalho, pausas
  const vz = X.parseVoz(text);
  if (vz) {
    if (vz.teste) return { msg: 'Teste de voz: estou falando.', humor: 'ok' };
    if (vz.creditos) return { msg: 'Veja os créditos da voz no medidor da barra.', humor: 'ok' };
    if (typeof vz.on === 'boolean') { config.set('tts.enabled', vz.on); return { msg: vz.on ? 'Voz ligada.' : 'Voz desligada.', humor: 'ok' }; }
    if (vz.lang) { state.set('voz.lang', vz.lang); return { msg: 'Idioma da voz: ' + vz.lang + '.', humor: 'ok' }; }
    if (vz.tom) { state.set('voz.tom', vz.tom); return { msg: 'Tom da voz: ' + vz.tom + '.', humor: 'ok' }; }
  }
  const dia = X.parseDiario(text);
  if (dia) {
    if (dia.tipo === 'abrir') { windows.openDiario(); return { msg: 'Abri o diário.', humor: 'feliz' }; }
    if (dia.tipo === 'add') { const e = require('../features/diary').anotarRapido(dia.texto); if (!e) { windows.openDiario(); return { msg: 'Abri o diário.', humor: 'ok' }; } return { msg: 'Anotei no diário de hoje.', humor: 'feliz' }; }
    if (dia.tipo === 'auto') { require('../features/diary').autoSet(dia.on !== false); return { msg: 'Diário automático ' + (dia.on === false ? 'desligado' : 'ligado') + '.', humor: 'ok' }; }
    windows.openDiario(); return { msg: 'Abri o diário.', humor: 'feliz' };
  }
  const md = X.parseModo(text);
  if (md && md.nome !== 'modos') {
    /* roda de verdade os itens do modo (antes só abria a janela do editor e dizia "Abri o modo X") */
    const modos = require('../features/modos');
    if (modos.achar(md.nome)) { const r = await modos.rodar(md.nome); return r.error ? { msg: r.error, humor: 'ok' } : { msg: r.msg, humor: 'feliz' }; }
    const ks = Object.keys(modos.ler());
    windows.openModos();
    return { msg: 'Não conheço o modo “' + md.nome + '”.' + (ks.length ? ' Modos: ' + ks.join(', ') + '.' : '') + ' Abri o editor de modos para você criar.', humor: 'ok' };
  }
  const fo = X.parseFoco(text);
  if (fo) {
    if (fo.tipo === 'off') { pomodoro.stop(); return { msg: 'Saí do modo foco.', humor: 'ok' }; }
    pomodoro.start({ focusMinutes: fo.min }); return { msg: 'Modo foco de ' + fo.min + ' min.', humor: 'feliz' };
  }
  return null;
}

/* Tarefas, folga, trabalho e pausas (extras.parseGuarda). */
function rotaGuarda(g) {
  const hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const tarefas = () => state.get('guarda.tarefas', []);
  const TF = () => require('../features/tarefas');
  switch (g.tipo) {
    case 'tList': { const l = TF().dados(); return { msg: l.tarefas.length ? 'Suas tarefas: ' + l.tarefas.map((x, i) => (i + 1) + '. ' + x.t + (x.feito ? ' (feita)' : '')).join(' · ') : 'Você não tem tarefas.', humor: 'ok' }; }
    case 'tAdd': { const r = TF().adicionar(g.texto, { lista: g.lista, rep: g.rep }); return { msg: 'Anotei a tarefa “' + g.texto + '”' + (r.lista ? ' na lista ' + r.lista.nome : '') + (g.rep ? ', todo dia' : '') + '.', humor: 'feliz' }; }
    case 'tFeito': { const x = TF().acharTarefa(g.ref, true); if (!x) return { msg: 'Não achei essa tarefa.', humor: 'erro' }; TF().op({ op: 'feito', id: x.id, v: true }); return { msg: 'Marquei “' + x.texto + '” como feita.', humor: 'feliz' }; }
    case 'tLemb': { const x = TF().acharTarefa(g.ref); if (!x) return { msg: 'Não achei essa tarefa.', humor: 'erro' }; return TF().lemb({ id: x.id, kind: g.kind, target: g.target, start: g.start, end: g.end, every: g.every }).then((r) => ({ msg: r.msg, humor: r.ok ? 'feliz' : 'erro' })); }
    case 'lList': { const d = TF().dados(); return { msg: 'Suas listas: ' + d.listas.map((l) => l.ico + ' ' + l.nome + ' (' + ((n) => n === 1 ? '1 pendente' : n + ' pendentes')(d.tarefas.filter((t) => t.lista === l.id && !t.feito).length) + ')').join(' · '), humor: 'ok' }; }
    case 'lNova': { if (TF().listaPeloNome(g.nome)) return { msg: 'Já existe a lista ' + g.nome + '.', humor: 'ok' }; TF().op({ op: 'lnova', nome: g.nome.charAt(0).toUpperCase() + g.nome.slice(1) }); return { msg: 'Criei a lista ' + g.nome + '.', humor: 'feliz' }; }
    case 'lDel': { const l = TF().listaPeloNome(g.nome); if (!l) return { msg: 'Não achei a lista ' + g.nome + '.', humor: 'erro' }; if (TF().dados().listas.length < 2) return { msg: 'Essa é a única lista; crie outra antes de apagar.', humor: 'ok' }; TF().op({ op: 'ldel', id: l.id }); return { msg: 'Apaguei a lista ' + l.nome + ' (as tarefas dela foram para a primeira lista).', humor: 'ok' }; }
    case 'tDesfaz': { const l = tarefas(), k = String(g.ref).toLowerCase(), x = l.find((t) => t.texto.toLowerCase().includes(k)); if (x) { x.feita = false; state.set('guarda.tarefas', l); } return { msg: x ? 'Reabri “' + x.texto + '”.' : 'Não achei essa tarefa.', humor: 'ok' }; }
    case 'tDel': { const k = String(g.ref).toLowerCase(); state.set('guarda.tarefas', tarefas().filter((t) => !t.texto.toLowerCase().includes(k))); return { msg: 'Removi a tarefa.', humor: 'ok' }; }
    case 'tLimpa': { state.set('guarda.tarefas', g.so === 'feitas' ? tarefas().filter((t) => !t.feita) : []); return { msg: g.so === 'feitas' ? 'Limpei as tarefas feitas.' : 'Limpei todas as tarefas.', humor: 'ok' }; }
    case 'tAbrir': windows.openTarefas(); return { msg: 'Abri as tarefas.', humor: 'feliz' };
    case 'wSet': state.set('trabalho', { dias: g.dias, min: g.min }); return { msg: g.min == null ? 'Tirei o horário de trabalho.' : 'Anotei o começo do trabalho às ' + hm(g.min) + '.', humor: 'feliz' };
    case 'wFim': state.set('trabalhoFim', { dias: g.dias, min: g.min }); return { msg: 'Anotei o fim do trabalho às ' + hm(g.min) + '.', humor: 'feliz' };
    case 'fSet': { const f = state.get('folga', { on: false, horarios: [] }); f.horarios = (f.horarios || []).filter((h) => !(h.dias || []).some((d) => g.dias.includes(d))); if (g.faixa) f.horarios.push({ dias: g.dias, inicio: hm(g.faixa[0]), fim: hm(g.faixa[1]) }); state.set('folga', f); return { msg: g.faixa ? 'Anotei a folga das ' + hm(g.faixa[0]) + ' às ' + hm(g.faixa[1]) + '.' : 'Tirei a folga desses dias.', humor: 'feliz' }; }
    case 'fStatus': { const f = state.get('folga', { horarios: [] }); return { msg: f.horarios && f.horarios.length ? 'Você tem ' + f.horarios.length + ' horário(s) de folga.' : 'Sem horário de folga cadastrado.', humor: 'ok' }; }
    case 'fReset': state.set('folga', { on: false, horarios: [] }); return { msg: 'Folga resetada.', humor: 'ok' };
    case 'fAbrir': windows.openFolga(); return { msg: 'Abri o horário de folga.', humor: 'feliz' };
    case 'pList': { const p = state.get('pausas', []); return { msg: p.length ? 'Pausas: ' + p.map((x) => x.nome).join(', ') : 'Sem pausas cadastradas.', humor: 'ok' }; }
    case 'pAdd': { const p = state.get('pausas', []); p.push({ nome: g.nome || 'Pausa', dias: g.dias, inicio: hm(g.a), fim: hm(g.b) }); state.set('pausas', p); return { msg: 'Anotei a pausa ' + hm(g.a) + ' às ' + hm(g.b) + '.', humor: 'feliz' }; }
    case 'pLimpa': state.set('pausas', []); return { msg: 'Pausas removidas.', humor: 'ok' };
    default: return null;
  }
}

function localRoute(text) {
  const c = localProgramCmd(text); if (c) return { kind: 'program', c };
  const a = localAppCmd(text); if (a) return { kind: 'app', a };
  return null;
}

async function execLocal(text, deIA) {
  const tNorm = X.norm(text);
  // "funções": abre a página com tudo que o Du-Du faz (funcoes.html)
  if (/^(?:du ?du )?(?:funcoes|funcao|o que voce faz|o que você faz|o que sabe fazer|lista de funcoes|lista de funções)$/.test(tNorm)) { windows.openFuncoes(); return { msg: 'Abri a lista das minhas funções.', humor: 'feliz' }; }
  // "quem é você" é conversa: não é comando local. Vai para a IA (aiRouter), como pedido.
  if (/^(?:du ?du )?quem (?:e|eh) (?:voce|vc|tu)\??$/.test(tNorm)) return null;
  // "uso de memória" / "quanto de ram você está usando": RAM de cada parte do Du-Du (só mostra, não fala os números)
  if (_eMemoria(tNorm)) {
    try { return { msg: await require('../features/uso-memoria').texto(), humor: 'ok', semFala: true }; }
    catch (e) { return { error: 'Não consegui medir a memória agora: ' + ((e && e.message) || e) }; }
  }
  // gatilhos: "quando eu abrir o clip studio, liga o modo desenho" (vale só digitado/falado na barra, não dentro de outro gatilho ou modo)
  if (deIA === undefined) {
    let gp = null; try { gp = require('../features/gatilhos').parse(text); } catch (_e) { _avisaErro('executor:813', _e); }
    if (gp) { try { return await require('../features/gatilhos').executar(gp); } catch (e) { return { error: 'Não consegui mexer nos gatilhos: ' + ((e && e.message) || e) }; } }
  }
  // "não fala das metas" / "pode falar das metas" (lembretes das metas do diário)
  { let mp = null; try { mp = require('../features/lembra-metas').parse(text); } catch (_e) { _avisaErro('executor:817', _e); } if (mp) return require('../features/lembra-metas').executar(mp); }
  // "esquece essa partida" / "esquece as derrotas" / "pode lembrar das derrotas" (lembranças citadas nos jogos)
  { let lp = null; try { lp = require('../features/lembra-partidas').parse(text); } catch (_e) { _avisaErro('executor:819', _e); } if (lp) return require('../features/lembra-partidas').executar(lp); }
  // texto: "texto da tela", "traduzir", "corrigir inglês: …", "modo inglês" (vale também dentro de gatilhos e modos)
  { let tp = null; try { tp = require('../features/texto').parse(text); } catch (_e) { _avisaErro('executor:821', _e); }
    if (tp) { try { return await require('../features/texto').executar(tp); } catch (e) { return { error: 'Não consegui: ' + ((e && e.message) || e) }; } } }
  const _daBarra = deIA === undefined;   // digitado/falado na barra (modos passam false; decisões da IA, 'intencao')
  if (_daBarra) {
    const ri = await _respostaIntencao(text, tNorm); if (ri) return ri;
    require('../ai/intencao').setUltima(null);   // "não era isso" vale só para o pedido logo antes
  }

  // "quero desenhar …": a Galeria junta refs de cada parte do pedido no Board e abre o Board
  if (RE_DESENHAR.test(tNorm)) {
    try {
      const r = await require('../features/galeria/queroDesenhar').queroDesenhar(text);
      if (r && r.ok) { windows.openGaleria('', { vista: 'board' }); return { msg: r.msg, humor: 'feliz' }; }
      return { msg: (r && r.msg) || 'Não consegui juntar as refs agora.', humor: 'confuso' };
    } catch (e) { return { error: 'Não consegui juntar as refs: ' + ((e && e.message) || e) }; }
  }

  // "ativar cursor" / "desativar cursor": liga/desliga o switch appearance.cursor (efeito aplicado pelo ipc-registry)
  const cur = X.parseCursor(text);
  if (cur) {
    const rc = await require('../features/cursores').ligar(!!cur.on);   // aplica/restaura de verdade (antes só gravava o switch)
    return { msg: rc.msg, humor: rc.ok ? 'feliz' : 'ok' };
  }

  // "ativar machine learning" / "desativar machine learning": camada opcional de ML local (ai/ml-brain.js)
  const mlCmd = tNorm.match(/^(?:du ?du )?(ativar|ativa|ligar|liga|desativar|desativa|desligar|desliga) (?:o |a )?(?:machine learning|aprendizado de maquina|ml)(?: local)?$/);
  if (mlCmd) {
    const ml = require('../ai/ml-brain');
    const on = /^(?:ativ|lig)/.test(mlCmd[1]) && !/^des/.test(mlCmd[1]);
    ml.setEnabled(on);
    return on
      ? { msg: 'Machine learning local ligado. Estou carregando o modelo em segundo plano (na primeira vez ele é baixado, uns 120 MB).', humor: 'feliz' }
      : { msg: 'Machine learning local desligado e o modelo saiu da memória.', humor: 'ok' };
  }
  if (/^(?:du ?du )?status (?:do |de )?(?:machine learning|aprendizado de maquina|ml)$/.test(tNorm)) {
    const ml = require('../ai/ml-brain');
    return { msg: !ml.isEnabled() ? 'O machine learning local está desligado.' : ml.isReady() ? 'Machine learning local ligado e pronto.' : 'Machine learning local ligado, ainda carregando o modelo.', humor: 'ok' };
  }

  // "status ia": provedor de IA ativo (ai-router)
  if (/^(?:du ?du )?status (?:da |de )?ia$/.test(tNorm)) return statusIa();

  // "quanto tempo falta" / "status do foco": tempo restante do foco, local (sem IA)
  if (/^(?:du ?du )?(?:quanto tempo falta|status do foco|quanto falta do foco|tempo do foco)$/.test(tNorm)) return statusFoco();
  
  // 0. Jogos: sim/não do acompanhamento, modo gamer e comandos do LoL (cartas do Mayhem, silêncio)
  const jogoCmd = gameCoach.handleCommand(text) || lolModule.handleCommand(text);
  if (jogoCmd) return jogoCmd;

  // 1. Calculadora
  const c = X.calc(text);
  if (c) {
    try { clipboard.writeText(c.valor.replace(',', '.')); } catch (e) {}
    return { msg: c.texto + (deIA === 'demo' ? '' : '  (copiado)') };
  }

  // 2. Aparência
  const ap = X.parseAparencia(text);
  if (ap) {
    const r = await runAparencia(ap);
    if (r) return r;
  }

  // 2b. Foco / pomodoro antes do som (senão "modo foco 50" vira volume de um som chamado "modo foco")
  const foco0 = X.parseFoco(text);
  if (foco0) {
    if (foco0.tipo === 'off') { pomodoro.stop(); return { msg: 'Saí do modo foco.', humor: 'ok' }; }
    pomodoro.start({ focusMinutes: foco0.min }); return { msg: 'Modo foco de ' + foco0.min + ' min.', humor: 'feliz' };
  }
  // 2c. Apelido "me chama de X" antes do roteador do sistema (senão cai no default do runSistema)
  const apel = X.parseSystem(text);
  if (apel && apel.tipo === 'meuNome') { const r = await rotasExtras(text); if (r) return r; }
  // 2d. "Veja comigo" antes do som: senão "parar de assistir" vira "parar som" e "veja comigo"
  //     caía no default do runSistema ("Comando do sistema executado.") sem fazer nada.
  if (apel && apel.tipo === 'vejaComigo') return require('../features/watch-together').command(apel);
  // 2e. Modo companheiro antes do som: "desligar modo companheiro" era pego pelo mixer ("Sons parados.")
  //     e "companheiro esquerdo/pequeno" eram reconhecidos mas não faziam nada.
  //     "companheiro nos jogos ligar/desligar": liga o modo companheiro sozinho ao abrir um jogo (padrão: ligado).
  { const ca = X.norm(text).match(/^(?:du ?du )?(?:(ligar|ativar|desligar|desativar|nao abrir|parar de abrir|abrir|abre) )?(?:o )?(?:modo )?(?:companheiro|mascote)(?: automatico)? (?:nos|em|durante os|durante) jogos?(?: (ligar|ligado|ativar|on|desligar|desligado|desativar|off))?$/);
    if (ca) {
      if (!ca[1] && !ca[2]) return { msg: config.get('games.companionAutoOnGame', true) !== false ? 'Eu apareço sozinho quando você abre um jogo. Para não aparecer: “companheiro nos jogos desligar”.' : 'Não apareço sozinho nos jogos. Para aparecer: “companheiro nos jogos ligar”.', humor: 'ok' };
      const on = !/^(?:des|nao|parar|off)/.test(ca[2] || ca[1] || '');
      companion.setAutoNosJogos(on); windows.emitChange();
      return { msg: on ? 'Combinado: quando você abrir um jogo, eu apareço por cima dele. Se não quiser naquele jogo, diga “desligar modo companheiro”.' : 'Combinado: não apareço mais sozinho nos jogos. O modo companheiro continua funcionando quando você liga.', humor: 'ok' };
    } }
  { const cp0 = X.parseCompanheiro(text);
    if (cp0 && cp0.tipo === 'off') { const fc = companion.close() || {}; windows.emitChange(); return { msg: fc.emJogo ? 'Ok, fico escondido e quieto até o fim deste jogo. No próximo eu volto (para não voltar: “companheiro nos jogos desligar”).' : 'Modo companheiro desligado.', humor: 'ok' }; }
    if (cp0 && cp0.tipo === 'on') { companion.open(); windows.emitChange(); return { msg: companion.isOpen() ? 'Modo companheiro ligado.' : 'Liguei o modo companheiro, mas a janela do mascote não abriu. Veja o erros.log.', humor: 'feliz' }; }
    if (cp0 && cp0.tipo === 'side') return { msg: companion.setLayout({ side: cp0.lado }), humor: 'ok' };
    if (cp0 && cp0.tipo === 'size') return { msg: companion.setLayout({ size: cp0.tam }), humor: 'ok' }; }
  // 2f. "isso é um jogo" / "isso não é um jogo" / "jogos que eu adicionei": marca a janela que você está usando
  //     (ou a última antes de abrir a barra) como jogo, sem mexer no config.json à mão.
  { const nj = X.norm(text).replace(/^(?:du ?du )/, '');
    if (/^(?:isso|isto|esse|este|essa|esta)(?: aqui)? nao e(?: um)? jogo$|^nao e(?: um)? jogo$|^(?:desmarcar|tirar|remover)(?: esse| este| isso)?(?: como| dos?)? jogos?$/.test(nj)) {
      const r = await require('../game/game-detector').desmarcarJogo(); return { msg: r.msg, humor: r.ok ? 'ok' : 'confuso' };
    }
    const mj = nj.match(/^(?:(?:isso|isto|esse|este|essa|esta)(?: aqui)? e(?: um| o)? jogo|(?:marcar|marca|marque|adicionar|adiciona|adicione)(?: isso| esse| este)?(?: como)?(?: um)? jogo|(?:adicionar|adiciona|adicione) (?:esse|este) jogo)(?: (?:chamado|que se chama|de nome) (.{1,60}))?$/);
    if (mj) {
      const nm = mj[1] ? (String(text).match(/(?:chamado|que se chama|de nome)\s+(.{1,60})$/i) || [])[1] : '';
      const r = await require('../game/game-detector').marcarJogo({ nome: nm ? nm.replace(/[.!?]+$/, '').trim() : '' }); return { msg: r.msg, humor: r.ok ? 'feliz' : 'confuso' };
    }
    if (/^(?:jogos (?:que eu adicionei|adicionados|marcados|que voce aprendeu)|meus jogos (?:adicionados|marcados)|quais jogos (?:eu adicionei|voce aprendeu))$/.test(nj)) {
      const L = require('../game/game-detector').jogosMarcados();
      return { msg: L.length ? 'Jogos que você me ensinou: ' + L.map((j) => j.nome + ' (' + j.processo + '.exe)').join(', ') + '. Para tirar um: abra ele e diga “isso não é um jogo”.' : 'Você ainda não me ensinou nenhum jogo. Com o jogo aberto, diga “isso é um jogo”.', humor: 'ok' };
    } }
  // 2g. Build de campeão do LoL ("qual a build do Jayce", "runas do jayce no aram", "minha build"): antes caía no
  //     chat livre, que não sabe o patch atual. Valida o nome nos dados da Riot e pesquisa no Google (fontes).
  { const nb = X.norm(text).replace(/^(?:du ?du )/, '');
    const mb = nb.length <= 80 ? nb.match(/^(?:(?:qual|quais)(?: e| sao| seria| seriam)?(?: a| o| as| os)? |me (?:diz|diga|fala|fale|passa|passe|manda|mande|da|de)(?: a| o| as| os)? |(?:como|o que) (?:e|eh|seria)(?: a| o)? )?(?:(?:a )?(minha|meus|minhas) )?(?:(?:melhor(?:es)?|boa|bom) )?(build|runas?|itens?|items?)(?: (?:atual|atuais|boa|melhor))?(?: (?:de|do|da|pro|pra|para|para o|para a|com|com o|com a|no|na))?(?: (.{2,30}?))?(?:(?: (?:no|na|em|pro|pra|jogando))? (aram mayhem|mayhem|aram|arena|urf|ranked|ranqueada|normal|solo|flex|top|mid|meio|jungle|selva|jg|adc|bot|atirador|sup|suporte))?$/) : null;
    if (mb) {
      const foco = /^runa/.test(mb[2]) ? 'runas' : /^ite/.test(mb[2]) ? 'itens' : 'build';
      const atual = !!mb[1] || !mb[3] || /^(?:meu campeao|meu boneco|minha|meu|ele|ela|dele|dela|esse|este|esse campeao|agora|nessa partida|desta partida|dessa partida)$/.test(mb[3]);
      let p = null; try { p = await require('../game/lol-module').partidaAgora(); } catch (_e) { _avisaErro('executor:933', _e); }
      if (atual && !(p && p.campeao)) return { msg: 'De qual campeão? Diga, por exemplo, “build do Jayce” (e “no ARAM” ou “no Mayhem”, se quiser).', humor: 'confuso' };
      const nome = atual ? p.campeao : mb[3], modo = mb[4] || (p && p.modo) || '';   // em partida, vale o modo dela
      const rb = await require('../game/game-knowledge').getBuild(nome, { modo, foco });
      if (rb) return { msg: rb.msg, humor: rb.ok ? 'feliz' : 'confuso' };
      // não é nome de campeão ("build de casa"): segue para os outros comandos e o chat
    } }
  // 3. Som / Mixer
  const so = X.parseSom(text);
  if (so) {
    const r = await runSom(so);
    if (r) return r;
  }

  // 3b. Saldo / tokens da Claude ("saldo da claude 5", "tokens da claude")
  const cl = claudeCmd(text);
  if (cl) return cl;

  // 3b2. Tela: "assistir tela" / "parar de assistir tela" / "olha minha tela" / "status dos comentarios"
  if (/^(?:du ?du )?(?:assistir|assista|assiste) (?:a |minha |na )?tela$/.test(tNorm)) { screenComments.setOn(true); return { msg: 'Pode deixar, vou assistir sua tela e comentar de vez em quando.', humor: 'feliz' }; }
  if (/^(?:du ?du )?(?:parar|para|pare) de (?:assistir|assista|olhar|espiar) (?:a |minha |na )?tela$/.test(tNorm)) { screenComments.setOn(false); return { msg: 'Parei de assistir sua tela.', humor: 'ok' }; }
  const esp = X.parseEspiar(text);
  if (esp) {
    if (esp.agora) {
      const arte = /\b(?:desenho|arte|ilustracao|rascunho|traco|pintura|sketch)\b/.test(tNorm);   // "olha meu desenho": comenta como arte
      screenComments.trigger(arte ? { modo: 'arte' } : undefined).catch(() => {});
      return { msg: arte ? 'Deixa eu ver o seu desenho…' : 'Dando uma olhada na sua tela…', humor: 'feliz' };
    }
    if (esp.ver) { const st = screenComments.status(); return { msg: st.on ? 'Estou assistindo sua tela e comento de vez em quando.' : 'Não estou assistindo sua tela agora.', humor: 'ok' }; }
    if (typeof esp.on === 'boolean') {
      if (esp.min) { state.set('espiar.min', esp.min); state.set('espiar.max', esp.max); }
      screenComments.setOn(esp.on);
      return { msg: esp.on ? 'Ok, vou comentar sua tela de vez em quando.' : 'Parei de comentar sua tela.', humor: 'ok' };
    }
  }

  // 3c. Lista de comandos ("comandos", "lista de comandos", "ajuda", "lista de comandos de som")
  const lcm = listaComandosCmd(text);
  if (lcm) return lcm;

  // 3d0. Leitor e Epic Games Launcher abertos direto: "abrir leitor", "abrir epic games"
  if (/^(?:du ?du )?(?:abrir|abre|abra|iniciar|inicia) (?:o |a )?leitor(?: de (?:manga|mangas|pdf))?$/.test(tNorm)) { windows.openLeitor('', null); return { msg: 'Abri o leitor.', humor: 'feliz' }; }
  // 3d0b. Mini player do YouTube Music e Spotify: antes de "playlist" (que caía em "youtube music")
  if (/^(?:du ?du )?(?:(?:abrir|abre|abra|iniciar|inicia|mostrar|mostra) (?:o |a )?)?(?:youtube music|yt music|ytmusic|youtube music mini player|mini player youtube music|mini player do youtube music)$/.test(tNorm)) { windows.openYtMusic(); return { msg: 'Abri o YouTube Music.', humor: 'feliz' }; }
  // 3d0c. YouTube Music: teclas de mídia reais do Windows (VK_MEDIA_PLAY_PAUSE / NEXT_TRACK / PREV_TRACK) e busca no navegador padrão
  {
    const YT = '(?:youtube music|yt music|ytmusic)';
    const ytm = require('../features/ytmusic-bridge');
    let mm;
    if ((mm = tNorm.match(new RegExp('^(?:du ?du )?(?:(?:tocar|toca|toque|colocar|coloca|ouvir|buscar|busca|procurar|procura|pesquisar|pesquisa)\\s+)(.+?)\\s+(?:no|na|pelo|pela|em)\\s+' + YT + '$'))) ||
        (mm = tNorm.match(new RegExp('^(?:du ?du )?' + YT + '\\s+(?:tocar|toca|toque|buscar|busca|procurar|procura|pesquisar|pesquisa)\\s+(.+)$')))) {
      const r = await ytm.busca(mm[1]);
      return { msg: r.ok ? 'Procurando “' + mm[1].trim() + '” no YouTube Music…' : r.msg, humor: r.ok ? 'feliz' : 'erro' };
    }
    const acao = (n) => tNorm.match(new RegExp('^(?:du ?du )?(?:' + n + ')\\s+(?:a |o |no |na )?(?:musica |faixa )?(?:no |do |na |da )?' + YT + '$|^(?:du ?du )?' + YT + '\\s+(?:' + n + ')$'));
    const pPlay = acao('pausar|pausa|pause|continuar|continua|play|tocar|toca|retomar|retoma');
    const pNext = acao('proxima|proximo|pular|pula|next|avancar|avanca');
    const pPrev = acao('anterior|voltar|volta|previous|prev');
    const cmd = pNext ? 'next' : pPrev ? 'prev' : pPlay ? 'toggle' : '';
    if (cmd) {
      const r = await ytm.command(cmd);
      const ok = { next: 'Próxima faixa no YouTube Music.', prev: 'Faixa anterior no YouTube Music.', toggle: 'Play/pausa no YouTube Music.' }[cmd];
      return { msg: r.ok ? ok : r.msg, humor: r.ok ? 'feliz' : 'erro' };
    }
  }
  if (/^(?:du ?du )?(?:spotify|abrir spotify|abre spotify|abra spotify|iniciar spotify|inicia spotify)$/.test(tNorm)) { windows.openSpotify(); return { msg: 'Abri o Spotify.', humor: 'feliz' }; }

  if (/^(?:du ?du )?(?:abrir|abre|abra|iniciar|inicia) (?:o |a )?epic(?: games?)?(?: launcher)?$/.test(tNorm)) { await shell.openExternal('com.epicgames.launcher://store'); return { msg: 'Abrindo o Epic Games Launcher…', humor: 'animado' }; }

  // 3d. Quadro de notas / lembretes ("notas", "abrir lembretes")
  const ntm = notasCmd(text);
  if (ntm) return ntm;

  // 3d2. Lembrete pela barra ("lembrete ler 1h por dia", "me lembre de estudar 14h"):
  //      abre o quadro de notas já com o formulário preenchido (cmd:fill → notes.html fillForm)
  const lmb = X.parseLembrete(text);
  if (lmb && lmb.name) {
    const r = require('../features/lembrete-interpreta').local(text);   // mesmo analisador, com nome arrumado (acentos)
    if (r) return await _criaLembrete(r);
  }

  // 3d2b. Sites ("abra o site do Jovem Nerd no Vivaldi", "abrir jovemnerd.com.br", "abre o youtube no firefox").
  //       Antes iam para o leitor de mangá ("abrir <qualquer coisa>").
  const st = siteCmd(text);
  if (st) return await runSite(st);

  // 3d3. Jogos/programas instalados ANTES do leitor ("abrir rocket league", "jogar hades"): so nome exato; o resto cai no passo 11
  const appCedo = (/^(?:oi |ola |por favor |pf )*(?:(?:eu )?(?:quero|vou|pode|consegue) )*(?:me )?(?:abrir|abre|abra|iniciar|inicia|jogar|joga|jogue)\b/.test(tNorm)) ? localAppCmd(text, { cedo: true }) : null;
  if (appCedo) return await runApp(appCedo);

  // 3d4. Telas do próprio Du-Du ("abrir modos", "abrir tarefas", "modos"...). Antes caíam no passo do leitor e
  //      viravam "Abrindo modos no leitor…" (abria o leitor de mangá procurando uma série chamada "modos").
  const tela = _telaDuDu(tNorm);
  if (tela) { tela.abre(); return { msg: 'Abri ' + tela.nome + '.', humor: 'feliz' }; }

  // 3e. Leitor de mangá / PDF ("abrir Bleach volume 3")
  const lem = abreLeitorCmd(text);
  if (lem) return lem;

  // 3f0. Tela Liga/Desliga modos ("liga desliga", "liga/desliga modos", "ligar e desligar modos")
  if (/^(?:du ?du )?(?:(?:abrir|abre|abra|mostrar|mostra|ver) (?:a |o )?)?(?:tela (?:de |do )?)?(?:liga ?(?:\/|e|-)? ?desliga|ligar ?(?:\/|e|-)? ?desligar)(?: (?:os |dos |de )?(?:modos|recursos))?$/.test(tNorm)) { windows.openLigaDesliga(); return { msg: 'Abri o Liga/Desliga modos.', humor: 'feliz' }; }

  // 3f. Configurações (onde ficam todos os liga/desliga: escuta "Dudu", comentários de tela e de desenho, companheiro…)
  if (/^(?:du ?du )?(?:(?:abrir|abre|abra|mostrar|mostra|ver) (?:as |a |o )?)?(?:configuracoes|configuracao|config|ajustes|opcoes|preferencias)(?: do du ?du)?$/.test(tNorm)) { windows.openConfig(); return { msg: 'Abri as configurações. Os liga/desliga estão em “Recursos do Du-Du” e “Jogos”.', humor: 'feliz' }; }

  // 4. Diário
  const dia0 = X.parseDiario(text);
  if (dia0) {
    if (dia0.tipo === 'abrir') { windows.openDiario(); return { msg: 'Abri o diário.' }; }
  }

  // 5. Modos (antes: modo desenho — "ligar/desligar comentários de desenho", "ligar/desligar aviso de desenho", "status do desenho")
  { const dz = require('../features/modo-desenho').handleCommand(text); if (dz) return dz; }
  const md = X.parseModo(text);
  if (md) {
    if (md.nome === 'modos') { windows.openModos(); return { msg: 'Abri os modos.' }; }
  }

  // 6. Foco / Pomodoro
  const pmm = X.parsePomodoro(text);
  if (pmm) {
    if (pmm.tipo === 'iniciar') {
      pomodoro.start({ focusMinutes: pmm.foco });
      return { msg: 'Iniciando foco de ' + pmm.foco + ' min.' };
    }
    if (pmm.tipo === 'parar') {
      pomodoro.stop();
      return { msg: 'Foco parado.' };
    }
  }

  // 7. System / PC / Pastas
  const sy = X.parseSystem(text, config.get('folders', {}));
  if (sy) {
    const r = await runSistema(sy);
    if (r) return r;
  }

  // 8. Wallpaper
  const wpa = X.parseWallpaper(text);
  if (wpa) {
    const r = await runWallpaper(wpa);
    if (r) return r;
  }

  // 9. Fechar programa
  const fcr = X.parseFechar(text);
  if (fcr) {
    const rotulo = fcr.q;
    execFile('taskkill', fcr.forcar ? ['/IM', rotulo + '.exe', '/T', '/F'] : ['/IM', rotulo + '.exe', '/T'], { windowsHide: true }, () => {});
    return { msg: 'Tentando fechar ' + rotulo + '…' };
  }

  // 10. Companheiro
  const cpn = X.parseCompanheiro(text);
  if (cpn) {
    /* só fecha a janela do companheiro: o playerWin (sons do Mixer) não é tocado aqui */
    if (cpn.tipo === 'off') { companion.close(); windows.emitChange(); return { msg: 'Modo companheiro desligado.' }; }
    if (cpn.tipo === 'on') { companion.open(); return { msg: 'Modo companheiro ligado.' }; }
  }

  // 10b. Regras do extras.js que não tinham ligação aqui (agenda, folga, tarefas, pausas, voz, diário, modos, apelido, foco)
  // Feedback commands
  const fbk = await reportarBug(text);
  if (fbk) return fbk;

  const todas = await rotasExtras(text);
  if (todas) return todas;

  // 10b2. Pedido de lembrete que os analisadores locais não entenderam ("criar lembrete reunião amanhã às 15h",
  //       "me lembra de tomar remédio depois do almoço"): a IA converte; se não der, um pedido explícito abre o formulário.
  try {
    const LI = require('../features/lembrete-interpreta');
    if (LI.ehPedido(text)) {
      const r = await LI.comIA(text);
      if (r) return await _criaLembrete(r);
      const m = String(text || '').trim().match(RE_LEMBRETE_EXPLICITO);
      if (m) {
        const nome = String(text).trim().slice(m[0].length).replace(/[.!?]+$/, '').trim().slice(0, 60);
        if (nome) {
          await _noQuadro(null, { kind: 'sch', name: nome.charAt(0).toUpperCase() + nome.slice(1), start: '09:00', end: '21:00', every: 60 });
          return { msg: 'Não entendi o horário de “' + nome + '”. Abri o quadro de lembretes com o nome preenchido: ajuste o horário e clique em Adicionar.', humor: 'confuso' };
        }
      }
    }
  } catch (e) { console.error('[lembrete]', e && e.message); }

  // 10c. Publicar atualização no GitHub (desenvolvedor)
  try {
    const publisher = require('../features/release-publisher');
    const pubResult = await publisher.handleCommand(text);
    if (pubResult) return pubResult;
  } catch (_) {
    // release-publisher não disponível ou falhou: ignora
  }

  // 11. Programas e sites conhecidos com frase certinha ("pesquisar gatos no youtube", "abrir twitch")
  const lpc = localProgramCmd(text);
  if (lpc) return await runProgram(lpc);

  // 11b. Nenhuma regra entendeu com certeza e parece pedido de ação: a IA escolhe o que fazer
  //      (lista fechada de ações, ai/intencao.js). Antes caía na busca solta de apps ou no papo.
  if (_daBarra) {
    try {
      const I = require('../ai/intencao');
      if (I.precisaDecidir(text)) { const r = await _porIntencao(text); if (r) return r; }
    } catch (e) { console.error('[intencao]', e && e.message); }
  }

  // 11c. Busca solta de jogos e programas instalados
  const lap = localAppCmd(text);
  if (lap) return await runApp(lap);

  return null;
}

module.exports = { execLocal, abrirSite, atalhoRapido };
