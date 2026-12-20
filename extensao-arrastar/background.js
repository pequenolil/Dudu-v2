'use strict';
/*
 * Fala com o canal local do Du-Du (127.0.0.1:41620…41624), guarda o token do pareamento,
 * busca a lista de pastas (Galeria e Eagle), baixa a imagem e manda para o Du-Du salvar.
 * Também monta o menu do botão direito "Salvar no Du-Du".
 */
const PORTAS = [41620, 41621, 41622, 41623, 41624];
const CACHE_MS = 2 * 60000;

let _porta = null;
let _destinos = null, _destinosT = 0;

async function _token() { const r = await chrome.storage.local.get('token'); return r.token || ''; }

async function _chama(metodo, rota, corpo, porta) {
  const p = porta || _porta;
  const r = await fetch('http://127.0.0.1:' + p + rota, {
    method: metodo,
    headers: Object.assign({ 'X-Dudu-Token': await _token(), 'X-Dudu-Ext': chrome.runtime.id }, corpo ? { 'Content-Type': 'application/json' } : {}),
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(metodo === 'POST' && rota === '/dudu/parear' ? 120000 : 30000)
  });
  let j = null; try { j = await r.json(); } catch (_) {}
  return Object.assign({ status: r.status }, j || {});
}

/** Acha a porta do Du-Du (ele pode estar numa das 5). */
async function acharDudu() {
  const ordem = _porta ? [_porta].concat(PORTAS.filter((x) => x !== _porta)) : PORTAS;
  for (const p of ordem) {
    try {
      const r = await _chama('GET', '/dudu/ola', null, p);
      if (r && r.app === 'dudu') { _porta = p; return { ok: true, pareado: !!r.pareado }; }
    } catch (_) {}
  }
  _porta = null;
  return { ok: false, msg: 'O Du-Du está fechado (ou a Galeria ainda está iniciando).' };
}

async function parear() {
  const a = await acharDudu();
  if (!a.ok) return a;
  if (a.pareado) return { ok: true, msg: 'Já está conectado.' };
  const r = await _chama('POST', '/dudu/parear', { nome: chrome.runtime.getManifest().name });
  if (r && r.ok && r.token) { await chrome.storage.local.set({ token: r.token }); _destinos = null; await destinos(true); return { ok: true, msg: 'Conectado ao Du-Du.' }; }
  return { ok: false, msg: (r && r.msg) || 'O Du-Du não autorizou.' };
}

async function destinos(forcar) {
  if (!forcar && _destinos && Date.now() - _destinosT < CACHE_MS) return _destinos;
  const a = await acharDudu();
  if (!a.ok) return { ok: false, msg: a.msg, fechado: true };
  if (!a.pareado) return { ok: false, msg: 'Clique no ícone da extensão e em "Conectar ao Du-Du".', parear: true };
  const r = await _chama('GET', '/dudu/destinos');
  if (!r || !r.ok) return { ok: false, msg: (r && r.msg) || 'Não consegui ler as pastas.' };
  _destinos = { ok: true, galeria: r.galeria || [], eagle: r.eagle || { online: false, pastas: [] } };
  _destinosT = Date.now();
  montaMenu(_destinos);
  return _destinos;
}

/* ---------- baixar a imagem ---------- */
function _base64(buf) {
  const b = new Uint8Array(buf); let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
/** Versões maiores conhecidas: Pinterest (originals), Twitter/X (name=orig). Tenta a maior e cai para a original. */
function urlsMaiores(url) {
  const u = String(url || '');
  const out = [];
  if (/^https:\/\/i\.pinimg\.com\/\d+x\d*\//.test(u)) out.push(u.replace(/\/\d+x\d*\//, '/originals/'));
  if (/^https:\/\/pbs\.twimg\.com\/media\//.test(u)) { try { const x = new URL(u); x.searchParams.set('name', 'orig'); out.push(x.toString()); } catch (_) {} }
  out.push(u);
  return [...new Set(out)];
}
async function baixarImagem(url) {
  let ultimo = 'não consegui baixar a imagem';
  for (const u of urlsMaiores(url)) {
    try {
      const r = await fetch(u, { credentials: 'include', signal: AbortSignal.timeout(45000) });
      if (!r.ok) { ultimo = 'o site respondeu ' + r.status; continue; }
      const buf = await r.arrayBuffer();
      if (buf.byteLength > 45 * 1024 * 1024) return { ok: false, msg: 'Imagem grande demais (mais de 45 MB).' };
      return { ok: true, dados: _base64(buf) };
    } catch (e) { ultimo = String((e && e.message) || e); }
  }
  return { ok: false, msg: 'Não consegui baixar a imagem: ' + ultimo };
}

async function salvar(o) {
  const a = await acharDudu();
  if (!a.ok) return a;
  if (!a.pareado) return { ok: false, msg: 'Conecte a extensão ao Du-Du primeiro (clique no ícone dela).' };
  let dados = null;
  if (o.dataUrl && /^data:image\//.test(o.dataUrl)) dados = o.dataUrl.split(',')[1] || '';
  else {
    const b = await baixarImagem(o.url);
    if (!b.ok) return b;
    dados = b.dados;
  }
  const r = await _chama('POST', '/dudu/salvar', { destino: o.destino, dados, url: /^data:|^blob:/.test(o.url || '') ? '' : o.url, pagina: o.pagina, titulo: o.titulo, artista: o.artista || '', artistaNome: o.artistaNome || '', perfil: o.perfil || '' });
  return r && typeof r.ok === 'boolean' ? r : { ok: false, msg: 'O Du-Du não respondeu.' };
}

async function novaPasta(pai, nome) {
  const a = await acharDudu();
  if (!a.ok || !a.pareado) return { ok: false, msg: a.msg || 'Conecte a extensão ao Du-Du primeiro.' };
  const r = await _chama('POST', '/dudu/novaPasta', { pai, nome });
  if (r && r.ok) { _destinos = null; destinos(true).catch(() => {}); }
  return r && typeof r.ok === 'boolean' ? r : { ok: false, msg: 'O Du-Du não respondeu.' };
}

/* ---------- botão direito: Salvar no Du-Du > pasta ---------- */
let _menuMontando = Promise.resolve();
function montaMenu(d) {
  _menuMontando = _menuMontando.then(() => new Promise((res) => chrome.contextMenus.removeAll(res))).then(() => {
    chrome.contextMenus.create({ id: 'dudu', title: 'Salvar no Du-Du', contexts: ['image'] });
    const g = (d && d.galeria) || [], e = (d && d.eagle && d.eagle.online && d.eagle.pastas) || [];
    if (!d || !d.ok) { chrome.contextMenus.create({ id: 'dudu:conectar', parentId: 'dudu', title: 'Conectar ao Du-Du…', contexts: ['image'] }); return; }
    g.slice(0, 80).forEach((f) => chrome.contextMenus.create({ id: 'dst:' + f.id, parentId: 'dudu', title: '\u2003'.repeat(f.nivel) + f.nome, contexts: ['image'] }));
    if (e.length) {
      chrome.contextMenus.create({ id: 'sep:eagle', parentId: 'dudu', type: 'separator', contexts: ['image'] });
      chrome.contextMenus.create({ id: 'tit:eagle', parentId: 'dudu', title: 'Eagle', enabled: false, contexts: ['image'] });
      e.slice(0, 80).forEach((f) => chrome.contextMenus.create({ id: 'dst:' + f.id, parentId: 'dudu', title: '\u2003'.repeat(f.nivel) + f.nome, contexts: ['image'] }));
    }
    if (!g.length && !e.length) chrome.contextMenus.create({ id: 'dudu:vazio', parentId: 'dudu', title: 'Adicione uma pasta na Galeria do Du-Du', enabled: false, contexts: ['image'] });
  }).catch(() => {});
}
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'dudu:conectar') { const r = await parear(); avisaAba(tab, r); return; }
  if (!String(info.menuItemId).startsWith('dst:')) return;
  const destino = String(info.menuItemId).slice(4);
  avisaAba(tab, { ok: true, msg: 'Salvando…', curto: true });
  let o = null;   // o post e o artista, vistos pela página no momento do clique direito
  try { o = await chrome.tabs.sendMessage(tab.id, { dudu: 'origem' }, { frameId: info.frameId || 0 }); } catch (_) {}
  o = o || {};
  const r = await salvar({ url: info.srcUrl, pagina: o.link || info.pageUrl, titulo: o.titulo || (tab && tab.title) || '', destino, artista: o.artista, artistaNome: o.nome, perfil: o.perfil });
  avisaAba(tab, r);
});
function avisaAba(tab, r) { if (tab && tab.id >= 0) chrome.tabs.sendMessage(tab.id, { dudu: 'aviso', ok: !!(r && r.ok), msg: (r && r.msg) || '' }).catch(() => {}); }

chrome.runtime.onInstalled.addListener(() => { montaMenu(null); destinos(true).catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { montaMenu(null); destinos(true).catch(() => {}); });

/* ---------- mensagens (página e popup) ---------- */
chrome.runtime.onMessage.addListener((msg, _s, responder) => {
  if (!msg || !msg.dudu) return;
  const f = { destinos: () => destinos(!!msg.forcar), salvar: () => salvar(msg), parear: () => parear(), estado: () => acharDudu(), novaPasta: () => novaPasta(msg.pai, msg.nome) }[msg.dudu];
  if (!f) return;
  f().then(responder, (e) => responder({ ok: false, msg: String((e && e.message) || e) }));
  return true;
});

if (typeof module !== 'undefined' && module.exports) module.exports = { urlsMaiores, _base64, salvar, destinos, acharDudu, parear };
