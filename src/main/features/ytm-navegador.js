'use strict';
/**
 * @module features/ytm-navegador
 * @description YouTube Music numa janela própria do navegador do usuário, controlada SÓ por ela.
 *
 * Por quê: as teclas de mídia do Windows vão para o navegador inteiro, e o navegador escolhe a aba (às vezes
 * outro vídeo do YouTube). Aqui o Du-Du abre o navegador PADRÃO do usuário (se for Chromium: Chrome, Edge,
 * Brave, Opera, Vivaldi; se for Firefox, cai no Chrome/Edge instalado) com um perfil separado
 * (<userData>/ytm-navegador) e a porta de controle local (DevTools, só 127.0.0.1). O login do Google funciona
 * porque é o navegador de verdade. Os botões e a pesquisa agem só na aba do music.youtube.com desse perfil.
 *
 * Segurança: a porta de controle só existe nesse perfil separado (o navegador normal do usuário não é tocado)
 * e só escuta no próprio PC. A porta é escolhida pelo navegador (--remote-debugging-port=0) e lida do arquivo
 * DevToolsActivePort do perfil.
 *
 * API: disponivel(), abrir(url?), estado(), comando(acao, arg) — acao: toggle | prev | next | seek | busca
 */
const path = require('path');
const fs = require('fs');
const http = require('http');
const { execFile, spawn } = require('child_process');
const { app } = require('electron');
const { WsMini } = require('../utils/ws-mini');

const URL_YTM = 'https://music.youtube.com';
const perfil = () => path.join(app.getPath('userData'), 'ytm-navegador');

/* ProgId do navegador padrão (registro do Windows) -> nome. Só os baseados em Chromium aceitam a porta de controle. */
const CHROMIUM = [
  [/^ChromeHTML/i, 'Chrome'], [/^MSEdgeHTM/i, 'Edge'], [/^BraveHTML/i, 'Brave'],
  [/^Opera/i, 'Opera'], [/^VivaldiHTM/i, 'Vivaldi'], [/^ChromiumHTM/i, 'Chromium']
];

function _reg(args) {
  return new Promise((resolve) => {
    try {
      execFile('reg', args, { windowsHide: true, timeout: 5000 }, (err, out) => resolve(err ? '' : String(out || '')));
    } catch (_) { resolve(''); }
  });
}

function _existe(p) { try { return !!p && fs.statSync(p).isFile(); } catch (_) { return false; } }

/** Chrome/Edge instalados (reserva quando o padrão não serve). */
function _instalados() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  return [
    { nome: 'Chrome', exe: path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe') },
    { nome: 'Chrome', exe: path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe') },
    { nome: 'Chrome', exe: local && path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') },
    { nome: 'Edge', exe: path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe') },
    { nome: 'Edge', exe: path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe') }
  ].filter((n) => _existe(n.exe));
}

let _nav = null;   // { nome, exe, padrao } (cache)
/** Escolhe o navegador: o padrão do usuário se for Chromium; senão Chrome/Edge instalado. */
async function _escolhe() {
  if (_nav && _existe(_nav.exe)) return _nav;
  _nav = null;
  if (process.platform === 'win32') {
    const uc = await _reg(['query', 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice', '/v', 'ProgId']);
    const progId = ((uc.match(/ProgId\s+REG_SZ\s+(\S+)/i) || [])[1] || '').trim();
    const tipo = CHROMIUM.find(([re]) => re.test(progId));
    if (tipo) {
      const cmd = await _reg(['query', 'HKCR\\' + progId + '\\shell\\open\\command', '/ve']);
      const exe = ((cmd.match(/REG_SZ\s+"([^"]+?\.exe)"/i) || cmd.match(/REG_SZ\s+(\S+?\.exe)/i) || [])[1] || '').trim();
      if (_existe(exe)) _nav = { nome: tipo[1], exe, padrao: true };
    }
  }
  if (!_nav) { const r = _instalados()[0]; if (r) _nav = Object.assign({ padrao: false }, r); }
  return _nav;
}

/* ---- HTTP da porta de controle (só 127.0.0.1) ---- */
function _get(porta, caminho, ms) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: porta, path: caminho, timeout: ms || 1500 }, (res) => {
      let d = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { d += c; if (d.length > 2e6) req.destroy(); });
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (_) { resolve(null); } });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

/** Porta de controle da janela do Du-Du, se ela estiver aberta. */
async function _porta() {
  let txt = '';
  try { txt = fs.readFileSync(path.join(perfil(), 'DevToolsActivePort'), 'utf8'); } catch (_) { return null; }
  const porta = parseInt(String(txt).split(/\r?\n/)[0], 10);
  if (!(porta > 0 && porta < 65536)) return null;
  const v = await _get(porta, '/json/version', 1200);
  return v && v.Browser ? porta : null;
}

/** Aba do YouTube Music (ou, sem ela, a primeira página: pode estar no login do Google). */
async function _abas(porta) {
  const l = await _get(porta, '/json/list', 1500);
  const pags = Array.isArray(l) ? l.filter((t) => t && t.type === 'page' && t.webSocketDebuggerUrl) : [];
  return { ytm: pags.find((t) => /^https:\/\/music\.youtube\.com\//i.test(t.url)) || null, qualquer: pags[0] || null };
}

/** Roda JS na aba (Runtime.evaluate) e devolve o valor. */
function _avalia(alvo, expr, ms) {
  return new Promise((resolve, reject) => {
    let ws, feito = false;
    const fim = (err, v) => { if (feito) return; feito = true; clearTimeout(t); try { ws.close(); } catch (_) {} if (err) reject(err); else resolve(v); };
    const t = setTimeout(() => fim(new Error('a janela do YouTube Music não respondeu')), ms || 4000);
    try { ws = new WsMini(alvo.webSocketDebuggerUrl); } catch (e) { return fim(e); }
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true } }));
    ws.onmessage = (m) => {
      let j; try { j = JSON.parse(m.data); } catch (_) { return; }
      if (j.id !== 1) return;
      if (j.error) return fim(new Error(j.error.message || 'erro'));
      const r = j.result || {};
      if (r.exceptionDetails) return fim(new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || 'erro no script'));
      fim(null, r.result ? r.result.value : undefined);
    };
    ws.onerror = (e) => fim(e instanceof Error ? e : new Error('conexão recusada'));
    ws.onclose = () => fim(new Error('conexão fechada'));
  });
}

/* ---- Público ---- */

/** Há navegador que sirva? @returns {Promise<{ok:boolean, nome?:string, padrao?:boolean}>} */
async function disponivel() {
  const n = await _escolhe();
  return n ? { ok: true, nome: n.nome, padrao: n.padrao } : { ok: false };
}

/** Abre a janela (ou traz para a frente / navega para `url`). */
async function abrir(url) {
  const destino = /^https:\/\/music\.youtube\.com(\/|$)/i.test(String(url || '')) ? String(url) : URL_YTM;
  const porta = await _porta();
  if (porta) {
    const { ytm, qualquer } = await _abas(porta);
    const alvo = ytm || qualquer;
    if (alvo) {
      if (url) { try { await _avalia(alvo, 'location.href=' + JSON.stringify(destino) + ';true'); } catch (_) {} }
      await _get(porta, '/json/activate/' + encodeURIComponent(alvo.id), 1500);
      return { ok: true };
    }
    await _get(porta, '/json/new?' + encodeURIComponent(destino), 1500);   // janela aberta sem aba: abre uma
    return { ok: true };
  }
  const nav = await _escolhe();
  if (!nav) return { ok: false, msg: 'Não achei o Chrome nem o Edge para abrir o YouTube Music.' };
  try { fs.mkdirSync(perfil(), { recursive: true }); } catch (_) {}
  try { fs.unlinkSync(path.join(perfil(), 'DevToolsActivePort')); } catch (_) {}   // porta antiga (janela fechada)
  try {
    const p = spawn(nav.exe, [
      '--user-data-dir=' + perfil(), '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
      '--no-first-run', '--no-default-browser-check', '--app=' + destino
    ], { detached: true, stdio: 'ignore', windowsHide: false });
    p.on('error', (e) => console.error('[ytm-navegador] abrir:', e.message));
    p.unref();
  } catch (e) { return { ok: false, msg: 'Não consegui abrir o ' + nav.nome + ': ' + e.message }; }
  for (let i = 0; i < 30; i++) {   // até ~15 s para a porta aparecer
    await new Promise((r) => setTimeout(r, 500));
    if (await _porta()) return { ok: true, nome: nav.nome };
  }
  return { ok: false, msg: 'Abri o ' + nav.nome + ', mas ele não aceitou o controle do Du-Du.' };
}

const JS_ESTADO = '(function(){var m=navigator.mediaSession&&navigator.mediaSession.metadata,v=document.querySelector("video");' +
  'var a=m&&m.artwork&&m.artwork.length?m.artwork[m.artwork.length-1].src:"";' +
  'return{titulo:m?String(m.title||""):"",artista:m?String(m.artist||""):"",capa:String(a||""),' +
  'tocando:!!(v&&!v.paused&&!v.ended),pos:v?+v.currentTime||0:0,dur:v&&isFinite(v.duration)?+v.duration:0}})()';

/** O que está tocando na janela do Du-Du. */
async function estado() {
  const porta = await _porta();
  if (!porta) return { ok: true, aberta: false };
  const { ytm, qualquer } = await _abas(porta);
  if (!ytm) return { ok: true, aberta: true, pronta: false, login: !!(qualquer && /accounts\.google\./i.test(qualquer.url)) };
  try {
    const s = await _avalia(ytm, JS_ESTADO);
    return Object.assign({ ok: true, aberta: true, pronta: true }, s || {});
  } catch (e) { return { ok: false, aberta: true, erro: String((e && e.message) || e) }; }
}

const SEL = { toggle: '#play-pause-button', prev: '.previous-button', next: '.next-button' };

/** Botões e pesquisa: só na aba do YouTube Music da janela do Du-Du (abre a janela se precisar). */
async function comando(acao, arg) {
  if (acao === 'busca') {
    const q = String(arg || '').trim().slice(0, 120);
    if (!q) return { ok: false, msg: 'Digite o que buscar.' };
    return abrir(URL_YTM + '/search?q=' + encodeURIComponent(q));
  }
  const porta = await _porta();
  const alvo = porta ? (await _abas(porta)).ytm : null;
  if (!alvo) { if (acao === 'toggle') return abrir(); return { ok: false, msg: 'A janela do YouTube Music não está aberta.' }; }
  let js;
  if (acao === 'seek') js = '(function(){var v=document.querySelector("video");if(!v)return false;v.currentTime=' + Math.max(0, +arg || 0) + ';return true})()';
  else if (SEL[acao]) {
    js = '(function(){var b=document.querySelector("ytmusic-player-bar ' + SEL[acao] + '")||document.querySelector("' + SEL[acao] + '");if(b){b.click();return true}' +
      (acao === 'toggle' ? 'var v=document.querySelector("video");if(v){if(v.paused)v.play();else v.pause();return true}' : '') + 'return false})()';
  } else return { ok: false, msg: 'Ação não suportada.' };
  try { return { ok: !!(await _avalia(alvo, js)) }; } catch (e) { return { ok: false, msg: String((e && e.message) || e) }; }
}

/** A janela do Du-Du está aberta? (para a voz/barra decidirem entre ela e as teclas de mídia) */
async function aberta() { return !!(await _porta()); }

module.exports = { disponivel, abrir, estado, comando, aberta, URL_YTM };
