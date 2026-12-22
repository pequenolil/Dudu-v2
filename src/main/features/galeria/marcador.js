'use strict';
/**
 * @module galeria/marcador
 * @description Marca as imagens da galeria com o Gemini GRÁTIS, uma imagem por vez e uma vez só.
 *
 * Para cada imagem sem marcação: manda uma versão de até 768 px ao Gemini e recebe
 *   { tipo, tags (pt), en, sinonimos, descricao }
 * Guarda em item.ia. Nos itens do Eagle, junta as tags em português às tags que já existiam lá
 * (sem apagar nada da pessoa) e põe a descrição na anotação se ela estiver vazia.
 *
 * Só usa IA grátis: Gemini grátis e os modelos ":free" do OpenRouter (nunca o modelo pago). Respeita:
 *   galeria.marcarAuto     (true)  — marca sozinho em segundo plano
 *   galeria.marcarPorDia   (2000)  — teto diário de imagens (a cota grátis do Google costuma parar antes; aí ele espera o dia seguinte)
 *   galeria.intervaloSeg   (5)     — pausa entre imagens (o plano grátis aceita ~10-15 por minuto)
 * A imagem vai com 512 px e resolução BAIXA (mediaResolution): para tags isso basta e gasta bem menos tokens.
 *   galeria.eagleGravarTags (true) — escrever as tags no Eagle
 * Quando o Google diz que a cota do dia acabou, para até o dia seguinte (o que faltou fica na fila).
 */
const banco = require('./banco');

/* módulo guardado depois da primeira chamada (estas funções são chamadas para cada uma das 50 mil imagens; o require
 * resolvia o caminho toda vez). Módulo ainda carregando (objeto vazio) não fica guardado. */
const _lazy = (f) => { let m = null; return () => { if (m) return m; const x = f(); if (x && Object.keys(x).length) m = x; return x; }; };
const config = _lazy(() => require('../../config-store'));
const state = _lazy(() => require('../../state-store'));
const gemini = _lazy(() => require('../../ai/gemini-client'));
const openrouter = _lazy(() => require('../../ai/openrouter-client'));
const ollama = _lazy(() => require('./ollama'));
const wd = _lazy(() => require('./wdtagger'));
const wdPt = _lazy(() => require('./wdPt'));
const _emJogo = () => { try { return require('../../game/game-overlay').isGameMode(); } catch (_) { return false; } };
const _economia = () => { try { return require('../hardware').economizando(); } catch (_) { return false; } };   // teto de RAM (features/hardware.js)

let _timer = null, _rodando = false, _motivo = '', _ultErro = '', _prioridade = [], _iniciado = false, _ultProv = '', _ultLocal = false;
let _vigia = null, _carregado = '', _comparando = null;   // _carregado: modelo do Ollama que está na placa agora
const _pausas = { ollama: 0, gemini: 0, orGratis: 0 };   // até quando cada IA grátis está pausada (cota do dia, limite por minuto)

const _hoje = () => new Date().toISOString().slice(0, 10);
function _dia() {
  let d = state().get('galeria.marcadorDia', null);
  if (!d || d.data !== _hoje()) d = { data: _hoje(), n: 0 };
  return d;
}
function _conta() { const d = _dia(); d.n++; state().set('galeria.marcadorDia', d); }
const _limiteDia = () => { const v = +config().get('galeria.marcarPorDia', 2000); return Number.isFinite(v) && v >= 0 ? v : 2000; };
const _intervalo = () => { const v = +config().get('galeria.intervaloSeg', 5); return Math.max(2, Math.min(600, Number.isFinite(v) ? v : 5)) * 1000; };
const _auto = () => config().get('galeria.marcarAuto', true) !== false;
function _temGemini() {
  const k = config().get('ai.gemini.key', '');
  return Array.isArray(k) ? k.some((x) => String(x).trim()) : !!String(k || '').trim();
}

const PROMPT = `Você cataloga imagens de referência de um artista. Olhe a imagem e responda SÓ com JSON neste formato:
{"tipo":"...","tags":["..."],"en":["..."],"sinonimos":["..."],"descricao":"..."}
- tipo: um de "ilustração", "foto", "3d", "pixel art", "print de jogo", "print de tela", "pintura", "esboço", "meme", "texto", "outro".
- tags: 8 a 14 tags curtas em português, minúsculas, sem "#": assunto principal, personagens ou objetos, pose ou ação, roupa, cenário, estilo artístico, técnica, cores marcantes e UM enquadramento (close, meio corpo, corpo inteiro ou paisagem — escolha só um). Iluminação e clima só em foto ou pintura, nunca em esboço ou lineart. Se for fan art de um personagem ou obra famosa de ficção, inclua o nome dele e da obra.
- Marque só o que dá para ver com certeza; na dúvida, deixe de fora. Nunca use nome de pasta, de usuário ou de perfil como tag.
- en: as mesmas tags principais em inglês (até 12).
- sinonimos: até 8 outras palavras que alguém digitaria para achar esta imagem (variações, gírias de artista, termos parecidos).
- descricao: uma frase de até 25 palavras em português descrevendo a imagem.
Não identifique pessoas reais pelo nome. Não escreva nada fora do JSON.`;

/* Tira o que a IA copia da pista e não é da imagem (o nome de usuário do perfil do Pinterest)
 * e o enquadramento contraditório (close e corpo inteiro juntos: um dos dois está errado, sai os dois). */
const _junto = (t) => String(t).toLowerCase().replace(/[^a-z0-9à-ü]/g, '');
const _CLOSE = /^(close|close-up|closeup|close up|primeiro plano|plano fechado)$/;
const _INTEIRO = /^(corpo inteiro|full body|corpo todo)$/;
function _limpa(tags) {
  let perfis = new Set();
  try { perfis = new Set([...require('./index').perfisPinterest()].map(_junto)); } catch (_) {}
  let r = tags.filter((t) => !perfis.has(_junto(t)));
  if (r.some((t) => _CLOSE.test(t)) && r.some((t) => _INTEIRO.test(t))) r = r.filter((t) => !_CLOSE.test(t) && !_INTEIRO.test(t));
  return r;
}

function _parse(txt) {
  const s = String(txt || '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let j;
  try { j = JSON.parse(s.slice(a, b + 1)); } catch (_) { return null; }
  const lista = (l, max) => [...new Set((Array.isArray(l) ? l : []).map((t) => String(t || '').toLowerCase().replace(/^#/, '').trim().slice(0, 40)).filter(Boolean))].slice(0, max);
  const pt = _limpa(lista(j.tags, 16));
  if (!pt.length) return null;
  return { pt, en: _limpa(lista(j.en, 12)), sin: _limpa(lista(j.sinonimos, 8)), desc: String(j.descricao || '').trim().slice(0, 240), tipo: String(j.tipo || '').toLowerCase().trim().slice(0, 30) };
}

/** NativeImage de até 512 px da imagem (do arquivo original; no Eagle, também serve a miniatura dele). null se não abrir. */
async function _imagem(i) {
  const gal = require('./index');
  const imagem = require('./imagem');
  let ni = null;
  const orig = gal.arquivo(i.id);
  if (orig) ni = await imagem.miniatura(orig, 512);
  if (!ni && i.fonte === 'eagle') ni = gal.miniaturaDoItem(i);
  if (!ni || ni.isEmpty()) return null;
  return ni;
}
/** JPEG base64 de até 512 px (o que vai para as IAs de visão).
 * Pelo sharp quando dá: ele abre e reduz a imagem fora do processo principal (o lote pago abre dezenas por segundo,
 * e pelo nativeImage cada uma segurava o Du-Du 30–190 ms). Formato que ele não lê ou erro: volta pro nativeImage. */
let _sharp;
const _sharpMod = () => { if (_sharp === undefined) { try { _sharp = require('sharp'); } catch (_) { _sharp = null; } } return _sharp; };
const _EXT_SHARP = /\.(jpe?g|png|webp|gif|avif|tiff?)$/i;
async function _jpeg(i) {
  const sh = _sharpMod();
  if (sh) {
    let orig = null;
    try { orig = require('./index').arquivo(i.id); } catch (_) {}
    if (orig && _EXT_SHARP.test(orig)) {
      try {
        const buf = await sh(orig, { failOn: 'none', animated: false }).rotate().resize(512, 512, { fit: 'inside', withoutEnlargement: true })
          .flatten({ background: '#ffffff' }).jpeg({ quality: 80 }).toBuffer();
        if (buf && buf.length) return buf.toString('base64');
      } catch (_) {}
    }
  }
  const ni = await _imagem(i);
  return ni ? ni.toJPEG(80).toString('base64') : null;
}

/* Lote do WD: as próximas N imagens de uma vez (abertas do disco em paralelo e marcadas numa rodada só do modelo).
 * Só quando o WD vai marcar: pedidos "Marcar agora" e pendências do Ollama seguem uma por vez. */
const LOTE = 8;
/* imagens que alguém está marcando agora (o lote pago do OpenRouter): o WD não pega as mesmas */
const ocupados = new Set();
function _lote(localOk) {
  if (_prioridade.length || !_wdUsavel() || _pessoaAtiva()) return null;   // com a pessoa no PC: uma por vez (o lote prende a placa e o mouse engasga)
  let cand = [];
  for (const i of banco.todos()) if (!i.ia && !i.semMini && !(i.iaFalhou >= 2) && !ocupados.has(i.id)) cand.push(i);
  let refazendo = false;
  if (!cand.length && localOk && _refazer()) { const wdOk = _wdUsavel(); for (const i of banco.todos()) if (_paraRefazer(i, wdOk) && !ocupados.has(i.id)) cand.push(i); refazendo = true; }
  if (cand.length < 2) return null;
  cand.sort((a, b) => (b.add || 0) - (a.add || 0));   // as mais novas primeiro
  cand = cand.slice(0, LOTE);
  if (refazendo) for (const i of cand) i._refazendo = true;
  return cand;
}
async function _marcaLote(lote, livres) {
  const nis = await Promise.all(lote.map((i) => _imagem(i).catch(() => null)));
  const ok = lote.map((i, k) => (nis[k] ? k : -1)).filter((k) => k >= 0);
  let rwds = [];
  try { rwds = await wd().marcarLote(ok.map((k) => nis[k])); } catch (_) { rwds = []; }   // falhou: cada uma vai sozinha
  const porK = new Map(ok.map((k, j) => [k, rwds[j]]));
  let r = { ok: true };
  for (let k = 0; k < lote.length; k++) {
    const i = lote[k];
    const refazendo = !!i._refazendo; delete i._refazendo;
    if (!_auto() || _emJogo() || _economia()) break;   // pausou, começou um jogo ou passou do teto de RAM no meio do lote
    r = await marcarUma(i, refazendo ? livres.filter((p) => p.local) : livres, { refazendo, ni: nis[k] || undefined, rwd: porK.get(k) });
  }
  for (const i of lote) delete i._refazendo;
  return r;
}

function _proximo(localOk) {
  while (_prioridade.length) {
    const i = banco.pega(_prioridade.shift());
    if (i && !i.semMini) return i;   // pedido da pessoa: marca mesmo se já tinha (remarcar) ou se falhou antes
  }
  let melhor = null;
  for (const i of banco.todos()) {
    if (i.ia || i.semMini || (i.iaFalhou && i.iaFalhou >= 2) || ocupados.has(i.id)) continue;
    if (!melhor || (i.add || 0) > (melhor.add || 0)) melhor = i;   // as mais novas primeiro
  }
  if (melhor || !localOk) return melhor;
  /* tudo marcado: refaz o que ainda não está no padrão (WD, ou Ollama no lugar da nuvem) */
  if (_refazer()) {
    const wdOk = _wdUsavel();
    for (const i of banco.todos()) {
      if (!_paraRefazer(i, wdOk)) continue;
      if (!melhor || (i.add || 0) > (melhor.add || 0)) melhor = i;
    }
    if (melhor) { melhor._refazendo = true; return melhor; }
  }
  /* PC parado e Ollama aberto: as descrições e fotos que ficaram pendentes no modo leve */
  if (!_usando() && _ollamaUsavel()) {
    for (const i of banco.todos()) {
      if (!_pendente(i)) continue;
      if (!melhor || (i.add || 0) > (melhor.add || 0)) melhor = i;
    }
    if (melhor) melhor._pend = melhor.ia.fotoPend ? 'foto' : 'desc';
  }
  return melhor;
}
const _pendente = (i) => !!(i.ia && i.ia.por === 'wd' && !i.semMini && (i.ia.fotoPend || (i.ia.descPend && !(i.ia.descFalhou >= 2))));
/* Refazer: com o WD Tagger instalado, tudo que ele ainda não viu passa por ele (rápido, e a descrição antiga é mantida);
 * sem ele, o Ollama refaz só o que a nuvem marcou, para ficar tudo no mesmo padrão (o que o WD fez nunca volta para o Ollama). */
/* wdOk: passe o _wdUsavel() de fora ao varrer as 50 mil imagens (ele confere os arquivos do WD no disco: 100 mil consultas por contagem) */
const _paraRefazer = (i, wdOk = _wdUsavel()) => i.ia && i.ia.por !== 'orPago' && !i.semMini && !(i.iaFalhouLocal >= 2) && (wdOk ? !i.ia.wdVisto : i.ia.por !== 'ollama' && i.ia.por !== 'wd');   // o que foi pago fica como está

async function _gravaNoEagle(i, ia, antiga) {
  if (i.fonte !== 'eagle' || config().get('galeria.eagleGravarTags', true) === false) return;
  const eagle = require('../eagle-bridge');
  const atual = await eagle.info(i.eid);   // lê de novo: a pessoa pode ter mexido no Eagle agora há pouco
  if (!atual.ok || !atual.item) return;
  const novas = require('./tagsGer').lista(ia.pt).slice(0, 12);   // com os nomes que a pessoa escolheu (juntadas/renomeadas)
  /* Ao refazer: tira só as tags que o próprio Du-Du acrescentou da outra vez (ia.eagleAdd) e que a marcação nova
   * não repete. Tag que já existia antes, ou que a pessoa pôs, nunca é apagada. */
  const tirar = new Set(((antiga && antiga.eagleAdd) || []).filter((t) => !novas.includes(t)));
  const base = (atual.item.tags || []).filter((t) => !tirar.has(t));
  ia.eagleAdd = novas.filter((t) => !base.includes(t));
  const tags = [...new Set([...base, ...novas])];
  const campos = { tags };
  const nota = String(atual.item.annotation || '').trim();
  if (ia.desc && (!nota || (antiga && antiga.desc && nota === antiga.desc))) campos.annotation = ia.desc;   // vazia, ou ainda é a descrição antiga do Du-Du
  const r = await eagle.atualizar(i.eid, campos);
  if (r.ok) { i.tags = tags; if (campos.annotation) i.nota = campos.annotation; }
}

/* ---------- as IAs grátis, em ordem ----------
 * 1) Gemini grátis (chave ai.gemini.key)
 * 2) Modelos grátis do OpenRouter (":free" / roteador openrouter/free) com a chave do OpenRouter que a pessoa já usa.
 *    Nunca o modelo pago configurado: a lista é forçada. Limite do OpenRouter: 50/dia, ou 1.000/dia para quem já
 *    comprou US$ 10 em créditos alguma vez. galeria.openrouterGratis=false desliga; galeria.openrouterModelos troca a lista.
 * Quando uma acaba a cota do dia, a outra continua. */
const msgs = (ctx) => [{ role: 'user', content: 'Catalogue esta imagem.' + (ctx ? '\n' + ctx : '') }];
function _meiaNoiteUTC() { const d = new Date(); d.setUTCHours(24, 5, 0, 0); return d.getTime(); }
/* WD e Ollama vêm DESLIGADOS (2.3.3, pedido do Lucas: pesam no PC); quem quiser liga na janela IA… da Galeria */
const _ollamaLigado = () => config().get('galeria.ollama', false) === true;
/* Ollama: no PC da pessoa, sem limite e sem freio. Fica de fora durante jogos (a placa é do jogo). */
/* Modo leve (ligado por padrão): enquanto a pessoa usa o PC (mexeu no mouse/teclado no último minuto), a IA marca
 * sem o Ollama, que é o que pesa (80–90% da placa por imagem); o WD continua (leve, ~1 GB da placa, em rajadas).
 * As descrições e as fotos que precisam do Ollama ficam pendentes e são feitas quando o PC fica parado. */
let _idle = () => { try { return require('electron').powerMonitor.getSystemIdleTime(); } catch (_) { return 9999; } };
const _modoLeve = () => config().get('galeria.modoLeve', true) !== false;
const _usando = () => { try { return _modoLeve() && _idle() < 60; } catch (_) { return false; } };
/* alguém mexeu no PC no último minuto (vale com ou sem o modo leve): o WD marca uma imagem por vez, com folga entre elas,
 * para a placa nunca ficar presa e o Windows conseguir desenhar o mouse; parado, volta para o lote de 8 */
const _pessoaAtiva = () => { try { return _idle() < 60; } catch (_) { return false; } };
/* Só nuvem: com um ajudante grátis ligado (Gemini do dia / NVIDIA), a IA local não roda (pesa no PC) e o laço daqui para */
const _soNuvem = () => { try { return require('./ajudantes').algumLigado(); } catch (_) { return false; } };
const _ollamaUsavel = () => _ollamaLigado() && !_soNuvem() && ollama().ultimoStatus().online && !!ollama().modelo() && !_emJogo();
const _refazer = () => config().get('galeria.ollamaRefazer', true) !== false;
/* WD Tagger: modelo só de tags (ilustração/anime), no PC da pessoa e bem rápido. Quando instalado e ligado, ele dá as tags
 * e o Ollama (se estiver aberto) só escreve a frase de descrição. Foto, 3D realista e imagem que ele não reconhece
 * ("fraco") vão para o caminho normal (Ollama / nuvem). Fica de fora durante jogos. */
const _wdLigado = () => config().get('galeria.wd', false) === true;
let _wdPausa = 0;
const _wdUsavel = () => { try { return _wdLigado() && !_soNuvem() && Date.now() >= _wdPausa && wd().instalado() && !_emJogo(); } catch (_) { return false; } };
const PROMPT_DESC = `Você descreve imagens de referência de um artista. Responda SÓ com JSON: {"descricao":"..."}
- descricao: uma frase de até 25 palavras em português dizendo o que a imagem mostra.
Descreva só o que dá para ver. Não identifique pessoas reais pelo nome. Não escreva nada fora do JSON.`;
async function _descricaoOllama(b64, ctx, tags) {
  const m = ollama().modelo();
  const dica = [ctx, tags.length ? 'Tags já identificadas: ' + tags.slice(0, 16).join(', ') + '.' : ''].filter(Boolean).join('\n');
  const txt = await ollama().chama(PROMPT_DESC, b64, dica, m);
  _carregado = m;
  const a = txt.indexOf('{'), b = txt.lastIndexOf('}');
  let j = null; try { j = JSON.parse(txt.slice(a, b + 1)); } catch (_) {}
  return String((j && j.descricao) || '').trim().slice(0, 240);
}
const PROVEDORES = [
  {
    id: 'ollama', nome: 'Ollama', local: true,
    tem: () => _ollamaUsavel(),
    rotulo: () => 'Ollama (' + ollama().modelo() + ')',
    chama: async (b64, ctx) => { const m = ollama().modelo(); const t = await ollama().chama(PROMPT, b64, ctx, m); _carregado = m; return t; },
    cota: () => false,
    limite: () => true,   // fechou, travou ou deu erro: tenta de novo em 90 s (enquanto isso, a nuvem cobre)
    zera: () => Date.now() + 90 * 1000
  },
  {
    id: 'gemini', nome: 'Gemini',
    tem: () => _temGemini(),
    chama: (b64, ctx) => gemini().call(PROMPT, msgs(ctx), { image: b64, json: true, light: true, tarefa: 'visao', maxTokens: 700, mediaResolution: 'MEDIA_RESOLUTION_LOW' }),
    cota: (m) => /limite do plano grátis por hoje/i.test(m),
    limite: (m) => /limite|429|sobrecarregado/i.test(m),
    zera: () => _meiaNoitePT()
  },
  {
    id: 'orGratis', nome: 'OpenRouter grátis',
    tem: () => config().get('galeria.openrouterGratis', true) !== false && (() => { try { return openrouter().temChave(); } catch (_) { return false; } })(),
    chama: (b64, ctx) => {
      const l = config().get('galeria.openrouterModelos', null);
      const modelos = Array.isArray(l) && l.length ? l.map(String).filter((x) => /:free$|^openrouter\/free$/.test(x)) : ['openrouter/free'];
      return openrouter().call(PROMPT, msgs(ctx), { image: b64, json: true, maxTokens: 700, modelos: modelos.length ? modelos : ['openrouter/free'] });
    },
    cota: (m) => /per[- ]?day|por dia|daily|free-models-per-day/i.test(m),
    limite: (m) => /429|rate.?limit|em pausa|limite/i.test(m),
    fatal: (m) => /sem crédito|não aceita|402/i.test(m),   // saldo negativo ou chave recusada: para até amanhã
    zera: () => _meiaNoiteUTC()
  }
];
const _disponiveis = () => PROVEDORES.filter((p) => p.tem());

async function marcarUma(i, provs, opc = {}) {
  const ni = opc.ni || await _imagem(i);
  if (!ni) { i.semMini = true; banco.poe(i); return { ok: false, msg: 'Não consegui abrir a imagem.' }; }
  let _b64 = null;   // o JPEG só é gerado se alguma IA de texto (Ollama/nuvem) for usar: o WD lê a imagem direto
  const b64de = () => (_b64 || (_b64 = ni.toJPEG(80).toString('base64')));
  let txt = null, prov = null, ultimo = { ok: false, msg: 'Nenhuma IA grátis disponível agora.' };
  let ctx = ''; try { ctx = require('./index').contextoIa(i); } catch (_) {}
  provs = provs || _disponiveis();
  let rwd = null;
  if (!opc.semWd && _wdUsavel()) {
    try { rwd = opc.rwd || await wd().marcar(ni); }
    catch (e) { _wdPausa = Date.now() + 90 * 1000; ultimo = { ok: false, msg: 'WD Tagger: ' + String((e && e.message) || e).slice(0, 200) }; }
    /* modo leve: com a pessoa usando o PC, o Ollama não entra (nem para foto); a foto fica com as tags do WD por enquanto */
    const comLocal = provs.filter((p) => Date.now() >= _pausas[p.id]);
    const outrasLeves = _usando() && comLocal.some((p) => p.local);
    const outras = _usando() ? comLocal.filter((p) => !p.local) : comLocal;
    if (rwd && (!rwd.fraco || !outras.length)) {
      const t = wdPt().tagsDe(rwd);
      if (t.pt.length) {
        const antiga = i.ia || null;
        let desc = '', comDesc = false;
        if (antiga && antiga.desc) desc = antiga.desc;   // refazendo: a descrição que já existia continua (só as tags mudam)
        else if (_ollamaUsavel() && !_usando()) { try { desc = await _descricaoOllama(b64de(), ctx, t.pt); comDesc = true; } catch (_) {} }
        const ia = { pt: t.pt, en: t.en, sin: [], desc, tipo: t.tipo, classe: rwd.classif, t: Date.now(), por: 'wd', modelo: wd().NOME_MODELO, wdVisto: true, wdTr: wdPt().VERSAO };
        if (!desc) ia.descPend = true;   // o Ollama escreve quando o PC estiver parado
        if (rwd.fraco) { ia.wdFraco = true; if (outrasLeves) ia.fotoPend = true; }   // foto: o Ollama refaz quando o PC estiver parado
        _ultProv = 'WD Tagger' + (comDesc ? ' + Ollama' : ''); _ultLocal = true;
        i.ia = ia; delete i.iaFalhou; delete i.iaFalhouLocal;
        try { await _gravaNoEagle(i, ia, antiga); } catch (_) {}
        banco.poe(i);
        return { ok: true };
      }
    }
    /* foto/3D/imagem que o WD não reconhece: segue pelo caminho normal; refazendo uma que o Ollama já fez, fica como está */
    if (rwd && i.ia && i.ia.por === 'ollama' && opc.refazendo) {
      i.ia.wdVisto = true; i.ia.classe = rwd.classif; banco.poe(i); _ultLocal = true; _ultProv = 'WD Tagger';
      return { ok: true };
    }
  }
  for (const p of provs) {
    if (Date.now() < _pausas[p.id]) continue;
    try { txt = await p.chama(b64de(), ctx); prov = p; break; }
    catch (e) {
      const m = String((e && e.message) || e);
      if (p.cota(m) || (p.fatal && p.fatal(m))) _pausas[p.id] = p.zera();
      else if (p.limite(m)) _pausas[p.id] = Date.now() + 90 * 1000;
      if (p.local) ollama().status(true).catch(() => {});
      ultimo = { ok: false, msg: p.nome + ': ' + m.slice(0, 200) };
    }
  }
  if (!prov) {
    /* o WD não serviu e nenhuma outra IA está livre: conta como falha para não ficar tentando a mesma imagem sem parar */
    if (rwd) { if (i.ia) i.ia.wdVisto = true; else i.iaFalhou = (i.iaFalhou || 0) + 1; banco.poe(i); }
    return ultimo;
  }
  if (!prov.local) _conta();   // o teto diário é só das IAs da nuvem
  _ultProv = prov.rotulo ? prov.rotulo() : prov.nome; _ultLocal = !!prov.local;
  const ia = _parse(txt);
  if (!ia) {
    if (i.ia) i.iaFalhouLocal = (i.iaFalhouLocal || 0) + 1;   // refazendo: a marcação antiga continua
    else i.iaFalhou = (i.iaFalhou || 0) + 1;
    banco.poe(i); return { ok: false, msg: prov.nome + ' respondeu num formato que não entendi.' };
  }
  ia.t = Date.now(); ia.por = prov.id; if (prov.local) ia.modelo = ollama().modelo();
  if (rwd) { ia.wdVisto = true; ia.classe = rwd.classif; }
  const antiga = i.ia || null;
  i.ia = ia; delete i.iaFalhou; delete i.iaFalhouLocal;
  try { await _gravaNoEagle(i, ia, antiga); } catch (_) {}
  banco.poe(i);
  return { ok: true };
}

/** Grava uma marcação vinda de fora (lote pago): igual ao fim do marcarUma. */
async function _salvaIa(i, ia) {
  const antiga = i.ia || null;
  i.ia = ia; delete i.iaFalhou; delete i.iaFalhouLocal;
  try { await _gravaNoEagle(i, ia, antiga); } catch (_) {}
  banco.poe(i);
}

function _meiaNoitePT() {
  const pt = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
  const falta = (24 * 3600 - (pt.getHours() * 3600 + pt.getMinutes() * 60 + pt.getSeconds())) * 1000;
  return Date.now() + Math.max(60000, falta) + 5 * 60000;
}

function _agenda(ms) {
  clearTimeout(_timer);
  _timer = setTimeout(_passo, ms);
}

/** Pendência do modo leve, feita com o PC parado: só a descrição (Ollama), ou a foto inteira pelo Ollama. */
async function _fazPendente(i, tipo) {
  const ia = i.ia;
  if (tipo === 'desc') {
    let ctx = ''; try { ctx = require('./index').contextoIa(i); } catch (_) {}
    const b64 = await _jpeg(i);
    let desc = '';
    if (b64) { try { desc = await _descricaoOllama(b64, ctx, ia.pt || []); } catch (_) {} }
    _ultProv = 'Ollama (descrições)'; _ultLocal = true;
    if (desc) { ia.desc = desc; delete ia.descPend; delete ia.descFalhou; }
    else ia.descFalhou = (ia.descFalhou || 0) + 1;
    banco.poe(i);
    return desc ? { ok: true } : { ok: false, msg: 'O Ollama não escreveu a descrição.' };
  }
  /* foto: o WD é fraco em foto; o Ollama marca de novo (tags e descrição) e a classificação do WD continua */
  const classe = ia.classe;
  const r = await marcarUma(i, _disponiveis().filter((p) => p.local), { semWd: true, refazendo: true });
  if (r.ok && i.ia) { i.ia.wdVisto = true; if (classe) i.ia.classe = classe; delete i.ia.fotoPend; banco.poe(i); }
  else if (i.ia) { delete i.ia.fotoPend; banco.poe(i); }   // não insiste: fica com as tags do WD
  return r;
}

/** Tira da placa de vídeo o que o Du-Du carregou (Ollama e WD Tagger). */
function _soltaPlaca() {
  if (_carregado) { const m = _carregado; _carregado = ''; ollama().descarregar(m); }
  try { if (wd().estado().carregado) wd().descarregar(); } catch (_) {}
}

async function _passo() {
  _timer = null;
  if (_rodando) return;
  _motivo = '';
  if (_comparando) return;   // "Comparar modelos" usa a placa; volta quando terminar
  if (_emJogo()) _soltaPlaca();   // libera a VRAM pro jogo
  if (!_auto() && !_prioridade.length) { _motivo = 'desligado'; return; }
  if (_soNuvem() && !_prioridade.length) { _motivo = 'nuvem'; _soltaPlaca(); return; }   // os ajudantes da nuvem marcam; "Marcar agora" ainda passa por aqui (só nuvem)
  const wdOk = _wdUsavel();
  const disp = _disponiveis();
  if (!disp.length && !wdOk) { _motivo = 'sem-ia'; return; }
  let livres = disp.filter((p) => Date.now() >= _pausas[p.id]);
  if (!livres.length && !wdOk) { const ate = Math.min(...disp.map((p) => _pausas[p.id])); _motivo = 'pausa'; _agenda(Math.min(ate - Date.now() + 500, 30 * 60000)); return; }
  const lim = _limiteDia();
  if (lim && _dia().n >= lim) livres = livres.filter((p) => p.local);   // teto da nuvem: o Ollama e o WD continuam
  if (!livres.length && !wdOk) { _motivo = 'teto'; _agenda(30 * 60000); return; }
  const localOk = wdOk || livres.some((p) => p.local);
  const lote = _lote(localOk);
  if (lote) {
    _rodando = true;
    try { const r = await _marcaLote(lote, livres); _ultErro = r.ok ? '' : r.msg; require('./index').aposMarcar(); }
    finally { _rodando = false; }
    _agenda(_ultLocal ? (_pessoaAtiva() ? 600 : 100) : _intervalo());
    return;
  }
  const i = _proximo(localOk);
  if (!i) { _motivo = 'em-dia'; return; }
  const refazendo = !!i._refazendo; delete i._refazendo;
  const pend = i._pend; delete i._pend;
  _rodando = true;
  try {
    let r;
    if (pend) r = await _fazPendente(i, pend);
    else r = await marcarUma(i, refazendo ? livres.filter((p) => p.local) : livres, { refazendo });
    _ultErro = r.ok ? '' : r.msg;   // as pausas por cota/limite já foram marcadas em marcarUma
    require('./index').aposMarcar();
  } finally { _rodando = false; }
  /* no PC local não tem cota: uma atrás da outra. No modo leve, com a pessoa usando o PC, só o Ollama fica de fora
   * (é ele que pesa); o WD segue quase no mesmo ritmo, com uma folguinha entre uma imagem e outra */
  _agenda(_ultLocal ? (_pessoaAtiva() ? 600 : 100) : _intervalo());
}

/** Chamado quando entram imagens novas (indexação/sincronização). */
function acorda() { if (!_rodando && !_timer) _agenda(1500); }

/** Põe imagens no começo da fila (botão "Marcar agora"); funciona mesmo com o automático desligado. */
function marcarAgora(ids) {
  for (const id of [].concat(ids || []).reverse()) {
    const i = banco.pega(id);
    if (i) { delete i.iaFalhou; if (!_prioridade.includes(id)) _prioridade.unshift(id); }   // a marcação antiga só é trocada quando a nova chegar
  }
  for (const k of Object.keys(_pausas)) if (_pausas[k] - Date.now() < 5 * 60000) _pausas[k] = 0;   // pausas curtas caem; cota do dia continua
  _agenda(300);
  return { ok: true };
}

function ligar(on) {
  config().set('galeria.marcarAuto', !!on);
  if (on) _agenda(500); else { clearTimeout(_timer); _timer = null; _motivo = 'desligado'; }
  return { ok: true, ligado: !!on };
}

/* contagem da fila: percorrer 50 mil imagens custa ~35 ms; só refaz quando alguma imagem mudou */
let _contFila = { vb: -1, t: 0, chave: '', fila: 0, refazer: 0 };
function estado() {
  const chave = String(_wdUsavel()) + _refazer() + _ollamaUsavel() + _modoLeve();   // o que muda a conta (refazer/pendentes) sem mudar o banco
  /* contar 50 mil imagens pesa; marcando sem parar o banco muda o tempo todo: no máximo uma contagem a cada 5 s */
  if (!(_contFila.chave === chave && (_contFila.vb === banco.versao() || Date.now() - _contFila.t < 5000))) {
    let f = 0, r = 0, pe = 0;
    const fimM = require('./lentidao').medir('contar a fila');
    const wdOk = _wdUsavel();
    for (const i of banco.todos()) { if (!i.ia && !i.semMini && !(i.iaFalhou >= 2)) f++; else if (_paraRefazer(i, wdOk)) r++; else if (_pendente(i)) pe++; }
    fimM();
    _contFila = { vb: banco.versao(), t: Date.now(), chave, fila: f, refazer: r, pendentes: pe };
  }
  const { fila, refazer, pendentes } = _contFila;
  const st = ollama().ultimoStatus();
  return {
    ligado: _auto(), gemini: _temGemini(), openrouter: PROVEDORES[2].tem(), fila, hoje: _dia().n, limite: _limiteDia(),
    refazer: _refazer() ? refazer : 0, local: _ultLocal,
    ollama: { ligado: _ollamaLigado(), online: st.online, modelo: ollama().modelo(), emJogo: _emJogo(), refazer: _refazer(),
      instalado: (() => { try { return require('./instalaOllama').instalado(); } catch (_) { return false; } })(),
      instalacao: (() => { try { return require('./instalaOllama').estado(); } catch (_) { return null; } })(),
      modelos: st.modelos.filter((m) => m.visao).map((m) => ({ nome: m.nome, gb: Math.round((m.tamanho / 1e9) * 10) / 10 })) },
    wd: (() => { try { const e = wd().estado(); return { ligado: _wdLigado(), instalado: e.instalado, baixando: e.baixando, erro: e.erro, placa: e.placa, emJogo: _emJogo() }; } catch (_) { return null; } })(),
    comparando: _comparando,
    ajudantes: (() => { try { return require('./ajudantes').estado(); } catch (_) { return null; } })(),
    leve: { ligado: _modoLeve(), usando: _usando(), pendentes },
    pago: (() => { try { const lp = require('./lotePago'); return Object.assign(lp.estado(), { modeloPadrao: config().get('galeria.lotePago.modelo', lp.MODELO_PADRAO), limitePadrao: +config().get('galeria.lotePago.limite', 3) || 3, gastoTotal: +config().get('galeria.lotePago.gastoTotal', 0) || 0, ultimo: config().get('galeria.lotePago.ultimo', null), temChave: (() => { try { return !!require('../../ai/openrouter-client').chave(); } catch (_) { return false; } })() }); } catch (_) { return null; } })(),
    motivo: _rodando ? 'marcando' : _motivo, provedor: _ultProv, erro: _ultErro,
    pausaAte: (() => { const d = _disponiveis(); if (!d.length || d.some((p) => Date.now() >= _pausas[p.id])) return 0; return Math.min(...d.map((p) => _pausas[p.id])); })()
  };
}

/* ---------- "Comparar modelos": as mesmas imagens em cada modelo com visão, medindo o tempo ---------- */
async function comparar(n, nomes) {
  if (_comparando) return { ok: false, msg: 'Já estou comparando.' };
  const st = await ollama().status(true);
  if (!st.online) return { ok: false, msg: 'O Ollama não está aberto. Abra o Ollama (ícone perto do relógio) e tente de novo.' };
  const lista = st.modelos.filter((m) => m.visao && (!Array.isArray(nomes) || !nomes.length || nomes.includes(m.nome)));
  if (!lista.length) return { ok: false, msg: 'Nenhum modelo com visão instalado. No terminal: ollama pull gemma3:4b' };
  if (_emJogo()) return { ok: false, msg: 'Feche o jogo antes: a comparação usa a placa de vídeo.' };
  n = Math.max(3, Math.min(20, +n || 8));
  const cand = banco.todos().filter((i) => !i.semMini);
  for (let k = cand.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [cand[k], cand[j]] = [cand[j], cand[k]]; }
  const imgs = [];
  for (const i of cand) { if (imgs.length >= n) break; const b64 = await _jpeg(i).catch(() => null); if (b64) imgs.push({ i, b64 }); }
  if (!imgs.length) return { ok: false, msg: 'Não achei imagens para comparar.' };
  _comparando = { feito: 0, total: imgs.length * lista.length, modelo: '' };
  clearTimeout(_timer); _timer = null;
  for (let k = 0; _rodando && k < 400; k++) await new Promise((r) => setTimeout(r, 250));   // espera a imagem em andamento
  const out = [];
  try {
    if (_carregado) { await ollama().descarregar(_carregado); _carregado = ''; }
    for (const m of lista) {
      _comparando.modelo = m.nome;
      const tempos = [], resultados = [];
      let falhas = 0;
      for (const { i, b64 } of imgs) {
        let ctx = ''; try { ctx = require('./index').contextoIa(i); } catch (_) {}
        const t0 = Date.now();
        let ia = null, erro = '';
        try { ia = _parse(await ollama().chama(PROMPT, b64, ctx, m.nome)); if (!ia) erro = 'formato'; } catch (e) { erro = String((e && e.message) || e).slice(0, 120); }
        tempos.push(Date.now() - t0);
        if (!ia) falhas++;
        resultados.push(ia ? { pt: ia.pt, desc: ia.desc } : { erro });
        _comparando.feito++;
      }
      const resto = tempos.slice(1);
      const media = Math.round((resto.length ? resto : tempos).reduce((a, b) => a + b, 0) / (resto.length || tempos.length));
      out.push({ nome: m.nome, gb: Math.round((m.tamanho / 1e9) * 10) / 10, primeiraMs: tempos[0], mediaMs: media, falhas, resultados, porDia: media ? Math.round(86400000 / (media + 100)) : 0 });
      await ollama().descarregar(m.nome);   // um modelo por vez na placa
    }
  } finally {
    _comparando = null;
    _agenda(800);
  }
  return { ok: true, imagens: imgs.map(({ i }) => i.id), modelos: out };
}

function escolherModelo(nome) {
  const st = ollama().ultimoStatus();
  if (nome && !st.modelos.some((m) => m.nome === nome && m.visao)) return { ok: false, msg: 'Esse modelo não está instalado ou não entende imagem.' };
  const antes = ollama().modelo();
  config().set('galeria.ollamaModelo', String(nome || ''));
  if (_carregado && _carregado !== ollama().modelo()) { ollama().descarregar(_carregado); _carregado = ''; }
  if (antes !== ollama().modelo()) _agenda(500);
  return { ok: true, modelo: ollama().modelo() };
}
function opcoesOllama(o) {
  if (o && typeof o.ligado === 'boolean') { config().set('galeria.ollama', o.ligado); if (!o.ligado && _carregado) { ollama().descarregar(_carregado); _carregado = ''; } }
  if (o && typeof o.refazer === 'boolean') config().set('galeria.ollamaRefazer', o.refazer);
  _vigiar().then(() => _agenda(500));
  return { ok: true };
}

/** Liga/desliga o modo leve. */
function opcoesLeve(o) {
  if (o && typeof o.ligado === 'boolean') config().set('galeria.modoLeve', o.ligado);
  _agenda(500);
  return { ok: true };
}

/** Liga/desliga o WD Tagger. Desligar tira o modelo da memória. */
function opcoesWd(o) {
  if (o && typeof o.ligado === 'boolean') { config().set('galeria.wd', o.ligado); if (!o.ligado) { try { wd().descarregar(); } catch (_) {} } }
  _wdPausa = 0; _agenda(500);
  return { ok: true };
}
function instalarWd() { config().set('galeria.wd', true); return wd().instalar(); }   // pediu para instalar: quer usar (o padrão é desligado)

/* WD Tagger baixa sozinho (sem perguntar) na primeira vez que o Du-Du abre com imagens na Galeria: o instalador
 * fica leve e ninguém precisa achar o botão. Não baixa se a pessoa desligou o WD; se falhar, tenta de novo
 * depois de 30 min (e no próximo início do Du-Du). */
let _wdAutoT = 0;
const _wdAutoIni = Date.now();
function _wdAuto() {
  try {
    if (!_wdLigado() || config().get('galeria.wdAuto', false) !== true) return;   // baixar ~470 MB sozinho: só se a pessoa pedir
    if (Date.now() - _wdAutoIni < (_wdEspera.ms)) return;          // deixa o Du-Du terminar de abrir
    if (Date.now() - _wdAutoT < 30 * 60000) return;
    const e = wd().estado();
    if (e.instalado || e.baixando) return;
    if (!banco.todos().length) return;                              // sem imagens na Galeria, não precisa
    _wdAutoT = Date.now();
    wd().instalar();
  } catch (_) {}
}
const _wdEspera = { ms: 60000 };

let _usavelAntes = false;
async function _vigiar() {
  if (_soNuvem()) { if (!_rodando) _soltaPlaca(); return; }   // só nuvem: nada local roda nem fica na placa
  _wdAuto();
  /* o WD Tagger voltou (fim do jogo, pausa por erro acabou): retoma se tinha parado por falta de IA */
  if (_motivo === 'sem-ia' && _wdUsavel() && !_rodando && !_timer && !_comparando) _agenda(500);
  /* PC ficou parado: as pendências do modo leve (descrições e fotos) começam */
  if (_motivo === 'em-dia' && !_usando() && !_rodando && !_timer && !_comparando && _ollamaUsavel() && banco.todos().some(_pendente)) _agenda(500);
  if (!_ollamaLigado()) { if (_emJogo() && !_rodando) _soltaPlaca(); return; }
  const antes = _usavelAntes;
  await ollama().status(true).catch(() => {});
  _usavelAntes = _ollamaUsavel();
  if (_emJogo() && !_rodando) _soltaPlaca();
  if (!antes && _ollamaUsavel() && !_rodando && !_comparando && _motivo !== 'desligado') { _pausas.ollama = 0; _agenda(500); }
}
function init() {
  if (_iniciado) return; _iniciado = true;
  /* dicionário de tradução cresceu: retraduz as marcações antigas do WD (rápido, sem rodar o modelo) */
  try {
    let n = 0;
    for (const i of banco.todos()) {
      let mudou = wdPt().retraduz(i.ia);
      /* fotos que o WD marcou antes de saber reconhecer foto ("realista"): voltam pra fila, e vão pro Ollama */
      if (i.ia && i.ia.por === 'wd' && !i.ia.wdFraco && !i.ia.wdFoto && (i.ia.pt || []).includes('realista')) { i.ia.wdVisto = false; i.ia.wdFoto = 1; mudou = true; }
      if (i.ia && i.ia.por === 'wd' && !i.ia.desc && !i.ia.descPend && !(i.ia.descFalhou >= 2)) { i.ia.descPend = true; mudou = true; }
      if (mudou) { banco.poe(i); n++; }
    }
    if (n) console.log('[marcador] marcações do WD atualizadas:', n);
  } catch (_) {}
  _agenda(3000);
  _vigiar();
  _vigia = setInterval(_vigiar, 20000); if (_vigia.unref) _vigia.unref();
  /* ajudantes grátis da nuvem (Gemini do dia, NVIDIA): só se a pessoa ligou */
  setTimeout(() => { try { require('./ajudantes').iniciar(); } catch (e) { console.warn('[ajudantes] iniciar:', e && e.message); } }, 8000);
}
function shutdown() { clearTimeout(_timer); _timer = null; clearInterval(_vigia); _vigia = null; try { wd().descarregar(); } catch (_) {} try { require('./ajudantes').parar(); } catch (_) {} }

module.exports = { init, shutdown, acorda, marcarAgora, ligar, estado, marcarUma, comparar, escolherModelo, opcoesOllama, opcoesWd, opcoesLeve, instalarWd, _setIdle: (f) => { _idle = f; }, _vigiar, _parse, _limpa, PROMPT, PROMPT_DESC, _wdAuto, _wdEspera, ocupados, _jpeg, _salvaIa, _zeraPausas: () => { for (const k of Object.keys(_pausas)) _pausas[k] = 0; }, _recontar: () => { _contFila.t = 0; _contFila.vb = -1; }, _setSharp: (m) => { _sharp = m; } };
