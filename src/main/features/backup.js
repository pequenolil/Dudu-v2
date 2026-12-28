'use strict';
/**
 * @module features/backup
 * @description Backup de tudo do Du-Du num .zip (para formatar o PC ou trocar de computador) e a restauração.
 *
 * O que vai no backup (pasta de dados do Du-Du, %APPDATA%\dudu-v2):
 *   - arquivos .json / .txt da raiz: config (inclui as chaves de IA), state, diário (entradas, stickers, metas,
 *     registro automático), o que o ML e o cérebro aprenderam, memórias de jogos…
 *   - pastas galeria/ (sem miniaturas e vetores, que a Galeria refaz sozinha), skills/, assistidos/
 *   - _dudu/localstorage.json: o localStorage das janelas (os lembretes ficam lá) · _dudu/info.json
 * Fica de fora o que o Du-Du baixa ou refaz sozinho: modelos de voz/ML, caches, logs, perfil do navegador.
 *
 * Restaurar: confere o arquivo, pergunta, copia para restaurar-pendente.zip e reinicia. No começo do próximo
 * boot (antes de carregar config/state), aplicarPendente() move o que existe para "antes-da-restauracao-<data>"
 * e extrai o backup; o localStorage é gravado por uma janela invisível antes das outras abrirem.
 *
 *   exportar(janela?) -> Promise<{ ok, caminho?, erro? }>
 *   restaurar(janela?) -> Promise<{ ok, erro? }>   (se ok, o Du-Du reinicia)
 *   aplicarPendente() -> Promise<boolean>         (index.js, no boot)
 *   _zip / _lerZip                                (testes)
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');
const deflate = promisify(zlib.deflateRaw), inflate = promisify(zlib.inflateRaw);

let _dir = () => require('electron').app.getPath('userData');
const PENDENTE = 'restaurar-pendente.zip';
const PASTAS = ['galeria', 'skills', 'assistidos'];
const FORA_RAIZ = /^(?:lol-ddragon\.json|visual-cache\.json|cursor\.log|voz-entrada\.txt|restaurar-pendente\.zip|.*\.tmp|.*\.bak\.json)$/i;
const FORA_PASTA = /(?:\.tmp|\.log|\.old\.log)$/i;
/* da Galeria, fica de fora o que ela refaz sozinha (era quase tudo do tamanho: ~800 MB com 23 mil imagens) */
const REFAZ = /^galeria\/(?:miniaturas\/|vetores\.json$|vetoresImg\.json$)/i;

/* ---------------- ZIP (sem dependências): deflate para texto, "store" para o resto ---------------- */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_T[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function _dosTempo(d) {
  return { t: ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff,
    d: (((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff };
}
const COMPRIME = /\.(?:json|txt|md|js|html|css|log|csv)$/i;

/** Escreve um zip em `destino`. itens: [{ nome, buf }|{ nome, arquivo }]. Vai gravando aos poucos (não junta tudo na memória). */
async function _zip(destino, itens, progresso) {
  const fh = await fsp.open(destino, 'w');
  const central = [];
  let pos = 0, n = 0;
  try {
    for (const it of itens) {
      let dados = it.buf;
      let mt = new Date();
      if (!dados) {
        try { dados = await fsp.readFile(it.arquivo); mt = (await fsp.stat(it.arquivo)).mtime; }
        catch (_) { continue; }   // sumiu ou está bloqueado: pula
      }
      const nome = Buffer.from(it.nome.replace(/\\/g, '/'), 'utf8');
      const crc = crc32(dados);
      let metodo = 0, corpo = dados;
      if (COMPRIME.test(it.nome) && dados.length > 64) { const z = await deflate(dados, { level: 6 }); if (z.length < dados.length) { metodo = 8; corpo = z; } }
      if (pos + corpo.length + 30 + nome.length > 0xfffffff0 || dados.length > 0xfffffff0) throw new Error('O backup passou de 4 GB.');
      const { t, d } = _dosTempo(mt);
      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(metodo, 8);
      lh.writeUInt16LE(t, 10); lh.writeUInt16LE(d, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(corpo.length, 18);
      lh.writeUInt32LE(dados.length, 22); lh.writeUInt16LE(nome.length, 26); lh.writeUInt16LE(0, 28);
      await fh.write(lh); await fh.write(nome); await fh.write(corpo);
      central.push({ nome, crc, metodo, comp: corpo.length, tam: dados.length, t, d, pos });
      pos += 30 + nome.length + corpo.length;
      if (progresso && ++n % 200 === 0) progresso(n);
    }
    const ini = pos;
    for (const c of central) {
      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(c.metodo, 10);
      ch.writeUInt16LE(c.t, 12); ch.writeUInt16LE(c.d, 14); ch.writeUInt32LE(c.crc, 16); ch.writeUInt32LE(c.comp, 20); ch.writeUInt32LE(c.tam, 24);
      ch.writeUInt16LE(c.nome.length, 28); ch.writeUInt32LE(c.pos, 42);
      await fh.write(ch); await fh.write(c.nome); pos += 46 + c.nome.length;
    }
    if (central.length > 0xffff) throw new Error('Arquivos demais para um backup.');
    const fim = Buffer.alloc(22);
    fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(central.length, 8); fim.writeUInt16LE(central.length, 10);
    fim.writeUInt32LE(pos - ini, 12); fim.writeUInt32LE(ini, 16);
    await fh.write(fim);
  } finally { await fh.close(); }
  return central.length;
}

/** Lê o índice de um zip. Devolve { entradas:[{ nome, metodo, comp, tam, crc, pos }], ler(entrada)->Buffer, fechar() }. */
async function _lerZip(arquivo) {
  const fh = await fsp.open(arquivo, 'r');
  try {
    const tam = (await fh.stat()).size;
    const n = Math.min(tam, 65557), cauda = Buffer.alloc(n);
    await fh.read(cauda, 0, n, tam - n);
    let e = -1;
    for (let i = n - 22; i >= 0; i--) if (cauda.readUInt32LE(i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Isso não parece um arquivo .zip.');
    const qtd = cauda.readUInt16LE(e + 10), cTam = cauda.readUInt32LE(e + 12), cPos = cauda.readUInt32LE(e + 16);
    if (cPos + cTam > tam) throw new Error('O arquivo de backup está incompleto.');
    const cd = Buffer.alloc(cTam); await fh.read(cd, 0, cTam, cPos);
    const entradas = [];
    for (let p = 0, k = 0; k < qtd; k++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('O arquivo de backup está corrompido.');
      const nl = cd.readUInt16LE(p + 28), xl = cd.readUInt16LE(p + 30), ml = cd.readUInt16LE(p + 32);
      entradas.push({ metodo: cd.readUInt16LE(p + 10), crc: cd.readUInt32LE(p + 16), comp: cd.readUInt32LE(p + 20), tam: cd.readUInt32LE(p + 24),
        pos: cd.readUInt32LE(p + 42), nome: cd.slice(p + 46, p + 46 + nl).toString('utf8') });
      p += 46 + nl + xl + ml;
    }
    const ler = async (en) => {
      const lh = Buffer.alloc(30); await fh.read(lh, 0, 30, en.pos);
      if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error('O arquivo de backup está corrompido.');
      const ini = en.pos + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
      const corpo = Buffer.alloc(en.comp); await fh.read(corpo, 0, en.comp, ini);
      let dados;
      if (en.metodo === 0) dados = corpo;
      else if (en.metodo === 8) dados = await inflate(corpo);
      else throw new Error('Formato de compressão não suportado em ' + en.nome);
      if (dados.length !== en.tam || crc32(dados) !== en.crc) throw new Error('O arquivo ' + en.nome + ' do backup está estragado.');
      return dados;
    };
    return { entradas, ler, fechar: () => fh.close() };
  } catch (e) { await fh.close().catch(() => {}); throw e; }
}

/* nome de uma entrada do backup é aceito? (nada de ../, caminho absoluto, ou fora do que o backup leva) */
function _nomeOk(nome) {
  if (!nome || /\\|\0/.test(nome) || nome.startsWith('/') || /^[a-z]:/i.test(nome)) return false;
  const partes = nome.split('/');
  if (partes.some((p) => !p || p === '.' || p === '..')) return false;
  if (partes.length === 1) return /\.(?:json|txt)$/i.test(nome) && !FORA_RAIZ.test(nome);
  if (partes[0] === '_dudu') return partes.length === 2 && /^(?:info|localstorage)\.json$/.test(partes[1]);
  return PASTAS.includes(partes[0]);
}

/* ---------------- juntar o que vai no backup ---------------- */
async function _listaPasta(base, rel, out) {
  let itens = [];
  try { itens = await fsp.readdir(path.join(base, rel), { withFileTypes: true }); } catch (_) { return; }
  for (const it of itens) {
    const r = rel + '/' + it.name;
    if (it.isDirectory()) { if (!REFAZ.test(r + '/')) await _listaPasta(base, r, out); }
    else if (it.isFile() && !FORA_PASTA.test(it.name) && !REFAZ.test(r)) out.push({ nome: r, arquivo: path.join(base, r) });
  }
}
async function _itens(lsDump) {
  const base = _dir(), out = [];
  for (const it of await fsp.readdir(base, { withFileTypes: true })) {
    if (it.isFile() && _nomeOk(it.name)) out.push({ nome: it.name, arquivo: path.join(base, it.name) });
  }
  for (const p of PASTAS) await _listaPasta(base, p, out);
  let versao = '';
  try { versao = require('electron').app.getVersion(); } catch (_) {}
  out.push({ nome: '_dudu/localstorage.json', buf: Buffer.from(JSON.stringify(lsDump || {}), 'utf8') });
  out.push({ nome: '_dudu/info.json', buf: Buffer.from(JSON.stringify({ app: 'Du-Du', versao, criado: new Date().toISOString(), arquivos: out.length }, null, 2), 'utf8') });
  return out;
}

/* localStorage de file:// é um só para todas as janelas do Du-Du: lê pela barra (sempre aberta) */
async function _lsDump() {
  try {
    const w = require('../windows').getCommand();
    if (!w || w.isDestroyed()) return {};
    const s = await w.webContents.executeJavaScript('(function(){var o={};for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);o[k]=localStorage.getItem(k)}return JSON.stringify(o)})()', true);
    const o = JSON.parse(s || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (e) { console.warn('[backup] localStorage:', e && e.message); return {}; }
}

const _hoje = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
const _mb = (b) => (b / 1048576 < 1 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(b < 10485760 ? 1 : 0).replace('.', ',') + ' MB');

async function exportar(janela) {
  const { dialog, app } = require('electron');
  const r = await dialog.showSaveDialog(janela || undefined, {
    title: 'Salvar backup do Du-Du',
    defaultPath: path.join(app.getPath('documents'), 'Du-Du backup ' + _hoje() + '.zip'),
    filters: [{ name: 'Backup do Du-Du', extensions: ['zip'] }]
  });
  if (r.canceled || !r.filePath) return { ok: false };
  const destino = /\.zip$/i.test(r.filePath) ? r.filePath : r.filePath + '.zip';
  const tmp = destino + '.parcial';
  try {
    if (janela && !janela.isDestroyed()) janela.setProgressBar(2);   // indeterminado
    const itens = await _itens(await _lsDump());
    const n = await _zip(tmp, itens);
    await fsp.rename(tmp, destino);
    const tam = (await fsp.stat(destino)).size;
    console.log('[backup] salvo: ' + n + ' arquivos, ' + _mb(tam));
    await dialog.showMessageBox(janela || undefined, { type: 'info', title: 'Backup salvo', buttons: ['OK'],
      message: 'Backup salvo (' + n + ' arquivos, ' + _mb(tam) + ').',
      detail: destino + '\n\nDa Galeria vão as tags, notas e marcações; miniaturas e buscas por imagem o Du-Du refaz sozinho depois de restaurar.\n\nGuarde fora deste computador (pendrive, nuvem). O arquivo tem as suas chaves de IA, então não mande para ninguém.\n\nPara voltar: Configurações → Restaurar backup.' });
    return { ok: true, caminho: destino };
  } catch (e) {
    try { await fsp.unlink(tmp); } catch (_) {}
    console.error('[backup] falhou:', e && e.message);
    await dialog.showMessageBox(janela || undefined, { type: 'error', title: 'Backup', buttons: ['OK'], message: 'Não consegui salvar o backup.', detail: String((e && e.message) || e) });
    return { ok: false, erro: String((e && e.message) || e) };
  } finally { if (janela && !janela.isDestroyed()) janela.setProgressBar(-1); }
}

/** confere um backup e devolve o resumo (sem mexer em nada) */
async function _confere(arquivo, completo) {
  const z = await _lerZip(arquivo);
  try {
    const info = z.entradas.find((e) => e.nome === '_dudu/info.json');
    if (!info) throw new Error('Esse arquivo não é um backup do Du-Du.');
    let dados = {};
    try { dados = JSON.parse((await z.ler(info)).toString('utf8')); } catch (_) { throw new Error('Esse arquivo não é um backup do Du-Du.'); }
    if (dados.app !== 'Du-Du') throw new Error('Esse arquivo não é um backup do Du-Du.');
    const ruins = z.entradas.filter((e) => !_nomeOk(e.nome));
    if (ruins.length) throw new Error('O backup tem arquivos estranhos (' + ruins[0].nome + '). Não vou restaurar.');
    if (completo) for (const en of z.entradas) await z.ler(en);   // lê tudo uma vez: confere o CRC antes de mexer em qualquer coisa
    const tem = (re) => z.entradas.some((e) => re.test(e.nome));
    return { info: dados, n: z.entradas.length, tam: z.entradas.reduce((s, e) => s + e.tam, 0),
      partes: [tem(/^config\.json$/) && 'configurações e chaves', tem(/^diario/) && 'diário', tem(/^_dudu\/localstorage/) && 'lembretes', tem(/^galeria\//) && 'Galeria', tem(/^skills\//) && 'skills'].filter(Boolean) };
  } finally { await z.fechar(); }
}

async function restaurar(janela) {
  const { dialog } = require('electron');
  const r = await dialog.showOpenDialog(janela || undefined, { title: 'Restaurar backup do Du-Du', properties: ['openFile'], filters: [{ name: 'Backup do Du-Du', extensions: ['zip'] }] });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false };
  const arq = r.filePaths[0];
  let res;
  try { res = await _confere(arq, true); }
  catch (e) {
    await dialog.showMessageBox(janela || undefined, { type: 'error', title: 'Restaurar backup', buttons: ['OK'], message: 'Não dá para restaurar esse arquivo.', detail: String((e && e.message) || e) });
    return { ok: false, erro: String((e && e.message) || e) };
  }
  const quando = res.info.criado ? new Date(res.info.criado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '?';
  const c = await dialog.showMessageBox(janela || undefined, {
    type: 'warning', title: 'Restaurar backup', buttons: ['Restaurar e reiniciar', 'Cancelar'], defaultId: 1, cancelId: 1,
    message: 'Trocar os dados atuais do Du-Du por este backup?',
    detail: 'Backup de ' + quando + (res.info.versao ? ' (Du-Du ' + res.info.versao + ')' : '') + ': ' + res.n + ' arquivos, ' + _mb(res.tam) + '.\n' +
      'Tem: ' + (res.partes.join(', ') || 'dados do Du-Du') + '.\n\nO Du-Du reinicia para aplicar. O que existe agora não é apagado: fica guardado numa pasta "antes-da-restauracao" dentro dos dados do Du-Du.'
  });
  if (c.response !== 0) return { ok: false };
  try { await fsp.copyFile(arq, path.join(_dir(), PENDENTE)); }
  catch (e) {
    await dialog.showMessageBox(janela || undefined, { type: 'error', title: 'Restaurar backup', buttons: ['OK'], message: 'Não consegui preparar a restauração.', detail: String((e && e.message) || e) });
    return { ok: false };
  }
  console.log('[backup] restauração marcada: reiniciando');
  setTimeout(() => {
    const { app } = require('electron');
    try { app.releaseSingleInstanceLock(); } catch (_) {}
    try { require('../utils/rastro').fechouBem(); } catch (_) { /* esperado: rastro desligado */ }
    app.relaunch(); app.exit(0);
  }, 300);
  return { ok: true };
}

/* ---------------- no boot: aplica a restauração pendente ---------------- */
let _lsPendente = null;
async function aplicarPendente() {
  const base = _dir(), zp = path.join(base, PENDENTE);
  if (!fs.existsSync(zp)) return false;
  const p2 = (n) => String(n).padStart(2, '0'), d = new Date();
  let guarda = path.join(base, 'antes-da-restauracao-' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()));
  for (let k = 2; fs.existsSync(guarda); k++) guarda = guarda.replace(/(?:-\d+)?$/, (m) => (/^-\d{4}$/.test(m) ? m : '') + '-' + k);
  let z = null;
  const movidos = [], criados = [];
  try {
    await _confere(zp, true);   // de novo e por inteiro: o arquivo pode ter sido trocado ou estar estragado
    z = await _lerZip(zp);
    /* 1. tira do caminho o que o backup vai substituir (renomear é rápido até para a Galeria) */
    await fsp.mkdir(guarda, { recursive: true });
    const raizes = new Set(z.entradas.map((e) => e.nome.split('/')[0]).filter((x) => x !== '_dudu'));
    for (const r of raizes) {
      const de = path.join(base, r);
      if (fs.existsSync(de)) { await fsp.rename(de, path.join(guarda, r)); movidos.push(r); }
      criados.push(r);
    }
    /* 2. extrai */
    for (const en of z.entradas) {
      if (en.nome.endsWith('/')) continue;
      const dados = await z.ler(en);
      if (en.nome === '_dudu/localstorage.json') { try { _lsPendente = JSON.parse(dados.toString('utf8')); } catch (_) {} continue; }
      if (en.nome.startsWith('_dudu/')) continue;
      const alvo = path.join(base, ...en.nome.split('/'));
      if (!alvo.startsWith(base + path.sep)) continue;
      await fsp.mkdir(path.dirname(alvo), { recursive: true });
      await fsp.writeFile(alvo, dados);
    }
    /* backup de antes dos lembretes em arquivo (só o localStorage): o lembretes.json daqui sairia na frente dos
     * lembretes restaurados; vai para a pasta de guarda e o quadro refaz o arquivo a partir do localStorage restaurado */
    if (!z.entradas.some((en) => en.nome === 'lembretes.json')) {
      for (const n of ['lembretes.json', 'lembretes.json.bak']) { const de = path.join(base, n); if (fs.existsSync(de)) { try { await fsp.rename(de, path.join(guarda, n)); } catch (_) {} } }
    }
    await z.fechar(); z = null;
    /* backup sem miniaturas/vetores (o normal): se o Du-Du daqui já tinha, aproveita em vez de refazer tudo
     * (mesmo PC: as imagens são as mesmas; ids que não existirem mais são ignorados pela Galeria) */
    for (const r of ['miniaturas', 'vetores.json', 'vetoresImg.json']) {
      const novo = path.join(base, 'galeria', r), velho = path.join(guarda, 'galeria', r);
      if (fs.existsSync(path.join(base, 'galeria')) && !fs.existsSync(novo) && fs.existsSync(velho)) { try { await fsp.rename(velho, novo); } catch (_) {} }
    }
    try { await fsp.unlink(zp); } catch (e) { console.warn('[backup] não consegui apagar o pendente:', e && e.message); }
    console.log('[backup] restaurado (' + raizes.size + ' itens; o anterior está em ' + path.basename(guarda) + ')');
    if (_lsPendente) await _gravaLs(_lsPendente);
    return true;
  } catch (e) {
    console.error('[backup] restauração falhou:', e && e.message);
    if (z) await z.fechar().catch(() => {});
    /* desfaz: apaga o que foi extraído e devolve só o que ESTA restauração tirou do lugar */
    for (const r of criados) { try { await fsp.rm(path.join(base, r), { recursive: true, force: true }); } catch (_) {} }
    for (const r of movidos) { try { await fsp.rename(path.join(guarda, r), path.join(base, r)); } catch (e2) { console.error('[backup] não consegui devolver ' + r + ':', e2 && e2.message); } }
    try { await fsp.rmdir(guarda); } catch (_) {}
    try { await fsp.rename(zp, zp.replace(/\.zip$/, '-falhou.zip')); } catch (_) {}
    return false;
  }
}
/* localStorage só se grava de dentro de uma página file://: janela invisível, grava, espera e fecha */
async function _gravaLs(obj) {
  try {
    const { BrowserWindow } = require('electron');
    const w = new BrowserWindow({ show: false, width: 200, height: 200, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
    await w.loadFile(path.join(__dirname, '..', '..', 'renderer', 'vazio.html'));
    const js = '(function(o){localStorage.clear();for(var k in o)if(typeof o[k]==="string")localStorage.setItem(k,o[k]);return localStorage.length})(' + JSON.stringify(obj) + ')';
    const n = await w.webContents.executeJavaScript(js, true);
    await new Promise((r) => setTimeout(r, 600));
    w.destroy();
    console.log('[backup] lembretes e preferências das janelas restaurados (' + n + ' chaves)');
  } catch (e) { console.error('[backup] localStorage:', e && e.message); }
}

module.exports = { exportar, restaurar, aplicarPendente, _zip, _lerZip, _nomeOk, _confere, _itens,
  _teste: { setDir: (f) => { _dir = f; } } };
