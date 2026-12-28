'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');
/**
 * @module features/voz-local
 * @description Levar a voz local (XTTS) para outra instalação e criar a mesma voz no Fish Audio (28/12, pedido do
 * Lucas: "exportar meu modelo de voz local nas próximas instalações").
 * A "voz" do XTTS são as amostras .wav da pasta speakers (o modelo de 1,8 GB é o padrão, igual para todos). O pacote
 * leva só as amostras e os ajustes de voz — nunca chaves.
 *   exportar(win)   → .zip com voz-local.json + speakers/…
 *   importar(win)   → põe as amostras na pasta speakers do XTTS (ou guarda no Du-Du, se o XTTS não estiver instalado)
 *   criarNoFish()   → manda as amostras pela chave do Fish, cria uma voz "não listada" e já usa o ID novo
 * Módulo à parte: apagar a linha _passo('voz-local', …) no index.js tira.
 */
const fs = require('fs'), path = require('path');
const config = () => require('../config-store');
const MAX_ARQ = 60 * 1024 * 1024, MAX_TOTAL = 300 * 1024 * 1024, EXT = /\.(wav|mp3|flac|ogg|m4a)$/i;
const AJUSTES = ['tts.xtts.speakerRef', 'tts.xtts.url', 'tts.xtts.autoStart', 'tts.xtts.vramLimitMB', 'tts.speed', 'tts.volume'];

function _app() { return require('electron').app; }
/** pasta speakers do XTTS (ao lado do venv) ou a reserva dentro do Du-Du */
function pastaVozes() {
  const py = String(config().get('tts.xtts.pythonPath', 'C:\\XTTS\\venv\\Scripts\\python.exe') || '');
  const raiz = py.replace(/[\\/]venv[\\/]Scripts[\\/]python(\.exe)?$/i, '');
  const sp = path.join(raiz, 'speakers');
  return { pasta: sp, xtts: raiz !== py && fs.existsSync(raiz) };
}
function _lista(dir, base, out, total) {
  let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return total; /* esperado: pasta sem acesso */ }
  for (const e of ents) {
    const p = path.join(dir, e.name), rel = base ? base + '/' + e.name : e.name;
    if (e.isDirectory()) { if (rel.split('/').length <= 3) total = _lista(p, rel, out, total); continue; }
    if (!EXT.test(e.name)) continue;
    let st; try { st = fs.statSync(p); } catch (er) { continue; /* esperado: sumiu */ }
    if (st.size > MAX_ARQ || total + st.size > MAX_TOTAL) continue;
    out.push({ nome: 'speakers/' + rel, arquivo: p, tam: st.size }); total += st.size;
  }
  return total;
}
function amostras() { const out = []; const { pasta } = pastaVozes(); _lista(pasta, '', out, 0); return out; }

async function exportar(win) {
  const { dialog } = require('electron'), B = require('./backup');
  const am = amostras();
  if (!am.length) return { ok: false, msg: 'Não achei amostras de voz na pasta do XTTS (' + pastaVozes().pasta + ').' };
  const ajustes = {}; for (const k of AJUSTES) { const v = config().get(k, undefined); if (v !== undefined) ajustes[k] = v; }
  const indice = { tipo: 'dudu-voz-local', versao: 1, ajustes, amostras: am.map((a) => a.nome) };
  const r = await dialog.showSaveDialog(win && !win.isDestroyed() ? win : undefined, { title: 'Salvar a voz local', defaultPath: path.join(_app().getPath('documents'), 'Voz do Du-Du.zip'), filters: [{ name: 'Pacote de voz', extensions: ['zip'] }] });
  if (r.canceled || !r.filePath) return { ok: false, cancelado: true };
  const destino = /\.zip$/i.test(r.filePath) ? r.filePath : r.filePath + '.zip';
  await B._zip(destino, [{ nome: 'voz-local.json', buf: Buffer.from(JSON.stringify(indice, null, 1), 'utf8') }].concat(am.map((a) => ({ nome: a.nome, arquivo: a.arquivo }))));
  return { ok: true, arq: destino, n: am.length, msg: am.length + ' amostra(s) de voz no pacote (sem chaves).' };
}

/** nome de dentro do zip seguro para gravar (sem subir de pasta) */
function _relSeguro(nome) {
  if (typeof nome !== 'string' || !/^speakers\//.test(nome) || !EXT.test(nome)) return null;
  const rel = nome.slice('speakers/'.length).split('/').filter((p) => p && p !== '.' && p !== '..');
  if (!rel.length || rel.length > 3 || rel.some((p) => /[<>:"|?*\\]/.test(p))) return null;
  return rel.join(path.sep);
}
async function importar(win, arquivo) {
  const B = require('./backup');
  if (!arquivo) {
    const { dialog } = require('electron');
    const r = await dialog.showOpenDialog(win && !win.isDestroyed() ? win : undefined, { title: 'Abrir um pacote de voz', properties: ['openFile'], filters: [{ name: 'Pacote de voz', extensions: ['zip'] }] });
    if (r.canceled || !r.filePaths.length) return { ok: false, cancelado: true };
    arquivo = r.filePaths[0];
  }
  let z;
  try { z = await B._lerZip(arquivo); } catch (e) { return { ok: false, msg: String((e && e.message) || 'Pacote estragado.').replace(/backup/g, 'pacote') }; }
  try {
    const ent = new Map(z.entradas.map((e) => [e.nome, e]));
    const ji = ent.get('voz-local.json'); if (!ji || ji.tam > 200000) return { ok: false, msg: 'Isso não é um pacote de voz do Du-Du.' };
    let idx; try { idx = JSON.parse((await z.ler(ji)).toString('utf8')); } catch (e) { return { ok: false, msg: 'Isso não é um pacote de voz do Du-Du.' }; }
    if (!idx || idx.tipo !== 'dudu-voz-local') return { ok: false, msg: 'Isso não é um pacote de voz do Du-Du.' };
    const pv = pastaVozes(), destino = pv.xtts ? pv.pasta : path.join(_app().getPath('userData'), 'voz-local', 'speakers');
    let n = 0, total = 0;
    for (const nome of (Array.isArray(idx.amostras) ? idx.amostras : [])) {
      const rel = _relSeguro(nome), e = rel && ent.get(nome);
      if (!e || e.tam > MAX_ARQ || total + e.tam > MAX_TOTAL) continue;
      const alvo = path.join(destino, rel);
      fs.mkdirSync(path.dirname(alvo), { recursive: true });
      fs.writeFileSync(alvo, await z.ler(e)); n++; total += e.tam;
    }
    /* os ajustes de voz voltam (só os da lista: nada de caminho de programa nem chave) */
    const aj = idx.ajustes && typeof idx.ajustes === 'object' ? idx.ajustes : {};
    for (const k of AJUSTES) if (k in aj && k !== 'tts.xtts.url') config().set(k, aj[k]);
    return { ok: n > 0, n, pasta: destino, xtts: pv.xtts,
      msg: n ? n + ' amostra(s) de voz em ' + destino + '.' + (pv.xtts ? ' Escolha a voz local (XTTS) no Motor para usar.' : ' O XTTS não está instalado neste PC: as amostras ficaram guardadas; dá para criar a mesma voz no Fish (botão ao lado).') : 'O pacote não tinha amostras de voz.' };
  } finally { try { await z.fechar(); } catch (e) { /* esperado: já fechado */ } }
}

/** Cria no Fish Audio uma voz a partir das amostras (as da voz escolhida primeiro), "não listada", e passa a usar ela. */
async function criarNoFish(opts = {}) {
  const key = String(config().get('tts.fish.key', '') || '');
  if (!key) return { ok: false, msg: 'Salve a chave do Fish Audio primeiro.' };
  let am = amostras();
  const ref = String(config().get('tts.xtts.speakerRef', '') || '');
  if (!am.length) { const reserva = []; _lista(path.join(_app().getPath('userData'), 'voz-local', 'speakers'), '', reserva, 0); am = reserva; }
  if (!am.length) return { ok: false, msg: 'Não achei amostras de voz (pasta do XTTS ou pacote importado).' };
  /* as amostras da voz escolhida (ex.: gohan_animada, gohan_calma, pasta gohan) vão primeiro; no máximo 10 e 50 MB */
  const raizRef = ref.replace(/_[^_]*$/, '').toLowerCase();
  am.sort((a, b) => (b.nome.toLowerCase().includes(raizRef) ? 1 : 0) - (a.nome.toLowerCase().includes(raizRef) ? 1 : 0));
  const escolhidas = []; let total = 0;
  for (const a of am) { if (escolhidas.length >= 10 || total + a.tam > 50 * 1024 * 1024) break; if (raizRef && !a.nome.toLowerCase().includes(raizRef) && escolhidas.length) break; escolhidas.push(a); total += a.tam; }
  const fd = new FormData();
  fd.append('type', 'tts'); fd.append('train_mode', 'fast'); fd.append('visibility', 'unlist');
  fd.append('title', String(opts.titulo || ('Du-Du — ' + (ref || 'voz local'))).slice(0, 60));
  for (const a of escolhidas) fd.append('voices', new Blob([fs.readFileSync(a.arquivo)]), path.basename(a.arquivo));
  let res;
  try {
    const { net } = require('electron');
    res = await net.fetch('https://api.fish.audio/model', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: fd });
  } catch (e) { _avisaErro('voz-local:114', e); return { ok: false, msg: 'Não consegui falar com o Fish Audio: ' + String(e && e.message || e).slice(0, 120) }; }
  const txt = await res.text().catch(() => '' /* esperado: resposta sem corpo */);
  if (!res.ok) { console.warn('[voz-local] Fish recusou criar a voz (HTTP ' + res.status + '): ' + txt.replace(/\s+/g, ' ').slice(0, 300)); return { ok: false, msg: 'O Fish recusou criar a voz (HTTP ' + res.status + ')' + (/credit|payment|plan|quota/i.test(txt) ? ': a sua conta pode não ter limite para criar vozes.' : '.') }; }
  let id = ''; try { id = String(JSON.parse(txt)._id || ''); } catch (e) { /* esperado: resposta fora do formato */ }
  if (!/^[0-9a-f]{32}$/.test(id)) return { ok: false, msg: 'O Fish respondeu sem o ID da voz nova.' };
  config().set('tts.fish.voiceId', id);
  try { require('../tts/tts-manager').resetAvisos(); } catch (e) { /* esperado: sem avisos para limpar */ }
  console.log('[voz-local] voz criada no Fish com ' + escolhidas.length + ' amostra(s): ' + id.slice(0, 6) + '…');
  return { ok: true, id, n: escolhidas.length, msg: 'Voz criada no Fish (' + escolhidas.length + ' amostra(s), não listada) e já escolhida. ID: ' + id + ' — passe esse ID para quem for usar a mesma voz.' };
}

function iniciar() {
  const { ipcMain, BrowserWindow } = require('electron');
  const h = (c, fn) => { try { ipcMain.removeHandler(c); } catch (e) { /* esperado: ainda não registrado */ } ipcMain.handle(c, async (e, ...a) => { try { return await fn(BrowserWindow.fromWebContents(e.sender), ...a); } catch (er) { _avisaErro('voz-local:127', er); return { ok: false, msg: String(er && er.message || er).slice(0, 160) }; } }); };
  h('voz:exportar', (w) => exportar(w));
  h('voz:importar', (w) => importar(w));
  h('voz:fishCriar', () => criarNoFish());
  h('voz:localInfo', () => { const p = pastaVozes(); return { ok: true, pasta: p.pasta, xtts: p.xtts, n: amostras().length }; });
  return { ok: true };
}

module.exports = { iniciar, exportar, importar, criarNoFish, pastaVozes, amostras, _relSeguro };
