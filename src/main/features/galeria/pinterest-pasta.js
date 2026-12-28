'use strict';
const { avisa: _avisaErro } = require('../../utils/aviso-erro');
/**
 * @module galeria/pinterest-pasta
 * @description Pasta do Pinterest direto na Galeria (28/12, fila do Lucas: "boards do Pinterest"), sem a extensão:
 * cole/solte o link de uma pasta (ou seção, ou perfil) e o Du-Du lista os pins pela mesma lógica da extensão
 * (extensao-pinterest/pinterest.js, que já exporta as funções) e baixa as imagens para
 * <1ª pasta da Galeria>\Pinterest\<nome da pasta>, com os _pins-NNN.json que a Galeria já lê (título, descrição,
 * link de cada pin). Sem login: só pastas públicas (as secretas continuam pela extensão, que usa o navegador).
 *   importar(url, { aoProgresso }) -> { ok, n, novos, falhas, pasta, msg }
 */
const fs = require('fs');
const path = require('path');
const BASE = 'https://www.pinterest.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
let _rodando = false;
let _net = (u, o) => require('electron').net.fetch(u, o);

function _modExt() {
  const cands = [];
  try { const app = require('electron').app; cands.push(app.isPackaged ? path.join(process.resourcesPath, 'extensoes', 'extensao-pinterest', 'pinterest.js') : path.join(app.getAppPath(), 'extensao-pinterest', 'pinterest.js')); } catch (_) { /* esperado: fora do Electron (testes) */ }
  cands.push(path.join(__dirname, '..', '..', '..', '..', 'extensao-pinterest', 'pinterest.js'));
  for (const c of cands) if (fs.existsSync(c)) return require(c);
  throw new Error('não achei extensao-pinterest/pinterest.js');
}
const limpaNome = (s, max) => {
  let t = String(s || '').normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/g, '').replace(/^[. ]+/g, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(t)) t = '_' + t;
  return (t || 'sem nome').slice(0, max || 80).trim();
};
/** link → caminho da pasta ({ usuario, pasta, secao } ou { usuario, perfil }) ou null */
function caminhoDoLink(url) {
  let u; try { u = new URL(String(url || '').trim()); } catch (_) { return null; }
  if (!/(^|\.)pinterest\.[a-z.]{2,8}$/i.test(u.hostname) && !/^pin\.it$/i.test(u.hostname)) return null;
  if (/^pin\.it$/i.test(u.hostname)) return null;   // link curto: precisa abrir no navegador
  return _modExt().lerCaminho(u.pathname);
}
/* a chamada da API do site, sem os cookies da pessoa */
function _fetchFn(u, init) {
  const h = Object.assign({}, (init && init.headers) || {}, { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8' });
  return _net(/^https?:/i.test(u) ? u : BASE + u, { headers: h });
}
/* os dados que a página da pasta já traz (plano B da extensão para achar a pasta) */
async function _doc(cam) {
  try {
    const r = await _net(BASE + '/' + encodeURIComponent(cam.usuario) + '/' + encodeURIComponent(cam.pasta || '') + '/', { headers: { 'User-Agent': UA } });
    const html = r.ok ? await r.text() : '';
    return { getElementById: (id) => { const m = new RegExp('<script[^>]*id="' + id + '"[^>]*>([\\s\\S]*?)</script>').exec(html); return m ? { textContent: m[1] } : null; } };
  } catch (_) { return { getElementById: () => null }; }
}
function _raizPadrao() {
  const cfg = require('../../config-store');
  let raiz = ((cfg.get('galeria.pastas', []) || []).filter((x) => typeof x === 'string' && x.trim())[0]) || '';
  if (!raiz) raiz = path.join(require('electron').app.getPath('pictures'), 'Galeria Du-Du');
  return raiz;
}
async function importar(url, o = {}) {
  if (_rodando) return { ok: false, msg: 'Já estou baixando uma pasta do Pinterest.' };
  const ext = _modExt();
  const cam = caminhoDoLink(url);
  if (!cam) return { ok: false, msg: 'Esse link não parece uma pasta do Pinterest (pinterest.com/usuário/pasta/).' };
  _rodando = true;
  const prog = (t) => { try { if (o.aoProgresso) o.aoProgresso(t); } catch (_) { /* esperado: janela fechou */ } };
  try {
    prog('Listando os pins…');
    let r;
    try {
      r = cam.perfil ? await ext.listarPerfil(cam, { secoes: true }, (n) => prog('Listando… ' + n + ' pins'), _fetchFn)
        : await ext.listarPins(cam, { secoes: true }, (n) => prog('Listando… ' + n + ' pins'), _fetchFn, await _doc(cam));
    } catch (e) {
      return { ok: false, msg: 'O Pinterest não deixou listar essa pasta (' + String((e && e.message) || e).slice(0, 80) + '). Se ela for secreta, use a extensão “Baixar pasta do Pinterest”.' };
    }
    const pins = (r && r.pins) || [];
    if (!pins.length) return { ok: false, msg: 'Não achei pins nessa pasta.' };
    const raizGal = o.raiz || _raizPadrao();
    const pasta = path.join(raizGal, 'Pinterest', limpaNome((r.info && r.info.nome) || cam.pasta || cam.usuario, 80));
    fs.mkdirSync(pasta, { recursive: true });
    const sub = (p) => [p.grupo, p.secao].filter(Boolean).map((x) => limpaNome(x, 60));
    /* metadados primeiro (a Galeria nomeia as imagens assim que elas chegam) */
    for (let n = 0; n * 1000 < pins.length; n++) {
      const lote = pins.slice(n * 1000, (n + 1) * 1000);
      const obj = { fonte: 'pinterest', pasta: (r.info && r.info.nome) || '', gerado: new Date().toISOString(), versao: 1, porDudu: true,
        pins: lote.map((p) => ({ id: p.id, arquivo: sub(p).map((x) => x + '/').join('') + p.id + '.' + (p.ext || 'jpg'), titulo: p.titulo, desc: p.desc, link: p.link, pin: BASE + '/pin/' + p.id + '/', secao: p.secao, pasta: p.grupo || '', cor: p.cor, video: !!p.video })) };
      require('../../dados').gravar(path.join(pasta, '_pins-' + String(n + 1).padStart(3, '0') + '.json'), obj);
    }
    const baixa = require('./baixaImagem');
    let feitos = 0, novos = 0, falhas = 0, i = 0;
    const um = async () => {
      while (i < pins.length) {
        const p = pins[i++];
        const dir = path.join(pasta, ...sub(p)), arq = path.join(dir, p.id + '.' + (p.ext || 'jpg'));
        try {
          if (!fs.existsSync(arq)) {
            let b = await baixa.baixar(p.url, { referer: BASE + '/' });
            if ((!b || !b.ok) && p.alt) b = await baixa.baixar(p.alt, { referer: BASE + '/' });
            if (b && b.ok) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, p.id + '.' + (b.ext || p.ext || 'jpg').replace('jpeg', 'jpg')), b.buf); novos++; }
            else falhas++;
          }
        } catch (e) { falhas++; if (falhas < 3) _avisaErro('pinterest-pasta:99', e); }
        if (++feitos % 10 === 0) prog('Baixando… ' + feitos + ' de ' + pins.length);
      }
    };
    await Promise.all([um(), um(), um(), um()]);   // 4 de cada vez: rápido sem incomodar o site
    /* a pasta entra na Galeria (se a raiz ainda não era dela) e é lida de novo */
    try { const gal = require('./index'); const ja = (require('../../config-store').get('galeria.pastas', []) || []).some((x) => path.resolve(x).toLowerCase() === path.resolve(raizGal).toLowerCase()); if (!ja && gal.adicionarPasta) await gal.adicionarPasta(raizGal); else if (gal.indexarPasta) gal.indexarPasta(raizGal); } catch (e) { _avisaErro('pinterest-pasta:105', e); }
    console.log('[pinterest-pasta] ' + pins.length + ' pins, ' + novos + ' novos, ' + falhas + ' falharam → ' + pasta);
    return { ok: true, n: pins.length, novos, falhas, pasta, msg: novos + ' imagens novas de “' + path.basename(pasta) + '”' + (falhas ? ' (' + falhas + ' não baixaram)' : '') + '. Está em Pastas.' };
  } catch (e) { _avisaErro('pinterest-pasta:108', e); return { ok: false, msg: 'Não consegui baixar essa pasta do Pinterest.' }; }
  finally { _rodando = false; }
}
module.exports = { importar, caminhoDoLink, _setNet: (f) => { _net = f; } };
