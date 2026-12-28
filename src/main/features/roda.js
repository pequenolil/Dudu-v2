'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module roda
 * @description Atalho da roda de programas (ideia do Lucas, 24/12; feita em 27/12). A janela e a lista ficam no
 * windows.js (openRoda / rodaItens). Aqui só o atalho global:
 *   config roda.atalho  — padrão "Alt+Q"; "" desliga
 *   config roda.emJogo  — true deixa o atalho funcionar com jogo aberto (padrão: não, para não atrapalhar)
 */
const PADRAO = 'Alt+Q';   // curto, pedido do Lucas (27/12)
let _registrado = null;
let _gs = () => require('electron').globalShortcut;   // testes trocam
let _emJogo = () => { try { return !!require('../game/game-detector').isActive(); } catch (e) { _avisaErro('roda:13', e); return false; } };

function _config() { return require('../config-store'); }
function atalho() { const a = _config().get('roda.atalho', PADRAO); return typeof a === 'string' ? a.trim() : PADRAO; }

/** O que o atalho faz: abre a roda (fora de jogo, ou em jogo se a pessoa ligou). */
function aoApertar() {
  if (_emJogo() && _config().get('roda.emJogo', false) !== true) return false;
  require('../windows').openRoda();
  return true;
}

/** Registra (ou troca) o atalho. Devolve { ok, atalho, msg }. */
function iniciar() {
  const gs = _gs();
  if (_registrado) { try { gs.unregister(_registrado); } catch (e) { _avisaErro('roda:28', e); } _registrado = null; }
  const a = atalho();
  iniciarUso();
  if (!a) return { ok: true, atalho: '', msg: 'Atalho da roda desligado.' };
  let ok = false;
  try { ok = gs.register(a, aoApertar); } catch (e) { _avisaErro('roda:33', e); ok = false; }
  if (ok) _registrado = a;
  else console.warn('[roda] não consegui usar o atalho ' + a + ' (outro programa já usa?)');
  return { ok, atalho: a, msg: ok ? 'Roda no atalho ' + a + '.' : 'O atalho ' + a + ' já está em uso por outro programa.' };
}
function parar() { pararUso(); if (_registrado) { try { _gs().unregister(_registrado); } catch (e) { _avisaErro('roda:38', e); } _registrado = null; } }

/* ---- 2ª aba da roda: programas do PC escolhidos pela pessoa (config roda.pc = [{ nome, caminho }], até 8) ---- */
const _icones = new Map();   // caminho -> data URL do ícone do Windows
/* até 4 páginas de 8 na aba PC: encheu uma, a roda mostra a próxima página vazia para pôr mais (Lucas, 28/12) */
const MAX_PC = 32;
function pcLer() {
  const v = _config().get('roda.pc', []);
  return (Array.isArray(v) ? v : []).filter((x) => x && typeof x.caminho === 'string' && x.caminho).slice(0, MAX_PC)
    .map((x) => ({ nome: String(x.nome || require('path').win32.basename(x.caminho).replace(/\.(exe|lnk|bat|cmd)$/i, '')).slice(0, 40), caminho: String(x.caminho) }));
}
function pcSalvar(lista) {
  const path = require('path');
  const L = (Array.isArray(lista) ? lista : []).filter((x) => x && typeof x.caminho === 'string' && (path.isAbsolute(x.caminho) || path.win32.isAbsolute(x.caminho))).slice(0, MAX_PC)
    .map((x) => ({ nome: String(x.nome || path.win32.basename(x.caminho).replace(/\.(exe|lnk|bat|cmd)$/i, '')).trim().slice(0, 40), caminho: x.caminho }));
  _config().set('roda.pc', L);
  /* pôr de volta à mão tira da lista dos escondidos */
  const esc = _escondidos(), tinha = esc.size; L.forEach((x) => esc.delete(String(x.caminho).toLowerCase()));
  if (esc.size !== tinha) _config().set('roda.pcEscondidos', [...esc]);
  return pcLer();
}
/* programas tirados da roda que vinham da lista automática ("mais usados"): não voltam sozinhos (28/12, Lucas: "não consigo tirar os apps da segunda página") */
function _escondidos() { const v = _config().get('roda.pcEscondidos', []); return new Set((Array.isArray(v) ? v : []).map((s) => String(s).toLowerCase())); }
/* ---- programas mais usados (pedido do Lucas, 27/12): a cada minuto anota o programa em primeiro plano (só o nome e o
 * caminho do .exe, nada da janela). A 2ª aba mostra os escolhidos e completa até 8 com os mais usados (config roda.pcAuto). ---- */
const IGNORA = /^(?:explorer|electron|du-?du.*|dudu.*|shellexperiencehost|startmenuexperiencehost|searchhost|searchapp|lockapp|applicationframehost|textinputhost|dwm|taskmgr|systemsettings|rundll32|powershell|cmd|conhost|windowsterminal|openwith|pickerhost)$/i;
let _uso = null, _usoT = null, _usoSujo = 0;
let _frente = () => require('../capture/window-detect').getForegroundWindow({ timeoutMs: 8000 });   // testes trocam
function _usoLer() { if (!_uso) { const v = _config().get('roda.uso', {}); _uso = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } return _uso; }
function _usoGrava() { if (!_usoSujo) return; _usoSujo = 0; try { _config().set('roda.uso', _usoLer()); } catch (e) { _avisaErro('roda:67', e); } }
async function contaUso() {
  let f = null;
  try { f = await _frente(); } catch (e) { return false; /* esperado: janela fechando, PowerShell ocupado */ }
  const exe = String((f && f.exePath) || ''), nome = String((f && f.processName) || '');
  if (!exe || !/\.exe$/i.test(exe) || IGNORA.test(nome) || exe.toLowerCase() === String(process.execPath).toLowerCase()) return false;
  const U = _usoLer(), k = exe.toLowerCase();
  const x = U[k] || (U[k] = { c: exe, n: nome.slice(0, 40), m: 0, u: 0 });
  x.m += 1; x.u = Date.now(); x.c = exe;
  const ks = Object.keys(U);
  if (ks.length > 40) { ks.sort((a, b) => _pontos(U[a]) - _pontos(U[b])); for (const z of ks.slice(0, ks.length - 40)) delete U[z]; }
  if (++_usoSujo >= 5) _usoGrava();   // grava a cada 5 minutos contados
  return true;
}
/** Minutos de uso, valendo menos o que não aparece há tempo (metade a cada 2 semanas parado). */
function _pontos(x) { const dias = (Date.now() - (+x.u || 0)) / 864e5; return (+x.m || 0) * Math.pow(0.5, Math.max(0, dias) / 14); }
function maisUsados(n = 8) {
  const U = _usoLer();
  return Object.values(U).filter((x) => x && x.c && _pontos(x) >= 3).sort((a, b) => _pontos(b) - _pontos(a)).slice(0, n)
    .map((x) => ({ nome: _bonito(x.n || require('path').win32.basename(x.c, '.exe')), caminho: x.c, auto: true }));
}
const _bonito = (n) => String(n || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 40);
function iniciarUso() { if (_usoT) return; _usoT = setInterval(() => { contaUso().catch((e) => _avisaErro('roda:89', e)); }, 60000); if (_usoT.unref) _usoT.unref(); }
function pararUso() { if (_usoT) { clearInterval(_usoT); _usoT = null; } _usoGrava(); }
/** O que a 2ª aba mostra: os escolhidos + os mais usados (sem repetir), até 8. */
/* arrastar uma fatia para outra (segurar e arrastar, 27/12): troca os dois programas de lugar na aba PC.
 * Os que vinham dos "mais usados" passam a ficar fixos na ordem nova. */
function pcTroca(i, j) {
  const L = pcLista(); i = +i; j = +j;
  if (!(i >= 0 && i < L.length) || !(j >= 0 && j < 8) || i === j) return pcLer();
  if (j >= L.length) L.push(L.splice(i, 1)[0]); else { const t = L[i]; L[i] = L[j]; L[j] = t; }
  return pcSalvar(L);
}
function pcLista() {
  const L = pcLer();
  if (_config().get('roda.pcAuto', true) === false || L.length >= 8) return L;
  const tem = new Set(L.map((x) => x.caminho.toLowerCase())), esc = _escondidos();
  return L.concat(maisUsados(24).filter((x) => !tem.has(x.caminho.toLowerCase()) && !esc.has(x.caminho.toLowerCase())).slice(0, 8 - L.length));
}
/* ---- subdivisões (27/12, pedido do Lucas: "o app do navegador tem uma subdivisão que abre sites"): parar num
 * programa abre um anel menor por fora com as "filhas" dele. Navegador → sites; Explorador → pastas. A pessoa põe e tira
 * pelo "+" do próprio anel. Guardado por nome do .exe em config roda.sub { 'vivaldi.exe': [{ nome, alvo }] }. ---- */
const NAVEGADOR = /^(vivaldi|chrome|msedge|firefox|opera|opera_gx|brave|zen|floorp|librewolf|waterfox|thorium|arc)\.exe$/i;
const SITES_PADRAO = [{ nome: 'YouTube', alvo: 'https://www.youtube.com' }, { nome: 'Pinterest', alvo: 'https://br.pinterest.com' }, { nome: 'Gmail', alvo: 'https://mail.google.com' }, { nome: 'Danbooru', alvo: 'https://danbooru.donmai.us' }];
function _chaveSub(x) { return require('path').win32.basename(String(x && x.caminho || '')).toLowerCase(); }
function _pastasPadrao() {
  const { app } = require('electron'), L = [];
  for (const [nome, k] of [['Downloads', 'downloads'], ['Documentos', 'documents'], ['Imagens', 'pictures'], ['Área de trabalho', 'desktop'], ['Vídeos', 'videos']]) { try { L.push({ nome, alvo: app.getPath(k) }); } catch (e) { /* esperado: pasta que o Windows não tem */ } }
  return L;
}
function subsDe(x) {
  const k = _chaveSub(x), cfg = _config().get('roda.sub', {}) || {};
  if (Array.isArray(cfg[k])) return cfg[k].filter((s) => s && s.alvo).slice(0, 8);
  if (NAVEGADOR.test(k)) return SITES_PADRAO.slice();
  if (k === 'explorer.exe') return _pastasPadrao();
  return [];
}
function podeSub(x) { const k = _chaveSub(x); return NAVEGADOR.test(k) || k === 'explorer.exe' || Array.isArray((_config().get('roda.sub', {}) || {})[k]); }
function subAbrir(i, j) {
  const x = pcLista()[+i], s = x && subsDe(x)[+j]; if (!s) return false;
  const { shell } = require('electron');
  if (/^https?:\/\//i.test(s.alvo)) {
    if (NAVEGADOR.test(_chaveSub(x))) { try { require('child_process').spawn(x.caminho, [s.alvo], { detached: true, stdio: 'ignore' }).unref(); return true; } catch (e) { _avisaErro('roda:129', e); } }
    shell.openExternal(s.alvo).catch((e) => _avisaErro('roda:130', e));
  } else shell.openPath(s.alvo).then((er) => { if (er) console.warn('[roda] sub: ' + er); }, (e) => _avisaErro('roda:131', e));
  return true;
}
function subAdicionar(i, s) {
  const x = pcLista()[+i]; if (!x || !s) return null;
  let alvo = String(s.alvo || '').trim(); if (!alvo) return null;
  if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(alvo)) alvo = 'https://' + alvo;   // "pixiv.net" → https://pixiv.net
  const L = subsDe(x).concat({ nome: String(s.nome || '').trim().slice(0, 30) || alvo.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0], alvo: alvo.slice(0, 1000) }).slice(0, 8);
  const cfg = Object.assign({}, _config().get('roda.sub', {}) || {}); cfg[_chaveSub(x)] = L; _config().set('roda.sub', cfg);
  if (/^https?:/i.test(alvo)) favicon(alvo);   // já vai buscando o ícone do site novo
  return L;
}
function subTirar(i, j) {
  const x = pcLista()[+i]; if (!x) return null;
  const L = subsDe(x).filter((_s, k) => k !== +j), cfg = Object.assign({}, _config().get('roda.sub', {}) || {}); cfg[_chaveSub(x)] = L; _config().set('roda.sub', cfg);
  return L;
}
/* ícone de cada site da subdivisão (27/12, pedido do Lucas): baixado uma vez pelo endereço do site e guardado em
 * AppData\favicons\<site>.png. Na 1ª vez a roda mostra 🌐 e o ícone chega na próxima abertura. */
const _favs = new Map();   // site -> data URL | 'pedindo' | ''
function _site(u) { try { return new URL(u).hostname.replace(/^www\./i, '').toLowerCase(); } catch (_) { return ''; /* esperado: endereço inválido */ } }
function favicon(url) {
  const h = _site(url); if (!h) return '';
  const v = _favs.get(h); if (v !== undefined) return v === 'pedindo' ? '' : v;
  const fs = require('fs'), path = require('path');
  let arq; try { arq = path.join(require('electron').app.getPath('userData'), 'favicons', h.replace(/[^a-z0-9.-]/g, '_') + '.png'); } catch (e) { _avisaErro('roda:156', e); return ''; }
  try { if (fs.existsSync(arq)) { const d = 'data:image/png;base64,' + fs.readFileSync(arq).toString('base64'); _favs.set(h, d); return d; } } catch (e) { _avisaErro('roda:157', e); }
  _favs.set(h, 'pedindo');
  Promise.resolve().then(() => require('electron').net.fetch('https://www.google.com/s2/favicons?sz=64&domain=' + encodeURIComponent(h)))
    .then((r) => (r && r.ok ? r.arrayBuffer() : null))
    .then((b) => {
      if (!b || b.byteLength < 100) { _favs.set(h, ''); return; }
      fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(arq, Buffer.from(b));
      _favs.set(h, 'data:image/png;base64,' + Buffer.from(b).toString('base64'));
    })
    .catch((e) => { _favs.delete(h); _avisaErro('roda:166', e); });   // sem internet: tenta de novo na próxima abertura
  return '';
}
/** A lista com os ícones dos programas (o Windows dá o ícone de cada .exe/.lnk). */
async function pcComIcones() {
  const L = pcLista(), { app } = require('electron');
  return Promise.all(L.map(async (x, i) => {
    let ico = _icones.get(x.caminho) || '';
    if (!ico) { try { require('../utils/rastro').marca('ícone da roda: ' + x.caminho); ico = (await app.getFileIcon(x.caminho, { size: 'large' })).toDataURL(); _icones.set(x.caminho, ico); require('../utils/rastro').pronto(); } catch (e) { _avisaErro('roda:174', e); } }
    const sub = podeSub(x) ? subsDe(x).map((s) => (/^https?:/i.test(s.alvo) ? { nome: s.nome, ico: '🌐', img: favicon(s.alvo) || undefined } : { nome: s.nome, ico: '📁' })) : null;
    return { id: 'pc:' + i, nome: x.nome, ico, sub, subTipo: NAVEGADOR.test(_chaveSub(x)) ? 'site' : 'pasta' };
  }));
}
/** Abre o programa i da 2ª aba. */
function pcAbrir(i) {
  const x = pcLista()[+i];
  if (!x) return false;
  require('electron').shell.openPath(x.caminho).then((erro) => { if (erro) console.warn('[roda] não abriu ' + x.caminho + ': ' + erro); }, (e) => _avisaErro('roda:183', e));
  return true;
}

/** botão direito › Tirar da roda: tira o programa i da aba PC */
/* i = posição na roda (pcLista: os escolhidos e depois os automáticos). O tirado também entra nos escondidos, para a
 * lista automática não trazer ele de volta. */
function pcTirar(i) {
  const tudo = pcLista(), x = tudo[i]; if (!x) return pcLer();
  const k = String(x.caminho).toLowerCase(), esc = _escondidos(); esc.add(k);
  _config().set('roda.pcEscondidos', [...esc].slice(-200));
  const L = pcLer().filter((y) => String(y.caminho).toLowerCase() !== k);
  _config().set('roda.pc', L);
  return pcLer();
}

module.exports = { MAX_PC, pcTirar, pcTroca, favicon, subsDe, subAbrir, subAdicionar, subTirar, iniciar, parar, aoApertar, atalho, PADRAO, pcLer, pcSalvar, pcComIcones, pcAbrir, pcLista, maisUsados, contaUso, _teste: { gs: (f) => { _gs = f; }, emJogo: (f) => { _emJogo = f; }, frente: (f) => { _frente = f; }, zeraUso: () => { _uso = null; } } };
