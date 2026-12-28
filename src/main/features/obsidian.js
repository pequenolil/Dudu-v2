'use strict';
/**
 * Obsidian (27/12, pedido do Lucas). O Obsidian é um caderno de notas em que tudo são arquivos comuns numa pasta (o
 * "vault"): notas em Markdown (.md) e quadros em JSON Canvas (.canvas, formato aberto). Então o Du-Du não precisa de
 * plugin nenhum: escreve esses arquivos na pasta, e o Obsidian mostra.
 *
 * Tudo vai para a subpasta  <vault>\Du-Du\ :
 *   Mural\<nome>.canvas   cado Mural vira um quadro (notas, listas, links, imagens copiadas para Mural\anexos,
 *                            colunas viram grupos, setas viram ligações, Mural-dentro-de-Mural vira atalho)
 *   Diário\AAAA-MM-DD.md     uma nota por dia (com humor e tags no cabeçalho) — só com o diário destrancado
 *   Tarefas\<lista>.md       cada lista/projeto vira uma nota com caixinhas  - [ ] / - [x]
 * O caminho de volta: "Trazer um quadro do Obsidian" lê um .canvas e cria um Mural com ele.
 *
 * Para não apagar o que a pessoa mexeu no Obsidian: o Du-Du lembra quando escreveu cada arquivo; se o arquivo mudou
 * depois disso (editado no Obsidian), ele NÃO sobrescreve e avisa.
 *
 * config: obsidian.vault (pasta), obsidian.auto (mandar sozinho ao salvar), obsidian.escritos { caminho: mtime }
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { avisa: _avisaErro } = require('../utils/aviso-erro');
const config = () => require('../config-store');

const PASTA = 'Du-Du';
const limpaNome = (s) => String(s || '').replace(/[<>:"/\\|?*\u0000-\u001f#^[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Sem nome';

function vault() { const v = config().get('obsidian.vault', ''); return typeof v === 'string' ? v : ''; }
function verifica(p) {
  p = String(p || '').trim();
  if (!p) return { ok: false, msg: 'Escolha a pasta do seu vault.' };
  let st = null; try { st = fs.statSync(p); } catch (e) { return { ok: false, msg: 'Essa pasta não existe.' }; }
  if (!st.isDirectory()) return { ok: false, msg: 'Isso não é uma pasta.' };
  const temObs = fs.existsSync(path.join(p, '.obsidian'));
  if (!temObs) {   // o Obsidian cria o vault numa subpasta com o nome dele (C:\Obisidian\pequenolil\pequenolil): acha sozinho
    let filhos = []; try { filhos = fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(p, d.name, '.obsidian'))); } catch (e) { _avisaErro('obsidian:36', e); }
    if (filhos.length === 1) { const dentro = path.join(p, filhos[0].name); return { ok: true, temObs: true, dentro, msg: 'O vault de verdade está em ' + dentro + ' (usei essa).' }; }
  }
  return { ok: true, temObs, msg: temObs ? 'Vault do Obsidian encontrado.' : 'A pasta existe, mas ainda não tem a pasta .obsidian (abra ela no Obsidian uma vez como vault).' };
}
function definir(p) {
  const v = verifica(p); if (!v.ok) return v;
  config().set('obsidian.vault', path.resolve(v.dentro || String(p).trim()));
  try { vigiar(); } catch (e) { _avisaErro('obsidian:44', e); }
  return Object.assign(estado(), { msg: v.msg });
}
function estado() {
  let v = vault(), ver = v ? verifica(v) : { ok: false, msg: 'Nenhum vault escolhido.' };
  if (ver.dentro) { config().set('obsidian.vault', ver.dentro); v = ver.dentro; ver = verifica(v); }   // guardado errado antes (a pasta de fora): corrige
  return { vault: v, ok: ver.ok, temObs: !!ver.temObs, msg: ver.msg, auto: config().get('obsidian.auto', false) === true, ultima: config().get('obsidian.ultima', 0) || 0 };
}
function setAuto(v) { config().set('obsidian.auto', !!v); try { vigiar(); } catch (e) { _avisaErro('obsidian:52', e); } return estado(); }

/* ---- escrever sem atropelar o que foi mexido no Obsidian ---- */
function _escritos() { const o = config().get('obsidian.escritos', {}); return o && typeof o === 'object' ? o : {}; }
function _escreve(abs, conteudo, rel, conflitos, mescla) {
  const es = _escritos(), k = rel.toLowerCase();
  if (fs.existsSync(abs)) {
    const mt = fs.statSync(abs).mtimeMs, atual = fs.readFileSync(abs, 'utf8');
    if (atual === conteudo) return false;   // igual: não reescreve (o Obsidian não vê mudança à toa)
    if (!es[k] || mt > es[k] + 2000) {   // mexido no Obsidian (ou feito lá)
      if (!mescla) { conflitos.push(rel); return false; }
      conteudo = mescla(atual);   // tarefas: mexe só nas caixinhas e acrescenta as novas; o resto do texto fica
      if (conteudo === atual) { es[k] = mt; config().set('obsidian.escritos', es); return false; }
    }
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = abs + '.dudu-tmp'; fs.writeFileSync(tmp, conteudo, 'utf8'); fs.renameSync(tmp, abs);
  es[k] = fs.statSync(abs).mtimeMs; config().set('obsidian.escritos', es);
  return true;
}

/* ---- Mural → JSON Canvas (jsoncanvas.org) ---- */
const COR_CANVAS = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : undefined);
function _caminhoDeSrc(src) {
  try {
    if (/^file:\/\//.test(src)) return require('url').fileURLToPath(src);
    const m = /^dudu-asset:\/\/gal\/(.+)$/.exec(src); if (m) return require('./galeria').arquivo(decodeURIComponent(m[1].split(/[?#]/)[0]));
  } catch (e) { _avisaErro('obsidian:79', e); }
  return null;
}
function canvasDe(m, nomesDosMurais, raizVault) {
  const nodes = [], edges = [], dirAnexos = path.join(raizVault, PASTA, 'Mural', 'anexos');
  const porId = new Map((m.cartoes || []).map((c) => [c.id, c]));
  for (const c of m.cartoes || []) {
    const n = { id: c.id, x: Math.round(c.x || 0), y: Math.round(c.y || 0), width: Math.max(60, Math.round(c.w || 240)), height: Math.max(40, Math.round(c.h || (c.tipo === 'titulo' ? 60 : 160))) };
    const cor = COR_CANVAS(c.cor || c.fundo); if (cor) n.color = cor;
    if (c.tipo === 'nota') Object.assign(n, { type: 'text', text: c.texto || '' });
    else if (c.tipo === 'titulo') Object.assign(n, { type: 'text', text: '# ' + (c.texto || c.titulo || '') });
    else if (c.tipo === 'tarefas') Object.assign(n, { type: 'text', text: (c.titulo ? '### ' + c.titulo + '\n' : '') + (c.itens || []).map((i) => '- [' + (i.f ? 'x' : ' ') + '] ' + i.t + (i.prazo ? ' 📅 ' + i.prazo : '')).join('\n') });
    else if (c.tipo === 'cor') Object.assign(n, { type: 'text', text: (c.texto || c.cor || '') });
    else if (c.tipo === 'link') Object.assign(n, { type: 'link', url: c.url || 'about:blank' });
    else if (c.tipo === 'coluna') {
      const fs2 = (c.filhos || []).map((id) => porId.get(id)).filter(Boolean);
      Object.assign(n, { type: 'group', label: c.titulo || c.texto || 'Coluna' });
      if (fs2.length) { const y2 = Math.max(...fs2.map((f) => (f.y || 0) + (f.h || 160))); n.height = Math.max(n.height, Math.round(y2 - n.y + 20)); }
    } else if (c.tipo === 'mural' && c.alvo) {
      Object.assign(n, { type: 'file', file: PASTA + '/Mural/' + limpaNome(nomesDosMurais[c.alvo] || c.alvo) + '.canvas' });
    } else if (c.tipo === 'imagem' || c.tipo === 'arquivo' || c.tipo === 'pureref') {
      const orig = _caminhoDeSrc(c.orig || c.src);
      if (orig && fs.existsSync(orig)) {
        const nomeArq = crypto.createHash('md5').update(orig).digest('hex').slice(0, 8) + '-' + limpaNome(path.basename(orig)).replace(/\s/g, '_');
        const dest = path.join(dirAnexos, nomeArq);
        try { if (!fs.existsSync(dest)) { fs.mkdirSync(dirAnexos, { recursive: true }); fs.copyFileSync(orig, dest); } Object.assign(n, { type: 'file', file: PASTA + '/Mural/anexos/' + nomeArq }); }
        catch (e) { _avisaErro('obsidian:105', e); Object.assign(n, { type: 'text', text: '🖼 ' + (c.nome || path.basename(orig)) }); }
      } else Object.assign(n, { type: 'text', text: '🖼 ' + (c.nome || 'imagem') });
    } else Object.assign(n, { type: 'text', text: c.texto || '' });
    nodes.push(n);
  }
  /* grupos primeiro, para ficarem atrás no Obsidian */
  nodes.sort((a, b) => (a.type === 'group' ? 0 : 1) - (b.type === 'group' ? 0 : 1));
  for (const l of m.linhas || []) { const e = { id: l.id, fromNode: l.de, toNode: l.para, toEnd: 'arrow' }; if (l.rotulo) e.label = l.rotulo; const cor = COR_CANVAS(l.cor); if (cor) e.color = cor; edges.push(e); }
  return { nodes, edges };
}

/* ---- JSON Canvas → Mural (trazer do Obsidian) ---- */
function nebulosaDeCanvas(cv, raizVault) {
  const cartoes = [], linhas = [], ids = new Set();
  const idOk = (s) => { let id = String(s || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 60) || ('c' + crypto.randomBytes(4).toString('hex')); if (!/^[a-z0-9]/i.test(id)) id = 'c' + id; while (ids.has(id)) id += 'x'; ids.add(id); return id; };
  const mapa = {};
  for (const n of (cv && Array.isArray(cv.nodes) ? cv.nodes : []).slice(0, 2000)) {
    const id = idOk(n.id); mapa[n.id] = id;
    const base = { id, x: +n.x || 0, y: +n.y || 0, w: Math.max(40, +n.width || 240), h: Math.max(0, +n.height || 0) };
    if (typeof n.color === 'string' && /^#[0-9a-f]{6}$/i.test(n.color)) base.cor = n.color;
    if (n.type === 'text') {
      const t = String(n.text || ''), linhasT = t.split('\n'), caixas = linhasT.filter((l) => /^\s*- \[( |x)\]/i.test(l));
      if (caixas.length && caixas.length >= linhasT.filter((l) => l.trim() && !/^#/.test(l)).length) cartoes.push(Object.assign(base, { tipo: 'tarefas', titulo: (linhasT.find((l) => /^#/.test(l)) || '').replace(/^#+\s*/, ''), itens: caixas.map((l) => ({ t: l.replace(/^\s*- \[( |x)\]\s*/i, ''), f: /\[x\]/i.test(l) })) }));
      else if (/^#\s/.test(t) && linhasT.length === 1) cartoes.push(Object.assign(base, { tipo: 'titulo', texto: t.replace(/^#\s*/, '') }));
      else cartoes.push(Object.assign(base, { tipo: 'nota', texto: t }));
    } else if (n.type === 'link' && /^https?:\/\//i.test(String(n.url || ''))) cartoes.push(Object.assign(base, { tipo: 'link', url: String(n.url) }));
    else if (n.type === 'file' && n.file) {
      const abs = path.join(raizVault, String(n.file));
      if (/\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(n.file) && fs.existsSync(abs)) {
        let src = require('url').pathToFileURL(abs).href;
        try { const g = require('./mural').guardaArquivo(abs); if (g && g.ok && g.src) src = g.src; } catch (e) { _avisaErro('obsidian:135', e); }
        cartoes.push(Object.assign(base, { tipo: 'imagem', src, nome: path.basename(abs) }));
      } else cartoes.push(Object.assign(base, { tipo: 'nota', texto: '📄 [[' + String(n.file).replace(/\.md$/i, '') + ']]' }));
    } else if (n.type === 'group') cartoes.push(Object.assign(base, { tipo: 'coluna', titulo: String(n.label || ''), filhos: [] }));
  }
  /* coluna: quem está dentro do grupo vira filho */
  for (const g of cartoes.filter((c) => c.tipo === 'coluna')) g.filhos = cartoes.filter((c) => c !== g && c.x >= g.x && c.y >= g.y && c.x + c.w <= g.x + g.w + 1 && c.y <= g.y + (g.h || 9999)).map((c) => c.id);
  for (const e of (cv && Array.isArray(cv.edges) ? cv.edges : []).slice(0, 4000)) if (mapa[e.fromNode] && mapa[e.toNode]) linhas.push({ id: idOk(e.id), de: mapa[e.fromNode], para: mapa[e.toNode], rotulo: e.label || undefined, cor: typeof e.color === 'string' && /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : undefined });
  return { cartoes, linhas };
}
/* Canvas mexido no Obsidian → o mesmo mural no Du-Du, ao vivo (27/12). Junta pelo id do cartão: posição, tamanho, cor e
 * texto vêm do canvas; o resto do cartão (imagem original da Galeria, estrelas, prazo...) fica como estava no Du-Du.
 * Cartão novo no canvas entra; cartão apagado lá sai daqui. */
function mesclaCanvas(m, cv, raizVault) {
  const novo = nebulosaDeCanvas(cv, raizVault), velhos = new Map((m.cartoes || []).map((c) => [c.id, c]));
  const cartoes = novo.cartoes.map((nc) => {
    const c = velhos.get(nc.id); if (!c) return nc;
    const r = Object.assign({}, c, { x: nc.x, y: nc.y, w: nc.w }); if (nc.h) r.h = nc.h; if (nc.cor) r.cor = nc.cor;
    if (c.tipo === nc.tipo) {
      if (nc.tipo === 'nota' || nc.tipo === 'titulo') r.texto = nc.texto;
      else if (nc.tipo === 'tarefas') { r.titulo = nc.titulo; r.itens = nc.itens.map((it, i) => Object.assign({}, (c.itens || [])[i] || {}, it)); }
      else if (nc.tipo === 'coluna') { r.titulo = nc.titulo || c.titulo; r.filhos = nc.filhos; }
      else if (nc.tipo === 'link') r.url = nc.url;
    }
    return r;
  });
  const lv = new Map((m.linhas || []).map((l) => [l.id, l]));
  const linhas = novo.linhas.map((l) => Object.assign({}, lv.get(l.id) || {}, l));
  return Object.assign({}, m, { cartoes, linhas });
}
function trazer(arqCanvas) {
  const v = vault();
  const cv = JSON.parse(fs.readFileSync(arqCanvas, 'utf8'));
  const { cartoes, linhas } = nebulosaDeCanvas(cv, v || path.dirname(arqCanvas));
  const mural = require('./mural'), id = 'obs-' + crypto.createHash('md5').update(path.resolve(arqCanvas).toLowerCase()).digest('hex').slice(0, 10);
  const r = mural.gravar(id, { nome: path.basename(arqCanvas, '.canvas'), cartoes, linhas });
  return Object.assign({ id, n: cartoes.length }, r, { msg: r.ok ? 'Trouxe “' + path.basename(arqCanvas, '.canvas') + '” (' + cartoes.length + ' cartões) para o Mural.' : r.msg });
}

/* ---- Diário → notas por dia ---- */
const HUMOR = ['', '😞', '🙁', '😐', '🙂', '😄'];
/* ---- ligações para o grafo do Obsidian (27/12, pedido do Lucas): o grafo só liga notas com [[links]]. Cada nota do
 * Du-Du ganha nas propriedades (frontmatter, que o Du-Du ignora na volta) um link para a nota "Du-Du/Início", e o dia do
 * diário liga às listas que têm tarefa com prazo naquele dia. A nota Início lista tudo (dias, listas e murais). ---- */
const INICIO = PASTA + '/Início';
const lk = (rel, txt) => '"[[' + rel + (txt ? '|' + txt : '') + ']]"';
function comLigacoes(texto, extras) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(texto); if (!m) return texto;
  let fm = m[1].split(/\r?\n/).filter((l) => !/^(inicio|listas):/.test(l));
  fm.push('inicio: ' + lk(INICIO, 'Início'));
  if (extras && extras.length) fm.push('listas: [' + extras.map((r) => lk(r)).join(', ') + ']');
  return '---\n' + fm.join('\n') + '\n---' + texto.slice(m[0].length);
}
/* resumo do dia (registro automático do Du-Du) nas propriedades da nota do dia: o Obsidian mostra bonito em cima e,
 * por ficar no frontmatter, nunca volta para o diário como entrada quando você edita a nota lá */
const RE_RESUMO = /^(resumo|apps|musicas|focos|jogos|tarefas_do_dia):/;
function comResumo(texto, r) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(texto); if (!m || !r) return texto;
  const fm = m[1].split(/\r?\n/).filter((l) => !RE_RESUMO.test(l)), lista = (a) => '[' + a.map((x) => JSON.stringify(String(x))).join(', ') + ']';
  fm.push('resumo: ' + JSON.stringify(r.texto));
  if (r.apps.length) fm.push('apps: ' + lista(r.apps));
  if (r.musicas) fm.push('musicas: ' + r.musicas);
  if (r.focos) fm.push('focos: ' + r.focos);
  if (r.jogos.length) fm.push('jogos: ' + lista(r.jogos));
  if (r.tarefas.length) fm.push('tarefas_do_dia: ' + lista(r.tarefas));
  return '---\n' + fm.join('\n') + '\n---' + texto.slice(m[0].length);
}
function notaInicio(dias, listas, murais) {
  const s = ['---', 'fonte: Du-Du', '---', '', '# Du-Du', '', 'Tudo o que o Du-Du manda para o Obsidian (atualizada a cada envio).', ''];
  if (listas.length) s.push('## Tarefas', '', ...listas.map((n) => '- [[' + PASTA + '/Tarefas/' + n + '|' + n + ']]'), '');
  if (murais.length) s.push('## Mural', '', ...murais.map((n) => '- [[' + PASTA + '/Mural/' + n + '.canvas|' + n + ']]'), '');
  if (dias.length) s.push('## Diário', '', ...dias.sort().reverse().map((d) => '- [[' + PASTA + '/Diário/' + d + '|' + d.split('-').reverse().join('/') + ']]'), '');
  return s.join('\n');
}
function notaDoDia(data, entradas) {
  const tags = [...new Set(entradas.flatMap((e) => e.tags || []))], humor = entradas.map((e) => e.humor).filter(Boolean);
  const fm = ['---', 'data: ' + data, humor.length ? 'humor: ' + Math.round(humor.reduce((a, b) => a + b, 0) / humor.length) : null, tags.length ? 'tags: [' + tags.map((t) => JSON.stringify(t)).join(', ') + ']' : null, 'fonte: Du-Du', '---'].filter(Boolean).join('\n');
  const corpo = entradas.sort((a, b) => String(a.criada).localeCompare(String(b.criada))).map((e) => '## ' + (e.titulo || (e.rapida ? 'Anotação rápida' : 'Entrada')) + (e.humor ? ' ' + HUMOR[e.humor] : '') + (e.fav ? ' ★' : '') + '\n\n' + (e.texto || '') + (e.tags && e.tags.length ? '\n\n' + e.tags.map((t) => '#' + String(t).replace(/\s+/g, '_')).join(' ') : '')).join('\n\n');
  return fm + '\n\n' + corpo + '\n';
}
/* ---- Tarefas → uma nota por lista ---- */
function notaDaLista(l, tarefas) {
  const fm = ['---', 'projeto: ' + JSON.stringify(l.nome), l.prazo ? 'prazo: ' + l.prazo : null, 'status: ' + (l.status || 'ativo'), 'fonte: Du-Du', '---'].filter(Boolean).join('\n');
  const linhas = tarefas.map((t) => '- [' + (t.feito ? 'x' : ' ') + '] ' + t.t + (t.prazo ? ' 📅 ' + t.prazo : '') + (t.prio >= 2 ? ' ⏫' : t.prio === 1 ? ' 🔼' : '') + (t.subs && t.subs.length ? '\n' + t.subs.map((s) => '    - [' + (s.f || s.feita ? 'x' : ' ') + '] ' + (s.t || s.texto || '')).join('\n') : ''));
  return fm + '\n\n# ' + (l.ico ? l.ico + ' ' : '') + l.nome + '\n\n' + (l.desc ? l.desc + '\n\n' : '') + (l.nota ? l.nota + '\n\n' : '') + (linhas.join('\n') || '_Sem tarefas._') + '\n';
}

/* ---- mandar tudo ---- */
function mandar(oque) {
  const v = vault(), ver = verifica(v);
  if (!ver.ok) return { ok: false, msg: ver.msg };
  try { puxar(); } catch (e) { _avisaErro('obsidian:226', e); }   // antes de escrever, traz o que mudou lá (para não perder nada)
  const so = oque ? new Set([].concat(oque)) : null, conflitos = [], feitos = { nebulosa: 0, diario: 0, tarefas: 0 }, avisos = [];
  const base = path.join(v, PASTA), ligados = { dias: [], listas: [], murais: [] };
  if (!so || so.has('nebulosa')) {
    try {
      const mural = require('./mural'), lista = mural.lista(), nomes = {};
      for (const m of lista) nomes[m.id] = m.nome;
      const usados = new Set(), mapaMurais = {};
      for (const li of lista) {
        const m = mural.ler(li.id); let nome = limpaNome(m.nome); if (usados.has(nome.toLowerCase())) nome += ' ' + m.id; usados.add(nome.toLowerCase()); nomes[m.id] = nome;
        const rel = PASTA + '/Mural/' + nome + '.canvas';
        ligados.murais.push(nome); mapaMurais[rel.toLowerCase()] = m.id;
        if (_escreve(path.join(v, rel), JSON.stringify(canvasDe(m, nomes, v), null, '\t'), rel, conflitos)) feitos.nebulosa++;
      }
      config().set('obsidian.murais', mapaMurais);   // qual .canvas é qual mural (para trazer de volta o que mudar lá)
    } catch (e) { _avisaErro('obsidian:241', e); avisos.push('Mural: ' + e.message); }
  }
  if (!so || so.has('diario')) {
    try {
      const L = require('./diary').todasEntradas();
      if (L === null) avisos.push('O diário está trancado: destranque para mandar.');
      else {
        const porDia = new Map(); for (const e of L) { if (!porDia.has(e.data)) porDia.set(e.data, []); porDia.get(e.data).push(e); }
        let porPrazo = {}; try { const dt = require('./tarefas').dados(); for (const t of dt.tarefas) if (t.prazo) { const l = dt.listas.find((x) => x.id === t.lista); if (l) (porPrazo[t.prazo] = porPrazo[t.prazo] || new Set()).add(PASTA + '/Tarefas/' + limpaNome(l.nome)); } } catch (e) { _avisaErro('obsidian:249', e); }
        const D = require('./diary'); let comAuto = []; try { comAuto = D.diasComRegistro ? D.diasComRegistro() : []; } catch (e) { _avisaErro('obsidian:250', e); }
        for (const dk of comAuto) if (!porDia.has(dk)) porDia.set(dk, []);   // dia só com o registro automático também ganha nota
        for (const [data, es] of porDia) { const rel = PASTA + '/Diário/' + data + '.md', ex = [...(porPrazo[data] || [])]; let rs = null; try { rs = D.resumoDoDia ? D.resumoDoDia(data) : null; } catch (e) { _avisaErro('obsidian:252', e); }
          if (_escreve(path.join(v, rel), comLigacoes(comResumo(notaDoDia(data, es), rs), ex), rel, conflitos, (atual) => comLigacoes(comResumo(atual, rs), ex))) feitos.diario++; ligados.dias.push(data); }
      }
    } catch (e) { _avisaErro('obsidian:255', e); avisos.push('Diário: ' + e.message); }
  }
  if (!so || so.has('tarefas')) {
    try {
      const d = require('./tarefas').dados();
      for (const l of d.listas) { const rel = PASTA + '/Tarefas/' + limpaNome(l.nome) + '.md', minhas = d.tarefas.filter((t) => t.lista === l.id); ligados.listas.push(limpaNome(l.nome)); if (_escreve(path.join(v, rel), comLigacoes(notaDaLista(l, minhas)), rel, conflitos, (atual) => comLigacoes(mesclaLista(atual, minhas)))) feitos.tarefas++; }
    } catch (e) { _avisaErro('obsidian:261', e); avisos.push('Tarefas: ' + e.message); }
  }
  try { if (!fs.existsSync(path.join(base, 'Leia-me.md'))) { fs.mkdirSync(base, { recursive: true }); fs.writeFileSync(path.join(base, 'Leia-me.md'), '# Du-Du\n\nEsta pasta é escrita pelo Du-Du.\n\n- **Mural/**: cado Mural como quadro (.canvas)\n- **Diário/**: uma nota por dia\n- **Tarefas/**: cada lista ou projeto com caixinhas\n\nSe você editar um arquivo aqui, o Du-Du não escreve por cima dele (avisa em vez disso). Para trazer um quadro de volta, use Configurações → Obsidian → Trazer um quadro.\n', 'utf8'); } } catch (e) { _avisaErro('obsidian:263', e); }
  if (!so) { try { const rel = INICIO + '.md'; _escreve(path.join(v, rel), notaInicio(ligados.dias, ligados.listas, ligados.murais), rel, conflitos); } catch (e) { _avisaErro('obsidian:264', e); } }
  config().set('obsidian.ultima', Date.now());
  const tot = feitos.nebulosa + feitos.diario + feitos.tarefas;
  return { ok: true, feitos, conflitos, avisos, msg: 'Mandei para o Obsidian: ' + feitos.nebulosa + ' mural(s), ' + feitos.diario + ' dia(s) do diário, ' + feitos.tarefas + ' lista(s).' + (conflitos.length ? ' ' + conflitos.length + ' arquivo(s) mexido(s) no Obsidian ficaram como estavam.' : '') + (avisos.length ? ' ' + avisos.join(' ') : '') + (!tot && !conflitos.length ? ' (nada mudou)' : '') };
}

/* ---- a volta (27/12, pedido do Lucas): o que você mexe no Obsidian volta para o Du-Du ----
 * Tarefas: caixinha marcada/desmarcada, tarefa nova, prazo 📅 e prioridade ⏫/🔼. Diário: o texto de cada "## entrada"
 * da nota do dia (e o que vier antes do 1º título vira uma entrada nova). Só lê arquivos que o Du-Du escreveu e que
 * mudaram depois disso; apagar no Obsidian não apaga no Du-Du (seguro). */
const _nrm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const RE_TAREFA = /^\s*[-*+] \[( |x|X)\] (.+?)\s*$/;   // aceita subtarefa recuada (Tab) e * ou + no lugar do -
function _lerTarefa(linha) {
  const m = RE_TAREFA.exec(linha); if (!m) return null;
  let t = m[2], prazo = null, prio = 0;
  const p = /\s*📅\s*(\d{4}-\d{2}-\d{2})/.exec(t); if (p) { prazo = p[1]; t = t.replace(p[0], ''); }
  if (/⏫/.test(t)) prio = 2; else if (/🔼/.test(t)) prio = 1;
  t = t.replace(/\s*[⏫🔼🔽⏬]/gu, '').replace(/\s*[✅➕⏳🛫🔁]\uFE0F?\s*\d{4}-\d{2}-\d{2}/gu, '').trim();   // marcas do plugin Tasks que o Du-Du não usa
  return { feito: m[1] !== ' ', t, prazo, prio };
}
/** Junta o estado do Du-Du num arquivo de lista mexido no Obsidian: troca só as caixinhas que mudaram e põe as tarefas novas no fim. */
function mesclaLista(atual, tarefas) {
  const linhas = atual.split(/\r?\n/), vistas = new Set(), porTexto = new Map(tarefas.map((t) => [_nrm(t.t), t]));
  for (let i = 0; i < linhas.length; i++) {
    const r = _lerTarefa(linhas[i]); if (!r) continue;
    const t = porTexto.get(_nrm(r.t)); if (!t) continue;
    vistas.add(t.id);
    if (!!t.feito !== r.feito) linhas[i] = linhas[i].replace(/^(\s*[-*+]) \[( |x|X)\]/, '$1 [' + (t.feito ? 'x' : ' ') + ']');
  }
  const novas = tarefas.filter((t) => !vistas.has(t.id)).map((t) => '- [' + (t.feito ? 'x' : ' ') + '] ' + t.t + (t.prazo ? ' 📅 ' + t.prazo : '') + (t.prio >= 2 ? ' ⏫' : t.prio === 1 ? ' 🔼' : ''));
  let fim = linhas.length; while (fim > 0 && !linhas[fim - 1].trim()) fim--;
  return linhas.slice(0, fim).concat(novas).join('\n') + '\n';
}
function _mexidos(sub, ext) {
  const v = vault(); if (!v) return [];
  const es = _escritos(), dir = path.join(v, PASTA, sub), out = [], re = new RegExp('\\.' + (ext || 'md') + '$', 'i');
  let L = []; try { L = fs.readdirSync(dir).filter((f) => re.test(f)); } catch (e) { return []; /* esperado: pasta ainda não existe */ }
  for (const f of L) {
    const rel = PASTA + '/' + sub + '/' + f, k = rel.toLowerCase();
    let mt = 0; try { mt = fs.statSync(path.join(dir, f)).mtimeMs; } catch (e) { continue; /* esperado: arquivo sumiu no meio */ }
    if (!es[k] || mt > es[k] + 2000) out.push({ f, rel, k, abs: path.join(dir, f), mt });
  }
  return out;
}
function _muralMudou(id) { try { const w = require('../windows').getMural(); if (w && !w.isDestroyed()) w.webContents.send('mural:deFora', id); } catch (e) { _avisaErro('obsidian:308', e); } }
function _ignorados() { const v = config().get('obsidian.muraisApagados', []); return new Set(Array.isArray(v) ? v : []); }
/** Mural apagado no Du-Du: o .canvas dele vai para Du-Du\Mural\.lixeira (o Obsidian não mostra pastas com ponto)
 * e fica marcado para não voltar como mural novo. */
function esqueceMural(id) {
  const v = vault(), mapa = config().get('obsidian.murais', {}) || {}, ign = _ignorados();
  for (const k of Object.keys(mapa)) {
    if (mapa[k] !== id) continue;
    delete mapa[k]; ign.add(k);
    if (!v) continue;
    try {
      const abs = path.join(v, ...k.split('/')), lix = path.join(v, PASTA, 'Mural', '.lixeira');
      const real = fs.readdirSync(path.dirname(abs)).find((f) => f.toLowerCase() === path.basename(abs));   // o mapa guarda em minúsculas
      if (real) { fs.mkdirSync(lix, { recursive: true }); fs.renameSync(path.join(path.dirname(abs), real), path.join(lix, Date.now() + ' ' + real)); }
    } catch (e) { _avisaErro('obsidian:322', e); }
  }
  config().set('obsidian.murais', mapa); config().set('obsidian.muraisApagados', [...ign].slice(-200));
}
function _marca(k, mt) { const es = _escritos(); es[k] = mt; config().set('obsidian.escritos', es); }
function puxar() {
  const feitos = { tarefas: 0, diario: 0 }, avisos = [];
  /* tarefas */
  try {
    const T = require('./tarefas'), d = T.dados();
    for (const a of _mexidos('Tarefas')) {
      const l = d.listas.find((x) => limpaNome(x.nome).toLowerCase() + '.md' === a.f.toLowerCase()); if (!l) continue;
      const minhas = d.tarefas.filter((t) => t.lista === l.id), porTexto = new Map(minhas.map((t) => [_nrm(t.t), t]));
      for (const linha of fs.readFileSync(a.abs, 'utf8').split(/\r?\n/)) {
        const r = _lerTarefa(linha); if (!r || !r.t) continue;
        let t = porTexto.get(_nrm(r.t));
        if (!t) { const dd = T.op({ op: 'add', texto: r.t, lista: l.id }); t = dd && dd.tarefas ? dd.tarefas.filter((x) => x.lista === l.id && _nrm(x.t) === _nrm(r.t)).pop() : null; if (!t) continue; feitos.tarefas++; porTexto.set(_nrm(r.t), t); }
        if (!!t.feito !== r.feito) { T.op({ op: 'feito', id: t.id, v: r.feito }); feitos.tarefas++; }
        if (r.prazo && r.prazo !== t.prazo) { T.op({ op: 'prazo', id: t.id, v: r.prazo }); feitos.tarefas++; }
        if (r.prio !== (t.prio || 0)) { T.op({ op: 'prio', id: t.id, v: r.prio }); feitos.tarefas++; }
      }
      _marca(a.k, a.mt);
    }
  } catch (e) { _avisaErro('obsidian:345', e); avisos.push('Tarefas: ' + e.message); }
  /* diário */
  try {
    const D = require('./diary'), todas = D.todasEntradas(), mex = _mexidos('Diário');
    if (mex.length && todas === null) avisos.push('O diário está trancado: destranque para trazer o que você escreveu no Obsidian.');
    else for (const a of mex) {
      const data = a.f.replace(/\.md$/i, ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) continue;
      const corpo = fs.readFileSync(a.abs, 'utf8').replace(/^---[\s\S]*?\n---\s*\n?/, '');
      const partes = corpo.split(/^## /m), doDia = todas.filter((e) => e.data === data).sort((x, y) => String(x.criada).localeCompare(String(y.criada)));
      const solto = partes.shift().trim();
      if (solto) { D.salvar({ data, titulo: 'Do Obsidian', texto: solto }); feitos.diario++; }
      partes.forEach((p, i) => {
        const nl = p.indexOf('\n'), tit = (nl < 0 ? p : p.slice(0, nl)).replace(/\s*[😞🙁😐🙂😄★]+\s*$/u, '').trim();
        const texto = (nl < 0 ? '' : p.slice(nl + 1)).replace(/\n+(#[^\s#]\S*\s*)+$/u, '').trim();   // a linha de #tags no fim é do Du-Du
        const e = doDia.find((x) => (x.titulo || '') === tit) || doDia[i];
        if (e) { if ((e.texto || '').trim() !== texto) { D.salvar(Object.assign({}, e, { texto })); feitos.diario++; } }
        else if (texto || tit) { D.salvar({ data, titulo: tit, texto }); feitos.diario++; }
      });
      _marca(a.k, a.mt);
    }
  } catch (e) { _avisaErro('obsidian:365', e); avisos.push('Diário: ' + e.message); }
  /* Mural: canvas mexido no Obsidian */
  try {
    const mex = _mexidos('Mural', 'canvas');
    if (mex.length) {
      const mural = require('./mural'), mapa = config().get('obsidian.murais', {}) || {};
      for (const a of mex) {
        let cv; try { cv = JSON.parse(fs.readFileSync(a.abs, 'utf8')); } catch (e) { continue; /* esperado: o Obsidian ainda está gravando o arquivo */ }
        const id = mapa[a.k];
        if (id) { const m = mural.ler(id); const r = mural.gravar(id, mesclaCanvas(m, cv, vault())); if (r.ok) { feitos.mural = (feitos.mural || 0) + 1; _muralMudou(id); } }
        else {
          /* sem par no mapa (versão antiga, ou o Obsidian regravou um .canvas ao abrir): antes de criar um mural novo,
           * procura um mural com o mesmo nome — era assim que nasciam as cópias vazias "obs-…" (Lucas, 28/12) */
          const nome = path.basename(a.f, '.canvas').toLowerCase();
          const igual = mural.lista().find((m) => limpaNome(m.nome).toLowerCase() === nome || (limpaNome(m.nome) + ' ' + m.id).toLowerCase() === nome);
          if (igual) { const m = mural.ler(igual.id); const r = mural.gravar(igual.id, mesclaCanvas(m, cv, vault())); mapa[a.k] = igual.id; config().set('obsidian.murais', mapa); if (r.ok) { feitos.mural = (feitos.mural || 0) + 1; _muralMudou(igual.id); } }
          else if (_ignorados().has(a.k)) { /* esperado: mural apagado no Du-Du */ }
          else { const r = trazer(a.abs); if (r.ok) { feitos.mural = (feitos.mural || 0) + 1; mapa[a.k] = r.id; config().set('obsidian.murais', mapa); } }
        }
        _marca(a.k, fs.statSync(a.abs).mtimeMs);
      }
    }
  } catch (e) { _avisaErro('obsidian:387', e); avisos.push('Mural: ' + e.message); }
  const n = feitos.tarefas + feitos.diario + (feitos.mural || 0);
  return { ok: true, feitos, avisos, msg: n ? 'Trouxe do Obsidian: ' + feitos.tarefas + ' mudança(s) nas tarefas, ' + feitos.diario + ' no diário e ' + (feitos.mural || 0) + ' mural(s).' + (avisos.length ? ' ' + avisos.join(' ') : '') : (avisos.length ? avisos.join(' ') : 'Nada novo no Obsidian.') };
}
/* de olho no vault: mexeu num arquivo da pasta Du-Du, traz (com "sozinho" ligado) */
let _olho = null, _tOlho = null;
function vigiar() {
  try { if (_olho) { _olho.close(); _olho = null; } } catch (e) { _avisaErro('obsidian:394', e); }
  const v = vault(); if (!v || config().get('obsidian.auto', false) !== true) return false;
  const dir = path.join(v, PASTA); if (!fs.existsSync(dir)) return false;
  try {
    _olho = fs.watch(dir, { recursive: true }, (_ev, nome) => {
      if (!nome || /\.dudu-tmp$/.test(nome) || !/\.(md|canvas)$/i.test(nome)) return;
      clearTimeout(_tOlho); _tOlho = setTimeout(() => { try { const r = puxar(); if (r.feitos.tarefas + r.feitos.diario + (r.feitos.mural || 0)) console.log('[obsidian]', r.msg); } catch (e) { _avisaErro('obsidian:400', e); } }, 1500);
    });
    _olho.on('error', (e) => _avisaErro('obsidian:402', e));
    return true;
  } catch (e) { _avisaErro('obsidian:404', e); return false; }
}

/* mandar sozinho ao salvar (se ligado), juntando várias mudanças seguidas */
const _fila = new Set(); let _t = null;
function agenda(oque) {
  try { if (config().get('obsidian.auto', false) !== true || !vault()) return; } catch (e) { return; /* esperado: sem config (testes) */ }
  _fila.add(oque); clearTimeout(_t);
  _t = setTimeout(() => { const l = [..._fila]; _fila.clear(); try { mandar(l); } catch (e) { _avisaErro('obsidian:412', e); } }, 4000);
}

/* ---- botão "Instalar Local REST API" (27/12, pedido do Lucas): baixa o plugin do próprio autor (GitHub,
 * coddingtonbear/obsidian-local-rest-api, última versão) para <vault>/.obsidian/plugins e liga na lista de plugins da
 * comunidade. O Obsidian precisa estar com o modo restrito desligado; reabrir o Obsidian carrega o plugin. ---- */
const REST_ID = 'obsidian-local-rest-api', REST_URL = 'https://github.com/coddingtonbear/obsidian-local-rest-api/releases/latest/download/';
let _baixa = async (url) => { const r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'DuDu/2' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()); };
async function instalarRest() {
  const v = vault(), ver = verifica(v); if (!ver.ok) return { ok: false, msg: ver.msg };
  const obsDir = path.join(v, '.obsidian'); if (!fs.existsSync(obsDir)) return { ok: false, msg: 'Abra esse vault no Obsidian uma vez antes (falta a pasta .obsidian).' };
  const dir = path.join(obsDir, 'plugins', REST_ID), arqs = {};
  try {
    for (const f of ['manifest.json', 'main.js']) arqs[f] = await _baixa(REST_URL + f);
    try { arqs['styles.css'] = await _baixa(REST_URL + 'styles.css'); } catch (e) { /* esperado: versão sem styles.css */ }
    const man = JSON.parse(arqs['manifest.json'].toString('utf8')); if (man.id !== REST_ID) return { ok: false, msg: 'O arquivo baixado não é o plugin esperado.' };
    fs.mkdirSync(dir, { recursive: true });
    for (const [f, b] of Object.entries(arqs)) fs.writeFileSync(path.join(dir, f), b);
    const lista = path.join(obsDir, 'community-plugins.json');
    let L = []; try { L = JSON.parse(fs.readFileSync(lista, 'utf8')); } catch (e) { L = []; /* esperado: nenhum plugin ainda */ }
    if (!Array.isArray(L)) L = [];
    if (!L.includes(REST_ID)) { L.push(REST_ID); require('../dados').gravar(lista, L); }
    return { ok: true, versao: man.version, msg: 'Local REST API ' + man.version + ' instalado no vault. Feche e abra o Obsidian; se ele pedir, desligue o "Modo restrito" em Configurações › Plugins da comunidade. A chave do plugin aparece nas configurações dele.' };
  } catch (e) { _avisaErro('obsidian:435', e); return { ok: false, msg: 'Não consegui baixar o plugin do GitHub (' + String(e && e.message).slice(0, 80) + ').' }; }
}

module.exports = { esqueceMural, instalarRest, _teste: { baixa: (f) => { _baixa = f; } }, mesclaCanvas, puxar, vigiar, mesclaLista, _lerTarefa, vault, verifica, definir, estado, setAuto, mandar, trazer, agenda, canvasDe, nebulosaDeCanvas, notaDoDia, notaDaLista, limpaNome, PASTA };
