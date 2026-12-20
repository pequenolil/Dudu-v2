'use strict';
/**
 * @module galeria/instalaOllama
 * @description "Instalar Ollama + modelo" com um clique na Galeria (para quem não tem chave de IA nenhuma):
 *   1) instala o Ollama — pelo winget (pacote oficial Ollama.Ollama, conferido pelo próprio winget); sem winget, baixa o
 *      instalador oficial de ollama.com e só roda se a assinatura digital for válida e do Ollama;
 *   2) abre o Ollama e espera a API responder;
 *   3) baixa o modelo básico (gemma3:4b, ~3,3 GB) mostrando o progresso.
 * estado() -> { etapa: começando|instalando|baixando|abrindo|modelo|pronto|erro, pct, msg } (ou null)
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const ollama = require('./ollama');

const MODELO_BASICO = 'gemma3:4b';
const URL_INSTALADOR = 'https://ollama.com/download/OllamaSetup.exe';
let _st = null;

const estado = () => (_st ? Object.assign({}, _st) : null);
const _pastaApp = () => (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama') : '');
function instalado() {
  const d = _pastaApp();
  return !!d && (fs.existsSync(path.join(d, 'ollama.exe')) || fs.existsSync(path.join(d, 'ollama app.exe')));
}

let _exec = (cmd, args, ms) => new Promise((res) => {
  try {
    execFile(cmd, args, { timeout: ms || 15000, windowsHide: true }, (e, out, err) => res({ ok: !e, out: String(out || ''), err: String(err || (e && e.message) || '') }));
  } catch (e) { res({ ok: false, out: '', err: e.message }); }
});
let _abrirProc = (exe, args) => { const c = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: true }); c.on('error', () => {}); c.unref(); };

/** Abre o Ollama instalado (o app da bandeja; se não houver, o servidor). */
function abrir() {
  const d = _pastaApp();
  const app = path.join(d, 'ollama app.exe'), srv = path.join(d, 'ollama.exe');
  if (d && fs.existsSync(app)) { _abrirProc(app, []); return { ok: true }; }
  if (d && fs.existsSync(srv)) { _abrirProc(srv, ['serve']); return { ok: true }; }
  return { ok: false, msg: 'Não achei o Ollama instalado.' };
}

/** Placa NVIDIA (nome e memória) — para avisar quem não tem placa que vai ser lento. null se não achar. */
async function placa() {
  const r = await _exec('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], 8000);
  if (!r.ok || !r.out.trim()) return null;
  const [nome, mem] = r.out.trim().split('\n')[0].split(',').map((s) => s.trim());
  return { nome, gb: Math.round((+mem || 0) / 1024 * 10) / 10 };
}

const _espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function _esperaApi(ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if ((await ollama.status(true)).online) return true; await _espera(1500); }
  return false;
}

let _baixar = async (url, dest, progresso) => {
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok || !r.body) throw new Error('Não consegui baixar o instalador (' + r.status + ').');
  const total = +r.headers.get('content-length') || 0;
  const out = fs.createWriteStream(dest);
  let feito = 0;
  const leitor = r.body.getReader();
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    feito += value.length;
    if (!out.write(Buffer.from(value))) await new Promise((ok) => out.once('drain', ok));
    progresso(feito, total);
  }
  await new Promise((ok, falha) => out.end((e) => (e ? falha(e) : ok())));
};

async function _assinaturaOk(arq) {
  const cmd = "$s = Get-AuthenticodeSignature -LiteralPath '" + arq.replace(/'/g, "''") + "'; Write-Output ($s.Status.ToString() + '|' + $s.SignerCertificate.Subject)";
  const r = await _exec('powershell', ['-NoProfile', '-NonInteractive', '-Command', cmd], 60000);
  const [st, quem] = r.out.trim().split('|');
  return st === 'Valid' && /ollama/i.test(quem || '');
}

async function _instalaApp() {
  _st = { etapa: 'instalando', pct: null, msg: 'Instalando o Ollama pelo winget (pode levar alguns minutos)…' };
  await _exec('winget', ['install', '-e', '--id', 'Ollama.Ollama', '--silent', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'], 20 * 60000);
  if (instalado()) return;
  // sem winget (ou ele falhou): instalador oficial, conferindo a assinatura antes de rodar
  const dest = path.join(os.tmpdir(), 'OllamaSetup-dudu.exe');
  _st = { etapa: 'baixando', pct: 0, msg: 'Baixando o Ollama…' };
  await _baixar(URL_INSTALADOR, dest, (feito, total) => {
    _st.pct = total ? Math.round((feito / total) * 100) : null;
    _st.msg = 'Baixando o Ollama… ' + (total ? _st.pct + '%' : Math.round(feito / 1e6) + ' MB');
  });
  _st = { etapa: 'instalando', pct: null, msg: 'Conferindo a assinatura digital do instalador…' };
  if (!(await _assinaturaOk(dest))) {
    try { fs.unlinkSync(dest); } catch (_) {}
    throw new Error('O instalador baixado não tem a assinatura digital do Ollama. Cancelei por segurança.');
  }
  _st.msg = 'Instalando o Ollama…';
  const r = await _exec(dest, ['/SP-', '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], 20 * 60000);
  try { fs.unlinkSync(dest); } catch (_) {}
  if (!instalado()) throw new Error('A instalação do Ollama não terminou' + (r.err ? ' (' + r.err.slice(0, 120) + ')' : '') + '.');
}

async function _baixaModelo(nome) {
  _st = { etapa: 'modelo', pct: 0, msg: 'Baixando o modelo ' + nome + '…' };
  const base = String(require('../../config-store').get('galeria.ollamaUrl', 'http://127.0.0.1:11434') || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const r = await fetch(base + '/api/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: nome, stream: true }) });
  if (!r.ok || !r.body) throw new Error('O Ollama não aceitou baixar o modelo (' + r.status + ').');
  const leitor = r.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let k;
    while ((k = buf.indexOf('\n')) >= 0) {
      const linha = buf.slice(0, k).trim(); buf = buf.slice(k + 1);
      if (!linha) continue;
      let j; try { j = JSON.parse(linha); } catch (_) { continue; }
      if (j.error) throw new Error('Ollama: ' + j.error);
      if (j.total && j.completed != null) {
        _st.pct = Math.round((j.completed / j.total) * 100);
        _st.msg = 'Baixando o modelo ' + nome + '… ' + _st.pct + '% de ' + (j.total / 1e9).toFixed(1).replace('.', ',') + ' GB';
      } else if (j.status) _st.msg = 'Modelo ' + nome + ': ' + j.status;
    }
  }
  await ollama.status(true);
  if (!ollama.ultimoStatus().modelos.some((m) => m.visao)) throw new Error('O modelo não apareceu no Ollama depois do download.');
}

/** Começa em segundo plano; acompanhe por estado(). */
function instalar(opts) {
  const o = opts || {};
  if (_st && !['pronto', 'erro'].includes(_st.etapa)) return { ok: false, msg: 'Já estou instalando.' };
  if (process.platform !== 'win32' && !o._teste) return { ok: false, msg: 'A instalação automática é só para Windows.' };
  _st = { etapa: 'começando', pct: null, msg: 'Começando…' };
  const promessa = (async () => {
    try {
      const st = await ollama.status(true);
      if (!st.online) {
        if (!instalado()) await _instalaApp();
        _st = { etapa: 'abrindo', pct: null, msg: 'Abrindo o Ollama…' };
        if (!(await _esperaApi(o._esperaMs || 8000))) {
          abrir();
          if (!(await _esperaApi(o._esperaMs ? o._esperaMs * 4 : 60000))) throw new Error('O Ollama foi instalado, mas não abriu. Abra o Ollama pelo menu Iniciar e clique de novo.');
        }
      }
      if (!ollama.ultimoStatus().modelos.some((m) => m.visao)) await _baixaModelo(o.modelo || MODELO_BASICO);
      _st = { etapa: 'pronto', pct: 100, msg: 'Pronto! O Ollama já está marcando as imagens.' };
      try { const marc = require('./marcador'); await marc._vigiar(); marc.acorda(); } catch (_) {}
    } catch (e) {
      _st = { etapa: 'erro', pct: null, msg: String((e && e.message) || e).slice(0, 300) };
    }
  })();
  return { ok: true, _promessa: promessa };
}

module.exports = {
  instalar, estado, instalado, abrir, placa, MODELO_BASICO,
  _teste: { setExec: (f) => { _exec = f; }, setAbrir: (f) => { _abrirProc = f; }, setBaixar: (f) => { _baixar = f; }, reset: () => { _st = null; } }
};
