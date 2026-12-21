'use strict';
/**
 * @module galeria/baixaImagem
 * @description Baixa a imagem de um endereço que chegou num arraste (imagem arrastada direto de um site para a
 * Galeria ou para a coluna de programas, sem a extensão). Só http/https ou data:image; até 60 MB e 25 s; e só
 * aceita o que É imagem (confere os primeiros bytes, não o nome nem o tipo que o site diz).
 */
const path = require('path');

const MAX = 60 * 1024 * 1024;
const TEMPO = 25000;
let _fetch = (...a) => fetch(...a);

function _tipo(buf) { return require('./ponte').tipoImagem(buf); }

/* nome do arquivo a partir do endereço ("https://site/img/gato.jpg?x=1" -> "gato") */
function nomeDe(url, ext) {
  let base = '';
  try { if (!/^data:/i.test(url)) base = decodeURIComponent(path.basename(new URL(url).pathname)).replace(/\.[a-z0-9]{2,5}$/i, ''); } catch (_) {}
  base = base.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80);
  if (!base || base.length < 2 || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) {
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    base = 'arrastada ' + d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + '-' + z(d.getMinutes()) + '-' + z(d.getSeconds());
  }
  return base + '.' + ext;
}

/** → { ok, buf, ext, nome } | { ok:false, msg }. opts.referer: página de onde veio (sites como o pixiv exigem). */
async function baixar(url, opts) {
  url = String(url || '').trim();
  const dm = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\s]+)$/i.exec(url);
  if (dm) {
    if (dm[1].length > MAX * 1.4) return { ok: false, msg: 'Imagem grande demais (mais de 60 MB).' };
    const buf = Buffer.from(dm[1].replace(/\s+/g, ''), 'base64');
    const ext = _tipo(buf);
    return ext ? { ok: true, buf, ext, nome: nomeDe(url, ext) } : { ok: false, msg: 'Isso não é uma imagem que eu reconheça.' };
  }
  let u; try { u = new URL(url); } catch (_) { return { ok: false, msg: 'Não entendi o endereço da imagem.' }; }
  if (!/^https?:$/.test(u.protocol)) return { ok: false, msg: 'Só consigo baixar imagens de sites (http/https).' };
  let r;
  try {
    r = await _fetch(u.href, {
      redirect: 'follow', signal: AbortSignal.timeout(TEMPO),
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/png,image/*;q=0.8,*/*;q=0.5', Referer: (opts && /^https?:\/\//.test(String(opts.referer || '')) ? String(opts.referer) : u.origin + '/') }
    });
  } catch (e) { return { ok: false, msg: /timeout|abort/i.test(String(e && (e.name + e.message))) ? 'O site demorou demais para mandar a imagem.' : 'Não consegui baixar a imagem desse site.' }; }
  if (!r.ok) return { ok: false, msg: 'O site não deixou baixar a imagem (erro ' + r.status + ').' };
  const tam = +r.headers.get('content-length') || 0;
  if (tam > MAX) return { ok: false, msg: 'Imagem grande demais (mais de 60 MB).' };
  let buf;
  try {
    const partes = []; let n = 0;
    for await (const p of r.body) { n += p.length; if (n > MAX) return { ok: false, msg: 'Imagem grande demais (mais de 60 MB).' }; partes.push(Buffer.from(p)); }
    buf = Buffer.concat(partes);
  } catch (_) { return { ok: false, msg: 'A imagem chegou pela metade.' }; }
  const ext = _tipo(buf);
  if (!ext) return { ok: false, msg: 'Esse endereço não é de uma imagem (pode ser a página, não a imagem). Tente arrastar a própria imagem.' };
  return { ok: true, buf, ext, nome: nomeDe(u.href, ext) };
}

module.exports = { baixar, nomeDe, _setFetch: (f) => { _fetch = f; } };
