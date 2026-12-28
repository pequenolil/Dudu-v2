'use strict';
/**
 * @module features/busca-arquivos/nucleo
 * @description Índice dos NOMES dos arquivos de todos os discos, compacto e rápido (sem Electron: roda no processo
 * separado indice-worker.js e nos testes).
 *
 * Por que é leve:
 *  - só nome e pasta, nunca o conteúdo; tudo em minúsculas num Buffer UTF-8 único (≈ 25 bytes por arquivo), em vez de
 *    milhões de strings do JavaScript;
 *  - cada pasta é guardada uma vez; os arquivos de uma pasta ficam juntos (pasta → faixa de arquivos);
 *  - pula o que ninguém procura (Windows, Arquivos de Programas, caches, node_modules, .git, jogos da Steam…);
 *  - data e tamanho só dos resultados (stat é a parte lenta), nunca na varredura.
 * Busca: Buffer.indexOf (memchr/Boyer-Moore em C) pela palavra mais longa, depois confere as outras no nome + pasta.
 * Mudanças entre varreduras (avisos do Windows) ficam numa camada pequena por cima (_extra/_fora).
 * O Windows não diferencia maiúsculas: o caminho em minúsculas abre normal; o nome "bonito" vem do realpath.
 */
const fs = require('fs');
const path = require('path');

/* pastas que não entram (nome em minúsculas; qualquer nível) */
const IGNORAR = new Set([
  '$recycle.bin', 'system volume information', '$windows.~bt', '$windows.~ws', '$winreagent', 'recovery', 'perflogs', 'msocache', 'config.msi',
  'windows', 'program files', 'program files (x86)', 'programdata', 'windowsapps', 'appdata', 'xboxgames',
  'node_modules', '.git', '.svn', '.hg', '__pycache__', '.cache', 'cache', 'caches', 'code cache', 'gpucache', 'shadercache', 'dxcache',
  'temp', 'tmp', '.gradle', '.nuget', '.m2', 'site-packages', 'steamapps', 'onedrivetemp', '.vs', '.idea'
]);

const TIPOS = {
  video: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv', 'flv', 'm4v', 'ts'],
  imagem: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'jfif', 'heic', 'avif', 'tif', 'tiff'],
  audio: ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus', 'wma'],
  pdf: ['pdf'], psd: ['psd', 'psb'], clip: ['clip', 'csp'], kra: ['kra'],
  documento: ['doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'pdf'],
  planilha: ['xls', 'xlsx', 'csv', 'ods'], apresentacao: ['ppt', 'pptx', 'odp'],
  compactado: ['zip', 'rar', '7z', 'tar', 'gz'], programa: ['exe', 'msi', 'lnk', 'bat'],
  modelo3d: ['blend', 'fbx', 'obj', 'glb', 'gltf', 'stl', '3mf'], fonte: ['ttf', 'otf', 'woff', 'woff2']
};
const PALAVRA_TIPO = [
  [/^v[ií]deos?$|^grava[cç](ao|ão|oes|ões)$|^clipes?$/, 'video'], [/^(imagens?|fotos?|prints?|screenshots?|capturas?|figuras?|refs?|refer[eê]ncias?)$/, 'imagem'],
  [/^(m[uú]sicas?|[aá]udios?|sons?)$/, 'audio'], [/^pdfs?$/, 'pdf'], [/^psds?$|^photoshop$/, 'psd'], [/^(clips?|csp)$/, 'clip'], [/^krita$/, 'kra'],
  [/^(documentos?|docs?|textos?|word)$/, 'documento'], [/^(planilhas?|excel)$/, 'planilha'], [/^(apresenta[cç](ao|ão|oes|ões)|slides?|powerpoint)$/, 'apresentacao'],
  [/^(zips?|rars?|compactados?)$/, 'compactado'], [/^(programas?|instaladores?|execut[aá]veis?|exes?|atalhos?)$/, 'programa'],
  [/^(modelos?3d|blends?)$/, 'modelo3d'], [/^fontes?$/, 'fonte'], [/^pastas?$/, 'pasta']
];
const VAZIAS = new Set(('a o as os um uma uns umas de do da dos das no na nos nas em pro pra pros pras para por com que eu meu minha meus minhas ' +
  'aquele aquela aqueles aquelas esse essa esses essas este esta isso aquilo tal coisa negocio negócio arquivo arquivos ' +
  'acha ache achar procura procure procurar busca busque buscar cade cadê onde ta tá esta está estao estão fica ficou foi ' +
  'gravei baixei salvei fiz mandei recebi tinha tem chamado chamada nome sobre ai aí lá la pc computador abre abrir abra mostra mostrar me ' +
  'fala falando falam diz dizendo escrito escrita menciona mencionando contem contém onde aparece palavra').split(' '));

/* ---------- palavras parecidas (nomes de arquivo misturam português e inglês) ---------- */
const tira = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const GRUPOS_SIN = [
  'desenho drawing sketch rascunho esboco art arte', 'personagem character char oc', 'fundo background bg cenario',
  'referencia ref reference', 'capa cover thumb thumbnail', 'logo logotipo', 'musica song music', 'contrato contract',
  'nota fiscal invoice', 'curriculo cv resume', 'print screenshot captura', 'gravacao recording', 'foto photo pic',
  'imposto tax', 'roteiro script', 'projeto project', 'trabalho work job', 'orcamento budget', 'boleto fatura bill',
  'senha password', 'receita recipe', 'jogo game', 'mapa map', 'final finalizado', 'pintura painting', 'animacao animation anim',
  'modelo model', 'textura texture', 'pose poses', 'mao maos hand hands', 'rosto face', 'corpo body', 'cabelo hair', 'olho olhos eye eyes',
  'roupa roupas outfit clothes', 'cachorro dog', 'gato cat', 'carro car', 'casa house home', 'escola school', 'aula class lesson',
  'prova exam test', 'livro book', 'relatorio report', 'apresentacao presentation', 'video clip', 'audio som sound'
].map((g) => g.split(' '));
const _SIN = new Map();
for (const g of GRUPOS_SIN) for (const w of g) _SIN.set(w, (_SIN.get(w) || []).concat(g.filter((x) => x !== w)));
/** a palavra, sem acento e as parecidas: 'orçamento' → ['orçamento', 'orcamento', 'budget'] */
function alternativas(p) {
  const out = [p];
  const t = tira(p);
  if (t !== p) out.push(t);
  let s = _SIN.get(t);
  if (!s && t.length > 3 && t.endsWith('s')) s = _SIN.get(t.slice(0, -1));   // plural
  for (const x of s || []) if (!out.includes(x)) out.push(x);
  return out;
}
/* palavra curta (bg, oc, cv, ref…) só vale inteira, para não achar "bg" no meio de qualquer nome */
const _tem = (txt, a) => {
  if (a.length > 3) return txt.includes(a);
  let k = txt.indexOf(a);
  while (k !== -1) {
    const ant = k ? txt[k - 1] : ' ', dep = txt[k + a.length] || ' ';
    if (!/[a-z0-9]/.test(ant) && !/[a-z0-9]/.test(dep)) return true;
    k = txt.indexOf(a, k + 1);
  }
  return false;
};
/** distância de edição com teto (para erro de digitação): > teto devolve teto+1 */
function distancia(a, b, teto) {
  if (Math.abs(a.length - b.length) > teto) return teto + 1;
  let ant2 = null, ant = new Array(b.length + 1), at = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) ant[j] = j;
  for (let i = 1; i <= a.length; i++) {
    at[0] = i; let min = i;
    for (let j = 1; j <= b.length; j++) {
      at[j] = Math.min(ant[j] + 1, at[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (ant2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) at[j] = Math.min(at[j], ant2[j - 2] + 1);   // letras trocadas
      if (at[j] < min) min = at[j];
    }
    if (min > teto) return teto + 1;
    const x = ant2 || new Array(b.length + 1); ant2 = ant; ant = at; at = x;
  }
  return ant[b.length];
}
/* a palavra digitada "quase" é um pedaço do nome? (sem acento, erro de 1 letra; 2 se for comprida) */
function _quase(w, toks, nome) {
  if (nome.includes(w)) return true;
  if (w.length < 4) return false;
  const teto = w.length >= 8 ? 2 : 1;
  for (const t of toks) {
    if (t.length < 3) continue;
    if (t[0] !== w[0] && t[1] !== w[1]) continue;
    if (distancia(w, t, teto) <= teto) return true;
    if (t.length > w.length && distancia(w, t.slice(0, w.length), teto) <= teto) return true;   // começo do nome ("orcamneto2024")
  }
  return false;
}

/** "aquele vídeo do Rocket da semana passada\" → { palavras: ['rocket'], tipo: 'video', desde, ate } */
function interpreta(texto, agora) {
  agora = agora || Date.now();
  let t = String(texto || '').toLowerCase().replace(/[“”"'`´]/g, ' ').replace(/[?!,;]+/g, ' ').trim();
  const dia = 86400000, h0 = new Date(agora); h0.setHours(0, 0, 0, 0);
  let desde = 0, ate = 0;
  const per = [
    [/\b(de |d)?hoje\b/, () => { desde = h0.getTime(); }],
    [/\b(de |d)?ontem\b/, () => { desde = h0.getTime() - dia; ate = h0.getTime(); }],
    [/\b(da |dessa |desta |nessa |nesta )?(essa|esta) semana\b/, () => { desde = h0.getTime() - ((h0.getDay() + 6) % 7) * dia; }],
    [/\b(da |na )?semana passada\b/, () => { const seg = h0.getTime() - ((h0.getDay() + 6) % 7) * dia; desde = seg - 7 * dia; ate = seg; }],
    [/\b(desse |deste |nesse |neste )?(esse|este) m[eê]s\b/, () => { desde = new Date(h0.getFullYear(), h0.getMonth(), 1).getTime(); }],
    [/\b(do |no )?m[eê]s passado\b/, () => { desde = new Date(h0.getFullYear(), h0.getMonth() - 1, 1).getTime(); ate = new Date(h0.getFullYear(), h0.getMonth(), 1).getTime(); }],
    [/\b(desse |deste )?(esse|este) ano\b/, () => { desde = new Date(h0.getFullYear(), 0, 1).getTime(); }],
    [/\b(dos |nos )?[uú]ltimos (\d{1,3}) dias\b/, (m) => { desde = agora - (+m[2]) * dia; }]
  ];
  for (const [re, f] of per) { const m = re.exec(t); if (m) { f(m); t = t.replace(re, ' '); break; } }
  let tipo = '';
  const palavras = [];
  for (const p of t.split(/\s+/).filter(Boolean)) {
    const pt = PALAVRA_TIPO.find(([re]) => re.test(p));
    if (pt && !tipo) { tipo = pt[1]; continue; }
    const ext = /^\.?([a-z0-9]{2,5})$/.exec(p);
    if (ext && Object.values(TIPOS).some((l) => l.includes(ext[1])) && p.startsWith('.')) { tipo = tipo || '.' + ext[1]; continue; }
    if (VAZIAS.has(p)) continue;
    palavras.push(p);
  }
  return { palavras, tipo, desde, ate };
}

/* ---------- construção ---------- */
function novoConstrutor() {
  /* listas que crescem sem virar arrays de números do JS (8 bytes cada e muito lixo na varredura) */
  const cresce = () => ({ a: new Uint32Array(1 << 16), n: 0, push(v) { if (this.n === this.a.length) { const b = new Uint32Array(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = v; }, fim() { return this.a.slice(0, this.n); } });
  const nomes = [], fins = cresce(), dirDe = cresce(), dirs = [], dirIni = cresce(), dirN = cresce();
  let off = 0;
  return {
    pasta(caminhoLower, arquivosLower) {
      const d = dirs.length;
      dirs.push(caminhoLower); dirIni.push(fins.n); dirN.push(arquivosLower.length);
      if (!arquivosLower.length) return;
      const b = Buffer.from(arquivosLower.join('\n') + '\n', 'utf8');   // um Buffer por pasta (não um por arquivo)
      let o = off;
      for (const nm of arquivosLower) { o += Buffer.byteLength(nm, 'utf8'); fins.push(o); dirDe.push(d); o += 1; }
      nomes.push(b); off += b.length;
    },
    fecha() {
      const dirsBuf = Buffer.from(dirs.join('\n') + '\n', 'utf8');
      const dFins = new Uint32Array(dirs.length); let o = 0;
      for (let i = 0; i < dirs.length; i++) { o += Buffer.byteLength(dirs[i], 'utf8'); dFins[i] = o; o += 1; }
      return { nomes: Buffer.concat(nomes, off), fins: fins.fim(), dirDe: dirDe.fim(), dirsBuf, dFins, dirIni: dirIni.fim(), dirN: dirN.fim(), quando: Date.now() };
    }
  };
}

/**
 * Varre as raízes (ex.: ['C:\\', 'D:\\']) sem seguir atalhos/junções. o.pausa(): Promise que segura enquanto há jogo;
 * o.progresso(n): a cada ~2000 pastas. Concorrência pequena para não brigar com o disco.
 */
async function varrer(raizes, o) {
  o = o || {};
  const ignorar = new Set([...IGNORAR, ...((o.ignorar || []).map((x) => String(x).toLowerCase()))]);
  const C = novoConstrutor();
  const fila = raizes.map((r) => ({ p: r, nivel: 0 }));
  let ativos = 0, pastas = 0;
  const fsp = (o.fs || fs).promises;
  await new Promise((resolve) => {
    const proxima = async () => {
      while (fila.length && ativos < (o.paralelo || 6)) {
        const it = fila.pop();
        ativos++;
        (async () => {
          if (o.pausa) await o.pausa();
          let ents = null;
          try { ents = await fsp.readdir(it.p, { withFileTypes: true }); } catch (_) { ents = null; }
          if (ents) {
            const arqs = [];
            for (const e of ents) {
              if (e.isSymbolicLink && e.isSymbolicLink()) continue;
              const nl = e.name.toLowerCase();
              if (e.isDirectory()) { if (!ignorar.has(nl) && !(it.nivel === 0 && nl.startsWith('$'))) fila.push({ p: path.join(it.p, e.name), nivel: it.nivel + 1 }); }
              else if (e.isFile()) arqs.push(nl);
            }
            C.pasta(it.p.toLowerCase(), arqs);
            if (++pastas % 2000 === 0 && o.progresso) o.progresso(pastas);
          }
        })().finally(() => { ativos--; if (!fila.length && !ativos) resolve(); else setImmediate(proxima); });
      }
      if (!fila.length && !ativos) resolve();
    };
    proxima();
  });
  return C.fecha();
}

/* ---------- salvar/carregar (um arquivo binário; abrir o Du-Du não varre de novo) ---------- */
const MAGICO = 'DUDUIDX1';
function serializa(ix) {
  const cab = Buffer.from(JSON.stringify({ quando: ix.quando, n: ix.fins.length, d: ix.dFins.length, nb: ix.nomes.length, db: ix.dirsBuf.length }), 'utf8');
  const tam = Buffer.alloc(4); tam.writeUInt32LE(cab.length);
  const u = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  return Buffer.concat([Buffer.from(MAGICO), tam, cab, ix.nomes, ix.dirsBuf, u(ix.fins), u(ix.dirDe), u(ix.dFins), u(ix.dirIni), u(ix.dirN)]);
}
function desserializa(buf) {
  if (!buf || buf.length < 12 || buf.toString('latin1', 0, 8) !== MAGICO) return null;
  const tc = buf.readUInt32LE(8), cab = JSON.parse(buf.toString('utf8', 12, 12 + tc));
  let o = 12 + tc;
  const pega = (n) => { const b = buf.subarray(o, o + n); o += n; return b; };
  const u32 = (n) => { const b = Buffer.from(pega(n * 4)); return new Uint32Array(b.buffer, b.byteOffset, n); };   // cópia alinhada
  const nomes = pega(cab.nb), dirsBuf = pega(cab.db);
  return { quando: cab.quando, nomes, dirsBuf, fins: u32(cab.n), dirDe: u32(cab.n), dFins: u32(cab.d), dirIni: u32(cab.d), dirN: u32(cab.d) };
}

/* ---------- busca ---------- */
const _acha = (fins, pos) => { let lo = 0, hi = fins.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (fins[m] < pos) lo = m + 1; else hi = m; } return lo; };
const nomeDe = (ix, i) => ix.nomes.toString('utf8', i ? ix.fins[i - 1] + 1 : 0, ix.fins[i]);
const pastaDe = (ix, d) => ix.dirsBuf.toString('utf8', d ? ix.dFins[d - 1] + 1 : 0, ix.dFins[d]);
const SEP = path.sep;   // '\\' no Windows (nos testes do Linux, '/')
const PREFERIDAS = /[\\/](desktop|área de trabalho|downloads|documents|documentos|pictures|imagens|videos|vídeos|music|músicas|onedrive)([\\/]|$)/;

/**
 * @param ix índice; @param extra { add: Map(caminhoLower→1), fora: Set(caminhoLower) } mudanças desde a varredura
 * @param q { palavras, tipo, desde, ate } (de interpreta) ; @returns [{ caminho (minúsculas), nome, pasta, pontos, ehPasta }]
 */
function buscar(ix, q, extra, lim) {
  lim = lim || 60;
  const pal = (q.palavras || []).map((p) => p.toLowerCase()).filter(Boolean);
  const grupos = pal.map((p) => (q.exato ? [p] : alternativas(p)));   // cada palavra vale ela, sem acento ou uma parecida
  const exts = q.tipo && q.tipo !== 'pasta' ? (q.tipo.startsWith('.') ? [q.tipo.slice(1)] : TIPOS[q.tipo] || []) : null;
  const soPastas = q.tipo === 'pasta';
  if (!pal.length && !exts) return [];
  const fora = (extra && extra.fora) || new Set();
  const cand = new Map();   // caminho → { nome, pasta, ehPasta }
  const MAXC = 6000;
  const confere = (nome, pasta) => grupos.every((g) => g.some((a) => _tem(nome, a) || _tem(pasta, a)));
  const extOk = (nome) => !exts || exts.includes(nome.slice(nome.lastIndexOf('.') + 1));
  const poe = (caminho, nome, pasta, ehPasta) => { if (cand.size < MAXC && !fora.has(caminho) && !cand.has(caminho)) cand.set(caminho, { nome, pasta, ehPasta }); };
  if (ix && pal.length) {
    const chave = pal.slice().sort((a, b) => b.length - a.length)[0];
    for (const alt of grupos[pal.indexOf(chave)]) {
    const kb = Buffer.from(alt, 'utf8');
    /* 0) as PASTAS com a palavra no nome entram primeiro: com palavra muito comum ("2026" está em milhares de nomes
     * de arquivo) os arquivos enchiam o limite de candidatos e a pasta 2026 nem chegava a ser vista (Lucas, 28/12) */
    if (!exts) {
      let p0 = 0, nP = 0;
      while (nP < 400 && (p0 = ix.dirsBuf.indexOf(kb, p0)) !== -1) {
        const d = _acha(ix.dFins, p0), pasta = pastaDe(ix, d), base = pasta.slice(pasta.lastIndexOf(SEP) + 1);
        if (pal.every((p) => pasta.includes(p)) && pal.some((p) => base.includes(p))) { poe(pasta, base, pasta.slice(0, pasta.lastIndexOf(SEP)), true); nP++; }
        p0 = ix.dFins[d] + 1;
      }
    }
    /* 1) nomes de arquivo com a palavra mais longa (ou uma parecida) */
    if (!soPastas) {
      let pos = 0;
      while (cand.size < MAXC && (pos = ix.nomes.indexOf(kb, pos)) !== -1) {
        const i = _acha(ix.fins, pos);
        const nome = nomeDe(ix, i), pasta = pastaDe(ix, ix.dirDe[i]);
        if (confere(nome, pasta) && extOk(nome)) poe(pasta + SEP + nome, nome, pasta, false);
        pos = ix.fins[i] + 1;
      }
    }
    /* 2) pastas com a palavra: a própria pasta (se o nome dela bate) e os arquivos de dentro */
    let pos = 0;
    while (cand.size < MAXC && (pos = ix.dirsBuf.indexOf(kb, pos)) !== -1) {
      const d = _acha(ix.dFins, pos), pasta = pastaDe(ix, d), base = pasta.slice(pasta.lastIndexOf(SEP) + 1);
      if (!exts && pal.every((p) => pasta.includes(p)) && pal.some((p) => base.includes(p))) poe(pasta, base, pasta.slice(0, pasta.lastIndexOf(SEP)), true);
      if (!soPastas) for (let i = ix.dirIni[d], f = ix.dirIni[d] + ix.dirN[d]; i < f && cand.size < MAXC; i++) {
        const nome = nomeDe(ix, i);
        if (confere(nome, pasta) && extOk(nome)) poe(pasta + SEP + nome, nome, pasta, false);
      }
      pos = ix.dFins[d] + 1;
    }
    }
  } else if (ix && exts) {
    /* só o tipo ("vídeos de hoje"): todos daquele tipo (a data filtra depois) */
    for (let i = 0; i < ix.fins.length && cand.size < MAXC; i++) { const nome = nomeDe(ix, i); if (extOk(nome)) poe(pastaDe(ix, ix.dirDe[i]) + SEP + nome, nome, pastaDe(ix, ix.dirDe[i]), false); }
  }
  /* 3) o que apareceu depois da varredura */
  if (extra && extra.add) for (const c of extra.add.keys()) {
    const k = c.lastIndexOf(SEP), nome = c.slice(k + 1), pasta = c.slice(0, k);
    if ((pal.length ? confere(nome, pasta) : true) && extOk(nome) && !soPastas) poe(c, nome, pasta, false);
  }
  /* bateu no limite? diz de onde veio a maioria (o log mostra "a busca X encheu com coisas de <pasta>") —
   * foi assim que o "2026" sumiu: a extensão pylance-2026 e Anos\2026 lotaram os 6000 antes da pasta certa */
  let cheio = null;
  if (cand.size >= MAXC) {
    const conta = new Map();
    for (const v of cand.values()) { const ps = String(v.pasta || '').split(SEP).slice(0, 4).join(SEP); conta.set(ps, (conta.get(ps) || 0) + 1); }
    let top = '', n = 0; for (const [k, c] of conta) if (c > n) { top = k; n = c; }
    cheio = { pasta: top, n, total: cand.size };
  }
  /* pontos */
  const frase = pal.join(' ');
  const out = [];
  for (const [caminho, c] of cand) {
    const semExt = c.ehPasta ? c.nome : c.nome.replace(/\.[^.]+$/, '');
    let p = 0;
    if (frase && (semExt === frase || semExt.replace(/[_\-.]+/g, ' ') === frase)) p += 100;
    else if (frase && semExt.startsWith(pal[0] || '')) p += 30;
    if (pal.length && pal.every((x) => c.nome.includes(x))) p += 25;
    else if (pal.length && !pal.every((x) => c.nome.includes(x) || c.pasta.includes(x))) p -= 10;   // só por palavra parecida
    if (PREFERIDAS.test(caminho)) p += 15;
    if (/^c:/i.test(caminho)) p += 8;   // pasta duplicada em outro disco (backup): a do C: na frente
    /* "desenhos 2026": a pasta 2026 dentro de Desenhos vem antes dos arquivos dela (o nome da pasta tem a última palavra e
     * o caminho tem todas). Antes os arquivos de dentro empatavam e passavam na frente (Otaene, 27/12) */
    if (c.ehPasta && pal.length > 1 && _tem(c.nome, pal[pal.length - 1]) && !pal.every((x) => _tem(c.nome, x)) && pal.every((x) => _tem(c.nome, x) || _tem(c.pasta, x))) p += 40;   // só "caminho" (pai + pasta); 1 palavra fica como era
    p -= Math.min(12, caminho.split(SEP).length);
    out.push({ caminho, nome: c.nome, pasta: c.pasta, pontos: p, ehPasta: c.ehPasta });
  }
  out.sort((a, b) => b.pontos - a.pontos);
  const res = out.slice(0, Math.max(lim, 300));   // o worker olha datas destes e corta em `lim`
  if (cheio) res.cheio = cheio;
  return res;
}

/**
 * Erro de digitação e acento: "orcamneto" acha "Orçamento 2024.xlsx". Mais lento que buscar() (lê os nomes um a um,
 * em pedaços), por isso só roda quando a busca normal achou pouco, e para em `ms`.
 */
function buscarAproximado(ix, q, extra, lim, ms) {
  lim = lim || 60;
  const pal = (q.palavras || []).map(tira).filter((p) => p.length >= 3);
  if (!ix || !pal.length || q.tipo === 'pasta') return [];
  const exts = q.tipo ? (q.tipo.startsWith('.') ? [q.tipo.slice(1)] : TIPOS[q.tipo] || []) : null;
  const chave = pal.slice().sort((a, b) => b.length - a.length)[0];
  const ini = chave.slice(0, 2), fim = chave.slice(-2);
  const t0 = Date.now(), lim0 = ms || 600;
  const fora = (extra && extra.fora) || new Set();
  const out = [];
  let i = 0, off = 0;
  const PED = 1 << 20;
  while (off < ix.nomes.length && out.length < 400 && Date.now() - t0 < lim0) {
    let ate = Math.min(ix.nomes.length, off + PED);
    if (ate < ix.nomes.length) { const k = ix.nomes.indexOf(10, ate); ate = k === -1 ? ix.nomes.length : k + 1; }
    const bruto = ix.nomes.toString('utf8', off, ate);   // já em minúsculas; só tira acento se tiver
    const linhas = (/[^\x00-\x7f]/.test(bruto) ? tira(bruto) : bruto).split('\n');
    linhas.pop();
    for (const nome of linhas) {
      const idx = i++;
      if (!(nome.includes(ini) || nome.includes(fim))) continue;
      if (exts && !exts.includes(nome.slice(nome.lastIndexOf('.') + 1))) continue;
      const toks = nome.split(/[^a-z0-9]+/);
      if (!_quase(chave, toks, nome)) continue;
      const pastaOrig = pastaDe(ix, ix.dirDe[idx]);
      const pasta = tira(pastaOrig);
      if (!pal.every((w) => w === chave || _quase(w, toks, nome) || pasta.includes(w))) continue;
      const nomeOrig = nomeDe(ix, idx), caminho = pastaOrig + SEP + nomeOrig;
      if (fora.has(caminho)) continue;
      let p = -20 - Math.min(12, caminho.split(SEP).length);
      if (PREFERIDAS.test(caminho)) p += 15;
      if (/^c:/i.test(caminho)) p += 8;
      out.push({ caminho, nome: nomeOrig, pasta: pastaOrig, pontos: p, ehPasta: false, aprox: true });
    }
    off = ate;
  }
  out.sort((a, b) => b.pontos - a.pontos);
  return out.slice(0, Math.max(lim, 200));
}

/**
 * Cópias: o mesmo arquivo (mesmo nome e tamanho) em duas pastas, como uma pasta "Drawings" duplicada noutro disco.
 * Fica só uma: a do C: se houver (mesmo que a outra tenha mais pontos), no lugar da melhor colocada. Pastas continuam.
 */
function tiraCopias(lista) {
  const grupos = new Map();
  for (const r of lista) {
    if (r.ehPasta || !r.tamanho) continue;
    const k = String(r.nome).toLowerCase() + '|' + r.tamanho;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(r);
  }
  const out = [], feito = new Set();
  for (const r of lista) {
    if (r.ehPasta || !r.tamanho) { out.push(r); continue; }
    const k = String(r.nome).toLowerCase() + '|' + r.tamanho;
    if (feito.has(k)) continue;
    feito.add(k);
    const g = grupos.get(k);
    out.push(g.find((x) => /^c:/i.test(x.caminho)) || r);   // lista já ordenada: r é a melhor colocada
  }
  return out;
}

module.exports = { tiraCopias, tira, alternativas, distancia, buscarAproximado, PREFERIDAS, IGNORAR, TIPOS, interpreta, novoConstrutor, varrer, serializa, desserializa, buscar, nomeDe, pastaDe };
