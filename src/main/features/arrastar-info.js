'use strict';
/**
 * @module features/arrastar-info
 * @description O que a extensão do navegador sabe fazer, a partir só do que vem no arraste (o arrastar universal não
 * enxerga a página): achar o endereço da imagem original (Google/Bing Imagens, src preguiçoso, srcset), tentar a versão
 * maior (Pinterest originals, Twitter name=orig, ArtStation 4k, Tumblr 2048, Reddit i.redd.it, pixiv img-master),
 * o link do post e quem postou (Twitter/X, DeviantArt, Instagram, Tumblr) e o Referer que alguns sites exigem (pixiv).
 * Funções puras, sem rede: testadas em tests/arrastar-universal.js.
 */

/** Versões maiores primeiro; a original por último (a mesma lista da extensão: extensao-arrastar/background.js). */
function urlsMaiores(url) {
  const u = String(url || '');
  const out = [];
  if (/^https:\/\/i\.pinimg\.com\/\d+x\d*\//.test(u)) out.push(u.replace(/\/\d+x\d*\//, '/originals/'));
  if (/^https:\/\/pbs\.twimg\.com\/media\//.test(u)) { try { const x = new URL(u); x.searchParams.set('name', 'orig'); out.push(x.toString()); } catch (_) {} }
  if (/^https:\/\/cdn[a-z]?\.artstation\.com\/p\/assets\/images\/images\//.test(u)) {
    out.push(u.replace(/\/(?:smaller_square|small_square|small|medium|micro_square|large)\/(?=[^/]+$)/, '/4k/'));
    out.push(u.replace(/\/(?:smaller_square|small_square|small|medium|micro_square)\/(?=[^/]+$)/, '/large/'));
  }
  if (/^https:\/\/\d+\.media\.tumblr\.com\//.test(u)) out.push(u.replace(/\/s\d+x\d+(\/|_)/, '/s2048x3072$1'));
  { const m = /^https:\/\/preview\.redd\.it\/([^?#]+)/.exec(u); if (m) out.push('https://i.redd.it/' + m[1]); }
  if (/^https:\/\/i\.pximg\.net\/c\/[^/]+\/img-master\//.test(u)) out.push(u.replace(/\/c\/[^/]+\/img-master\//, '/img-master/'));
  out.push(u);
  return [...new Set(out.filter(Boolean))];
}

const _attr = (tag, nome) => { const m = new RegExp('\\b' + nome + '\\s*=\\s*(["\'])([^"\']*)\\1', 'i').exec(tag); return m ? m[2].replace(/&amp;/g, '&').trim() : ''; };
const _http = (u) => /^(https?:|data:image\/)/i.test(u || '');
function _maiorSrcset(ss) {
  let melhor = '', mw = 0;
  for (const p of String(ss || '').split(',')) {
    const [u, d] = p.trim().split(/\s+/);
    const w = d ? parseFloat(d) * (/x$/i.test(d) ? 1000 : 1) : 1;
    if (_http(u) && w > mw) { mw = w; melhor = u; }
  }
  return melhor;
}
function _originalDoLink(link) {
  try { const u = new URL(link); const v = u.searchParams.get('imgurl') || u.searchParams.get('mediaurl'); if (v && /^https?:/.test(v)) return { url: v, pagina: u.searchParams.get('imgrefurl') || '' }; } catch (_) {}
  return null;
}
/** Quem postou, a partir de um link de post/perfil. */
function _deQuem(link) {
  const o = { pagina: '', artista: '', perfil: '', titulo: '' };
  let u; try { u = new URL(link); } catch (_) { return o; }
  const h = u.hostname.replace(/^(www|mobile|m)\./, '');
  let m;
  if (/^(x|twitter)\.com$/.test(h) && (m = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/.exec(u.pathname))) {
    o.pagina = 'https://x.com/' + m[1] + '/status/' + m[2]; o.artista = '@' + m[1]; o.perfil = 'https://x.com/' + m[1]; o.titulo = '@' + m[1] + ' ' + m[2];
  } else if (/(^|\.)deviantart\.com$/.test(h) && (m = /^\/([\w-]+)\/art\/([\w-]+)/.exec(u.pathname))) {
    o.pagina = 'https://www.deviantart.com/' + m[1] + '/art/' + m[2]; o.artista = '@' + m[1]; o.perfil = 'https://www.deviantart.com/' + m[1]; o.titulo = m[2].replace(/-\d+$/, '').replace(/-/g, ' ');
  } else if (h === 'instagram.com' && (m = /^\/([\w.]{1,30})\/?$/.exec(u.pathname)) && !/^(explore|reels?|stories|p|direct|accounts)$/.test(m[1])) {
    o.artista = '@' + m[1]; o.perfil = 'https://www.instagram.com/' + m[1] + '/';
  } else if (h === 'instagram.com' && (m = /^\/(p|reel)\/([\w-]+)/.exec(u.pathname))) {
    o.pagina = 'https://www.instagram.com/' + m[1] + '/' + m[2] + '/';
  } else if ((m = /^([\w-]+)\.tumblr\.com$/.exec(h)) && m[1] !== 'www' && m[1] !== 'media') {
    o.pagina = u.href.split(/[?#]/)[0]; o.artista = '@' + m[1]; o.perfil = 'https://' + m[1] + '.tumblr.com/';
  } else if (/(^|\.)pinterest\./.test(h) && (m = /\/pin\/(\d+)/.exec(u.pathname))) {
    o.pagina = 'https://www.pinterest.com/pin/' + m[1] + '/';
  } else if (/(^|\.)(artstation\.com|pixiv\.net)$/.test(h) && /\/(artwork|artworks)\//.test(u.pathname)) {
    o.pagina = u.href.split(/[?#]/)[0];
  }
  return o;
}
const _altUtil = (a) => (a && a.length > 3 && !/^(image|imagem|foto|photo|picture|img|media|pin)$/i.test(a) ? a.slice(0, 80) : '');
function _referer(url, pagina) {
  if (/^https:\/\/i\.pximg\.net\//.test(url)) return 'https://www.pixiv.net/';
  try { if (pagina) return new URL(pagina).origin + '/'; } catch (_) {}
  return '';
}

/**
 * @param {{ html?: string, uriList?: string, texto?: string }} m o que veio no arraste
 * @returns {{ url: string, pagina: string, artista: string, perfil: string, titulo: string, referer: string }}
 */
function analisa(m) {
  m = m || {};
  const html = String(m.html || '').slice(0, 200000);
  const links = String(m.uriList || '').split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith('#') && /^https?:/i.test(x));
  const tx = String(m.texto || '').trim();
  let url = '', pagina = '';
  const tag = (/<img\b[^>]*>/i.exec(html) || [''])[0];
  if (tag) {
    const cand = [_maiorSrcset(_attr(tag, 'data-srcset')), _maiorSrcset(_attr(tag, 'srcset')), _attr(tag, 'data-original'), _attr(tag, 'data-src'), _attr(tag, 'data-lazy-src'), _attr(tag, 'src')];
    url = cand.find((u) => _http(u) && !/^data:image\/(gif|svg)/i.test(u)) || '';
  }
  const hrefs = [...html.matchAll(/<a\b[^>]*\bhref\s*=\s*(["'])([^"']+)\1/gi)].map((x) => x[2].replace(/&amp;/g, '&')).filter((x) => /^https?:/i.test(x));
  /* Google/Bing Imagens: o link em volta da miniatura tem a original */
  for (const l of [...links, ...hrefs]) { const o = _originalDoLink(l); if (o) { url = o.url; pagina = o.pagina; break; } }
  if (!url) url = links.find((l) => /\.(png|jpe?g|jfif|gif|webp|avif|bmp)(\?|#|$)/i.test(l)) || links.find((l) => /^https:\/\/(pbs\.twimg\.com|i\.pinimg\.com|i\.redd\.it|i\.pximg\.net|[\w.-]*media\.tumblr\.com)\//.test(l)) || '';
  if (!url && /^https?:\/\/\S+$/i.test(tx)) url = tx;
  /* link do post: o uri-list (quando a imagem está dentro de um link) ou um <a> do html */
  let quem = { pagina: '', artista: '', perfil: '', titulo: '' };
  for (const l of [...links, ...hrefs]) { if (l === url) continue; const q = _deQuem(l); if (q.pagina || q.artista) { quem = q; break; } }
  if (!pagina) pagina = quem.pagina || links.find((l) => l !== url && !/\.(png|jpe?g|gif|webp|avif|bmp)(\?|#|$)/i.test(l)) || '';
  return { url, pagina, artista: quem.artista, perfil: quem.perfil, titulo: quem.titulo || _altUtil(_attr(tag, 'alt')), referer: _referer(url, pagina) };
}

module.exports = { urlsMaiores, analisa };
