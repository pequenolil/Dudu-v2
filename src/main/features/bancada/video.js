'use strict';
/**
 * Eizou — vídeo → GIF (27/12, pedido do Lucas): recortar um trecho de um episódio pela minutagem e achar sozinho as
 * cenas com mais movimento (cortes de cena + quanto a imagem muda), tudo pelo ffmpeg e no PC, sem IA paga.
 * @module bancada/video
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const EXT_VIDEO = /\.(mp4|mkv|webm|avi|mov|m4v|wmv|flv|ts)$/i;
const MAX_TRECHO = 30;   // segundos por GIF (passa disso fica pesado demais para estudar quadro a quadro)

function _roda(ff, args, opc = {}) {
  return new Promise((ok) => {
    let err = '', p;
    try { p = spawn(ff, args, { windowsHide: true }); } catch (e) { ok({ code: -1, err: e.message }); return; }
    const dur = opc.dur || 0;
    p.stderr.on('data', (d) => {
      const s = String(d); err = (err + s).slice(-8000);
      if (opc.andar && dur) { const m = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(s); if (m) opc.andar(Math.min(0.99, (+m[1] * 3600 + +m[2] * 60 + +m[3]) / dur)); }
    });
    if (opc.guarda) opc.guarda(p);
    p.on('error', (e) => ok({ code: -1, err: e.message }));
    p.on('close', (code) => ok({ code, err }));
  });
}

/** Duração do vídeo em segundos (lendo o "Duration:" que o ffmpeg escreve). */
async function duracao(ff, arq) {
  const r = await _roda(ff, ['-hide_banner', '-i', arq]);
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(r.err || '');
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
}

function argsRecorte(arq, ini, fim, fps, larg, saida) {
  const vf = 'fps=' + fps + ',scale=' + larg + ':-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4';
  return ['-hide_banner', '-y', '-ss', String(ini), '-to', String(fim), '-i', arq, '-filter_complex', vf, '-loop', '0', saida];
}

/** Recorta [ini, fim] (s) e devolve os bytes de um GIF. */
async function recortar(ff, arq, ini, fim, fps, larg) {
  if (!ff) return { ok: false, msg: 'Não achei o ffmpeg. Em Configurações dá para apontar onde ele está (bancada.ffmpeg).' };
  if (!EXT_VIDEO.test(String(arq)) || !fs.existsSync(arq)) return { ok: false, msg: 'Escolha um arquivo de vídeo.' };
  ini = Math.max(0, +ini || 0); fim = +fim || 0;
  if (!(fim > ini)) return { ok: false, msg: 'O fim tem que vir depois do começo.' };
  if (fim - ini > MAX_TRECHO) fim = ini + MAX_TRECHO;
  fps = [6, 8, 10, 12, 15, 24, 25, 30].includes(+fps) ? +fps : 12;
  larg = Math.max(160, Math.min(1280, Math.round(+larg || 640)));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eizou-video-')), saida = path.join(tmp, 'trecho.gif');
  try {
    const r = await _roda(ff, argsRecorte(arq, ini, fim, fps, larg, saida));
    if (r.code !== 0 || !fs.existsSync(saida)) return { ok: false, msg: 'O ffmpeg não conseguiu recortar. ' + String(r.err || '').split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 200) };
    const nome = path.basename(arq).replace(EXT_VIDEO, '') + ' ' + hms(ini) + '-' + hms(fim) + '.gif';
    return { ok: true, nome: nome.replace(/[<>:"/\\|?*]/g, '-'), bytes: fs.readFileSync(saida), ini, fim, fps };
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* esperado: já foi apagado */ } }
}

function hms(s) { s = Math.max(0, s); const m = Math.floor(s / 60), r = s - m * 60; return String(m).padStart(2, '0') + 'm' + r.toFixed(1).padStart(4, '0') + 's'; }

/** Lê os arquivos de "metadata=print:file=…": [{ t, v }] (tempo em s e o valor da chave). */
function lerMetadados(txt, chave) {
  const out = []; let t = null;
  for (const l of String(txt || '').split(/\r?\n/)) {
    const m = /pts_time:([\d.]+)/.exec(l); if (m) { t = +m[1]; continue; }
    const k = l.indexOf(chave + '='); if (k >= 0 && t != null) out.push({ t, v: +l.slice(k + chave.length + 1) });
  }
  return out;
}

/**
 * Junta cortes e movimento em cenas: cada trecho entre dois cortes vira uma cena com a média de movimento (sem os
 * instantes colados no corte, que sempre dão pico). Cenas de 0,7 s a 15 s; as com mais movimento primeiro.
 */
function montaCenas(cortes, mov, dur, max = 14) {
  const marcas = [0].concat(cortes.filter((t) => t > 0.3 && t < dur - 0.3).sort((a, b) => a - b), dur);
  const cenas = [];
  for (let i = 0; i + 1 < marcas.length; i++) {
    const a = marcas[i], b = marcas[i + 1], L = b - a; if (L < 0.7) continue;
    const dentro = mov.filter((x) => x.t > a + 0.25 && x.t < b - 0.15).map((x) => x.v);
    if (!dentro.length) continue;
    const media = dentro.reduce((s, v) => s + v, 0) / dentro.length;
    const ini = L > 15 ? a + (L - 15) / 2 : a, fim = L > 15 ? ini + 15 : b;
    cenas.push({ ini: +ini.toFixed(2), fim: +fim.toFixed(2), mov: +media.toFixed(3) });
  }
  return cenas.sort((x, y) => y.mov - x.mov).slice(0, max);
}

/** Acha as cenas com mais movimento de um vídeo inteiro (pode levar uns minutos num episódio). */
async function cenas(ff, arq, andar, guarda) {
  if (!ff) return { ok: false, msg: 'Não achei o ffmpeg. Em Configurações dá para apontar onde ele está (bancada.ffmpeg).' };
  if (!EXT_VIDEO.test(String(arq)) || !fs.existsSync(arq)) return { ok: false, msg: 'Escolha um arquivo de vídeo.' };
  const dur = await duracao(ff, arq); if (!dur) return { ok: false, msg: 'Não consegui ler esse vídeo.' };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eizou-cenas-'));
  const fc = path.join(tmp, 'cortes.txt').replace(/\\/g, '/').replace(/:/g, '\\:'), fm = path.join(tmp, 'mov.txt').replace(/\\/g, '/').replace(/:/g, '\\:');
  try {
    const filtro = "[0:v]fps=12,scale=160:-2,split[a][b];[a]select='gt(scene,0.32)',metadata=print:key=lavfi.scene_score:file='" + fc + "'[a2];" +
      "[b]fps=6,scale=64:-2,format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file='" + fm + "'[b2]";
    const r = await _roda(ff, ['-hide_banner', '-nostats', '-stats', '-an', '-sn', '-i', arq, '-filter_complex', filtro, '-map', '[a2]', '-f', 'null', '-', '-map', '[b2]', '-f', 'null', '-'], { dur, andar, guarda });
    if (r.code !== 0) return { ok: false, msg: r.code === null ? 'Parei.' : 'O ffmpeg não conseguiu analisar. ' + String(r.err || '').split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 200) };
    const cortes = lerMetadados(fs.readFileSync(path.join(tmp, 'cortes.txt'), 'utf8'), 'lavfi.scene_score').map((x) => x.t);
    const mov = lerMetadados(fs.readFileSync(path.join(tmp, 'mov.txt'), 'utf8'), 'lavfi.signalstats.YAVG');
    const L = montaCenas(cortes, mov, dur);
    for (const c of L) {   // miniatura do meio de cada cena
      const f = path.join(tmp, 'm.jpg');
      const rr = await _roda(ff, ['-hide_banner', '-y', '-ss', String((c.ini + c.fim) / 2), '-i', arq, '-frames:v', '1', '-vf', 'scale=240:-2', '-q:v', '5', f]);
      if (rr.code === 0 && fs.existsSync(f)) { c.mini = 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64'); fs.rmSync(f, { force: true }); }
    }
    return { ok: true, dur, cortes: cortes.length, cenas: L };
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* esperado: já foi apagado */ } }
}

/**
 * Separa o vídeo em quadros pequenos (6 por segundo, 160 px) para escolher o trecho olhando as imagens, já com os
 * cortes de cena e o movimento. Fica guardado em <cache>/<id do vídeo> (os 3 vídeos mais recentes), então abrir de novo é na hora.
 */
const FPS_Q = 6;
async function quadros(ff, arq, cache, andar, guarda) {
  if (!ff) return { ok: false, msg: 'Não achei o ffmpeg. Em Configurações dá para apontar onde ele está (bancada.ffmpeg).' };
  if (!EXT_VIDEO.test(String(arq)) || !fs.existsSync(arq)) return { ok: false, msg: 'Escolha um arquivo de vídeo.' };
  const st = fs.statSync(arq), id = require('crypto').createHash('sha1').update(path.resolve(arq) + '|' + st.size + '|' + Math.round(st.mtimeMs)).digest('hex').slice(0, 16);
  const dir = path.join(cache, id), info = path.join(dir, 'info.json');
  try { const j = JSON.parse(fs.readFileSync(info, 'utf8')); if (j && j.n) { fs.utimesSync(dir, new Date(), new Date()); return Object.assign({ ok: true, dir, deCache: true }, j); } } catch (e) { /* esperado: ainda não separado */ }
  const dur = await duracao(ff, arq); if (!dur) return { ok: false, msg: 'Não consegui ler esse vídeo.' };
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const esc = (f) => f.replace(/\\/g, '/').replace(/:/g, '\\:');
  const fc = esc(path.join(dir, 'cortes.txt')), fm = esc(path.join(dir, 'mov.txt'));
  const filtro = '[0:v]fps=' + FPS_Q + ',scale=160:-2,split=3[t][a][b];' +
    "[a]select='gt(scene,0.32)',metadata=print:key=lavfi.scene_score:file='" + fc + "'[a2];" +
    "[b]scale=64:-2,format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file='" + fm + "'[b2]";
  const r = await _roda(ff, ['-hide_banner', '-nostats', '-stats', '-an', '-sn', '-i', arq, '-filter_complex', filtro,
    '-map', '[t]', '-q:v', '6', path.join(dir, 'q%06d.jpg'), '-map', '[a2]', '-f', 'null', '-', '-map', '[b2]', '-f', 'null', '-'], { dur, andar, guarda });
  if (r.code !== 0) { fs.rmSync(dir, { recursive: true, force: true }); return { ok: false, msg: r.code === null ? 'Parei.' : 'O ffmpeg não conseguiu separar. ' + String(r.err || '').split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 200) }; }
  const n = fs.readdirSync(dir).filter((f) => /^q\d+\.jpg$/.test(f)).length;
  const cortes = lerMetadados(fs.readFileSync(path.join(dir, 'cortes.txt'), 'utf8'), 'lavfi.scene_score').map((x) => x.t);
  const mov = lerMetadados(fs.readFileSync(path.join(dir, 'mov.txt'), 'utf8'), 'lavfi.signalstats.YAVG');
  const j = { arq: path.resolve(arq), nome: path.basename(arq), dur, n, fps: FPS_Q, cenas: cenasDosQuadros(cortes, mov, n, FPS_Q) };
  const txt = JSON.stringify(j);   // cache que se refaz sozinho (não é dado do usuário): fora da camada dados.js
  fs.writeFileSync(info, txt);
  _podaCache(cache, 3);
  return Object.assign({ ok: true, dir }, j);
}
/** Cenas como faixas de quadros: [{ a, b, mov }] (índices 0..n-1, b incluso), na ordem do vídeo. */
function cenasDosQuadros(cortes, mov, n, fps) {
  const marcas = [0].concat(cortes.map((t) => Math.round(t * fps)).filter((k) => k > 0 && k < n).sort((x, y) => x - y), n);
  const out = [];
  for (let i = 0; i + 1 < marcas.length; i++) {
    const a = marcas[i], b = marcas[i + 1] - 1; if (b < a) continue;
    const m = mov.filter((x) => x.t * fps > a + 1 && x.t * fps <= b).map((x) => x.v);
    out.push({ a, b, mov: m.length ? +(m.reduce((s, v) => s + v, 0) / m.length).toFixed(2) : 0 });
  }
  return out;
}
function _podaCache(cache, max) {
  try {
    const L = fs.readdirSync(cache).map((d) => ({ d, t: fs.statSync(path.join(cache, d)).mtimeMs })).sort((x, y) => y.t - x.t);
    for (const x of L.slice(max)) fs.rmSync(path.join(cache, x.d), { recursive: true, force: true });
  } catch (e) { /* esperado: pasta de cache ainda não existe */ }
}

module.exports = { quadros, cenasDosQuadros, FPS_Q, recortar, cenas, duracao, montaCenas, lerMetadados, argsRecorte, hms, EXT_VIDEO, MAX_TRECHO };
