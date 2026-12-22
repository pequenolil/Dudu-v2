'use strict';
/**
 * @module game-launcher
 * @description Descoberta e abertura de jogos/programas instalados no Windows.
 *
 * Fontes (mesma ideia do main.js antigo, ampliada):
 *   - Steam: libraryfolders.vdf + appmanifest_*.acf  -> steam://rungameid/<id>
 *   - Epic Games: C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests\*.item
 *                 -> com.epicgames.launcher://apps/<ns>%3A<item>%3A<app>?action=launch&silent=true
 *   - Atalhos .lnk e .url (Área de Trabalho do usuário e Pública, Menu Iniciar
 *     do usuário e comum, pastas "folders" do config). Atalhos .url com
 *     steam://rungameid/252950 são abertos pelo protocolo.
 *   - Registro: HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall e
 *     WOW6432Node (DisplayName / InstallLocation) + HKCU.
 *   - Fallback direto para RocketLeague.exe (Epic/Steam/registro) e steam://rungameid/252950.
 *
 * Public surface:
 *   appsIndex()   -> Array<{ nome, key, steam|epic|lnk|exe|dir, rank }>  (síncrono, em cache)
 *   warm()        -> Promise<void>  (varre o registro em segundo plano; cache de 10 min)
 *   find(q, opts) -> entrada | null  (opts.estrito: só nome exato / apelido)
 *   run(entrada)  -> Promise<{ msg, humor? }>
 */
const { spawn, execFile } = require('child_process');
const fs   = require('fs');
const path = require('path');
const { shell, app } = require('electron');
const config = require('../config-store');
const X = require('../utils/extras');

const WIN_ROOT = process.env.ProgramData || 'C:\\ProgramData';
const keyOf = (s) => X.norm(s).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const uerr = (msg) => Object.assign(new Error(msg), { user: true });

const ROCKET_STEAM_ID = '252950';
const ALIASES = { rl: 'rocket league', rocket: 'rocket league', 'rocket l': 'rocket league',
  'programa de animacao': 'animatrix', 'app de animacao': 'animatrix', 'bancada animacao': 'animatrix', 'bancada de animacao': 'animatrix', bancada: 'animatrix' };
/* nome falado → nomes preferidos, nessa ordem, quando existem no PC. "clip studio" bate exatamente com o
 * atalho "CLIP STUDIO" (o hub/launcher da Celsys), mas quem pede quer o programa de desenho. */
const PREFERE = {
  'clip studio': ['clip studio paint', 'clip studio paint ex', 'clip studio paint pro'],
  clip: ['clip studio paint', 'clip studio paint ex', 'clip studio paint pro'],
  csp: ['clip studio paint', 'clip studio paint ex', 'clip studio paint pro']
};
const IGNORAR_NOME = /desinstal|uninstall|leia-?me|readme|manual|ajuda|\bhelp\b|licen[cç]a|license/i;
const IGNORAR_REG = /redistributable|runtime|visual c\+\+|\.net |directx|driver|update|hotfix|security|sdk\b|vulkan|physx|openal|microsoft edge|webview2|nvidia|realtek|intel\(r\)|windows (?:software|driver)/i;

let _appsCache = null, _appsAt = 0, _knownSaved = '';
let _regApps = [], _regAt = 0, _regP = null;

/* ------------------------------------------------------------------ */
/*  Steam                                                              */
/* ------------------------------------------------------------------ */

function steamLibs() {
  const roots = [];
  const add = (p) => {
    try {
      if (p && fs.existsSync(path.join(p, 'steamapps')) && !roots.some((r) => r.toLowerCase() === String(p).toLowerCase())) roots.push(p);
    } catch (_) {}
  };
  const c = config.get('steamPath', ''); if (c) add(String(c));
  try {
    const o = require('child_process').execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { timeout: 2500, windowsHide: true }).toString();
    const m = o.match(/SteamPath\s+REG_SZ\s+(.+)/); if (m) add(path.normalize(m[1].trim()));
  } catch (_) {}
  ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam'].forEach(add);
  for (const r of roots.slice()) {
    try {
      const v = fs.readFileSync(path.join(r, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of v.matchAll(/"path"\s+"([^"]+)"/g)) add(path.normalize(m[1].replace(/\\\\/g, '\\')));
    } catch (_) {}
  }
  return roots;
}

function scanSteam() {
  const out = [], vistos = new Set();
  for (const r of steamLibs()) {
    let files = []; try { files = fs.readdirSync(path.join(r, 'steamapps')); } catch (_) { continue; }
    for (const f of files) {
      if (!/^appmanifest_\d+\.acf$/i.test(f)) continue;
      try {
        const t = fs.readFileSync(path.join(r, 'steamapps', f), 'utf8');
        const id = (t.match(/"appid"\s+"(\d+)"/) || [])[1], nome = (t.match(/"name"\s+"([^"]+)"/) || [])[1];
        if (id && nome && !vistos.has(id) && !/redistributable|steamworks|steam linux runtime|proton|\bsdk\b|dedicated server|soundtrack/i.test(nome)) {
          vistos.add(id); out.push({ id, nome });
        }
      } catch (_) {}
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  Epic Games                                                         */
/* ------------------------------------------------------------------ */

function scanEpic() {
  const out = [];
  const dir = path.join(WIN_ROOT, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  let files = []; try { files = fs.readdirSync(dir); } catch (_) { return out; }
  for (const f of files) {
    if (!/\.item$/i.test(f)) continue;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, ''));
      if (!j.DisplayName || !j.AppName || j.bIsIncompleteInstall) continue;
      const parts = [j.CatalogNamespace, j.CatalogItemId, j.AppName];
      const id = parts.every((x) => typeof x === 'string' && x)
        ? parts.map(encodeURIComponent).join('%3A') : encodeURIComponent(String(j.AppName));
      let exe = '';
      try { if (j.InstallLocation && j.LaunchExecutable) exe = path.join(j.InstallLocation, j.LaunchExecutable); } catch (_) {}
      out.push({ nome: String(j.DisplayName), uri: 'com.epicgames.launcher://apps/' + id + '?action=launch&silent=true', exe });
    } catch (_) {}
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  Atalhos .lnk / .url                                                */
/* ------------------------------------------------------------------ */

/** Lê a linha URL= de um atalho .url (InternetShortcut). */
function _urlDoAtalho(p) {
  try {
    const t = fs.readFileSync(p, 'utf8');
    const m = t.match(/^URL=(.+)$/mi);
    return m ? m[1].trim() : '';
  } catch (_) { return ''; }
}

function scanAtalhos(dirs) {
  const out = [], seen = new Set();
  const walk = (d, depth) => {
    let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 3) walk(p, depth + 1); continue; }
      const m = e.name.match(/\.(lnk|url)$/i);
      if (!m) continue;
      const nome = e.name.replace(/\.(lnk|url)$/i, '');
      if (IGNORAR_NOME.test(nome)) continue;
      const ext = m[1].toLowerCase();
      const k = keyOf(nome);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push({ nome, path: p, ext, url: ext === 'url' ? _urlDoAtalho(p) : '' });
    }
  };
  (dirs || []).filter(Boolean).forEach((d) => walk(d, 0));
  return out;
}

function pastasApps() {
  const dirs = [
    path.join(WIN_ROOT, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    process.env.APPDATA ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : '',
    (() => { try { return app.getPath('desktop'); } catch (_) { return ''; } })(),
    process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'Desktop') : '',
    process.env.PUBLIC ? path.join(process.env.PUBLIC, 'Desktop') : ''
  ];
  const cfg = config.get('folders', {});
  if (cfg && typeof cfg === 'object') for (const k of Object.keys(cfg)) if (typeof cfg[k] === 'string') dirs.push(cfg[k]);
  return dirs;
}

/* ------------------------------------------------------------------ */
/*  Registro do Windows (DisplayName / InstallLocation)                 */
/* ------------------------------------------------------------------ */

const REG_KEYS = [
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
];

function _regQuery(key) {
  return new Promise((resolve) => {
    try {
      execFile('reg', ['query', key, '/s'], { windowsHide: true, timeout: 15000, maxBuffer: 64 * 1024 * 1024, encoding: 'latin1' },
        (err, out) => resolve(String(out || '')));
    } catch (_) { resolve(''); }
  });
}

function _parseReg(txt) {
  const out = [];
  let cur = null;
  const flush = () => {
    if (cur && cur.nome && cur.dir && !IGNORAR_REG.test(cur.nome) && !IGNORAR_NOME.test(cur.nome)) out.push(cur);
    cur = null;
  };
  for (const raw of String(txt).split(/\r?\n/)) {
    if (/^HKEY_/i.test(raw)) { flush(); cur = { nome: '', dir: '' }; continue; }
    const m = raw.match(/^\s+(DisplayName|InstallLocation)\s+REG_(?:EXPAND_)?SZ\s+(.*)$/);
    if (!m || !cur) continue;
    if (m[1] === 'DisplayName') cur.nome = m[2].trim();
    else cur.dir = m[2].trim().replace(/^"|"$/g, '').replace(/[\\/]+$/, '');
  }
  flush();
  return out;
}

/** Varre as chaves Uninstall (HKLM, WOW6432Node, HKCU). Só devolve entradas com pasta existente. */
async function scanRegistry() {
  const res = await Promise.all(REG_KEYS.map(_regQuery));
  const out = [], seen = new Set();
  for (const txt of res) {
    for (const e of _parseReg(txt)) {
      const k = keyOf(e.nome);
      if (!k || seen.has(k)) continue;
      try { if (!fs.existsSync(e.dir)) continue; } catch (_) { continue; }
      seen.add(k); out.push(e);
    }
  }
  return out;
}

/** Atualiza o cache do registro em segundo plano (cache de 10 min). Nunca rejeita. */
function warm() {
  if (_regP) return _regP;
  if (_regApps.length && Date.now() - _regAt < 10 * 60000) return Promise.resolve();
  _regP = scanRegistry().then((r) => { _regApps = r; _regAt = Date.now(); _appsCache = null; })
    .catch(() => {})
    .then(() => { _regP = null; });
  return _regP;
}

/* ------------------------------------------------------------------ */
/*  Rocket League: fallback direto                                      */
/* ------------------------------------------------------------------ */

function rocketFallback() {
  const cands = [];
  for (const e of scanEpic()) {
    if (!/rocket ?league/i.test(e.nome) || !e.exe) continue;
    cands.push(path.join(path.dirname(e.exe), 'RocketLeague.exe'));   // o manifesto aponta o Launcher.exe: prefere o jogo direto
    cands.push(e.exe);
  }
  for (const r of steamLibs()) cands.push(path.join(r, 'steamapps', 'common', 'rocketleague', 'Binaries', 'Win64', 'RocketLeague.exe'));
  cands.push('C:\\Program Files\\Epic Games\\rocketleague\\Binaries\\Win64\\RocketLeague.exe');
  cands.push('C:\\Program Files (x86)\\Epic Games\\rocketleague\\Binaries\\Win64\\RocketLeague.exe');
  for (const a of _regApps) if (/rocket ?league/i.test(a.nome)) cands.push(path.join(a.dir, 'Binaries', 'Win64', 'RocketLeague.exe'));
  for (const p of cands) {
    try { if (p && fs.existsSync(p)) return { nome: 'Rocket League', key: 'rocket league', exe: p, rank: 1 }; } catch (_) {}
  }
  if (steamLibs().length) return { nome: 'Rocket League', key: 'rocket league', steam: ROCKET_STEAM_ID, rank: 4 };
  return null;
}

/* ------------------------------------------------------------------ */
/*  Índice e busca                                                     */
/* ------------------------------------------------------------------ */

let _idxTeste = null;   // só os testes trocam o índice (tests/launcher-janelas.js)
function appsIndex() {
  if (_idxTeste) return _idxTeste;
  if (_appsCache && Date.now() - _appsAt < 120000) return _appsCache;
  const idx = [];
  try { for (const g of scanSteam()) idx.push({ nome: g.nome, key: keyOf(g.nome), steam: g.id, rank: 4 }); } catch (_) {}
  try { for (const g of scanEpic()) idx.push({ nome: g.nome, key: keyOf(g.nome), epic: g.uri, exe: g.exe, rank: 3 }); } catch (_) {}
  try { for (const a of scanAtalhos(pastasApps())) idx.push({ nome: a.nome, key: keyOf(a.nome), lnk: a.path, ext: a.ext, url: a.url, rank: 2 }); } catch (_) {}
  for (const a of _regApps) idx.push({ nome: a.nome, key: keyOf(a.nome), dir: a.dir, rank: 1 });
  try { const ax = animatrixExe(); if (ax) idx.push({ nome: 'Animatrix', key: 'animatrix', exe: ax, rank: 5 }); } catch (_) {}   // não tem atalho no Iniciar nem no registro
  _appsCache = idx; _appsAt = Date.now();
  try {   // o voz-amigos.py usa esta lista para reconhecer melhor os nomes dos jogos
    const names = idx.filter((a) => a.steam || a.epic).map((a) => a.nome).slice(0, 40).join('\n');
    if (names !== _knownSaved) {
      fs.writeFileSync(path.join(app.getPath('userData'), 'apps-conhecidos.txt'), names, 'utf8'); _knownSaved = names;
    }
  } catch (_) {}
  return idx;
}

/**
 * Procura um app/jogo pelo nome.
 * @param {string} q
 * @param {{ estrito?: boolean, semVerbo?: boolean }} [opts]  estrito: só nome exato ou apelido
 * @returns {object|null}
 */
function find(q, opts = {}) {
  q = keyOf(q);
  if (!q) return null;
  if (ALIASES[q]) q = ALIASES[q];
  
  // 1. Prioridade: programasCustom do config (mapeamentos manuais)
  try {
    const programas = config.get('programs', {});
    for (const [apelido, caminho] of Object.entries(programas)) {
      if (keyOf(apelido) === q) {
        return { nome: apelido, key: q, exe: caminho, rank: 999 };
      }
    }
  } catch (_) {}
  
  const idx = appsIndex();
  let hit = [];
  for (const pref of PREFERE[q] || []) {   // exato, ou com versão no fim ("clip studio paint ver 4 0")
    hit = idx.filter((a) => a.key === pref);
    if (!hit.length) hit = idx.filter((a) => a.key.startsWith(pref + ' ')).sort((a, b) => a.key.length - b.key.length).slice(0, 1);
    if (hit.length) break;
  }
  if (!hit.length) hit = idx.filter((a) => a.key === q);
  if (!hit.length && !opts.estrito && q.length >= (opts.semVerbo ? 4 : 6)) {
    const s = idx.filter((a) => a.key.startsWith(q + ' '));
    if (s.length && new Set(s.map((a) => a.key)).size === 1) hit = s;
  }
  if (!hit.length && !opts.estrito && q.length >= 4) {
    const s = idx.filter((a) => (' ' + a.key + ' ').includes(' ' + q + ' ')).sort((a, b) => a.key.length - b.key.length);
    if (s.length) hit = [s[0]];
  }
  if (!hit.length && q === 'rocket league') return rocketFallback();
  if (!hit.length) return null;
  hit.sort((a, b) => (b.rank || 0) - (a.rank || 0));   // o mesmo jogo pode estar na Steam/Epic e no Menu Iniciar
  return hit[0];
}

/* ------------------------------------------------------------------ */
/*  Abrir                                                              */
/* ------------------------------------------------------------------ */

/** Escolhe o .exe mais provável dentro da pasta de instalação (até 2 níveis). */
function _pickExe(dir, nome) {
  const k = keyOf(nome), words = k.split(' ').filter((w) => w.length > 2);
  const cands = [];
  const walk = (d, depth) => {
    let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (depth < 2) walk(p, depth + 1); continue; }
      if (!/\.exe$/i.test(e.name) || /unins|uninst|setup|crash|report|redist|vcredist|dxsetup|helper|updater|installer|prereq|cef|elevate/i.test(e.name)) continue;
      let size = 0; try { size = fs.statSync(p).size; } catch (_) {}
      const base = keyOf(e.name.replace(/\.exe$/i, ''));
      const score = (base === k ? 100 : 0) + words.filter((w) => base.includes(w)).length * 10 + (depth === 0 ? 2 : 0);
      cands.push({ p, score, size });
    }
  };
  walk(dir, 0);
  cands.sort((a, b) => b.score - a.score || b.size - a.size);
  return cands.length ? cands[0].p : '';
}

/* Animatrix (programa de animação do amigo do Lucas, Godot): fica solto em C:\Animatrix, sem atalho nem instalador.
 * Caminho em quadros.animatrix (o mesmo que a janela de quadros usa). O Godot só abre se o .exe tiver o MESMO nome do
 * .pck ao lado (Animatrix.exe sem Animatrix.pck dá "Couldn't load project data"): prefere o .exe que tem o .pck dele. */
function animatrixExe() {
  let cfg = ''; try { cfg = String(config.get('quadros.animatrix', '') || ''); } catch (_) {}
  const existe = (c) => { try { return !!c && /\.exe$/i.test(c) && fs.statSync(c).isFile(); } catch (_) { return false; } };
  const temPck = (c) => { try { return fs.statSync(c.replace(/\.exe$/i, '.pck')).isFile(); } catch (_) { return false; } };
  const irmao = cfg ? path.join(path.dirname(cfg), 'BancadaAnimacao.exe') : '';   // mesmo que a config aponte o renomeado
  const cands = [cfg, irmao, 'C:\\Animatrix\\BancadaAnimacao.exe', 'C:\\Animatrix\\Animatrix.exe'].filter(existe);
  return cands.find(temPck) || cands[0] || '';
}

function _spawnExe(exe) {
  const ch = spawn(exe, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) });
  ch.on('error', () => {}); ch.unref();
}

/** Abre o que foi encontrado: Riot, Steam, Epic, .url (steam://), .lnk, .exe ou pasta de instalação. */
async function run(a) {
  if (a.riot) {
    let exe = '';
    try {
      const j = JSON.parse(fs.readFileSync(path.join(WIN_ROOT, 'Riot Games', 'RiotClientInstalls.json'), 'utf8').replace(/^\uFEFF/, ''));
      exe = j.rc_default || j.rc_live || '';
    } catch (_) {}
    if (!exe || !fs.existsSync(exe)) exe = ['C:\\Riot Games\\Riot Client\\RiotClientServices.exe'].find((x) => fs.existsSync(x)) || '';
    if (!exe) throw uerr('Não encontrei o Riot Client. Se o jogo estiver em outra pasta, ponha o caminho em "programas" no config.json.');
    const ch = spawn(exe, ['--launch-product=' + a.riot, '--launch-patchline=live'], { detached: true, stdio: 'ignore' });
    ch.on('error', () => {}); ch.unref();
    return { msg: 'Abrindo ' + a.nome + '…', humor: 'animado' };
  }
  if (a.steam && /^\d+$/.test(a.steam)) {
    await shell.openExternal('steam://rungameid/' + a.steam);
    return { msg: 'Abrindo ' + a.nome + ' (Steam)…', humor: 'animado' };
  }
  if (a.epic) {
    await shell.openExternal(a.epic);
    return { msg: 'Abrindo ' + a.nome + ' (Epic)…', humor: 'animado' };
  }
  if (a.lnk) {
    if (a.ext === 'url' && /^(?:steam|com\.epicgames\.launcher|uplay|origin2?|battlenet|goggalaxy):/i.test(a.url || '')) {
      await shell.openExternal(a.url);
      return { msg: 'Abrindo ' + a.nome + '…', humor: 'animado' };
    }
    const err = await shell.openPath(a.lnk);
    if (err) throw uerr('Não consegui abrir ' + a.nome + '.');
    return { msg: 'Abrindo ' + a.nome + '…' };
  }
  if (a.exe && fs.existsSync(a.exe)) { _spawnExe(a.exe); return { msg: 'Abrindo ' + a.nome + '…', humor: 'animado' }; }
  if (a.dir) {
    const exe = _pickExe(a.dir, a.nome);
    if (exe) { _spawnExe(exe); return { msg: 'Abrindo ' + a.nome + '…' }; }
    const err = await shell.openPath(a.dir);
    if (err) throw uerr('Não consegui abrir ' + a.nome + '.');
    return { msg: 'Não achei o executável de ' + a.nome + '; abri a pasta de instalação.' };
  }
  throw uerr('Não sei como abrir ' + a.nome + '.');
}

/* ------------------------------------------------------------------ */
/*  Pastas de jogos instalados (modo gamer: detectar jogo fora da lista) */
/* ------------------------------------------------------------------ */

let _pastasJogo = null, _pastasAt = 0;

/** Pastas onde ficam jogos: bibliotecas da Steam, instalações da Epic e pastas padrão de lojas. Cache de 10 min. */
function pastasDeJogos() {
  if (_pastasJogo && Date.now() - _pastasAt < 10 * 60000) return _pastasJogo;
  const out = new Set();
  const add = (d) => { try { if (d) out.add(path.normalize(String(d)).toLowerCase().replace(/[\\/]+$/, '') + path.sep); } catch (_) {} };
  for (const r of steamLibs()) add(path.join(r, 'steamapps', 'common'));
  for (const e of scanEpic()) { if (e.exe) add(path.dirname(e.exe)); }
  for (const raiz of [process.env.SystemDrive || 'C:', 'D:', 'E:']) {
    add(path.join(raiz + '\\', 'Riot Games'));
    add(path.join(raiz + '\\', 'XboxGames'));
    add(path.join(raiz + '\\', 'Program Files', 'Epic Games'));
    add(path.join(raiz + '\\', 'Program Files (x86)', 'GOG Galaxy', 'Games'));
    add(path.join(raiz + '\\', 'GOG Games'));
    add(path.join(raiz + '\\', 'Program Files', 'EA Games'));
    add(path.join(raiz + '\\', 'Program Files (x86)', 'Ubisoft', 'Ubisoft Game Launcher', 'games'));
  }
  _pastasJogo = Array.from(out); _pastasAt = Date.now();
  return _pastasJogo;
}

/** O executável está dentro de uma pasta de jogos instalados? */
function ehExeDeJogo(exePath) {
  const p = String(exePath || '').toLowerCase();
  if (!p) return false;
  return pastasDeJogos().some((d) => p.startsWith(d));
}

/* Comando de VOZ que não bateu com nada: o Whisper às vezes escreve o nome do jogo meio errado
 * ("Bala tro", "Balatru", "Rocket Liga"). Procura o app/jogo de nome mais parecido (distância de edição
 * pequena, ignorando espaços). Só para jogos/apps da Steam, Epic e atalhos; frase longa não entra. */
function _dist(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let p = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const c = [i];
    for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = c;
  }
  return p[n];
}
function findVoz(texto) {
  let q = keyOf(texto).replace(/^(?:du ?du )?(?:(?:abrir|abre|abra|abri|abro|iniciar|inicia|inicie|jogar|joga|jogue|bora jogar|vamos jogar|quero jogar|executar|roda|rodar)\s+)?(?:(?:o|a|um|uma|no|na)\s+)?/, '').trim();
  if (q.length < 4 || q.split(' ').length > 4) return null;
  const exato = find(q, { semVerbo: true });
  if (exato) return exato;
  const qs = q.replace(/ /g, '');
  let melhor = null, md = 99;
  for (const a of appsIndex()) {
    const k = a.key.replace(/ /g, ''); if (!k || k.length < 4) continue;
    const cand = [k];
    const pal = a.key.split(' '); if (pal.length > 1) cand.push(pal.slice(0, 2).join(''));   // "rocket league" ~ "rocket"
    for (const c of cand) {
      if (Math.abs(c.length - qs.length) > 3) continue;
      const d = _dist(qs, c), lim = Math.max(1, Math.floor(c.length * 0.25));
      if (d <= lim && (d < md || (d === md && (a.rank || 0) > ((melhor && melhor.rank) || 0)))) { md = d; melhor = a; }
    }
  }
  return melhor;
}

module.exports = {
  pastasDeJogos, ehExeDeJogo, findVoz,
  appsIndex, warm, find, run, keyOf, animatrixExe,
  scanSteam, scanEpic, scanAtalhos, scanRegistry, rocketFallback, pastasApps,
  _teste: { setIndex: (l) => { _idxTeste = l || null; } }
};
