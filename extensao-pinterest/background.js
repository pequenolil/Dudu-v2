'use strict';
/*
 * Fila de downloads da extensão (service worker).
 * - Recebe a lista de pins do content script e salva em Downloads/Pinterest/<pasta>/[<seção>/]<id do pin>.<ext>
 * - Pula o que já foi baixado antes (lista por pasta em chrome.storage.local), então rodar de novo só pega os novos.
 * - 3 downloads por vez, com pausa; se a original falhar, tenta a versão menor.
 * - Grava _pins-001.json, _pins-002.json... (1000 pins cada) com título, descrição e link: a Galeria do Du-Du lê.
 * - A fila fica salva: se o Chrome desligar o service worker, um alarme retoma. Ao retomar, a lista é relida
 *   do começo pulando o que já está baixado (rápido), então nada que estava "no meio" se perde.
 *
 * Armazenamento: 'fila' = estado pequeno (gravado a cada 15 downloads); 'fi:0', 'fi:1'… = a lista em pedaços de 1500
 * (gravada uma vez; um pedaço gigante só pesava demais);
 * 'baixados:<pasta>' = ids já baixados daquela pasta.
 */
const SIMULTANEOS = 3;
const PAUSA_MS = 250;
const LOTE_META = 1000;

let rodando = false;
let geracao = 0;      // cada rodada tem um número: trabalhador de rodada velha para sozinho
let estado = null;   // { chave, nome, pasta, total, i, ok, antes, videosPulados, falhas: {id: erro}, pausado, cancelado, inicio, fim, modo, videos, metaGravada }
let itens = null;    // [{ id, url, alt, ext, video, titulo, desc, link, cor, secao }]

/* ---------- nomes de arquivo seguros no Windows ---------- */
function limpaNome(s, max) {
  let t = String(s || '').normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/[. ]+$/g, '').replace(/^[. ]+/g, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(t)) t = '_' + t;
  return (t || 'sem nome').slice(0, max || 80).trim();
}

const salvar = () => chrome.storage.local.set({ fila: estado });
async function carregar() {
  const r = await chrome.storage.local.get(['fila', 'fila-itens']);
  estado = r.fila || null;
  if (estado && estado.lotes) {
    const ks = Array.from({ length: estado.lotes }, (_, k) => 'fi:' + k);
    const p = await chrome.storage.local.get(ks);
    itens = [];
    for (const k of ks) if (Array.isArray(p[k])) for (const x of p[k]) itens.push(x);
  } else itens = r['fila-itens'] || null;   // fila gravada pela versão anterior
  return estado;
}

/* ---------- interface de downloads do navegador ----------
 * Com milhares de downloads, o balão/painel de downloads do navegador abrindo para cada imagem pesa muito.
 * Chrome 115+ deixa a extensão esconder isso enquanto baixa (permissão downloads.ui). No Vivaldi a opção
 * fica nas configurações dele (Exibir downloads automaticamente / Notificar downloads concluídos). */
function uiDownloads(ligada) {
  try { if (chrome.downloads.setUiOptions) chrome.downloads.setUiOptions({ enabled: !!ligada }).catch(() => {}); } catch (_) {}
}
async function baixados(chave) { const k = 'baixados:' + chave; const r = await chrome.storage.local.get(k); return new Set(r[k] || []); }
async function trocaBaixados(chave, set) { await chrome.storage.local.set({ ['baixados:' + chave]: [...set] }); }   // substitui (usado ao conferir apagados)
async function idsDownload(chave) { const k = 'dl:' + chave; const r = await chrome.storage.local.get(k); return r[k] || {}; }
async function guardaIdsDownload(chave, novos) {
  const k = 'dl:' + chave; const r = await chrome.storage.local.get(k);
  await chrome.storage.local.set({ [k]: Object.assign(r[k] || {}, novos) });
}
const buscaDownloads = (q) => new Promise((res) => { try { chrome.downloads.search(q, (l) => res(chrome.runtime.lastError ? [] : (l || []))); } catch (_) { res([]); } });

/**
 * Tira da lista de "já baixados" o que a pessoa apagou do disco. O Chrome só confere se o arquivo existe quando
 * alguém faz uma busca, então busca duas vezes (a primeira dispara a conferência). Procura pelo id do download
 * e, para downloads antigos sem id guardado, pelo endereço da imagem. Download que sumiu do histórico do
 * navegador continua contando como baixado (não dá para saber).
 */
async function conferirApagados(chave, lista, feitos) {
  if (!feitos.size) return 0;
  await buscaDownloads({ limit: 0 });
  await new Promise((r) => setTimeout(r, 1200));
  const todos = await buscaDownloads({ limit: 0 });
  const porId = new Map(), porUrl = new Map();
  for (const d of todos) {
    porId.set(d.id, d);
    for (const u of [d.url, d.finalUrl]) if (u) { if (!porUrl.has(u)) porUrl.set(u, []); porUrl.get(u).push(d); }
  }
  const ids = await idsDownload(chave);
  const sumiu = (d) => !d || d.exists === false || d.state === 'interrupted';
  let tirados = 0;
  for (const it of lista) {
    if (!feitos.has(it.id)) continue;
    const d = ids[it.id] !== undefined ? porId.get(ids[it.id]) : undefined;
    let apagado;
    if (d) apagado = sumiu(d);
    else {
      const achados = [].concat(porUrl.get(it.url) || [], it.alt ? porUrl.get(it.alt) || [] : []);
      apagado = achados.length > 0 && achados.every(sumiu);
    }
    if (apagado) { feitos.delete(it.id); tirados++; }
  }
  if (tirados) await trocaBaixados(chave, feitos);
  return tirados;
}

async function guardaBaixados(chave, set) {   // soma com o que já está salvo: nunca encolhe a lista
  const k = 'baixados:' + chave; const r = await chrome.storage.local.get(k);
  for (const id of r[k] || []) set.add(id);
  await chrome.storage.local.set({ [k]: [...set] });
}

function resumo() {
  if (!estado) return null;
  const { chave, nome, pasta, total, i, ok, antes, videosPulados, pausado, cancelado, inicio, fim, modo, esperado, apagados, erroApi } = estado;
  const falhas = Object.keys(estado.falhas || {}).length;
  return { chave, nome, pasta, total, i, ok, antes, videosPulados, falhas, pausado, cancelado, inicio, fim, modo, esperado: esperado || 0, apagados: apagados || 0, erroApi: erroApi || '', rodando, feitos: antes + ok + videosPulados + falhas };
}
function avisa() { try { const p = chrome.runtime.sendMessage({ dudu: 'estado', estado: resumo() }); if (p && p.catch) p.catch(() => {}); } catch (_) {} }

/* ---------- o nome do arquivo é imposto aqui ----------
 * O Chrome deixa extensões decidirem o nome final de cada download. Outra extensão de download (ou o próprio
 * navegador) pode trocar o caminho que pedimos e jogar tudo solto em Downloads. Este ouvinte devolve o caminho
 * certo para os downloads que NÓS começamos; os outros downloads seguem como o navegador quiser. */
const pendentes = new Map();   // url -> { filename, conflictAction }
if (chrome.downloads.onDeterminingFilename) {
  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    const p = pendentes.get(item.url) || pendentes.get(item.finalUrl);
    if (p) suggest({ filename: p.filename, conflictAction: p.conflictAction });
    else suggest();
  });
}
function iniciaDownload(o, cb) {
  pendentes.set(o.url, { filename: o.filename, conflictAction: o.conflictAction });
  chrome.downloads.download(o, (id) => { setTimeout(() => pendentes.delete(o.url), 30000); cb(id); });
}

/* ---------- um download, esperando terminar ---------- */
/* O nome do arquivo é o número do pin: se ele já existe, é o MESMO pin (ex.: baixado de novo depois de o PC
 * desligar antes de a lista de baixados ser salva). Então sobrescreve em vez de criar "123 (1).jpg". */
function baixarUm(url, filename) {
  return new Promise((resolve) => {
    iniciaDownload({ url, filename, conflictAction: 'overwrite', saveAs: false }, (id) => {
      if (chrome.runtime.lastError || id === undefined) { resolve({ ok: false, erro: (chrome.runtime.lastError && chrome.runtime.lastError.message) || 'falhou' }); return; }
      let t = null;
      const fim = (r) => { chrome.downloads.onChanged.removeListener(ouvir); clearTimeout(t); resolve(r); };
      const ouvir = (d) => {
        if (d.id !== id || !d.state) return;
        if (d.state.current === 'complete') fim({ ok: true, id });
        else if (d.state.current === 'interrupted') chrome.downloads.search({ id }, (l) => fim({ ok: false, erro: (l && l[0] && l[0].error) || 'interrompido' }));
      };
      chrome.downloads.onChanged.addListener(ouvir);
      t = setTimeout(() => chrome.downloads.cancel(id, () => fim({ ok: false, erro: 'demorou demais' })), 120000);
    });
  });
}
/* perfil inteiro: <pasta do Pinterest>/<seção>/ ; pasta única: <seção>/ */
const subpasta = (it) => [it.grupo, it.secao].filter(Boolean).map((x) => limpaNome(x, 60) + '/').join('');
const caminhoDe = (it) => estado.pasta + '/' + subpasta(it) + it.id + '.' + (it.ext || 'jpg');

/* ---------- metadados para a Galeria ----------
 * Um arquivo por vez, ESPERANDO cada um terminar de salvar (antes só esperava o download começar, e num perfil de
 * 50 mil pins só 6 dos 51 arquivos chegaram ao disco). Cada um é conferido pelo nome final e tentado até 3 vezes.
 * Devolve quantos arquivos falharam (0 = todos salvos). */
let gravandoMeta = null;
function gravaMeta() {
  if (gravandoMeta) return gravandoMeta;
  gravandoMeta = (async () => {
    const total = Math.ceil(itens.length / LOTE_META);
    let falhas = 0;
    for (let n = 0; n < total; n++) {
      const lote = itens.slice(n * LOTE_META, (n + 1) * LOTE_META);
      const obj = {
        fonte: 'pinterest', pasta: estado.nome, gerado: new Date().toISOString(), versao: 1,
        pins: lote.map((p) => ({ id: p.id, arquivo: subpasta(p) + p.id + '.' + (p.ext || 'jpg'), titulo: p.titulo, desc: p.desc, link: p.link, pin: 'https://www.pinterest.com/pin/' + p.id + '/', secao: p.secao, pasta: p.grupo || '', cor: p.cor, video: !!p.video }))
      };
      const url = 'data:application/json;base64,' + btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
      const nome = '_pins-' + String(n + 1).padStart(3, '0') + '.json';
      let ok = false;
      for (let tent = 0; tent < 3 && !ok; tent++) {
        if (tent) await new Promise((r) => setTimeout(r, 1500));
        const r = await baixarUm(url, estado.pasta + '/' + nome);
        if (!r.ok) continue;
        /* confere se foi parar no lugar certo (outro programa pode ter trocado o nome) */
        const it = await new Promise((res) => chrome.downloads.search({ id: r.id }, (l) => res((l && l[0]) || null)));
        ok = !it || !it.filename || it.filename.replace(/\\/g, '/').endsWith('/' + nome);
      }
      if (!ok) falhas++;
      avisaMeta(n + 1, total, falhas);
      await new Promise((r) => setTimeout(r, 120));
    }
    return falhas;
  })();
  return gravandoMeta.finally(() => { gravandoMeta = null; });
}
function avisaMeta(feito, total, falhas) { try { const p = chrome.runtime.sendMessage({ dudu: 'meta', feito, total, falhas }); if (p && p.catch) p.catch(() => {}); } catch (_) {} }

/* ---------- laço principal ---------- */
async function rodar() {
  if (rodando) return;
  if (!estado || !itens) await carregar();
  if (!estado || !itens || estado.pausado || estado.cancelado || estado.fim) return;
  rodando = true;
  const minha = ++geracao;
  uiDownloads(false);
  try {
    if (!estado.metaGravada) { estado.metaGravada = (await gravaMeta()) === 0; await salvar(); }
    const feitos = await baixados(estado.chave);
    estado.i = 0;                         // relê do começo: o que já foi baixado é pulado na hora
    let desdeSalvo = 0, novosIds = {};
    const proximo = () => {
      while (estado.i < itens.length) {
        const it = itens[estado.i++];
        if (feitos.has(it.id)) continue;
        if (it.video && estado.videos === 'pular') continue;
        return it;
      }
      return null;
    };
    const trabalhador = async () => {
      for (;;) {
        if (minha !== geracao || !estado || estado.pausado || estado.cancelado) return;
        const it = proximo();
        if (!it) return;
        let r = await baixarUm(it.url, caminhoDe(it));
        if (!r.ok && it.alt) r = await baixarUm(it.alt, caminhoDe(it));
        if (r.ok) {
          feitos.add(it.id);
          if (r.id !== undefined) novosIds[it.id] = r.id;
          delete estado.falhas[it.id];
          estado.ok++;
        } else if (!estado.falhas[it.id]) estado.falhas[it.id] = String(r.erro || 'falhou');
        if (++desdeSalvo >= 15) { desdeSalvo = 0; await guardaBaixados(estado.chave, feitos); await guardaIdsDownload(estado.chave, novosIds); novosIds = {}; await salvar(); avisa(); }
        await new Promise((res) => setTimeout(res, PAUSA_MS));
      }
    };
    await Promise.all(Array.from({ length: SIMULTANEOS }, trabalhador));
    if (minha !== geracao || !estado) return;
    await guardaBaixados(estado.chave, feitos);
    await guardaIdsDownload(estado.chave, novosIds);
    if (!estado.pausado && !estado.cancelado && estado.i >= itens.length) {
      estado.fim = Date.now();
      if (!estado.metaGravada) { estado.metaGravada = (await gravaMeta()) === 0; }   // tenta de novo os que faltaram
    }
    await salvar();
    avisa();
  } finally { if (minha === geracao) { rodando = false; uiDownloads(true); } }
}

/* ---------- mensagens ---------- */
async function trata(msg) {
  if (msg.dudu === 'lote') {   // pedaço da lista vindo da página; fica guardado até o 'enfileirar'
    if (!/^[\w-]{6,40}$/.test(String(msg.sessao || '')) || !Array.isArray(msg.pins)) return { ok: false };
    await chrome.storage.local.set({ ['lote:' + msg.sessao + ':' + (+msg.n || 0)]: msg.pins });
    return { ok: true };
  }
  if (msg.dudu === 'enfileirar') {
    if (rodando && estado && !estado.fim && !estado.cancelado && !estado.pausado) return { ok: false, msg: 'Já tem uma pasta baixando. Pause ou cancele antes.' };
    const nome = String((msg.info && msg.info.nome) || 'Pinterest');
    const chave = String((msg.info && msg.info.id) || nome) + (msg.cam && msg.cam.secao ? ':' + msg.cam.secao : '');
    let lista = Array.isArray(msg.pins) ? msg.pins : [];
    let pedacos = null;
    if (msg.sessao && msg.lotes) {   // junta os pedaços
      const ks = Array.from({ length: msg.lotes }, (_, k) => 'lote:' + msg.sessao + ':' + k);
      const p = await chrome.storage.local.get(ks);
      pedacos = ks.map((k) => (Array.isArray(p[k]) ? p[k] : []));
      lista = [].concat(...pedacos);
      await chrome.storage.local.remove(ks);
    }
    const feitos = await baixados(chave);
    const apagados = await conferirApagados(chave, lista, feitos);
    const videos = msg.videos === 'pular' ? 'pular' : 'capa';
    estado = {
      chave, nome, pasta: 'Pinterest/' + limpaNome(nome, 80), total: lista.length, i: 0, ok: 0,
      antes: lista.filter((x) => feitos.has(x.id)).length,
      videosPulados: videos === 'pular' ? lista.filter((x) => x.video && !feitos.has(x.id)).length : 0,
      falhas: {}, pausado: false, cancelado: false, inicio: Date.now(), fim: null, modo: msg.modo || 'api', videos, metaGravada: false,
      esperado: +msg.esperado || 0, apagados, erroApi: String(msg.erroApi || '').slice(0, 220)
    };
    itens = lista;
    // apaga a lista anterior (pedaços e formato antigo) e grava a nova em pedaços
    const velhos = Object.keys(await chrome.storage.local.get(null)).filter((k) => /^fi:\d+$/.test(k) || k === 'fila-itens');
    if (velhos.length) await chrome.storage.local.remove(velhos);
    const LOTE = 1500, grava = {};
    let nl = 0;
    for (let k = 0; k < itens.length; k += LOTE) grava['fi:' + (nl++)] = itens.slice(k, k + LOTE);
    estado.lotes = nl;
    for (const [k, v] of Object.entries(grava)) await chrome.storage.local.set({ [k]: v });
    await chrome.storage.local.set({ fila: estado });
    avisa();
    rodar();
    return { ok: true };
  }
  if (msg.dudu === 'estado') { if (!estado) await carregar(); return { ok: true, estado: resumo() }; }
  if (msg.dudu === 'pausar') { if (estado) { estado.pausado = true; await salvar(); } avisa(); return { ok: true }; }
  if (msg.dudu === 'continuar') { if (!estado) await carregar(); if (estado) { estado.pausado = false; await salvar(); } avisa(); rodar(); return { ok: true }; }
  if (msg.dudu === 'cancelar') { if (estado) { estado.cancelado = true; await salvar(); } avisa(); return { ok: true }; }
  if (msg.dudu === 'refazerFalhas') {
    if (!estado) await carregar();
    if (estado && Object.keys(estado.falhas).length) { estado.fim = null; estado.pausado = false; estado.cancelado = false; await salvar(); rodar(); }
    return { ok: true };
  }
  if (msg.dudu === 'regravarMeta') {   // grava de novo os _pins-NNN.json (título, descrição e link de cada pin) da última pasta
    if (!estado || !itens) await carregar();
    if (!estado || !itens || !itens.length) return { ok: false, msg: 'Não tenho mais a lista da última pasta. Baixe a pasta de novo (o que já está no PC é pulado).' };
    const falhas = await gravaMeta();
    estado.metaGravada = falhas === 0; await salvar();
    const total = Math.ceil(itens.length / LOTE_META);
    return falhas ? { ok: false, msg: falhas + ' de ' + total + ' arquivos não foram salvos. Tente de novo.' } : { ok: true, msg: total + ' arquivos com as informações de ' + itens.length.toLocaleString('pt-BR') + ' pins salvos. A Galeria do Du-Du dá os nomes sozinha.' };
  }
  if (msg.dudu === 'jaBaixados') { const s = await baixados(String(msg.chave || '')); return { ok: true, n: s.size }; }
  if (msg.dudu === 'esquecer') { if (msg.chave) await chrome.storage.local.remove(['baixados:' + msg.chave, 'dl:' + msg.chave]); return { ok: true }; }
  return null;
}
chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  if (!msg || !msg.dudu || msg.dudu === 'estado' && msg.estado) return;   // o próprio aviso de estado não é pedido
  if (!['lote', 'enfileirar', 'estado', 'pausar', 'continuar', 'cancelar', 'refazerFalhas', 'regravarMeta', 'jaBaixados', 'esquecer'].includes(msg.dudu)) return;
  trata(msg).then(responder, (e) => responder({ ok: false, msg: String((e && e.message) || e) }));
  return true;
});

/* O Chrome desliga o service worker parado: o alarme acorda e continua a fila. */
chrome.alarms.create('dudu-fila', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'dudu-fila') rodar(); });
chrome.runtime.onStartup.addListener(() => rodar());

if (typeof module !== 'undefined' && module.exports) module.exports = { limpaNome, conferirApagados, _rodar: rodar, _estado: () => estado, _trata: trata, _reset: () => { estado = null; itens = null; rodando = false; geracao++; } };
