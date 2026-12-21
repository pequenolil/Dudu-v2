'use strict';
/**
 * @module galeria/ponte
 * @description Canal local para a extensão "Du-Du: arrastar para a Galeria".
 *
 * Servidor HTTP só em 127.0.0.1 (porta 41620; se ocupada, até 41624). Regras:
 *   - Só responde a extensões de navegador (cabeçalho Origin chrome-extension:// ou moz-extension://).
 *     Um site comum não consegue usar o canal: o navegador manda a Origin do site, e ela é recusada.
 *   - Na primeira vez, a extensão pede para parear: o Du-Du mostra uma janela "Permitir?". Só com o sim ela
 *     recebe um token; todo pedido depois precisa dele (galeria.ponteTokens guarda um token por extensão).
 *   - Só grava arquivos que SÃO imagem (confere os primeiros bytes), dentro de uma pasta da Galeria
 *     (nunca fora delas) ou manda para uma pasta do Eagle (pela API dele).
 *
 *   GET  /dudu/ola        -> { app: 'dudu', pareado }
 *   POST /dudu/parear     -> { ok, token }  (depois da janela de permissão)
 *   GET  /dudu/destinos   -> { galeria: [{ id, nome, nivel }], eagle: { online, pastas: [{ id, nome, nivel }] } }
 *   POST /dudu/salvar     { destino, dados (base64), url, pagina, titulo, artista, artistaNome, perfil } -> { ok, msg }
 *                         artista ("@fulano") vira tag; nome e perfil vão para a nota
 *   POST /dudu/novaPasta  { pai (id da pasta ou vazio), nome } -> { ok, id, nome }
 *   POST /dudu/contexto   { url, pagina, titulo, artista, artistaNome, perfil } | { fim } -> { ok }  (imagem que está sendo
 *                         arrastada: o painel do arrastar universal usa ao salvar; ola.painel diz se é ele que mostra as pastas)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const PORTAS = [41620, 41621, 41622, 41623, 41624];
const MAX_CORPO = 60 * 1024 * 1024;   // 60 MB (imagem em base64)
const config = () => require('../../config-store');

let _srv = null, _porta = 0, _dialogoAberto = false;

/* ---------- utilidades ---------- */
/* Identifica a extensão. Com Origin: só chrome-extension:// ou moz-extension://. Sem Origin (alguns pedidos de
 * extensão não mandam): aceita o cabeçalho X-Dudu-Ext. Um site não consegue mandar cabeçalho próprio sem o
 * navegador pedir licença antes (preflight CORS), e este canal nunca dá essa licença; e todo pedido de site
 * para outro endereço leva Origin, que aqui é recusada. */
function _origemExt(req) {
  const o = req.headers.origin;
  if (o !== undefined) {
    const m = /^(chrome-extension|moz-extension):\/\/([a-z0-9-]{8,64})$/i.exec(String(o));
    return m ? m[2].toLowerCase() : null;
  }
  const x = String(req.headers['x-dudu-ext'] || '');
  return /^[a-z0-9-]{8,64}$/i.test(x) ? x.toLowerCase() : null;
}
function _tokens() { const t = config().get('galeria.ponteTokens', {}); return t && typeof t === 'object' ? t : {}; }
function _tokenOk(ext, tok) {
  const salvo = _tokens()[ext];
  if (!salvo || !tok) return false;
  const a = Buffer.from(String(salvo)), b = Buffer.from(String(tok));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function _json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function _corpo(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const partes = [];
    req.on('data', (c) => { n += c.length; if (n > MAX_CORPO) { reject(new Error('grande demais')); req.destroy(); } else partes.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(partes).toString('utf8') || '{}')); } catch (e) { reject(new Error('json inválido')); } });
    req.on('error', reject);
  });
}

/** Tipo da imagem pelos primeiros bytes (não confia em nome nem em mime). */
function tipoImagem(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  if (buf[0] === 0x42 && buf[1] === 0x4d) return 'bmp';
  if (buf.toString('ascii', 4, 8) === 'ftyp' && /avif|avis/.test(buf.toString('ascii', 8, 12))) return 'avif';
  return null;
}

function _nomeArquivo(titulo, url, ext) {
  let base = String(titulo || '').trim();
  if (!base) { try { base = decodeURIComponent(path.basename(new URL(url).pathname)).replace(/\.[a-z0-9]{2,5}$/i, ''); } catch (_) {} }
  base = base.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80);
  if (!base || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base = 'imagem ' + new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  return base + '.' + ext;
}
function _unico(dir, nome) {
  const p = path.parse(nome);
  let alvo = path.join(dir, nome), k = 1;
  while (fs.existsSync(alvo)) alvo = path.join(dir, p.name + ' (' + (k++) + ')' + p.ext);
  return alvo;
}

/* ---------- destinos ---------- */
const _idPasta = (p) => 'g:' + Buffer.from(path.resolve(p), 'utf8').toString('base64url');
function _pastaDoId(id) {
  if (!/^g:[\w-]+$/.test(String(id || ''))) return null;
  let p; try { p = Buffer.from(String(id).slice(2), 'base64url').toString('utf8'); } catch (_) { return null; }
  return path.resolve(p);
}
function _raizes() { const v = config().get('galeria.pastas', []); return (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => path.resolve(x)); }
/** Raiz da Galeria que contém a pasta (ou null se a pasta estiver fora de todas). */
function raizDe(pasta) {
  const p = path.resolve(pasta).toLowerCase();
  return _raizes().find((r) => p === r.toLowerCase() || p.startsWith(r.toLowerCase() + path.sep)) || null;
}

function destinosGaleria() {
  const out = [];
  const anda = (dir, nivel) => {
    if (out.length >= 400) return;
    out.push({ id: _idPasta(dir), nome: path.basename(dir) || dir, nivel });
    if (nivel >= 2) return;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of ents.filter((x) => x.isDirectory() && !/^[.$_]/.test(x.name) && !/\.library$/i.test(x.name) && x.name !== 'node_modules').sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))) anda(path.join(dir, e.name), nivel + 1);
  };
  for (const r of _raizes()) if (fs.existsSync(r)) anda(r, 0);
  return out;
}

async function destinos() {
  const eagle = require('../eagle-bridge');
  let eag = { online: false, pastas: [] };
  if (config().get('galeria.eagle', true) !== false) {
    const st = await eagle.status();
    if (st.online) { const pf = await eagle.pastas(); eag = { online: true, biblioteca: st.biblioteca && st.biblioteca.nome, pastas: pf.ok ? pf.pastas.map((f) => ({ id: 'e:' + f.id, nome: f.nome, nivel: f.nivel || 0 })) : [] }; }
  }
  return { galeria: destinosGaleria(), eagle: eag };
}

/* ---------- salvar ---------- */
async function salvar(b) {
  const buf = Buffer.from(String(b.dados || ''), 'base64');
  const ext = tipoImagem(buf);
  if (!ext) return { ok: false, msg: 'Isso não é uma imagem que eu reconheça (png, jpg, gif, webp, bmp, avif).' };
  const url = String(b.url || '').slice(0, 2000), pagina = String(b.pagina || '').slice(0, 2000);
  const origem = /^https?:\/\//i.test(pagina) ? pagina : (/^https?:\/\//i.test(url) ? url : '');
  const destino = String(b.destino || '');
  /* quem postou (Twitter/X, Instagram, DeviantArt): tag "@fulano" + nota com o nome e o perfil */
  const artista = /^@[\w.-]{1,40}$/.test(String(b.artista || '')) ? String(b.artista) : '';
  const nomeArt = String(b.artistaNome || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80);
  const perfil = /^https:\/\/[^\s]{1,300}$/.test(String(b.perfil || '')) ? String(b.perfil) : '';
  const tagsArt = artista ? [artista.toLowerCase()] : [];
  const notaArt = artista ? 'Artista: ' + (nomeArt && nomeArt.toLowerCase() !== artista.slice(1).toLowerCase() ? nomeArt + ' (' + artista + ')' : artista) + (perfil ? ' — ' + perfil : '') : '';

  if (destino.startsWith('e:')) {
    const fid = destino.slice(2);
    if (!/^[A-Z0-9]+$/i.test(fid)) return { ok: false, msg: 'Pasta do Eagle inválida.' };
    const tmpDir = path.join(os.tmpdir(), 'dudu-ponte');
    fs.mkdirSync(tmpDir, { recursive: true });
    const tmp = _unico(tmpDir, _nomeArquivo(b.titulo, url, ext));
    fs.writeFileSync(tmp, buf);
    const item = { path: tmp, name: path.parse(tmp).name, website: origem };
    if (tagsArt.length) item.tags = tagsArt;
    if (notaArt) item.annotation = notaArt;
    const r = await require('../eagle-bridge').adicionarCaminhos([item], fid);
    setTimeout(() => { try { fs.unlinkSync(tmp); } catch (_) {} }, 10 * 60000);   // o Eagle copia ao importar
    if (!r.ok) return { ok: false, msg: r.offline ? 'O Eagle está fechado.' : (r.msg || 'O Eagle não aceitou.') };
    setTimeout(() => { try { require('./index').sincronizarEagle(); } catch (_) {} }, 4000);
    return { ok: true, msg: 'Salvo no Eagle.', artista };
  }

  const dir = _pastaDoId(destino);
  const raiz = dir && raizDe(dir);
  if (!dir || !raiz) return { ok: false, msg: 'Essa pasta não está na Galeria.' };
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return { ok: false, msg: 'A pasta não existe mais.' };
  const arq = _unico(dir, _nomeArquivo(b.titulo, url, ext));
  fs.writeFileSync(arq, buf);
  try { await require('./index').adicionarArquivo(arq, raiz, { url: origem, tags: tagsArt, nota: notaArt }); } catch (e) { console.error('[ponte] indexar:', e && e.message); }
  return { ok: true, msg: 'Salvo em ' + path.basename(dir) + '.', arquivo: path.basename(arq), artista };
}

/* ---------- criar pasta (botão "+ Nova pasta" do painel) ---------- */
function _nomePasta(n) {
  let t = String(n || '').normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').replace(/^[. ]+/, '').slice(0, 60);
  if (!t || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(t)) return null;
  return t;
}
/** Cria uma subpasta dentro de uma pasta da Galeria (pai = id g:… ou vazio = primeira pasta da Galeria). */
function novaPasta(paiId, nome) {
  const n = _nomePasta(nome);
  if (!n) return { ok: false, msg: 'Nome de pasta inválido.' };
  const pai = paiId ? _pastaDoId(paiId) : _raizes()[0];
  if (!pai || !raizDe(pai)) return { ok: false, msg: paiId ? 'Essa pasta não está na Galeria.' : 'Adicione uma pasta na Galeria primeiro.' };
  const alvo = path.join(pai, n);
  if (!raizDe(alvo)) return { ok: false, msg: 'Nome de pasta inválido.' };
  try { fs.mkdirSync(alvo, { recursive: true }); } catch (e) { return { ok: false, msg: 'Não consegui criar a pasta.' }; }
  return { ok: true, id: _idPasta(alvo), nome: n };
}

/* ---------- pareamento ---------- */
async function _pedePermissao(ext, nome) {
  if (_dialogoAberto) return false;
  _dialogoAberto = true;
  try {
    const { dialog, BrowserWindow } = require('electron');
    const r = await dialog.showMessageBox(BrowserWindow.getFocusedWindow() || undefined, {
      type: 'question', buttons: ['Permitir', 'Recusar'], defaultId: 0, cancelId: 1, noLink: true,
      title: 'Galeria do Du-Du',
      message: 'A extensão "' + String(nome || 'Du-Du: arrastar para a Galeria').slice(0, 60) + '" quer salvar imagens na sua Galeria e no Eagle.',
      detail: 'Permita só se foi você que instalou a extensão agora. Identificador: ' + ext
    });
    return r.response === 0;
  } finally { _dialogoAberto = false; }
}

/* ---------- servidor ---------- */
async function _trata(req, res) {
  const ext = _origemExt(req);
  if (!ext) return _json(res, 403, { ok: false, msg: 'Só extensões do navegador podem usar este canal.' });
  const u = new URL(req.url, 'http://127.0.0.1');
  const tok = String(req.headers['x-dudu-token'] || '');
  try {
    if (req.method === 'GET' && u.pathname === '/dudu/ola') { let painel = false; try { painel = require('../arrastar-universal').painelNoNavegador(); } catch (_) {} return _json(res, 200, { app: 'dudu', pareado: _tokenOk(ext, tok), painel }); }
    if (req.method === 'POST' && u.pathname === '/dudu/parear') {
      const b = await _corpo(req);
      if (_tokenOk(ext, tok)) return _json(res, 200, { ok: true, token: tok });
      if (!(await _pedePermissao(ext, b.nome))) return _json(res, 403, { ok: false, msg: 'Você recusou no Du-Du.' });
      const novo = crypto.randomBytes(24).toString('base64url');
      config().set('galeria.ponteTokens', Object.assign({}, _tokens(), { [ext]: novo }));
      return _json(res, 200, { ok: true, token: novo });
    }
    if (!_tokenOk(ext, tok)) return _json(res, 401, { ok: false, msg: 'Extensão não autorizada. Clique em "Conectar ao Du-Du" no ícone dela.' });
    if (req.method === 'GET' && u.pathname === '/dudu/destinos') return _json(res, 200, Object.assign({ ok: true }, await destinos()));
    if (req.method === 'POST' && u.pathname === '/dudu/salvar') return _json(res, 200, await salvar(await _corpo(req)));
    if (req.method === 'POST' && u.pathname === '/dudu/contexto') { const b = await _corpo(req); return _json(res, 200, require('../arrastar-universal').contexto(b)); }
    if (req.method === 'POST' && u.pathname === '/dudu/novaPasta') { const b = await _corpo(req); return _json(res, 200, novaPasta(b.pai, b.nome)); }
    return _json(res, 404, { ok: false, msg: 'Rota desconhecida.' });
  } catch (e) {
    return _json(res, 400, { ok: false, msg: String((e && e.message) || e).slice(0, 160) });
  }
}

function iniciar() {
  if (_srv || config().get('galeria.ponte', true) === false) return Promise.resolve(_porta);
  return new Promise((resolve) => {
    const tenta = (k) => {
      if (k >= PORTAS.length) { console.error('[ponte] nenhuma porta livre'); resolve(0); return; }
      const s = http.createServer((req, res) => { _trata(req, res).catch(() => { try { _json(res, 500, { ok: false }); } catch (_) {} }); });
      s.once('error', () => { try { s.close(); } catch (_) {} tenta(k + 1); });
      s.listen(PORTAS[k], '127.0.0.1', () => { _srv = s; _porta = PORTAS[k]; resolve(_porta); });
    };
    tenta(0);
  });
}
function parar() { if (_srv) { try { _srv.close(); } catch (_) {} _srv = null; _porta = 0; } }
const porta = () => _porta;

module.exports = { iniciar, parar, porta, tipoImagem, raizDe, destinosGaleria, salvar, novaPasta, _pastaDoId, _idPasta };
