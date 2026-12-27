'use strict';
/**
 * "Organizar sozinha" (27/12, pedido do Lucas: "queria que a IA, ou sem IA mesmo, pudesse organizar as categorias
 * sozinha"). Sem IA de conversa e sem internet: usa o que a Galeria já calcula no PC —
 *   1) os vetores da busca por imagem (vetImg, CLIP): junta as parecidas em grupos (k-means com cosseno);
 *   2) as tags (as suas, as automáticas do leitor de tags e as traduzidas): dão o nome de cada grupo, pelas tags que
 *      mais aparecem ali e menos no resto (tf-idf), sem as genéricas ("1girl", "solo", "highres"…).
 * Sem vetores ainda, agrupa só pelas tags mais fortes. Nada muda sozinho: sugerir() mostra os grupos, e aplicar() põe
 * cada imagem na coleção escolhida (a pessoa pode renomear ou desmarcar antes).
 */
const banco = require('./banco');
const { avisa: _avisaErro } = require('../../utils/aviso-erro');
const tg = () => require('./tagsGer');

const GENERICAS = new Set(['1girl', '1boy', '2girls', '2boys', 'solo', 'highres', 'absurdres', 'simple background', 'white background', 'looking at viewer', 'commentary request', 'translated', 'bad id', 'bad pixiv id', 'original', 'english commentary', 'monochrome', 'greyscale', 'multiple girls', 'multiple boys', 'solo focus', 'artist name', 'signature', 'watermark', 'web address', 'twitter username', 'dated', 'imagem', 'foto', 'garota', 'menina', 'sozinha', 'sozinho', 'fundo branco', 'fundo simples', 'olhando para o espectador', 'alta resolução']);
const generica = (t) => GENERICAS.has(String(t).toLowerCase().replace(/_/g, ' ')) || /^(rating|score|source|artist|meta)[:_]/i.test(t);

function _kmeans(vets, k, iter = 14) {
  const n = vets.length, d = vets[0].length;
  /* começo espalhado (k-means++ simplificado, com semente fixa para dar o mesmo resultado de novo) */
  let s = 12345; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const cent = [Float32Array.from(vets[Math.floor(rnd() * n)])];
  const dist = new Float32Array(n).fill(2);
  while (cent.length < k) {
    const c = cent[cent.length - 1]; let soma = 0;
    for (let i = 0; i < n; i++) { let dot = 0; const v = vets[i]; for (let j = 0; j < d; j++) dot += v[j] * c[j]; dist[i] = Math.min(dist[i], 1 - dot); soma += dist[i] * dist[i]; }
    let alvo = rnd() * soma, esc = 0; for (let i = 0; i < n; i++) { alvo -= dist[i] * dist[i]; if (alvo <= 0) { esc = i; break; } }
    cent.push(Float32Array.from(vets[esc]));
  }
  const grupo = new Int32Array(n);
  for (let it = 0; it < iter; it++) {
    let mudou = 0;
    for (let i = 0; i < n; i++) {
      const v = vets[i]; let mel = 0, melV = -9;
      for (let c = 0; c < k; c++) { const ce = cent[c]; let dot = 0; for (let j = 0; j < d; j++) dot += v[j] * ce[j]; if (dot > melV) { melV = dot; mel = c; } }
      if (grupo[i] !== mel) { grupo[i] = mel; mudou++; }
    }
    const novo = Array.from({ length: k }, () => new Float32Array(d)), cont = new Int32Array(k);
    for (let i = 0; i < n; i++) { const g = grupo[i], v = vets[i], c = novo[g]; for (let j = 0; j < d; j++) c[j] += v[j]; cont[g]++; }
    for (let c = 0; c < k; c++) { if (!cont[c]) continue; let nn = 0; for (let j = 0; j < d; j++) nn += novo[c][j] * novo[c][j]; nn = Math.sqrt(nn) || 1; for (let j = 0; j < d; j++) novo[c][j] /= nn; cent[c] = novo[c]; }
    if (!mudou) break;
  }
  return grupo;
}

function _nomeia(grupos, todos) {
  const glob = new Map();
  for (const i of todos) for (const t of new Set(tg().tagsDe(i))) if (!generica(t)) glob.set(t, (glob.get(t) || 0) + 1);
  const N = todos.length || 1, usados = new Map();
  return grupos.map((g) => {
    const f = new Map();
    for (const i of g) for (const t of new Set(tg().tagsDe(i))) if (!generica(t)) f.set(t, (f.get(t) || 0) + 1);
    const ranque = [...f.entries()].filter(([, c]) => c >= Math.max(2, g.length * 0.15))
      .map(([t, c]) => [t, (c / g.length) * Math.log(1 + N / (glob.get(t) || 1))]).sort((a, b) => b[1] - a[1]);
    const tags = ranque.slice(0, 5).map((x) => x[0]);
    let nome = tags.slice(0, 2).join(' · ') || 'Grupo';
    const vez = (usados.get(nome) || 0) + 1; usados.set(nome, vez); if (vez > 1) nome += ' ' + vez;
    return { nome: nome.slice(0, 60), tags, ids: g.map((i) => i.id), n: g.length };
  });
}

/* sugere grupos; opc.k força o número de grupos */
function sugerir(opc = {}) {
  const todos = banco.todos().filter((i) => i && i.id);
  if (todos.length < 6) return { ok: false, msg: 'Poucas imagens para organizar (precisa de pelo menos 6).' };
  let vet = null; try { vet = require('./vetImg'); } catch (e) { _avisaErro('galeria-organiza:66', e); }
  const comVet = vet ? todos.filter((i) => vet.tem(i.id)) : [];
  let grupos = [], modo = '';
  if (comVet.length >= 12) {
    modo = 'parecidas';
    const vets = comVet.map((i) => vet.vetor(i.id));
    const k = Math.max(2, Math.min(24, Math.round(+opc.k) || Math.round(Math.sqrt(comVet.length / 3))));
    const g = _kmeans(vets, Math.min(k, comVet.length));
    const por = new Map(); comVet.forEach((i, j) => { if (!por.has(g[j])) por.set(g[j], []); por.get(g[j]).push(i); });
    grupos = [...por.values()];
  } else {
    modo = 'tags';   // sem vetores: as tags mais fortes viram grupos (uma imagem pode cair em mais de um)
    const f = new Map(); for (const i of todos) for (const t of new Set(tg().tagsDe(i))) if (!generica(t)) f.set(t, (f.get(t) || 0) + 1);
    const top = [...f.entries()].filter(([, c]) => c >= 3 && c <= todos.length * 0.7).sort((a, b) => b[1] - a[1]).slice(0, Math.max(3, Math.min(20, Math.round(+opc.k) || 12)));
    grupos = top.map(([t]) => todos.filter((i) => tg().tagsDe(i).includes(t)));
  }
  const L = _nomeia(grupos.filter((g) => g.length >= 3), todos).sort((a, b) => b.n - a.n);
  return { ok: true, modo, total: todos.length, semVetor: todos.length - comVet.length, grupos: L.map((g) => Object.assign(g, { amostra: g.ids.slice(0, 6) })) };
}

/* põe as imagens de cada grupo escolhido na coleção com o nome dado */
async function aplicar(grupos, salvar) {
  let n = 0;
  for (const g of (Array.isArray(grupos) ? grupos : []).slice(0, 60)) {
    const nome = String(g && g.nome || '').trim().slice(0, 60); if (!nome) continue;
    for (const id of (g.ids || []).slice(0, 20000)) {
      const i = banco.pega(String(id)); const atuais = (i && i.colecoes) || [];
      if (atuais.includes(nome)) continue;
      try { const r = await salvar(String(id), { colecoes: atuais.concat([nome]) }); if (r && r.ok !== false) n++; } catch (e) { _avisaErro('galeria-organiza:94', e); }
    }
  }
  return { ok: true, n, msg: n + ' imagem(ns) colocada(s) nas coleções.' };
}

module.exports = { sugerir, aplicar, _kmeans, generica };
