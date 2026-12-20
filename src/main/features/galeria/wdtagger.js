'use strict';
/**
 * @module galeria/wdtagger
 * @description WD Tagger (SmilingWolf/wd-swinv2-tagger-v3): modelo feito só para marcar ilustração e anime,
 * treinado nas tags do Danbooru. Roda no PC da pessoa pelo onnxruntime-node que já vem com o Du-Du
 * (placa de vídeo pelo DirectML no Windows; se não der, processador).
 *
 *   instalado()                  -> bool (model.onnx + selected_tags.csv baixados)
 *   instalar()                   -> baixa os dois arquivos (~470 MB) com progresso em estado().baixando
 *   estado()                     -> { instalado, baixando, erro, placa ('dml'|'cpu'|''), carregado }
 *   marcar(nativeImage)          -> { geral:[{tag,p}], personagens:[{tag,p}], classif, fraco }
 *   descarregar()                -> tira o modelo da memória/placa (modo jogo, desligar)
 *
 * Entrada do modelo: 448x448, BGR, 0-255 (sem normalizar), imagem centralizada num quadrado branco.
 * Saída: probabilidade (0..1) de cada tag da lista selected_tags.csv (categoria 9 = classificação,
 * 0 = geral, 4 = personagem).
 */
const fs = require('fs');
const path = require('path');

const REPO = 'https://huggingface.co/SmilingWolf/wd-swinv2-tagger-v3/resolve/main/';
const ARQS = [{ nome: 'selected_tags.csv', min: 100e3 }, { nome: 'model.onnx', min: 400e6 }];
const NOME_MODELO = 'wd-swinv2-v3';
const LIMIAR_GERAL = 0.35, LIMIAR_PERSONAGEM = 0.85;
const CLASSIF = { general: 'geral', sensitive: 'sensivel', questionable: 'questionavel', explicit: 'explicito' };

let _sessao = null, _carregando = null, _placa = '', _tags = null, _lado = 448, _nchw = false;
let _st = { baixando: null, erro: '' };

let _pasta = () => path.join(require('electron').app.getPath('userData'), 'modelos', NOME_MODELO);
/* O onnxruntime-node calcula travando a linha de execução até terminar (um lote na placa ou carregar o modelo
 * paravam o Du-Du inteiro por segundos): o WD roda na linha separada 'wd' (ia-remoto). Se ela não abrir ou falhar
 * ao carregar o modelo, volta para o jeito antigo, aqui mesmo, para o WD nunca deixar de funcionar. */
let _remotoFalhou = false;
let _ort = () => {
  if (!_remotoFalhou) { try { return require('../../utils/ia-remoto').ort('wd'); } catch (_) { _remotoFalhou = true; } }
  return require('onnxruntime-node');
};

function instalado() {
  try { return ARQS.every((a) => fs.statSync(path.join(_pasta(), a.nome)).size >= a.min); } catch (_) { return false; }
}
function estado() { return { instalado: instalado(), baixando: _st.baixando, erro: _st.erro, placa: _placa, carregado: !!_sessao, modelo: NOME_MODELO }; }

/* ---------- download ---------- */
let _baixar = async (url, dest, progresso) => {
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok || !r.body) throw new Error('Não consegui baixar (' + r.status + ').');
  const total = +r.headers.get('content-length') || 0;
  const out = fs.createWriteStream(dest);
  let feito = 0;
  try {
    const leitor = r.body.getReader();
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      feito += value.length;
      if (!out.write(Buffer.from(value))) await new Promise((ok) => out.once('drain', ok));
      progresso(feito, total);
    }
  } finally { await new Promise((ok) => out.end(ok)); }
  if (total && feito !== total) throw new Error('O download veio incompleto.');
};

function instalar() {
  if (_st.baixando) return { ok: true, jaBaixando: true };
  if (instalado()) return { ok: true, jaInstalado: true };
  _st = { baixando: { arquivo: '', feito: 0, total: 0 }, erro: '' };
  (async () => {
    const pasta = _pasta();
    fs.mkdirSync(pasta, { recursive: true });
    let antes = 0;
    for (const a of ARQS) {
      const dest = path.join(pasta, a.nome);
      try { if (fs.statSync(dest).size >= a.min) continue; } catch (_) {}
      const parte = dest + '.parte';
      _st.baixando.arquivo = a.nome;
      await _baixar(REPO + a.nome + '?download=true', parte, (feito, total) => { _st.baixando.feito = antes + feito; _st.baixando.total = antes + total; });
      if (fs.statSync(parte).size < a.min) throw new Error('O arquivo ' + a.nome + ' veio pequeno demais.');
      fs.renameSync(parte, dest);
      antes = _st.baixando.feito;
    }
    _tags = null;
    if (!_lerTags().length) throw new Error('A lista de tags veio vazia.');
  })().then(() => { _st.baixando = null; try { require('./marcador').acorda(); } catch (_) {} })
    .catch((e) => { _st.baixando = null; _st.erro = String((e && e.message) || e).slice(0, 200); });
  return { ok: true };
}

/* ---------- lista de tags ---------- */
function _lerTags() {
  if (_tags) return _tags;
  const txt = fs.readFileSync(path.join(_pasta(), 'selected_tags.csv'), 'utf8');
  const linhas = txt.split(/\r?\n/).filter(Boolean);
  const cab = linhas.shift().split(',');
  const iNome = cab.indexOf('name'), iCat = cab.indexOf('category');
  _tags = linhas.map((l) => {
    const c = l.split(',');   // nomes do Danbooru não têm vírgula
    return { nome: c[iNome], cat: +c[iCat] };
  });
  return _tags;
}

/* ---------- sessão ONNX ---------- */
async function _abre() {
  if (_sessao) return _sessao;
  if (_carregando) return _carregando;
  _carregando = (async () => {
    let ort = _ort();
    const arq = path.join(_pasta(), 'model.onnx');
    let s = null;
    /* metade dos núcleos no máximo: sem placa, usar todos deixava o PC inteiro lento (mesmo cuidado do Whisper) */
    const nucleos = Math.max(1, Math.floor((require('os').cpus() || []).length / 2) || 1);
    const base = { graphOptimizationLevel: 'all', intraOpNumThreads: nucleos, interOpNumThreads: 1 };
    const cria = async (o) => {
      try { s = await o.InferenceSession.create(arq, Object.assign({ executionProviders: ['dml'] }, base)); _placa = 'dml'; }
      catch (e) { if (e && e.morto) throw e; s = await o.InferenceSession.create(arq, Object.assign({ executionProviders: ['cpu'] }, base)); _placa = 'cpu'; }
    };
    try { await cria(ort); }
    catch (e) {
      if (!ort.remoto) throw e;
      console.error('[wd] a linha separada falhou, rodando no processo principal:', e && e.message);
      try { require('./lentidao').nota('WD: a linha separada FALHOU, vai rodar no principal (trava) — ' + ((e && (e.stack || e.message)) || e)); } catch (_) {}
      _remotoFalhou = true;
      try { require('../../utils/ia-remoto').linha('wd').encerrar(); } catch (_) {}
      ort = _ort();
      await cria(ort);
    }
    /* formato da entrada: [1,448,448,3] (NHWC, o normal destes modelos); se vier [1,3,H,W], trata como NCHW */
    try {
      const md = s.inputMetadata && s.inputMetadata[0];
      const dims = md && (md.shape || md.dimensions);
      if (Array.isArray(dims) && dims.length === 4) {
        if (dims[1] === 3) { _nchw = true; if (+dims[2] > 0) _lado = +dims[2]; }
        else if (+dims[1] > 0) _lado = +dims[1];
      }
    } catch (_) {}
    _lerTags();
    _sessao = s;
    return s;
  })();
  try { return await _carregando; } finally { _carregando = null; }
}

async function descarregar() {
  const s = _sessao; _sessao = null;
  if (s) { try { await s.release(); } catch (_) {} }
  if (!_remotoFalhou) { try { require('../../utils/ia-remoto').linha('wd').encerrar(); } catch (_) {} }   // libera de vez a memória da placa
}

/** Bitmap BGRA (w x h) -> Float32 lado x lado x 3 em BGR 0-255, centralizado num quadrado branco. */
function _tensorDe(bgra, w, h, lado, nchw, passo) {
  passo = passo || w;   // largura real do bitmap (pode passar 1 px do lado depois do resize)
  const n = lado * lado;
  const out = new Float32Array(n * 3).fill(255);
  const ox = Math.floor((lado - w) / 2), oy = Math.floor((lado - h) / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * passo + x) * 4;
      const a = bgra[s + 3] / 255;
      const b = bgra[s] * a + 255 * (1 - a), g = bgra[s + 1] * a + 255 * (1 - a), r = bgra[s + 2] * a + 255 * (1 - a);
      const p = (y + oy) * lado + (x + ox);
      if (nchw) { out[p] = b; out[n + p] = g; out[2 * n + p] = r; }
      else { out[p * 3] = b; out[p * 3 + 1] = g; out[p * 3 + 2] = r; }
    }
  }
  return out;
}

/** Imagem (NativeImage do Electron) -> tags com probabilidade. */
async function marcar(img) {
  if (!img || img.isEmpty()) throw new Error('imagem vazia');
  const s = await _abre();
  let { width: w, height: h } = img.getSize();
  const k = _lado / Math.max(w, h);
  if (Math.abs(k - 1) > 0.001) {
    const nw = Math.max(1, Math.min(_lado, Math.round(w * k))), nh = Math.max(1, Math.min(_lado, Math.round(h * k)));
    img = img.resize({ width: nw, height: nh, quality: 'best' });
    ({ width: w, height: h } = img.getSize());
  }
  const bgra = img.toBitmap();
  const dados = _tensorDe(bgra, Math.min(w, _lado), Math.min(h, _lado), _lado, _nchw, w);
  const ort = _ort();
  const entrada = new ort.Tensor('float32', dados, _nchw ? [1, 3, _lado, _lado] : [1, _lado, _lado, 3]);
  let res;
  try { res = await s.run({ [s.inputNames[0]]: entrada }); }
  catch (e) { if (e && e.morto && _sessao === s) _sessao = null; throw e; }   // a linha caiu: a próxima abre outra
  const probs = res[s.outputNames[0]].data;
  return interpreta(probs, _lerTags());
}

/* Lote: várias imagens numa rodada só do modelo (a placa faz 8 quase no tempo de 1). Se o modelo não aceitar lote
 * (entrada com tamanho fixo 1) ou a rodada falhar, cai para uma por vez e lembra disso. */
let _semLote = false;
function _prepara(img) {
  let { width: w, height: h } = img.getSize();
  const k = _lado / Math.max(w, h);
  if (Math.abs(k - 1) > 0.001) {
    const nw = Math.max(1, Math.min(_lado, Math.round(w * k))), nh = Math.max(1, Math.min(_lado, Math.round(h * k)));
    img = img.resize({ width: nw, height: nh, quality: 'best' });
    ({ width: w, height: h } = img.getSize());
  }
  return _tensorDe(img.toBitmap(), Math.min(w, _lado), Math.min(h, _lado), _lado, _nchw, w);
}
/** Várias imagens -> lista de resultados (mesma ordem). */
async function marcarLote(imgs) {
  imgs = imgs.filter((x) => x && !x.isEmpty());
  if (!imgs.length) return [];
  const s = await _abre();
  const dimLote = s.inputMetadata && s.inputMetadata[0] && Array.isArray(s.inputMetadata[0].shape) ? s.inputMetadata[0].shape[0] : -1;
  if (_semLote || imgs.length === 1 || dimLote === 1) { const r = []; for (const im of imgs) r.push(await marcar(im)); return r; }
  const um = _lado * _lado * 3, n = imgs.length;
  const dados = new Float32Array(um * n);
  { let f = null; try { f = require('./lentidao').medir('WD: preparar ' + n + ' imagens'); } catch (_) {} imgs.forEach((im, k) => dados.set(_prepara(im), k * um)); if (f) f(); }
  const ort = _ort();
  let probs;
  try {
    const res = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', dados, _nchw ? [n, 3, _lado, _lado] : [n, _lado, _lado, 3]) });
    probs = res[s.outputNames[0]].data;
  } catch (e) {
    if (e && e.morto) { if (_sessao === s) _sessao = null; throw e; }   // a linha caiu: não é o modelo que não aceita lote
    probs = null;
  }
  const tags = _lerTags();
  const porImg = probs ? probs.length / n : 0;
  if (!probs || !Number.isInteger(porImg) || porImg < 10) { _semLote = true; const r = []; for (const im of imgs) r.push(await marcar(im)); return r; }
  return imgs.map((_, k) => interpreta((probs.subarray || probs.slice).call(probs, k * porImg, (k + 1) * porImg), tags));
}

/** Probabilidades -> { geral, personagens, classif, fraco }. Separado para dar para testar sem o modelo. */
function interpreta(probs, tags) {
  const geral = [], personagens = [];
  let melhorC = null;
  for (let k = 0; k < tags.length && k < probs.length; k++) {
    const t = tags[k], p = probs[k];
    if (t.cat === 9) { if (!melhorC || p > melhorC.p) melhorC = { tag: t.nome, p }; }
    else if (t.cat === 4) { if (p >= LIMIAR_PERSONAGEM) personagens.push({ tag: t.nome, p }); }
    else if (p >= LIMIAR_GERAL) geral.push({ tag: t.nome, p });
  }
  geral.sort((a, b) => b.p - a.p); personagens.sort((a, b) => b.p - a.p);
  /* foto de verdade ou imagem com quase nada que ele reconheça: o modelo de anime é fraco aí */
  /* o WD quase nunca diz "photo_(medium)" para foto de verdade: diz "realistic"/"photorealistic" (na amostra do
   * Lucas, fotos de moda, de gente e de bicho saíram como "ilustração" e "aquarela") */
  const foto = geral.some((g) => (g.tag === 'photo_(medium)' && g.p >= 0.5) || (g.tag === 'photorealistic' && g.p >= 0.5) || (g.tag === 'realistic' && g.p >= 0.6));
  const fraco = foto || (geral.length < 5 && !personagens.length);
  return { geral: geral.slice(0, 24), personagens: personagens.slice(0, 4), classif: melhorC ? (CLASSIF[melhorC.tag] || '') : '', fraco };
}

module.exports = {
  instalar, instalado, estado, marcar, marcarLote, descarregar, interpreta, NOME_MODELO,
  _teste: {
    setPasta: (f) => { _pasta = f; }, setOrt: (f) => { _ort = f; }, setRemotoFalhou: (v) => { _remotoFalhou = v; }, setBaixar: (f) => { _baixar = f; },
    tensorDe: _tensorDe, reset: () => { _semLote = false; _sessao = null; _tags = null; _placa = ''; _st = { baixando: null, erro: '' }; _lado = 448; _nchw = false; }
  }
};
