'use strict';
/**
 * Obsidian › grafo do Mural (28/12, Lucas: "tem como fazer isso no Obsidian?", sobre o 🕸️ Grafo do mural).
 * O grafo do Obsidian só mostra notas (.md) e os [[links]] entre elas; os cartões dentro de um .canvas não aparecem.
 * Então, junto com os quadros, o Du-Du escreve:
 *   Du-Du/Mural.md                  a bolinha grande "Mural", com link para cada mural
 *   Du-Du/Mural/<mural>.md          uma nota por mural (inclusive os murais de dentro), com link para o quadro .canvas,
 *                                   para os murais de dentro e para os tópicos
 *   Du-Du/Mural/<mural>/<tópico>.md uma nota por cartão (texto, lista, link, imagem…): no topo, o link para o mural
 *                                   (ou para a coluna onde está) e para os cartões ligados por setas
 * São notas que o Du-Du reescreve a cada envio (o .canvas continua sendo o que vale para editar e trazer de volta).
 * Nota de tópico que você editou no Obsidian não é sobrescrita (aviso de conflito, como o resto). Quando um cartão some
 * do mural, a nota dele some também, mas só se ninguém mexeu nela.
 * Desligar: config obsidian.grafo = false.
 */
const fs = require('fs');
const path = require('path');
const { avisa: _avisaErro } = require('../utils/aviso-erro');

const MAX_TOPICOS = 3000, MAX_PROF = 8;

function txtDe(c) {
  let t = c.titulo || c.texto || c.nome || c.url || '';
  if (!t && c.tipo === 'tarefas') t = 'Lista';
  if (!t && c.tipo === 'imagem') t = 'Imagem';
  if (!t && c.tipo === 'cor') t = 'Cor ' + (c.cor || '');
  t = String(t).replace(/<[^>]+>/g, ' ').split('\n').map((s) => s.replace(/^[#>*\-\s]+/, '').trim()).filter(Boolean)[0] || c.tipo || 'Cartão';
  return t;
}
/* 28/12 (Lucas: "dá pra resumir o texto dos tópicos? pra não ficar tão carregado"): o nome da bolinha é curto.
 * Primeiro um corte local (até a 1ª pausa da frase, no máximo 5 palavras); textos maiores vão para a IA resumir em
 * 2 a 4 palavras, em segundo plano, e o resumo fica guardado (config obsidian.titulosCurtos, pela "impressão" do texto)
 * para o próximo envio. */
const chave = (t) => require('crypto').createHash('md5').update(String(t)).digest('hex').slice(0, 12);
function curtoLocal(t) {
  let s = String(t).trim();
  const p = s.split(/[.?!:;(\[]|\s[-–—]\s/)[0].trim(); if (p.split(/\s+/).length >= 2) s = p;
  const w = s.split(/\s+/); if (w.length > 5) s = w.slice(0, 5).join(' ').replace(/[,]$/, '') + '…';
  return s.length > 40 ? s.slice(0, 39).replace(/\s+\S*$/, '') + '…' : s;
}
function nomeCurto(c, cache, pend) {
  const t = txtDe(c);
  if (t.split(/\s+/).length <= 4 && t.length <= 32) return t;
  const k = chave(t); if (cache && cache[k]) return cache[k];
  if (pend && c.tipo !== 'titulo') pend.push(t);
  return curtoLocal(t);
}
const aspas = (s) => JSON.stringify(String(s));
const link = (rel, txt) => '[[' + rel + (txt ? '|' + txt : '') + ']]';

function corpoDe(c, anexoRel) {
  if (c.tipo === 'nota') return String(c.texto || '');
  if (c.tipo === 'titulo') return '# ' + (c.texto || c.titulo || '');
  if (c.tipo === 'tarefas') return (c.titulo ? '### ' + c.titulo + '\n' : '') + (c.itens || []).map((i) => '- [' + (i.f ? 'x' : ' ') + '] ' + i.t + (i.prazo ? ' 📅 ' + i.prazo : '')).join('\n');
  if (c.tipo === 'link') return (c.titulo ? '**' + c.titulo + '**\n\n' : '') + (c.url || '');
  if (c.tipo === 'coluna') return '_Coluna do mural._';
  if (c.tipo === 'cor') return 'Cor: `' + (c.cor || '') + '`' + (c.texto ? '\n\n' + c.texto : '');
  if (c.tipo === 'imagem' || c.tipo === 'arquivo' || c.tipo === 'pureref') { const a = anexoRel && anexoRel(c); return a ? '![[' + a + ']]' : '🖼 ' + (c.nome || 'imagem'); }
  return String(c.texto || c.titulo || '');
}

/**
 * escreve(v, op) → { feitos, apagados }
 *   op: { escreve(abs, conteudo, rel, conflitos), conflitos, limpaNome, nomes: { idDoMural: nomeDoQuadro }, anexoRel(c),
 *         lerMural(id), lista: [{id}], escritos(), gravaEscritos(es), PASTA }
 */
function escreve(v, op) {
  const P = op.PASTA, feitos = { notas: 0, apagados: 0, pendentes: [] }, vivos = new Set(), usados = new Set(), pend = feitos.pendentes;
  const relMural = (nome) => P + '/Mural/' + nome;
  const nomeDe = {}, ordem = [];
  /* nomes dos murais: os de cima usam o mesmo nome do .canvas; os de dentro ganham nome próprio sem repetir */
  for (const li of op.lista) { const n = op.nomes[li.id]; if (n) { nomeDe[li.id] = n; usados.add(n.toLowerCase()); } }
  let topicos = 0;
  const filhosDe = {};
  const visita = (id, prof, pai) => {
    if (ordem.some((o) => o.id === id) || prof > MAX_PROF) return;
    let m = null; try { m = op.lerMural(id); } catch (e) { _avisaErro('obsidian-grafo:77', e); }
    if (!m) return;
    if (!nomeDe[id]) { let n = op.limpaNome(m.nome || 'Mural'); if (usados.has(n.toLowerCase())) n += ' ' + id; usados.add(n.toLowerCase()); nomeDe[id] = n; }
    ordem.push({ id, m, pai });
    if (pai) (filhosDe[pai] = filhosDe[pai] || []).push(id);
    for (const c of m.cartoes || []) if (c && c.tipo === 'mural' && c.alvo) visita(c.alvo, prof + 1, id);
  };
  for (const li of op.lista) visita(li.id, 0, null);

  const poe = (rel, txt) => { vivos.add(rel.toLowerCase()); if (op.escreve(path.join(v, rel), txt, rel, op.conflitos)) feitos.notas++; };
  const FM = (linhas) => '---\n' + linhas.filter(Boolean).join('\n') + '\n---\n';

  for (const { id, m, pai } of ordem) {
    const nome = nomeDe[id], base = relMural(nome), pasta = base + '/';
    const cs = (m.cartoes || []).filter((c) => c && c.id && c.tipo !== 'traco' && !(c.tipo === 'mural' && c.alvo));
    const colDe = {}; for (const c of m.cartoes || []) if (c && c.tipo === 'coluna') for (const f of c.filhos || []) colDe[f] = c.id;
    const nomeTop = {}, usadosT = new Set();
    for (const c of cs) {
      if (topicos >= MAX_TOPICOS) break;
      let n = op.limpaNome(nomeCurto(c, op.curtos, pend)).slice(0, 60) || 'Cartão', k = n, i = 2;
      while (usadosT.has(k.toLowerCase())) k = n + ' ' + (i++);
      usadosT.add(k.toLowerCase()); nomeTop[c.id] = k; topicos++;
    }
    const relTop = (cid) => pasta + nomeTop[cid];
    /* nota do mural */
    const subs = (filhosDe[id] || []).map((s) => '- ' + link(relMural(nomeDe[s]), nomeDe[s]));
    const temQuadro = op.lista.some((li) => li.id === id);
    const tops = cs.filter((c) => nomeTop[c.id] && !colDe[c.id]).map((c) => '- ' + link(relTop(c.id), nomeTop[c.id]));
    poe(base + '.md', FM(['fonte: Du-Du (reescrita a cada envio; edite o quadro)', 'pai: ' + aspas(pai ? link(relMural(nomeDe[pai]), nomeDe[pai]) : link(P + '/Mural', 'Mural'))]) +
      '\n# ' + nome + '\n\n' + (temQuadro ? 'Quadro: ' + link(base + '.canvas', 'abrir o quadro') + '\n\n' : '') +
      (subs.length ? '## Murais dentro\n\n' + subs.join('\n') + '\n\n' : '') + (tops.length ? '## Tópicos\n\n' + tops.join('\n') + '\n' : ''));
    /* notas dos tópicos */
    const setas = {}; for (const l of m.linhas || []) { if (nomeTop[l.de] && nomeTop[l.para]) { (setas[l.de] = setas[l.de] || []).push(l.para); } }
    for (const c of cs) {
      if (!nomeTop[c.id]) continue;
      const dentro = colDe[c.id] && nomeTop[colDe[c.id]] ? link(relTop(colDe[c.id]), nomeTop[colDe[c.id]]) : link(base, nome);
      const lig = (setas[c.id] || []).map((t) => aspas(link(relTop(t), nomeTop[t])));
      const filhos = c.tipo === 'coluna' ? (c.filhos || []).filter((f) => nomeTop[f]).map((f) => '- ' + link(relTop(f), nomeTop[f])) : [];
      /* 28/12: "image" é a propriedade que o plugin Extended Graph lê para pôr a imagem na bolinha */
      const im = /^(imagem|pureref)$/.test(c.tipo) && op.anexoRel ? op.anexoRel(c) : '';
      poe(relTop(c.id) + '.md', FM(['fonte: Du-Du (pode editar: nota, título, lista e link voltam para o cartão)', 'tipo: ' + c.tipo, 'id: ' + aspas(c.id), 'mural_id: ' + aspas(id), 'mural: ' + aspas(dentro), lig.length ? 'ligado: [' + lig.join(', ') + ']' : null, im ? 'image: ' + aspas(link(im)) : null]) +
        '\n' + corpoDe(c, op.anexoRel) + '\n' + (filhos.length ? '\n' + filhos.join('\n') + '\n' : ''));
    }
  }
  /* a bolinha grande */
  const cima = ordem.filter((o) => !o.pai).map((o) => '- ' + link(relMural(nomeDe[o.id]), nomeDe[o.id]));
  poe(P + '/Mural.md', FM(['fonte: Du-Du (reescrita a cada envio)']) + '\n# Mural\n\n' + (cima.join('\n') || '_Nenhum mural ainda._') + '\n');

  /* limpa as notas de cartões/murais que sumiram (só as que o Du-Du escreveu e ninguém mexeu) */
  const es = op.escritos(), raiz = path.join(v, P, 'Mural');
  const varre = (dir, rel) => {
    let L = []; try { L = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; /* esperado: pasta ainda não existe */ }
    for (const d of L) {
      const r = rel + '/' + d.name, abs = path.join(dir, d.name);
      if (d.isDirectory()) { if (d.name !== 'anexos') { varre(abs, r); try { if (!fs.readdirSync(abs).length) fs.rmdirSync(abs); } catch (e) { /* esperado: pasta com coisas */ } } continue; }
      if (!/\.md$/i.test(d.name)) continue;
      const k = r.toLowerCase(); if (vivos.has(k) || !es[k]) continue;
      let mt = 0; try { mt = fs.statSync(abs).mtimeMs; } catch (e) { continue; /* esperado: sumiu */ }
      if (mt > es[k] + 2000) continue;   // mexida no Obsidian: fica
      try { fs.unlinkSync(abs); delete es[k]; feitos.apagados++; } catch (e) { _avisaErro('obsidian-grafo:136', e); }
    }
  };
  varre(raiz, P + '/Mural');
  if (feitos.apagados) op.gravaEscritos(es);
  return feitos;
}

/** resume na IA os textos pendentes (até 40 por vez) e guarda no cache; devolve quantos resumiu */
async function resume(pendentes, cache, ia) {
  let n = 0; const vistos = new Set();
  for (const t of pendentes) {
    const k = chave(t); if (cache[k] || vistos.has(k) || n >= 40) continue; vistos.add(k);
    try {
      const r = await ia('Você dá nomes bem curtos para tópicos de um mural de ideias, em português do Brasil. Responda SÓ com o nome: de 2 a 4 palavras, sem aspas, sem ponto final, sem emoji. Use o assunto principal e não invente nada.',
        [{ role: 'user', content: String(t).slice(0, 1200) }], { maxTokens: 20 });
      const s = require('./diario-titulos').arruma(r).split(/\s+/).slice(0, 5).join(' ');
      if (s) { cache[k] = s; n++; }
    } catch (e) { _avisaErro('obsidian-grafo:154', e); break; }
  }
  const ks = Object.keys(cache); if (ks.length > 3000) for (const k of ks.slice(0, ks.length - 3000)) delete cache[k];
  return n;
}

/* volta (28/12): nota de tópico editada no Obsidian → o cartão. Lê o id do cartão e do mural nas propriedades e o
 * texto do corpo; devolve as mudanças para o tipo do cartão (nota, título, lista, link) ou null. */
function lerTopico(texto) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(String(texto || '')); if (!m) return null;
  const fm = {}; m[1].split(/\r?\n/).forEach((l) => { const k = /^([a-z_]+):\s*(.*)$/.exec(l); if (k) { let v = k[2].trim(); if (/^".*"$/.test(v)) { try { v = JSON.parse(v); } catch (e) { /* esperado: valor com aspas soltas */ } } fm[k[1]] = v; } });
  if (!fm.id || !fm.mural_id) return null;
  const corpo = texto.slice(m[0].length).replace(/\r/g, '').trim();
  return { id: String(fm.id), muralId: String(fm.mural_id), tipo: fm.tipo || '', corpo };
}
function mudancasDoTopico(c, t, lerTarefa) {
  if (!c || !t) return null;
  if (c.tipo === 'nota') { const tx = t.corpo; return tx !== String(c.texto || '').trim() ? { texto: tx } : null; }
  if (c.tipo === 'titulo') { const tx = t.corpo.replace(/^#+\s*/, '').split('\n')[0].trim(); return tx && tx !== String(c.texto || c.titulo || '').trim() ? { texto: tx } : null; }
  if (c.tipo === 'link') { const u = (t.corpo.match(/https?:\/\/\S+/) || [])[0]; const tit = (/^\*\*(.+)\*\*/m.exec(t.corpo) || [])[1]; const o = {}; if (u && u !== c.url) o.url = u; if (tit && tit !== c.titulo) o.titulo = tit; return Object.keys(o).length ? o : null; }
  if (c.tipo === 'tarefas') {
    const L = t.corpo.split('\n'), tit = ((L.find((l) => /^#{1,6}\s/.test(l)) || '').replace(/^#+\s*/, '')).trim();
    const itens = L.map((l) => lerTarefa(l)).filter(Boolean).map((x, i) => Object.assign({}, (c.itens || [])[i] || {}, { t: x.t, f: !!x.feito }, x.prazo ? { prazo: x.prazo } : {}));
    const igual = JSON.stringify(itens.map((i) => [i.t, i.f])) === JSON.stringify((c.itens || []).map((i) => [i.t, !!i.f])) && (tit || '') === String(c.titulo || '');
    return igual ? null : { titulo: tit || c.titulo || '', itens };
  }
  return null;
}

module.exports = { lerTopico, mudancasDoTopico, escreve, resume, txtDe, corpoDe, curtoLocal, nomeCurto };
