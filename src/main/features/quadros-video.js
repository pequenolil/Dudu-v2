'use strict';
/**
 * @module features/quadros-video
 * @description Vídeo → quadros, para estudar animação. Cola um link (YouTube, X…) ou escolhe um vídeo do PC:
 *   1. link: quem baixa é o "Baixar Mídia do X" do amigo do Lucas (C:\BaixarMidiaX), sem abrir a interface dele:
 *      enquanto aberto ele tem um servidor local ({porta, token} em .instancia.json) com a mesma API que a tela dele
 *      usa (video/info, video/baixar, video/estado). Se não estiver aberto, o Du-Du abre minimizado e espera.
 *      O Du-Du nunca fecha o programa e nunca mexe nos logins dele (pasta sessao_x).
 *   2. o ffmpeg que vem com ele (ferramentas\ffmpeg.exe) separa os quadros em %AppData%\dudu-v2\quadros\<vídeo>\:
 *      todos, 1 a cada N, só um trecho, ou só quando a cena muda. No máximo 3000 quadros, até 1280 px de largura.
 * Caminhos trocáveis: config quadros.baixador (o .exe) e quadros.ffmpeg. A janela é renderer/quadros.html.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const config = require('../config-store');
const { avisa: _avisaErro } = require('../utils/aviso-erro');

const MAX_QUADROS = 3000;
let _job = null;   // { cancelar() }

const baixadorExe = () => String(config.get('quadros.baixador', 'C:\\BaixarMidiaX\\BaixarMidiaX.exe') || '');
const ffmpegExe = () => {
  const c = String(config.get('quadros.ffmpeg', '') || '');
  if (c) return c;
  return path.join(path.dirname(baixadorExe()), 'ferramentas', 'ffmpeg.exe');
};
function pastaQuadros() { let base; try { base = require('electron').app.getPath('userData'); } catch (_) { base = process.cwd(); } return path.join(base, 'quadros'); }
const _dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const nomePasta = (t) => (String(t || 'video').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, ' ').slice(0, 60) || 'video');

/* ---------- conversa com o baixador (servidor local dele) ---------- */
function _instancia() {
  try { const o = JSON.parse(fs.readFileSync(path.join(path.dirname(baixadorExe()), '.instancia.json'), 'utf8')); return o && o.porta && o.token ? o : null; } catch (_) { return null; }
}
function _api(inst, rota, corpo, ms) {
  return new Promise((ok, falha) => {
    const dados = corpo ? Buffer.from(JSON.stringify(corpo)) : null;
    const req = http.request({ host: '127.0.0.1', port: +inst.porta, path: '/api/' + rota, method: corpo ? 'POST' : 'GET', timeout: ms || 15000,
      headers: Object.assign({ 'X-Token': String(inst.token) }, dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}) }, (res) => {
      const partes = [];
      res.on('data', (c) => partes.push(c));
      res.on('end', () => {
        let o = {}; try { o = JSON.parse(Buffer.concat(partes).toString('utf8') || '{}'); } catch (_) {}
        if (res.statusCode >= 200 && res.statusCode < 300) ok(o); else { const e = new Error(o.erro || ('Erro ' + res.statusCode)); e.codigo = o.codigo; falha(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('O baixador não respondeu.')));
    req.on('error', falha);
    if (dados) req.write(dados);
    req.end();
  });
}
async function _vivo(inst) { if (!inst) return false; try { await _api(inst, 'video/config', null, 2500); return true; } catch (_) { return false; } }

/* "start /min" não adianta: a tela dele é um Chromium que abre normal. Então, depois de abrir, o Du-Du minimiza a janela
 * principal dele (título "Baixar Mídia do X…") sem roubar o foco (SW_SHOWMINNOACTIVE). Só quando foi o Du-Du que abriu.
 * A janela de login (site do YouTube/X) tem outro título e continua visível. */
const PS_MIN = "$s='[DllImport(\"user32.dll\")] public static extern bool ShowWindowAsync(IntPtr h,int c);'; " +
  "if(-not ('W.DuduMin' -as [type])){Add-Type -MemberDefinition $s -Name DuduMin -Namespace W}; " +
  "Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like 'Baixar M*dia do X*' } | ForEach-Object { [void][W.DuduMin]::ShowWindowAsync($_.MainWindowHandle,7); 'min' }";
const _minimizar = (async () => { try { return /min/.test(String(await require('../utils/powershell-pool').exec(PS_MIN, { timeoutMs: 15000, aquece: 'DuduMin' }) || '')); } catch (_) { return false; } });
/* tenta por ~20 s (a janela aparece um pouco depois do servidor); para depois de minimizar duas vezes seguidas */
async function _minimizaPorUmTempo() {
  let vezes = 0;
  for (let i = 0; i < 28 && vezes < 2; i++) { if (await _minimizar()) vezes++; await _dorme(700); }
}

/** acha o baixador aberto, ou abre (e minimiza) e espera ficar pronto (até 40 s) */
async function conectar(avisa) {
  let inst = _instancia();
  if (await _vivo(inst)) return inst;
  const exe = baixadorExe();
  if (!fs.existsSync(exe)) throw new Error('Não achei o baixador em ' + exe + '. Dá para mudar o caminho em quadros.baixador.');
  avisa && avisa({ fase: 'abrindo', msg: 'Abrindo o baixador (minimizado)…' });
  const antes = inst && inst.token;
  try { spawn('cmd.exe', ['/c', 'start', '""', '/min', exe], { cwd: path.dirname(exe), detached: true, stdio: 'ignore', windowsHide: true }).unref(); }
  catch (e) { throw new Error('Não consegui abrir o baixador: ' + e.message); }
  _minimizaPorUmTempo().catch(() => {});   // em paralelo: some da frente assim que a janela dele aparecer
  for (let i = 0; i < 80; i++) {
    await _dorme(500);
    inst = _instancia();
    if (inst && (inst.token !== antes || i > 6) && await _vivo(inst)) return inst;
  }
  throw new Error('O baixador abriu mas não respondeu. Tente abrir ele uma vez e colar o link de novo.');
}

/** baixa um link pelo baixador; devolve o caminho do vídeo */
/* "o navegador do X está ocupado" (janela de login aberta, ou a aba Twitter Media buscando): é passageiro. O Du-Du
 * espera e tenta de novo sozinho por até 2 min, em vez de desistir na hora. */
const _ocupado = (e) => /ocupad/i.test(String(e && (e.codigo || '') + ' ' + (e.message || e.erro || '')));
const ESPERA_OCUPADO = { passo: 4000, max: 120000 };
async function _seOcupado(fn, avisa) {
  const t0 = Date.now();
  for (;;) {
    try { return await fn(); }
    catch (e) {
      if (!_ocupado(e) || Date.now() - t0 > ESPERA_OCUPADO.max || (_job && _job.cancelado)) throw e;
      avisa && avisa({ fase: 'info', msg: 'O baixador está ocupado (janela de login aberta ou a aba do X trabalhando). Tento de novo sozinho… (se a janela de login ainda estiver aberta, pode fechar)' });
      await _dorme(ESPERA_OCUPADO.passo);
    }
  }
}
/* link do YouTube copiado da busca vem com rastreio (&pp=…, ?si=…, &feature=…): fica só o que importa (v, t, list) */
function limpaLink(l) {
  try {
    const u = new URL(String(l).trim());
    if (!/(^|\.)(youtube\.com|youtu\.be)$/i.test(u.hostname)) return u.toString();
    const fica = new URLSearchParams();
    for (const k of ['v', 't', 'list']) { const v = u.searchParams.get(k); if (v) fica.set(k, v); }
    u.search = fica.toString() ? '?' + fica.toString() : '';
    u.hash = '';
    return u.toString();
  } catch (_) { return String(l || '').trim(); }
}
async function baixar(link, op, avisa) {
  link = limpaLink(link);
  const inst = await conectar(avisa);
  avisa && avisa({ fase: 'info', msg: 'Lendo o link…' });
  const info = await _seOcupado(() => _api(inst, 'video/info', { link: String(link), escopo: 'auto' }, 60000), avisa);
  const item = (info.itens || [])[0];
  if (!item) throw new Error('Esse link não tem vídeo que dê para baixar.');
  const antes = await _api(inst, 'video/estado').catch(() => ({ itens: [] }));
  const maxN = Math.max(0, ...(antes.itens || []).map((i) => +i.n || 0));
  await _seOcupado(() => _api(inst, 'video/baixar', { itens: [{ url: item.url, titulo: item.titulo, thumb: item.thumb }], modo: 'video', qualidade: (op && op.qualidade) || '720', subpasta: '' }), avisa);
  let tentou = 0;
  const t0 = Date.now();
  for (;;) {
    if (_job && _job.cancelado) throw new Error('Cancelado.');
    await _dorme(800);
    const e = await _api(inst, 'video/estado').catch(() => null);
    const meu = e && (e.itens || []).filter((i) => +i.n > maxN).pop();
    if (meu) {
      if (meu.estado === 'ok' && meu.arquivo) return { arquivo: meu.arquivo, titulo: meu.titulo || item.titulo };
      if (meu.estado === 'erro' && _ocupado(meu) && tentou < 30 && !(_job && _job.cancelado)) {   // ocupado no meio: pede de novo
        tentou++; avisa && avisa({ fase: 'info', msg: 'O baixador está ocupado; tento de novo sozinho…' });
        await _dorme(ESPERA_OCUPADO.passo); await _api(inst, 'video/repetir', { n: meu.n }).catch(() => {}); continue;
      }
      if (meu.estado === 'erro' || meu.estado === 'cancelado') { const er = new Error(meu.erro || ('O baixador não conseguiu (' + meu.estado + ').')); er.codigo = meu.codigo || ''; throw er; }
      avisa && avisa({ fase: 'baixando', pct: +meu.pct || 0, msg: meu.estado === 'juntando' ? 'Juntando vídeo e áudio…' : 'Baixando ' + Math.floor(+meu.pct || 0) + '%' });
    }
    if (Date.now() - t0 > 20 * 60000) throw new Error('O download passou de 20 minutos.');
  }
}

/* ---------- baixador próprio (enxuto, só vídeo): yt-dlp.exe oficial ----------
 * O baixador do amigo pede um formato exato e desiste com conta logada ("Requested format is not available").
 * Este pede com reserva (até a qualidade escolhida → o melhor que tiver), junta vídeo+áudio com o ffmpeg e:
 *   - o yt-dlp.exe (~18 MB, do GitHub oficial) é baixado na primeira vez para %AppData%\dudu-v2\ferramentas;
 *   - o ffmpeg e o deno (o YouTube agora exige resolver um desafio em JavaScript) vêm da pasta do baixador, se existirem;
 *   - YouTube pediu "não sou robô": tenta de novo com o login do navegador (Vivaldi, depois o do baixador).
 * Escolha do motor: config quadros.motor = 'proprio' (padrão) | 'baixador' (o programa do amigo, pela API dele). */
const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
function _dirDados() { try { return require('electron').app.getPath('userData'); } catch (_) { return process.cwd(); } }
const ytdlpExe = () => String(config.get('quadros.ytdlp', '') || '') || path.join(_dirDados(), 'ferramentas', 'yt-dlp.exe');
const denoExe = () => { const p = path.join(path.dirname(baixadorExe()), 'ferramentas', 'deno.exe'); return fs.existsSync(p) ? p : ''; };
const pastaVideos = () => path.join(pastaQuadros(), '_videos');

function _baixaArquivo(url, destino, avisa, voltas) {
  return new Promise((ok, falha) => {
    const https = require('https');
    const req = https.get(url, { headers: { 'User-Agent': 'Du-Du' }, timeout: 30000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if ((voltas || 0) > 6) { falha(new Error('Redirecionou demais.')); return; }
        _baixaArquivo(new URL(res.headers.location, url).toString(), destino, avisa, (voltas || 0) + 1).then(ok, falha); return;
      }
      if (res.statusCode !== 200) { res.resume(); falha(new Error('Download do yt-dlp deu ' + res.statusCode)); return; }
      const total = +res.headers['content-length'] || 0; let feito = 0;
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      const tmp = destino + '.baixando', out = fs.createWriteStream(tmp);
      res.on('data', (c) => { feito += c.length; if (total && avisa) avisa({ fase: 'info', pct: (100 * feito) / total, msg: 'Preparando o baixador (só na primeira vez)… ' + Math.floor((100 * feito) / total) + '%' }); });
      res.pipe(out);
      out.on('finish', () => out.close(() => {
        try { if (fs.statSync(tmp).size < 3e6) throw new Error('arquivo pequeno demais'); fs.renameSync(tmp, destino); ok(destino); }
        catch (e) { try { fs.unlinkSync(tmp); } catch (_) {} falha(new Error('O yt-dlp não veio inteiro: ' + e.message)); }
      }));
      out.on('error', falha);
    });
    req.on('timeout', () => req.destroy(new Error('O GitHub não respondeu.')));
    req.on('error', falha);
  });
}
async function garanteYtdlp(avisa) {
  const exe = ytdlpExe();
  if (fs.existsSync(exe)) return exe;
  avisa && avisa({ fase: 'info', msg: 'Preparando o baixador (só na primeira vez)…' });
  return _baixaArquivo(YTDLP_URL, exe, avisa);
}

/** argumentos do yt-dlp (exportado para teste) */
function argsYtdlp(link, op) {
  op = op || {};
  const q = ['1080', '720', '480'].includes(String(op.qualidade)) ? String(op.qualidade) : '720';
  const a = [link, '--no-playlist', '--newline', '--progress', '--no-mtime', '--no-colors', '--encoding', 'utf-8',   // --progress: o --print liga o modo quieto
    '-f', 'bv*[height<=' + q + ']+ba/b[height<=' + q + ']/bv*+ba/b',
    '--merge-output-format', 'mp4',
    '-o', path.join(op.pasta || pastaVideos(), '%(title).80B [%(id)s].%(ext)s'),
    '--progress-template', 'download:PROG %(progress._percent_str)s',
    '--print', 'after_move:ARQ %(filepath)s', '--print', 'before_dl:TIT %(title)s', '--print', 'before_dl:ID %(id)s'];
  const ff = op.ffmpeg !== undefined ? op.ffmpeg : (fs.existsSync(ffmpegExe()) ? ffmpegExe() : '');
  if (ff) a.push('--ffmpeg-location', ff);
  const dn = op.deno !== undefined ? op.deno : denoExe();
  if (dn) a.push('--js-runtimes', 'deno:' + dn);
  if (op.cookies) a.push('--cookies-from-browser', op.cookies);
  /* com --cookies-from-browser, o --cookies GRAVA o login num arquivo (só do Du-Du, em AppData); sozinho, lê dele.
   * Assim o login do Vivaldi lido uma vez (com ele fechado) continua valendo com o Vivaldi aberto */
  if (op.cookieFile) a.push('--cookies', op.cookieFile);
  return a;
}
const _pedeLogin = (t) => /not a bot|Sign in to confirm|cookies-from-browser|--cookies/i.test(String(t || ''));
function _rodaYtdlp(exe, args, avisa) {
  return new Promise((ok, falha) => {
    /* UTF-8: o Windows mandava o caminho na página de código antiga ("Vídeos" virava "V�deos") e o Du-Du não achava o
     * arquivo baixado (aconteceu: baixou certinho e deu erro) */
    const pr = spawn(exe, args, { windowsHide: true, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }) });
    if (_job) _job.parar = () => { try { pr.kill(); } catch (_) {} };
    let arquivo = '', titulo = '', id = '', erro = '', buf = '';
    const linha = (l) => {
      let m;
      if ((m = /^PROG\s+([\d.]+)%/.exec(l.trim()))) avisa && avisa({ fase: 'baixando', pct: +m[1], msg: 'Baixando ' + Math.floor(+m[1]) + '%' });
      else if ((m = /^ARQ (.+)$/.exec(l.trim()))) arquivo = m[1].trim();
      else if ((m = /^TIT (.+)$/.exec(l.trim()))) titulo = m[1].trim();
      else if ((m = /^ID ([\w-]+)$/.exec(l.trim()))) id = m[1];
      else if (/\[Merger\]|Merging/i.test(l)) avisa && avisa({ fase: 'baixando', pct: 99, msg: 'Juntando vídeo e áudio…' });
    };
    pr.stdout.on('data', (b) => { buf += b.toString('utf8'); const ls = buf.split(/\r?\n/); buf = ls.pop(); ls.forEach(linha); });
    let bufE = '';   // no modo quieto o progresso pode sair pelo stderr
    pr.stderr.on('data', (b) => { const t = b.toString('utf8'); erro = (erro + t).slice(-4000); bufE += t; const ls = bufE.split(/\r?\n/); bufE = ls.pop(); ls.forEach((l) => { if (/^PROG/.test(l.trim())) linha(l); }); });
    pr.on('error', falha);
    pr.on('close', (code) => {
      if (buf) linha(buf);
      if (code === 0 && !(arquivo && fs.existsSync(arquivo))) arquivo = _achaBaixado(args, id) || arquivo;   // reserva: procura pelo [id] na pasta
      if (code === 0 && arquivo && fs.existsSync(arquivo)) {
        const doNome = path.parse(arquivo).name.replace(/\s*\[[\w-]+\]$/, '');   // o nome do arquivo vem certo do disco
        ok({ arquivo, titulo: !titulo || /\ufffd/.test(titulo) ? doNome : titulo }); return;
      }
      const ultima = erro.split(/\r?\n/).filter((x) => /ERROR/.test(x)).pop() || erro.split(/\r?\n/).filter(Boolean).pop() || ('saiu com ' + code);
      console.warn('[quadros] yt-dlp saiu com ' + code + (args.includes('--cookies-from-browser') ? ' (login: ' + args[args.indexOf('--cookies-from-browser') + 1].replace(/^chromium:.*/, 'baixador') + ')' : ' (sem login)') + ': ' + erro.split(/\r?\n/).filter((x) => /ERROR|WARNING/.test(x)).slice(-4).join(' | ').slice(0, 900));
      const e = new Error(ultima.replace(/^ERROR:\s*/, '').slice(0, 400)); e.login = _pedeLogin(erro); e.trava = /Could not copy|database is locked|Permission denied/i.test(erro);
      falha(e);
    });
  });
}
/* o vídeo baixado mais novo com "[id]" no nome, na pasta do -o */
function _achaBaixado(args, id) {
  try {
    const dir = path.dirname(args[args.indexOf('-o') + 1]);
    const fs2 = fs.readdirSync(dir).filter((f) => /\.(mp4|mkv|webm|mov)$/i.test(f) && (!id || f.includes('[' + id + ']')))
      .map((f) => ({ f: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
    return fs2[0] && (id || Date.now() - fs2[0].t < 120000) ? fs2[0].f : '';
  } catch (_) { return ''; }
}
const arquivoLogin = () => path.join(_dirDados(), 'ferramentas', 'yt-login.txt');
/* o yt-dlp grava os cookies de TODOS os sites do navegador: no arquivo guardado ficam só os do YouTube/Google */
function _soYoutube(arq) {
  try {
    const ls = fs.readFileSync(arq, 'utf8').split(/\r?\n/);
    const fica = ls.filter((l) => !l.trim() || l.startsWith('# ') || l === '# Netscape HTTP Cookie File' || /^(#HttpOnly_)?\.?([\w-]+\.)*(youtube\.com|google\.com|youtu\.be)\t/i.test(l));
    fs.writeFileSync(arq, fica.join('\n'));
  } catch (_) { /* sem arquivo: nada a limpar */ }
}
async function baixarProprio(link, op, avisa) {
  link = limpaLink(link);
  const exe = await garanteYtdlp(avisa);
  fs.mkdirSync(pastaVideos(), { recursive: true });
  avisa && avisa({ fase: 'info', msg: 'Lendo o link…' });
  const tenta = (cookies, cookieFile) => _rodaYtdlp(exe, argsYtdlp(link, Object.assign({}, op, { cookies, cookieFile })), avisa);
  const guardado = arquivoLogin();
  /* 1º: o login guardado (se já existe; funciona com o Vivaldi aberto); senão, sem login */
  const temGuardado = fs.existsSync(guardado);
  let ultimo;
  try { return await (temGuardado ? tenta('', guardado) : tenta('')); }
  catch (e) { ultimo = e; if (!e.login || (_job && _job.cancelado)) throw e; }
  /* "não sou robô": lê o login do YouTube de um navegador (o Vivaldi; depois o do baixador, onde você entrou) e guarda */
  const sessao = path.join(path.dirname(baixadorExe()), 'sessao_x');
  const fontes = [String(config.get('quadros.navegador', 'vivaldi') || '')].concat(fs.existsSync(sessao) ? ['chromium:' + sessao] : []).filter(Boolean);
  for (const f of fontes) {
    avisa && avisa({ fase: 'info', msg: 'O YouTube pediu login: tentando com o login do ' + (f.startsWith('chromium:') ? 'baixador' : f) + '…' });
    try { fs.mkdirSync(path.dirname(guardado), { recursive: true }); return await tenta(f, guardado); } catch (e2) { ultimo = e2; if (_job && _job.cancelado) throw e2; }
    finally { _soYoutube(guardado); }
  }
  const er = new Error(ultimo.trava ? 'O YouTube pediu login e o navegador estava aberto (o Windows não deixa ler o login com ele aberto). Feche o Vivaldi uma vez e tente de novo: depois eu guardo o login e não precisa mais fechar.' : 'O YouTube pediu login ("não sou robô") e nenhum login funcionou: ' + ultimo.message);
  er.codigo = 'login_youtube'; throw er;
}

/* ---------- ffmpeg ---------- */
const _tempo = (v) => { const s = String(v || '').trim(); if (!s) return ''; if (/^\d+(\.\d+)?$/.test(s)) return s; return /^\d{1,2}(:\d{1,2}){1,2}(\.\d+)?$/.test(s) ? s : ''; };
/** argumentos do ffmpeg para o modo escolhido (exportado para teste) */
function argsFfmpeg(arquivo, saida, op) {
  op = op || {};
  const modo = ['todos', 'cada', 'cena'].includes(op.modo) ? op.modo : 'todos';
  const n = Math.max(2, Math.min(120, parseInt(op.n, 10) || 2));
  const filtros = [];
  if (modo === 'cada') filtros.push("select='not(mod(n\\," + n + "))'");
  else if (modo === 'cena') filtros.push("select='gt(scene\\," + Math.max(0.05, Math.min(0.9, +op.sensib || 0.25)) + ")'");
  filtros.push("scale='min(1280\\,iw)':-2");
  const a = ['-hide_banner', '-y'];
  const ini = _tempo(op.inicio), fim = _tempo(op.fim);
  if (ini) a.push('-ss', ini);
  a.push('-i', arquivo);
  if (fim) a.push('-to', fim);
  /* com -ss antes do -i o tempo recomeça do zero e o -to viraria duração; -copyts mantém o tempo do vídeo (fim = hora do fim) */
  if (ini && fim) a.splice(a.indexOf('-i'), 0, '-copyts');
  a.push('-vf', filtros.join(','));
  // -fps_mode (ffmpeg 5.1+): o -vsync antigo foi tirado do ffmpeg novo (o da pasta do baixador dava "Option not found")
  if (modo !== 'todos') a.push('-fps_mode', 'vfr');
  a.push('-frames:v', String(MAX_QUADROS), '-q:v', '3', path.join(saida, 'q_%05d.jpg'));
  return a;
}
function extrair(arquivo, op, avisa) {
  return new Promise((ok, falha) => {
    const exe = ffmpegExe();
    if (!fs.existsSync(exe)) { falha(new Error('Não achei o ffmpeg em ' + exe + '.')); return; }
    if (!fs.existsSync(arquivo)) { falha(new Error('Não achei o vídeo: ' + arquivo)); return; }
    const d = new Date(), p2 = (x) => String(x).padStart(2, '0');
    let saida = path.join(pastaQuadros(), nomePasta(op.titulo || path.parse(arquivo).name) + ' ' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()));
    for (let k = 2, b = saida; fs.existsSync(saida); k++) saida = b + '-' + k;   // dois no mesmo segundo: pasta nova, nunca mistura
    fs.mkdirSync(saida, { recursive: true });
    const pr = spawn(exe, argsFfmpeg(arquivo, saida, op), { windowsHide: true });
    let dur = 0, fps = 0, erro = '';
    if (_job) _job.parar = () => { try { pr.kill(); } catch (_) {} };
    pr.stderr.on('data', (b) => {
      const t = b.toString();
      erro = (erro + t).slice(-2000);
      const md = /Duration: (\d+):(\d+):(\d+\.?\d*)/.exec(t); if (md) dur = +md[1] * 3600 + +md[2] * 60 + +md[3];
      const mf = /(\d+(?:\.\d+)?) fps/.exec(t); if (mf && !fps) fps = +mf[1];
      const mt = /time=(\d+):(\d+):(\d+\.?\d*)/.exec(t);
      if (mt && dur) { const s = +mt[1] * 3600 + +mt[2] * 60 + +mt[3]; avisa && avisa({ fase: 'extraindo', pct: Math.min(99, (100 * s) / dur), msg: 'Separando os quadros…' }); }
    });
    pr.on('error', (e) => falha(e));
    pr.on('close', (code) => {
      let quadros = [];
      try { quadros = fs.readdirSync(saida).filter((f) => /^q_\d+\.jpg$/.test(f)).sort().map((f) => path.join(saida, f)); } catch (_) {}
      if (!quadros.length) { falha(new Error(code ? 'O ffmpeg não conseguiu ler o vídeo. ' + erro.split('\n').filter(Boolean).slice(-1)[0] : 'Nenhum quadro saiu (trecho vazio?).')); return; }
      try { fs.writeFileSync(path.join(saida, 'quadros.json'), JSON.stringify({ fps: fps || 24, titulo: op.titulo || '', video: arquivo, modo: op.modo || 'todos' })); } catch (_) {}
      ok({ pasta: saida, quadros, fps: fps || 24, limitado: quadros.length >= MAX_QUADROS });
    });
  });
}

/** o caminho todo: link ou arquivo → quadros. avisa(progresso) vai para a janela */
async function iniciar(o, avisa) {
  if (_job) cancelar();
  const job = { cancelado: false, parar: null };
  _job = job;
  try {
    let arquivo = String(o.arquivo || ''), titulo = String(o.titulo || '');
    if (!arquivo) {
      if (!/^https?:\/\//i.test(String(o.link || ''))) throw new Error('Cole um link de vídeo (http…) ou escolha um vídeo do PC.');
      const r = config.get('quadros.motor', 'proprio') === 'baixador' ? await baixar(o.link, o, avisa) : await baixarProprio(o.link, o, avisa);
      arquivo = r.arquivo; titulo = r.titulo;
    }
    if (job.cancelado) throw new Error('Cancelado.');
    avisa && avisa({ fase: 'extraindo', pct: 0, msg: 'Separando os quadros…' });
    const r = await extrair(arquivo, Object.assign({}, o, { titulo }), avisa);
    return Object.assign({ ok: true, arquivo, titulo: titulo || path.parse(arquivo).name }, r);
  } finally { if (_job === job) _job = null; }
}
function cancelar() { if (_job) { _job.cancelado = true; if (_job.parar) _job.parar(); } }

/** caminho dentro da pasta de quadros? (salvar/copiar só aceitam quadros feitos aqui) */
function eQuadro(p) { try { const r = path.resolve(String(p)); return r.toLowerCase().startsWith(pastaQuadros().toLowerCase() + path.sep) && /\.jpg$/i.test(r) && fs.existsSync(r); } catch (_) { return false; } }

/* ---------- Animatrix (programa de animação do amigo do Lucas, Godot; C:\Animatrix) ----------
 * Abre o visor de referência dele (GIF ref) já com os quadros: "<exe> -- --gif-ref <pasta ou imagens>", o mesmo que o
 * "Abrir GIF ref.bat" dele faz. Caminho em quadros.animatrix (padrão C:\Animatrix\Animatrix.exe ou BancadaAnimacao.exe). */
function animatrixExe() { try { return require('./game-launcher').animatrixExe(); } catch (_) { return ''; } }
function argsAnimatrix(alvos) { return ['--', '--gif-ref'].concat(alvos); }
function abrirAnimatrix(alvos) {
  const exe = animatrixExe();
  if (!exe) return { ok: false, msg: 'Não achei o Animatrix (C:\\Animatrix).' };
  if (!alvos.length) return { ok: false, msg: 'Nada para abrir.' };
  try { spawn(exe, argsAnimatrix(alvos), { cwd: path.dirname(exe), detached: true, stdio: 'ignore', windowsHide: false }).unref(); }
  catch (e) { return { ok: false, msg: 'Não consegui abrir o Animatrix: ' + e.message }; }
  try { require('./diary').autoLog('animacao', alvos.length ? 'abriu ' + alvos.length + ' referência(s) no GIF ref da Bancada' : 'abriu o GIF ref da Bancada'); } catch (e) { /* esperado: diário desligado */ }
  return { ok: true, msg: 'Abrindo no Animatrix (GIF ref)…' };
}
/* o programa inteiro, sem arquivo (coluna de programas ao lado da barra) */
function abrirAnimatrixApp() {
  const exe = animatrixExe();
  if (!exe) return { ok: false, msg: 'Não achei o Animatrix (C:\\Animatrix).' };
  try { spawn(exe, [], { cwd: path.dirname(exe), detached: true, stdio: 'ignore', windowsHide: false }).on('error', () => {}).unref(); }
  catch (e) { return { ok: false, msg: 'Não consegui abrir o Animatrix: ' + e.message }; }
  try { require('./diary').autoLog('animacao', 'abriu a Bancada de Animação'); } catch (e) { /* esperado: diário desligado */ }
  return { ok: true };
}

module.exports = { animatrixExe, argsAnimatrix, abrirAnimatrix, abrirAnimatrixApp, argsYtdlp, baixarProprio, garanteYtdlp, limpaLink, ESPERA_OCUPADO, PS_MIN, iniciar, cancelar, extrair, baixar, conectar, argsFfmpeg, pastaQuadros, eQuadro, nomePasta, _teste: { api: _api, instancia: _instancia } };

/* ---------- janela (renderer/quadros.html): canais só aceitos da própria janela ---------- */
let _ipc = false;
function registrar() {
  if (_ipc) return;
  _ipc = true;
  const { ipcMain, BrowserWindow, shell, clipboard, nativeImage, dialog } = require('electron');
  const daJanela = (e) => { try { const w = require('../windows').getQuadros(); return !!w && !w.isDestroyed() && BrowserWindow.fromWebContents(e.sender) === w; } catch (_) { return false; } };
  const h = (canal, fn) => { try { ipcMain.removeHandler(canal); } catch (_) {} ipcMain.handle(canal, async (e, ...a) => (daJanela(e) ? fn(e, ...a) : { ok: false, msg: 'Não autorizado.' })); };
  h('quadros:iniciar', async (e, o) => {
    const avisa = (p) => { try { if (!e.sender.isDestroyed()) e.sender.send('quadros:progresso', p); } catch (_) {} };
    try { return await iniciar(Object(o), avisa); } catch (err) { return { ok: false, msg: String(err && err.message || err), codigo: String(err && err.codigo || '') }; }
  });
  /* "Entrar no YouTube / no X" do próprio baixador: abre a janela de login dele (site oficial; a senha nunca passa pelo Du-Du) */
  h('quadros:entrar', async (_e, plat) => {
    try { const inst = await conectar(); await _api(inst, plat === 'x' ? 'login/entrar' : 'video/entrar_youtube', {}); return { ok: true }; }
    catch (err) { return { ok: false, msg: String(err && err.message || err) }; }
  });
  h('quadros:cancelar', () => { cancelar(); return { ok: true }; });
  h('quadros:destinos', () => { try { return { ok: true, pastas: require('./arrastar-universal').destinos().pastas }; } catch (_) { return { ok: false, pastas: [] }; } });
  h('quadros:salvar', async (_e, o) => {
    const lista = (o && Array.isArray(o.caminhos) ? o.caminhos : []).filter(eQuadro).slice(0, 200);
    if (!lista.length) return { ok: false, msg: 'Escolha um ou mais quadros.' };
    let n = 0, ultimo = null;
    for (const c of lista) { const r = await require('./arrastar-universal').salvarUma(String(o.destino || ''), { caminho: c }).catch((er) => ({ ok: false, msg: er.message })); if (r && r.ok) n++; ultimo = r; }
    return n ? { ok: true, n, msg: (n === 1 ? '1 quadro salvo' : n + ' quadros salvos') + ' na Galeria.' } : (ultimo || { ok: false, msg: 'Não consegui salvar.' });
  });
  h('quadros:abrirPasta', (_e, p) => { const r = path.resolve(String(p || '')); if (!r.toLowerCase().startsWith(pastaQuadros().toLowerCase())) return { ok: false }; shell.openPath(r); return { ok: true }; });
  h('quadros:animatrix', () => ({ ok: true, tem: !!animatrixExe() }));
  h('quadros:abrirAnimatrix', (_e, o) => {
    o = o || {};
    const sel = (Array.isArray(o.quadros) ? o.quadros : []).filter(eQuadro).slice(0, 3000).map((c) => path.resolve(c));
    if (sel.length) return abrirAnimatrix(sel);   // escolhidos com Ctrl+clique: só eles
    const r = path.resolve(String(o.pasta || ''));
    if (!o.pasta || !r.toLowerCase().startsWith(pastaQuadros().toLowerCase())) return { ok: false, msg: 'Pasta fora dos quadros.' };
    return abrirAnimatrix([r]);
  });
  /* Quadros → Eizou (27/12, pedido do Lucas): os escolhidos (Ctrl+clique) ou todos (até 600) viram quadros no Eizou */
  h('quadros:abrirEizou', (_e, o) => {
    o = o || {};
    let sel = (Array.isArray(o.quadros) ? o.quadros : []).filter(eQuadro).map((c) => path.resolve(c));
    if (!sel.length) { const r = path.resolve(String(o.pasta || '')); if (!o.pasta || !r.toLowerCase().startsWith(pastaQuadros().toLowerCase() + path.sep)) return { ok: false, msg: 'Pasta fora dos quadros.' };
      try { sel = fs.readdirSync(r).filter((f) => /^q_\d+\.jpg$/.test(f)).sort().map((f) => path.join(r, f)); } catch (er) { return { ok: false, msg: 'Não achei os quadros.' }; } }
    const cortou = sel.length > 600; sel = sel.slice(0, 600);
    const d = { caminhos: sel, fps: Math.max(1, Math.min(60, +o.fps || 24)), titulo: String(o.titulo || 'Quadros').slice(0, 60) };
    const W = require('../windows'); let w = W.getBancada && W.getBancada();
    if (w && !w.isDestroyed()) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); w.webContents.send('bancada:quadros', d); }
    else { W.openBancada(); w = W.getBancada(); if (w) w.webContents.once('did-finish-load', () => { try { w.webContents.send('bancada:quadros', d); } catch (er) { _avisaErro('quadros:438', er); } }); }
    return { ok: true, msg: sel.length + ' quadros mandados para o Eizou' + (cortou ? ' (os primeiros 600; escolha um trecho com Ctrl+clique para mandar outros)' : '') + '.' };
  });
  h('quadros:copiar', (_e, c) => { if (!eQuadro(c)) return { ok: false }; clipboard.writeImage(nativeImage.createFromPath(path.resolve(c))); return { ok: true }; });
  h('quadros:escolherVideo', async (e) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Escolher um vídeo', properties: ['openFile'], filters: [{ name: 'Vídeos', extensions: ['mp4', 'mkv', 'webm', 'mov', 'avi', 'gif', 'm4v'] }] });
    return r.canceled || !r.filePaths[0] ? { ok: false } : { ok: true, arquivo: r.filePaths[0] };
  });
  h('quadros:recentes', () => {
    try {
      const base = pastaQuadros();
      const ps = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== '_videos').map((d) => { const p = path.join(base, d.name); return { nome: d.name, pasta: p, t: fs.statSync(p).mtimeMs }; });
      return { ok: true, lista: ps.sort((a, b) => b.t - a.t).slice(0, 12) };
    } catch (_) { return { ok: true, lista: [] }; }
  });
  h('quadros:abrirAntigo', (_e, p) => {
    const r = path.resolve(String(p || ''));
    if (!r.toLowerCase().startsWith(pastaQuadros().toLowerCase() + path.sep)) return { ok: false };
    try { const quadros = fs.readdirSync(r).filter((f) => /^q_\d+\.jpg$/.test(f)).sort().map((f) => path.join(r, f)); let m = {}; try { m = JSON.parse(fs.readFileSync(path.join(r, 'quadros.json'), 'utf8')); } catch (_) {}
      return { ok: !!quadros.length, pasta: r, quadros, fps: +m.fps || 24, titulo: m.titulo || path.basename(r) }; } catch (_) { return { ok: false }; }
  });
}
module.exports.registrar = registrar;
