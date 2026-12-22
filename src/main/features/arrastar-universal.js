'use strict';
/**
 * @module features/arrastar-universal
 * @description Arrastar para a Galeria de QUALQUER programa (Discord, Explorer, PureRef, WhatsApp, navegador…), não só
 * pela extensão do navegador. UMA janela só faz as duas coisas (antes eram duas, ~100 MB cada): parada, ela é a faixa de
 * 1 px na borda; quando a imagem chega, cresce e vira o painel; acabou, volta a ser a faixa. Dois alvos abrem o painel:
 *   - a borda da tela: uma faixa de 1 px na lateral (arrastou a imagem até o canto → abre); arrastar.borda =
 *     'direita' (padrão) | 'esquerda' | 'desligado' — em Configurações → Arrastar imagens para a Galeria
 *   - o mascote: arrastou a imagem por cima dele → abre ao lado (arrastar.mascote, padrão ligado). Durante jogo o
 *     mascote deixa o clique atravessar, então não recebe arraste (de propósito).
 * O painel lista as pastas da Galeria (as usadas por último no topo); soltar numa pasta salva lá. Aceita arquivo
 * (Explorer), imagem sem arquivo (vem os bytes) e endereço de imagem (baixa). Só grava o que É imagem, só dentro das
 * pastas da Galeria ou do Eagle (a mesma regra da extensão: galeria/ponte.salvar). Como a extensão, acha a imagem original
 * (Google Imagens, src preguiçoso), tenta a versão maior, guarda o link do post e marca quem postou (@fulano): arrastar-info.js.
 */
const { BrowserWindow, ipcMain, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const config = require('../config-store');

const MAX = 60 * 1024 * 1024;
const PW = 320, PH = 520;   // painel
let _alvo = null, _modoFaixa = false, _ateQuando = 0, _timer = null, _ligado = false, _recarregaT = null;
let _paths = null;
const _p = () => _paths || (_paths = require('../utils/paths'));
const _preload = () => path.join(__dirname, '..', '..', 'preload', 'preload.js');
const _ok = (w) => w && !w.isDestroyed();

const _borda = () => { const v = config.get('arrastar.borda', 'direita'); return ['esquerda', 'direita', 'desligado'].includes(v) ? v : 'direita'; };
const mascoteLigado = () => config.get('arrastar.mascote', true) !== false;
/* no navegador, quem mostra as pastas: 'dudu' (este painel; a extensão só manda o que sabe da imagem) ou 'extensao' */
const _noNavegador = () => (config.get('arrastar.noNavegador', 'dudu') === 'extensao' ? 'extensao' : 'dudu');
function painelNoNavegador() { return _ligado && _noNavegador() === 'dudu' && (_borda() !== 'desligado' || mascoteLigado()); }

/* ---------- o que a extensão sabe da imagem arrastada (post, @, endereço) ---------- */
let _ctx = null;
const _txt = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
function contexto(b) {
  b = b || {};
  if (b.fim) { if (_ctx) _ctx.ativo = false; return { ok: true }; }
  _ctx = {
    t: Date.now(), ativo: true,
    url: /^(https?:|data:image\/)/i.test(String(b.url || '')) ? String(b.url).slice(0, 4000) : '',
    pagina: /^https?:\/\//i.test(String(b.pagina || '')) ? _txt(b.pagina, 2000) : '',
    titulo: _txt(b.titulo, 120), artista: /^@[\w.-]{1,40}$/.test(String(b.artista || '')) ? String(b.artista) : '',
    artistaNome: _txt(b.artistaNome, 80), perfil: /^https:\/\/\S{1,300}$/.test(String(b.perfil || '')) ? String(b.perfil) : ''
  };
  return { ok: true };
}
/* a imagem do arraste é a mesma que a extensão viu? (mesmo site e mesmo nome de arquivo; tamanhos diferentes contam) */
function _mesmaImagem(a, b) {
  try {
    const x = new URL(a), y = new URL(b);
    const nome = (u) => decodeURIComponent(u.pathname.split('/').pop() || '').replace(/\.[a-z0-9]{2,5}$/i, '').toLowerCase();
    return x.hostname === y.hostname && nome(x) && nome(x) === nome(y);
  } catch (_) { return false; }
}
function _ctxPara(info) {
  if (!_ctx || Date.now() - _ctx.t > 90000 || !/^https?:/i.test(info.url || '')) return null;   // só para arraste vindo do navegador
  return _mesmaImagem(info.url, _ctx.url) || info.url === _ctx.url ? _ctx : null;
}

/* ---------- faixa da borda ---------- */
function _posFaixa() {
  const ds = screen.getAllDisplays();
  const lado = _borda();
  const d = lado === 'direita' ? ds.reduce((a, b) => (b.bounds.x + b.bounds.width > a.bounds.x + a.bounds.width ? b : a))
    : ds.reduce((a, b) => (b.bounds.x < a.bounds.x ? b : a));
  const wa = d.workArea;
  const h = Math.round(wa.height * 0.6);
  return { x: lado === 'direita' ? d.bounds.x + d.bounds.width - 1 : d.bounds.x, y: Math.round(wa.y + (wa.height - h) / 2), width: 1, height: h };
}
/* a janela vira a faixa (1 px na borda, nível normal: jogo em tela cheia fica por cima e não sai do modo exclusivo);
 * borda desligada: fica escondida, pré-carregada (só o mascote abre o painel) */
function _poeNaFaixa() {
  if (!_ok(_alvo)) return;
  if (_borda() === 'desligado') { _modoFaixa = false; if (_alvo.isVisible()) _alvo.hide(); return; }
  _modoFaixa = true;
  try { _alvo.webContents.send('arrastar:modo', { faixa: true }); } catch (_) {}
  _alvo.setAlwaysOnTop(true);
  _alvo.setBounds(_posFaixa());
  if (!_alvo.isVisible()) _alvo.showInactive();
}
/* borda mudou (configuração, monitor): reposiciona a faixa, a não ser que o painel esteja aberto agora */
function _criaFaixa() {
  if (!_ligado) return;
  if (!_ok(_alvo)) { if (_borda() !== 'desligado') _criaAlvo(); return; }
  if (_modoFaixa || !_alvo.isVisible()) _poeNaFaixa();
}

/* ---------- painel de pastas ---------- */
function _criaAlvo() {
  if (_ok(_alvo)) return _alvo;
  _alvo = new BrowserWindow({
    width: PW, height: PH, minWidth: 1, minHeight: 1, transparent: true, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
    skipTaskbar: true, alwaysOnTop: true, hasShadow: false, focusable: false, show: false,
    webPreferences: { preload: _preload(), contextIsolation: true, nodeIntegration: false, sandbox: false, autoplayPolicy: 'no-user-gesture-required' }   // sons sem precisar de clique antes
  });
  _alvo.setMenu(null);
  try { require('../game/game-overlay').register('arrastar-faixa', _alvo); } catch (_) { /* sem jogo, sem problema */ }   // some durante jogo (clique na borda vai para o jogo)
  _alvo.loadFile(_p().rendererHtml('arrastar', 'alvo.html')).catch((e) => console.error('[arrastar] alvo:', e && e.message));
  const w = _alvo;
  try { w.webContents.on('did-finish-load', () => { try { if (_ok(w)) { w.webContents.send('note:theme', require('../windows').temaMenus()); if (_modoFaixa) w.webContents.send('arrastar:modo', { faixa: true }); } } catch (_) {} }); } catch (_) {}
  w.on('closed', () => { if (_alvo === w) { _alvo = null; _modoFaixa = false; } });
  _poeNaFaixa();
  return _alvo;
}
/** PC sem memória (features/hardware): o painel pré-carregado (~100 MB) fecha se estiver escondido (borda desligada);
 * como faixa ele está em uso, então fica. Volta no próximo arrastar pelo mascote. */
function soltaPainel() {
  if (!_ok(_alvo) || _alvo.isVisible()) return false;
  try { _alvo.destroy(); } catch (_) {}
  _alvo = null;
  return true;
}
function _mostra(de, sender) {
  const a = _criaAlvo();
  const cur = screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(cur).workArea;
  let x, y = cur.y - Math.round(PH / 2);
  if (de === 'faixa') x = _borda() === 'direita' ? wa.x + wa.width - PW - 6 : wa.x + 6;
  else {
    /* mascote: ao lado dele, do lado que tem espaço */
    let bx = cur.x;
    try { const w = BrowserWindow.fromWebContents(sender); if (w) { const bb = w.getBounds(); bx = bb.x + bb.width / 2; } } catch (_) {}
    x = bx > wa.x + wa.width / 2 ? cur.x - PW - 40 : cur.x + 40;
  }
  x = Math.max(wa.x, Math.min(wa.x + wa.width - PW, Math.round(x)));
  y = Math.max(wa.y, Math.min(wa.y + wa.height - PH, y));
  const jaVisivel = a.isVisible() && !_modoFaixa;
  if (!jaVisivel) { _modoFaixa = false; a.setAlwaysOnTop(true, 'screen-saver'); a.setBounds({ x, y, width: PW, height: PH }); }
  const lado = x + PW / 2 > wa.x + wa.width / 2 ? 'direita' : 'esquerda';
  const manda = () => { if (_ok(a)) a.webContents.send('arrastar:mostra', { de, lado, novo: !jaVisivel }); };
  if (a.webContents.isLoading()) a.webContents.once('did-finish-load', manda); else manda();
  if (!jaVisivel) a.showInactive();
  _ateQuando = Math.max(_ateQuando, Date.now() + 3000);
  if (!_timer) {
    _timer = setInterval(() => {
      if (Date.now() < _ateQuando) return;
      clearInterval(_timer); _timer = null;
      if (_ok(_alvo)) { if (_borda() === 'desligado') { _modoFaixa = false; _alvo.hide(); } else _poeNaFaixa(); }
    }, 250);
  }
}

/* ---------- salvar ---------- */
function _recentes() { const v = config.get('arrastar.recentes', []); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 5) : []; }
function _lembra(destino) { config.set('arrastar.recentes', [destino, ..._recentes().filter((x) => x !== destino)].slice(0, 5)); }

/* capa (a imagem mais nova) e quantas imagens tem cada pasta, contando as subpastas; guardado por 30 s */
let _cap = { t: 0, m: null };
function _capas(todas) {
  if (_cap.m && Date.now() - _cap.t < 30000) return _cap.m;
  const m = new Map();
  for (const d of todas) { const p = require('./galeria/ponte')._pastaDoId(d.id); if (p) m.set(p.toLowerCase(), { n: 0, capa: '', add: -1 }); }
  try {
    for (const i of require('./galeria/banco').todos()) {
      if (i.fonte !== 'pasta' || !i.path || i.semMini) continue;
      let dir = path.dirname(String(i.path)).toLowerCase();
      for (let k = 0; k < 8; k++) {
        const s = m.get(dir);
        if (s) { s.n++; if ((i.add || 0) > s.add) { s.add = i.add || 0; s.capa = i.id; } }
        const cima = path.dirname(dir);
        if (cima === dir) break;
        dir = cima;
      }
    }
  } catch (_) { /* sem banco: sem capas */ }
  _cap = { t: Date.now(), m };
  return m;
}
async function _eagle() {
  try {
    if (config.get('galeria.eagle', true) === false) return { online: false, pastas: [] };
    const eagle = require('./eagle-bridge');
    const st = await eagle.status();
    if (!st.online) return { online: false, pastas: [] };
    const pf = await eagle.pastas();
    return { online: true, pastas: pf.ok ? pf.pastas.slice(0, 400).map((f) => ({ id: 'e:' + f.id, nome: f.nome, nivel: f.nivel || 0 })) : [] };
  } catch (_) { return { online: false, pastas: [] }; }
}
function destinos() {
  const ponte = require('./galeria/ponte');
  const cap = _capas(ponte.destinosGaleria());
  const todas = ponte.destinosGaleria().map((d) => {
    const p = ponte._pastaDoId(d.id), s = p && cap.get(p.toLowerCase());
    return Object.assign({}, d, s ? { n: s.n, capa: s.capa } : { n: 0, capa: '' });
  });
  const porId = new Map(todas.map((d) => [d.id, d]));
  return { pastas: todas, recentes: _recentes().map((id) => porId.get(id)).filter(Boolean), sons: config.get('arrastar.sons', true) !== false };
}

/* versão maior (como a extensão): tenta as maiores primeiro, com o Referer da página; null se nenhuma deu */
async function _baixaMaior(url, referer, soMaiores) {
  const lista = require('./arrastar-info').urlsMaiores(url);
  for (const u of soMaiores ? lista.slice(0, -1) : lista) {
    const r = await require('./galeria/baixaImagem').baixar(u, { referer }).catch(() => null);
    if (r && r.ok) return Object.assign(r, { url: u });
    if (!soMaiores && u === lista[lista.length - 1]) return r;
  }
  return null;
}

/** Uma imagem: { caminho } | { bytes, nome } | { url } → salva na pasta `destino` (g:… da Galeria ou e:… do Eagle).
 * meta = o resto do arraste (html, uri-list, texto): dá o endereço original, a versão maior, o post e quem postou. */
async function salvarUma(destino, x, meta, varias) {
  const ponte = require('./galeria/ponte');
  if (!/^(g:[\w-]+|e:[A-Z0-9]+)$/i.test(String(destino || ''))) return { ok: false, msg: 'Pasta inválida.' };
  const info = meta ? require('./arrastar-info').analisa(meta) : { url: '', pagina: '', artista: '', perfil: '', titulo: '', referer: '' };
  let buf = null, titulo = '', url = '';
  /* veio do navegador com o arquivo junto: se existe versão maior da mesma imagem, prefere ela */
  if (varias) info.url = '';   // várias imagens num arraste: o endereço do arraste não diz de qual é
  const ctx = _ctxPara(info);
  if (ctx) {   // a extensão viu a página: o post, quem postou e o endereço maior que ela achou
    if (/^https?:/i.test(ctx.url)) info.url = ctx.url;
    info.pagina = ctx.pagina || info.pagina; info.artista = ctx.artista || info.artista; info.perfil = ctx.perfil || info.perfil;
    info.titulo = ctx.titulo || info.titulo; info.artistaNome = ctx.artistaNome || '';
    info.referer = info.referer || (ctx.pagina ? ctx.pagina.replace(/^(https?:\/\/[^/]+).*$/i, '$1/') : '');
  }
  if (info.url && /^https?:/i.test(info.url) && x && !x.url && require('./arrastar-info').urlsMaiores(info.url).length > 1) {
    const r = await _baixaMaior(info.url, info.referer, true);
    if (r) { buf = r.buf; url = r.url; titulo = path.parse(r.nome || '').name; }
  }
  if (buf) { /* já baixou a maior */ } else
  if (x && typeof x.caminho === 'string' && x.caminho) {
    const p = path.resolve(x.caminho);
    let st = null; try { st = fs.statSync(p); } catch (_) { return { ok: false, msg: 'Não achei o arquivo.' }; }
    if (!st.isFile() || st.size > MAX) return { ok: false, msg: 'Arquivo grande demais ou inválido.' };
    buf = fs.readFileSync(p); titulo = path.parse(p).name;
  } else if (x && x.bytes && x.bytes.byteLength) {
    if (x.bytes.byteLength > MAX) return { ok: false, msg: 'Imagem grande demais.' };
    buf = Buffer.from(x.bytes); titulo = path.parse(String(x.nome || '')).name;
  } else if (x && typeof x.url === 'string' && /^(https?:|data:image\/)/i.test(x.url)) {
    const alvo = /^https?:/i.test(info.url) ? info.url : x.url;
    const r = /^data:/i.test(alvo) ? await require('./galeria/baixaImagem').baixar(alvo) : await _baixaMaior(alvo, info.referer, false);
    if (!r || !r.ok) return r || { ok: false, msg: 'Não consegui baixar a imagem.' };
    buf = r.buf; url = /^https?:/i.test(r.url || alvo) ? String(r.url || alvo).slice(0, 2000) : ''; titulo = path.parse(r.nome || '').name;
  } else return { ok: false, msg: 'Não veio imagem nesse arraste.' };
  if (!url && /^https?:/i.test(info.url)) url = info.url.slice(0, 2000);
  if (!ponte.tipoImagem(buf)) return { ok: false, msg: 'Isso não é uma imagem que eu reconheça (png, jpg, gif, webp, bmp, avif).' };
  const r = await ponte.salvar({ destino, dados: buf.toString('base64'), url, pagina: info.pagina, titulo: info.titulo || titulo, artista: info.artista, artistaNome: info.artistaNome || '', perfil: info.perfil });
  return r && r.ok && info.artista ? Object.assign({}, r, { artista: info.artista }) : r;
}

async function salvar(o) {
  const lista = (o && Array.isArray(o.itens) ? o.itens : []).slice(0, 50);
  if (!lista.length) return { ok: false, msg: 'Não veio imagem nesse arraste.' };
  let n = 0, ultimo = null;
  const meta = o.meta && typeof o.meta === 'object' ? { html: String(o.meta.html || '').slice(0, 200000), uriList: String(o.meta.uriList || '').slice(0, 20000), texto: String(o.meta.texto || '').slice(0, 4000) } : null;
  let artista = '';
  for (const x of lista) { const r = await salvarUma(o.destino, x, meta, lista.length > 1).catch((e) => ({ ok: false, msg: String(e && e.message) })); if (r.ok) { n++; if (r.artista) artista = r.artista; } ultimo = r; }
  if (n) { _lembra(o.destino); _cap.t = 0; }
  if (!n) return ultimo || { ok: false, msg: 'Não consegui salvar.' };
  const nome = String(o.destino).startsWith('e:') ? (o.nomeDestino ? String(o.nomeDestino).slice(0, 60) + ' (Eagle)' : 'o Eagle') : ((destinos().pastas.find((d) => d.id === o.destino) || {}).nome || 'a pasta');
  return { ok: true, n, artista, msg: (n === 1 ? 'Salva em ' : n + ' salvas em ') + nome + (artista ? ' · ' + artista : '') + (n < lista.length ? ' (' + (lista.length - n) + ' não eram imagem)' : '') };
}

/* ---------- liga ---------- */
function iniciar() {
  if (_ligado) return;
  _ligado = true;
  const deDu = (e) => { const w = BrowserWindow.fromWebContents(e.sender); return !!w; };
  ipcMain.removeAllListeners('arrastar:entrou');
  ipcMain.on('arrastar:entrou', (e, de) => {
    if (!deDu(e)) return;
    if (de === 'mascote' && !mascoteLigado()) return;
    if (!['faixa', 'mascote'].includes(de)) return;
    if (_noNavegador() === 'extensao' && _ctx && _ctx.ativo && Date.now() - _ctx.t < 30000) return;   // arraste do navegador: as bolinhas da extensão cuidam
    _mostra(de, e.sender);
  });
  ipcMain.removeAllListeners('arrastar:vivo');
  ipcMain.on('arrastar:vivo', () => { if (_ok(_alvo) && _alvo.isVisible() && !_modoFaixa) _ateQuando = Math.max(_ateQuando, Date.now() + 1200); });
  ipcMain.removeAllListeners('arrastar:fecha');
  ipcMain.on('arrastar:fecha', (_e, ms) => { _ateQuando = Date.now() + Math.max(0, Math.min(30000, +ms || 0)); });
  try { ipcMain.removeHandler('arrastar:destinos'); } catch (_) {}
  ipcMain.handle('arrastar:destinos', async (e) => (_ok(_alvo) && e.sender === _alvo.webContents ? Object.assign(destinos(), { eagle: await _eagle() }) : { pastas: [], recentes: [] }));
  try { ipcMain.removeHandler('arrastar:salvar'); } catch (_) {}
  ipcMain.handle('arrastar:salvar', (e, o) => (_ok(_alvo) && e.sender === _alvo.webContents ? salvar(o) : { ok: false, msg: 'Não autorizado.' }));
  _criaAlvo();   // a faixa (ou, com a borda desligada, o painel pré-carregado escondido)
  const repos = () => { clearTimeout(_recarregaT); _recarregaT = setTimeout(_criaFaixa, 500); };
  screen.on('display-metrics-changed', repos); screen.on('display-added', repos); screen.on('display-removed', repos);
  config.onDidChange && config.onDidChange('arrastar.borda', repos);
}
/** troca de estilo da barra: o painel segue o visual dela (windows.pushTemaMenus) */
function tema(t) { try { if (_ok(_alvo)) _alvo.webContents.send('note:theme', t); } catch (_) {} }
function parar() { if (_ok(_alvo)) _alvo.destroy(); _modoFaixa = false; if (_timer) clearInterval(_timer); _timer = null; }
function refazBorda() { if (_ligado) _criaFaixa(); }

module.exports = { soltaPainel, tema, iniciar, parar, refazBorda, destinos, salvar, salvarUma, contexto, painelNoNavegador, _teste: { posFaixa: _posFaixa } };
