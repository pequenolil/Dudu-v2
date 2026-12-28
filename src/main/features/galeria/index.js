'use strict';
/**
 * @module galeria
 * @description Galeria do Du-Du: organizador de imagens no estilo do Eagle.
 *
 * Duas fontes no mesmo índice:
 *   - 'pasta': imagens das pastas que a pessoa escolheu (galeria.pastas). Ficam onde estão: o Du-Du só indexa
 *     (miniatura, cores, hash) e guarda tags/notas no banco dele.
 *   - 'eagle': itens da biblioteca do Eagle, lidos pela API local (Eagle aberto). Edições voltam para o Eagle.
 *
 * O marcador (marcador.js) pede ao Gemini grátis tags e uma descrição de cada imagem UMA vez; depois a busca é local:
 * texto (nome, tags, descrição, nota) + sentido (vetor do MiniLM do Machine Learning Local, se estiver ligado).
 *
 *   init() / shutdown()
 *   estado()                      -> números para a janela
 *   buscar(q)                     -> { itens, total }   q: { texto, fonte, raiz, colecao, tag, cor, estrelas, tipo, ordem, limite, offset }
 *   item(id) / salvar(id, patch)
 *   parecidas(id) / duplicadas()
 *   adicionarPasta(p) / removerPasta(p) / reindexar()
 *   sincronizarEagle()
 *   arquivo(id) / miniaturaArquivo(id)   (caminhos no disco, usados pelo dudu-asset:// e pelo arrastar)
 *   onMudou(fn)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { avisa: _avisaErro } = require('../../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
const banco = require('./banco');
const img = require('./imagem');
const eagle = require('../eagle-bridge');

/* módulo guardado depois da primeira chamada (estas funções são chamadas para cada uma das 50 mil imagens; o require
 * resolvia o caminho toda vez). Módulo ainda carregando (objeto vazio) não fica guardado. */
const _lazy = (f) => { let m = null; return () => { if (m) return m; const x = f(); if (x && Object.keys(x).length) m = x; return x; }; };
const config = _lazy(() => require('../../config-store'));
const ml = _lazy(() => require('../../ai/ml-brain'));

const SEM_MIN = 0.42;           // similaridade mínima de sentido para entrar no resultado sem bater texto
const _ouvintes = new Set();
const _watchers = new Map();    // raiz -> fs.FSWatcher
const _indexando = new Map();   // raiz -> Promise
const _deNovo = new Set();      // raiz que mudou durante a indexação
const _timersPasta = new Map();
let _timerPins = null;
let _progresso = null;          // { raiz, feitos, novos, pausado } durante a indexação
/* Leitura das pastas em ritmo leve (23/12: 10 GB de fotos 8K do Otaene deixavam o PC inteiro a 4 fps): depois de cada
 * imagem NOVA enorme (> 20 MP) uma pausa do mesmo tamanho do tempo que ela levou (60 ms a 1 s: metade do PC fica livre); em jogo ou com o Du-Du economizando, bem mais devagar; e dá para pausar
 * pela faixa da Galeria. A marcação pela IA não fica mais lenta: ela depende da cota da nuvem, bem mais lenta que isto. */
let _pausado = false, _pausaAte = 0;   // pausa vale 30 min (se a pessoa esquecer, a leitura volta sozinha)
const _dorme = (ms) => new Promise((r) => setTimeout(r, ms));
function pausarLeitura(on) { _pausado = !!on; _pausaAte = _pausado ? Date.now() + 30 * 60 * 1000 : 0; if (_progresso) { _progresso = Object.assign({}, _progresso, { pausado: _pausado }); _avisa('progresso'); } return { ok: true, pausado: _pausado }; }
async function _ritmo(mp, gasto) {
  while (_pausado && Date.now() < _pausaAte) await _dorme(500);
  if (_pausado) pausarLeitura(false);
  let ocupado = false;
  try { ocupado = require('../../game/game-overlay').isGameMode() || require('../hardware').economizando(); } catch (_) { /* esperado: sem esses módulos (Galeria sozinha), ritmo normal */ }
  if (ocupado) await _dorme(mp > 20 ? 800 : 250);
  else if (mp > 20) await _dorme(Math.max(60, Math.min(1000, +gasto || 0)));   // descansa o mesmo tempo que gastou: metade do PC fica livre
}
let _eagleSync = null, _eagleUlt = null, _eagleTimer = null, _vetTimer = null, _iniciado = false;
let _tokCache = new Map();      // id -> { k, toks, str }
let _eaglePastas = [];          // árvore achatada das pastas do Eagle: { id, nome, caminho, pai, nivel }

/* ---------------- utilidades ---------------- */

function onMudou(fn) { _ouvintes.add(fn); return () => _ouvintes.delete(fn); }
let _avisoT = null;
/* Avisos para a janela. 'itens' = a lista mudou (recarrega a grade); 'ia' = só tags/vetores mudaram (a IA marcando:
 * a grade NÃO recarrega toda vez, senão pisca a cada imagem marcada); 'progresso' = indexando.
 * Avisos juntos viram um só, e o mais forte ganha (um 'ia' logo depois de um 'itens' não apaga o 'itens'). */
const _avisoTipos = new Set();
const _FORCA = ['itens', 'eagle', 'ia', 'progresso'];
function _avisa(tipo) {
  if (tipo === 'itens' || tipo === 'eagle' || tipo === 'ia') _intCont.sujo = true;   // as contagens das pastas inteligentes ficam velhas
  _avisoTipos.add(tipo);
  clearTimeout(_avisoT);
  _avisoT = setTimeout(() => {
    const t = _FORCA.find((x) => _avisoTipos.has(x)) || tipo;
    _avisoTipos.clear();
    for (const fn of _ouvintes) { try { fn({ tipo: t }); } catch (_) {} }
  }, _avisoTipos.size === 1 && tipo === 'progresso' ? 400 : 120);
}

const tg = _lazy(() => require('./tagsGer'));

/* Contagens pesadas (tags, artistas, pastas…) guardadas: com 50 mil imagens cada uma levava 40–140 ms e o estado()
 * da janela, chamado a cada aviso de progresso, somava ~400 ms de processo principal travado. Valem enquanto nada
 * muda; com a IA mudando uma imagem por segundo, refazem no máximo a cada 10 s. Mudança de tags (renomear/juntar)
 * e edição feita pela pessoa refazem na hora. */
const _memo = new Map();   // chave -> { vb, vt, t, val }
function _cacheado(chave, fn, ms = 10000) {
  const vb = banco.versao(), vt = tg().versao();
  const c = _memo.get(chave);
  if (c && c.vt === vt && (c.vb === vb || Date.now() - c.t < ms)) return c.val;
  const val = fn();
  _memo.set(chave, { vb, vt, t: Date.now(), val });
  return val;
}
const _memoLimpa = () => _memo.clear();
const _norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const _toks = (s) => _norm(s).split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
const _idPasta = (p) => 'p' + crypto.createHash('sha1').update(path.resolve(p).toLowerCase()).digest('hex').slice(0, 15);
const _pastas = () => { const v = config().get('galeria.pastas', []); return Array.isArray(v) ? v.filter((p) => typeof p === 'string' && p.trim()) : []; };

/** Texto que a busca lê de um item (o que a pessoa escreveu + o que a IA marcou). */
function textoDe(i) {
  const ia = i.ia || {};
  return [i.nome, (i.tags || []).join(' '), (i.tagsAuto || []).join(' '), tg().tagsDe(i).join(' '), i.nota, i.descPin, ia.desc, (ia.pt || []).join(' '), (ia.en || []).join(' '), (ia.sin || []).join(' '), ia.tipo].filter(Boolean).join(' ');
}
/** Texto curto para o vetor de sentido (o MiniLM lê só ~300 caracteres). */
function textoSentido(i) {
  const ia = i.ia || {};
  return [ia.desc, tg().tagsDe(i).join(', '), (ia.sin || []).join(', '), i.nota].filter(Boolean).join('. ').slice(0, 300);
}
/* Palavras de cada imagem para a busca, guardadas enquanto nada do que entra no texto muda. A conferência compara as
 * próprias listas/valores (são sempre trocados inteiros) em vez de montar uma chave de texto por imagem a cada busca,
 * que sozinha custava ~35 ms por letra digitada com 50 mil imagens. */
function _tok(i) {
  const ia = i.ia || null, alias = _aliasAtual();
  const c = _tokCache.get(i.id);
  if (c && c.o === i && c.nome === i.nome && c.tags === i.tags && c.auto === i.tagsAuto && c.nota === i.nota && c.pin === i.descPin && c.ia === ia && c.iat === (ia && ia.t) && c.al === alias) return c;
  const str = _norm(textoDe(i));
  const novo = { o: i, nome: i.nome, tags: i.tags, auto: i.tagsAuto, nota: i.nota, pin: i.descPin, ia, iat: ia && ia.t, al: alias, toks: [...new Set(_toks(str))].map(_palavra), str };
  _tokCache.set(i.id, novo);
  return novo;
}
/* Palavras repetidas entre as imagens viram uma só na memória (umas 45 mil palavras diferentes contra milhões de
 * cópias): o cache da busca caiu de ~130 MB para ~90 MB com 50 mil imagens. A cópia (' ' + w).slice(1) solta a
 * palavra do texto inteiro de onde ela foi recortada, para o dicionário não prender esse texto. */
const _vocab = new Map();
function _palavra(w) { let x = _vocab.get(w); if (x === undefined) { x = (' ' + w).slice(1); _vocab.set(x, x); } return x; }
const _aliasAtual = () => { try { return tg().versao(); } catch (_) { return 0; } };   // renomear/juntar tags muda o texto

function _compacto(i) {
  const ia = i.ia || {};
  return {
    id: i.id, fonte: i.fonte, nome: i.nome, ext: i.ext, w: i.w || 0, h: i.h || 0, tam: i.tam || 0,
    estrelas: i.estrelas || 0, marcada: !!i.ia, semMini: !!i.semMini, anim: i.animado === true, video: !!i.video, dur: i.video ? i.dur || 0 : undefined,
    tags: tg().tagsDe(i).slice(0, 6),
    cor: (i.cores && i.cores[0] && i.cores[0].c) || null
  };
}

/* ---------------- arquivos (para o dudu-asset:// e o arrastar) ---------------- */

function _eagleArquivos(i) {
  const ok = (p) => p && fs.existsSync(p);
  if (ok(i._arqO)) return { original: i._arqO, miniatura: ok(i._arqM) ? i._arqM : null };
  const a = eagle.arquivos(_eagleUlt && _eagleUlt.biblioteca, i.eid, i.nome, i.ext);
  i._arqO = a.original; i._arqM = a.miniatura;
  return a;
}
function arquivo(id) {
  const i = banco.pega(id);
  if (!i) return null;
  if (i.fonte === 'eagle') return _eagleArquivos(i).original;
  return i.path && fs.existsSync(i.path) ? i.path : null;
}
function miniaturaArquivo(id) {
  const i = banco.pega(id);
  if (!i) return null;
  if (i.fonte === 'eagle') { const a = _eagleArquivos(i); return a.miniatura || a.original; }
  const m = banco.miniaturaPath(id);
  return fs.existsSync(m) ? m : (i.path && fs.existsSync(i.path) ? i.path : null);
}

/* ---------------- indexação das pastas ---------------- */

/**
 * Arquivos de imagem da pasta (e subpastas). Com `antes` (data de modificação de cada subpasta na última passada),
 * subpasta que não mudou não tem os arquivos conferidos um por um: devolve { pulou: pasta } (criar, apagar ou
 * renomear um arquivo muda a data da pasta no Windows). `agora` recebe as datas desta passada. `fora(pasta)` diz se a
 * pasta fica de fora (ignorada ou oculta); as imagens dela não são vistas, então saem da Galeria no fim da passada.
 */
/* vídeos na Galeria (28/12, galeria/videos.js): entram junto das imagens; a 1ª vez com vídeos olha todas as pastas */
const _vid = () => require('./videos');
let _comVideos = true;
async function* _anda(raiz, antes, agora, fora) {
  const pilha = [raiz];
  while (pilha.length) {
    const d = pilha.pop();
    if (fora && fora(d)) continue;   // pasta ignorada ou oculta do Windows (com a opção ligada): nem entra
    let ents = [], mt = 0;
    try { mt = Math.round((await fs.promises.stat(d)).mtimeMs); ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch (_) { continue; }
    const k = d.toLowerCase();
    if (agora) agora[k] = mt;
    const igual = !!(antes && antes[k] === mt);
    for (const e of ents) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.name.startsWith('$')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!/\.library$/i.test(e.name)) pilha.push(p); }   // biblioteca do Eagle: vem pela API, não pela pasta
      else if (!igual && e.isFile() && (img.EXT_IMG.test(e.name) || (_comVideos && _vid().EXT_VID.test(e.name)))) yield p;
    }
    if (igual) yield { pulou: d };
  }
}
/* datas das subpastas na última indexação completa de cada raiz (para abrir sem conferir 50 mil arquivos) */
const _arqDatas = () => path.join(banco.dir(), 'pastas.json');
let _datas = null;
function _datasDe(raiz) {
  if (!_datas) { const o = require('../../dados').ler(_arqDatas(), null); _datas = o && typeof o === 'object' ? o : {}; }
  const d = _datas[raiz.toLowerCase()] || null;
  if (d && _comVideos && !d.__videos) return null;   // ainda não procurou vídeos nesta pasta: passa por todas uma vez
  return d;
}
function _guardaDatas(raiz, d) {
  if (!_datas) _datasDe(raiz);
  if (d) _datas[raiz.toLowerCase()] = d; else delete _datas[raiz.toLowerCase()];
  require('../../dados').gravar(_arqDatas(), _datas);
}

/* ---------- o que fica de fora da Galeria (pedido do Otaene, 23/12: separar as pastas de trabalho com NDA) ----------
 * Pastas ignoradas (config galeria.pastasIgnoradas), pastas ocultas do Windows (galeria.ignorarOcultas, desligado por
 * padrão) e imagens ocultadas uma a uma (ocultas.json: id -> quando). Os arquivos nunca são mexidos. */
const _ignoradas = () => { const v = config().get('galeria.pastasIgnoradas', []); return (Array.isArray(v) ? v : []).filter((p) => typeof p === 'string' && p.trim()).map((p) => path.resolve(p)); };
const _ignoraOcultas = () => config().get('galeria.ignorarOcultas', false) === true;
const _dentro = (p, d) => { p = String(p).toLowerCase(); d = String(d).toLowerCase(); return p === d || p.startsWith(d.endsWith(path.sep) ? d : d + path.sep); };
let _execOcultas = null;            // testes trocam (recebe a raiz, devolve a saída do dir)
const _ocultasCache = new Map();    // raiz -> { t, lista }: vale 2 min (a pasta vigiada reindexa a cada arquivo novo)
/** Pastas com o atributo "oculto" do Windows dentro da raiz. Fora do Windows: nenhuma. */
async function _ocultasDoWindows(raiz) {
  const k = raiz.toLowerCase(), c = _ocultasCache.get(k);
  if (c && Date.now() - c.t < 120000) return c.lista;
  let saida = '';
  try {
    if (_execOcultas) saida = await _execOcultas(raiz);
    else if (process.platform === 'win32') {
      saida = await new Promise((res) => {
        /* chcp 65001: nomes com acento saem certos. Sem nenhuma oculta o dir termina com erro ("não encontrado"): lista vazia */
        require('child_process').execFile('cmd.exe', ['/d', '/s', '/c', 'chcp 65001>nul & dir /s /b /a:dh "' + raiz + '"'],
          { windowsVerbatimArguments: true, windowsHide: true, timeout: 60000, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' },
          (e, out) => { if (e && e.killed) _avisaErro('galeria:232', e); res(out || ''); });
      });
    }
  } catch (e) { _avisaErro('galeria:235', e); }
  const lista = String(saida).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && path.isAbsolute(l)).map((l) => path.resolve(l));
  _ocultasCache.set(k, { t: Date.now(), lista });
  return lista;
}
/** fora(pasta) para o _anda, ou null se nada fica de fora nesta raiz */
async function _filtroFora(raiz) {
  const todas = _ignoradas().concat(_ignoraOcultas() ? await _ocultasDoWindows(raiz) : []);
  return todas.length ? (p) => todas.some((d) => _dentro(p, d)) : null;
}
function _tiraDentro(dirs) {
  let n = 0;
  for (const i of banco.todos()) if (i.fonte === 'pasta' && i.path && dirs.some((d) => _dentro(i.path, d))) { _esquece(i.id); n++; }
  return n;
}
const _raizDe = (p) => _pastas().map((r) => path.resolve(r)).find((r) => _dentro(p, r)) || null;
const _imgs = (n) => n === 1 ? '1 imagem saiu' : n + ' imagens saíram';
/** Para de ler uma subpasta (as imagens dela saem da Galeria agora) ou, com on=false, volta a ler. */
function ignorarPasta(p, on = true) {
  if (!p || typeof p !== 'string') return { ok: false, msg: 'Pasta inválida.' };
  const d = path.resolve(p), lista = _ignoradas();
  if (!on) {
    const resto = lista.filter((x) => x.toLowerCase() !== d.toLowerCase());
    if (resto.length === lista.length) return { ok: true, msg: 'Essa pasta não estava sendo ignorada.' };
    config().set('galeria.pastasIgnoradas', resto);
    const r = _raizDe(d); if (r) indexarPasta(r);
    return { ok: true, msg: 'A pasta “' + (path.basename(d) || d) + '” volta a ser lida.' };
  }
  if (_pastas().some((r) => path.resolve(r).toLowerCase() === d.toLowerCase())) return { ok: false, msg: 'Essa é uma das pastas da Galeria. Para tirar ela inteira, use Remover na lista de pastas.' };
  if (!_raizDe(d)) return { ok: false, msg: 'Essa pasta não está dentro de nenhuma pasta da Galeria.' };
  if (lista.some((x) => _dentro(d, x))) return { ok: true, n: 0, msg: 'Essa pasta já está sendo ignorada.' };
  config().set('galeria.pastasIgnoradas', lista.filter((x) => !_dentro(x, d)).concat([d]));
  const n = _tiraDentro([d]);
  _memoLimpa(); _avisa('itens');
  return { ok: true, n, msg: (n ? _imgs(n) + ' da Galeria. ' : '') + 'A pasta “' + (path.basename(d) || d) + '” não será mais lida; os arquivos continuam lá.' };
}
/** Liga/desliga "não ler pastas ocultas do Windows". Ligando, o que estava nelas sai da Galeria agora. */
async function ignorarOcultas(on) {
  config().set('galeria.ignorarOcultas', !!on);
  _ocultasCache.clear();
  if (!on) { for (const r of _pastas()) indexarPasta(r); return { ok: true, ligado: false, msg: 'As pastas ocultas voltam a ser lidas.' }; }
  const dirs = [];
  for (const r of _pastas()) if (fs.existsSync(r)) dirs.push(...await _ocultasDoWindows(path.resolve(r)));
  const n = dirs.length ? _tiraDentro(dirs) : 0;
  _memoLimpa(); _avisa('itens');
  return { ok: true, ligado: true, n, msg: n ? _imgs(n) + ' da Galeria (estavam em pastas ocultas).' : 'Pastas ocultas não serão lidas.' };
}
const _arqOcultas = () => path.join(banco.dir(), 'ocultas.json');
let _ocultas = null;   // Map id -> quando foi ocultada
function _ocultasMapa() {
  if (!_ocultas) {
    const o = require('../../dados').ler(_arqOcultas(), null);
    _ocultas = new Map(o && typeof o === 'object' && !Array.isArray(o) ? Object.entries(o).filter(([, v]) => typeof v === 'number') : []);
  }
  return _ocultas;
}
const _naoOculta = (i) => !_ocultasMapa().has(i.id);
/** Tira imagens da Galeria sem mexer nos arquivos (on=false: mostra de novo). Continua assim depois de reler a pasta. */
function ocultar(ids, on = true) {
  const m = _ocultasMapa();
  let n = 0;
  for (const id of [].concat(ids || []).map(String)) {
    if (on) { if (!m.has(id) && banco.pega(id)) { m.set(id, Date.now()); n++; } }
    else if (m.delete(id)) n++;
  }
  if (n) { require('../../dados').gravar(_arqOcultas(), Object.fromEntries(m)); _memoLimpa(); _avisa('itens'); }
  const q = n === 1 ? '1 imagem' : n + ' imagens';
  return { ok: true, n, msg: !n ? 'Nada mudou.' : on ? q + ' fora da Galeria. Os arquivos continuam na pasta; dá para ver em “Ocultas”.' : q + ' de volta na Galeria.' };
}

/* Pastas baixadas pela extensão do Pinterest trazem _pins-001.json... com título, descrição e link de cada pin
 * (o arquivo de imagem se chama <id do pin>.<ext>). Lido uma vez por pasta e guardado enquanto não mudar. */
const _pinsCache = new Map();   // pasta -> { chave, mapa: Map(id -> pin), perfil }
/** Os _pins-NNN.json de uma pasta (ou null se ela não tiver). perfil = download do perfil inteiro (pins com "pasta"). */
const _lsPins = new Map();   // pasta -> { t, arquivos }: a listagem vale por 15 s (indexar 50 mil imagens não relista a mesma pasta a cada uma)
function _pinsDaPasta(dir) {
  let arquivos;
  const l = _lsPins.get(dir);
  if (l && Date.now() - l.t < 15000) arquivos = l.arquivos;
  else {
    try { arquivos = fs.readdirSync(dir).filter((f) => /^_pins-\d{3}\.json$/i.test(f)).sort(); } catch (_) { arquivos = []; }
    if (_lsPins.size > 5000) _lsPins.clear();
    _lsPins.set(dir, { t: Date.now(), arquivos });
  }
  if (!arquivos.length) return null;
  const pronto = _pinsCache.get(dir);
  if (pronto && Date.now() - pronto.t < 15000) return pronto;   // conferido agora há pouco
  let chave = '';
  try { chave = arquivos.map((f) => f + ':' + fs.statSync(path.join(dir, f)).mtimeMs).join('|'); } catch (_) {}
  let c = _pinsCache.get(dir);
  if (!c || c.chave !== chave) {
    const mapa = new Map();
    let comPasta = 0;
    for (const f of arquivos) {
      try { const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); for (const p of (j && j.pins) || []) if (p && p.id) { mapa.set(String(p.id), p); if (p.pasta) comPasta++; } } catch (_) {}
    }
    c = { chave, mapa, perfil: comPasta > 0 }; _pinsCache.set(dir, c);
  }
  c.t = Date.now();
  return c;
}
function _pinDoArquivo(arq) {
  const nome = path.parse(arq).name;
  if (!/^\d{6,22}$/.test(nome)) return null;
  // o _pins fica na pasta da coleção; com seções, a imagem está uma subpasta abaixo
  const d1 = path.dirname(arq), d2 = path.dirname(d1), d3 = path.dirname(d2);
  for (const dir of [d1, d2, d3]) {   // perfil inteiro: <usuário>/_pins + <pasta>/<seção>/imagem
    const c = _pinsDaPasta(dir);
    const p = c && c.mapa.get(nome);
    if (p) return p;
  }
  return null;
}

/* Nome de um pin: o título; sem título (muito comum no Pinterest), o começo da descrição; sem nada, "pasta · seção". */
function _nomePin(pin) {
  const t = String(pin.titulo || '').trim();
  if (t) return t.slice(0, 200);
  const d = String(pin.desc || '').replace(/\s+/g, ' ').trim();
  if (d) { if (d.length <= 80) return d; const c = d.slice(0, 80); const k = c.lastIndexOf(' '); return (k > 40 ? c.slice(0, k) : c) + '…'; }
  return [pin.pasta, pin.secao].filter(Boolean).map(String).join(' · ');
}
const _nomeEhNumero = (n) => /^\d{6,22}$/.test(String(n || ''));
/** Itens do Pinterest indexados com o número do pin como nome ganham um nome legível (roda no início). */
function _renomeiaPins() {
  let n = 0;
  for (const i of banco.todos()) {
    if (!i.pin || !_nomeEhNumero(i.nome)) continue;
    const novo = _nomePin({ titulo: '', desc: i.nota, pasta: i.pastaPin, secao: i.secaoPin });
    if (novo && novo !== i.nome) { i.nome = novo; banco.poe(i); n++; }
  }
  return n;
}

/** Põe título, descrição, link e pasta do Pinterest numa imagem indexada (só preenche o que está vazio). */
function _aplicaPin(item, pin) {
  if (_nomeEhNumero(item.nome) || !item.nome) { const nm = _nomePin(pin); if (nm) item.nome = nm; }
  if (pin.desc && !String(item.nota || '').trim()) item.nota = String(pin.desc).slice(0, 4000);
  if (!item.url) item.url = String(pin.link || pin.pin || '');
  item.pin = String(pin.pin || '');
  if (pin.secao) item.secaoPin = String(pin.secao);
  if (pin.pasta) item.pastaPin = String(pin.pasta);
  const t = [pin.pasta, pin.secao].filter(Boolean).map((x) => String(x).toLowerCase().trim().slice(0, 60));
  if (t.length) item.tagsAuto = [...new Set(t)];
  if ((pin.desc || pin.titulo) && !item.descPin) item.descPin = [pin.titulo, pin.desc].filter(Boolean).join(' — ').slice(0, 400);
}
/**
 * Imagens do Pinterest que entraram só com o número (o _pins-NNN.json delas ainda não existia, ou a extensão
 * não gravou todos) ganham nome, descrição e link quando o arquivo aparece. Roda no início, no fim de cada
 * indexação e quando um _pins-NNN.json muda.
 */
function _recuperaPins() {
  let n = 0;
  for (const i of banco.todos()) {
    if (i.fonte !== 'pasta' || i.pin || !i.path || !_nomeEhNumero(path.parse(i.path).name)) continue;
    const pin = _pinDoArquivo(i.path);
    if (!pin) continue;
    _aplicaPin(i, pin);
    banco.poe(i); n++;
  }
  return n;
}

/* "Tag automática por pasta" (como no Eagle): os nomes das pastas entre a raiz e a imagem viram tags.
 * Pastas de organização genéricas (Pinterest, Downloads, ano/número solto) ficam de fora. */
const _PASTA_GENERICA = /^(pinterest|downloads?|imagens?|images?|pictures|fotos?|novo|nova|new|misc|outros|\d{1,4})$/i;
function _tagsDaPasta(arq, raiz) {
  const rel = path.relative(raiz, path.dirname(arq));
  if (!rel || rel.startsWith('..')) return [];
  const partes = rel.split(path.sep);
  const tags = [];
  let dir = raiz;
  for (const x of partes) {
    dir = path.join(dir, x);
    const c = _pinsDaPasta(dir);
    if (c && c.perfil) continue;   // pasta do perfil inteiro baixado do Pinterest (o nome de usuário): vale para tudo, não filtra nada
    const t = x.toLowerCase().trim();
    if (t && !_PASTA_GENERICA.test(t)) tags.push(t.slice(0, 60));
  }
  return [...new Set(tags)].slice(-4);
}

async function _processa(arq, raiz) {
  _processa.novo = false; _processa.mp = 0;   // quem chamou sabe se foi lida de verdade (e o tamanho) para o ritmo
  let st;
  try { st = await fs.promises.stat(arq); } catch (_) { return null; }
  if (!st.size) return null;
  const id = _idPasta(arq);
  const ant = banco.pega(id);
  const mtime = Math.round(st.mtimeMs);
  if (ant && ant.mtime === mtime && ant.tam === st.size && (ant.semMini || fs.existsSync(banco.miniaturaPath(id)))) {
    const ta = ant.pastaPin ? ant.tagsAuto : _tagsDaPasta(arq, raiz);
    if (ant.raiz !== raiz || !Array.isArray(ant.tagsAuto) || String(ta) !== String(ant.tagsAuto)) { ant.raiz = raiz; ant.tagsAuto = ta || []; banco.poe(ant); }
    return id;
  }
  const ehVideo = _vid().EXT_VID.test(arq);
  let dim = ehVideo ? null : img.dimensoes(arq), mini = null, dur = 0;
  _processa.novo = true;
  if (ehVideo) {   // um quadro, o tamanho e a duração numa chamada só do ffmpeg
    const q = await _vid().quadro(arq, 320);
    if (q.jpg) { const ni = require('electron').nativeImage.createFromBuffer(q.jpg); if (ni && !ni.isEmpty()) mini = ni; }
    if (q.w && q.h) dim = { w: q.w, h: q.h }; else if (mini) dim = mini.getSize() && { w: mini.getSize().width, h: mini.getSize().height };
    dur = q.dur || 0;
  }
  _processa.mp = dim ? (dim.w * dim.h) / 1e6 : 0;
  if (!ehVideo) mini = await img.miniatura(arq, 320);
  let an = { hash: null, cores: [] };
  if (mini) {
    try { await fs.promises.writeFile(banco.miniaturaPath(id), mini.toJPEG(82)); } catch (_) {}
    an = img.analisa(mini);
  }
  const p = path.parse(arq);
  const item = Object.assign({ tags: [], nota: '', estrelas: 0, colecoes: [], ia: null, add: Date.now() }, ant || {}, {
    id, fonte: 'pasta', path: arq, raiz, nome: ant && ant.pin ? ant.nome : p.name, ext: p.ext.slice(1).toLowerCase(),
    w: dim ? dim.w : (ant && ant.w) || 0, h: dim ? dim.h : (ant && ant.h) || 0,
    tam: st.size, mtime, hash: an.hash, cores: an.cores, semMini: !mini
  });
  if (ehVideo) { item.video = true; item.dur = dur; } else { delete item.video; delete item.dur; }
  item.tagsAuto = _tagsDaPasta(arq, raiz);
  if (!ant) {   // imagem nova vinda do Pinterest: título vira o nome, descrição vira a nota, link do pin fica guardado
    const pin = _pinDoArquivo(arq);
    if (pin) {
      _aplicaPin(item, pin);
    }
  }
  // o conteúdo mudou de verdade (hash bem diferente): a marcação antiga da IA não vale mais
  if (ant && ant.ia && ant.hash && an.hash && img.hamming(ant.hash, an.hash) > 10) { item.ia = null; banco.tiraVetor(id); }
  banco.poe(item);
  return id;
}

function indexarPasta(raiz, opc = {}) {
  raiz = path.resolve(raiz);
  if (_indexando.has(raiz)) { _deNovo.add(raiz); return _indexando.get(raiz); }
  const pr = (async () => {
    const vistos = new Set();
    let feitos = 0, novos = 0, completo = true;
    const v0 = banco.versao();
    _comVideos = _vid().ligado();
    /* rápido (padrão): subpastas que não mudaram desde a última vez são puladas. Completo: "Reindexar" */
    const antes = opc.completo ? null : _datasDe(raiz);
    const agora = {};
    let porPasta = null;
    _progresso = { raiz, feitos: 0, novos: 0, pausado: _pausado };
    _avisa('progresso');
    try {
      if (!fs.existsSync(raiz)) { completo = false; return { ok: false, msg: 'A pasta não existe mais: ' + raiz }; }
      const fora = await _filtroFora(raiz);
      for await (const arq of _anda(raiz, antes, agora, fora)) {
        if (arq && arq.pulou) {
          if (!porPasta) { porPasta = new Map(); for (const i of banco.todos()) if (i.fonte === 'pasta' && i.raiz === raiz && i.path) { const k = path.dirname(i.path).toLowerCase(); if (!porPasta.has(k)) porPasta.set(k, []); porPasta.get(k).push(i.id); } }
          for (const id of porPasta.get(arq.pulou.toLowerCase()) || []) vistos.add(id);
          continue;
        }
        const t0 = Date.now();
        const id = await _processa(arq, raiz);
        if (id) vistos.add(id);
        if (_processa.novo) { novos++; await _ritmo(_processa.mp, Date.now() - t0); }
        if (++feitos % 20 === 0) { _progresso = { raiz, feitos, novos, pausado: _pausado }; _avisa('progresso'); await new Promise((r) => setImmediate(r)); }
      }
    } catch (e) { completo = false; console.error('[galeria] indexar', raiz, e && e.message); }
    finally {
      if (completo) for (const i of banco.todos()) if (i.fonte === 'pasta' && i.raiz === raiz && !vistos.has(i.id)) banco.tira(i.id);
      if (completo) { if (_comVideos) agora.__videos = 1; _guardaDatas(raiz, agora); }
      _indexando.delete(raiz);
      _progresso = _indexando.size ? _progresso : null;
      try { _recuperaPins(); } catch (_) {}
      _avisa(banco.versao() !== v0 ? 'itens' : 'progresso');   // nada mudou: a grade não recarrega
      _agendaVetores();
      try { require('./marcador').acorda(); } catch (_) {}
      if (_deNovo.delete(raiz)) setTimeout(() => indexarPasta(raiz), 1000);
    }
    return { ok: true, n: vistos.size };
  })();
  _indexando.set(raiz, pr);
  return pr;
}

function _vigia(raiz) {
  if (_watchers.has(raiz)) return;
  try {
    const w = fs.watch(raiz, { recursive: true }, (_ev, nome) => {
      if (nome && /(^|[\\/])_pins-\d{3}\.json$/i.test(String(nome))) {   // informações dos pins chegaram: nomeia as que estão só com número
        clearTimeout(_timerPins);
        _timerPins = setTimeout(() => {
          _lsPins.clear(); for (const c of _pinsCache.values()) c.t = 0;   // relê as listagens agora, sem esperar os 15 s
          try { if (_recuperaPins()) _avisa('itens'); } catch (_) {}
        }, 5000);
        return;
      }
      if (nome && !img.EXT_IMG.test(String(nome)) && !(_comVideos && _vid().EXT_VID.test(String(nome)))) return;
      clearTimeout(_timersPasta.get(raiz));
      _timersPasta.set(raiz, setTimeout(() => indexarPasta(raiz), 4000));
    });
    w.on('error', () => { try { w.close(); } catch (_) {} _watchers.delete(raiz); });
    _watchers.set(raiz, w);
  } catch (_) { /* pasta de rede ou sem permissão: fica só a reindexação manual */ }
}

async function adicionarPasta(p) {
  const raiz = path.resolve(String(p || ''));
  if (!p || !fs.existsSync(raiz) || !fs.statSync(raiz).isDirectory()) return { ok: false, msg: 'Pasta inválida.' };
  const lista = _pastas().map((x) => path.resolve(x));
  if (lista.some((x) => x.toLowerCase() === raiz.toLowerCase())) return { ok: true, msg: 'Essa pasta já está na galeria.', raiz };
  if (lista.some((x) => raiz.toLowerCase().startsWith(x.toLowerCase() + path.sep))) return { ok: false, msg: 'Essa pasta já está dentro de outra pasta da galeria.' };
  config().set('galeria.pastas', lista.concat([raiz]));
  _vigia(raiz);
  indexarPasta(raiz);
  return { ok: true, raiz };
}

/* ---- a pasta mudou de lugar (formatou o PC, trocou de disco, renomeou): tags, notas, estrelas, coleções e o que a IA
 *      marcou passam para os arquivos no caminho novo. Só leva o que existe no lugar novo; o resto fica como estava. ---- */
function _relDentro(raiz, arq) { const r = path.relative(raiz, arq); return !r || r.startsWith('..') || path.isAbsolute(r) ? null : r; }
async function mudarPasta(antiga, nova) {
  antiga = path.resolve(String(antiga || '')); nova = path.resolve(String(nova || ''));
  if (!fs.existsSync(nova) || !fs.statSync(nova).isDirectory()) return { ok: false, msg: 'Pasta nova inválida.' };
  const al = antiga.toLowerCase(), nl = nova.toLowerCase();
  if (al === nl) return { ok: false, msg: 'É a mesma pasta.' };
  const outras = _pastas().map((x) => path.resolve(x)).filter((x) => x.toLowerCase() !== al);
  if (outras.some((x) => x.toLowerCase() === nl)) return { ok: false, msg: 'Essa pasta já está na galeria.' };
  if (outras.some((x) => nl.startsWith(x.toLowerCase() + path.sep))) return { ok: false, msg: 'Essa pasta já está dentro de outra pasta da galeria.' };
  const vi = (() => { try { return require('./vetImg'); } catch (_) { return null; } })();
  const mapa = new Map();
  let faltam = 0, k = 0;
  for (const i of banco.todos()) {
    if (i.fonte !== 'pasta' || !i.path || String(i.raiz || '').toLowerCase() !== al) continue;
    const rel = _relDentro(antiga, i.path);
    if (!rel) continue;
    const np = path.join(nova, rel);
    if (!fs.existsSync(np)) { faltam++; continue; }
    const nid = _idPasta(np);
    if (banco.renomeia(i.id, nid, { path: np, raiz: nova })) { mapa.set(i.id, nid); try { if (vi) vi.renomeia(i.id, nid); } catch (_) {} }
    if (++k % 500 === 0) await new Promise((r) => setImmediate(r));
  }
  /* o Board guarda ids; a pasta de entrada e a lista de pastas guardam o caminho */
  try { const b = config().get('galeria.board', []); if (Array.isArray(b) && b.some((id) => mapa.has(id))) config().set('galeria.board', b.map((id) => mapa.get(id) || id)); } catch (_) {}
  try { const pe = String(config().get('galeria.pastaEntrada', '') || ''); const r = pe && (pe.toLowerCase() === al ? '' : _relDentro(antiga, pe)); if (pe && r !== null) config().set('galeria.pastaEntrada', r ? path.join(nova, r) : nova); } catch (_) {}
  const lista = _pastas().map((x) => path.resolve(x));
  const ja = lista.some((x) => x.toLowerCase() === al);
  config().set('galeria.pastas', ja ? lista.map((x) => (x.toLowerCase() === al ? nova : x)) : lista.concat([nova]));
  const w = _watchers.get(antiga); if (w) { try { w.close(); } catch (_) {} _watchers.delete(antiga); }
  _guardaDatas(antiga, null);
  if (faltam) {   // as que não estavam no lugar novo continuam com a pasta antiga (não se perdem; somem se a pasta antiga for tirada)
    console.log('[galeria] mudar pasta: ' + faltam + ' imagens não estavam no lugar novo');
  }
  console.log('[galeria] pasta mudou de lugar: ' + antiga + ' → ' + nova + ' (' + mapa.size + ' imagens levadas)');
  _vigia(nova);
  _avisa('itens');
  indexarPasta(nova);
  return { ok: true, raiz: nova, levadas: mapa.size, faltam };
}
/* ao adicionar uma pasta: ela parece ser uma pasta da galeria que sumiu do lugar antigo? (mesmos arquivos, mesmo tamanho) */
function pastaOrfaParecida(nova) {
  nova = path.resolve(String(nova || ''));
  if (!fs.existsSync(nova)) return null;
  const porRaiz = new Map();
  for (const i of banco.todos()) {
    if (i.fonte !== 'pasta' || !i.raiz || !i.path) continue;
    const k = i.raiz.toLowerCase();
    let g = porRaiz.get(k);
    if (!g) { g = { raiz: i.raiz, itens: [] }; porRaiz.set(k, g); }
    g.itens.push(i);
  }
  let melhor = null;
  for (const g of porRaiz.values()) {
    if (g.raiz.toLowerCase() === nova.toLowerCase() || fs.existsSync(g.raiz)) continue;   // só pastas que sumiram
    const amostra = g.itens.length <= 40 ? g.itens : Array.from({ length: 40 }, (_, j) => g.itens[Math.floor(j * g.itens.length / 40)]);
    let bate = 0;
    for (const i of amostra) {
      const rel = _relDentro(g.raiz, i.path);
      if (!rel) continue;
      try { const st = fs.statSync(path.join(nova, rel)); if (!i.tam || st.size === i.tam) bate++; } catch (_) {}
    }
    const nota = bate / amostra.length;
    if (bate >= Math.min(3, amostra.length) && nota >= 0.5 && (!melhor || nota > melhor.nota)) melhor = { antiga: g.raiz, n: g.itens.length, nota };
  }
  return melhor;
}

function removerPasta(p) {
  const raiz = path.resolve(String(p || ''));
  _guardaDatas(raiz, null);
  config().set('galeria.pastas', _pastas().filter((x) => path.resolve(x).toLowerCase() !== raiz.toLowerCase()));
  const w = _watchers.get(raiz); if (w) { try { w.close(); } catch (_) {} _watchers.delete(raiz); }
  let n = 0;
  for (const i of banco.todos()) if (i.fonte === 'pasta' && i.raiz && i.raiz.toLowerCase() === raiz.toLowerCase()) { banco.tira(i.id); n++; }
  _avisa('itens');
  return { ok: true, removidos: n };
}

function reindexar() {
  for (const r of _pastas()) indexarPasta(r, { completo: true });   // botão "Reindexar": confere arquivo por arquivo
  sincronizarEagle();
  return { ok: true };
}

/* ---------------- Eagle ---------------- */

function _hexRgb(c) {
  if (!Array.isArray(c) || c.length < 3) return null;
  return '#' + c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(+v || 0))).toString(16).padStart(2, '0')).join('');
}

function sincronizarEagle() {
  if (config().get('galeria.eagle', true) === false) return Promise.resolve({ ok: false, msg: 'Integração com o Eagle desligada.' });
  if (_eagleSync) return _eagleSync;
  _eagleSync = (async () => {
    try {
      const st = await eagle.status();
      _eagleUlt = st;
      _avisa('eagle');
      if (!st.online) return { ok: false, msg: st.msg };
      try { const pf = await eagle.pastas(); if (pf.ok) _eaglePastas = pf.pastas; } catch (_) {}
      const nomeE = new Map(_eaglePastas.map((f) => [f.id, f]));
      const tagsDasPastasE = (ids) => {
        const out = [];
        for (const id of ids || []) { let f = nomeE.get(id); while (f) { out.push(f.nome.toLowerCase().trim().slice(0, 60)); f = f.pai ? nomeE.get(f.pai) : null; } }
        return [...new Set(out)].filter((x) => x && !_PASTA_GENERICA.test(x)).slice(0, 6);
      };
      const vistos = new Set();
      let offset = 0, completo = false, novos = 0;
      for (let pag = 0; pag < 100; pag++) {
        const r = await eagle.listar({ limit: 500, offset });
        if (!r.ok) break;
        for (const e of r.itens) {
          if (!e || !e.id || e.isDeleted) continue;
          const id = 'e_' + e.id;
          vistos.add(id);
          const ant = banco.pega(id);
          const mtime = +e.modificationTime || +e.lastModified || 0;
          const cores = (Array.isArray(e.palettes) ? e.palettes : []).map((p) => ({ c: _hexRgb(p && p.color), r: Math.round(((+p.ratio || 0) > 1 ? (+p.ratio) / 100 : (+p.ratio || 0)) * 100) / 100 })).filter((c) => c.c).slice(0, 5);
          const item = Object.assign({ colecoes: [], ia: null, add: mtime || Date.now() }, ant || {}, {
            id, fonte: 'eagle', eid: e.id, nome: String(e.name || ''), ext: String(e.ext || '').toLowerCase(),
            w: +e.width || 0, h: +e.height || 0, tam: +e.size || 0, mtime,
            tags: Array.isArray(e.tags) ? e.tags.map(String) : [], nota: String(e.annotation || ''), estrelas: +e.star || 0,
            url: String(e.url || ''), pastasEagle: Array.isArray(e.folders) ? e.folders : [], cores: cores.length ? cores : ((ant && ant.cores) || []),
            tagsAuto: tagsDasPastasE(e.folders)
          });
          if (!ant || !ant.hash || ant.mtime !== mtime) {
            item._arqO = null; item._arqM = null;
            const m = miniaturaDoItem(item);
            if (m) item.hash = img.analisa(m).hash;
            if (!ant) novos++;
          }
          banco.poe(item);
        }
        offset += r.itens.length;
        if (r.itens.length < 500) { completo = true; break; }
        await new Promise((res) => setImmediate(res));
      }
      if (completo) for (const i of banco.todos()) if (i.fonte === 'eagle' && !vistos.has(i.id)) banco.tira(i.id);
      _avisa('itens');
      _agendaVetores();
      try { require('./marcador').acorda(); } catch (_) {}
      return { ok: true, n: vistos.size, novos };
    } catch (e) {
      console.error('[galeria] eagle', e && e.message);
      return { ok: false, msg: 'Não consegui ler o Eagle.' };
    } finally { _eagleSync = null; }
  })();
  return _eagleSync;
}

/** NativeImage pequena de um item do Eagle (a miniatura que o próprio Eagle gera). */
function miniaturaDoItem(i) {
  try {
    const { nativeImage } = require('electron');
    const a = _eagleArquivos(i);
    const p = a.miniatura || (a.original && /\.(png|jpe?g)$/i.test(a.original) ? a.original : null);
    if (!p) return null;
    const m = nativeImage.createFromPath(p);
    return m && !m.isEmpty() ? m : null;
  } catch (_) { return null; }
}

/* ---------------- vetores de sentido ---------------- */

const _hashTxt = (t) => crypto.createHash('md5').update(t).digest('hex').slice(0, 10);

function _agendaVetores() {
  clearTimeout(_vetTimer);
  _vetTimer = setTimeout(() => { vetorizar().catch(() => {}); }, 2000);
}
let _vetRodando = false;
async function vetorizar() {
  if (_vetRodando) return;
  const m = ml();
  if (!m.isReady || !m.isReady()) return;
  _vetRodando = true;
  try {
    let n = 0, k = 0;
    let fimM = require('./lentidao').medir('vetores: varredura');
    for (const i of banco.todos()) {
      if (++k % 2000 === 0) { fimM(); await new Promise((r) => setImmediate(r)); fimM = require('./lentidao').medir('vetores: varredura'); }   // 50 mil imagens: em pedaços, sem travar a busca
      const t = textoSentido(i);
      if (!t || t.length < 3) continue;
      const h = _hashTxt(t);
      if (i.vtxt === h && banco.temVetor(i.id)) continue;
      fimM();
      const v = await m.embed(t);
      fimM = require('./lentidao').medir('vetores: varredura');
      if (!v) break;            // modelo foi descarregado no meio
      banco.poeVetor(i.id, v);
      i.vtxt = h; banco.poe(i);
      if (++n % 10 === 0) await new Promise((r) => setTimeout(r, 30));
    }
    fimM(n ? n + ' novos' : '');
    if (n) _avisa('ia');
  } finally { _vetRodando = false; }
}

/* ---------------- busca ---------------- */

function _comSubpastas(id) {
  const ids = new Set([String(id)]);
  let mudou = true;
  while (mudou) { mudou = false; for (const f of _eaglePastas) if (f.pai && ids.has(f.pai) && !ids.has(f.id)) { ids.add(f.id); mudou = true; } }
  return ids;
}
function _pastasEagleComContagem() {
  const doEagle = banco.todos().filter((i) => i.fonte === 'eagle' && (i.pastasEagle || []).length);
  return _eaglePastas.map((f) => {
    const ids = _comSubpastas(f.id);
    let n = 0;   // cada imagem conta uma vez, mesmo estando em duas subpastas
    for (const i of doEagle) if (i.pastasEagle.some((x) => ids.has(x))) n++;
    return { id: f.id, nome: f.nome, nivel: f.nivel || 0, pai: f.pai || null, n };
  });
}

/* "Esconder conteúdo adulto" (desligado por padrão): some com o que o WD Tagger classificou como questionável ou explícito.
 * Imagem sem essa classificação (marcada antes do WD, ou por outra IA) nunca é escondida. */
const _escondeAdulto = () => config().get('galeria.esconderAdulto', false) === true;
const _adulta = (i) => !!(i.ia && (i.ia.classe === 'questionavel' || i.ia.classe === 'explicito'));
function esconderAdulto(on) { config().set('galeria.esconderAdulto', !!on); _avisa('itens'); return { ok: true, esconder: !!on }; }

const _extN = (e) => { e = String(e || '').toLowerCase().replace(/^\./, ''); return e === 'jpeg' || e === 'jfif' ? 'jpg' : e; };
/** Retrato / paisagem / quadrado (até 10% de diferença entre os lados conta como quadrado). Sem medidas: null. */
function _formatoDe(i) {
  if (!i.w || !i.h) return null;
  const r = i.w / i.h;
  return r > 1.1 ? 'paisagem' : r < 1 / 1.1 ? 'retrato' : 'quadrado';
}
/** Ordem aleatória que não muda entre uma página e outra (mesma semente = mesma ordem). */
function _embaralha(lista, semente) {
  const k = String(semente >>> 0);
  const h = (id) => { let x = 2166136261; const t = k + ':' + id; for (let j = 0; j < t.length; j++) { x ^= t.charCodeAt(j); x = Math.imul(x, 16777619); } return x >>> 0; };
  return lista.map((i) => [h(i.id), i]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
}

function _filtra(q) {
  const adulto = _escondeAdulto();
  const fonte = q.fonte === 'pasta' || q.fonte === 'eagle' ? q.fonte : null;
  const raiz = q.raiz ? path.resolve(q.raiz).toLowerCase() : null;
  const sub = q.subpasta ? path.resolve(q.subpasta).toLowerCase() + path.sep : null;
  const tag = q.tag ? _norm(q.tag) : null;
  const atual = (t) => _norm(tg().troca(t) || t);
  const com = (Array.isArray(q.tags) ? q.tags : []).map(atual).filter(Boolean);       // estas tags (todas, ou qualquer uma)
  const sem = (Array.isArray(q.semTags) ? q.semTags : []).map(atual).filter(Boolean); // nenhuma destas
  const qualquer = q.tagsModo === 'qualquer';
  const est = +q.estrelas || 0;
  const pastasE = q.pastaEagle ? _comSubpastas(q.pastaEagle) : null;   // pasta do Eagle inclui as subpastas dela
  const board = q.board ? new Set(require('./board').lista()) : null;
  const ocultas = _ocultasMapa(), soOcultas = q.ocultas === true;   // vista "Ocultas": só elas; nas outras, nunca
  /* filtros do "Filtrar": formato, tamanho mínimo (lado maior), tipo de arquivo e de quando é */
  const formato = ['retrato', 'paisagem', 'quadrado'].includes(q.formato) ? q.formato : null;
  const minLado = Math.max(0, +q.minLado || 0);
  const exts = q.ext ? new Set([].concat(q.ext).map(_extN).filter(Boolean)) : null;
  const desde = +q.desde > 0 ? Date.now() - (+q.desde) * 86400000 : 0;
  return banco.todos().filter((i) => {
    if (soOcultas ? !ocultas.has(i.id) : ocultas.has(i.id)) return false;
    if (adulto && _adulta(i)) return false;
    if (formato && _formatoDe(i) !== formato) return false;
    if (minLado && Math.max(i.w || 0, i.h || 0) < minLado) return false;
    if (exts && !exts.has(_extN(i.ext))) return false;
    if (desde && (i.add || 0) < desde) return false;
    if (board && !board.has(i.id)) return false;
    if (fonte && i.fonte !== fonte) return false;
    if (raiz && !(i.raiz && i.raiz.toLowerCase() === raiz)) return false;
    if (sub && !(i.path && i.path.toLowerCase().startsWith(sub))) return false;   // uma subpasta (vista Pastas, 27/12)
    if (pastasE && !(i.pastasEagle || []).some((f) => pastasE.has(f))) return false;
    if (q.colecao && !(i.colecoes || []).includes(q.colecao)) return false;
    if (q.estilo && !require('./estilos').tem(i.id, String(q.estilo))) return false;   // categoria Estilo (CLIP)
    if (q.animado === true && i.animado !== true) return false;   // aba GIFs: só os que mexem
    if (q.video === true && !i.video) return false;   // aba Vídeos (28/12)
    if (tag || com.length || sem.length) {
      const ts = new Set(tg().tagsDe(i).map(_norm));
      if (tag && !ts.has(atual(tag))) return false;
      if (com.length && (qualquer ? !com.some((t) => ts.has(t)) : !com.every((t) => ts.has(t)))) return false;
      for (const t of sem) if (ts.has(t)) return false;
    }
    if (est && (i.estrelas || 0) < est) return false;
    if (q.tipo && !(i.ia && _norm(i.ia.tipo) === _norm(q.tipo))) return false;
    if (q.semTag && ((i.tags || []).length || i.ia)) return false;
    if (q.cor && !(i.cores || []).some((c) => c.r >= 0.08 && img.distCor(c.c, q.cor) <= 70)) return false;
    return true;
  });
}

/* singular de uma palavra em português (só para comparar): bocas→boca, mãos→mao, ações→acao, animais→animal */
function _sing(t) {
  if (t.length > 4 && /(oes|aes)$/.test(t)) return t.slice(0, -3) + 'ao';
  if (t.length > 4 && /ais$/.test(t)) return t.slice(0, -3) + 'al';
  if (t.length > 4 && /eis$/.test(t)) return t.slice(0, -3) + 'el';
  if (t.length > 3 && /ns$/.test(t)) return t.slice(0, -2) + 'm';
  if (t.length > 3 && /s$/.test(t) && !/ss$/.test(t)) return t.slice(0, -1);
  return t;
}
/* a palavra em inglês de cada palavra da busca ("boca" → "mouth"), pelo dicionário tirado das marcações (só as de uma
 * palavra, para casar com as tags em inglês). Guardado por busca. */
let _altsMemo = { k: '', v: [] };
function _alts(qtoks) {
  const k = qtoks.join(' ');
  if (_altsMemo.k === k) return _altsMemo.v;
  const v = qtoks.map((q) => { let e = ''; try { e = _norm(traduzTag(q)).trim(); } catch (_) {} return e && !/\s/.test(e) && e !== q && e.length >= 3 ? e : ''; });
  _altsMemo = { k, v };
  return v;
}
function _textScore(qtoks, qstr, t) {
  if (!qtoks.length) return 0;
  const alts = _alts(qtoks);
  let bate = 0;
  for (let k = 0; k < qtoks.length; k++) {
    const q = qtoks[k], qs = _sing(q), en = alts[k];
    if (t.toks.some((x) => x.startsWith(q) || (qs !== q && qs.length >= 3 && x.startsWith(qs)) || (q.length >= 4 && x.length >= 4 && q.startsWith(x)) || (en && x === en))) bate++;
  }
  let s = bate / qtoks.length;
  if (qstr.length >= 4 && t.str.includes(qstr)) s = Math.min(1, s + 0.2);
  return s;
}
/* Onde as palavras de cada imagem estão (para a ordem): nome do arquivo, tags inteiras (pt e en) e palavras das tags.
 * Montado só para as imagens que entraram no resultado, e guardado junto com o resto do _tok. */
function _pesosDe(t) {
  if (t.pes) return t.pes;
  const i = t.o, ia = i.ia || {};
  const tags = [...tg().tagsDe(i), ...(ia.en || [])].map((x) => _norm(x).replace(/[_-]+/g, ' ').trim()).filter(Boolean);
  const tagTok = new Set();
  for (const x of tags.concat((ia.sin || []).map((y) => _norm(y)))) for (const w of _toks(x)) tagTok.add(w);
  t.pes = { nome: new Set(_toks(_norm(i.nome))), inteira: new Set(tags), tagTok };
  return t.pes;
}
/** Peso do texto para a ORDEM (0–1): o principal primeiro. Palavra no nome do arquivo ou numa tag que é só ela (pt
 * ou a tradução em inglês) = 1; dentro de uma tag maior ("boca aberta") = 0,7; só na descrição = 0,45. Antes tudo
 * que tinha a palavra em algum lugar valia o mesmo, e "boca aberta" num personagem qualquer empatava com estudo de boca. */
function _pesoTexto(qtoks, qstr, t) {
  if (!qtoks.length) return 0;
  const P = _pesosDe(t), alts = _alts(qtoks);
  let soma = 0;
  for (let k = 0; k < qtoks.length; k++) {
    const q = qtoks[k], qs = _sing(q), en = alts[k];
    const igual = (x) => x === q || x === qs || (x.length > q.length && x.startsWith(q) && x.length - q.length <= 2) || (qs.length >= 3 && x.length > qs.length && x.startsWith(qs) && x.length - qs.length <= 2);
    let w = 0;
    if (P.inteira.has(q) || P.inteira.has(qs)) w = 1;
    else if ([...P.nome].some(igual)) w = 1;
    else if (en && P.inteira.has(en)) w = 0.95;
    else if ([...P.tagTok].some(igual)) w = 0.7;
    else if (en && P.tagTok.has(en)) w = 0.65;
    else if (t.toks.some((x) => x.startsWith(q) || (qs !== q && qs.length >= 3 && x.startsWith(qs)) || (q.length >= 4 && x.length >= 4 && q.startsWith(x)) || (en && x === en))) w = 0.45;
    soma += w;
  }
  let s = soma / qtoks.length;
  if (qtoks.length > 1 && P.inteira.has(qstr)) s = 1;   // a busca inteira é uma tag ("boca aberta" buscando "boca aberta")
  return s;
}

/** Lê "#tag", "#\"duas palavras\"", "#duas_palavras" (= tags exatas, todas juntas) e "-tag" / "-#tag" (= sem essa tag)
 * no texto da busca; o resto continua sendo busca por texto/sentido. "@fulano" sozinho é busca de artista. */
function _leBusca(texto) {
  const tags = [], sem = [];
  const resto = String(texto || '').replace(/(^|\s)(-?)#"([^"]{1,60})"|(^|\s)(-?)#([^\s#"]{1,60})|(^|\s)-([^\s#"@-][^\s"]{0,59})/g, (m, a1, n1, t1, a2, n2, t2, a3, t3) => {
    const neg = (n1 || n2) === '-' || t3 !== undefined;
    const t = String(t1 || t2 || t3 || '').replace(/_/g, ' ').trim().toLowerCase();
    if (t) (neg ? sem : tags).push(t);
    return ' ';
  }).replace(/\s+/g, ' ').trim();
  return { texto: resto, tags, sem };
}

/** Tags que existem (com quantas imagens), para as sugestões ao digitar "#". */
function tagsQueBatem(frag, lim = 30) {
  const f = _norm(String(frag || '').replace(/^#/, '').replace(/_/g, ' ')).trim();
  const n = _contagemTags();
  return [...n.entries()].filter(([t]) => !f || _norm(t).includes(f))
    .sort((a, b) => (_norm(a[0]).startsWith(f) ? 0 : 1) - (_norm(b[0]).startsWith(f) ? 0 : 1) || b[1] - a[1])
    .slice(0, lim).map(([nome, qtd]) => ({ nome, qtd }));
}

async function buscar(q = {}) {
  const lent = require('./lentidao');
  const fimTudo = lent.medir('busca "' + String(q.texto || '').slice(0, 30) + '"');
  try { return await _buscar(q, lent); } finally { fimTudo(); }
}
async function _buscar(q, lent) {
  const lb = _leBusca(String(q.texto || '').slice(0, 300));
  q = Object.assign({}, q, { texto: lb.texto, tags: [...(Array.isArray(q.tags) ? q.tags : []), ...lb.tags], semTags: [...(Array.isArray(q.semTags) ? q.semTags : []), ...lb.sem] });
  const lista = lent.sinc('busca: filtros', () => _filtra(q));
  const texto = String(q.texto || '').trim().slice(0, 200);
  let res;
  const arroba = /^@[\w.-]{1,40}$/.test(texto) ? texto.toLowerCase() : '';
  if (arroba) {
    /* "@fulano" (ou um pedaço: "@eno"): só as imagens desse(s) artista(s) — sem a busca pelo sentido */
    const quem = new Set(_artistasQueBatem(arroba).map((a) => a.handle));
    res = lista.filter((i) => { const a = _artistaDe(i); return a && quem.has(a.handle); });
    res.sort((a, b) => (b.add || 0) - (a.add || 0));
    const off = Math.max(0, +q.offset || 0), lim = Math.max(1, Math.min(2000, +q.limite || 400));
    return { total: res.length, itens: res.slice(off, off + lim).map(_compacto), sentido: false, artistas: [...quem] };
  }
  if (texto) {
    const qtoks = [...new Set(_toks(texto))];
    const qstr = _norm(texto).trim();
    let qv = null;
    const m = ml();
    /* q.soTexto: a primeira etapa da busca (só palavras, na hora); o sentido vem na segunda. E nunca espera o modelo
     * mais de 4 s: se ele estiver ocupado, a busca sai só com as palavras. */
    if (!q.soTexto && m.isReady && m.isReady()) {
      const f = lent.medir('busca: sentido do texto');
      try { qv = await Promise.race([m.embed(texto), new Promise((r) => setTimeout(() => r(null), 4000))]); } catch (_) {}
      f();
    }
    if (qv) { let n = 0; for (let k = 0; k < qv.length; k++) n += qv[k] * qv[k]; n = Math.sqrt(n) || 1; qv = Float32Array.from(qv, (x) => x / n); }   // similaridade() espera normalizado
    res = [];
    const artQ = texto.length >= 3 && !/\s/.test(texto) ? new Set(_artistasQueBatem(texto, true).map((a) => a.handle)) : new Set();
    const fimP = lent.medir('busca: pontuar ' + lista.length);
    const sim = qv ? banco.pontuador(qv) : null;   // todas as notas de sentido numa passada só
    const notas = new Array(lista.length);
    let topo = 0, nTexto = 0;
    for (let k = 0; k < lista.length; k++) {
      const i = lista[k];
      let ts = _textScore(qtoks, qstr, _tok(i));
      if (artQ.size) { const a = _artistaDe(i); if (a && artQ.has(a.handle)) ts = 1; }
      let ss = 0;
      if (sim) { const sv = sim(i.id); if (sv != null) ss = sv; }
      if (ss > topo) topo = ss;
      if (ts >= 0.999) nTexto++;
      notas[k] = [ts, ss];
    }
    /* Régua do sentido relativa à busca: com uma palavra solta ("bocas") milhares de imagens passavam do mínimo fixo
     * por pouco e enchiam o resultado (16 mil). Só pelo sentido, agora precisa estar perto das melhores daquela busca —
     * e mais perto ainda quando muitas já batem pelo texto. */
    const minSo = Math.max(SEM_MIN, topo - (nTexto >= 50 ? 0.07 : 0.10));
    const minParte = Math.max(SEM_MIN - 0.08, topo - 0.16);
    for (let k = 0; k < lista.length; k++) {
      const [ts, ss] = notas[k];
      /* entra: todas as palavras batem, OU bem parecida pelo sentido, OU parte das palavras E parecida pelo sentido.
       * (antes bastava metade das palavras: "cabelo grande" trazia toda imagem com "cabelo" em alguma tag, 25 mil) */
      if (!(ts >= 0.999 || ss >= minSo || (ts >= 0.5 && ss >= minParte))) continue;
      const semN = Math.max(0, Math.min(1, (ss - 0.2) / 0.5));
      const tw = ts > 0 ? _pesoTexto(qtoks, qstr, _tok(lista[k])) : 0;   // ordem: o principal primeiro (ver _pesoTexto)
      res.push({ i: lista[k], s: 0.6 * tw + 0.4 * semN });
    }
    res.sort((a, b) => b.s - a.s);
    res = res.map((r) => r.i);
    fimP();
  } else res = lista;
  /* com texto, o aleatório não vale (embaralhava as mais relevantes no meio de todas): ordem de relevância */
  const ordem = (texto && q.ordem === 'aleatorio' ? '' : q.ordem) || (texto ? 'relevancia' : 'recentes');
  if (ordem === 'recentes') res.sort((a, b) => (b.add || 0) - (a.add || 0));
  else if (ordem === 'nome') res.sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR', { numeric: true }));
  else if (ordem === 'estrelas') res.sort((a, b) => (b.estrelas || 0) - (a.estrelas || 0) || (b.add || 0) - (a.add || 0));
  else if (ordem === 'tamanho') res.sort((a, b) => (b.w * b.h || 0) - (a.w * a.h || 0));
  else if (ordem === 'aleatorio') res = _embaralha(res, Number.isFinite(+q.semente) ? +q.semente : Date.now());
  const off = Math.max(0, +q.offset || 0), lim = Math.max(1, Math.min(2000, +q.limite || 400));
  return { total: res.length, itens: res.slice(off, off + lim).map(_compacto), sentido: !!(texto && !q.soTexto && ml().isReady && ml().isReady()), soTexto: !!q.soTexto };
}

/* Prepara em segundo plano, logo depois de abrir, o que a primeira busca montaria na hora: as palavras de cada imagem
 * e o bloco dos vetores de sentido (52 mil imagens: ~1 s de trabalho, aqui em pedaços que não travam). */
let _prepRodando = false;
async function preparaBusca() {
  if (_prepRodando) return;
  _prepRodando = true;
  const lent = require('./lentidao');
  try {
    const t = banco.todos();
    let f = lent.medir('preparar busca: palavras');
    for (let k = 0; k < t.length; k++) {
      try { _tok(t[k]); } catch (_) {}
      if (k % 1500 === 1499) { f(); await new Promise((r) => setTimeout(r, 5)); f = lent.medir('preparar busca: palavras'); }
    }
    f();
    try { _dicionarioPtEn(); } catch (_) {}   // a busca em português também procura a tag em inglês
    await banco.prepararMatriz();
  } catch (_) {} finally { _prepRodando = false; }
}

/* Busca por imagem pelo CLIP (vetImg): imagens parecidas de verdade. null = o modelo não está disponível (aí vale o
 * método antigo, pelo hash, que só acha cópias e quase-cópias). */
async function _peloClip(promessa, lim) {
  let r = null;
  try { r = await promessa; } catch (_) { return null; }
  if (!r || !r.ok) return null;
  const itens = [];
  for (const x of r.lista) { const i = banco.pega(x.id); if (i && _naoOculta(i)) itens.push(i); if (itens.length >= lim) break; }
  let prep = null; try { const e = require('./vetImg').estado(); if (e.feitos != null && e.feitos < e.total) prep = { feitos: e.feitos, total: e.total }; } catch (_) {}
  return { total: itens.length, itens: itens.map(_compacto), porImagem: true, preparadas: prep };
}

async function parecidas(id, lim = 300) {
  const pc = await _peloClip(require('./vetImg').porId(String(id || ''), lim + 20), lim);
  if (pc) return pc;
  return _parecidasHash(id, 60);
}
/**
 * Para o Explorar: as parecidas com `id`, sem as imagens iguais (mesmo critério da vista Duplicadas: hash a até 4 bits,
 * mesma proporção e cor). Some a cópia da própria imagem, as cópias entre si (fica a primeira) e as cópias das que já
 * apareceram no caminho (`vistos`). Nada é apagado: só não aparece.
 */
async function explorar(id, vistos, lim = 80) {
  id = String(id || '');
  const r = await parecidas(id, Math.min(300, lim * 2 + 40));
  const ref = [id, ...(Array.isArray(vistos) ? vistos.slice(-200).map(String) : [])].map((x) => banco.pega(x)).filter((i) => i && i.hash);
  const fica = [], escondidas = [];
  const igual = (a, b) => a.hash && b.hash && img.hamming(a.hash, b.hash) <= 4 && _mesmaCara(a, b);
  for (const c of (r && r.itens) || []) {
    const i = banco.pega(c.id);
    if (!i || i.id === id) continue;
    if (ref.some((x) => x.id === i.id)) continue;
    if (ref.some((x) => igual(x, i)) || fica.some((x) => igual(x, i))) { escondidas.push(i.id); continue; }
    fica.push(i);
    if (fica.length >= lim) break;
  }
  return Object.assign({}, r, { total: fica.length, itens: fica.map(_compacto), iguaisEscondidas: escondidas.length });
}
function _parecidasHash(id, lim = 60) {
  const base = banco.pega(id);
  if (!base) return { total: 0, itens: [] };
  const vb = banco.vetor(id);
  const m = ml();
  const out = [];
  for (const i of banco.todos()) {
    if (i.id === id || !_naoOculta(i)) continue;
    const d = img.hamming(base.hash, i.hash);
    let s = d <= 20 ? (1 - d / 20) * 0.6 : 0;
    if (vb) { const sv = banco.similaridade(i.id, vb); if (sv != null) s += Math.max(0, (sv - 0.45) / 0.5) * 0.5; }
    if (s > 0.15) out.push({ i, s });
  }
  out.sort((a, b) => b.s - a.s);
  return { total: out.length, itens: out.slice(0, lim).map((r) => _compacto(r.i)) };
}

/** Busca por imagem (a câmera da busca, como no Eagle): imagens da galeria parecidas com um arquivo qualquer. */
async function parecidasDeArquivo(arq, lim = 300) {
  const pc = await _peloClip(require('./vetImg').porArquivo(arq, lim + 20), lim);
  if (pc) return Object.assign({ ok: true, nome: path.basename(arq) }, pc);
  return _parecidasDeArquivoHash(arq, 120);
}
async function _parecidasDeArquivoHash(arq, lim = 120) {
  let ni = null;
  try { ni = await img.miniatura(arq, 256); } catch (_) {}
  const a = img.analisa(ni);
  if (!a.hash) return { ok: false, msg: 'Não consegui ler essa imagem.' };
  const out = [];
  for (const i of banco.todos()) {
    if (!i.hash || !_naoOculta(i)) continue;
    const d = img.hamming(a.hash, i.hash);
    let s = d <= 22 ? 1 - d / 22 : 0;
    const c1 = a.cores[0] && a.cores[0].c, c2 = i.cores && i.cores[0] && i.cores[0].c;
    if (c1 && c2) { const dc = img.distCor(c1, c2); if (dc < 60) s += (1 - dc / 60) * 0.3; }
    if (s > 0.35) out.push({ i, s });
  }
  out.sort((x, y) => y.s - x.s);
  return { ok: true, total: out.length, itens: out.slice(0, lim).map((r) => _compacto(r.i)), nome: path.basename(arq) };
}

/* O hash sozinho confunde imagens lisas (todas dão 0000...): exige também proporção e cor principal parecidas. */
function _mesmaCara(a, b) {
  if (a.w && a.h && b.w && b.h && Math.abs(a.w / a.h - b.w / b.h) > 0.03) return false;
  const ca = a.cores && a.cores[0], cb = b.cores && b.cores[0];
  if (ca && cb && img.distCor(ca.c, cb.c) > 40) return false;
  return true;
}

/** Grupos de imagens praticamente iguais (hash a até 4 bits, mesma proporção e cor principal). */
function duplicadas() {
  return { grupos: _gruposIguais(banco.todos().filter((i) => i.hash && _naoOculta(i))).map((g) => g.map(_compacto)) };
}
/*
 * Antes comparava cada imagem com todas as outras (n²) com o hamming de texto: 4 mil imagens = 7 s e 20 mil = 3 min
 * com o Du-Du inteiro travado (parecia que tinha fechado; relato da めいか em 23/12/2026). Agora, mesmo resultado em
 * milissegundos: dois hashes de 64 bits com até 4 bits diferentes têm pelo menos 1 de 5 pedaços idêntico (5 pedaços,
 * no máximo 4 diferenças), então só se compara quem divide um pedaço. Os grupos saem iguais aos de antes: a âncora é
 * a primeira imagem ainda livre, na mesma ordem, e entram as livres a até 4 bits dela.
 */
const _PEDACOS = [[0, 4], [4, 7], [7, 10], [10, 13], [13, 16]];   // fatias do hash em hex (16 + 4×12 bits)
const _pop32 = (x) => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
function _gruposIguais(lista) {
  const n = lista.length, hi = new Int32Array(n), lo = new Int32Array(n), ok = new Uint8Array(n);
  const baldes = _PEDACOS.map(() => new Map());
  for (let i = 0; i < n; i++) {
    const h = String(lista[i].hash).toLowerCase();
    if (!/^[0-9a-f]{16}$/.test(h)) continue;   // hash estranho: antes o hamming dava 64 (nunca igual)
    ok[i] = 1; hi[i] = parseInt(h.slice(0, 8), 16) | 0; lo[i] = parseInt(h.slice(8), 16) | 0;
    for (let k = 0; k < _PEDACOS.length; k++) {
      const ch = h.slice(_PEDACOS[k][0], _PEDACOS[k][1]), m = baldes[k];
      const b = m.get(ch); if (b) b.push(i); else m.set(ch, [i]);
    }
  }
  const usado = new Uint8Array(n), grupos = [], marca = new Int32Array(n).fill(-1);
  for (let a = 0; a < n; a++) {
    if (usado[a] || !ok[a]) continue;
    const h = String(lista[a].hash).toLowerCase(), cand = [];
    for (let k = 0; k < _PEDACOS.length; k++) {
      for (const b of baldes[k].get(h.slice(_PEDACOS[k][0], _PEDACOS[k][1]))) {
        if (b <= a || usado[b] || marca[b] === a) continue;
        marca[b] = a;
        if (_pop32(hi[a] ^ hi[b]) + _pop32(lo[a] ^ lo[b]) <= 4 && _mesmaCara(lista[a], lista[b])) cand.push(b);
      }
    }
    if (!cand.length) continue;
    cand.sort((x, y) => x - y);
    usado[a] = 1; for (const b of cand) usado[b] = 1;
    grupos.push([lista[a], ...cand.map((b) => lista[b])]);
  }
  return grupos;
}

/* ---------------- item ---------------- */

function item(id) {
  const i = banco.pega(id);
  if (!i) return null;
  return {
    ..._compacto(i), path: i.fonte === 'pasta' ? i.path : arquivo(id), raiz: i.raiz || null, tam: i.tam || 0,
    tagsPessoa: tg().lista(i.tags || []), tagsAuto: tg().lista(i.tagsAuto || []), descPin: i.descPin || '', nota: i.nota || '', colecoes: i.colecoes || [], cores: i.cores || [], url: i.url || '',
    ia: i.ia ? { pt: tg().lista(i.ia.pt || []), en: i.ia.en || [], sin: i.ia.sin || [], desc: i.ia.desc || '', tipo: i.ia.tipo || '' } : null,
    eid: i.eid || null, add: i.add || 0, estilos: require('./estilos').de(id)
  };
}

const _limpaLista = (l, max, tam) => [...new Set((Array.isArray(l) ? l : []).map((t) => String(t || '').trim().slice(0, tam)).filter(Boolean))].slice(0, max);

async function salvar(id, patch = {}) {
  _memoLimpa();   // edição da pessoa: contagens na hora
  const i = banco.pega(id);
  if (!i) return { ok: false, msg: 'Imagem não encontrada.' };
  const novo = { ...i };
  if (patch.tags !== undefined) novo.tags = _limpaLista(patch.tags, 80, 60);
  if (patch.nota !== undefined) novo.nota = String(patch.nota || '').slice(0, 4000);
  if (patch.estrelas !== undefined) novo.estrelas = Math.max(0, Math.min(5, Math.round(+patch.estrelas || 0)));
  if (patch.colecoes !== undefined) novo.colecoes = _limpaLista(patch.colecoes, 40, 60);
  if (i.fonte === 'eagle' && (patch.tags !== undefined || patch.nota !== undefined || patch.estrelas !== undefined)) {
    const r = await eagle.atualizar(i.eid, { tags: novo.tags, annotation: novo.nota, star: novo.estrelas });
    if (!r.ok) return { ok: false, msg: r.offline ? 'Abra o Eagle para salvar as mudanças nessa imagem (ela é da biblioteca dele).' : r.msg };
  }
  banco.poe(novo);
  _agendaVetores();
  _avisa('itens');
  return { ok: true, item: item(id) };
}

/* ---------- sugerir tag: escreve uma tag e o Du-Du acha onde ela encaixa (tudo no PC, sem API paga) ----------
 * Três pistas: o que já está escrito (nome, tags, descrição), o sentido do texto (o mesmo modelo da busca) e a
 * própria imagem (CLIP texto→imagem: pega até as imagens que a IA ainda não marcou). A pessoa confere e aplica. */
let _dicPtEn = null, _dicPtEnN = -1, _dicPtEnT = 0;
/* português→inglês tirado das próprias marcações: a IA grava pt e en lado a lado, na mesma ordem ("garota"/"girl") */
function _dicionarioPtEn() {
  const todos = banco.todos();
  if (_dicPtEn && Math.abs(_dicPtEnN - todos.length) < 300 && Date.now() - _dicPtEnT < 600000) return _dicPtEn;   // não remonta a cada imagem nova (no máx. a cada 10 min)
  const cont = new Map();
  for (const i of todos) {
    const ia = i.ia;
    if (!ia || !Array.isArray(ia.pt) || !Array.isArray(ia.en) || ia.pt.length !== ia.en.length) continue;
    for (let k = 0; k < ia.pt.length; k++) {
      const p = _norm(ia.pt[k]).trim(), e = String(ia.en[k] || '').trim().toLowerCase();
      if (!p || !e || p === _norm(e).trim()) continue;
      let m = cont.get(p); if (!m) cont.set(p, (m = new Map()));
      m.set(e, (m.get(e) || 0) + 1);
    }
  }
  const d = new Map();
  for (const [p, m] of cont) { let melhor = '', n = 0; for (const [e, c] of m) if (c > n) { melhor = e; n = c; } if (n >= 2) d.set(p, melhor); }
  _dicPtEn = d; _dicPtEnN = todos.length; _dicPtEnT = Date.now();
  return d;
}
/** "estudo de mãos" → "hand study"-ish: frase inteira, senão palavra por palavra; '' se não souber. */
function traduzTag(tag) {
  const d = _dicionarioPtEn(), n = _norm(tag).replace(/\s+/g, ' ').trim();
  if (!n) return '';
  if (d.has(n)) return d.get(n);
  if (d.has(_sing(n))) return d.get(_sing(n));
  const LIGA = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'com', 'em', 'na', 'no', 'para', 'pra', 'a', 'o', 'as', 'os', 'um', 'uma']);
  const ws = n.split(' ').filter((w) => !LIGA.has(w));
  const out = ws.map((w) => d.get(w) || d.get(_sing(w)) || null);
  if (out.length && out.every(Boolean)) return [...new Set(out)].join(' ');
  return /^[a-z0-9 '-]+$/.test(String(tag).trim().toLowerCase()) && !out.some(Boolean) ? String(tag).trim().toLowerCase() : out.filter(Boolean).join(' ');
}
const _limpaTag = (t) => String(t || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
const _temTag = (i, tn) => (i.tags || []).some((t) => _norm(t).trim() === tn);
const _ent01 = (x) => Math.max(0, Math.min(1, x));

/* As três pistas para um texto: sentido (MiniLM) e a própria imagem (CLIP texto→imagem, precisa de inglês).
 * Usado pela sugestão de tag e pelo "Quero desenhar…". */
async function _pistas(texto, en) {
  let sim = null;
  const m = ml();
  if (m.isReady && m.isReady()) {
    let qv = null;
    try { qv = await Promise.race([m.embed(texto), new Promise((r) => setTimeout(() => r(null), 8000))]); } catch (_) {}
    if (qv) { let n = 0; for (let k = 0; k < qv.length; k++) n += qv[k] * qv[k]; n = Math.sqrt(n) || 1; qv = Float32Array.from(qv, (x) => x / n); sim = banco.pontuador(qv); }
  }
  let clip = null, clipMsg = '', cTopo = 0, cBaixo = 0;
  if (en) {
    const r = await require('./vetImg').porTexto(en, 3000);
    if (r.ok && r.lista.length) {
      clip = new Map(r.lista.map((x) => [x.id, x.nota]));
      cTopo = r.lista[0].nota; cBaixo = r.lista[r.lista.length - 1].nota;
    } else clipMsg = r.msg || 'A busca por imagem ainda não está pronta.';
  } else clipMsg = 'Sem um termo em inglês, não dá para olhar as imagens (o modelo de imagem só entende inglês).';
  return { sim, clip, clipMsg, cTopo, cBaixo, qtoks: [...new Set(_toks(texto))], tn: _norm(texto).trim() };
}
/* nota de uma imagem para as pistas: null = não tem nada a ver */
function _notaPistas(i, P) {
  const ts = P.qtoks.length ? _textScore(P.qtoks, P.tn, _tok(i)) : 0;
  const ss = P.sim ? (P.sim(i.id) ?? 0) : 0;
  const semN = _ent01((ss - 0.25) / 0.4);
  const c = P.clip ? P.clip.get(i.id) : undefined;
  const cN = c == null ? 0 : _ent01((c - P.cBaixo) / ((P.cTopo - P.cBaixo) || 1));
  if (ts < 0.5 && semN < 0.3 && cN < 0.5) return null;
  const por = [];
  if (ts >= 0.5) por.push('texto');
  if (semN >= 0.45) por.push('sentido');
  if (cN >= 0.6) por.push('imagem');
  /* certeira: a palavra está escrita, ou bem parecida pelo sentido, ou o CLIP tem certeza (nota absoluta alta e entre as melhores) */
  const marcar = ts >= 0.999 || ss >= 0.52 || (c != null && c >= 0.27 && cN >= 0.75);
  return { s: Math.max(ts, 0.9 * semN, 0.85 * cN) + 0.15 * (ts + semN + cN) / 3, marcar, por };
}

async function sugerirTag(o = {}) {
  const tag = _limpaTag(o.tag);
  if (!tag) return { ok: false, msg: 'Escreva a tag que você quer pôr.' };
  const lim = Math.max(20, Math.min(600, Math.round(+o.lim || 300)));
  const tn = _norm(tag).trim();
  const todos = banco.todos();
  const base = todos.filter((i) => !_temTag(i, tn));
  const en = (typeof o.en === 'string' ? o.en : traduzTag(tag)).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80);
  const P = await _pistas(tag, en);
  const res = [];
  for (const i of base) { const n = _notaPistas(i, P); if (n) res.push(Object.assign(n, { i })); }
  res.sort((a, b) => b.s - a.s);
  const itens = res.slice(0, lim).map((r) => Object.assign(_compacto(r.i), { nota: Math.round(r.s * 100) / 100, marcar: r.marcar, por: r.por }));
  return { ok: true, tag, en, total: res.length, ja: todos.length - base.length, itens, sentido: !!P.sim, imagem: !!P.clip, clipMsg: P.clipMsg, feitasImg: P.clip ? P.clip.size : 0 };
}
/** As melhores refs para um texto (usado pelo "Quero desenhar…"): [{ id, s, marcar, por }] */
async function refsPara(texto, en, { lim = 12, tirar = null, min = 0.35 } = {}) {
  const P = await _pistas(texto, en);
  const res = [], escAd = _escondeAdulto();
  for (const i of banco.todos()) {
    if (tirar && tirar.has(i.id)) continue;
    if (escAd && _adulta(i)) continue;
    const n = _notaPistas(i, P);
    if (n && n.s >= min) res.push(Object.assign(n, { id: i.id }));
  }
  res.sort((a, b) => b.s - a.s);
  return { lista: res.slice(0, lim), sentido: !!P.sim, imagem: !!P.clip, clipMsg: P.clipMsg };
}

/* ---------- excluir ----------
 * Imagens das pastas vão para a Lixeira do Windows (dá para recuperar por lá); as do Eagle, para a lixeira do Eagle
 * (pela conversa com ele: mexer nos arquivos da biblioteca por fora quebraria o Eagle). Depois saem da Galeria. */
let _lixeiraFn = null;   // testes trocam
async function _paraLixeira(arq) {
  if (_lixeiraFn) return _lixeiraFn(arq);
  return require('electron').shell.trashItem(arq);
}
function _esquece(id) {
  try { fs.rmSync(banco.miniaturaPath(id), { force: true }); } catch (_) {}
  try { banco.tiraVetor(id); } catch (_) {}
  try { require('./vetImg').tira(id); } catch (_) {}
  banco.tira(id);
}
async function excluir(ids) {
  const lista = [...new Set((Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string'))].slice(0, 5000);
  const itens = lista.map((id) => banco.pega(id)).filter(Boolean);
  if (!itens.length) return { ok: false, msg: 'Nenhuma imagem para excluir.' };
  let n = 0, falhou = 0, eagleFora = 0;
  const saiu = [];
  for (const i of itens.filter((x) => x.fonte !== 'eagle')) {
    try {
      if (i.path && fs.existsSync(i.path)) await _paraLixeira(i.path);
      _esquece(i.id); saiu.push(i.id); n++;
    } catch (_) { falhou++; }
  }
  const doEagle = itens.filter((x) => x.fonte === 'eagle' && x.eid);
  if (doEagle.length) {
    const r = await eagle.lixeira(doEagle.map((x) => x.eid));
    if (r.ok) { for (const i of doEagle) { _esquece(i.id); saiu.push(i.id); n++; } }
    else eagleFora = doEagle.length;
  }
  if (saiu.length) { try { require('./board').tira(saiu); } catch (_) {} }
  _memoLimpa();
  _avisa('itens');
  let msg = n ? (n === 1 ? '1 imagem foi para a lixeira.' : n + ' imagens foram para a lixeira.') + ' Dá para recuperar por lá.' : '';
  if (eagleFora) msg += (msg ? ' ' : '') + eagleFora + (eagleFora === 1 ? ' imagem do Eagle ficou' : ' imagens do Eagle ficaram') + ': abra o Eagle e tente de novo.';
  if (falhou) msg += (msg ? ' ' : '') + falhou + ' não ' + (falhou === 1 ? 'pôde' : 'puderam') + ' ser excluída' + (falhou === 1 ? '' : 's') + ' (arquivo em uso ou sem permissão).';
  return { ok: n > 0, n, falhou, eagleFora, ids: saiu, msg };
}

/** Põe (ou tira, com o.tirar) a tag nas imagens escolhidas. Imagens do Eagle precisam do Eagle aberto. */
async function aplicarTag(o = {}) {
  const tag = _limpaTag(o.tag);
  if (!tag) return { ok: false, msg: 'Sem tag.' };
  const tn = _norm(tag).trim();
  const ids = [...new Set((Array.isArray(o.ids) ? o.ids : []).filter((x) => typeof x === 'string'))].slice(0, 5000);
  let n = 0, eagle = 0, k = 0;
  for (const id of ids) {
    const i = banco.pega(id);
    if (!i) continue;
    const tem = _temTag(i, tn);
    if (o.tirar ? !tem : tem) continue;
    const tags = o.tirar ? (i.tags || []).filter((t) => _norm(t).trim() !== tn) : [...(i.tags || []), tag];
    if (i.fonte === 'eagle') { const r = await salvar(id, { tags }); if (r.ok) n++; else eagle++; continue; }
    banco.poe({ ...i, tags: _limpaLista(tags, 80, 60) });
    n++;
    if (++k % 400 === 0) await new Promise((r) => setImmediate(r));   // não trava o Du-Du num lote grande
  }
  _memoLimpa();
  _agendaVetores();
  _avisa('itens');
  const msg = (o.tirar ? 'Tirei "' + tag + '" de ' : 'Pus "' + tag + '" em ') + n + (n === 1 ? ' imagem.' : ' imagens.') +
    (eagle ? ' ' + eagle + ' do Eagle ficaram de fora: abra o Eagle e tente de novo.' : '');
  return { ok: true, n, eagle, msg };
}

/** Vista "Pastas" (27/12, como as pastas do Pinterest): cada coleção e cada subpasta de 1º nível das pastas da
 * Galeria (ou a pasta inteira, se não tiver subpastas) vira um cartão com 3 imagens de capa (as mais novas), o total e
 * quando entrou a última. Ocultas e (com a opção ligada) adultas ficam de fora das capas. */
function quadros() {
  const adulto = _escondeAdulto(), ocultas = _ocultasMapa();
  const ok = (i) => !ocultas.has(i.id) && !(adulto && _adulta(i));
  const M = new Map();   // chave -> { tipo, nome, filtro, n, recente, top: [[add,id]...] }
  const poe = (k, base, i) => {
    let b = M.get(k); if (!b) { b = Object.assign({ n: 0, recente: 0, top: [] }, base); M.set(k, b); }
    b.n++; const a = i.add || 0; if (a > b.recente) b.recente = a;
    if (b.top.length < 3 || a > b.top[b.top.length - 1][0]) { b.top.push([a, i.id]); b.top.sort((x, y) => y[0] - x[0]); if (b.top.length > 3) b.top.pop(); }
  };
  const raizes = _pastas().map((p) => path.resolve(p));
  const raizDe = new Map(raizes.map((r) => [r.toLowerCase(), r]));
  for (const i of banco.todos()) {
    if (!ok(i)) continue;
    for (const c of i.colecoes || []) poe('c:' + c, { tipo: 'colecao', nome: c, filtro: { colecao: c } }, i);
    if (i.fonte === 'pasta' && i.raiz && i.path) {
      const r = raizDe.get(String(i.raiz).toLowerCase()); if (!r) continue;
      const rel = _relDentro(r, i.path); if (!rel) continue;
      const partes = rel.split(/[\\/]/);
      if (partes.length > 1) { const sp = path.join(r, partes[0]); poe('s:' + sp.toLowerCase(), { tipo: 'pasta', nome: partes[0], filtro: { raiz: r, subpasta: sp } }, i); }
      else poe('r:' + r.toLowerCase(), { tipo: 'pasta', nome: path.basename(r) + ' (soltas)', filtro: { raiz: r }, solta: true }, i);
    }
  }
  for (const [k, b] of M) if (b.solta) { const r = k.slice(2); if (![...M.keys()].some((x) => x.startsWith('s:' + r + path.sep))) b.nome = b.nome.replace(/ \(soltas\)$/, ''); }   // sem subpastas: o nome da pasta, sem "(soltas)"
  return [...M.values()].map((b) => ({ tipo: b.tipo, nome: b.nome, filtro: b.filtro, n: b.n, recente: b.recente, capas: b.top.map((t) => t[1]), solta: !!b.solta }))
    .sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'colecao' ? -1 : 1) || b.recente - a.recente);
}
/** Seções de uma pasta grande (27/12, pedido do Lucas: "fragmente a lepequenopetit em pastas pelas tags e pelos
 * estilos"): como as seções de uma pasta do Pinterest, mas montadas sozinhas e sem mexer em arquivo nenhum. Cada
 * seção é um filtro (o estilo do CLIP ou uma tag) por cima da pasta aberta. Tags que estão em quase tudo (o nome da
 * pasta, "solo"…) ou em quase nada ficam de fora; duas tags que pegam quase as mesmas imagens viram uma seção só. */
const _GENERICAS = new Set(['solo', '1girl', '1boy', 'female', 'male', 'girl', 'boy', 'person', 'pessoa', 'mulher', 'homem', 'image', 'imagem', 'art', 'arte', 'illustration', 'ilustracao', 'highres', 'absurdres', 'commentary', 'translated', 'looking at viewer', 'olhando para o espectador', 'simple background', 'fundo simples', 'white background', 'fundo branco', 'no humans', 'sem humanos']);
function secoes(q) {
  const q2 = _limpaRegra(q); delete q2.texto;
  const lista = _filtra(q2);
  const N = lista.length;
  if (N < 150) return { n: N, secoes: [] };
  const est = require('./estilos'), nomesE = new Map(est.todos().map((e) => [e.id, e.nome]));
  const minimo = Math.max(12, Math.round(N * 0.008)), maximo = N * 0.6;
  const porE = new Map(), porT = new Map();
  const recente = (a) => a.sort((x, y) => (y.add || 0) - (x.add || 0));
  for (const i of lista) {
    for (const e of est.de(i.id)) { let s = porE.get(e); if (!s) porE.set(e, s = []); s.push(i); }
    for (const t0 of tg().tagsDe(i)) { const t = _norm(t0); if (!t || t.length < 3 || _GENERICAS.has(t) || /^@/.test(t)) continue; let s = porT.get(t); if (!s) porT.set(t, s = { nome: t0, l: [] }); s.l.push(i); }
  }
  const capas = (l) => recente(l.slice()).slice(0, 3).map((i) => i.id);
  const out = [];
  [...porE.entries()].filter(([, l]) => l.length >= minimo && l.length <= maximo).sort((a, b) => b[1].length - a[1].length).slice(0, 14)
    .forEach(([id, l]) => out.push({ tipo: 'estilo', nome: nomesE.get(id) || id, extra: { estilo: id }, n: l.length, capas: capas(l) }));
  const escolhidas = [];
  for (const [t, s] of [...porT.entries()].filter(([, s]) => s.l.length >= minimo && s.l.length <= maximo).sort((a, b) => b[1].l.length - a[1].l.length).slice(0, 80)) {
    const ids = new Set(s.l.map((i) => i.id));
    if (escolhidas.some((o) => { let c = 0; for (const x of o.ids) if (ids.has(x)) c++; return c / (o.ids.size + ids.size - c) > 0.7; })) continue;   // quase as mesmas imagens de outra
    escolhidas.push({ t, s, ids });
    if (escolhidas.length >= 24) break;
  }
  for (const o of escolhidas) out.push({ tipo: 'tag', nome: o.s.nome, extra: { tags: [o.t] }, n: o.s.l.length, capas: capas(o.s.l) });
  return { n: N, secoes: out };
}
/* ---- GIFs que mexem (27/12, o Lucas: "tem gifs que não são gifs"): muito .gif do Pinterest é uma imagem parada.
 * Conta os quadros lendo os blocos do arquivo (para no 2º quadro) e guarda i.animado. ---- */
function _gifAnimado(arq) {
  let b; try { b = fs.readFileSync(arq); } catch (e) { return null; /* esperado: arquivo sumiu ou está preso */ }
  if (b.length < 13 || b.toString('latin1', 0, 3) !== 'GIF') return false;
  let p = 13; if (b[10] & 0x80) p += 3 * (1 << ((b[10] & 7) + 1));
  const pula = () => { while (p < b.length) { const n = b[p++]; if (!n) return; p += n; } };
  let quadros = 0;
  while (p < b.length) {
    const t = b[p++];
    if (t === 0x21) { p++; pula(); }
    else if (t === 0x2C) { quadros++; if (quadros > 1) return true; const f = b[p + 8]; p += 9; if (f & 0x80) p += 3 * (1 << ((f & 7) + 1)); p++; pula(); }
    else break;   // 0x3B (fim) ou lixo
  }
  return quadros > 1;
}
let _gifRodando = null;
/** Marca os GIFs ainda não conferidos (devagar, sem travar). → quantos conferiu. */
function marcaGifs() {
  if (_gifRodando) return _gifRodando;
  _gifRodando = (async () => {
    let n = 0, mudou = false;
    const L = banco.todos().filter((i) => _extN(i.ext) === 'gif' && i.animado === undefined);
    for (const i of L) {
      let arq = null; try { arq = i.fonte === 'pasta' ? i.path : arquivo(i.id); } catch (e) { _avisaErro('galeria:1443', e); }
      const a = arq ? _gifAnimado(arq) : null;
      if (a !== null) { i.animado = a; banco.poe(i); mudou = true; }
      if (++n % 25 === 0) await new Promise((r) => setImmediate(r));
    }
    if (mudou) _avisa('itens');
    return n;
  })().finally(() => { _gifRodando = null; });
  return _gifRodando;
}
/** Caminho do arquivo de uma imagem (para abrir na Bancada ou no Quadros de vídeo). */
function caminhoDe(id) { const i = banco.pega(String(id || '')); if (!i) return null; let p = null; try { p = i.fonte === 'pasta' ? i.path : arquivo(i.id); } catch (e) { _avisaErro('galeria:1454', e); } return p && fs.existsSync(p) ? p : null; }
function colecoes() {
  const n = new Map();
  for (const i of banco.todos()) for (const c of i.colecoes || []) n.set(c, (n.get(c) || 0) + 1);
  return [...n.entries()].map(([nome, qtd]) => ({ nome, qtd })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
/* ---------- artistas (salvos pela extensão: tag "@fulano", nota "Artista: Nome (@fulano)", link do post) ---------- */
const _SITE_ART = /(^|\.)(x|twitter|instagram|deviantart)\.com$/i;
const _NAO_PERFIL = /^(i|home|explore|search|hashtag|p|reel|reels|stories|status|intent|share|settings|messages|notifications)$/i;
function _artistaDe(i) {
  const t = (i.tags || []).find((x) => /^@[\w.-]{1,40}$/.test(String(x)));
  let handle = t ? String(t).toLowerCase() : '', nome = '';
  const m = /Artista:\s*(?:(.+?)\s*\()?(@[\w.-]{1,40})\)?/.exec(String(i.nota || ''));
  if (m) { if (!handle) handle = m[2].toLowerCase(); if (m[1] && m[2].toLowerCase() === handle) nome = m[1].trim(); }
  if (!handle && i.url) {
    try { const u = new URL(String(i.url)); const seg = u.pathname.split('/')[1] || ''; if (_SITE_ART.test(u.hostname) && /^[\w.-]{1,40}$/.test(seg) && !_NAO_PERFIL.test(seg)) handle = '@' + seg.toLowerCase(); } catch (_) {}
  }
  return handle ? { handle, nome } : null;
}
let _artCache = { t: 0, n: -1, lista: [] };
/** fresco=false (lista da lateral, pedida a cada poucos segundos) aproveita a conta de até 5 s atrás; a busca sempre recalcula. */
function artistas(fresco = true) {
  const todos = banco.todos();
  if (!fresco && _artCache.vb === banco.versao()) return _artCache.lista;
  if (!fresco && Date.now() - _artCache.t < 10000 && _artCache.n === todos.length) return _artCache.lista;
  const mapa = new Map();
  for (const i of todos) {
    const a = _artistaDe(i); if (!a) continue;
    const e = mapa.get(a.handle) || { handle: a.handle, nome: '', n: 0 };
    e.n++; if (a.nome && !e.nome) e.nome = a.nome;
    mapa.set(a.handle, e);
  }
  const lista = [...mapa.values()].sort((a, b) => b.n - a.n || a.handle.localeCompare(b.handle));
  _artCache = { t: Date.now(), n: todos.length, lista, vb: banco.versao() };
  return lista;
}
/** Artistas que batem com um pedaço do @ ou do nome ("eno", "@myname", "Tanaka"). */
function _artistasQueBatem(frag, rapido) {
  const f = _norm(String(frag || '').replace(/^@/, '')).replace(/[^a-z0-9._-]/g, '');
  if (f.length < 2) return [];
  const todos = artistas(!rapido);   // na busca a cada letra: a lista de até 10 s atrás serve (contar 50 mil imagens a cada letra pesa)
  const exato = todos.filter((a) => a.handle.slice(1) === f);
  if (exato.length) return exato;
  return todos.filter((a) => _norm(a.handle).includes(f) || (a.nome && _norm(a.nome).replace(/[^a-z0-9._-]/g, '').includes(f)));
}

function _contagemTags() {
  return _cacheado('tags', () => {
    const n = new Map();
    for (const i of banco.todos()) for (const t of tg().tagsDe(i)) n.set(t, (n.get(t) || 0) + 1);
    return n;
  });
}
/** Para a tela "Todas as tags": todas, com contagem, grupos e favorita. */
function todasAsTags() {
  const n = _contagemTags(), gs = tg().grupos(), fav = new Set(tg().favoritas().map(tg()._n));
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([nome, qtd]) => ({
    nome, qtd, fav: fav.has(tg()._n(nome)), grupos: gs.filter((g) => g.tags.some((t) => tg()._n(tg().troca(t) || '') === tg()._n(nome))).map((g) => g.id)
  }));
}
function gruposDeTags() {
  const n = _contagemTags();
  const porNome = new Map([...n].map(([t, q]) => [tg()._n(t), [t, q]]));
  return tg().grupos().map((g) => Object.assign({}, g, { tags: tg().lista(g.tags).map((t) => { const x = porNome.get(tg()._n(t)); return { nome: x ? x[0] : t, qtd: x ? x[1] : 0 }; }) }));
}
/** Leva para o Eagle as tags renomeadas/juntadas/apagadas aqui (só nas imagens do Eagle que mudaram). */
async function aplicarTagsNoEagle() {
  if (!(await eagle.status()).online) return { ok: false, msg: 'Abra o Eagle primeiro.' };
  let n = 0, falhas = 0;
  for (const i of banco.todos()) {
    if (i.fonte !== 'eagle' || !i.eid) continue;
    const novas = tg().lista(i.tags || []);
    if (JSON.stringify(novas) === JSON.stringify(i.tags || [])) continue;
    const r = await eagle.atualizar(i.eid, { tags: novas });
    if (r && r.ok) { i.tags = novas; banco.poe(i); n++; } else falhas++;
  }
  return { ok: true, msg: n ? n + ' imagens do Eagle atualizadas' + (falhas ? ' (' + falhas + ' falharam)' : '') + '.' : 'Nada para mudar no Eagle.' };
}

function tagsMaisUsadas(lim = 40) {
  const n = _contagemTags();
  return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, lim).map(([nome, qtd]) => ({ nome, qtd }));
}

/** Manda imagens das pastas para o Eagle, com as tags e a nota. */
async function mandarProEagle(ids, folderId) {
  const itens = (ids || []).map((id) => banco.pega(id)).filter((i) => i && i.fonte === 'pasta' && i.path && fs.existsSync(i.path));
  if (!itens.length) return { ok: false, msg: 'Escolha imagens das suas pastas (as do Eagle já estão lá).' };
  const r = await eagle.adicionarCaminhos(itens.map((i) => ({
    path: i.path, name: i.nome,
    tags: tg().lista([...(i.tags || []), ...((i.ia && i.ia.pt) || [])]),
    annotation: [i.nota, i.ia && i.ia.desc].filter(Boolean).join('\n')
  })), folderId);
  if (r.ok) setTimeout(() => sincronizarEagle(), 3000);
  return r.ok ? { ok: true, msg: 'Mandei ' + r.n + (r.n === 1 ? ' imagem' : ' imagens') + ' para o Eagle.' } : r;
}

/** Nomes das pastas de perfil inteiro do Pinterest (o nome de usuário), para nunca virarem tag da IA. */
function perfisPinterest() {
  const r = new Set();
  for (const [dir, c] of _pinsCache) if (c && c.perfil) r.add(path.basename(dir).toLowerCase());
  return r;
}

/** Pistas para a IA marcar melhor: em que pasta a imagem está e o texto do pin do Pinterest. */
function contextoIa(i) {
  const partes = [];
  let pastas = [];
  if (i.fonte === 'eagle') {
    const nome = new Map(_eaglePastas.map((f) => [f.id, f]));
    for (const id of i.pastasEagle || []) { const cad = []; let f = nome.get(id); while (f) { cad.unshift(f.nome); f = f.pai ? nome.get(f.pai) : null; } if (cad.length) pastas.push(cad.join(' > ')); }
  } else if (i.pastaPin || i.secaoPin) pastas.push([i.pastaPin, i.secaoPin].filter(Boolean).join(' > '));
  else if (i.raiz && i.path) {
    const rel = path.relative(i.raiz, path.dirname(i.path));
    const cad = [];
    let dir = i.raiz;
    for (const x of (rel && !rel.startsWith('..') ? rel.split(path.sep) : [])) {
      dir = path.join(dir, x);
      const c = _pinsDaPasta(dir);
      if (c && c.perfil) continue;   // pasta do perfil baixado (o nome de usuário): não é pista, e virava tag
      if (x && !_PASTA_GENERICA.test(x)) cad.push(x);
    }
    if (cad.length) pastas.push(cad.slice(-3).join(' > '));
  }
  if (pastas.length) partes.push('A pessoa guardou esta imagem na pasta ' + pastas.slice(0, 3).map((x) => '"' + x + '"').join(' e ') + ' (use como pista do que importa nela).');
  if (i.descPin) partes.push('Texto do pin no Pinterest: "' + String(i.descPin).slice(0, 300) + '".');
  return partes.join(' ');
}

/** Arquivo novo salvo pela extensão de arrastar: indexa na hora e guarda de onde veio. */
async function adicionarArquivo(arq, raiz, extra = {}) {
  const id = await _processa(arq, path.resolve(raiz));
  if (!id) return null;
  const i = banco.pega(id);
  if (i) {
    let mudou = false;
    if (extra.url && !i.url) { i.url = String(extra.url).slice(0, 2000); mudou = true; }
    const novas = (Array.isArray(extra.tags) ? extra.tags : []).map((t) => String(t).trim().slice(0, 60)).filter(Boolean);
    if (novas.length) { i.tags = [...new Set([...(i.tags || []), ...novas])]; mudou = true; }
    if (extra.nota && !String(i.nota || '').trim()) { i.nota = String(extra.nota).slice(0, 4000); mudou = true; }
    if (mudou) banco.poe(i);
  }
  _avisa('itens');
  _agendaVetores();
  try { require('./marcador').acorda(); } catch (_) {}
  return id;
}

/* ---------------- pastas inteligentes ---------------- */
/* Uma pasta inteligente é um filtro salvo com nome: as imagens entram e saem sozinhas conforme a regra.
 * Guardadas em galeria.inteligentes = [{ id, nome, q }]. */
const _MAX_INT = 60;
function _limpaRegra(q) {
  q = q && typeof q === 'object' ? q : {};
  const lista = (v) => (Array.isArray(v) ? v : []).map((t) => String(t).trim().slice(0, 60)).filter(Boolean).slice(0, 30);
  const r = {};
  const texto = String(q.texto || '').trim().slice(0, 300); if (texto) r.texto = texto;
  const tags = lista(q.tags); if (tags.length) r.tags = tags;
  const sem = lista(q.semTags); if (sem.length) r.semTags = sem;
  if (q.tagsModo === 'qualquer' && tags.length > 1) r.tagsModo = 'qualquer';
  const est = Math.round(+q.estrelas || 0); if (est >= 1 && est <= 5) r.estrelas = est;
  if (typeof q.tipo === 'string' && q.tipo.trim()) r.tipo = q.tipo.trim().slice(0, 30);
  if (typeof q.cor === 'string' && /^#[0-9a-f]{6}$/i.test(q.cor)) r.cor = q.cor.toLowerCase();
  if (['retrato', 'paisagem', 'quadrado'].includes(q.formato)) r.formato = q.formato;
  const ml2 = Math.round(+q.minLado || 0); if (ml2 > 0 && ml2 <= 20000) r.minLado = ml2;
  const ext = [].concat(q.ext || []).map(_extN).filter((e) => /^[a-z0-9]{2,5}$/.test(e)).slice(0, 8); if (ext.length) r.ext = ext;
  const ds = Math.round(+q.desde || 0); if (ds > 0 && ds <= 36500) r.desde = ds;
  if (q.fonte === 'pasta' || q.fonte === 'eagle') r.fonte = q.fonte;
  if (q.semTag === true) r.semTag = true;
  if (typeof q.raiz === 'string' && q.raiz.trim()) r.raiz = q.raiz.slice(0, 600);
  if (typeof q.subpasta === 'string' && q.subpasta.trim()) r.subpasta = q.subpasta.slice(0, 900);
  if (typeof q.pastaEagle === 'string' && /^[A-Z0-9]{1,40}$/i.test(q.pastaEagle)) r.pastaEagle = q.pastaEagle;
  if (typeof q.colecao === 'string' && q.colecao.trim()) r.colecao = q.colecao.slice(0, 80);
  if (typeof q.estilo === 'string' && /^[a-z0-9]{1,32}$/i.test(q.estilo)) r.estilo = q.estilo;
  return r;
}
const _intLista = () => { const v = config().get('galeria.inteligentes', []); return (Array.isArray(v) ? v : []).filter((p) => p && typeof p.id === 'string' && typeof p.nome === 'string'); };
/* contagens: refeitas em segundo plano (uma pasta por vez) só quando as imagens ou as pastas mudam —
 * com 50 mil imagens, contar 10 pastas de uma vez travava a janela por quase meio segundo */
const _intCont = { mapa: new Map(), sujo: true, rodando: false };
async function _recontaInt() {
  if (_intCont.rodando) return;
  _intCont.rodando = true;
  try {
    while (_intCont.sujo) {
      _intCont.sujo = false;
      const novo = new Map();
      for (const p of _intLista()) {
        await new Promise((r) => setImmediate(r));
        let n = null; try { n = _contaInt(p); } catch (_) {}
        novo.set(p.id, n);
      }
      _intCont.mapa = novo;
    }
  } finally { _intCont.rodando = false; }
  for (const fn of _ouvintes) { try { fn({ tipo: 'contagem' }); } catch (_) {} }
}
/** Quantas imagens cada pasta inteligente tem agora (só as de regra pura; com texto livre a busca pelo sentido decide, aí fica sem número). */
function _contaInt(p) {
  const lb = _leBusca(p.q.texto || '');
  if (lb.texto) return null;
  return _filtra(Object.assign({}, p.q, { tags: [...(p.q.tags || []), ...lb.tags], semTags: [...(p.q.semTags || []), ...lb.sem] })).length;
}
/** Lista com a contagem (null enquanto conta, ou quando a regra tem texto livre). */
function inteligentes() {
  if (_intCont.sujo && !_intCont.rodando) setTimeout(_recontaInt, 0);
  return _intLista().map((p) => ({ id: p.id, nome: p.nome, q: p.q, n: _intCont.mapa.has(p.id) ? _intCont.mapa.get(p.id) : null }));
}
function salvarInteligente(o) {
  o = o && typeof o === 'object' ? o : {};
  const nome = String(o.nome || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60);
  if (!nome) return { ok: false, msg: 'Dê um nome para a pasta.' };
  const q = _limpaRegra(o.q);
  const trocaRegra = !o.id || o.q != null;   // renomear sem mandar regra mantém a que já tinha
  if (trocaRegra && !Object.keys(q).length) return { ok: false, msg: 'Escolha pelo menos um filtro (tag, cor, formato…) antes de salvar.' };
  const l = _intLista();
  let p = o.id ? l.find((x) => x.id === o.id) : null;
  if (o.id && !p) return { ok: false, msg: 'Essa pasta inteligente não existe mais.' };
  if (l.some((x) => x !== p && x.nome.toLowerCase() === nome.toLowerCase())) return { ok: false, msg: 'Já existe uma pasta inteligente com esse nome.' };
  if (!p) {
    if (l.length >= _MAX_INT) return { ok: false, msg: 'Chegou no limite de ' + _MAX_INT + ' pastas inteligentes.' };
    p = { id: 'i' + crypto.randomBytes(5).toString('hex'), nome, q };
    l.push(p);
  } else { p.nome = nome; if (trocaRegra) p.q = q; }
  config().set('galeria.inteligentes', l);
  _intCont.mapa.delete(p.id); _intCont.sujo = true;
  return { ok: true, id: p.id, msg: 'Pasta inteligente "' + nome + '" salva.' };
}
function apagarInteligente(id) {
  const l = _intLista();
  const k = l.findIndex((x) => x.id === id);
  if (k < 0) return { ok: false, msg: 'Essa pasta inteligente não existe mais.' };
  const [p] = l.splice(k, 1);
  config().set('galeria.inteligentes', l);
  return { ok: true, msg: 'Pasta inteligente "' + p.nome + '" apagada (as imagens continuam onde estão).' };
}

/* ---------------- colar / soltar arquivos / capturar a tela ---------------- */
const _EXT_IMG = /\.(png|jpe?g|jfif|gif|webp|bmp|avif|tiff?)$/i;
/** Pasta onde entra o que é colado, solto ou capturado: a que está aberta na Galeria; senão a "Galeria Dudu"; senão a primeira. */
function _pastaEntrada(pedida) {
  const rs = _pastas().map((p) => path.resolve(p)).filter((p) => { try { return fs.statSync(p).isDirectory(); } catch (_) { return false; } });
  if (pedida) { const r = rs.find((p) => p.toLowerCase() === path.resolve(String(pedida)).toLowerCase()); if (r) return r; }
  const ult = config().get('galeria.pastaEntrada', '');
  if (ult) { const r = rs.find((p) => p.toLowerCase() === path.resolve(String(ult)).toLowerCase()); if (r) return r; }
  return rs.find((p) => /galeria\s*dudu/i.test(path.basename(p))) || rs[0] || null;
}
const _carimbo = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + '-' + z(d.getMinutes()) + '-' + z(d.getSeconds()); };
function _unicoEm(dir, nome) {
  const p = path.parse(nome);
  let alvo = path.join(dir, nome), k = 1;
  while (fs.existsSync(alvo)) alvo = path.join(dir, p.name + ' (' + (k++) + ')' + p.ext);
  return alvo;
}
/** Está dentro de alguma pasta da Galeria ou da biblioteca do Eagle (então já está aqui; não copia de novo)? */
function _jaNaGaleria(arq) {
  const a = path.resolve(arq).toLowerCase();
  const dentro = (r) => { r = path.resolve(r).toLowerCase(); return a === r || a.startsWith(r + path.sep); };
  if (_pastas().some(dentro)) return true;
  if (/\.library[\\/]/i.test(a)) return true;   // qualquer biblioteca do Eagle
  const lib = _eagleUlt && _eagleUlt.biblioteca && _eagleUlt.biblioteca.caminho;
  return !!(lib && dentro(lib));
}
/**
 * Coloca na Galeria imagens coladas (dados = PNG/JPG em base64) ou soltas do PC (caminhos).
 * Copia para a pasta de entrada e indexa na hora. O que já está na Galeria/Eagle é ignorado.
 */
async function importar(o = {}) {
  const dir = _pastaEntrada(o.raiz);
  if (!dir) return { ok: false, msg: 'Adicione uma pasta na Galeria primeiro: é para lá que vão as imagens coladas.' };
  const tipo = (b) => require('./ponte').tipoImagem(b);
  let n = 0, ja = 0, ruins = 0;
  const novos = [];
  if (o.dados) {
    const buf = Buffer.from(String(o.dados), 'base64');
    if (buf.length > 80 * 1048576) return { ok: false, msg: 'Imagem grande demais (mais de 80 MB).' };
    const ext = tipo(buf);
    if (!ext) return { ok: false, msg: 'Isso não é uma imagem que eu reconheça.' };
    const arq = _unicoEm(dir, (o.prefixo === 'print' ? 'print ' : 'colada ') + _carimbo() + '.' + ext);
    fs.writeFileSync(arq, buf);
    novos.push(arq);
  }
  for (const c of (Array.isArray(o.caminhos) ? o.caminhos : []).slice(0, 500)) {
    const src = String(c || '');
    if (!src || !path.isAbsolute(src) || !_EXT_IMG.test(src)) { ruins++; continue; }
    let st; try { st = fs.statSync(src); } catch (_) { ruins++; continue; }
    if (!st.isFile() || st.size > 200 * 1048576) { ruins++; continue; }
    if (_jaNaGaleria(src)) { ja++; continue; }
    const arq = _unicoEm(dir, path.basename(src));
    try { fs.copyFileSync(src, arq, fs.constants.COPYFILE_EXCL); novos.push(arq); } catch (_) { ruins++; }
  }
  for (const arq of novos) { try { if (await adicionarArquivo(arq, dir)) n++; else ruins++; } catch (_) { ruins++; } }
  const nome = path.basename(dir);
  if (!n) return { ok: false, msg: ja ? (ja === 1 ? 'Essa imagem já está na Galeria.' : 'Essas imagens já estão na Galeria.') : 'Não consegui trazer essa(s) imagem(ns).', ja };
  return { ok: true, n, ja, ruins, pasta: dir, msg: (n === 1 ? '1 imagem salva' : n + ' imagens salvas') + ' em ' + nome + (ja ? ' (' + ja + ' já estava' + (ja === 1 ? '' : 'm') + ' na Galeria)' : '') + '.' };
}
/** Imagem arrastada direto de um site (chega só o endereço, sem arquivo): baixa e salva na pasta de entrada. */
async function importarUrl(o = {}) {
  const dir = _pastaEntrada(o.raiz);
  if (!dir) return { ok: false, msg: 'Adicione uma pasta na Galeria primeiro: é para lá que vão as imagens arrastadas.' };
  const b = await require('./baixaImagem').baixar(o.url);
  if (!b.ok) return b;
  const arq = _unicoEm(dir, b.nome);
  fs.writeFileSync(arq, b.buf);
  const origem = /^https?:\/\//i.test(String(o.pagina || '')) ? String(o.pagina) : (/^https?:\/\//i.test(String(o.url || '')) ? String(o.url) : '');
  let id = null;
  try { id = await adicionarArquivo(arq, dir, { url: origem }); } catch (_) {}
  if (!id) return { ok: false, msg: 'Baixei, mas não consegui pôr na Galeria.' };
  return { ok: true, n: 1, id, pasta: dir, msg: '1 imagem salva em ' + path.basename(dir) + '.' };
}
/** Busca por imagem com uma imagem arrastada de um site (só o endereço). */
async function parecidasDeUrl(url) {
  const b = await require('./baixaImagem').baixar(url);
  if (!b.ok) return b;
  const arq = path.join(require('os').tmpdir(), 'dudu-busca-imagem-url.' + b.ext);
  fs.writeFileSync(arq, b.buf);
  return Object.assign(await parecidasDeArquivo(arq), { nome: 'imagem arrastada' });
}
/** Escolhe a pasta de entrada fixa (quando não há uma pasta aberta). */
function definirPastaEntrada(p) {
  const r = _pastaEntrada(p);
  if (!r || r.toLowerCase() !== path.resolve(String(p || '')).toLowerCase()) return { ok: false, msg: 'Essa pasta não está na Galeria.' };
  config().set('galeria.pastaEntrada', r);
  return { ok: true, pasta: r };
}

let _capturando = null;
/**
 * Print de um pedaço da tela: abre a Ferramenta de Captura do Windows (a mesma do Win+Shift+S) e espera a imagem
 * aparecer na área de transferência (até 2 min). Quando aparece, salva na pasta de entrada.
 */
function capturarTela(o = {}) {
  if (process.platform !== 'win32') return Promise.resolve({ ok: false, msg: 'A captura de tela só funciona no Windows.' });
  if (_capturando) return Promise.resolve({ ok: false, msg: 'Já estou esperando um print.' });
  if (!_pastaEntrada(o.raiz)) return Promise.resolve({ ok: false, msg: 'Adicione uma pasta na Galeria primeiro: é para lá que vão os prints.' });
  const { clipboard, shell } = require('electron');
  const assinatura = () => { const im = clipboard.readImage(); if (!im || im.isEmpty()) return ''; const b = im.toBitmap(); return im.getSize().width + 'x' + im.getSize().height + ':' + crypto.createHash('md5').update(b).digest('hex'); };
  const antes = assinatura();
  _capturando = new Promise((resolve) => {
    const fim = (r) => { clearInterval(t); _capturando = null; resolve(r); };
    const t0 = Date.now();
    const t = setInterval(async () => {
      if (Date.now() - t0 > (o.esperaMs || 120000)) return fim({ ok: false, cancelado: true, msg: 'Não chegou nenhum print.' });
      let a = ''; try { a = assinatura(); } catch (_) {}
      if (!a || a === antes) return;
      const im = clipboard.readImage();
      fim(await importar({ dados: im.toPNG().toString('base64'), raiz: o.raiz, prefixo: 'print' }));
    }, o.intervaloMs || 400);
    Promise.resolve(shell.openExternal('ms-screenclip:')).catch(() => fim({ ok: false, msg: 'Não consegui abrir a Ferramenta de Captura do Windows.' }));
  });
  return _capturando;
}

/* ---------------- estado / ciclo de vida ---------------- */

function estado() {
  const fimE = require('./lentidao').medir('estado da janela');
  try { return _estado(); } finally { fimE(); }
}
function _estado() {
  const t = banco.todos();
  const m = ml();
  const { marcadas, pasta, eag, vet } = _cacheado('totais', () => {
    let marcadas = 0, pasta = 0, eag = 0, vet = 0;
    for (const i of t) { if (i.ia) marcadas++; if (i.fonte === 'eagle') eag++; else pasta++; if (banco.temVetor(i.id)) vet++; }
    return { marcadas, pasta, eag, vet };
  }, 3000);
  let marc = null;
  try { marc = require('./marcador').estado(); } catch (_) {}
  return {
    total: t.length, pasta, eagle: eag, marcadas, comVetor: vet,
    pastas: _cacheado('pastas:' + _pastas().join('|'), () => {
      const n = new Map();
      for (const i of t) if (i.raiz) { const k = i.raiz.toLowerCase(); n.set(k, (n.get(k) || 0) + 1); }
      return _pastas().map((p) => ({ caminho: p, nome: path.basename(p) || p, n: n.get(path.resolve(p).toLowerCase()) || 0, sumiu: !fs.existsSync(p) }));
    }),
    indexando: _progresso,
    eagleStatus: _eagleUlt ? { online: !!_eagleUlt.online, versao: _eagleUlt.versao || '', biblioteca: _eagleUlt.biblioteca || null } : null,
    eagleLigado: config().get('galeria.eagle', true) !== false,
    eaglePastas: _pastasEagleComContagem(),
    sentido: !!(m.isReady && m.isReady()), mlLigado: !!(m.isEnabled && m.isEnabled()),
    buscaImg: (() => { try { return require('./vetImg').estado(); } catch (_) { return null; } })(),
    marcador: marc,
    esconderAdulto: _escondeAdulto(),
    ocultas: _ocultasMapa().size, pastasIgnoradas: _ignoradas(), ignorarOcultas: _ignoraOcultas(),
    inteligentes: (() => { try { return inteligentes(); } catch (_) { return []; } })(),
    pastaEntrada: _pastaEntrada() || '',
    escondidas: _escondeAdulto() ? _cacheado('escondidas', () => t.filter(_adulta).length) : 0,
    board: (() => { try { return require('./board').lista(); } catch (_) { return []; } })(),
    artistas: artistas(false).slice(0, 300),
    colecoes: colecoes(), tags: tagsMaisUsadas(60), tagGrupos: gruposDeTags(), tagFav: tg().favoritas(), tagDesfazer: tg().podeDesfazer()
  };
}

function init() {
  if (_iniciado) return;
  _iniciado = true;
  try { require('./lentidao').ligar(banco.dir()); } catch (_) {}
  setTimeout(() => {
    try { if (_renomeiaPins() + _recuperaPins()) _avisa('itens'); } catch (_) {}
    try { require('./extensoes').atualizar(); } catch (_) {}   // extensões do navegador: cópia acompanha a versão do Du-Du
    marcaGifs().catch((e) => _avisaErro('galeria:1855', e));   // GIFs novos: parado ou animado
    for (const r of _pastas()) { const raiz = path.resolve(r); _vigia(raiz); indexarPasta(raiz); }
    sincronizarEagle();
    try { require('./marcador').init(); } catch (e) { console.error('[galeria] marcador:', e && e.message); }
    require('./ponte').iniciar().catch((e) => console.error('[galeria] ponte:', e && e.message));   // canal da extensão de arrastar
    setTimeout(() => { preparaBusca().catch(() => {}); }, 6000);   // a primeira busca já encontra tudo pronto
    /* busca por imagem: prepara os vetores do CLIP das imagens novas (devagar, em segundo plano; para nos jogos) */
    setTimeout(() => { require('./vetImg').iniciar().catch(() => {}); }, 60000);
    _imgTimer = setInterval(() => { require('./vetImg').iniciar().catch(() => {}); }, 10 * 60000);
  }, 8000);   // depois da barra e do resto já estarem de pé
  _eagleTimer = setInterval(() => sincronizarEagle(), 3 * 60000);
  try { ml().onStatus((ev) => { if (ev && ev.tipo === 'pronto') _agendaVetores(); }); } catch (_) {}
}

let _imgTimer = null;
function shutdown() {
  try { require('./lentidao').desligar(); } catch (_) {}
  clearInterval(_imgTimer);
  try { const vi = require('./vetImg'); vi.parar(); vi.salvarJa(); } catch (_) {}
  clearInterval(_eagleTimer);
  for (const w of _watchers.values()) { try { w.close(); } catch (_) {} }
  _watchers.clear();
  try { require('./marcador').shutdown(); } catch (_) {}
  try { require('./ponte').parar(); } catch (_) {}
  banco.flush();
}

module.exports = {
  quadros, secoes, marcaGifs, caminhoDe, _gifAnimado,
  todasAsTags, gruposDeTags, aplicarTagsNoEagle,
  tagsQueBatem, _leBusca,
  parecidasDeArquivo, preparaBusca,
  artistas, _artistaDe,
  _nomePin, _renomeiaPins, _recuperaPins, _tagsDaPasta, _memoLimpa,
  init, shutdown, estado, buscar, item, salvar, parecidas, explorar, duplicadas, _gruposIguais, colecoes, tagsMaisUsadas,
  adicionarPasta, removerPasta, mudarPasta, pastaOrfaParecida, reindexar, indexarPasta, sincronizarEagle, vetorizar, mandarProEagle,
  arquivo, miniaturaArquivo, miniaturaDoItem, onMudou, pausarLeitura, _ritmo, textoDe, textoSentido,
  aposMarcar: () => { _agendaVetores(); _avisa('ia'); },
  adicionarArquivo,
  contextoIa,
  esconderAdulto,
  ocultar, ignorarPasta, ignorarOcultas, _filtroFora, _naoOculta, _anda, _filtra,
  _setExecOcultas: (f) => { _execOcultas = f; _ocultasCache.clear(); },
  inteligentes,
  salvarInteligente,
  apagarInteligente,
  importar,
  importarUrl,
  sugerirTag,
  excluir,
  _setLixeira: (f) => { _lixeiraFn = f; },
  refsPara,
  aplicarTag,
  traduzTag,
  parecidasDeUrl,
  definirPastaEntrada,
  capturarTela,
  _formatoDe,
  perfisPinterest,
  _avisa
};
