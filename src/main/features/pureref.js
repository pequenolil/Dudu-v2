'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module pureref
 * @description Mural + PureRef (pedido do Lucas, 27/12). Usa a linha de comando oficial do PureRef (handbook,
 * "Automation": -c 'load;arquivos', -c 'exportScene;saida.png;largura;altura', -c 'exportImages;pasta;false', -c 'exit'):
 *   abrir(pur)        — abre o .pur no PureRef (o arquivo original; o Du-Du nunca mexe nele)
 *   previa(pur)       — gera uma imagem da cena inteira para o cartão do mural (murais/pureref/<hash>.png)
 *   extrair(pur)      — tira as imagens da cena para murais/pureref/<hash>/ (para pôr no mural)
 *   mandar(caminhos)  — abre um PureRef novo com essas imagens
 * Onde está o PureRef: config pureref.caminho, senão os lugares de instalação comuns; senão pergunta (escolherExe).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let _spawn = (...a) => require('child_process').spawn(...a);   // testes trocam
let _base = () => path.join(require('electron').app.getPath('userData'), 'murais', 'pureref');
const _config = () => require('../config-store');

function candidatos() {
  const e = process.env, L = [];
  for (const raiz of [e.ProgramFiles, e['ProgramFiles(x86)'], e.LOCALAPPDATA && path.join(e.LOCALAPPDATA, 'Programs')]) {
    if (raiz) L.push(path.join(raiz, 'PureRef', 'PureRef.exe'), path.join(raiz, 'PureRef 2', 'PureRef.exe'));
  }
  return L;
}
/** Caminho do PureRef.exe ou null. */
function achar() {
  const c = _config().get('pureref.caminho', '');
  if (typeof c === 'string' && c && fs.existsSync(c)) return c;
  for (const p of candidatos()) { try { if (fs.existsSync(p)) return p; } catch (e) { _avisaErro('pureref:32', e); } }
  return null;
}
function guardarExe(p) {
  if (!p || !/pureref[^\\/]*\.exe$/i.test(p) || !fs.existsSync(p)) return { ok: false, msg: 'Isso não parece o PureRef.exe.' };
  _config().set('pureref.caminho', p);
  return { ok: true, caminho: p };
}

const _purOk = (p) => typeof p === 'string' && path.isAbsolute(p) && /\.pur$/i.test(p) && !p.includes(';') && fs.existsSync(p);
const _arg = (p) => String(p).replace(/,/g, ',,');   // vírgula no caminho: o PureRef pede vírgula dupla
const _hash = (p) => { let st = null; try { st = fs.statSync(p); } catch (_) { /* esperado: arquivo sumiu, usa só o nome */ } return crypto.createHash('sha1').update(p + ':' + (st ? st.mtimeMs + ':' + st.size : '')).digest('hex').slice(0, 16); };
const SEM = { ok: false, semPureRef: true, msg: 'Não achei o PureRef neste PC. Mostre onde está o PureRef.exe (fica salvo).' };

/** Roda o PureRef com comandos. esperar: espera ele fechar (com "exit" no fim), até `ms`. */
function _roda(cmds, esperar, ms = 90000) {
  const exe = achar();
  if (!exe) return Promise.resolve(SEM);
  const args = []; for (const c of cmds) args.push('-c', c);
  return new Promise((res) => {
    let p = null, fim = false;
    const acaba = (r) => { if (!fim) { fim = true; res(r); } };
    try { p = _spawn(exe, args, { detached: !esperar, stdio: 'ignore', windowsHide: !!esperar }); } catch (e) { _avisaErro('pureref:54', e); return acaba({ ok: false, msg: 'Não consegui abrir o PureRef.' }); }
    p.on('error', (e) => { _avisaErro('pureref:55', e); acaba({ ok: false, msg: 'Não consegui abrir o PureRef.' }); });
    if (!esperar) { try { p.unref(); } catch (_) { /* esperado: processo já solto */ } return acaba({ ok: true }); }
    const t = setTimeout(() => { try { p.kill(); } catch (_) { /* esperado: já fechou */ } acaba({ ok: false, msg: 'O PureRef demorou demais.' }); }, ms);
    p.on('exit', (code) => { clearTimeout(t); acaba({ ok: code === 0 || code === null, code }); });
  });
}

function abrir(pur) { if (!_purOk(pur)) return Promise.resolve({ ok: false, msg: 'Arquivo do PureRef não encontrado.' }); return _roda(['load;' + _arg(pur)], false); }

async function previa(pur) {
  if (!_purOk(pur)) return { ok: false, msg: 'Arquivo do PureRef não encontrado.' };
  const dir = _base(); fs.mkdirSync(dir, { recursive: true });
  const saida = path.join(dir, _hash(pur) + '.png');
  if (fs.existsSync(saida)) return { ok: true, src: require('url').pathToFileURL(saida).href, cache: true };
  const r = await _roda(['load;' + _arg(pur), 'exportScene;' + saida.replace(/\\/g, '/') + ';1600;-1', 'exit'], true);
  if (!fs.existsSync(saida)) return Object.assign({ ok: false, msg: r.msg || 'O PureRef não gerou a prévia.' }, r.semPureRef ? { semPureRef: true } : {});
  return { ok: true, src: require('url').pathToFileURL(saida).href };
}

async function extrair(pur) {
  if (!_purOk(pur)) return { ok: false, msg: 'Arquivo do PureRef não encontrado.' };
  const dir = path.join(_base(), _hash(pur)); fs.mkdirSync(dir, { recursive: true });
  const r = await _roda(['load;' + _arg(pur), 'exportImages;' + dir.replace(/\\/g, '/') + ';false', 'exit'], true);
  let L = []; try { L = fs.readdirSync(dir).filter((f) => /\.(?:png|jpe?g|gif|webp|bmp)$/i.test(f)).sort(); } catch (e) { _avisaErro('pureref:78', e); }
  if (!L.length) return Object.assign({ ok: false, msg: r.msg || 'Não saiu nenhuma imagem dessa cena.' }, r.semPureRef ? { semPureRef: true } : {});
  return { ok: true, imagens: L.slice(0, 300).map((f) => ({ src: require('url').pathToFileURL(path.join(dir, f)).href, nome: f })) };
}

function mandar(caminhos) {
  const L = (Array.isArray(caminhos) ? caminhos : []).filter((p) => typeof p === 'string' && path.isAbsolute(p) && !p.includes(';') && fs.existsSync(p)).slice(0, 300);
  if (!L.length) return Promise.resolve({ ok: false, msg: 'Nenhuma imagem para mandar (escolha imagens do mural).' });
  return _roda(['load;' + L.map(_arg).join(',')], false).then((r) => Object.assign(r, r.ok ? { n: L.length } : {}));
}

module.exports = { achar, guardarExe, abrir, previa, extrair, mandar, candidatos,
  _teste: { spawn: (f) => { _spawn = f; }, base: (f) => { _base = f; } } };
