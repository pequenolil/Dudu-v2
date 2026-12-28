'use strict';
/**
 * @module features/busca-web
 * @description Procurar imagens e GIFs na internet (27/12, pedido do Lucas para a Galeria e o GIF ref do Eizou).
 * Só fontes abertas, sem chave e com conteúdo para todos (SFW):
 *   - openverse   imagens com licença aberta (fotos, ilustrações)          api.openverse.org
 *   - wikimedia   Wikimedia Commons (fotos, pinturas de museu, diagramas)   commons.wikimedia.org
 *   - safebooru   ilustração de anime (o próprio site é só SFW)             safebooru.org
 *   - sakuga      cortes de animação (GIF/MP4/WebM) para estudar             sakugabooru.com (só rating:safe)
 * buscar(fonte, texto, pagina) -> { ok, itens: [{ id, fonte, titulo, mini, url, tipo, w, h, autor, licenca, pagina }] }
 * baixar(item, pasta) -> { ok, arquivo } — salva com um nome limpo; nunca sobrescreve.
 * As funções _lê* só interpretam o JSON de cada site (testadas em tests/busca-web.js sem internet).
 */
const fs = require('fs');
const path = require('path');
const { avisa: _avisaErro } = require('../utils/aviso-erro');

const UA = 'DuDu/2 (app pessoal de desktop; busca de referencias)';
const FONTES = {
  openverse: { nome: 'Openverse (imagens livres)', anim: false },
  wikimedia: { nome: 'Wikimedia Commons', anim: false },
  safebooru: { nome: 'Safebooru (anime)', anim: false },
  sakuga: { nome: 'Sakugabooru (animação)', anim: true }
};
const POR_PAGINA = 40;
const lim = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n || 200);
const tipoDe = (u) => { const e = (/\.(\w{2,4})(?:$|\?)/.exec(String(u || '').toLowerCase()) || [])[1] || ''; return ['mp4', 'webm'].includes(e) ? 'video' : e === 'gif' ? 'gif' : 'imagem'; };
const seguro = (u) => /^https:\/\//i.test(String(u || ''));

/* ---------- ler a resposta de cada site ---------- */
function _leOpenverse(j) {
  return ((j && j.results) || []).filter((r) => seguro(r.url)).map((r) => ({
    id: 'ov:' + r.id, fonte: 'openverse', titulo: lim(r.title, 120), mini: seguro(r.thumbnail) ? r.thumbnail : r.url, url: r.url,
    tipo: tipoDe(r.url), w: +r.width || 0, h: +r.height || 0, autor: lim(r.creator, 80), licenca: lim(((r.license || '') + ' ' + (r.license_version || '')).toUpperCase(), 30), pagina: seguro(r.foreign_landing_url) ? r.foreign_landing_url : ''
  }));
}
function _leWikimedia(j) {
  const pg = (j && j.query && j.query.pages) || {};
  return Object.values(pg).sort((a, b) => (a.index || 0) - (b.index || 0)).map((p) => {
    const ii = (p.imageinfo || [])[0]; if (!ii || !seguro(ii.url)) return null;
    const meta = ii.extmetadata || {}, tira = (s) => lim(String((s && s.value) || '').replace(/<[^>]+>/g, ''), 80);
    return { id: 'wm:' + p.pageid, fonte: 'wikimedia', titulo: lim(String(p.title || '').replace(/^File:|^Arquivo:/, '').replace(/\.\w+$/, ''), 120), mini: seguro(ii.thumburl) ? ii.thumburl : ii.url, url: ii.url,
      tipo: tipoDe(ii.url), w: +ii.width || 0, h: +ii.height || 0, autor: tira(meta.Artist), licenca: tira(meta.LicenseShortName), pagina: seguro(ii.descriptionurl) ? ii.descriptionurl : '' };
  }).filter(Boolean).filter((i) => !/\.(pdf|djvu|tiff?|svg|ogg|ogv|webm|wav)$/i.test(i.url));
}
function _leSafebooru(j) {
  const L = Array.isArray(j) ? j : (j && Array.isArray(j.post) ? j.post : []);
  return L.filter((p) => p && p.directory != null && p.image && (!p.rating || /^(s|safe|general)/i.test(p.rating))).map((p) => {
    const url = 'https://safebooru.org/images/' + p.directory + '/' + p.image;
    const mini = 'https://safebooru.org/thumbnails/' + p.directory + '/thumbnail_' + String(p.image).replace(/\.\w+$/, '.jpg');
    return { id: 'sb:' + p.id, fonte: 'safebooru', titulo: lim(String(p.tags || '').split(' ').slice(0, 6).join(' '), 120), mini, url, tipo: tipoDe(url), w: +p.width || 0, h: +p.height || 0, autor: '', licenca: '', pagina: 'https://safebooru.org/index.php?page=post&s=view&id=' + p.id };
  });
}
function _leSakuga(j) {
  return (Array.isArray(j) ? j : []).filter((p) => p && p.rating === 's' && seguro(p.file_url)).map((p) => ({
    id: 'sk:' + p.id, fonte: 'sakuga', titulo: lim(String(p.tags || '').split(' ').slice(0, 6).join(' ').replace(/_/g, ' '), 120), mini: seguro(p.preview_url) ? p.preview_url : '', url: p.file_url,
    tipo: tipoDe(p.file_url), w: +p.width || 0, h: +p.height || 0, autor: lim(p.author, 60), licenca: '', pagina: 'https://www.sakugabooru.com/post/show/' + p.id
  }));
}

/* tags de booru: "kick fight" -> "kick fight" (cada palavra uma tag; espaços dentro de tag viram _ com aspas) */
function _tagsBooru(texto) {
  const t = String(texto || '').trim().toLowerCase();
  const m = t.match(/"[^"]+"|\S+/g) || [];
  return m.map((x) => x.replace(/^"|"$/g, '').trim().replace(/\s+/g, '_')).filter(Boolean).slice(0, 6).join(' ');
}
function _url(fonte, texto, pagina) {
  const q = encodeURIComponent(String(texto || '').trim().slice(0, 120)), pg = Math.max(1, +pagina || 1);
  if (fonte === 'openverse') return 'https://api.openverse.org/v1/images/?q=' + q + '&page_size=' + POR_PAGINA + '&page=' + pg + '&mature=false';
  if (fonte === 'wikimedia') return 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=' + POR_PAGINA + '&gsroffset=' + ((pg - 1) * POR_PAGINA)
    + '&gsrsearch=' + encodeURIComponent('filetype:bitmap ' + String(texto || '').trim().slice(0, 120)) + '&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=360&iiextmetadatafilter=Artist|LicenseShortName&origin=*';
  if (fonte === 'safebooru') return 'https://safebooru.org/index.php?page=dapi&s=post&q=index&json=1&limit=' + POR_PAGINA + '&pid=' + (pg - 1) + '&tags=' + encodeURIComponent(_tagsBooru(texto));
  if (fonte === 'sakuga') return 'https://www.sakugabooru.com/post.json?limit=' + POR_PAGINA + '&page=' + pg + '&tags=' + encodeURIComponent((_tagsBooru(texto) + ' rating:safe').trim());
  return '';
}
const LE = { openverse: _leOpenverse, wikimedia: _leWikimedia, safebooru: _leSafebooru, sakuga: _leSakuga };

let _fetch = (...a) => fetch(...a);
/* os boorus recusam arquivo pedido sem "de onde veio" (anti-hotlink): manda a página do próprio site como Referer */
function _referer(url) { const m = /^https:\/\/(?:[\w-]+\.)*(sakugabooru\.com|safebooru\.org)\//i.exec(String(url || '')); return m ? 'https://' + (/sakuga/i.test(m[1]) ? 'www.sakugabooru.com' : 'safebooru.org') + '/' : ''; }
async function _pega(url, ms) {
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), ms || 15000);
  const headers = { 'User-Agent': UA, Accept: 'application/json,image/*,video/*,*/*' }, ref = _referer(url); if (ref) headers.Referer = ref;
  try { return await _fetch(url, { headers, signal: ctrl.signal, redirect: 'follow' }); }
  finally { clearTimeout(t); }
}

/* "Todos": as 4 fontes ao mesmo tempo, resultados intercalados (um de cada). Fonte que falhar não atrapalha as outras. */
async function buscarTodos(texto, pagina, so) {
  const fontes = (so && so.length ? so : Object.keys(FONTES)).filter((f) => FONTES[f]);
  const rs = await Promise.all(fontes.map((f) => buscar(f, texto, pagina)));
  const itens = [], max = Math.max(0, ...rs.map((r) => r.itens.length));
  for (let k = 0; k < max; k++) for (const r of rs) if (r.itens[k]) itens.push(r.itens[k]);
  const falhou = fontes.filter((f, i) => !rs[i].ok).map((f) => FONTES[f].nome);
  return { ok: itens.length > 0 || !falhou.length, itens, mais: rs.some((r) => r.mais),
    msg: (itens.length ? '' : 'Nada encontrado (Safebooru e Sakugabooru procuram por tags em inglês, ex.: running, sword).') + (falhou.length ? ' Não responderam: ' + falhou.join(', ') + '.' : '') };
}
async function buscar(fonte, texto, pagina) {
  if (fonte === 'todos') return buscarTodos(texto, pagina);
  if (!FONTES[fonte]) return { ok: false, itens: [], msg: 'Fonte desconhecida.' };
  if (!String(texto || '').trim() && fonte !== 'sakuga') return { ok: false, itens: [], msg: 'Escreva o que procurar.' };
  try {
    const r = await _pega(_url(fonte, texto, pagina));
    if (!r.ok) return { ok: false, itens: [], msg: FONTES[fonte].nome + ' respondeu com erro (HTTP ' + r.status + '). Tente de novo daqui a pouco ou use outra fonte.' };
    const txt = await r.text();
    let j; try { j = txt.trim() ? JSON.parse(txt) : []; } catch (e) { /* esperado: booru sem resultado responde vazio ou XML */ j = []; }
    const itens = LE[fonte](j);
    return { ok: true, itens, mais: itens.length >= POR_PAGINA * 0.8, msg: itens.length ? '' : 'Nada encontrado em ' + FONTES[fonte].nome + (fonte === 'safebooru' || fonte === 'sakuga' ? ' (aqui a busca é por tags em inglês, ex.: running, sword, hair_flip).' : '.') };
  } catch (e) {
    _avisaErro('busca-web:110', e);
    return { ok: false, itens: [], msg: /abort/i.test(String(e && e.message)) ? FONTES[fonte].nome + ' demorou demais para responder.' : 'Sem conexão com ' + FONTES[fonte].nome + '.' };
  }
}

/* miniaturas como data: (as telas do Du-Du não carregam imagem de fora, por segurança). 8 de cada vez; a que falhar fica sem. */
const HOSTS_MINI = /^https:\/\/([\w-]+\.)*(openverse\.org|wikimedia\.org|flickr\.com|staticflickr\.com|safebooru\.org|sakugabooru\.com|wikipedia\.org)\//i;
async function comMinis(itens) {
  let i = 0;
  const um = async () => {
    while (i < itens.length) {
      const it = itens[i++]; const u = it.mini || (it.tipo === 'imagem' ? it.url : '');
      if (!u || !HOSTS_MINI.test(u)) continue;
      try {
        const r = await _pega(u, 12000); if (!r.ok) continue;
        const tipo = (r.headers && r.headers.get && r.headers.get('content-type')) || 'image/jpeg'; if (!/^image\//.test(tipo)) continue;
        const b = Buffer.from(await r.arrayBuffer()); if (b.length > 3 * 1024 * 1024) continue;
        it.miniData = 'data:' + tipo.split(';')[0] + ';base64,' + b.toString('base64');
      } catch (e) { /* esperado: miniatura que não veio fica em branco */ }
    }
  };
  await Promise.all(Array.from({ length: 8 }, um));
  return itens;
}

const RE_EXT = /\.(jpe?g|png|gif|webp|bmp|mp4|webm)$/i;
function _nomeArquivo(item) {
  const ext = ((RE_EXT.exec(String(item.url || '').split('?')[0]) || [])[1] || 'jpg').toLowerCase();
  const base = lim(item.titulo || item.fonte, 60).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim() || 'imagem';
  return base + ' (' + String(item.id || '').replace(/[^\w-]/g, '-') + ').' + ext;
}
/** Baixa para a pasta (cria se precisar). Até 150 MB. Devolve o caminho. */
async function baixar(item, pasta, opc) {
  const MAX = Math.max(1, Math.min(150, +(opc && opc.maxMB) || 150)) * 1024 * 1024;
  if (!item || !seguro(item.url)) return { ok: false, msg: 'Endereço inválido.' };
  try {
    fs.mkdirSync(pasta, { recursive: true });
    let f = path.join(pasta, _nomeArquivo(item));
    if (fs.existsSync(f)) return { ok: true, arquivo: f, ja: true };
    const r = await _pega(item.url, 120000);
    if (!r.ok) return { ok: false, msg: 'O site não deixou baixar (HTTP ' + r.status + ').' };
    const tam = +r.headers.get('content-length') || 0; if (tam > MAX) return { ok: false, msg: 'Arquivo grande demais (máx. ' + Math.round(MAX / 1048576) + ' MB).' };
    const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > MAX) return { ok: false, msg: 'Arquivo grande demais (máx. ' + Math.round(MAX / 1048576) + ' MB).' };
    fs.writeFileSync(f + '.tmp', buf); fs.renameSync(f + '.tmp', f);
    return { ok: true, arquivo: f, bytes: buf.length };
  } catch (e) { _avisaErro('busca-web:155', e); return { ok: false, msg: 'Não consegui baixar: ' + lim(e && e.message, 100) }; }
}

module.exports = { _referer, FONTES, buscar, buscarTodos, baixar, comMinis, HOSTS_MINI, _leOpenverse, _leWikimedia, _leSafebooru, _leSakuga, _tagsBooru, _url, _nomeArquivo, _teste: { fetch: (f) => { _fetch = f; } } };
