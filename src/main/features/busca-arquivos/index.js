'use strict';
/**
 * @module features/busca-arquivos
 * @description "acha teste.mp4", "cadê o psd do personagem", "aquele vídeo do Rocket da semana passada": acha arquivos
 * em TODOS os discos em milésimos de segundo, sem a busca lenta do Windows.
 *
 *  - O índice de nomes mora num processo separado de prioridade baixa (indice-worker.js); a barra nunca trava.
 *  - Primeira varredura: alguns minutos, em segundo plano, começa ~1 min depois de abrir o Du-Du e pausa em jogo.
 *    Depois fica salva em <userData>/busca-arquivos/indice.bin e os avisos do Windows mantêm a lista em dia.
 *  - Com o Everything (voidtools) e o es.exe dele, pergunta direto para ele (já tem o disco todo).
 *  - A frase é entendida aqui mesmo (tipo, data, palavras, sem acento, erro de digitação, palavras parecidas em
 *    português/inglês). Nenhum nome de arquivo sai do PC.
 *  - Achou pouco com Enter: a IA grátis da Groq (se tiver chave) reescreve o PEDIDO (só a frase digitada) em palavras
 *    que costumam estar no nome do arquivo, e busca de novo. Guardado por frase; erro/limite → pausa e segue sem ela.
 *  - Imagens da Galeria entram pelas tags ("menina cabelo rosa" acha a imagem marcada assim).
 *  - Aprende com o que você abre: o que você abre mais (e mais recente) sobe na lista (abertos.json).
 * Config: arquivos.busca (padrão ligado), arquivos.ia (padrão ligado), arquivos.aprender (padrão ligado), arquivos.ignorar, arquivos.esExe.
 */
const { app, ipcMain, shell, clipboard, utilityProcess } = require('electron');
const fs = require('fs');
const { avisa: _avisaErro } = require('../../utils/aviso-erro');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const config = require('../../config-store');
const N = require('./nucleo');

let _filho = null, _quedas = 0, _seq = 0, _jogoT = null, _ligado = false;
const _pend = new Map();
let _est = { fase: 'parado', pastas: 0, arquivos: 0, quando: 0 };
const _mostrados = new Set();   // só abre caminhos que a própria busca mostrou

const ligado = () => config.get('arquivos.busca', true) !== false;
function discos() {
  const out = [];
  for (const l of 'CDEFGHIJKLMNOPQRSTUVWXYZ') { const r = l + ':\\'; try { if (fs.statSync(r).isDirectory()) out.push(r); } catch (_) {} }
  return out;
}
const _arquivo = () => path.join(app.getPath('userData'), 'busca-arquivos', 'indice.bin');

function _inicia() {
  if (_filho || !ligado()) return;
  try {
    _filho = utilityProcess.fork(path.join(__dirname, 'indice-worker.js'), [], { serviceName: 'Du-Du busca de arquivos', stdio: 'ignore' });
  } catch (e) { console.error('[arquivos] não abri o processo do índice:', e && e.message); _filho = null; return; }
  try { if (_filho.pid) os.setPriority(_filho.pid, os.constants.priority.PRIORITY_LOW); } catch (_) {}
  _filho.on('message', (m) => {
    if (!m) return;
    if (m.tipo === 'estado') {
      const antes = _est.fase;
      _est = m;
      if (m.fase === 'pronto' && antes !== 'pronto') console.log('[arquivos] índice pronto: ' + m.arquivos + ' arquivos em ' + m.pastas + ' pastas');
    } else if (m.tipo === 'resultado' && _pend.has(m.id)) {
      if (m.cheio) _logCheio(m.cheio);
      const f = _pend.get(m.id); _pend.delete(m.id); f(m);
    }
  });
  _filho.on('exit', (code) => {
    _filho = null;
    for (const f of _pend.values()) f({ itens: [], erro: 'o processo da busca fechou' });
    _pend.clear();
    if (_ligado && ++_quedas <= 3) { console.warn('[arquivos] processo do índice fechou (' + code + '); abrindo de novo'); setTimeout(_inicia, 5000); }
  });
  _filho.postMessage({ tipo: 'iniciar', arquivo: _arquivo(), raizes: discos(), ignorar: config.get('arquivos.ignorar', []) || [] });
  /* jogo aberto: a varredura espera (o disco fica para o jogo) */
  clearInterval(_jogoT);
  let ultimo = null, ultimoDocs = null;
  _jogoT = setInterval(() => {
    let j = false; try { j = require('../../game/game-overlay').isGameMode(); } catch (_) {}
    if (!j) { try { j = require('../hardware').economizando(); } catch (_) {} }   // passou do teto de RAM / na bateria: espera também
    if (j !== ultimo && _filho) { ultimo = j; _filho.postMessage({ tipo: 'pausa', on: j }); }
    /* ler o texto dos documentos é pesado e roda no PC: só com o PC parado (a varredura e a busca não esperam) */
    let d = false; try { d = require('../hardware').esperarParado(); } catch (_) {}
    if (d !== ultimoDocs && _filho) { ultimoDocs = d; _filho.postMessage({ tipo: 'pausaDocs', on: d }); }
  }, 5000);
  if (_jogoT.unref) _jogoT.unref();
}

/* ---------- Everything (se tiver) ---------- */
let _es = undefined;
function _esExe() {
  if (_es !== undefined) return _es;
  const l = [config.get('arquivos.esExe', ''), 'C:\\Program Files\\Everything\\es.exe', 'C:\\Program Files (x86)\\Everything\\es.exe', 'C:\\Program Files\\Everything 1.5a\\es.exe'].filter(Boolean);
  _es = l.find((p) => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } }) || null;
  return _es;
}
function _viaEverything(q, lim) {
  const es = _esExe();
  if (!es) return Promise.resolve(null);
  const args = ['-n', String(lim * 3), '-sort', 'date-modified-descending'];
  for (const p of q.palavras) args.push(p);
  const exts = q.tipo && q.tipo !== 'pasta' ? (q.tipo.startsWith('.') ? [q.tipo.slice(1)] : N.TIPOS[q.tipo] || []) : null;
  if (exts && exts.length) args.push('ext:' + exts.join(';'));
  if (q.tipo === 'pasta') args.push('folder:');
  if (!q.palavras.length && !exts) return Promise.resolve(null);
  return new Promise((res) => {
    execFile(es, args, { timeout: 4000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {
      if (err) { res(null); return; }   // Everything fechado: usa o índice próprio
      const linhas = String(out || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const itens = [];
      for (const c of linhas) {
        let st = null; try { st = fs.statSync(c); } catch (_) { continue; }
        if (q.desde && st.mtimeMs < q.desde) continue;
        if (q.ate && st.mtimeMs >= q.ate) continue;
        itens.push({ caminho: c, nome: path.basename(c), pasta: path.dirname(c), quando: st.mtimeMs, tamanho: st.isFile() ? st.size : 0, ehPasta: st.isDirectory(), pontos: /^c:/i.test(c) ? 1 : 0 });
      }
      res(N.tiraCopias(itens).slice(0, lim));
    });
  });
}

/** texto livre → { ok, itens, q, estado, via } */
async function buscar(texto, lim, o) {
  o = o || {};
  lim = Math.max(1, Math.min(60, lim || 20));
  const q = o.q || N.interpreta(texto);
  if (!q.palavras.length && !q.tipo) return { ok: false, itens: [], q, msg: 'Diga o nome (ou parte) do arquivo.' };
  _rastro('busca de arquivos: "' + String(texto).slice(0, 60) + '"');
  const ev = await _viaEverything(q, lim);
  let itens = ev, via = 'everything';
  if (!ev) {
    via = 'indice';
    if (!_filho) _inicia();
    if (!_filho) return { ok: false, itens: [], q, msg: 'A busca de arquivos está desligada.' };
    const id = ++_seq;
    const r = await new Promise((resolve) => {
      _pend.set(id, resolve);
      _filho.postMessage({ tipo: 'buscar', id, q, lim, espiar: !!o.espiar, ms: o.ms || 600 });
      setTimeout(() => { if (_pend.has(id)) { _pend.delete(id); resolve({ itens: [], erro: 'demorou demais' }); } }, 20000);
    });
    itens = r.itens || [];
    if (r.espiados) console.log('[arquivos] espiei o texto de ' + r.espiados + ' arquivo(s) para "' + String(texto).slice(0, 50) + '"');
  }
  /* imagens da Galeria pelas tags (quando o pedido é de imagem ou o nome achou pouco) */
  if ((o.galeria !== false && !q.tipo && itens.length < 4) || (o.galeria !== 'nao' && q.tipo === 'imagem')) {   // digitando: só se pediu imagem
    const ja = new Set(itens.map((x) => String(x.caminho).toLowerCase()));
    for (const g of await _daGaleria(q, q.tipo === 'imagem' ? 6 : 4)) if (!ja.has(g.caminho.toLowerCase()) && itens.length < lim + 4) itens.push(g);
  }
  /* marcas da IA: programas pelo que fazem ("gravar tela" → OBS) e pastas pelo conteúdo ("refs de armadura") */
  if (o.marcas !== false && (q.palavras || []).length) {
    const mk = await _marcas(q, itens, !!o.sentido);
    if (mk.programas.length) itens = mk.programas.concat(itens);
    for (const p of mk.pastas) itens.push(p);
    /* os arquivos HERDAM as tags da pasta: "refs de armadura" traz a pasta e também os arquivos de dentro, mesmo que
     * se chamem IMG_2231.jpg (os mais novos, das 2 pastas que mais bateram; sem pastas de dentro) */
    if (!o.semHerdar) {
      const ja = new Set(itens.map((x) => String(x.caminho).toLowerCase()));
      for (const p of mk.pastas.slice(0, 2)) {
        for (const f of await _deDentro(p.caminho, q, 4)) {
          if (ja.has(f.caminho.toLowerCase())) continue;
          ja.add(f.caminho.toLowerCase());
          f.desc = 'na pasta ' + path.basename(p.caminho) + ' · ' + (p.desc || '').slice(0, 60);
          f.pelaPasta = true;
          itens.push(f);
        }
      }
    }
  }
  itens = N.tiraCopias(itens);   // a mesma imagem na Galeria e na busca, ou noutro disco: uma só (a do C:)
  itens = _ordenaPorUso(itens);   // o que você abre mais sobe
  for (const it of itens) _mostrados.add(String(it.caminho).toLowerCase());
  if (_mostrados.size > 3000) { const l = [..._mostrados].slice(-1500); _mostrados.clear(); l.forEach((x) => _mostrados.add(x)); }
  _rastro();
  return { ok: true, itens, q, via, estado: { fase: _est.fase, arquivos: _est.arquivos, pastas: _est.pastas } };
}

/* ---------- marcas da IA (marcador.js) → itens da lista ---------- */
const _progPorK = new Map();   // 'programa:<chave>' → app do game-launcher (para abrir e para o ícone)
async function _marcas(q, ja, sentido) {
  let M; try { M = require('./marcador'); } catch (_) { return { programas: [], pastas: [] }; }
  const r = M.procura(q.palavras, 6);
  /* pelo sentido (ML local): junta o que as palavras exatas não pegaram ("gravação de tela" → OBS) */
  if (sentido) {
    try {
      const s = await M.procuraSentido(q.palavras.join(' '), 4);
      const jaP = new Set(r.programas.map((x) => x.k)), jaD = new Set(r.pastas.map((x) => String(x.caminho).toLowerCase()));
      for (const x of s.programas) if (!jaP.has(x.k)) r.programas.push(x);
      for (const x of s.pastas) if (!jaD.has(String(x.caminho).toLowerCase())) r.pastas.push(x);
    } catch (_) {}
  }
  const tem = new Set((ja || []).map((x) => String(x.caminho).toLowerCase()));
  const programas = [], pastas = [];
  if (!q.tipo || q.tipo === 'programa') {
    let apps = null;
    for (const p of r.programas.slice(0, 4)) {
      if (!apps) { try { apps = require('./marcador')._programas(); } catch (_) { apps = new Map(); } }
      const a = apps.get(p.k);
      if (!a) continue;   // desinstalado
      const c = 'programa:' + p.k;
      _progPorK.set(c, a);
      programas.push({ caminho: c, nome: a.nome, pasta: '', quando: 0, tamanho: 0, ehPrograma: true, desc: p.d || p.t.slice(0, 4).join(', '), pontos: 50 });
    }
  }
  if (!q.tipo || q.tipo === 'pasta') {
    for (const p of r.pastas.slice(0, 4)) {
      let c = p.caminho;
      try { c = fs.realpathSync.native(c); } catch (_) { continue; }   // pasta que sumiu
      if (tem.has(c.toLowerCase())) continue;
      pastas.push({ caminho: c, nome: path.basename(c), pasta: path.dirname(c), quando: 0, tamanho: 0, ehPasta: true, desc: p.d || p.t.slice(0, 5).join(', '), porMarca: true });
    }
  }
  return { programas, pastas };
}
/* arquivos de dentro de uma pasta (os mais novos; respeita o tipo e a data pedidos) */
async function _deDentro(pasta, q, n) {
  let ents = [];
  try { ents = await fs.promises.readdir(pasta, { withFileTypes: true }); } catch (_) { return []; }
  const exts = q.tipo && q.tipo !== 'pasta' ? (q.tipo.startsWith('.') ? [q.tipo.slice(1)] : N.TIPOS[q.tipo] || []) : null;
  const l = [];
  for (const e of ents.slice(0, 400)) {
    if (!e.isFile() || /^(desktop\.ini|thumbs\.db)$/i.test(e.name) || e.name.startsWith('~$')) continue;
    if (exts && !exts.includes(e.name.slice(e.name.lastIndexOf('.') + 1).toLowerCase())) continue;
    const c = path.join(pasta, e.name);
    let st; try { st = await fs.promises.stat(c); } catch (_) { continue; }
    if (q.desde && st.mtimeMs < q.desde) continue;
    if (q.ate && st.mtimeMs >= q.ate) continue;
    l.push({ caminho: c, nome: e.name, pasta, quando: st.mtimeMs, tamanho: st.size, ehPasta: false });
  }
  l.sort((a, b) => b.quando - a.quando);
  return l.slice(0, n);
}

/** lista de pastas pessoais com contexto, do processo da busca (para o marcador) */
async function _pastasParaMarcar() {
  if (!_filho) _inicia();
  /* logo depois de abrir o Du-Du a lista ainda está carregando: espera ela ficar pronta (até 5 min) em vez de desistir */
  for (let i = 0; i < 300 && _filho && _est.fase !== 'pronto'; i++) await new Promise((r) => setTimeout(r, 1000));
  if (!_filho || _est.fase !== 'pronto') return [];
  const id = ++_seq;
  const r = await new Promise((resolve) => {
    _pend.set(id, resolve);
    _filho.postMessage({ tipo: 'pastasParaMarcar', id, max: 15000 });
    setTimeout(() => { if (_pend.has(id)) { _pend.delete(id); resolve({}); } }, 60000);
  });
  return r.pastas || [];
}
function marcar(oque, limite) { return require('./marcador').iniciar({ oque, limite, pastas: _pastasParaMarcar }); }
function pararMarcacao() { return require('./marcador').parar(); }

/* ---------- Galeria: imagens pelas tags/descrição que a IA marcou ---------- */
async function _daGaleria(q, n) {
  if (!(q.palavras || []).length || config.get('arquivos.galeria', true) === false) return [];
  let gal; try { gal = require('../galeria'); } catch (_) { return []; }
  const out = [];
  try {
    const r = await gal.buscar({ texto: q.palavras.join(' '), soTexto: true, limite: n * 3, ordem: 'relevancia' });   // só as tags/palavras: na hora
    for (const it of ((r && r.itens) || [])) {
      const c = gal.arquivo(it.id);
      if (!c) continue;
      let st = null; try { st = fs.statSync(c); } catch (_) { continue; }
      if (q.desde && st.mtimeMs < q.desde) continue;
      if (q.ate && st.mtimeMs >= q.ate) continue;
      out.push({ caminho: c, nome: path.basename(c), pasta: path.dirname(c), quando: st.mtimeMs, tamanho: st.size, ehPasta: false, galeria: true, tags: (it.tags || []).slice(0, 5) });
      if (out.length >= n) break;
    }
  } catch (e) { console.warn('[arquivos] galeria:', e && e.message); }
  return out;
}

/* ---------- IA grátis entendendo o pedido (só quando a busca normal achou pouco) ---------- */
const _iaCache = new Map();
let _iaPausa = 0;
const TIPOS_IA = ['video', 'imagem', 'audio', 'pdf', 'psd', 'clip', 'kra', 'documento', 'planilha', 'apresentacao', 'compactado', 'programa', 'modelo3d', 'fonte', 'pasta'];
function iaLigada() {
  if (config.get('arquivos.ia', true) === false || Date.now() < _iaPausa) return false;
  try { return require('../../ai/livre-client').tem('groq'); } catch (_) { return false; }
}
async function entendeIA(texto) {
  const k = String(texto || '').toLowerCase().trim().slice(0, 200);
  if (_iaCache.has(k)) return _iaCache.get(k);
  const sys = 'Você ajuda a achar arquivos num PC pelo NOME do arquivo. O pedido vem em português. Responda só JSON: ' +
    '{"termos": ["..."], "tipo": "", "periodo": ""}. termos: até 6 alternativas curtas (1 ou 2 palavras cada, sem acento, ' +
    'minúsculas) que provavelmente aparecem no nome do arquivo ou da pasta, em português e em inglês, incluindo abreviações comuns ' +
    '(ex.: "aquele pdf do banco" → ["extrato","banco","statement","fatura"]). Não repita palavras genéricas como arquivo, coisa, aquele. ' +
    'tipo: um de ' + TIPOS_IA.join(', ') + ' ou "". periodo: um de hoje, ontem, essa semana, semana passada, esse mes, mes passado, esse ano ou "".';
  let r = null;
  try {
    r = await require('../../ai/livre-client').callJson('groq', sys, k, { timeout: 8000, maxTokens: 150 });
  } catch (e) {
    const m = String((e && e.message) || e);
    _iaPausa = Date.now() + (/429|limite/.test(m) ? 10 * 60000 : /chave/.test(m) ? 60 * 60000 : 2 * 60000);
    console.warn('[arquivos] IA não ajudou agora:', m.slice(0, 120));
    return null;
  }
  const termos = Array.isArray(r && r.termos) ? r.termos.map((x) => String(x).toLowerCase().trim()).filter((x) => x && x.length <= 30).slice(0, 6) : [];
  const out = { termos, tipo: TIPOS_IA.includes(r && r.tipo) ? r.tipo : '', periodo: String((r && r.periodo) || '') };
  _iaCache.set(k, out);
  if (_iaCache.size > 300) _iaCache.delete(_iaCache.keys().next().value);
  return out;
}
/** busca de novo com os termos da IA; junta sem repetir */
async function _buscaComIA(texto, qOrig, lim) {
  const e = await entendeIA(texto);
  if (!e || !e.termos.length) return [];
  const per = e.periodo ? N.interpreta(e.periodo) : {};
  const base = { tipo: qOrig.tipo || e.tipo, desde: qOrig.desde || per.desde || 0, ate: qOrig.ate || per.ate || 0 };
  const vistos = new Set(), out = [];
  for (const t of e.termos.slice(0, 5)) {
    const q = Object.assign({}, base, { palavras: N.interpreta(t).palavras });
    if (!q.palavras.length) continue;
    const r = await buscar('', lim, { q, galeria: 'nao' });
    for (const it of r.itens || []) { const c = String(it.caminho).toLowerCase(); if (!vistos.has(c)) { vistos.add(c); out.push(it); } }
    if (out.length >= lim) break;
  }
  return out.slice(0, lim);
}

/* ---------- aprende com o que você abre: o que você abre mais (e há menos tempo) sobe na lista ----------
 * abertos.json = { caminho em minúsculas: { n: vezes, u: última vez } }; até 2.000 (sobram os 1.500 mais usados).
 * Peso = log2(1 + vezes) × metade a cada 30 dias sem abrir; cada ponto de peso sobe o item ~3 posições. */
const _abertosArq = () => path.join(app.getPath('userData'), 'busca-arquivos', 'abertos.json');
const MEIA_VIDA = 30 * 86400000;
let _abertos = null, _abertosT = null;
function _abertosCarrega() {
  if (_abertos) return _abertos;
  try { _abertos = JSON.parse(fs.readFileSync(_abertosArq(), 'utf8')) || {}; } catch (_) { _abertos = {}; }
  return _abertos;
}
function _peso(v, agora) { return v && v.n ? Math.log2(1 + v.n) * Math.pow(0.5, Math.max(0, (agora || Date.now()) - (v.u || 0)) / MEIA_VIDA) : 0; }
function _abertosSalva() {
  try { const a = _abertosArq(); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a + '.tmp', JSON.stringify(_abertos)); fs.renameSync(a + '.tmp', a); } catch (_) {}
}
function lembraAberto(caminho) {
  if (config.get('arquivos.aprender', true) === false || !caminho) return;
  const A = _abertosCarrega(), k = String(caminho).toLowerCase(), agora = Date.now();
  const v = A[k] || { n: 0, u: 0 };
  v.n = Math.min(999, v.n + 1); v.u = agora; A[k] = v;
  const ks = Object.keys(A);
  if (ks.length > 2000) { ks.sort((x, y) => _peso(A[x], agora) - _peso(A[y], agora)); for (const x of ks.slice(0, ks.length - 1500)) delete A[x]; }
  clearTimeout(_abertosT); _abertosT = setTimeout(_abertosSalva, 2000);
  if (_abertosT.unref) _abertosT.unref();
}
function _ordenaPorUso(itens) {
  if (config.get('arquivos.aprender', true) === false || !itens.length) return itens;
  const A = _abertosCarrega(), agora = Date.now();
  if (!Object.keys(A).length) return itens;
  return itens.map((x, i) => ({ x, k: i - 3 * _peso(A[String(x.caminho).toLowerCase()], agora) })).sort((a, b) => a.k - b.k).map((o) => o.x);
}

function abrir(caminho, modo) {
  const c = String(caminho || '');
  if (!_mostrados.has(c.toLowerCase())) return { ok: false, msg: 'Esse arquivo não veio da busca.' };
  if (modo !== 'copiar' && modo !== 'abrircom') lembraAberto(c);   // abriu ou mostrou na pasta: sobe nas próximas buscas
  if (c.startsWith('programa:')) {   // programa achado pelas marcas: abre pelo mesmo caminho do "abrir X"
    const a = _progPorK.get(c);
    if (!a) return { ok: false, msg: 'Não achei mais esse programa.' };
    if (modo === 'copiar') { clipboard.writeText(a.lnk || a.exe || a.nome); return { ok: true, msg: 'Copiado.' }; }
    if (modo === 'pasta') { if (a.lnk || a.exe) { shell.showItemInFolder(a.lnk || a.exe); return { ok: true, msg: 'Mostrando na pasta.' }; } return { ok: false, msg: 'Esse programa não tem um arquivo para mostrar.' }; }
    return Promise.resolve(require('../game-launcher').run(a)).then((r) => r || { ok: true, msg: 'Abrindo ' + a.nome + '…' }).catch((e) => ({ ok: false, msg: (e && e.message) || 'Não consegui abrir.' }));
  }
  if (modo === 'pasta') { shell.showItemInFolder(c); return { ok: true, msg: 'Mostrando na pasta.' }; }
  if (modo === 'copiar') { clipboard.writeText(c); return { ok: true, msg: 'Caminho copiado.' }; }
  if (modo === 'abrircom') {   // a janela "Abrir com" do Windows
    try { execFile('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', c], { windowsHide: false }); return { ok: true, msg: 'Escolha o programa.' }; } catch (e) { return { ok: false, msg: 'Não consegui abrir a escolha de programa.' }; }
  }
  return shell.openPath(c).then((err) => (err ? { ok: false, msg: 'Não consegui abrir: ' + err } : { ok: true, msg: 'Abrindo ' + path.basename(c) + '.' }));
}

/* ---------- o que tem dentro de uma pasta (para abrir as pastas na própria lista da barra) ---------- */
const _PULA_DENTRO = new Set(['desktop.ini', 'thumbs.db', '$recycle.bin', 'system volume information']);
async function listar(pasta, max) {
  const p = String(pasta || '');
  if (!_mostrados.has(p.toLowerCase())) return { ok: false, itens: [], msg: 'Essa pasta não veio da busca.' };
  max = Math.max(1, Math.min(200, max || 80));
  let ents;
  try { ents = await fs.promises.readdir(p, { withFileTypes: true }); } catch (e) { return { ok: false, itens: [], msg: 'Não consegui abrir a pasta.' }; }
  ents = ents.filter((e) => { const n = e.name.toLowerCase(); return !_PULA_DENTRO.has(n) && !n.startsWith('~$') && (e.isDirectory() || e.isFile()); });
  ents.sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' }));
  const mais = Math.max(0, ents.length - max);
  const itens = await Promise.all(ents.slice(0, max).map(async (e) => {
    const c = path.join(p, e.name);
    let st = null; try { st = await fs.promises.stat(c); } catch (_) {}
    return { caminho: c, nome: e.name, pasta: p, quando: st ? st.mtimeMs : 0, tamanho: st && st.isFile() ? st.size : 0, ehPasta: e.isDirectory() };
  }));
  for (const it of itens) _mostrados.add(it.caminho.toLowerCase());
  if (_mostrados.size > 3000) { const l = [..._mostrados].slice(-1500); _mostrados.clear(); l.forEach((x) => _mostrados.add(x)); _mostrados.add(p.toLowerCase()); }
  return { ok: true, itens, mais };
}

/* miniatura "vazia" (o Windows às vezes devolve um quadrado de uma cor só: .clip, quadro preto de vídeo…): melhor o
 * ícone do tipo. Olha uma versão 12×12: sem nada opaco, ou todos os pontos quase da mesma cor → vazia. */
function _semDesenho(im) {
  try {
    const b = im.resize({ width: 12, height: 12 }).toBitmap();   // BGRA
    let n = 0; const mn = [255, 255, 255], mx = [0, 0, 0];
    for (let i = 0; i + 3 < b.length; i += 4) {
      if (b[i + 3] < 24) continue;
      n++;
      for (let k = 0; k < 3; k++) { if (b[i + k] < mn[k]) mn[k] = b[i + k]; if (b[i + k] > mx[k]) mx[k] = b[i + k]; }
    }
    if (!n) return true;
    return mx[0] - mn[0] < 10 && mx[1] - mn[1] < 10 && mx[2] - mn[2] < 10;
  } catch (_) { return false; }
}

/* miniatura para a lista da barra: a mesma do Explorer (imagens, vídeos, pdf, psd com o codec…); senão o ícone do tipo */
const _mini = new Map();
/* ícone do Windows de um programa. Atalho (.lnk): o ícone dele às vezes vem como a folha branca genérica com a
 * setinha (Nuvio e outros apps instalados por usuário), então lê o atalho e usa o ícone que ele aponta ou o .exe alvo */
const _icones = new Map();
/* rastro: o que estava fazendo se o Du-Du cair (sem argumento = terminou) */
const _rastro = (a) => { try { const R = require('../../utils/rastro'); if (a) R.marca(a); else R.pronto(); } catch (e) { /* esperado: fora do app */ } };
/* a busca bateu no limite de candidatos: registra de onde veio a maioria (uma vez por pasta a cada 10 min) */
const _cheios = new Map();
function _logCheio(c) {
  const k = c.pasta || '?', t = Date.now();
  if (_cheios.has(k) && t - _cheios.get(k) < 600000) return;
  _cheios.set(k, t);
  const pasta = String(k).replace(/^([a-z]:\\users\\)[^\\]+/i, '$1…');
  console.warn('[arquivos] busca encheu o limite (' + c.total + ' candidatos); ' + c.n + ' vieram de ' + pasta + ' — se algo sumiu, é por isso');
}
async function _iconeWin(f) {
  const k = String(f).toLowerCase();
  if (_icones.has(k)) return _icones.get(k);
  _rastro('ícone do Windows: ' + f);
  const { nativeImage } = require('electron');
  const tenta = [];
  if (/\.lnk$/i.test(f) && shell.readShortcutLink) {
    try {
      const l = shell.readShortcutLink(f);
      if (l.icon && fs.existsSync(l.icon)) tenta.push(l.icon);
      if (l.target && fs.existsSync(l.target)) tenta.push(l.target);
    } catch (_) { /* atalho estranho (de loja/Steam): fica o ícone do próprio atalho */ }
  }
  tenta.push(f);
  let url = '';
  for (const t of tenta) {
    try {
      const ic = /\.(ico|png)$/i.test(t) ? nativeImage.createFromPath(t) : await app.getFileIcon(t, { size: 'large' });
      if (ic && !ic.isEmpty()) { url = ic.toDataURL(); break; }
    } catch (_) {}
  }
  _icones.set(k, url); _rastro();
  if (_icones.size > 300) _icones.delete(_icones.keys().next().value);
  return url;
}

/* um quadro do vídeo (a 1 s, ou o primeiro) pelo ffmpeg em outro processo → data: JPEG. Até 4 s; falhou = '' */
function _miniVideo(c, lado) {
  let ff = 'ffmpeg'; try { ff = require('../bancada').ffmpeg(); } catch (e) { /* esperado: sem a Bancada */ }
  return new Promise((ok) => {
    let p; const partes = [];
    const fim = (u) => { clearTimeout(t); try { if (p) p.kill(); } catch (e) { /* esperado: já fechou */ } ok(u || ''); };
    const t = setTimeout(() => fim(''), 4000);
    try {
      p = require('child_process').spawn(ff, ['-v', 'error', '-ss', '1', '-i', c, '-frames:v', '1', '-vf', 'scale=' + lado + ':' + lado + ':force_original_aspect_ratio=decrease', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-q:v', '5', 'pipe:1'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (e) { fim(''); return; /* esperado: sem ffmpeg */ }
    p.stdout.on('data', (b) => { partes.push(b); });
    p.on('error', () => fim(''));
    p.on('close', () => { const b = Buffer.concat(partes); fim(b.length > 200 ? 'data:image/jpeg;base64,' + b.toString('base64') : ''); });
  });
}
async function miniatura(caminho, tam) {
  const c = String(caminho || '');
  if (!_mostrados.has(c.toLowerCase())) return '';
  if (c.startsWith('programa:')) {   // o ícone do próprio programa (do atalho ou do .exe); sem arquivo, a barra desenha
    const a = _progPorK.get(c), f = a && (a.lnk || a.exe);
    if (!f) return '';
    return _iconeWin(f);
  }
  const lado = Math.max(32, Math.min(512, Math.round(+tam) || 96));
  const chave = lado + '|' + c;
  if (_mini.has(chave)) return _mini.get(chave);
  let url = '';
  /* VÍDEO nunca pede miniatura ao Windows: o leitor de miniatura de vídeo roda DENTRO do Du-Du e, com as gravações da
   * NVIDIA ("rocket league 2026.12.23….mp4"), travava ou derrubava o Du-Du inteiro — por isso só "2026" quebrava
   * (as gravações deste ano sobem para o topo por serem recentes; com 2025 só vinham JPG). Lucas, 27–28/12.
   * O quadro do vídeo sai pelo ffmpeg, num processo à parte (se ele travar ou falhar, só fica sem miniatura). */
  let st = null;
  try { st = await fs.promises.stat(c); } catch (e) { _mini.set(chave, ''); return ''; /* esperado: arquivo sumiu ou disco desligado */ }
  if (st.isFile() && /\.(mp4|mkv|mov|avi|webm|m4v|wmv|flv|ts|m2ts|mpg|mpeg|3gp)$/i.test(c)) {
    const u = Date.now() - st.mtimeMs < 120000 ? '' : await _miniVideo(c, lado);   // sendo gravado: nem tenta
    _mini.set(chave, u); return u;
  }
  if (st.isFile() && st.size > 800 * 1024 * 1024) { _mini.set(chave, ''); return ''; }
  try {
    const { nativeImage } = require('electron');
    if (nativeImage.createThumbnailFromPath) { _rastro('miniatura do Windows: ' + c); const im = await nativeImage.createThumbnailFromPath(c, { width: lado, height: lado }); _rastro(); if (im && !im.isEmpty() && !_semDesenho(im)) url = im.toDataURL(); }
  } catch (_) { /* sem miniatura no Windows (tipo desconhecido, pasta…) */ }
  /* sem miniatura: só programa/atalho usa o ícone do Windows (é o ícone do app); o resto a barra desenha no estilo do visual */
  if (!url && /\.(exe|lnk|url|ico|appref-ms)$/i.test(c)) url = await _iconeWin(c);
  _mini.set(chave, url);
  if (_mini.size > 400) _mini.delete(_mini.keys().next().value);
  return url;
}

function textoEstado() {
  const e = _est;
  if (_esExe()) return 'Busca pelo Everything.';
  if (e.fase === 'pronto') return 'Conheço ' + e.arquivos.toLocaleString('pt-BR') + ' arquivos em ' + e.pastas.toLocaleString('pt-BR') + ' pastas.';
  if (e.fase === 'varrendo') return 'Ainda montando a lista de arquivos (' + (e.pastas || 0).toLocaleString('pt-BR') + ' pastas até agora).';
  if (e.fase === 'atualizando') return 'Atualizando a lista de arquivos.';
  if (e.fase === 'carregando') return 'Carregando a lista de arquivos.';
  return 'A lista de arquivos ainda não começou.';
}

/* ---------- comando da barra ---------- */
const GATILHO = /^(?:(?:me )?(?:acha|ache|achar|procura|procure|procurar|busca|busque|buscar|encontra|encontre|encontrar|localiza|localize)(?: (?:o|a|os|as|um|uma|meu|minha|meus|minhas))?|cad[eê](?: (?:o|a|os|as|meu|minha|meus|minhas))?|onde (?:t[aá]|est[aá]|fica|ficou|foi parar|deixei|salvei|botei)(?: (?:o|a|os|as|meu|minha|meus|minhas))?|abr(?:e|ir|a) (?:o |a )?arquivo)\s+(.{2,})$/i;
const ABRIR = /^abr(?:e|ir|a) (?:o |a )?arquivo\s/i;
const NAO_ARQUIVO = /^(?:acha|procura|busca|cad[eê])\s+(?:refs?|refer[eê]ncias?|imagens? de|no google|na internet|na galeria|lembretes?)\b/i;   // isso é da Galeria/web
function pareceArquivo(texto) {
  const t = String(texto || '').toLowerCase();
  if (/\.[a-z0-9]{2,5}(\s|$)/.test(t)) return true;                                   // teste.mp4
  if (/\b(arquivos?|pastas?|que (eu )?(baixei|salvei|gravei|recebi|fiz)|no (meu )?pc|no computador|nos? discos?|no hd|no ssd)\b/.test(t)) return true;
  const q = N.interpreta(t);
  return !!(q.tipo && q.tipo !== 'imagem');                                              // vídeo, psd, pdf, planilha… (imagem é da Galeria/web)
}
function pedido(t) {
  const s = String(t || '').trim().replace(/[.!?]+$/, '');
  if (NAO_ARQUIVO.test(s)) return null;
  const m = GATILHO.exec(s);
  if (!m) return null;
  const texto = m[1].trim();
  /* "procura/busca X" já é a busca na internet (v1-command-executor): só vira busca de arquivo quando X parece arquivo */
  if (/^(?:me )?(?:procur|busc)/i.test(s) && !pareceArquivo(texto)) return null;
  return { texto, abrir: ABRIR.test(s) };
}
const _fmtQuando = (ms) => { if (!ms) return ''; const d = (Date.now() - ms) / 86400000; return d < 1 ? 'hoje' : d < 2 ? 'ontem' : d < 30 ? 'há ' + Math.floor(d) + ' dias' : new Date(ms).toLocaleDateString('pt-BR'); };
const _curta = (p) => String(p || '').replace(/^[a-z]:\\users\\[^\\]+\\/i, '~\\');
const _itemTela = (x) => ({ caminho: x.caminho, nome: x.nome, pasta: _curta(x.pasta), quando: _fmtQuando(x.quando), ehPasta: !!x.ehPasta, tamanho: x.tamanho || 0, trecho: x.trecho ? String(x.trecho).slice(0, 140) : '', aprox: !!x.aprox, galeria: !!x.galeria, tags: x.tags || [], ehPrograma: !!x.ehPrograma, desc: x.desc ? String(x.desc).slice(0, 140) : '', porMarca: !!x.porMarca, pelaPasta: !!x.pelaPasta });

/* "não achei": o que dá para tentar (vira botões na barra) */
const PALAVRA_DO_TIPO = { video: 'vídeo', imagem: 'imagem', audio: 'música', pdf: 'pdf', psd: 'psd', clip: 'clip', kra: 'krita', documento: 'documento', planilha: 'planilha', apresentacao: 'apresentação', compactado: 'zip', programa: 'programa', modelo3d: 'modelo 3d', fonte: 'fonte', pasta: 'pasta' };
function _saidas(texto, q, ainda) {
  q = q || N.interpreta(texto);
  const pal = (q.palavras || []).join(' ');
  const tipo = q.tipo ? (q.tipo.startsWith('.') ? q.tipo : PALAVRA_DO_TIPO[q.tipo] || '') : '';
  const s = [];
  if ((q.desde || q.ate) && (pal || tipo)) s.push({ label: 'Sem a data: ' + [tipo, pal].filter(Boolean).join(' '), fill: 'acha ' + [tipo, pal].filter(Boolean).join(' '), tag: 'tentar' });
  if (q.tipo && pal) s.push({ label: 'Qualquer tipo: ' + pal, fill: 'acha ' + pal, tag: 'tentar' });
  if (pal) s.push({ label: 'Imagens de ' + pal + ' na Galeria', fill: 'procura refs de ' + pal, tag: 'galeria' });
  if (pal || texto) s.push({ label: 'Procurar “' + (pal || texto) + '” na internet', fill: 'pesquisa ' + (pal || texto), tag: 'internet' });
  return { texto: String(texto).slice(0, 60), dica: ainda ? 'Ainda estou montando a lista de arquivos. Enquanto isso:' : 'Tenta assim:', sugestoes: s.slice(0, 4) };
}

/** para o CMD_RUN: null = não é comigo */
async function comando(t) {
  const p = pedido(t);
  if (!p) return null;
  const r = await buscar(p.texto, 12, { espiar: true, sentido: true });   // na barra (Enter): se o nome não bastar, olha o texto dos mais prováveis
  if (!r.ok) return { msg: r.msg, ok: false };
  /* achou pouco (sem contar as da Galeria): a IA reescreve o pedido em palavras de nome de arquivo */
  let comIA = false;
  if (r.itens.filter((x) => !x.galeria).length < 3 && iaLigada()) {
    const ja = new Set(r.itens.map((x) => String(x.caminho).toLowerCase()));
    const mais = await _buscaComIA(p.texto, r.q, 12);
    for (const it of mais) if (!ja.has(String(it.caminho).toLowerCase())) { r.itens.splice(r.itens.filter((x) => !x.galeria).length, 0, it); comIA = true; }
    r.itens = r.itens.slice(0, 16);
  }
  if (!r.itens.length) {
    const ainda = r.via === 'indice' && r.estado && r.estado.fase !== 'pronto';
    return { msg: 'Não achei "' + p.texto + '".' + (ainda ? ' Ainda estou montando a lista.' : ''), humor: 'confuso', arquivos: [], vazio: _saidas(p.texto, r.q, ainda) };
  }
  const a = r.itens[0];
  if (p.abrir) { const ab = await abrir(a.caminho, 'abrir'); return Object.assign({ humor: ab.ok ? 'ok' : 'erro', arquivos: r.itens.slice(1) }, ab); }
  return {
    talvezMais: r.itens.length >= 12,
    msg: r.itens.length === 1 ? 'Achei: ' + a.nome + '.' : (a.porConteudo ? 'Achei ' + r.itens.length + ', pelo conteúdo.' : comIA ? 'Achei ' + r.itens.length + ', com ajuda da IA.' : 'Achei ' + r.itens.length + '.'),   // curto: a lista embaixo já mostra tudo
    humor: 'ok', semFala: false,
    arquivos: r.itens.map(_itemTela)
  };
}

/* ---------- sem "acha": só o nome na barra ("rei17", "orçamento 2024") ----------
 * Só quando parece nome de coisa (até 4 palavras, sem pergunta, sem começar com verbo/conversa) E há arquivo cujo
 * NOME tem todas as palavras. Senão devolve null e a frase segue para os comandos e a conversa de sempre. */
const NAO_LIVRE = /^(?:abr[aei]r?|abre|toc[aeo]r?|toca|coloc[ae]r?|bot[ae]r?|cri[ae]r?|lembr[aeo]r?|lembrete|mostr[ae]r?|pesquis[ae]r?|procur[ae]r?|busc[ae]r?|fech[ae]r?|deslig[ae]r?|lig[ae]r?|mand[ae]r?|envi[ae]r?|volume|pausa|pausar|para|parar|pr[oó]xim[ao]|anterior|quero|me|faz|fa[cç]a|fazer|conta|contar|qual|quais|quem|como|quando|onde|por|porque|pq|oi|ol[aá]|opa|eai|e|obrigad[oa]|valeu|vlw|bom|boa|sim|n[aã]o|ok|okay|tudo|tchau|status|desativar|ativar|modo|tema|visual|timer|alarme|minimiza|minimizar|maximiza|reinicia|reiniciar|atualiz[ae]r?|atualize-se|tutorial|guia|traduz|traduzir|calcula|quanto|quantos|que|o|a|os|as|um|uma|eu|voc[eê]|vc|tu|ele|ela|isso|esse|essa|t[aá]|est[aá]|fala|diz|dudu|du-du)$/i;
function pareceNomeSolto(t) {
  const s = String(t || '').trim();
  if (s.length < 3 || s.length > 60 || /[?!,;]/.test(s) || /^[\/#@]/.test(s)) return false;
  const pal = s.split(/\s+/);
  if (pal.length > 4) return false;
  return !NAO_LIVRE.test(pal[0].replace(/[.:]+$/, ''));
}
/* "abre o programa de gravar tela", "abre aquele app de editar foto": acha pelas marcas da IA e abre (ou lista) */
const RE_PROGRAMA = /^(?:abr[ae]|abrir|abre|inicia|iniciar|executa|executar|roda|rodar)\s+(?:o\s+|um\s+|a\s+|uma\s+|aquele\s+|aquela\s+)?(?:programa|app|aplicativo|jogo)\s+(?:de|pra|para|que|do|da|pro)\s+(.{3,})$/i;
async function comandoPrograma(t) {
  const m = RE_PROGRAMA.exec(String(t || '').trim().replace(/[.!]+$/, ''));
  if (!m) return null;
  const q = { palavras: N.interpreta(m[1]).palavras, tipo: 'programa', desde: 0, ate: 0 };
  if (!q.palavras.length) return null;
  const { programas } = await _marcas(q, [], true);
  if (!programas.length) return { msg: 'Não achei programa de "' + m[1] + '". Já marquei os programas? ("marcar programas")', humor: 'confuso', ok: false };
  for (const p of programas) _mostrados.add(p.caminho.toLowerCase());
  if (programas.length === 1) return Object.assign({ humor: 'ok' }, await abrir(programas[0].caminho, 'abrir'));
  return { msg: 'Achei ' + programas.length + '.', humor: 'ok', arquivos: programas.map(_itemTela) };
}

async function comandoLivre(t) {
  if (!pareceNomeSolto(t)) return null;
  const r = await buscar(String(t).trim(), 12, { galeria: 'nao', ms: 300 });   // (a pasta que bate nas marcas traz os arquivos dela também)
  if (!r.ok || !r.itens.length) return null;
  const pal = (r.q.palavras || []).map((p) => N.tira(p));
  if (!pal.length) return null;
  const forte = r.itens.filter((x) => x.ehPrograma || x.porMarca || (!x.aprox && !x.galeria && !x.porConteudo && pal.every((p) => N.tira(x.nome).includes(p))));
  if (!forte.length) return null;   // nada com esse nome: deve ser conversa/comando
  const lista = forte.concat(r.itens.filter((x) => forte.indexOf(x) < 0 && !x.aprox)).slice(0, 12);
  return { msg: lista.length === 1 ? 'Achei: ' + lista[0].nome + '.' : 'Achei ' + lista.length + '.', humor: 'ok', talvezMais: lista.length >= 12, arquivos: lista.map(_itemTela) };
}

/* Só o nome na barra (Lucas, 22/12: "sem abrir antes ele não abre, faz a pesquisa e diz quantos achou"): nome solto
 * passa a querer dizer ABRIR. Programa com esse nome → abre direto. Outra coisa com esse nome → quem chamou trata
 * como "abrir <nome>" (sites e apps pela IA); os arquivos continuam aparecendo na lista enquanto digita.
 * @returns {Promise<null|{programa:object}|{lista:object}>} lista = a resposta antiga (Achei N), para quando não há IA */
async function nomeSolto(t) {
  const lista = await comandoLivre(t);
  if (!lista) return null;
  const s = N.tira(String(t).trim());
  const prog = (lista.arquivos || []).find((x) => /\.(?:exe|lnk|url)$/i.test(x.caminho || '') && N.tira(String(x.nome || '').replace(/\.(?:exe|lnk|url)$/i, '')).startsWith(s));
  if (prog) return { programa: prog };
  return { lista };
}

/** "quantos arquivos": contagem por tipo (PC todo e pastas pessoais) + estimativa para marcar com IA */
async function contagem() {
  if (!_filho) _inicia();
  if (!_filho || _est.fase !== 'pronto') return { ok: false, msg: textoEstado() };
  let gal = [];
  try { const B = require('../galeria/banco'); gal = (B.todos ? B.todos() : []).map((i) => String(i.path || '').toLowerCase()).filter(Boolean); } catch (_) {}
  const id = ++_seq;
  const r = await new Promise((resolve) => {
    _pend.set(id, resolve);
    _filho.postMessage({ tipo: 'contar', id, galeria: gal });
    setTimeout(() => { if (_pend.has(id)) { _pend.delete(id); resolve({}); } }, 30000);
  });
  const c = r.contagem;
  if (!c || !c.pronto) return { ok: false, msg: 'Não consegui contar agora.' };
  const f = (n) => Number(n || 0).toLocaleString('pt-BR');
  const p = c.pessoais, t = c.tudo;
  /* o combinado: a IA marca as PASTAS (pelo conteúdo) e os programas, não cada arquivo. ~8 pastas por pedido, só texto */
  const np = c.pastasPessoais || 0;
  const dolares = Math.max(0.01, np / 8 * 0.0008).toFixed(2).replace('.', ',');
  const msg = 'O PC tem ' + f(t.total) + ' arquivos (' + f(t.imagens) + ' imagens, ' + f(t.desenhos) + ' desenhos, ' + f(t.videos) + ' vídeos, ' + f(t.audios) + ' áudios, ' + f(t.documentos) + ' documentos, ' + f(t.outros) + ' outros).\n' +
    'Nas pastas pessoais: ' + f(p.total) + ' — ' + f(p.imagens) + ' imagens (' + f(c.imgsGaleria) + ' já marcadas pela Galeria), ' + f(p.desenhos) + ' desenhos, ' + f(p.videos) + ' vídeos, ' + f(p.documentos) + ' documentos.\n' +
    'Marcar as pastas pessoais pelo conteúdo ("marcar pastas"): ' + f(np) + ' pastas ≈ US$ ' + dolares + ' (cada pasta uma vez só).';
  let mk = ''; try { mk = '\n' + require('./marcador').textoEstado(); } catch (_) {}
  return { ok: true, msg: msg + mk, contagem: c, pastas: np };
}

/* ---------- marcar sozinho (Lucas, 22/12): uma vez por dia, com o PC parado, marca com IA só as pastas e programas
 * NOVOS ou que mudaram bastante (os já marcados não pagam de novo). Teto pequeno por dia: arquivos.marcar.autoLimite
 * (US$ 0,05). Desliga em Configurações ("Marcar pastas novas sozinho") = arquivos.marcar.auto false. ---------- */
const AUTO_INTERVALO = 20 * 3600000;
let _autoT = null, _autoPrimeiro = null;
const _state = () => require('../../state-store');
function autoMarcaLigado() { return config.get('arquivos.marcar.auto', true) !== false; }
function _autoMarca(agora) {
  if (!autoMarcaLigado() && !agora) return { ok: false, motivo: 'desligado' };
  const ult = +_state().get('arquivos.marcar.autoUlt', 0) || 0;
  if (!agora && Date.now() - ult < AUTO_INTERVALO) return { ok: false, motivo: 'cedo' };
  if (!_filho || _est.fase !== 'pronto') return { ok: false, motivo: 'lista' };
  let esperar = false; try { esperar = require('../hardware').esperarParado(); } catch (_) {}
  let jogo = false; try { jogo = require('../../game/game-overlay').isGameMode(); } catch (_) {}
  if (!agora && (esperar || jogo)) return { ok: false, motivo: 'ocupado' };
  const M = require('./marcador');
  if (M.estado().rodando) return { ok: false, motivo: 'rodando' };
  const limite = Math.max(0.05, Math.min(1, +config.get('arquivos.marcar.autoLimite', 0.05) || 0.05));
  const r = M.iniciar({ oque: 'tudo', limite, pastas: _pastasParaMarcar, aoTerminar: (st) => {
    const np = st.pastasFeitas || 0, ng = st.progFeitos || 0;
    _state().set('arquivos.marcar.autoRes', { fim: Date.now(), pastas: np, programas: ng, gasto: +(st.gasto || 0) || 0 });   // tela Configurações mostra a última
    if (!np && !ng) return;   // nada novo: não incomoda
    const partes = [];
    if (np) partes.push(np + (np === 1 ? ' pasta nova' : ' pastas novas'));
    if (ng) partes.push(ng + (ng === 1 ? ' programa novo' : ' programas novos'));
    const msg = 'Marquei sozinho ' + partes.join(' e ') + ' com IA (US$ ' + (st.gasto || 0).toFixed(3).replace('.', ',') + '). Agora dá para achar pelo assunto.';
    console.log('[marcar] ' + msg);
    try { require('../companion').say(msg, 'feliz', false, 9000); } catch (_) {}
    try { const { Notification } = require('electron'); if (Notification && Notification.isSupported()) new Notification({ title: 'Du-Du', body: msg, silent: true }).show(); } catch (_) {}
  } });
  if (r && r.ok) _state().set('arquivos.marcar.autoUlt', Date.now());
  return r || { ok: false };
}

function iniciar() {
  if (_ligado) return;
  _ligado = true;
  /* marcar sozinho: primeira olhada 15 min depois de abrir; depois a cada 30 min vê se já passou um dia */
  clearInterval(_autoT); clearTimeout(_autoPrimeiro);
  _autoPrimeiro = setTimeout(() => { try { _autoMarca(); } catch (e) { console.error('[marcar] auto:', e && e.message); } }, 15 * 60000);
  _autoT = setInterval(() => { try { _autoMarca(); } catch (e) { console.error('[marcar] auto:', e && e.message); } }, 30 * 60000);
  if (_autoT.unref) _autoT.unref(); if (_autoPrimeiro.unref) _autoPrimeiro.unref();
  try { ipcMain.removeHandler('arquivos:buscar'); } catch (_) {}
  ipcMain.handle('arquivos:buscar', async (_e, texto, opc) => {
    opc = opc || {};
    /* livre = texto digitado sem "acha": só responde com o índice pronto e rápido (sem ler documentos nem esperar) */
    if (opc.livre && !_esExe() && (_est.fase !== 'pronto' || !_filho)) return { ok: false, itens: [], carregando: true, estado: textoEstado() };   // a barra mostra a barrinha e tenta de novo
    /* digitando (com ou sem "acha"): rápido e leve — sem Galeria (pontuar 50 mil imagens trava a barra) e com a
     * aproximada curtinha; a busca completa fica para o Enter */
    const digitando = opc.livre || opc.digitando;
    const lim = opc.lim ? Math.max(1, Math.min(60, +opc.lim || 40)) : (opc.livre ? 5 : 8);
    const r = await buscar(String(texto || '').slice(0, 200), lim, { ms: digitando ? 150 : 400, galeria: digitando ? 'nao' : true, sentido: !digitando });
    const itens = (r.itens || []).map(_itemTela);
    return { ok: r.ok, itens, mais: !opc.lim && itens.length >= lim, estado: textoEstado() };
  });
  try { ipcMain.removeHandler('arquivos:abrir'); } catch (_) {}
  ipcMain.handle('arquivos:abrir', (_e, caminho, modo) => abrir(caminho, ['abrir', 'pasta', 'copiar', 'abrircom'].includes(modo) ? modo : 'abrir'));
  try { ipcMain.removeHandler('arquivos:listar'); } catch (_) {}
  ipcMain.handle('arquivos:listar', async (_e, pasta) => { const r = await listar(pasta); return { ok: r.ok, itens: r.itens.map(_itemTela), mais: r.mais || 0, msg: r.msg }; });
  try { ipcMain.removeHandler('arquivos:miniatura'); } catch (_) {}
  ipcMain.handle('arquivos:miniatura', (_e, caminho, tam) => miniatura(caminho, tam));
  try { ipcMain.removeHandler('arquivos:marcarAgora'); } catch (_) { /* esperado: ainda não havia handler */ }
  ipcMain.handle('arquivos:marcarAgora', () => marcarAgoraAuto());   // Configurações › Marcar agora
  /* arrastar da lista da barra para outro programa (Discord, Clip Studio, Explorer…) */
  ipcMain.removeAllListeners('arquivos:arrastar');
  ipcMain.on('arquivos:arrastar', async (e, caminho) => {
    const c = String(caminho || '');
    if (!_mostrados.has(c.toLowerCase()) || c.startsWith('programa:')) return;
    const { nativeImage } = require('electron');
    let icone = null;
    try { const u = await miniatura(c, 64); if (u) icone = nativeImage.createFromDataURL(u); } catch (_) {}
    if (!icone || icone.isEmpty()) { try { icone = await app.getFileIcon(c, { size: 'normal' }); } catch (_) {} }
    if (!icone || icone.isEmpty()) return;
    try { e.sender.startDrag({ file: c, icon: icone.resize({ width: 48 }) }); } catch (err) { console.warn('[arquivos] arrastar:', err && err.message); }
    try { require('../../windows').soltouNaNebulosa([c]); } catch (err) { require('../../utils/aviso-erro').avisa('busca-arquivos:soltou', err); }   // soltou no Mural (drop entre janelas do Du-Du)
    try { e.sender.send('arquivos:arrasteFim'); } catch (_) {}   // soltou (no Windows o startDrag espera): a linha "pousa" de volta
  });
  /* começa depois que o Du-Du terminou de abrir. Com a lista já salva, só carrega o arquivo (rápido): 8 s; sem lista
   * (PC novo, precisa varrer os discos), espera 1 min para não pesar na abertura */
  let temLista = false; try { temLista = fs.statSync(_arquivo()).size > 0; } catch (_) {}
  const t = setTimeout(_inicia, temLista ? 8000 : 60000); if (t.unref) t.unref();
  /* vetores das marcas para a busca pelo sentido (só faz algo com o ML local ligado; calcula só o que falta) */
  const t2 = setTimeout(() => { try { require('./marcador').preparaSentido().catch(() => {}); } catch (_) {} }, 180000); if (t2.unref) t2.unref();
}
function parar() { _ligado = false; clearInterval(_jogoT); clearInterval(_autoT); clearTimeout(_autoPrimeiro); try { if (_filho) _filho.kill(); } catch (_) {} _filho = null; }
function revarrer() { if (_filho) _filho.postMessage({ tipo: 'revarrer' }); else _inicia(); return { ok: true, msg: 'Refazendo a lista de arquivos em segundo plano.' }; }

/* só para os testes: finge a lista de arquivos pronta (o índice de verdade roda num processo à parte) */
function _prontoParaTeste() { _filho = _filho || { postMessage() {}, kill() {} }; _est.fase = 'pronto'; return true; }
/** Configurações › "Marcar pastas novas sozinho": última e próxima marcação, gasto, teto e se está rodando agora. */
function marcacaoInfo() {
  const ult = +_state().get('arquivos.marcar.autoUlt', 0) || 0;
  const res = _state().get('arquivos.marcar.autoRes', null);
  let st = {}, texto = '';
  try { const M = require('./marcador'); st = M.estado(); texto = M.textoEstado(); } catch (e) { _avisaErro('busca-arquivos:734', e); }
  return {
    ligado: autoMarcaLigado(), ult, proxima: ult ? ult + AUTO_INTERVALO : 0,
    limite: Math.max(0.05, Math.min(1, +config.get('arquivos.marcar.autoLimite', 0.05) || 0.05)),
    ultRes: res && typeof res === 'object' ? res : null,
    rodando: !!st.rodando, gastoAgora: +st.gasto || 0, texto
  };
}
/** "Marcar agora" das Configurações: a mesma marcação automática, sem esperar o dia nem o PC parado. */
function marcarAgoraAuto() {
  const r = _autoMarca(true) || {};
  const M = { lista: 'A lista de arquivos ainda está sendo feita. Tenta de novo daqui a pouco.', rodando: 'Já está marcando.' };
  return { ok: !!r.ok, msg: r.ok ? 'Marcando agora.' : (M[r.motivo] || r.msg || 'Não deu para marcar agora.') };
}

module.exports = { marcacaoInfo, marcarAgoraAuto, _autoMarca, autoMarcaLigado, _prontoParaTeste, marcar, pararMarcacao, comandoPrograma, contagem, comandoLivre, nomeSolto, pareceNomeSolto, _saidas, _semDesenho, listar, iniciar, parar, buscar, abrir, miniatura, comando, pedido, pareceArquivo, textoEstado, revarrer, discos, entendeIA, _teste: { ordenaPorUso: _ordenaPorUso, lembraAberto, peso: _peso, abertos: () => _abertosCarrega(), resetAbertos: () => { _abertos = {}; }, deDentro: _deDentro, mostrados: _mostrados, setEs: (v) => { _es = v; }, daGaleria: _daGaleria, iaCache: _iaCache, setPausa: (v) => { _iaPausa = v; } } };
