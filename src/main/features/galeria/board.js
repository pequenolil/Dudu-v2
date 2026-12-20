'use strict';
/**
 * @module galeria/board
 * @description Board: um canto da Galeria onde a pessoa junta imagens (arrastando ou com a tecla B) para mandar
 * todas de uma vez para o PureRef ou arrastar todas juntas para outro programa.
 *   galeria.board    — lista de ids (fica salva até a pessoa esvaziar)
 *   galeria.pureref  — caminho do PureRef.exe, se a pessoa escolheu um (senão procura nos lugares de sempre)
 * O PureRef 2.x aceita "-c load;arquivo1,arquivo2,..." na linha de comando (vírgula no nome vira ",,").
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const banco = require('./banco');

const config = () => require('../../config-store');
const MAX = 500;

function lista() {
  const v = config().get('galeria.board', []);
  return (Array.isArray(v) ? v : []).filter((id) => typeof id === 'string' && banco.pega(id));
}
function _grava(l) { config().set('galeria.board', [...new Set(l)].slice(0, MAX)); }
function poe(ids) {
  const l = lista();
  let novos = 0;
  for (const id of [].concat(ids || []).map(String)) if (banco.pega(id) && !l.includes(id)) { l.push(id); novos++; }
  if (l.length > MAX) return { ok: false, msg: 'O board aceita até ' + MAX + ' imagens.' };
  _grava(l);
  return { ok: true, n: l.length, novos };
}
function tira(ids) {
  const s = new Set([].concat(ids || []).map(String));
  const l = lista().filter((id) => !s.has(id));
  _grava(l);
  return { ok: true, n: l.length };
}
function limpa() { _grava([]); return { ok: true, n: 0 }; }

/* ---------- PureRef ---------- */
function _candidatos() {
  const e = process.env;
  return [
    String(config().get('galeria.pureref', '') || ''),
    e.ProgramFiles && path.join(e.ProgramFiles, 'PureRef', 'PureRef.exe'),
    e['ProgramFiles(x86)'] && path.join(e['ProgramFiles(x86)'], 'PureRef', 'PureRef.exe'),
    e.LOCALAPPDATA && path.join(e.LOCALAPPDATA, 'Programs', 'PureRef', 'PureRef.exe'),
    e.LOCALAPPDATA && path.join(e.LOCALAPPDATA, 'PureRef', 'PureRef.exe'),
    e['ProgramFiles(x86)'] && path.join(e['ProgramFiles(x86)'], 'Steam', 'steamapps', 'common', 'PureRef', 'PureRef.exe')
  ].filter(Boolean);
}
const _ehArquivo = (p) => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } };
function acharPureRef() { return _candidatos().find(_ehArquivo) || ''; }
function definirPureRef(exe) {
  const p = String(exe || '');
  if (!/\.exe$/i.test(p) || !_ehArquivo(p)) return { ok: false, msg: 'Escolha o arquivo PureRef.exe.' };
  config().set('galeria.pureref', p);
  return { ok: true, caminho: p };
}

/** Monta o argumento "load;..." — arquivos com ";" no caminho (que separa os campos) ou lista longa demais
 * para a linha de comando do Windows vão por cópias com nome curto numa pasta temporária. */
function _argumento(files) {
  const junta = (l) => 'load;' + l.map((f) => f.replace(/,/g, ',,')).join(',');
  let arg = junta(files);
  if (arg.length <= 28000 && !files.some((f) => f.includes(';'))) return { arg, temp: null };
  const dir = path.join(os.tmpdir(), 'dudu-board-' + Date.now());
  fs.mkdirSync(dir, { recursive: true });
  const curtos = files.map((f, k) => {
    if (arg.length <= 28000 && !f.includes(';')) return f;
    const dest = path.join(dir, String(k + 1).padStart(3, '0') + path.extname(f).toLowerCase());
    fs.copyFileSync(f, dest);
    return dest;
  });
  arg = junta(curtos);
  return { arg, temp: dir };
}

function mandarPureRef(ids, _spawn) {
  const gal = require('./index');
  const lst = ids && ids.length ? [].concat(ids).map(String) : lista();
  const files = lst.map((id) => gal.arquivo(id)).filter((f) => f && _ehArquivo(f));
  if (!files.length) return { ok: false, msg: lst.length ? 'Não achei os arquivos dessas imagens.' : 'O board está vazio.' };
  const exe = acharPureRef();
  if (!exe) return { ok: false, precisaExe: true, msg: 'Não achei o PureRef no PC. Escolha o PureRef.exe uma vez e eu lembro.' };
  let a;
  try { a = _argumento(files); } catch (e) { return { ok: false, msg: 'Não consegui preparar as imagens: ' + e.message }; }
  try {
    const p = (_spawn || spawn)(exe, ['-c', a.arg], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) });
    if (p && p.unref) p.unref();
    if (p && p.on) p.on('error', () => {});
  } catch (e) { return { ok: false, msg: 'Não consegui abrir o PureRef: ' + e.message }; }
  return { ok: true, n: files.length, exe, temp: a.temp, msg: files.length + (files.length === 1 ? ' imagem mandada' : ' imagens mandadas') + ' pro PureRef.' };
}

module.exports = { lista, poe, tira, limpa, acharPureRef, definirPureRef, mandarPureRef, _argumento };
