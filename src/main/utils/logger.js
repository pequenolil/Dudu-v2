'use strict';
/**
 * @module logger
 * @description Log rotativo em arquivo (F1) + texto de diagnóstico para o botão "Copiar diagnóstico".
 *
 *   instalar()      — passa a gravar console.log/info/warn/error em <userData>/logs/dudu.log
 *                     (1 MB por arquivo, guarda dudu.log.1 e dudu.log.2). O console continua igual.
 *   caminho()       — pasta dos logs
 *   ultimasLinhas(n, filtro?) — fim do log (filtro: 'erro' = só warn/error)
 *   diagnostico()   — texto pronto para colar num bug: versão, sistema, IA, ML, prints, fim dos logs.
 *                     Chaves, tokens e URLs de webhook são apagados do texto.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const util = require('util');

const MAX_BYTES = 1024 * 1024;
const MANTER = 2;   // dudu.log.1 e dudu.log.2

let _dir = null;
let _instalado = false;
let _gravando = false;

function caminho() {
  if (_dir) return _dir;
  try { _dir = path.join(require('electron').app.getPath('userData'), 'logs'); }
  catch (_) { _dir = path.join(os.tmpdir(), 'dudu-logs'); }
  try { fs.mkdirSync(_dir, { recursive: true }); } catch (_) {}
  return _dir;
}
const _arquivo = () => path.join(caminho(), 'dudu.log');

function _rotaciona(f) {
  try {
    if (fs.statSync(f).size < MAX_BYTES) return;
    for (let i = MANTER; i >= 1; i--) {
      const de = i === 1 ? f : f + '.' + (i - 1);
      try { if (fs.existsSync(de)) fs.renameSync(de, f + '.' + i); } catch (_) {}
    }
  } catch (_) {}
}

/** Apaga o que parece segredo (chaves de API, tokens, URLs de webhook). */
/* Nome do usuário do Windows e do PC: aparecem nos caminhos (C:\\Users\\<nome>\\...) das linhas de log
 * que vão no relatório de bug e no "Copiar diagnóstico". Trocados por <usuário> / <pc>. */
const _esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/* palavra inteira: um usuário chamado "user" não pode estragar "userData" */
const _rePalavra = (s) => (s && s.length >= 3 ? new RegExp('(^|[^\\p{L}\\p{N}_])' + _esc(s) + '(?=$|[^\\p{L}\\p{N}_])', 'giu') : null);
const _RE_USUARIO = (() => { try { return _rePalavra(os.userInfo().username || ''); } catch (_) { return null; } })();
const _RE_PC = (() => { try { return _rePalavra(os.hostname() || ''); } catch (_) { return null; } })();
function _anonimiza(t) {
  t = t.replace(/([A-Za-z]:[\\/]+(?:Users|Usuarios|Usuários)[\\/]+)[^\\/\r\n"':*?<>|]+/gi, '$1<usuário>')   // nome com espaço também
       .replace(/(\/(?:Users|home)\/)[^\/\r\n"']+/g, '$1<usuário>');
  if (_RE_USUARIO) t = t.replace(_RE_USUARIO, '$1<usuário>');
  if (_RE_PC) t = t.replace(_RE_PC, '$1<pc>');
  return t;
}

function limpa(txt) {
  return _anonimiza(String(txt || ''))
    .replace(/https:\/\/(?:discord(?:app)?\.com)\/api\/webhooks\/[^\s"']+/gi, '<webhook>')
    .replace(/\bsk-(?:ant|or)-[A-Za-z0-9_\-]{8,}/g, '<chave>')
    .replace(/\bsk-[A-Za-z0-9_\-]{16,}/g, '<chave>')
    .replace(/\bAIza[0-9A-Za-z_\-]{20,}/g, '<chave>')
    .replace(/\b(x-api-key|authorization|bearer)\s*[:=]?\s*[A-Za-z0-9._\-]{12,}/gi, '$1 <chave>');
}

function _grava(nivel, args) {
  if (_gravando) return;   // evita loop se algo dentro daqui logar
  _gravando = true;
  try {
    const f = _arquivo();
    _rotaciona(f);
    const msg = args.map((a) => (typeof a === 'string' ? a : util.inspect(a, { depth: 3, breakLength: 160 }))).join(' ');
    fs.appendFileSync(f, '[' + new Date().toISOString() + '] ' + nivel.toUpperCase().padEnd(5) + ' ' + limpa(msg) + '\n');
  } catch (_) {
  } finally { _gravando = false; }
}

function instalar() {
  if (_instalado) return;
  _instalado = true;
  for (const nivel of ['log', 'info', 'warn', 'error']) {
    const orig = console[nivel].bind(console);
    console[nivel] = (...args) => { orig(...args); _grava(nivel === 'log' ? 'info' : nivel, args); };
  }
  _grava('info', ['---- Du-Du iniciado (' + process.platform + ', pid ' + process.pid + ') ----']);
}

function _fim(f, n) {
  try {
    const linhas = fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean);
    return linhas.slice(-n);
  } catch (_) { return []; }
}

function ultimasLinhas(n = 80, filtro) {
  let l = _fim(_arquivo(), filtro === 'erro' ? 2000 : n);
  if (filtro === 'erro') l = l.filter((x) => /\] (?:WARN|ERROR)/.test(x)).slice(-n);
  return l;
}

function diagnostico() {
  const linhas = [];
  const add = (k, v) => linhas.push(k + ': ' + v);
  try {
    const { app } = require('electron');
    add('Versão', app.getVersion() + (app.isPackaged ? ' (instalado)' : ' (dev)'));
    add('Electron', process.versions.electron);
  } catch (_) {}
  add('Sistema', os.platform() + ' ' + os.release() + ' ' + os.arch() + ', RAM ' + Math.round(os.totalmem() / 1073741824) + ' GB');
  add('Gerado em', new Date().toISOString());
  try {
    const ai = require('../ai/ai-router');
    add('IA ativa', ai.currentProvider());
    const est = ai.estadoProvedores();
    add('Provedores', Object.entries(est).map(([p, e]) => p + (e.configurado ? '' : ' (sem chave)') + (e.abertoAte ? ' [pausado: ' + e.ultimoErro + ']' : '')).join(', '));
  } catch (_) {}
  try {
    const ml = require('../ai/ml-brain');
    add('ML local', ml.isEnabled() ? (ml.isReady() ? 'ligado e pronto' : 'ligado, status ' + ml.status().tipo) : 'desligado');
  } catch (_) {}
  try { add('Prints para a IA', JSON.stringify(require('./visao-contador').resumo())); } catch (_) {}
  try {
    const g = require('../game/game-detector').current();
    add('Jogo detectado', g ? g.name + ' (' + g.processName + ')' : 'nenhum');
  } catch (_) {}
  linhas.push('', '---- últimas linhas do log ----', ...ultimasLinhas(80));
  try {
    const ps = _fim(path.join(caminho(), 'powershell-stderr.log'), 15);
    if (ps.length) linhas.push('', '---- PowerShell (stderr) ----', ...ps);
  } catch (_) {}
  return limpa(linhas.join('\n'));
}

module.exports = { instalar, caminho, ultimasLinhas, diagnostico, limpa };
