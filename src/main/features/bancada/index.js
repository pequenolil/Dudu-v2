'use strict';
const { avisa: _avisaErro } = require('../../utils/aviso-erro');
/**
 * @module bancada
 * @description Bancada (refeita em 27/12, a partir da Bancada Animação do amigo do Lucas): desenho quadro a quadro com
 * camadas, papel vegetal, GIF ref e exportar GIF/MP4. O mesmo código roda de dois jeitos:
 *   - dentro do Du-Du (windows.openBancada): conversa com a Galeria, o Mural e o diário;
 *   - sozinha (npm run bancada → src/bancada-app/main.js), sem o resto do Du-Du.
 * Aqui fica a parte do "programa": pasta dos projetos, abrir/salvar, exportar com o ffmpeg. A tela é renderer/bancada/.
 *
 * Projeto = uma pasta em Documentos\Bancada Du-Du\Projetos\<nome>\:
 *   projeto.json  { formato:'bancada-dudu', v:1, w, h, fps, fundo, camadas:[{id,nome,vis,opac}], quadros:[{id,dur}], celulas:{ 'q|c': 'celulas/q_c.png' } }
 *   celulas/*.png (uma imagem por quadro × camada; quadro vazio não tem arquivo)
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const NOME_PASTA = 'Bancada Du-Du';
let _raiz = null;
function raiz() {
  if (_raiz) return _raiz;
  let docs = '';
  try { docs = require('electron').app.getPath('documents'); } catch (e) { docs = path.join(os.homedir(), 'Documents'); /* esperado: fora do Electron (testes) */ }
  return path.join(docs, NOME_PASTA, 'Projetos');
}
const RUIM = /[<>:"/\\|?*\u0000-\u001f]/g;
const limpaNome = (n) => String(n || '').replace(RUIM, '').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80);
const okId = (s) => /^[a-z0-9_-]{1,40}$/i.test(String(s || ''));

function _escreveAtomico(f, txt) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, txt);
  try { if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak'); } catch (e) { _avisaErro('bancada:36', e); }
  fs.renameSync(tmp, f);
}

/** Projetos que existem (mais recentes primeiro). */
function lista() {
  const r = raiz();
  let nomes = [];
  try { nomes = fs.readdirSync(r, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (e) { return []; /* esperado: pasta ainda não criada */ }
  return nomes.map((n) => {
    const f = path.join(r, n, 'projeto.json');
    try { const st = fs.statSync(f); const p = JSON.parse(fs.readFileSync(f, 'utf8')); return { nome: n, quando: st.mtimeMs, quadros: (p.quadros || []).length, w: p.w, h: p.h, capa: _capa(n) }; } catch (e) { return null; }
  }).filter(Boolean).sort((a, b) => b.quando - a.quando);
}
function _capa(nome) { const f = path.join(raiz(), nome, 'capa.png'); return fs.existsSync(f) ? require('url').pathToFileURL(f).href + '?t=' + Math.round(fs.statSync(f).mtimeMs) : ''; }

/** Pasta do projeto: a da lista (Documentos\Bancada Du-Du\Projetos\<nome>) ou uma escolhida no "Salvar como…"/"Abrir de outra pasta…".
 *  Uma pasta de fora só vale se já é um projeto do Eizou ou se ainda está vazia (para não escrever no meio de outra coisa). */
function _ehProjeto(d) { try { return JSON.parse(fs.readFileSync(path.join(d, 'projeto.json'), 'utf8')).formato === 'bancada-dudu'; } catch (e) { return false; /* esperado: não é projeto */ } }
function _dir(nome, pasta) {
  if (typeof pasta === 'string' && pasta && path.isAbsolute(pasta)) {
    const p = path.resolve(pasta);
    if (_ehProjeto(p)) return p;
    try { if (!fs.existsSync(p) ? fs.existsSync(path.dirname(p)) : fs.readdirSync(p).length === 0) return p; } catch (e) { _avisaErro('bancada:59', e); }
  }
  return path.join(raiz(), limpaNome(nome));
}
/** Abre um projeto: o json e as células como bytes (PNG). */
function abrir(nome, pasta) {
  const dir = _dir(nome, pasta), n = limpaNome(nome) || path.basename(dir), f = path.join(dir, 'projeto.json');
  let p;
  try { p = JSON.parse(fs.readFileSync(f, 'utf8')); }
  catch (e) { try { p = JSON.parse(fs.readFileSync(f + '.bak', 'utf8')); } catch (e2) { return { ok: false, msg: 'Não consegui abrir o projeto “' + n + '”.' }; } }
  if (!p || p.formato !== 'bancada-dudu') return { ok: false, msg: 'Essa pasta não é um projeto do Eizou.' };
  const celulas = {};
  for (const [k, rel] of Object.entries(p.celulas || {})) {
    if (!/^celulas\/[\w-]+\.png$/.test(String(rel))) continue;
    try { celulas[k] = fs.readFileSync(path.join(dir, rel)); } catch (e) { _avisaErro('bancada:73', e); }
  }
  return { ok: true, nome: n, projeto: p, celulas, pasta: dir };
}

/* o que os módulos de extras/ guardam (câmera, guias, perspectiva…): só JSON simples e pequeno */
const _extras = (x) => { try { if (!x || typeof x !== 'object' || Array.isArray(x)) return {}; const s = JSON.stringify(x); return s.length < 50000 ? { extras: JSON.parse(s) } : {}; } catch (e) { return {}; /* esperado: algo que não vira JSON */ } };
const _limpaQuadros = (L) => (L || []).filter((q) => q && okId(q.id)).slice(0, 20000).map((q) => {
  const o = { id: q.id, dur: Math.max(1, Math.min(240, Math.round(+q.dur || 1))) };
  if (['chave', 'quebra', 'entre'].includes(q.tipo)) o.tipo = q.tipo;   // 28/12: tipo do quadro (animacao.js)
  if (q.tipo === 'entre' && isFinite(+q.esp)) o.esp = Math.max(0, Math.min(1, +q.esp));   // posição do intermediário
  return o;
});
/** Salva: o json e só as células que mudaram (bytes PNG; null = apagar). */
function salvar(nome, projeto, mudadas, capa, pasta) {
  const n = limpaNome(nome);
  if (!n) return { ok: false, msg: 'Dê um nome ao projeto.' };
  if (!projeto || !Array.isArray(projeto.quadros) || !Array.isArray(projeto.camadas)) return { ok: false, msg: 'Projeto inválido.' };
  const dir = _dir(n, pasta), cel = path.join(dir, 'celulas');
  try {
    fs.mkdirSync(cel, { recursive: true });
    const mapa = {};
    const vivas = new Set();
    const anims = Array.isArray(projeto.anims) && projeto.anims.length > 1 ? projeto.anims.filter((a) => a && okId(a.id) && Array.isArray(a.quadros)).slice(0, 200) : null;
    const todosQ = anims ? anims.reduce((t, a) => t.concat(a.id === projeto.animAtual ? projeto.quadros : a.quadros), []) : projeto.quadros;
    for (const q of todosQ) for (const c of projeto.camadas) { if (!q || !okId(q.id) || !okId(c.id)) continue; vivas.add(q.id + '|' + c.id); }
    for (const [k, bytes] of Object.entries(mudadas || {})) {
      if (!vivas.has(k)) continue;
      const arq = path.join(cel, k.replace('|', '_') + '.png');
      if (bytes == null) { try { fs.unlinkSync(arq); } catch (e) { /* esperado: já não existia */ } continue; }
      fs.writeFileSync(arq, Buffer.from(bytes));
    }
    for (const k of vivas) { const rel = 'celulas/' + k.replace('|', '_') + '.png'; if (fs.existsSync(path.join(dir, rel))) mapa[k] = rel; }
    const p = { formato: 'bancada-dudu', v: 1, w: +projeto.w || 1280, h: +projeto.h || 720, fps: +projeto.fps || 12, fundo: projeto.fundo || '#ffffff',
      camadas: projeto.camadas.filter((c) => okId(c.id)).map((c) => ({ id: c.id, nome: String(c.nome || '').slice(0, 60), vis: c.vis !== false, opac: Math.max(0, Math.min(1, +c.opac || 1)), ...(c.tinta === 'azul' || c.tinta === 'vermelho' ? { tinta: c.tinta } : {}), ...(c.segura ? { segura: true } : {}), ...(Array.isArray(c.paradas) && c.paradas.length ? { paradas: c.paradas.filter(okId).slice(0, 5000) } : {}) })),
      quadros: _limpaQuadros(projeto.quadros), celulas: mapa, salvo: Date.now(), ...(_extras(projeto.extras)),
      ...(anims ? { anims: anims.map((a) => ({ id: a.id, nome: String(a.nome || 'Animação').slice(0, 60), quadros: a.id === projeto.animAtual ? [] : _limpaQuadros(a.quadros) })), animAtual: okId(projeto.animAtual) ? projeto.animAtual : anims[0].id } : {}) };
    _escreveAtomico(path.join(dir, 'projeto.json'), JSON.stringify(p));
    if (capa) { try { fs.writeFileSync(path.join(dir, 'capa.png'), Buffer.from(capa)); } catch (e) { _avisaErro('bancada:111', e); } }
    try { fazerCopia(n, false, dir); } catch (e) { _avisaErro('bancada:112', e); }   // cópia de segurança (no máximo uma a cada 5 min)
    return { ok: true, nome: n, pasta: dir };
  } catch (e) { _avisaErro('bancada:114', e); return { ok: false, msg: 'Não consegui salvar: ' + String(e.message || e).slice(0, 120) }; }
}

/* ---- cópias de segurança (27/12, como no programa do amigo do Lucas): ao salvar, guarda uma cópia do projeto
 * inteiro em Documentos\Bancada Du-Du\Cópias\<projeto>\<data> (no máximo uma a cada 5 min, as 15 mais novas). ---- */
const COPIAS_MAX = 15, COPIAS_INTERVALO = 5 * 60000;
const _copiasDir = (n) => path.join(path.dirname(raiz()), 'Cópias', n);
const _carimbo = () => { const d = new Date(), z = (x) => String(x).padStart(2, '0'); return d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds()); };
const RE_COPIA = /^\d{8}-\d{6}$/;
function copias(nome) {
  const n = limpaNome(nome); if (!n) return [];
  let L = []; try { L = fs.readdirSync(_copiasDir(n)).filter((x) => RE_COPIA.test(x)); } catch (e) { return []; /* esperado: ainda sem cópias */ }
  return L.sort().reverse().map((s) => {
    let quadros = 0; try { quadros = (JSON.parse(fs.readFileSync(path.join(_copiasDir(n), s, 'projeto.json'), 'utf8')).quadros || []).length; } catch (e) { /* esperado: cópia incompleta */ }
    const f = path.join(_copiasDir(n), s, 'capa.png');
    return { id: s, quando: new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13), +s.slice(13, 15)).getTime(), quadros, capa: fs.existsSync(f) ? require('url').pathToFileURL(f).href : '' };
  });
}
function fazerCopia(nome, forca, pasta) {
  const n = limpaNome(nome), dir = pasta ? _dir(n, pasta) : path.join(raiz(), n);
  if (!n || !fs.existsSync(path.join(dir, 'projeto.json'))) return null;
  const L = copias(n);
  if (!forca && L[0] && Date.now() - L[0].quando < COPIAS_INTERVALO) return null;
  const id = _carimbo(), dest = path.join(_copiasDir(n), id);
  if (fs.existsSync(dest)) return null;   // já tem uma deste mesmo segundo
  fs.cpSync(dir, dest, { recursive: true, filter: (s) => !/\.(tmp|bak)$/.test(s) });
  for (const velha of copias(n).slice(COPIAS_MAX)) { try { fs.rmSync(path.join(_copiasDir(n), velha.id), { recursive: true, force: true }); } catch (e) { _avisaErro('bancada:140', e); } }
  return id;
}
function restaurarCopia(nome, id, pasta) {
  const n = limpaNome(nome); if (!n || !RE_COPIA.test(String(id || ''))) return { ok: false, msg: 'Cópia inválida.' };
  const src = path.join(_copiasDir(n), id), dir = _dir(n, pasta);
  if (!fs.existsSync(path.join(src, 'projeto.json'))) return { ok: false, msg: 'Não achei essa cópia.' };
  try { fazerCopia(n, true, dir); } catch (e) { _avisaErro('bancada:147', e); }   // o de agora também vira cópia (dá para voltar)
  try { fs.rmSync(path.join(dir, 'celulas'), { recursive: true, force: true }); } catch (e) { _avisaErro('bancada:148', e); }
  fs.cpSync(src, dir, { recursive: true });
  return abrir(n, dir);
}

/** Onde está o ffmpeg: config bancada.ffmpeg, o da Bancada do amigo, o do baixador de vídeos do Du-Du, ou o do PATH. */
function ffmpeg() {
  const cands = [];
  try { const c = require('../../config-store').get('bancada.ffmpeg', ''); if (c) cands.push(c); } catch (e) { /* esperado: sem config (testes) */ }
  if (process.resourcesPath) cands.push(path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe'));   // o que vai junto no Eizou sozinho (electron-builder-bancada.yml)
  cands.push('C:\\Animatrix\\ferramentas\\ffmpeg\\bin\\ffmpeg.exe', 'C:\\Animatrix\\ferramentas\\ffmpeg\\ffmpeg.exe', 'C:\\Animatrix\\ferramentas\\ffmpeg.exe');
  try { const q = require('../quadros-video'); if (q.ffmpegExe) cands.push(q.ffmpegExe()); } catch (e) { /* esperado: Bancada sozinha */ }
  for (const c of cands) { try { if (c && fs.existsSync(c)) return c; } catch (e) { /* esperado: caminho estranho */ } }
  return 'ffmpeg';
}
/** Os argumentos do ffmpeg para cada formato (testado sem rodar). */
function argsExport(formato, dirQuadros, fps, saida, w, h, opc) {
  const ent = ['-y', '-framerate', String(fps), '-i', path.join(dirQuadros, 'q%05d.png')];
  const transp = !!(opc && opc.transp);
  if (formato === 'gif') return ent.concat(['-vf', 'split[a][b];[a]palettegen=reserve_transparent=1' + (transp ? ':stats_mode=full' : '') + '[p];[b][p]paletteuse=dither=bayer:bayer_scale=3' + (transp ? ':alpha_threshold=128' : ''), '-loop', '0', saida]);
  if (formato === 'apng') return ent.concat(['-plays', '0', '-f', 'apng', saida]);
  if (formato === 'webm') return ent.concat(['-c:v', 'libvpx-vp9', '-pix_fmt', transp ? 'yuva420p' : 'yuv420p', '-b:v', '0', '-crf', '24', '-deadline', 'good', '-row-mt', '1', '-auto-alt-ref', '0', saida]);
  const W = Math.ceil((+w || 2) / 2) * 2, H = Math.ceil((+h || 2) / 2) * 2;
  return ent.concat(['-vf', 'pad=' + W + ':' + H + ':0:0:white', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'veryfast', saida]);
}
/** Exporta: quadros = [{ png: bytes, dur }] já compostos pela tela. */
function exportar(formato, quadros, fps, saida, w, h, opc) {
  return new Promise((ok) => {
    if (!Array.isArray(quadros) || !quadros.length) { ok({ ok: false, msg: 'Nada para exportar.' }); return; }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bancada-'));
    try {
      let i = 0;
      for (const q of quadros) { const b = Buffer.from(q.png); for (let k = 0; k < Math.max(1, +q.dur || 1); k++) fs.writeFileSync(path.join(tmp, 'q' + String(i++).padStart(5, '0') + '.png'), b); }
      if (formato === 'sheet') {   // folha de sprites: a tela já montou uma imagem só
        fs.copyFileSync(path.join(tmp, 'q00000.png'), saida); fs.rmSync(tmp, { recursive: true, force: true });
        ok({ ok: true, saida, msg: 'Folha salva: ' + path.basename(saida) }); return;
      }
      if (formato === 'png') {
        fs.mkdirSync(saida, { recursive: true });
        for (const f of fs.readdirSync(tmp)) fs.copyFileSync(path.join(tmp, f), path.join(saida, f));
        fs.rmSync(tmp, { recursive: true, force: true });
        ok({ ok: true, saida, msg: i + ' imagens salvas.' }); return;
      }
      const p = spawn(ffmpeg(), argsExport(formato, tmp, fps, saida, w, h, opc), { windowsHide: true });
      let err = '';
      p.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
      p.on('error', (e) => { fs.rmSync(tmp, { recursive: true, force: true }); ok({ ok: false, msg: 'Não achei o ffmpeg (' + e.message + '). Em Configurações dá para apontar onde ele está (bancada.ffmpeg).' }); });
      p.on('close', (c) => { fs.rmSync(tmp, { recursive: true, force: true }); ok(c === 0 ? { ok: true, saida, msg: 'Exportado: ' + path.basename(saida) } : { ok: false, msg: 'O ffmpeg não conseguiu exportar. ' + err.split('\n').filter(Boolean).slice(-1)[0] }); });
    } catch (e) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e2) { /* esperado: a pasta temporária já sumiu */ } _avisaErro('bancada:196', e); ok({ ok: false, msg: 'Não consegui exportar: ' + e.message }); }
  });
}

/** Guarda uma imagem (quadro atual) para mandar para outro programa (Mural); devolve o caminho. */
function guardaImagem(nome, bytes) {
  const dir = path.join(raiz(), limpaNome(nome) || '_soltas', 'exportados');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'quadro-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '.png');
  fs.writeFileSync(f, Buffer.from(bytes));
  return f;
}

/** Lê um arquivo de referência (GIF, vídeo, imagem) para a tela do GIF ref. */
function lerRef(f) {
  try { const st = fs.statSync(f); if (st.size > 400 * 1024 * 1024) return { ok: false, msg: 'Arquivo grande demais (máx. 400 MB).' }; return { ok: true, nome: path.basename(f), bytes: fs.readFileSync(f) }; }
  catch (e) { return { ok: false, msg: 'Não consegui ler o arquivo.' }; }
}

/* ---- IPC: o mesmo para o Du-Du e para a Bancada sozinha ---- */
let _dudu = false, _getWin = () => null;
function register(opc = {}) {
  const { ipcMain, dialog, BrowserWindow, shell } = require('electron');
  _dudu = !!opc.dudu; if (opc.getWin) _getWin = opc.getWin;
  const h = (c, fn) => { try { ipcMain.removeHandler(c); } catch (e) { /* esperado: ainda não registrado */ } ipcMain.handle(c, async (e, ...a) => { try { return await fn(e, ...a); } catch (er) { _avisaErro('bancada:' + c, er); return { ok: false, msg: 'Deu erro: ' + String(er.message || er).slice(0, 120) }; } }); };
  const janela = (e) => BrowserWindow.fromWebContents(e.sender);
  h('bancada:info', () => ({ dudu: _dudu, raiz: raiz(), ffmpeg: ffmpeg() }));
  h('bancada:lista', () => lista());
  h('bancada:abrir', (_e, nome, pasta) => abrir(nome, pasta));
  /* Salvar como… / Abrir de outra pasta… (janela do Windows) */
  h('bancada:escolherSalvar', async (e, nome) => { const r = await dialog.showSaveDialog(janela(e), { title: 'Salvar o projeto como…', defaultPath: path.join(_ultimaPasta() || raiz(), limpaNome(nome) || 'Minha animação'), buttonLabel: 'Salvar aqui', properties: ['createDirectory', 'showOverwriteConfirmation'] });
    if (r.canceled || !r.filePath) return null; const p = r.filePath.replace(/\.json$/i, ''); if (fs.existsSync(p) && !_ehProjeto(p) && fs.readdirSync(p).length) return { ok: false, msg: 'Essa pasta já tem outras coisas dentro. Escolha um nome novo.' }; return { ok: true, pasta: p, nome: limpaNome(path.basename(p)) }; });
  h('bancada:escolherAbrir', async (e) => { const r = await dialog.showOpenDialog(janela(e), { title: 'Abrir projeto do Eizou (a pasta ou o projeto.json)', defaultPath: _ultimaPasta() || raiz(), properties: ['openFile', 'openDirectory'], filters: [{ name: 'Projeto do Eizou', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return null; let p = r.filePaths[0]; if (/projeto\.json$/i.test(p)) p = path.dirname(p); if (!_ehProjeto(p)) return { ok: false, msg: 'Essa pasta não é um projeto do Eizou.' }; return abrir(path.basename(p), p); });
  h('bancada:salvar', (_e, nome, p, mud, capa, pasta) => { const r = salvar(nome, p, mud, capa, pasta); if (r.ok) _diario('salvou a animação “' + r.nome + '”'); return r; });
  h('bancada:copias', (_e, nome) => copias(nome));
  h('bancada:restaurarCopia', (_e, nome, id, pasta) => restaurarCopia(nome, id, pasta));
  h('bancada:pasta', (_e, nome) => shell.openPath(nome ? path.join(raiz(), limpaNome(nome)) : raiz()));
  h('bancada:exportar', async (e, formato, nome, quadros, fps, w, h2, opc) => {
    const ext = { gif: 'gif', mp4: 'mp4', webm: 'webm', apng: 'png', sheet: 'png' }[formato];
    let saida;
    const ult = _ultimaPasta();   // lembra a última pasta onde exportou
    if (formato === 'png') { const r = await dialog.showOpenDialog(janela(e), { title: 'Pasta para as imagens', defaultPath: ult || undefined, properties: ['openDirectory', 'createDirectory'] }); if (r.canceled || !r.filePaths[0]) return { ok: false }; saida = path.join(r.filePaths[0], limpaNome(nome) || 'animacao'); }
    else { if (!ext) return { ok: false, msg: 'Formato desconhecido.' }; const r = await dialog.showSaveDialog(janela(e), { title: 'Exportar animação', defaultPath: path.join(ult || require('electron').app.getPath('videos'), (limpaNome(nome) || 'animacao') + (formato === 'sheet' ? '-folha' : '') + '.' + ext), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] }); if (r.canceled || !r.filePath) return { ok: false }; saida = r.filePath; }
    _guardaPasta(path.dirname(saida));
    const r = await exportar(formato, quadros, fps, saida, w, h2, { transp: !!(opc && opc.transp) });
    if (r.ok) { _diario('exportou a animação “' + (limpaNome(nome) || 'sem nome') + '” (' + formato.toUpperCase() + ')'); try { shell.showItemInFolder(saida); } catch (er) { /* esperado: arquivo já foi movido */ } }
    return r;
  });
  /* GIF ref › Internet: procurar GIFs e imagens (busca-web) e guardar em Documentos\\…\\GIFs da internet */
  const web = () => require('../busca-web');
  const pastaWeb = () => path.join(path.dirname(raiz()), 'GIFs da internet');
  h('bancada:webFontes', () => web().FONTES);
  h('bancada:webBuscar', async (_e, fonte, texto, pagina) => { const r = await web().buscar(String(fonte || ''), String(texto || '').slice(0, 120), +pagina || 1); if (r.ok) await web().comMinis(r.itens); return r; });
  h('bancada:webAbrir', async (_e, item) => {
    if (!item || typeof item !== 'object' || !/^https:\/\//.test(String(item.url || ''))) return { ok: false, msg: 'Endereço inválido.' };
    const b = await web().baixar({ id: String(item.id || ''), titulo: String(item.titulo || ''), url: String(item.url), fonte: String(item.fonte || '') }, pastaWeb());
    if (!b.ok) return b;
    const r = lerRef(b.arquivo); return Object.assign(r, { arquivo: b.arquivo });
  });
  /* prévia ao passar o mouse: baixa o vídeo/GIF para uma pasta temporária (até 40 MB) e devolve o file:// */
  h('bancada:webPrevia', async (_e, item) => {
    if (!item || !/^https:\/\//.test(String(item.url || ''))) return { ok: false };
    const dir = path.join(os.tmpdir(), 'eizou-previa');
    const b = await web().baixar({ id: String(item.id || ''), titulo: 'previa', url: String(item.url), fonte: String(item.fonte || '') }, dir, { maxMB: 40 });
    if (!b.ok) return b;
    try { const L = fs.readdirSync(dir).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, z) => z.t - a.t); for (const x of L.slice(60)) fs.unlinkSync(path.join(dir, x.f)); } catch (e) { /* esperado: limpeza da pasta temporária */ }
    return { ok: true, url: require('url').pathToFileURL(b.arquivo).href, tipo: item.tipo };
  });
  h('bancada:webPasta', () => { fs.mkdirSync(pastaWeb(), { recursive: true }); return shell.openPath(pastaWeb()); });
  /* vídeo → GIF: escolher o episódio, recortar um trecho, achar as cenas com mais movimento */
  const vid = () => require('./video');
  let _cenasProc = null;
  h('bancada:videoEscolher', async (e) => { const r = await dialog.showOpenDialog(janela(e), { title: 'Escolher vídeo (episódio, clipe…)', defaultPath: config_get('bancada.ultimoVideo') || undefined, properties: ['openFile'], filters: [{ name: 'Vídeo', extensions: ['mp4', 'mkv', 'webm', 'avi', 'mov', 'm4v', 'wmv', 'flv', 'ts'] }] });
    if (r.canceled || !r.filePaths[0]) return null; const f = r.filePaths[0]; config_set('bancada.ultimoVideo', path.dirname(f));
    return { caminho: f, nome: path.basename(f), url: require('url').pathToFileURL(f).href, dur: await vid().duracao(ffmpeg(), f) }; });
  h('bancada:abrirLivro', (_e, serie, pagina) => { if (!_dudu) return { ok: false }; try { require('../../windows').openLeitor(String(serie || ''), null, +pagina || 0); return { ok: true }; } catch (e) { _avisaErro('bancada:272', e); return { ok: false }; } });   // 28/12: dicas do Eizou
  h('bancada:leitorFlutuante', () => { if (!_dudu) return { ok: false }; try { require('../../windows').openLeitorFlutuante(); return { ok: true }; } catch (e) { _avisaErro('bancada:273', e); return { ok: false }; } });
  h('bancada:abrirQuadros', () => { if (!_dudu) return { ok: false }; try { require('../../windows').openQuadros(); return { ok: true }; } catch (e) { _avisaErro('bancada:274', e); return { ok: false }; } });
  /* gravar um pedaço da tela → GIF → volta para esta janela como GIF ref (features/gravar-tela) */
  /* Rastrear o corpo (28/12, bancada/pose.js): um quadro PNG → 17 pontos; o download do modelo avisa a janela */
  h('bancada:pose', (e, bytes, caixa) => require('./pose').quadro(Buffer.from(bytes || []), caixa, (pct) => { try { if (!e.sender.isDestroyed()) e.sender.send('bancada:poseBaixando', pct); } catch (err) { /* esperado: janela fechando */ } }));
  h('bancada:gravarTela', (e, o) => require('../gravar-tela').gravar({ segundos: o && o.segundos, fps: o && o.fps, esconder: janela(e), abrir: (arq) => { const w = janela(e); if (w && !w.isDestroyed()) w.webContents.send('bancada:ref', [arq]); } }));
  h('bancada:recortar', (_e, arq, ini, fim, fps, larg) => vid().recortar(ffmpeg(), String(arq || ''), ini, fim, fps, larg));
  h('bancada:cenas', async (e, arq) => {
    if (_cenasProc) return { ok: false, msg: 'Já estou procurando cenas em outro vídeo.' };
    const wc = e.sender, andar = (p) => { try { if (!wc.isDestroyed()) wc.send('bancada:cenasAndar', p); } catch (er) { /* esperado: janela fechou */ } };
    try { return await vid().cenas(ffmpeg(), String(arq || ''), andar, (p) => { _cenasProc = p; }); } finally { _cenasProc = null; }
  });
  h('bancada:cenasParar', () => { try { if (_cenasProc) _cenasProc.kill(); } catch (e) { _avisaErro('bancada:285', e); } return true; });
  h('bancada:escolherRef', async (e) => { const r = await dialog.showOpenDialog(janela(e), { title: 'Referência (GIF, vídeo ou imagens)', properties: ['openFile', 'multiSelections'], filters: [{ name: 'GIF, vídeo e imagens', extensions: ['gif', 'mp4', 'webm', 'mov', 'mkv', 'png', 'jpg', 'jpeg', 'webp'] }] }); if (r.canceled) return []; return r.filePaths.slice(0, 200).map(lerRef).filter((x) => x.ok); });
  h('bancada:lerRef', (_e, arqs) => (Array.isArray(arqs) ? arqs : [arqs]).slice(0, 200).map((f) => lerRef(String(f))).filter((x) => x.ok));
  /* pincéis do Clip Studio (.sut): procurar sozinho, escolher arquivo, importar, listar e apagar */
  const csp = () => require('./csp');
  h('bancada:cspProcurar', () => csp().procurar());
  h('bancada:cspEscolher', async (e) => { const r = await dialog.showOpenDialog(janela(e), { title: 'Pincéis do Clip Studio (.sut)', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Sub-ferramenta do Clip Studio', extensions: ['sut'] }] }); return r.canceled ? [] : r.filePaths; });
  h('bancada:cspImportar', (_e, caminhos) => csp().importar(caminhos));
  h('bancada:pinceis', () => csp().importados());
  h('bancada:pincelApagar', (_e, id) => csp().apagar(String(id || '')));
  h('bancada:mandarNebulosa', (_e, nome, bytes) => {
    if (!_dudu) return { ok: false, msg: 'Só dentro do Du-Du.' };
    const f = guardaImagem(nome, bytes);
    return require('../ponte').mandar('nebulosa:aberto', { tipo: 'imagem', src: require('url').pathToFileURL(f).href, nome: path.basename(f), origem: 'bancada' });
  });
}
function config_get(k) { try { return require('../../config-store').get(k, ''); } catch (e) { return ''; /* esperado: sem config (testes) */ } }
function config_set(k, v) { try { require('../../config-store').set(k, v); } catch (e) { _avisaErro('bancada:302', e); } }
function _ultimaPasta() {
  try { const p = require('../../config-store').get('bancada.ultimaPasta', ''); return p && fs.existsSync(p) ? p : ''; } catch (e) { return ''; /* esperado: sem config (testes) */ }
}
function _guardaPasta(p) { try { require('../../config-store').set('bancada.ultimaPasta', p); } catch (e) { _avisaErro('bancada:306', e); } }
function _diario(t) { if (!_dudu) return; try { require('../diary').autoLog('animacao', t); } catch (e) { /* esperado: diário desligado */ } }
/** Do Du-Du para a Bancada aberta: estas imagens vão para o GIF ref. */
function mandarRef(arqs) { const w = _getWin(); if (!w || w.isDestroyed()) return false; w.webContents.send('bancada:ref', (Array.isArray(arqs) ? arqs : [arqs]).map(String)); return true; }

module.exports = { copias, fazerCopia, restaurarCopia, raiz, lista, abrir, salvar, ffmpeg, argsExport, exportar, guardaImagem, lerRef, register, mandarRef, limpaNome, _teste: { raiz: (r) => { _raiz = r; } } };
