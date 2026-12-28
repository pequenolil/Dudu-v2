'use strict';
/* Galeria do Du-Du — janela (galeria.html). Fala com o main por window.api.galeria (preload). */
(function () {
  const G = window.api && window.api.galeria;
  const $ = (s) => document.querySelector(s);
  const el = (tag, props, ...filhos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'style') e.style.cssText = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
    }
    for (const f of filhos.flat()) if (f !== null && f !== undefined && f !== false) e.append(f.nodeType ? f : document.createTextNode(String(f)));
    return e;
  };
  const MINI = (id) => 'dudu-asset://gal/t/' + encodeURIComponent(id);
  const ORIG = (id) => 'dudu-asset://gal/o/' + encodeURIComponent(id);
  const GAP0 = 12, GAP = GAP0;
  const CAP = 38;   // nome + dimensões embaixo da miniatura (como no Eagle)
  const CORES = [['#e53935', 'vermelho'], ['#fb8c00', 'laranja'], ['#fdd835', 'amarelo'], ['#43a047', 'verde'], ['#00acc1', 'ciano'], ['#1e88e5', 'azul'], ['#8e24aa', 'roxo'], ['#ec407a', 'rosa'], ['#795548', 'marrom'], ['#111111', 'preto'], ['#f5f5f5', 'branco'], ['#9e9e9e', 'cinza']];

  const S = {
    vista: 'tudo', filtro: {}, texto: '', ordem: '', itens: [], total: 0, sel: new Set(), ancora: -1,
    pos: [], altura: 0, nos: new Map(), est: null, base: null, atual: null, lbIdx: -1, seq: 0, sentido: false,
    semente: Math.floor(Math.random() * 1e9), lay: 'pin'
  };
  try { const l = localStorage.getItem('galeria.layout'); if (['pin', 'cascata', 'justificado', 'grade', 'lista'].includes(l)) S.lay = l; if (!localStorage.getItem('galeria.pinVisto')) { S.lay = 'pin'; localStorage.setItem('galeria.pinVisto', '1'); } } catch (_) {}   // 27/12: o modo Pinterest entra uma vez para todo mundo (dá para voltar em Layout)
  try { if (localStorage.getItem('galeria.aleatorioSempre') === '1') S.ordem = 'aleatorio'; } catch (_) {}

  /* ---------------- toast ---------------- */
  let _tt = null;
  function toast(msg, erro) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'on' + (erro ? ' er' : '');
    clearTimeout(_tt); _tt = setTimeout(() => { t.className = ''; }, 2600);
  }
  const resp = (r, okMsg) => { if (r && r.ok === false) { if (!r.cancelado) toast(r.msg || 'Não deu certo.', true); return false; } if (okMsg || (r && r.msg)) toast((r && r.msg) || okMsg); return true; };

  /* ---------------- busca ---------------- */
  /* barra lateral "Estilo" (galeria/estilos.js): estéticas calculadas pelo CLIP, com contagem; ↻ recalcula, + cria um estilo próprio */
  let _estT = 0;
  function estilosSb(agora) {
    const box = document.getElementById('estilosSb');
    if (!box || !G.estilos) return;
    clearTimeout(_estT);
    _estT = setTimeout(() => G.estilos().then((r) => {
      if (!r || !r.estilos) return;
      S.estilos = r.estilos;
      const com = r.estilos.filter((e) => e.n > 0);
      if (!r.calculado) { box.replaceChildren(el('div', { class: 'vazioSb', text: 'Clique em ↻ para o Du-Du descobrir o estilo das imagens (y2k, gótico, cottagecore…). Usa a busca por imagem, tudo aqui no PC.' })); return; }
      const itens = com.map((e) => { const b = el('button', { class: 'nav', title: e.proprio ? 'Estilo seu (botão direito: apagar)' : '', onclick: () => { S.vista = 'tudo'; S.filtro = { estilo: e.id }; marcaNav(); carregar(); } }, el('span', { text: e.nome }), el('em', { text: e.n }));
        b.dataset.estilo = e.id;
        if (e.proprio) b.addEventListener('contextmenu', (ev) => { ev.preventDefault(); if (confirm('Apagar o estilo “' + e.nome + '”? As imagens continuam, só perdem esse estilo.')) G.estiloTira(e.id).then(() => estilosSb(true)); });
        return b; });
      box.replaceChildren(...(itens.length ? itens : [el('div', { class: 'vazioSb', text: 'Nenhuma imagem se destacou num estilo. Crie um estilo seu com +.' })]));
      marcaNav();
    }).catch(() => { /* esperado: versão sem estilos ou janela fechando */ }), agora ? 0 : 300);
  }
  {
    const bc = document.getElementById('estCalc'), bn = document.getElementById('estNovo');
    if (bc && G.estilosCalcular) bc.addEventListener('click', () => {
      toast('Descobrindo os estilos das imagens… (pode levar uns minutos)');
      if (G.onEstilosAndar) G.onEstilosAndar((d) => { const box = document.getElementById('estilosSb'); if (box && d) box.replaceChildren(el('div', { class: 'vazioSb', text: 'Calculando… ' + d.n + '/' + d.tot + ' estilos' })); });
      G.estilosCalcular().then((r) => { toast((r && r.msg) || 'Pronto.', !(r && r.ok)); estilosSb(true); }).catch(() => toast('Não consegui calcular os estilos.', true));
    });
    if (bn && G.estiloNovo) bn.addEventListener('click', () => {
      window.perguntaTexto('Novo estilo', '', { campos: [{ rotulo: 'Nome do estilo', dica: 'ex.: Ghibli, Barbiecore' }, { rotulo: 'Descrição em inglês (o modelo lê inglês)', dica: 'ex.: studio ghibli style, soft painted backgrounds' }] })
        .then((v) => { if (!v) return; G.estiloNovo(v[0], v[1]).then((r) => { toast((r && r.msg) || 'Pronto.', !(r && r.ok)); estilosSb(true); }); });
    });
  }
  function consulta() {
    const q = { texto: S.texto, ordem: S.ordem || undefined, limite: 2000, ...S.filtro };
    if (S.ordem === 'aleatorio') q.semente = S.semente;
    if (S.vista === 'semtag') q.semTag = true;
    if (S.vista === 'estrelas') q.estrelas = q.estrelas || 1;
    if (S.vista === 'board') q.board = true;
    if (S.vista === 'ocultas') q.ocultas = true;
    return q;
  }

  /* ---- abas de pastas + vista "Pastas" (27/12, pedido do Lucas: "o estilo das pastas do Pinterest") ----
   * Em cima da grade: Todos · Pastas · uma aba para cada coleção e subpasta. "Pastas" mostra os cartões com 3 capas. */
  const quando = (t) => { if (!t) return ''; const d = (Date.now() - t) / 1000; return d < 3600 ? Math.max(1, Math.round(d / 60)) + ' min' : d < 86400 ? Math.round(d / 3600) + ' h' : d < 604800 ? Math.round(d / 86400) + ' d' : d < 2592000 ? Math.round(d / 604800) + ' sem' : d < 31536000 ? Math.round(d / 2592000) + (Math.round(d / 2592000) === 1 ? ' mês' : ' meses') : Math.round(d / 31536000) + ' a'; };
  const mesmoFiltro = (a, b) => JSON.stringify(a || {}) === JSON.stringify(b || {});
  async function pegaQuadros(forca) {
    if (!G.quadros) return [];
    if (!S.quadros || forca || Date.now() - (S.quadrosT || 0) > 30000) { try { S.quadros = (await G.quadros()) || []; S.quadrosT = Date.now(); } catch (e) { console.warn('[galeria] quadros:', e && e.message); S.quadros = S.quadros || []; } }
    return S.quadros;
  }
  function abas() {
    const nav = $('#abas'); if (!nav) return;
    const semFiltro = !Object.keys(S.filtro || {}).length;
    const b = (txt, on, fn, tt) => el('button', { class: on ? 'on' : '', text: txt, title: tt || txt, onclick: fn });
    nav.replaceChildren(
      b('Todos', S.vista === 'tudo' && semFiltro && !S.texto, () => { S.texto = ''; const q = $('#q'); if (q) q.value = ''; vista('tudo'); }),
      b('Pastas', S.vista === 'quadros', () => vista('quadros'), 'Suas pastas e coleções, com capa'),
      b('GIFs', S.vista === 'tudo' && mesmoFiltro(S.filtro, { animado: true }), async () => { if (G.gifs) { toast('Conferindo os GIFs…'); try { await G.gifs(); } catch (e) { console.warn('[galeria] gifs:', e && e.message); } } S.vista = 'tudo'; S.filtro = { animado: true }; marcaNav(); carregar(); }, 'Só os GIFs que mexem (animam ao passar o mouse)'),
      b('Vídeos', S.vista === 'tudo' && mesmoFiltro(S.filtro, { video: true }), () => { S.vista = 'tudo'; S.filtro = { video: true }; marcaNav(); carregar(); }, 'Só os vídeos (tocam sem som ao parar o mouse em cima)'));   // (27/12) sem uma aba por pasta: o Lucas quer tudo junto; as pastas ficam em "Pastas"
    const on = nav.querySelector('.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  /* pasta do Pinterest (28/12): pede o link (ou recebe de um arraste) e baixa pelo Du-Du */
  const ehPastaPin = (u) => /^https?:\/\/([a-z]+\.)?pinterest\.[a-z.]{2,8}\/[^/?#]+\/[^/?#]+\/?/i.test(String(u || '')) && !/\/pin\//i.test(String(u || ''));
  async function pedePinterest(url) {
    if (typeof url !== 'string') { url = window.perguntaTexto ? await window.perguntaTexto('Link da pasta do Pinterest (pinterest.com/usuário/pasta/):', '') : prompt('Link da pasta do Pinterest:'); }
    if (!url) return;
    if (!ehPastaPin(url) && !/pinterest\.[a-z.]+\/[^/?#]+\/?$/i.test(url)) { toast('Esse link não parece uma pasta do Pinterest.', true); return; }
    if (G.onPinProgresso) G.onPinProgresso((t) => toast('Pinterest: ' + t));
    toast('Pinterest: começando…');
    const r = await G.pinterestPasta(url.trim());
    if (resp(r)) { await atualizaEstado(); S.quadros = null; if (S.vista === 'quadros') mostraQuadros(); }
  }
  async function mostraQuadros() {
    const box = $('#quadros'), tr = $('#trilho');
    tr.hidden = true; box.hidden = false; $('#titulo').textContent = 'Pastas';
    const L = await pegaQuadros(true);
    abas();
    if (S.vista !== 'quadros') return;
    /* pasta do Pinterest pelo link (28/12): botão no começo da vista Pastas */
    const bPin = G.pinterestPasta ? el('button', { class: 'qd qdPin', title: 'Cole o link de uma pasta do Pinterest (pública): as imagens vêm para cá com título e descrição', onclick: pedePinterest },
      el('div', { class: 'col' }, el('i'), el('i'), el('i')), el('b', { text: '＋ Pasta do Pinterest' }), el('small', { text: 'pelo link da pasta' })) : null;
    if (!L.length) { box.replaceChildren(...[bPin].filter(Boolean), el('div', { class: 'vazio' }, el('b', { text: 'Nenhuma pasta ainda' }), el('div', { text: 'As subpastas das pastas da Galeria e as coleções que você criar aparecem aqui como cartões.' }))); return; }
    const cartao = (nome, tp, n, capas, sub, fn) => el('button', { class: 'qd', title: nome, onclick: fn },
      el('div', { class: 'col' }, ...[0, 1, 2].map((k) => { const i = el('i'); if (capas[k]) i.style.backgroundImage = 'url("' + MINI(capas[k]) + '")'; return i; })),
      el('b', {}, nome, tp ? el('span', { class: 'tp', text: tp }) : null),
      el('small', { text: n.toLocaleString('pt-BR') + (n === 1 ? ' imagem' : ' imagens') + (sub ? ' · ' + sub : '') }));
    box.replaceChildren(...[bPin].filter(Boolean), ...L.map((x) => cartao(x.nome, x.tipo === 'colecao' ? 'coleção' : '', x.n, x.capas, x.recente ? quando(x.recente) : '', () => { S.vista = 'tudo'; S.filtro = Object.assign({}, x.filtro); marcaNav(); carregar(); })));
    $('#info') && ($('#info').textContent = L.length + (L.length === 1 ? ' pasta' : ' pastas'));
    /* as seções das pastas grandes entram aqui mesmo, cada pasta com o seu grupo (pedido do Lucas: "as separações
       direto aqui"); guardadas por 2 min para a vista abrir na hora da 2ª vez */
    if (!G.secoes) return;
    S.secCache = S.secCache || {};
    for (const x of L.filter((q) => q.n >= 150).sort((a, b) => b.n - a.n)) {
      const k = JSON.stringify(x.filtro), c = S.secCache[k];
      let r;
      try { r = c && Date.now() - c.t < 120000 ? c.r : await G.secoes(x.filtro); } catch (e) { console.warn('[galeria] seções:', e && e.message); continue; }
      S.secCache[k] = { t: Date.now(), r };
      if (S.vista !== 'quadros') return;
      const sec = (r && r.secoes) || []; if (!sec.length) continue;
      box.append(el('div', { class: 'qGrupo' }, el('b', { text: x.nome }), el('small', { text: sec.length + ' seções montadas pelas tags e pelos estilos (os arquivos não mudam de lugar)' })),
        ...sec.map((s) => cartao(s.nome, s.tipo === 'estilo' ? 'estilo' : 'tag', s.n, s.capas, '', () => { S.vista = 'tudo'; S.filtro = Object.assign({}, x.filtro, s.extra); marcaNav(); carregar(); })));
    }
  }
  /* seções de uma pasta grande (main: secoes): uma fileira de cartões em cima da grade, por estilo e por tag */
  const semExtra = (f) => { const o = Object.assign({}, f || {}); delete o.estilo; delete o.tags; delete o.tagsModo; return o; };
  let _secSeq = 0;
  function secoesUI() {
    const box = $('#secoes'); if (!box || !G.secoes) return;
    const seq = ++_secSeq, L = S.quadros || [];
    const base = S.vista === 'tudo' && !S.texto ? L.find((x) => mesmoFiltro(S.filtro, x.filtro)) : null;
    const pai = !base && S.vista === 'tudo' && !S.texto && (S.filtro.estilo || (S.filtro.tags || []).length) ? L.find((x) => mesmoFiltro(semExtra(S.filtro), x.filtro)) : null;
    if (pai) {
      box.hidden = false;
      box.replaceChildren(el('div', { class: 'sT' }, el('button', { class: 'volta', text: '‹ ' + pai.nome, title: 'Voltar para a pasta inteira', onclick: () => { S.filtro = Object.assign({}, pai.filtro); carregar(); } })));
      return;
    }
    if (!base) { box.hidden = true; box.replaceChildren(); return; }
    G.secoes(base.filtro).then((r) => {
      if (seq !== _secSeq) return;
      const sec = (r && r.secoes) || [];
      if (!sec.length) { box.hidden = true; box.replaceChildren(); return; }
      box.hidden = false;
      box.replaceChildren(el('div', { class: 'sT' }, 'Seções', el('small', { text: 'montadas sozinhas pelas tags e pelos estilos; os arquivos não mudam de lugar' })),
        el('div', { class: 'sL' }, ...sec.map((x) => el('button', { class: 'qd', title: x.nome + ' · ' + x.n + ' imagens', onclick: () => { S.filtro = Object.assign({}, base.filtro, x.extra); carregar(); } },
          el('div', { class: 'col' }, ...[0, 1, 2].map((k) => { const i = el('i'); if (x.capas[k]) i.style.backgroundImage = 'url("' + MINI(x.capas[k]) + '")'; return i; })),
          el('b', {}, x.nome, el('span', { class: 'tp', text: x.tipo === 'estilo' ? 'estilo' : 'tag' })),
          el('small', { text: x.n.toLocaleString('pt-BR') + ' imagens' })))));
      layoutDepois();
    }).catch((e) => console.warn('[galeria] seções:', e && e.message));
  }
  async function carregar(manterScroll) {
    if (S.vista === 'quadros') { ++S.seq; const sb = $('#secoes'); if (sb) sb.hidden = true; mostraQuadros(); return; }
    if (!manterScroll) { if (!S.quadros) pegaQuadros().then(secoesUI); else secoesUI(); }
    { const qb = $('#quadros'); if (qb && !qb.hidden) { qb.hidden = true; $('#trilho').hidden = false; } }
    if (!S.quadros) pegaQuadros().then(abas); else abas();
    const seq = ++S.seq;
    const t0 = performance.now(), textoB = S.texto;
    let r, tPrinc = 0;
    if (S.vista === 'duplicadas') {
      const d = await G.duplicadas();
      r = { itens: (d.grupos || []).flat(), total: (d.grupos || []).length, dup: true };
    } else if (S.vista === 'parecidas' && S.base) {
      r = await G.parecidas(S.base);
    } else if (S.vista === 'porimagem' && S.porImg) {
      r = S.porImg;
    } else if (S.texto && !manterScroll && !/^@/.test(S.texto) && S.est && S.est.sentido) {
      /* busca em duas etapas, como no Eagle: as imagens que batem pelas palavras (nome, tags, descrição) aparecem na
       * hora; as que batem pelo sentido entram logo depois, quando o modelo responde, sem apagar a grade */
      const r1 = await G.buscar(Object.assign(consulta(), { soTexto: true }));
      if (seq !== S.seq) return;
      if (r1 && r1.total) mostra(r1, false, r1.dup);   // nada pelas palavras: espera o sentido em vez de mostrar "Nada para…"
      if (r1 && r1.total && G.lentidao) requestAnimationFrame(() => G.lentidao({ tipo: 'busca', texto: textoB + ' (palavras)', ms: performance.now() - t0, principal: 0, n: S.total }));
      r = await G.buscar(consulta()); tPrinc = performance.now() - t0;
      if (seq !== S.seq) return;
      mostra(r, !!(r1 && r1.total), false);
      if (G.lentidao) requestAnimationFrame(() => G.lentidao({ tipo: 'busca', texto: textoB + ' (sentido)', ms: performance.now() - t0, principal: tPrinc, n: S.total }));
      return;
    } else { r = await G.buscar(consulta()); tPrinc = performance.now() - t0; }
    if (seq !== S.seq) return;
    mostra(r, manterScroll, r && r.dup);
    /* registro de lentidão: quanto cada busca digitada levou até aparecer (só buscas novas, não as recargas de fundo) */
    if (textoB && !manterScroll && G.lentidao) requestAnimationFrame(() => G.lentidao({ tipo: 'busca', texto: textoB, ms: performance.now() - t0, principal: tPrinc, n: S.total }));
  }
  function mostra(r, manterScroll, dup) {
    const g = $('#grade'), top = g.scrollTop;
    S.itens = (r && r.itens) || []; S.total = (r && r.total) || 0; S.sentido = !!(r && r.sentido);
    const ids = new Set(S.itens.map((i) => i.id));
    for (const id of [...S.sel]) if (!ids.has(id)) S.sel.delete(id);
    infoTopo(dup);
    regHist();
    /* recarga em segundo plano (manterScroll): as miniaturas que continuam iguais ficam na tela — antes tudo era
     * apagado e redesenhado, e a grade piscava a cada imagem nova */
    const sigs = manterScroll ? new Map(S.itens.map((i) => [i.id, assinatura(i)])) : null;
    for (const [id, n] of [...S.nos]) if (!sigs || sigs.get(id) !== n.dataset.sig) { n.remove(); S.nos.delete(id); }
    if (!manterScroll) S.entrada = performance.now();   // resultados novos: as miniaturas entram em cascata
    layout();
    g.scrollTop = manterScroll ? top : 0;
    desenha();
    vazio();
    painel();
  }

  function infoTopo(dup) {
    const f = $('#filtros');
    [...f.querySelectorAll('.chip')].forEach((c) => c.remove());
    const info = $('#info');
    const chips = [];
    const add = (rot, tira, cor) => chips.push(el('span', { class: 'chip' }, cor ? el('i', { class: 'sw', style: 'background:' + cor }) : null, rot, el('button', { title: 'Tirar filtro', onclick: tira, text: '×' })));
    if (S.vista === 'parecidas') add('Parecidas com a selecionada', () => vista('tudo'));
    if (S.vista === 'board' && S.itens.length) {
      const arr = el('button', { class: 'arr', draggable: 'true', title: 'Puxe e solte no PureRef (ou em qualquer programa) para levar todas', text: '⠿ Arrastar tudo' });
      arr.addEventListener('mouseenter', () => preparaMinis(S.itens.map((i) => i.id)));
      arr.addEventListener('dragstart', (e) => { e.preventDefault(); const ids = S.itens.map((i) => i.id); G.arrastar(ids, fantasma(ids)); });
      chips.push(el('span', { class: 'chip bb' }, 'Board: ' + S.itens.length + (S.itens.length === 1 ? ' imagem' : ' imagens'),
        el('button', { class: 'pri', text: 'Mandar pro PureRef', onclick: () => mandaPureRef() }),
        arr,
        el('button', { text: 'Esvaziar', onclick: async () => { if (!confirm('Tirar todas as imagens do board? (As imagens não são apagadas.)')) return; await G.board('limpa'); await atualizaEstado(); carregar(); } })));
    }
    if (S.filtro.pastaEagle) add('Pasta do Eagle: ' + (S._nomePastaE || ''), () => { delete S.filtro.pastaEagle; carregar(); marcaNav(); });
    else if (S.filtro.fonte === 'eagle') add('Só Eagle', () => { delete S.filtro.fonte; carregar(); marcaNav(); });
    if (S.filtro.raiz) add('Pasta: ' + (S.filtro.subpasta ? String(S.filtro.subpasta).split(/[\\/]/).pop() : nomePasta(S.filtro.raiz)), () => { delete S.filtro.raiz; delete S.filtro.subpasta; delete S.filtro.fonte; carregar(); marcaNav(); });
    if (S.filtro.colecao) add('Coleção: ' + S.filtro.colecao, () => { delete S.filtro.colecao; carregar(); marcaNav(); });
    if (S.filtro.estilo) add('Estilo: ' + ((S.estilos || []).find((e) => e.id === S.filtro.estilo) || { nome: S.filtro.estilo }).nome, () => { delete S.filtro.estilo; carregar(); marcaNav(); });
    if (S.filtro.tag) add('#' + S.filtro.tag, () => { delete S.filtro.tag; carregar(); tagsSb(); });
    if ((S.filtro.tags || []).length > 1) {
      const qq = S.filtro.tagsModo === 'qualquer';
      const modo = (v) => { if (v) S.filtro.tagsModo = 'qualquer'; else delete S.filtro.tagsModo; carregar(); };
      chips.push(el('span', { class: 'chip modo', title: 'Todas: imagens com todas as tags. Qualquer: com pelo menos uma.' },
        el('button', { class: qq ? '' : 'on', text: 'Todas', onclick: () => modo(false) }), el('button', { class: qq ? 'on' : '', text: 'Qualquer', onclick: () => modo(true) })));
    }
    for (const t of S.filtro.tags || []) add('#' + t, () => alternaTag(t, false));
    for (const t of S.filtro.semTags || []) add('sem ' + t, () => alternaTag(t, true));
    if (S.filtro.cor) add('Cor', () => { delete S.filtro.cor; carregar(); cores(); }, S.filtro.cor);
    const tira = (k) => () => { delete S.filtro[k]; syncFiltros(); carregar(); };
    if (S.filtro.formato) add({ retrato: 'Retrato', paisagem: 'Paisagem', quadrado: 'Quadrado' }[S.filtro.formato], tira('formato'));
    if (S.filtro.minLado) add(S.filtro.minLado + ' px ou mais', tira('minLado'));
    if (S.filtro.ext) add([].concat(S.filtro.ext).join(', ').toUpperCase(), tira('ext'));
    if (S.filtro.desde) add({ 1: 'Salvas hoje', 7: 'Últimos 7 dias', 30: 'Últimos 30 dias', 365: 'Último ano' }[S.filtro.desde] || 'Últimos ' + S.filtro.desde + ' dias', tira('desde'));
    if (S.filtro.estrelas && S.vista !== 'estrelas') add('★'.repeat(S.filtro.estrelas) + (S.filtro.estrelas < 5 ? ' ou mais' : ''), tira('estrelas'));
    if (S.ordem === 'aleatorio') chips.push(el('span', { class: 'chip', title: S.texto ? 'Com texto na busca a ordem é por relevância; o aleatório volta quando a busca ficar vazia' : '' }, S.texto ? '🔀 Aleatória (pausada na busca)' : '🔀 Aleatória', el('button', { title: 'Embaralhar de novo (R)', text: '↻', onclick: embaralha }), el('button', { title: 'Voltar à ordem normal', text: '×', onclick: () => { S.ordem = ''; $('#ordem').value = ''; syncFiltros(); carregar(); } })));
    for (const c of chips) f.insertBefore(c, info);
    $('#titulo').textContent = tituloVista();
    $('#btFiltro').classList.toggle('ativo', filtrosAtivos());
    const n = S.itens.length;
    info.textContent = dup ? (S.total ? S.total + (S.total === 1 ? ' grupo de duplicadas' : ' grupos de duplicadas') : '')
      : (S.total > n ? n + ' de ' + S.total : S.total) + (S.total === 1 ? ' imagem' : ' imagens') + (S.texto ? (S.sentido ? ' · busca pelo sentido' : ' · busca por texto') : '');
  }
  const nomePasta = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || p;

  /* ---------------- voltar / avançar (como no Eagle) ---------------- */
  const H = { lista: [], i: -1, nav: false };
  const foto = () => JSON.stringify({ v: S.vista, f: S.filtro, t: S.texto, b: S.base });
  function regHist() {
    if (H.nav) return;
    const f = foto();
    if (H.lista[H.i] === f) return;
    H.lista = H.lista.slice(0, H.i + 1); H.lista.push(f);
    if (H.lista.length > 80) H.lista.shift();
    H.i = H.lista.length - 1;
    botoesHist();
  }
  function botoesHist() { $('#volta').disabled = H.i <= 0; $('#avanca').disabled = H.i >= H.lista.length - 1; }
  async function anda(d) {
    const k = H.i + d;
    if (k < 0 || k >= H.lista.length) return;
    H.i = k;
    const o = JSON.parse(H.lista[k]);
    S.vista = o.v; S.filtro = o.f || {}; S.texto = o.t || ''; S.base = o.b || null;
    $('#q').value = S.texto;
    H.nav = true;
    try { marcaNav(); tagsSb(); cores(); await carregar(); } finally { H.nav = false; }
    botoesHist();
  }

  /* ---------------- grade em cascata (virtualizada) ---------------- */
  function layout() {
    const tr = $('#trilho');
    const W = Math.max(100, tr.clientWidth);
    const alvo = +$('#tam').value;
    tr.className = 'lay-' + S.lay;
    /* miniaturas já na tela deslizam até o lugar novo (o className acima limpa a marca; ela volta aqui) */
    if (S.nos.size) { tr.classList.add('reflui'); clearTimeout(S._rfT); S._rfT = setTimeout(() => $('#trilho').classList.remove('reflui'), 340); }
    if (S.lay !== 'cascata' && S.lay !== 'pin') { layoutOutro(tr, W, alvo); return; }
    /* "pin" (27/12, como o Pinterest): só a imagem, na proporção dela, cantos bem redondos e mais espaço entre as
       colunas; o nome e os botões aparecem ao passar o mouse */
    const PIN = S.lay === 'pin', GAP = PIN ? 16 : GAP0, CAPx = PIN ? 0 : CAP;
    const n = Math.max(1, Math.floor((W + GAP) / (alvo + GAP)));
    const cw = (W - GAP * (n - 1)) / n;
    const cols = new Array(n).fill(0);
    tr.style.setProperty('--cap', CAP + 'px');
    S.pos = S.itens.map((i) => {
      let h = i.w && i.h ? cw * (i.h / i.w) : cw;
      h = Math.max(cw * 0.45, Math.min(cw * (PIN ? 2.8 : 2.4), h)) + CAPx;
      let c = 0;
      for (let k = 1; k < n; k++) if (cols[k] < cols[c]) c = k;
      const p = { x: c * (cw + GAP), y: cols[c], w: cw, h };
      cols[c] += h + GAP;
      return p;
    });
    S.altura = Math.max(0, ...cols);
    tr.style.height = S.altura + 'px';
    for (const [id, no] of S.nos) { const k = S.itens.findIndex((i) => i.id === id); if (k >= 0) posiciona(no, k); }
  }
  /* Justificado (linhas da mesma altura enchendo a largura), Grade (quadrados) e Lista (uma por linha). */
  const LH = 52;   // altura da linha na lista
  function layoutOutro(tr, W, alvo) {
    S.pos = new Array(S.itens.length);
    let y = 0;
    tr.style.setProperty('--cap', CAP + 'px');
    if (S.lay === 'lista') {
      tr.style.setProperty('--lh', LH + 'px');
      S.itens.forEach((i, k) => { S.pos[k] = { x: 0, y: k * (LH + 4), w: W, h: LH }; });
      y = S.itens.length * (LH + 4);
    } else if (S.lay === 'grade') {
      const n = Math.max(1, Math.floor((W + GAP) / (alvo + GAP)));
      const cw = (W - GAP * (n - 1)) / n;
      S.itens.forEach((i, k) => { S.pos[k] = { x: (k % n) * (cw + GAP), y: Math.floor(k / n) * (cw + CAP + GAP), w: cw, h: cw + CAP }; });
      y = Math.ceil(S.itens.length / n) * (cw + CAP + GAP);
    } else {
      /* justificado: junta imagens numa linha na altura "alvo" até passar da largura, depois ajusta a linha para caber exato */
      const H0 = alvo * 0.8, G2 = 8;
      let linha = [], soma = 0;
      const fecha = (ultima) => {
        if (!linha.length) return;
        const livre = W - G2 * (linha.length - 1);
        let h = ultima && soma * H0 < livre ? H0 : livre / soma;
        h = Math.min(h, H0 * 1.6);
        let x = 0;
        for (const [k, ar] of linha) { const w = ar * h; S.pos[k] = { x, y, w, h }; x += w + G2; }
        y += h + G2; linha = []; soma = 0;
      };
      S.itens.forEach((i, k) => {
        const ar = i.w && i.h ? Math.max(0.3, Math.min(3.5, i.w / i.h)) : 1;
        linha.push([k, ar]); soma += ar;
        if (soma * H0 + G2 * (linha.length - 1) >= W) fecha(false);
      });
      fecha(true);
    }
    S.altura = y;
    tr.style.height = S.altura + 'px';
    for (const [id, no] of S.nos) { const k = S.itens.findIndex((i) => i.id === id); if (k >= 0) posiciona(no, k); }
  }
  function posiciona(no, k) {
    const p = S.pos[k];
    no.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px)';
    no.style.width = p.w + 'px'; no.style.height = p.h + 'px';
  }

  /* o que aparece no cartão: se mudar, o cartão é refeito; se não, é reaproveitado */
  const assinatura = (i) => [S.lay, i.nome, i.ext, i.w, i.h, i.tam, i.estrelas, S.lay === 'lista' ? (i.tags || []).join(',') : ''].join('|');
  function card(i, k) {
    const im = el('img', { draggable: 'false', alt: '' });
    im.onload = () => im.classList.add('ok');
    const th = el('div', { class: 'th' }, im);
    im.onerror = () => { im.remove(); th.append(el('div', { class: 'stx', text: 'sem prévia' })); };
    im.src = MINI(i.id);
    const nomeC = i.nome + (i.ext ? '.' + i.ext : '');
    const med = i.w && i.h ? i.w + ' × ' + i.h : '';
    const c = S.lay === 'lista'
      ? el('div', { class: 'card linha' + (S.sel.has(i.id) ? ' sel' : ''), draggable: 'true', title: nomeC }, th,
        el('div', { class: 'lin' }, el('b', { text: nomeC }), el('span', { text: med }), el('span', { text: fmtTam(i.tam) }), el('span', { text: String(i.ext || '').toUpperCase() }),
          el('span', { class: 'tg', text: (i.tags || []).join(', ') }), el('span', { text: i.estrelas ? '★'.repeat(i.estrelas) : '' })))
      : S.lay === 'pin'
        ? el('div', { class: 'card pin' + (S.sel.has(i.id) ? ' sel' : ''), draggable: 'true', title: nomeC + (med ? ' · ' + med : '') },
          th,
          el('div', { class: 'pov' },
            el('div', { class: 'pbt' },
              el('button', { class: 'pb' + (i.estrelas ? ' on' : ''), 'data-pa': 'fav', title: i.estrelas ? 'Tirar das favoritas' : 'Favoritar', text: i.estrelas ? '♥' : '♡' }),
              el('button', { class: 'pb', 'data-pa': 'parecidas', title: 'Parecidas com esta', text: '🔍' }),
              el('button', { class: 'pb', 'data-pa': 'mural', title: 'Mandar para o Mural (o que estiver aberto)', text: '✨' })),
            el('div', { class: 'pnm' }, el('b', { text: nomeC }), el('small', { text: med }))))
        : el('div', { class: 'card' + (S.sel.has(i.id) ? ' sel' : '') + (S.lay === 'justificado' ? ' semCap' : ''), draggable: 'true', title: nomeC + (med ? ' · ' + med : '') },
          th,
          el('div', { class: 'cap' }, el('b', { text: nomeC }), el('small', { text: med || String(i.ext || '').toUpperCase() })));
    if (i.anim && S.lay !== 'lista') {   // GIF que mexe (os parados ficam como imagem): selo e anima ao passar o mouse
      th.append(el('span', { class: 'gifS', text: 'GIF' }));
      c.addEventListener('mouseenter', () => { im.src = ORIG(i.id); });
      c.addEventListener('mouseleave', () => { im.src = MINI(i.id); });
    }
    if (i.video && S.lay !== 'lista') {   // vídeo (28/12): selo com a duração; parar o mouse em cima toca sem som
      const dd = Math.round(i.dur || 0);
      th.append(el('span', { class: 'vidS', text: '▶ ' + (dd ? Math.floor(dd / 60) + ':' + String(dd % 60).padStart(2, '0') : 'vídeo') }));
      let tv = 0, vv = null;
      c.addEventListener('mouseenter', () => { tv = setTimeout(async () => { const s = G.videoSrc ? await G.videoSrc(i.id) : ''; if (!s || !c.matches(':hover')) return; vv = document.createElement('video'); vv.className = 'vidP'; vv.muted = true; vv.loop = true; vv.autoplay = true; vv.playsInline = true; vv.src = s; th.append(vv); }, 450); });
      c.addEventListener('mouseleave', () => { clearTimeout(tv); if (vv) { vv.pause(); vv.removeAttribute('src'); vv.remove(); vv = null; } });
    }
    c.dataset.id = i.id;
    c.dataset.sig = assinatura(i);
    c.style.left = '0'; c.style.top = '0';
    posiciona(c, k);
    return c;
  }

  function desenha() {
    const g = $('#grade'), tr = $('#trilho');
    const off = tr.offsetTop;
    const a = g.scrollTop - off - 900, b = g.scrollTop - off + g.clientHeight + 900;
    const ver = new Set();
    const entra = S.entrada && performance.now() - S.entrada < 500;
    const va = g.scrollTop - off, vb = va + g.clientHeight;   // só o que está na tela entra animado
    let ordem = 0;
    for (let k = 0; k < S.itens.length; k++) {
      const p = S.pos[k];
      if (!p || p.y + p.h < a || p.y > b) continue;
      const id = S.itens[k].id;
      ver.add(id);
      if (!S.nos.has(id)) {
        const c = card(S.itens[k], k);
        if (entra && p.y + p.h > va && p.y < vb) {
          c.classList.add('entra'); c.style.animationDelay = Math.min(ordem++ * 16, 280) + 'ms';
          setTimeout(() => { c.classList.remove('entra'); c.style.animationDelay = ''; }, 700);
        }
        S.nos.set(id, c); tr.append(c);
      }
    }
    if (entra) S.entrada = 0;
    for (const [id, no] of S.nos) if (!ver.has(id)) { no.remove(); S.nos.delete(id); }
  }

  function vazio() {
    const g = $('#grade');
    const v = g.querySelector('.vazio'); if (v) v.remove();
    if (S.itens.length) return;
    const est = S.est || {};
    let box;
    if (!est.total) {
      box = el('div', { class: 'vazio' },
        el('b', { text: 'Sua galeria está vazia' }),
        el('div', { text: 'Adicione as pastas onde você guarda referências: as imagens continuam onde estão, a galeria só cria o índice. Com o Eagle aberto, a biblioteca dele aparece aqui também.' }),
        el('div', { class: 'acoes' }, el('button', { class: 'pri', text: 'Adicionar pasta', onclick: addPasta })));
    } else if (S.vista === 'duplicadas') box = el('div', { class: 'vazio' }, el('b', { text: 'Nenhuma duplicada' }), el('div', { text: 'Não achei imagens repetidas.' }));
    else if (S.vista === 'ocultas') box = el('div', { class: 'vazio' }, el('b', { text: 'Nenhuma imagem oculta' }), el('div', { text: 'Selecione imagens e aperte H (ou botão direito → Ocultar da Galeria) para tirar da Galeria sem apagar o arquivo.' }));
    else if (S.vista === 'board') box = el('div', { class: 'vazio' }, el('b', { text: 'Board vazio' }), el('div', { text: 'Arraste imagens da grade até "Board" na barra lateral, ou selecione e aperte B. Depois é só mandar todas pro PureRef de uma vez.' }));
    else if (S.texto) {
      box = el('div', { class: 'vazio' }, el('b', { text: 'Nada para "' + S.texto + '"' }),
        el('div', { text: (est.marcadas < est.total ? 'Ainda faltam ' + (est.total - est.marcadas) + ' imagens para a IA marcar; elas aparecem na busca depois. ' : '') + (!est.sentido ? 'Ligue a busca pelo sentido no rodapé para achar por significado, não só pela palavra exata.' : '') }));
    } else box = el('div', { class: 'vazio' }, el('b', { text: 'Nada aqui' }), el('div', { text: 'Nenhuma imagem com esses filtros.' }));
    g.append(box);
  }

  /* ---------------- seleção ---------------- */
  function marcaSel() {
    for (const [id, no] of S.nos) no.classList.toggle('sel', S.sel.has(id));
    const n = S.sel.size;
    $('#fSel').textContent = n > 1 ? n + ' selecionadas · arraste para o PureRef, Clip Studio ou uma pasta' : (n === 1 ? 'Arraste a imagem para usar em outro programa' : '');
    painel();
  }
  function clica(e, id) {
    const k = S.itens.findIndex((i) => i.id === id);
    if (e.shiftKey && S.ancora >= 0) {
      const [a, b] = [Math.min(S.ancora, k), Math.max(S.ancora, k)];
      if (!e.ctrlKey) S.sel.clear();
      for (let x = a; x <= b; x++) S.sel.add(S.itens[x].id);
    } else if (e.ctrlKey || e.metaKey) {
      if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id);
      S.ancora = k;
    } else { S.sel.clear(); S.sel.add(id); S.ancora = k; }
    marcaSel();
  }

  /* ---------------- painel de detalhes ---------------- */
  let _pnlId = null;
  async function painel() {
    const p = $('#pnlC');
    if (!S.sel.size) { _pnlId = null; S.atual = null; p.replaceChildren(...infoVista()); return; }
    if (S.sel.size > 1) { _pnlId = null; p.replaceChildren(multi()); return; }
    const id = [...S.sel][0];
    if (_pnlId === id && p.firstChild && !p.querySelector('.pnlInfo')) return;
    _pnlId = id;
    const it = await G.item(id);
    if (_pnlId !== id) return;
    if (!it) { p.replaceChildren(...infoVista()); return; }
    S.atual = it;
    p.replaceChildren(...detalhe(it));
  }
  /* sem nada selecionado: informações da pasta/vista atual (como o painel do Eagle) */
  const TIT = { tudo: 'Tudo', semtag: 'Sem tags', estrelas: 'Favoritas', duplicadas: 'Duplicadas', board: 'Board', parecidas: 'Parecidas' };
  function tituloVista() {
    const pi = intelAtual(); if (pi) return pi.nome;
    if (S.vista === 'porimagem') return 'Parecidas com ' + (S.porImg && S.porImg.nome || 'a imagem');
    if (S.vista === 'quadros') return 'Pastas';
    if (S.filtro.subpasta) return String(S.filtro.subpasta).split(/[\\/]/).pop();
    if (S.filtro.raiz) return nomePasta(S.filtro.raiz);
    if (S.filtro.pastaEagle) return S._nomePastaE || 'Pasta do Eagle';
    if (S.filtro.fonte === 'eagle') return (S.est && S.est.eagleStatus && S.est.eagleStatus.biblioteca && S.est.eagleStatus.biblioteca.nome) || 'Biblioteca do Eagle';
    if (S.filtro.colecao) return S.filtro.colecao;
    if (S.filtro.estilo) return 'Estilo: ' + ((S.estilos || []).find((e) => e.id === S.filtro.estilo) || { nome: S.filtro.estilo }).nome;
    if (S.texto) return 'Busca: ' + S.texto;
    if (S.filtro.tag) return '#' + S.filtro.tag;
    if ((S.filtro.tags || []).length) return S.filtro.tags.map((t) => '#' + t).join(S.filtro.tagsModo === 'qualquer' ? ' ou ' : ' + ');
    if ((S.filtro.semTags || []).length) return 'Sem ' + S.filtro.semTags.join(', ');
    return TIT[S.vista] || 'Tudo';
  }
  function infoVista() {
    const mostr = S.itens.length;
    const tam = S.itens.reduce((a, i) => a + (i.tam || 0), 0);
    const linhas = [['Imagens', S.total > mostr ? mostr + ' de ' + S.total : String(S.total)]];
    if (tam) linhas.push(['Tamanho', fmtTam(tam)]);
    if (S.filtro.raiz) linhas.push(['Local', S.filtro.raiz]);
    else if (S.filtro.fonte === 'eagle' || S.filtro.pastaEagle) linhas.push(['Origem', 'Biblioteca do Eagle']);
    if (S.texto) linhas.push(['Busca', S.sentido ? 'pelo sentido' : 'por texto']);
    if (S.filtro.cor) linhas.push(['Cor', S.filtro.cor]);
    const dl = el('dl', { class: 'props' }, ...linhas.flatMap(([a, b]) => [el('dt', { text: a }), el('dd', { text: b })]));
    const acoes = el('div', { class: 'botoes', style: 'margin:4px 12px' },
      mostr ? el('button', { class: 'sm', text: 'Ver em tela cheia', onclick: () => abreLb(0) }) : null,
      S.vista === 'board' && mostr ? el('button', { class: 'sm pri', text: 'Mandar pro PureRef', onclick: () => mandaPureRef() }) : null);
    return [el('div', { class: 'pnlInfo' }, el('div', { class: 'pnlNome', text: tituloVista() }), el('div', { class: 'pnlSec', text: 'Propriedades' }), dl, acoes,
      el('div', { class: 'dica', style: 'margin:10px 12px', text: 'Clique numa imagem para abrir. Ctrl+clique e Shift+clique selecionam (aqui aparecem os detalhes); arraste para levar para outro programa ou para o Board.' }))];
  }
  let _ld = null;
  function layoutDepois() { cancelAnimationFrame(_ld); _ld = requestAnimationFrame(() => { layout(); desenha(); }); }

  const fmtTam = (b) => !b ? '' : b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';

  function detalhe(it) {
    const online = !!(S.est && S.est.eagleStatus && S.est.eagleStatus.online);
    const prev = el('div', { class: 'prev', 'data-id': it.id, title: 'Ver grande (espaço) · botão direito: copiar', onclick: () => abreLb(S.itens.findIndex((i) => i.id === it.id)) }, el('img', { src: ORIG(it.id), alt: '' }));
    const secNome = el('div', { class: 'sec' },
      el('div', { class: 'nomeG', text: it.nome + (it.ext ? '.' + it.ext : '') }),
      el('div', { class: 'meta', text: [it.w && it.h ? it.w + ' × ' + it.h : '', fmtTam(it.tam), it.fonte === 'eagle' ? 'biblioteca do Eagle' : (it.raiz ? 'pasta ' + nomePasta(it.raiz) : '')].filter(Boolean).join(' · ') }),
      it.url ? el('div', { class: 'meta', text: it.url }) : null);

    // tags da pessoa
    const tags = el('div', { class: 'tags' }, it.tagsPessoa.map((t) => el('span', { class: 'tag' }, t, el('button', { title: 'Tirar', text: '×', onclick: () => salva({ tags: it.tagsPessoa.filter((x) => x !== t) }) }))));
    const inTag = el('input', { class: 'addTag', placeholder: 'Adicionar tag e Enter', maxlength: '60' });
    inTag.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const v = inTag.value.split(',').map((s) => s.trim()).filter(Boolean);
      if (v.length) { lembraRecentes(v); salva({ tags: it.tagsPessoa.concat(v) }); }
    });
    const sug = sugTags(it.tagsPessoa, (t) => { lembraRecentes([t]); salva({ tags: it.tagsPessoa.concat([t]) }); });
    const secTags = el('div', { class: 'sec' }, el('h4', { text: it.fonte === 'eagle' ? 'Tags (no Eagle)' : 'Suas tags' }), tags, inTag, sug,
      (it.tagsAuto || []).length ? el('div', { class: 'tags', style: 'margin-top:8px' }, el('span', { class: 'dica', text: 'Da pasta:' }), it.tagsAuto.map((t) => el('span', { class: 'tag ia', title: 'Tag automática pela pasta: clique para filtrar', text: t, onclick: () => filtraTag(t) }))) : null);

    // marcação da IA
    let secIa;
    if (it.ia) {
      secIa = el('div', { class: 'sec' },
        el('h4', {}, 'Marcado pela IA' + (it.ia.tipo ? ' · ' + it.ia.tipo : ''), el('button', { class: 'sm', title: 'Pedir a marcação de novo', text: 'Remarcar', onclick: () => G.marcarAgora([it.id]).then((r) => resp(r, 'Vou remarcar essa imagem.')) })),
        it.ia.desc ? el('div', { class: 'desc', text: it.ia.desc }) : null,
        el('div', { class: 'tags', style: 'margin-top:7px' }, it.ia.pt.map((t) => el('span', { class: 'tag ia', title: 'Clique para ver imagens com essa tag', text: t, onclick: () => filtraTag(t) }))),
        el('div', { class: 'dica', style: 'margin-top:6px', text: 'Clique numa tag para filtrar. A busca também lê ' + (it.ia.en.length + it.ia.sin.length) + ' variações em inglês e sinônimos.' }));
    } else {
      secIa = el('div', { class: 'sec' }, el('h4', { text: 'Marcação da IA' }),
        el('div', { class: 'dica', text: 'Ainda não marcada. O Gemini grátis marca as imagens aos poucos, dentro da cota do dia.' }),
        el('div', { class: 'botoes', style: 'margin-top:7px' }, el('button', { class: 'sm', text: 'Marcar agora', onclick: () => G.marcarAgora([it.id]).then((r) => resp(r, 'Entrou no começo da fila.')) })));
    }

    // nota + estrelas
    const nota = el('textarea', { id: 'nota', placeholder: it.fonte === 'eagle' ? 'Anotação (vai para o Eagle)' : 'Uma nota sua sobre a imagem' });
    nota.value = it.nota || '';
    nota.addEventListener('blur', () => { if (nota.value !== (it.nota || '')) salva({ nota: nota.value }); });
    const est = el('div', { class: 'estrelas' }, [1, 2, 3, 4, 5].map((n) => el('button', { class: n <= it.estrelas ? 'on' : '', text: '★', title: n + (n === 1 ? ' estrela' : ' estrelas'), onclick: () => salva({ estrelas: n === it.estrelas ? 0 : n }) })));
    const secNota = el('div', { class: 'sec' }, el('h4', {}, 'Nota', est), nota);

    // coleções
    const cols = el('div', { class: 'tags' }, it.colecoes.map((c) => el('span', { class: 'tag' }, c, el('button', { text: '×', title: 'Tirar da coleção', onclick: () => salva({ colecoes: it.colecoes.filter((x) => x !== c) }) }))));
    const dl = el('datalist', { id: 'dlCol' }, ((S.est && S.est.colecoes) || []).map((c) => el('option', { value: c.nome })));
    const inCol = el('input', { class: 'addTag', placeholder: 'Pôr numa coleção e Enter', list: 'dlCol', maxlength: '60' });
    inCol.addEventListener('keydown', (e) => { if (e.key === 'Enter' && inCol.value.trim()) salva({ colecoes: it.colecoes.concat([inCol.value.trim()]) }); });
    const secCol = el('div', { class: 'sec' }, el('h4', { text: 'Coleções' }), cols, inCol, dl);

    // estilo/estética (calculado pelo CLIP; a pessoa corrige)
    const nomeEst = (id) => { const x = (S.estilos || []).find((e) => e.id === id); return x ? x.nome : id; };
    const marcaEst = (e, on) => G.estiloMarca && G.estiloMarca(it.id, e, on).then((r) => { if (r && r.ok) { it.estilos = r.estilos; estilosSb(true); painel(); } });
    const selEst = el('select', { class: 'addTag', title: 'Pôr um estilo nesta imagem' }, el('option', { value: '', text: '+ estilo…' }), ...(S.estilos || []).filter((e) => !(it.estilos || []).includes(e.id)).map((e) => el('option', { value: e.id, text: e.nome })));
    selEst.addEventListener('change', () => { if (selEst.value) marcaEst(selEst.value, true); });
    const secEst = G.estiloMarca ? el('div', { class: 'sec' }, el('h4', { text: 'Estilo' }),
      el('div', { class: 'tags' }, (it.estilos || []).map((e) => el('span', { class: 'tag' }, el('a', { text: nomeEst(e), href: '#', onclick: (ev) => { ev.preventDefault(); S.vista = 'tudo'; S.filtro = { estilo: e }; marcaNav(); carregar(); } }), el('button', { text: '×', title: 'Não é desse estilo', onclick: () => marcaEst(e, false) })))), selEst) : null;

    // cores
    const secCor = it.cores.length ? el('div', { class: 'sec' }, el('h4', { text: 'Cores' }),
      el('div', { class: 'swatches' }, it.cores.map((c) => el('button', { style: 'background:' + c.c, title: c.c + ' · ' + Math.round(c.r * 100) + '% — clique para achar imagens com essa cor', onclick: () => { S.filtro.cor = c.c; cores(); carregar(); } })))) : null;

    // ações
    const botoes = el('div', { class: 'botoes' },
      el('button', { class: 'sm', text: 'Abrir', onclick: () => G.abrir(it.id).then(resp) }),
      it.fonte === 'pasta' ? el('button', { class: 'sm', text: 'Mostrar na pasta', onclick: () => G.mostrar(it.id).then(resp) }) : null,
      el('button', { class: 'sm', text: 'Copiar', onclick: () => G.copiar(it.id).then(resp) }),
      el('button', { class: 'sm', text: 'Explorar', title: 'Navegar pelas parecidas, uma levando à outra (como no Pinterest)', onclick: () => explorar(it.id) }),
      el('button', { class: 'sm', text: 'Parecidas', onclick: () => { S.base = it.id; vista('parecidas'); } }),
      it.video && G.abrirEm ? el('button', { class: 'sm', text: 'Quadro a quadro', title: 'Abre o vídeo no Quadros: separa em imagens, escolhe um trecho e manda para o Eizou', onclick: () => G.abrirEm(it.id, 'quadros').then(resp) }) : null,
      it.anim && G.abrirEm ? el('button', { class: 'sm', text: 'No Eizou', title: 'Abre o GIF no Eizou (o programa de animação), em quadros e no GIF ref', onclick: () => G.abrirEm(it.id, 'bancada').then(resp) }) : null,
      it.anim && G.abrirEm ? el('button', { class: 'sm', text: 'Quadro a quadro', title: 'Separa o GIF em quadros no Quadros de vídeo', onclick: () => G.abrirEm(it.id, 'quadros').then(resp) }) : null,
      el('button', { class: 'sm', text: noBoard(it.id) ? 'Tirar do board' : 'Pôr no board', title: 'Tecla B', onclick: () => alternaBoard([it.id]) }),
      it.eid ? el('button', { class: 'sm', text: 'Abrir no Eagle', onclick: () => G.abrirEagle(it.id).then(resp) }) : null,
      it.fonte === 'pasta' && online ? el('button', { class: 'sm', text: 'Mandar pro Eagle', onclick: () => G.mandarEagle([it.id]).then(resp) }) : null,
      el('button', { class: 'sm', text: S.vista === 'ocultas' ? 'Mostrar de novo' : 'Ocultar', title: S.vista === 'ocultas' ? 'Volta para a Galeria. Tecla H' : 'Tira da Galeria sem apagar o arquivo. Tecla H', onclick: () => ocultarIds([it.id]) }),
      el('button', { class: 'sm perigo', text: 'Excluir', title: 'Manda para a lixeira (dá para recuperar). Tecla Delete', onclick: () => excluirIds([it.id]) }));
    const secAc = el('div', { class: 'sec' }, botoes, el('div', { class: 'dica', style: 'margin-top:8px', text: 'Dica: arraste a miniatura direto para o PureRef, o Clip Studio ou uma pasta.' }));

    // como no Eagle: prévia, cores, nome, nota, link, tags, propriedades
    const campoCores = it.cores.length ? el('div', { class: 'campo swatches', style: 'margin-top:8px' }, [...secCor.querySelector('.swatches').children]) : null;
    const nomeEl = el('div', { class: 'pnlNome', text: it.nome + (it.ext ? '.' + it.ext : '') });
    const campoNota = el('div', { class: 'campo' }, nota);
    const link = el('input', { readonly: 'readonly', placeholder: 'Link de origem', title: it.url || '' }); link.value = it.url || '';
    const campoLink = it.url ? el('div', { class: 'campo' }, link) : null;
    const props = [['Avaliação', est], ['Dimensões', it.w && it.h ? it.w + ' × ' + it.h : '—'], ['Tamanho', fmtTam(it.tam) || '—'], ['Formato', String(it.ext || '').toUpperCase() || '—'],
      ['Origem', it.fonte === 'eagle' ? 'Biblioteca do Eagle' : (it.raiz ? nomePasta(it.raiz) : '—')]];
    const secProps = el('div', {}, el('div', { class: 'pnlSec', text: 'Propriedades' }),
      el('dl', { class: 'props' }, ...props.flatMap(([a, b]) => [el('dt', { text: a }), el('dd', {}, b)])));
    return [prev, campoCores, nomeEl, campoNota, campoLink, secTags, secIa, secCol, secEst, secProps, secAc].filter(Boolean);
  }

  /* ---- Internet (27/12): procurar imagens em sites abertos e guardar na Galeria (pasta "Da internet") ----
   * Todos = os 4 sites juntos. Safebooru e Sakugabooru procuram por tags em inglês. Só conteúdo para todos. */
  const WEB = { fonte: (() => { try { return localStorage.getItem('galeria.webFonte') || 'todos'; } catch (_) { return 'todos'; } })(), texto: '', pag: 1 };
  function modalWeb() {
    if (!G || !G.webBuscar) return toast('Isso só funciona no programa.', true);
    const f = el('div', { class: 'webFundo' }), j = el('div', { class: 'webJan' }); f.appendChild(j);
    j.innerHTML = '<h3>Procurar imagens na internet</h3><div class="webBar"><select id="wwFonte"><option value="todos">Todos (os 4 sites)</option><option value="openverse">Openverse (imagens livres)</option><option value="wikimedia">Wikimedia Commons (fotos, museus)</option><option value="safebooru">Safebooru (anime)</option><option value="sakuga">Sakugabooru (GIFs de animação)</option></select>' +
      '<input id="wwTexto" placeholder="ex.: hands, armor, forest, cat" spellcheck="false"><button id="wwIr" class="pri">Procurar</button></div>' +
      '<p class="webNota" id="wwNota">Clique numa imagem para guardar na Galeria (pasta “Da internet”). Safebooru e Sakugabooru procuram por tags em inglês.</p>' +
      '<div class="webGrade" id="wwGrade"></div><div class="webBot"><span style="flex:1"></span><button id="wwMais" hidden>Mais resultados</button><button id="wwFecha">Fechar</button></div>';
    document.body.appendChild(f);
    const q = (id) => j.querySelector('#' + id), grade = q('wwGrade'), nota = q('wwNota');
    let guardou = 0, ocupado = false;
    const fecha = () => { f.remove(); if (guardou) carregar(true); };
    q('wwFonte').value = WEB.fonte; q('wwTexto').value = WEB.texto;
    q('wwFecha').onclick = fecha; f.addEventListener('mousedown', (e) => { if (e.target === f) fecha(); });
    f.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') fecha(); if (e.key === 'Enter' && e.target.id === 'wwTexto') vai(1); });
    q('wwFonte').onchange = () => { WEB.fonte = q('wwFonte').value; try { localStorage.setItem('galeria.webFonte', WEB.fonte); } catch (_) { /* esperado: sem localStorage */ } if (q('wwTexto').value.trim()) vai(1); };
    q('wwIr').onclick = () => vai(1); q('wwMais').onclick = () => vai(WEB.pag + 1);
    async function vai(pag) {
      if (ocupado) return; WEB.texto = q('wwTexto').value.trim(); WEB.pag = pag;
      if (pag === 1) grade.textContent = '';
      ocupado = true; nota.textContent = 'Procurando…'; q('wwMais').hidden = true;
      let r; try { r = await G.webBuscar(WEB.fonte, WEB.texto, pag); } catch (_) { r = { ok: false, msg: 'Não consegui procurar agora.' }; }
      ocupado = false; r = r || {};
      nota.textContent = r.msg || ((r.itens || []).length + ' resultados. Clique para guardar na Galeria.');
      for (const it of r.itens || []) {
        const b = el('button', { class: 'webIt', title: [it.titulo, it.autor, it.licenca, it.w ? it.w + '×' + it.h : ''].filter(Boolean).join(' · ') });
        if (it.miniData) b.appendChild(el('img', { src: it.miniData, alt: '' })); else b.appendChild(el('span', { text: it.titulo || '(sem miniatura)' }));
        if (it.tipo === 'gif') b.appendChild(el('i', { text: 'GIF' }));
        b.appendChild(el('b', { text: '✓' })); b.appendChild(el('small', { text: (it.titulo || '') + (it.licenca ? ' · ' + it.licenca : '') }));
        b.onclick = async () => {
          if (b.classList.contains('baixando') || b.classList.contains('feito')) return;
          b.classList.add('baixando');
          const x = await G.webGuardar(it).catch(() => null);
          b.classList.remove('baixando');
          if (!x || !x.ok) { toast((x && x.msg) || 'Não consegui guardar.', true); return; }
          b.classList.add('feito'); guardou++; toast(x.msg || 'Guardada.');
        };
        grade.appendChild(b);
      }
      q('wwMais').hidden = !r.mais;
    }
    q('wwTexto').focus();
  }
  /* ocultar (pedido do Otaene, 23/12): a imagem sai da Galeria e o arquivo fica onde está. Na vista "Ocultas", mostra de novo */
  async function ocultarIds(ids) {
    ids = [...new Set(ids)].filter(Boolean);
    if (!ids.length) return;
    const r = await G.ocultar(ids, S.vista !== 'ocultas');
    if (!resp(r)) return;
    for (const id of ids) S.sel.delete(id);
    if (S.atual && ids.includes(S.atual.id)) { S.atual = null; _pnlId = null; }
    await atualizaEstado();
    carregar(true);
    painel();
  }
  /* não ler mais a pasta de uma imagem (ou uma escolhida): as imagens dela saem da Galeria, os arquivos ficam */
  async function ignorarPastaDe(o) {
    if (o.id) {
      if (!confirm('Parar de ler a pasta desta imagem?\n\nTodas as imagens dessa pasta (e das subpastas) saem da Galeria, junto com as tags que você pôs nelas. Os arquivos não são mexidos.\n\nDá para voltar em Filtrar → Pastas que a Galeria não lê.')) return;
    }
    const r = await G.ignorarPasta(o);
    if (!resp(r)) return;
    await atualizaEstado();
    carregar(true);
  }
  function listaIgnoradas() {
    const box = $('#listaIgn');
    if (!box) return;
    const l = (S.est && S.est.pastasIgnoradas) || [];
    box.replaceChildren(...(l.length ? l.map((p) => el('div', { class: 'ignL', title: p },
      el('span', { text: p.split(/[\\/]/).filter(Boolean).slice(-2).join(' › ') }),
      el('button', { class: 'sm', text: 'Voltar a ler', onclick: async () => { const r = await G.ignorarPasta({ caminho: p, on: false }); if (resp(r)) { await atualizaEstado(); carregar(true); } } })))
      : [el('div', { class: 'popDica', text: 'Nenhuma.' })]));
  }

  /* excluir: pede confirmação; as das pastas vão para a Lixeira do Windows, as do Eagle para a lixeira do Eagle */
  async function excluirIds(ids) {
    ids = [...new Set(ids)].filter(Boolean);
    if (!ids.length) return;
    const doEagle = ids.filter((id) => ((S.itens.find((i) => i.id === id) || (S.atual && S.atual.id === id ? S.atual : {})).fonte) === 'eagle').length;
    const qual = ids.length === 1 ? 'esta imagem' : 'estas ' + ids.length + ' imagens';
    if (!confirm('Excluir ' + qual + '?\n\nElas vão para a lixeira' + (doEagle ? (doEagle === ids.length ? ' do Eagle' : ' (as das pastas para a do Windows, as do Eagle para a do Eagle)') : ' do Windows') + ' e saem da Galeria. Dá para recuperar por lá.')) return;
    const r = await G.excluir(ids);
    if (!resp(r)) return;
    for (const id of r.ids || []) S.sel.delete(id);
    if (S.atual && (r.ids || []).includes(S.atual.id)) { S.atual = null; _pnlId = null; }
    await atualizaEstado();
    carregar(true);
    painel();
  }

  async function salva(patch) {
    const it = S.atual; if (!it) return;
    const r = await G.salvar(it.id, patch);
    if (!resp(r)) return;
    S.atual = r.item;
    const k = S.itens.findIndex((i) => i.id === it.id);
    if (k >= 0) { S.itens[k].estrelas = r.item.estrelas; S.itens[k].tags = r.item.tags; }
    _pnlId = null; painel();
  }

  function multi() {
    const ids = [...S.sel];
    const online = !!(S.est && S.est.eagleStatus && S.est.eagleStatus.online);
    const inTag = el('input', { placeholder: 'Tag para todas e Enter', maxlength: '60' });
    const tagEmTodas = async (t) => {
      let ok = 0;
      for (const id of ids) { const it = await G.item(id); if (!it) continue; if (it.tagsPessoa.includes(t)) { ok++; continue; } const r = await G.salvar(id, { tags: it.tagsPessoa.concat([t]) }); if (r && r.ok) ok++; }
      lembraRecentes([t]); toast('Tag "' + t + '" em ' + ok + ' imagens.'); inTag.value = ''; atualizaEstado();
    };
    inTag.addEventListener('keydown', (e) => { if (e.key === 'Enter' && inTag.value.trim()) tagEmTodas(inTag.value.trim()); });
    const sugM = sugTags([], tagEmTodas);
    const inCol = el('input', { placeholder: 'Coleção para todas e Enter', list: 'dlCol2', maxlength: '60' });
    inCol.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || !inCol.value.trim()) return;
      const c = inCol.value.trim(); let ok = 0;
      for (const id of ids) { const it = await G.item(id); if (!it) continue; const r = await G.salvar(id, { colecoes: it.colecoes.concat([c]) }); if (r && r.ok) ok++; }
      toast(ok + ' imagens na coleção "' + c + '".'); inCol.value = '';
    });
    const temPasta = ids.some((id) => (S.itens.find((i) => i.id === id) || {}).fonte === 'pasta');
    return el('div', { class: 'multi' },
      el('b', { text: ids.length + ' imagens selecionadas' }),
      el('div', { class: 'dica', text: 'Arraste qualquer uma delas para levar todas juntas (PureRef, Clip Studio, Explorer).' }),
      inTag, sugM, inCol,
      el('datalist', { id: 'dlCol2' }, ((S.est && S.est.colecoes) || []).map((c) => el('option', { value: c.nome }))),
      el('div', { class: 'botoes' },
        el('button', { class: 'sm', text: ids.every(noBoard) ? 'Tirar do board' : 'Pôr no board', title: 'Tecla B', onclick: () => alternaBoard(ids) }),
        el('button', { class: 'sm', text: 'Marcar com a IA', onclick: () => G.marcarAgora(ids).then((r) => resp(r, ids.length + ' imagens no começo da fila.')) }),
        temPasta && online ? el('button', { class: 'sm', text: 'Mandar pro Eagle', onclick: () => G.mandarEagle(ids).then(resp) }) : null,
        el('button', { class: 'sm', text: 'Limpar seleção', onclick: () => { S.sel.clear(); marcaSel(); } }),
        el('button', { class: 'sm', text: (S.vista === 'ocultas' ? 'Mostrar ' : 'Ocultar ') + ids.length, title: S.vista === 'ocultas' ? 'Voltam para a Galeria. Tecla H' : 'Tira da Galeria sem apagar os arquivos. Tecla H', onclick: () => ocultarIds(ids) }),
        el('button', { class: 'sm perigo', text: 'Excluir ' + ids.length, title: 'Manda para a lixeira (dá para recuperar). Tecla Delete', onclick: () => excluirIds(ids) })));
  }

  /* ---------------- visualizador (ferramentas de referência) ---------------- */
  const V = { z: 1, tx: 0, ty: 0, cinza: false, esp: false, topo: false, show: false, pausado: false, ale: false, ordem: null, pos: 0, fim: 0, resto: 0, tick: null, arr: null };
  function abreLb(k) {
    if (k < 0 || k >= S.itens.length) return;
    S.lbIdx = k;
    const i = S.itens[k];
    const im = $('#lbI');
    V.z = 1; V.tx = 0; V.ty = 0;
    im.onload = () => aplicaV();
    im.classList.remove('entra'); void im.offsetWidth; im.classList.add('entra');   // a imagem sobe ao abrir e ao trocar
    /* vídeo (28/12): toca no lugar da imagem, com os controles; a imagem fica escondida */
    const vd = $('#lbVid');
    if (vd) { vd.pause(); vd.removeAttribute('src'); vd.hidden = true; }
    im.hidden = !!i.video;
    if (i.video && vd && G.videoSrc) { im.removeAttribute('src'); G.videoSrc(i.id).then((s) => { if (S.lbIdx !== k || !s) return; vd.src = s; vd.hidden = false; vd.play().catch(() => { /* esperado: o navegador não deixou tocar sozinho */ }); }); }
    else im.src = ORIG(i.id);
    $('#lbT').textContent = i.nome + (i.w ? ' · ' + i.w + ' × ' + i.h : '') + (i.video && i.dur ? ' · ' + Math.round(i.dur) + ' s' : '') + '   (' + (k + 1) + ' de ' + S.itens.length + ')';
    if (!$('#lb').classList.contains('on') && G.barraJanela) G.barraJanela('#0b0b0d', '#e9e9ec').catch(() => {});   // os botões do Windows no escuro da imagem aberta
    $('#lb').classList.add('on');
    aplicaV();
  }
  function aplicaV() {
    const im = $('#lbI');
    const w = im.offsetWidth || 0;
    im.style.transform = 'translate(' + V.tx + 'px,' + V.ty + 'px) scale(' + V.z + ')' + (V.esp ? ' translate(' + w + 'px,0) scale(-1,1)' : '');
    im.classList.toggle('cinza', V.cinza);
    $('#lbV').classList.toggle('zoom', V.z > 1.001);
    const real = im.naturalWidth && w ? (V.z * w) / im.naturalWidth : 1;
    $('#lbFitT').textContent = Math.round(real * 100) + '%';
    $('#lbZ').textContent = V.z > 1.001 ? 'arraste para mover · 0 volta a ajustar' : '';
    $('#lbCinza').classList.toggle('on', V.cinza);
    $('#lbEsp').classList.toggle('on', V.esp);
    $('#lbTopo').classList.toggle('on', V.topo);
    $('#lbPlay').classList.toggle('on', V.show);
    $('#lbPlay').firstChild.textContent = V.show ? (V.pausado ? '▶ Continuar ' : '❚❚ Pausar ') : '▶ Apresentação ';
    $('#lbAle').classList.toggle('on', V.ale);
  }
  /* zoom mantendo o ponto embaixo do cursor no lugar */
  function zoomEm(nz, cx, cy) {
    const im = $('#lbI'), v = $('#lbV').getBoundingClientRect();
    nz = Math.max(1, Math.min(16, nz));
    if (cx === undefined) { cx = v.left + v.width / 2; cy = v.top + v.height / 2; }
    const ox = v.left + im.offsetLeft, oy = v.top + im.offsetTop;
    const ux = (cx - ox - V.tx) / V.z, uy = (cy - oy - V.ty) / V.z;
    V.z = nz;
    if (nz === 1) { V.tx = 0; V.ty = 0; } else { V.tx = cx - ox - ux * nz; V.ty = cy - oy - uy * nz; }
    aplicaV();
  }
  function alternaFit(cx, cy) {
    const im = $('#lbI');
    const umPraUm = im.naturalWidth && im.offsetWidth ? im.naturalWidth / im.offsetWidth : 1;
    if (V.z > 1.001 || umPraUm <= 1.001) zoomEm(1); else zoomEm(umPraUm, cx, cy);
  }
  async function alternaTopo(on) {
    V.topo = typeof on === 'boolean' ? on : !V.topo;
    const r = await G.sempreTopo(V.topo);
    if (r && r.ok === false) { V.topo = !V.topo; toast(r.msg || 'Não deu.', true); }
    else toast(V.topo ? 'Galeria fica por cima dos outros programas.' : 'Galeria volta ao normal.');
    $('#btTopo').classList.toggle('on', V.topo);
    aplicaV();
  }
  /* apresentação: troca sozinha, com contagem (serve de treino de gesture) */
  function embaralha(n) { const a = Array.from({ length: n }, (_, k) => k); for (let k = n - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; } return a; }
  function proxShow(passo) {
    if (!S.itens.length) return;
    if (V.ale) {
      if (!V.ordem || V.ordem.length !== S.itens.length) { V.ordem = embaralha(S.itens.length); V.pos = Math.max(0, V.ordem.indexOf(S.lbIdx)); }
      V.pos = (V.pos + passo + V.ordem.length) % V.ordem.length;
      abreLb(V.ordem[V.pos]);
    } else abreLb((S.lbIdx + passo + S.itens.length) % S.itens.length);
    reiniciaRelogio();
  }
  function reiniciaRelogio() { V.resto = (+$('#lbSeg').value || 60) * 1000; V.fim = Date.now() + V.resto; }
  function relogio() {
    if (!V.show) { $('#lbCont').style.display = 'none'; $('#lbRel').style.width = '0'; return; }
    const total = (+$('#lbSeg').value || 60) * 1000;
    const resto = V.pausado ? V.resto : Math.max(0, V.fim - Date.now());
    const sg = Math.ceil(resto / 1000);
    $('#lbCont').style.display = 'block';
    $('#lbCont').textContent = (V.pausado ? '❚❚ ' : '') + (sg >= 60 ? Math.floor(sg / 60) + ':' + String(sg % 60).padStart(2, '0') : sg + ' s');
    $('#lbRel').style.width = (100 - (resto / total) * 100) + '%';
    if (!V.pausado && resto <= 0) proxShow(1);
  }
  function alternaShow(on) {
    V.show = typeof on === 'boolean' ? on : !V.show;
    V.pausado = false;
    clearInterval(V.tick);
    if (V.show) { reiniciaRelogio(); V.tick = setInterval(relogio, 200); }
    relogio(); aplicaV();
  }
  function pausaShow() {
    if (!V.show) return;
    if (V.pausado) { V.pausado = false; V.fim = Date.now() + V.resto; } else { V.resto = Math.max(0, V.fim - Date.now()); V.pausado = true; }
    relogio(); aplicaV();
  }
  /* ---------- Explorar: navegar pela Galeria como no Pinterest ----------
   * Uma imagem grande à esquerda e, ao lado, as parecidas (pelo CLIP, a mesma busca do botão Parecidas). Clicar numa
   * delas leva para ela, com as parecidas dela, e assim por diante. Voltar/avançar: botões, Alt+←/→, Backspace ou os
   * botões laterais do mouse. As que já apareceram no caminho não voltam (para a navegação não ficar andando em círculo), e
   * imagens iguais (cópias) também não: aparece uma só. */
  const EX = { hist: [], pos: -1, seq: 0, aberto: false };
  function exploraMonta() {
    if ($('#exp')) return;
    const vazia = el('div', { class: 'expVazio', text: 'Procurando parecidas…' });
    document.body.append(el('div', { id: 'exp', role: 'dialog', 'aria-label': 'Explorar' },
      el('div', { class: 'expTopo' },
        el('button', { id: 'expVolta', type: 'button', class: 'sm', title: 'Voltar (Alt+← ou Backspace)', text: '← Voltar', onclick: () => exploraAnda(-1) }),
        el('button', { id: 'expAvanca', type: 'button', class: 'sm', title: 'Avançar (Alt+→)', text: 'Avançar →', onclick: () => exploraAnda(1) }),
        el('span', { id: 'expCaminho', class: 'dica' }),
        el('span', { style: 'flex:1' }),
        el('button', { type: 'button', class: 'sm', title: 'Fechar (Esc)', text: 'Fechar', onclick: exploraFecha })),
      el('div', { class: 'expCorpo' },
        el('div', { id: 'expEsq' }),
        el('div', { id: 'expDir' }, el('div', { class: 'pnlSec', text: 'Mais como esta' }), el('div', { id: 'expGrade' }, vazia)))));
    const ex = $('#exp');
    ex.addEventListener('click', (e) => { const c = e.target.closest('.expC'); if (c) exploraVai(c.dataset.id); });
    ex.addEventListener('mouseup', (e) => { if (e.button === 3) { e.preventDefault(); exploraAnda(-1); } else if (e.button === 4) { e.preventDefault(); exploraAnda(1); } });
    document.addEventListener('keydown', (e) => {
      if (!EX.aberto || $('.ctxMenu')) return;
      if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      const k = e.key;
      if (k === 'Escape') exploraFecha();
      else if ((e.altKey && k === 'ArrowLeft') || k === 'Backspace') exploraAnda(-1);
      else if (e.altKey && k === 'ArrowRight') exploraAnda(1);
      else return;
      e.preventDefault(); e.stopPropagation();
    }, true);
    /* com o Explorar aberto, os atalhos da grade (Delete, B, espaço…) não agem na seleção escondida atrás dele */
    document.addEventListener('keydown', (e) => { if (EX.aberto && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && !e.ctrlKey) e.stopPropagation(); }, true);
  }
  function explorar(id) {
    if (!id) return;
    exploraMonta();
    EX.hist = []; EX.pos = -1;
    if (!EX.aberto) { EX.aberto = true; $('#exp').classList.add('on'); }
    exploraVai(id);
  }
  function exploraFecha() {
    if (!EX.aberto) return;
    EX.aberto = false; EX.seq++;
    $('#exp').classList.remove('on');
    const atual = EX.hist[EX.pos];
    if (atual && S.itens.some((i) => i.id === atual)) { S.sel.clear(); S.sel.add(atual); marcaSel(); painel(); }   // a última vista fica selecionada na grade
  }
  function exploraVai(id) {
    EX.hist = EX.hist.slice(0, EX.pos + 1);
    EX.hist.push(id); EX.pos = EX.hist.length - 1;
    if (EX.hist.length > 200) { EX.hist.shift(); EX.pos--; }
    exploraMostra();
  }
  function exploraAnda(d) {
    const p = EX.pos + d;
    if (p < 0 || p >= EX.hist.length) return;
    EX.pos = p; exploraMostra();
  }
  async function exploraMostra() {
    const id = EX.hist[EX.pos], seq = ++EX.seq;
    $('#expVolta').disabled = EX.pos <= 0;
    $('#expAvanca').disabled = EX.pos >= EX.hist.length - 1;
    $('#expCaminho').textContent = EX.hist.length > 1 ? (EX.pos + 1) + ' de ' + EX.hist.length + ' no caminho' : '';
    $('#expGrade').replaceChildren(el('div', { class: 'expVazio', text: 'Procurando parecidas…' }));
    $('#expDir').scrollTop = 0;
    const vistas = EX.hist.slice(0, EX.pos + 1);
    const [it, r] = await Promise.all([G.item(id).catch(() => null), G.explorar(id, vistas).catch(() => null)]);
    if (seq !== EX.seq) return;   // já foi para outra
    const esq = $('#expEsq');
    if (!it) { esq.replaceChildren(el('div', { class: 'expVazio', text: 'Essa imagem não está mais na Galeria.' })); }
    else {
      const tags = [...new Set([...(it.tagsPessoa || []), ...((it.ia && it.ia.pt) || [])])].slice(0, 18);
      esq.replaceChildren(
        el('div', { class: 'expImg prev', 'data-id': id, title: 'Botão direito: copiar' }, el('img', { src: ORIG(id), alt: '', draggable: 'false' })),
        el('div', { class: 'expNome', text: it.nome + (it.ext ? '.' + it.ext : '') + (it.w ? '  ·  ' + it.w + ' × ' + it.h : '') }),
        it.ia && it.ia.desc ? el('div', { class: 'desc', text: it.ia.desc }) : null,
        tags.length ? el('div', { class: 'tags' }, tags.map((t) => el('span', { class: 'tag ia', title: 'Fechar e filtrar por essa tag', text: t, onclick: () => { exploraFecha(); filtraTag(t); } }))) : null,
        el('div', { class: 'botoes' },
          el('button', { class: 'sm', text: 'Copiar', onclick: () => G.copiar(id).then(resp) }),
          el('button', { class: 'sm', text: 'Abrir', onclick: () => G.abrir(id).then(resp) }),
          el('button', { class: 'sm', text: noBoard(id) ? 'Tirar do board' : 'Pôr no board', onclick: (e) => { alternaBoard([id]); e.target.textContent = noBoard(id) ? 'Pôr no board' : 'Tirar do board'; } })));
    }
    const l = ((r && r.itens) || []).filter((x) => x && x.id).slice(0, 80);
    $('#expCaminho').textContent = [EX.hist.length > 1 ? (EX.pos + 1) + ' de ' + EX.hist.length + ' no caminho' : '', r && r.iguaisEscondidas ? r.iguaisEscondidas + (r.iguaisEscondidas === 1 ? ' igual escondida' : ' iguais escondidas') : ''].filter(Boolean).join(' · ');
    if (!l.length) { $('#expGrade').replaceChildren(el('div', { class: 'expVazio', text: r && r.total === 0 ? 'Nenhuma parecida com essa.' : 'Não achei parecidas (a busca por imagem ainda está preparando os dados?).' })); return; }
    $('#expGrade').replaceChildren(...l.map((x) => {
      const ar = x.w && x.h ? Math.max(0.35, Math.min(3, x.h / x.w)) : 1;
      return el('div', { class: 'expC', 'data-id': x.id, title: x.nome || '', style: 'aspect-ratio:1/' + ar.toFixed(3) }, el('img', { src: MINI(x.id), loading: 'lazy', alt: '', draggable: 'false' }));
    }));
  }
  const fechaLb = () => {
    const it = S.itens[S.lbIdx];   // ao fechar, a escolhida passa a ser a última vista (as setas continuam dali)
    alternaShow(false); $('#lb').classList.remove('on'); $('#lbI').removeAttribute('src');
    { const vd = $('#lbVid'); if (vd) { vd.pause(); vd.removeAttribute('src'); vd.hidden = true; } $('#lbI').hidden = false; }
    if (it && S.sel.size <= 1 && !S.sel.has(it.id)) { S.sel.clear(); S.sel.add(it.id); S.ancora = S.lbIdx; S.ancoraTecla = it.id; marcaSel(); mostraNaTela(S.lbIdx); }
    S.lbIdx = -1; corJanela();
  };

  function ligaVisualizador() {
    const vw = $('#lbV');
    vw.addEventListener('wheel', (e) => { e.preventDefault(); zoomEm(V.z * (e.deltaY < 0 ? 1.18 : 1 / 1.18), e.clientX, e.clientY); }, { passive: false });
    vw.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      V.arr = { x: e.clientX, y: e.clientY, tx: V.tx, ty: V.ty, mexeu: false, alvo: e.target };
      if (V.z > 1.001) vw.classList.add('arrastando');
    });
    window.addEventListener('mousemove', (e) => {
      if (!V.arr) return;
      const dx = e.clientX - V.arr.x, dy = e.clientY - V.arr.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) V.arr.mexeu = true;
      if (V.z > 1.001) { V.tx = V.arr.tx + dx; V.ty = V.arr.ty + dy; aplicaV(); }
    });
    window.addEventListener('mouseup', () => {
      const a = V.arr; V.arr = null; vw.classList.remove('arrastando');
      if (a && !a.mexeu && a.alvo === vw && V.z <= 1.001) fechaLb();   // clique no fundo fecha
    });
    vw.addEventListener('dblclick', (e) => { if (e.target.id === 'lbI') alternaFit(e.clientX, e.clientY); });
    /* imagem aberta: puxar leva o ARQUIVO original inteiro (PureRef, Clip Studio, Discord…), como na grade.
       Com zoom, puxar continua mexendo a imagem. */
    const lbI = $('#lbI');
    lbI.addEventListener('mousedown', (e) => { const it = S.itens[S.lbIdx]; if (e.button === 0 && it) preparaMinis([it.id]); });
    lbI.addEventListener('dragstart', (e) => {
      e.preventDefault();
      const it = S.itens[S.lbIdx];
      if (!it || V.z > 1.001) return;
      V.arr = null; vw.classList.remove('arrastando');   // não fecha nem mexe a imagem ao soltar
      voar([lbI]);
      G.arrastar([it.id], fantasma([it.id]));
    });
    $('#lbCinza').onclick = () => { V.cinza = !V.cinza; aplicaV(); };
    $('#lbEsp').onclick = () => { V.esp = !V.esp; aplicaV(); };
    $('#lbFit').onclick = () => alternaFit();
    $('#lbTopo').onclick = () => alternaTopo();
    $('#lbPlay').onclick = () => (V.show ? pausaShow() : alternaShow(true));
    $('#lbAle').onclick = () => { V.ale = !V.ale; V.ordem = null; aplicaV(); };
    $('#lbSeg').onchange = () => { if (V.show) reiniciaRelogio(); };
    $('#lbX').onclick = fechaLb;
    $('#lbP').onclick = () => (V.show ? proxShow(-1) : abreLb(S.lbIdx - 1));
    $('#lbN').onclick = () => (V.show ? proxShow(1) : abreLb(S.lbIdx + 1));
    window.addEventListener('resize', () => { if ($('#lb').classList.contains('on')) { V.z = 1; V.tx = 0; V.ty = 0; aplicaV(); } });
  }
  /** Setas do teclado na grade: ← → anterior/próxima; ↑ ↓ a imagem de cima/de baixo (pela posição na tela, vale para
      cascata, grade, justificado e lista). Shift estende a seleção. Sem nada escolhido, começa pela primeira que aparece. */
  function andaSetas(tecla, shift) {
    const n = S.itens.length; if (!n || !S.pos || !S.pos.length) return;
    const g = $('#grade'), off = $('#trilho').offsetTop;
    let k = S.sel.size ? S.itens.findIndex((i) => i.id === (S.ancoraTecla && S.sel.has(S.ancoraTecla) ? S.ancoraTecla : [...S.sel][S.sel.size - 1])) : -1;
    let alvo;
    if (k < 0) {
      const topo = g.scrollTop - off;
      alvo = S.pos.findIndex((p) => p && p.y + p.h > topo);
      if (alvo < 0) alvo = 0;
    } else if (tecla === 'ArrowLeft') alvo = Math.max(0, k - 1);
    else if (tecla === 'ArrowRight') alvo = Math.min(n - 1, k + 1);
    else alvo = vizinhoVertical(k, tecla === 'ArrowUp' ? -1 : 1);
    if (alvo == null || alvo < 0 || alvo === k) return;
    const id = S.itens[alvo].id;
    clica({ shiftKey: !!shift && k >= 0, ctrlKey: false, metaKey: false }, id);
    S.ancoraTecla = id;
    if (shift && k >= 0) { /* a âncora do Shift fica onde começou */ } else S.ancora = alvo;
    mostraNaTela(alvo);
  }
  function vizinhoVertical(k, dir) {
    const a = S.pos[k]; if (!a) return null;
    const cx = a.x + a.w / 2, cy = a.y + a.h / 2;
    let melhor = null, nota = Infinity;
    for (let i = 0; i < S.pos.length; i++) {
      const p = S.pos[i]; if (!p || i === k) continue;
      const py = p.y + p.h / 2;
      if (dir < 0 ? py >= cy - 1 : py <= cy + 1) continue;               // só para o lado pedido
      if (dir < 0 ? p.y >= a.y : p.y <= a.y) continue;
      const sobrepoe = p.x < a.x + a.w && p.x + p.w > a.x;                 // mesma coluna
      const dx = Math.abs(p.x + p.w / 2 - cx), dy = Math.abs(py - cy);
      const v = (sobrepoe ? 0 : 1e6) + dy + dx * 0.5;
      if (v < nota) { nota = v; melhor = i; }
    }
    return melhor;
  }
  /** Rola a grade só o necessário para a imagem k aparecer inteira. */
  function mostraNaTela(k) {
    const p = S.pos[k]; if (!p) return;
    const g = $('#grade'), off = $('#trilho').offsetTop, folga = 12;
    const ini = p.y + off - folga, fim = p.y + off + p.h + folga;
    if (ini < g.scrollTop) g.scrollTop = ini;
    else if (fim > g.scrollTop + g.clientHeight) g.scrollTop = Math.min(ini, fim - g.clientHeight);
  }

  /** Teclas dentro do visualizador. Devolve true se tratou. */
  function teclaVisualizador(e) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === 'Escape') { e.preventDefault(); if (V.show) alternaShow(false); else fechaLb(); }
    else if (k === ' ') { e.preventDefault(); if (V.show) pausaShow(); else fechaLb(); }
    else if (k === 'ArrowLeft') V.show ? proxShow(-1) : abreLb(S.lbIdx - 1);
    else if (k === 'ArrowRight') V.show ? proxShow(1) : abreLb(S.lbIdx + 1);
    else if (k === 'g') { V.cinza = !V.cinza; aplicaV(); }
    else if (k === 'h') { V.esp = !V.esp; aplicaV(); }
    else if (k === '0') alternaFit();
    else if (k === '+' || k === '=') zoomEm(V.z * 1.25);
    else if (k === '-') zoomEm(V.z / 1.25);
    else if (k === 't') alternaTopo();
    else if (k === 'p') V.show ? alternaShow(false) : alternaShow(true);
    else if (k === 'r') { V.ale = !V.ale; V.ordem = null; aplicaV(); }
    else return false;
    return true;
  }

  /* ---------------- barra lateral ---------------- */
  function marcaNav() {
    document.querySelectorAll('.nav').forEach((n) => {
      const on = (n.dataset.vista && n.dataset.vista === S.vista && !S.filtro.raiz && !S.filtro.colecao && !S.filtro.estilo && S.filtro.fonte !== 'eagle' && !intelAtual())
        || (n.dataset.raiz && n.dataset.raiz === S.filtro.raiz)
        || (n.dataset.col && n.dataset.col === S.filtro.colecao)
        || (n.dataset.estilo && n.dataset.estilo === S.filtro.estilo)
        || (n.dataset.eagle && S.filtro.fonte === 'eagle' && !S.filtro.pastaEagle)
        || (n.dataset.peid && n.dataset.peid === S.filtro.pastaEagle);
      n.classList.toggle('on', n.dataset.int ? !!(intelAtual() && intelAtual().id === n.dataset.int) : !!on);
    });
  }
  function vista(v) {
    S.vista = v;
    if (v !== 'parecidas') S.base = null;
    if (v === 'tudo' || v === 'board' || v === 'ocultas') S.filtro = {};   // Ocultas mostra todas as ocultas (um filtro de pasta/tag/busca escondia parte delas — Otaene, 27/12)
    if (v === 'ocultas') { S.texto = ''; const bx = $('#q'); if (bx) bx.value = ''; }
    marcaNav(); carregar();
  }
  function filtraTag(t) { delete S.filtro.tag; S.filtro.tags = [t]; delete S.filtro.semTags; S.vista = S.vista === 'duplicadas' || S.vista === 'parecidas' || S.vista === 'porimagem' ? 'tudo' : S.vista; tagsSb(); carregar(); }
  /* várias tags somadas (clique) e tags excluídas (botão direito) */
  function alternaTag(t, excluir) {
    const k = excluir ? 'semTags' : 'tags', outro = excluir ? 'tags' : 'semTags';
    const l = (S.filtro[k] || []).slice();
    const j = l.indexOf(t);
    if (j >= 0) l.splice(j, 1); else l.push(t);
    if (l.length) S.filtro[k] = l; else delete S.filtro[k];
    if ((S.filtro.tags || []).length < 2) delete S.filtro.tagsModo;
    if (S.filtro[outro]) { S.filtro[outro] = S.filtro[outro].filter((x) => x !== t); if (!S.filtro[outro].length) delete S.filtro[outro]; }
    delete S.filtro.tag;
    if (S.vista === 'duplicadas' || S.vista === 'parecidas' || S.vista === 'porimagem') { S.vista = 'tudo'; marcaNav(); }
    tagsSb(); carregar();
  }

  function sidebar() {
    const e = S.est || {};
    $('#nTudo').textContent = e.total || '';
    $('#nBoard').textContent = (e.board || []).length || '';
    const ps = $('#pastas');
    ps.replaceChildren(...((e.pastas || []).length ? e.pastas.map((p) => {
      const b = el('button', { class: 'nav' + (p.sumiu ? ' sumiu' : ''), title: p.caminho + (p.sumiu ? '\nNão encontrei esta pasta. Se ela mudou de lugar, clique em ↪ para levar as tags.' : ''), onclick: () => { S.vista = 'tudo'; S.filtro = { raiz: p.caminho, fonte: 'pasta' }; marcaNav(); carregar(); } },
        el('svg', {}), el('span', { text: p.nome }), el('em', { text: p.sumiu ? '?' : (p.n || '') }),
        el('button', { class: 'x', title: 'Esta pasta mudou de lugar? Escolha onde ela está agora e as tags, notas e marcações vão junto', text: '↪', onclick: async (ev) => { ev.stopPropagation(); const r = await G.mudarPasta(p.caminho); if (r && r.cancelado) return; resp(r, r && r.ok ? 'Pronto: ' + r.levadas + ' imagens levadas para o lugar novo' + (r.faltam ? ' (' + r.faltam + ' não estavam lá)' : '') + '.' : ''); atualizaEstado(); carregar(); } }),
        el('button', { class: 'x', title: 'Tirar da galeria (não apaga nada)', text: '×', onclick: async (ev) => { ev.stopPropagation(); if (!confirm('Tirar "' + p.nome + '" da galeria? As imagens continuam no seu PC; só as tags e notas que você pôs nelas aqui se perdem.')) return; resp(await G.removerPasta(p.caminho), 'Pasta tirada da galeria.'); atualizaEstado(); carregar(); } }));
      b.dataset.raiz = p.caminho;
      b.querySelector('svg').outerHTML = '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
      return b;
    }) : [el('div', { class: 'vazioSb', text: 'Nenhuma pasta ainda. As imagens ficam onde estão; a galeria só indexa.' })]));

    const eb = $('#eagleBox');
    const st = e.eagleStatus;
    if (!e.eagleLigado) eb.replaceChildren(el('div', { class: 'vazioSb' }, 'Integração desligada. ', el('button', { class: 'sm', text: 'Ligar', onclick: () => G.eagle(true).then(atualizaEstado) })));
    else if (!st) eb.replaceChildren(el('div', { class: 'vazioSb', text: 'Procurando o Eagle…' }));
    else {
      const filhos = [];
      if (st.online || e.eagle) {
        const b = el('button', { class: 'nav', onclick: () => { S.vista = 'tudo'; S.filtro = { fonte: 'eagle' }; marcaNav(); carregar(); } },
          el('i', { class: 'ponto' + (st.online ? ' on' : '') }), el('span', { text: (st.biblioteca && st.biblioteca.nome) || 'Biblioteca do Eagle' }), el('em', { text: e.eagle || '' }));
        b.dataset.eagle = '1';
        filhos.push(b);
      }
      if (!st.online) filhos.push(el('div', { class: 'vazioSb', text: 'Eagle fechado. Abra o Eagle para sincronizar e salvar mudanças nas imagens dele.' }));
      filhos.push(...arvoreEagle(e.eaglePastas || []));
      eb.replaceChildren(...filhos);
    }

    inteligentesSb();
    const cs = $('#colecoes');
    cs.replaceChildren(...((e.colecoes || []).length ? e.colecoes.map((c) => {
      const b = el('button', { class: 'nav', onclick: () => { S.vista = 'tudo'; S.filtro = { colecao: c.nome }; marcaNav(); carregar(); } },
        el('span', { text: c.nome }), el('em', { text: c.qtd }));
      b.dataset.col = c.nome;
      return b;
    }) : [el('div', { class: 'vazioSb', text: 'Selecione imagens e ponha numa coleção pelo painel da direita.' })]));
    tagsSb();
    artistasSb();
    estilosSb();
    marcaNav();
    filtraSb();
  }
  /* artistas salvos pela extensão (tag "@fulano"): lista na lateral + sugestões na busca */
  let _artVer = 6;
  function artistasSb() {
    const lista = (S.est && S.est.artistas) || [];
    $('#hArt').hidden = !lista.length;
    const box = $('#artistasSb');
    const mostra = lista.slice(0, _artVer);
    box.replaceChildren(...mostra.map((a) => {
      const b = el('button', { class: 'nav art' + (S.texto && S.texto.toLowerCase() === a.handle ? ' on' : ''), title: (a.nome ? a.nome + ' · ' : '') + a.handle, onclick: () => buscaArtista(a.handle) },
        el('span', { text: a.handle }), a.nome ? el('small', { text: a.nome }) : null, el('em', { text: a.n }));
      return b;
    }), ...(lista.length > _artVer ? [el('button', { class: 'nav pe', text: 'Ver mais ' + Math.min(20, lista.length - _artVer) + '…', onclick: () => { _artVer += 20; artistasSb(); } })] : []));
  }
  /* sugestões de @artista na caixa de busca: só quando o texto começa com @ (antes eram 300 artistas a cada letra
   * digitada, abrindo uma lista enorme por cima da busca) */
  function sugereArtistas(v) {
    const dl = $('#dlArt');
    const f = v.slice(1).toLowerCase();
    const lista = (S.est && S.est.artistas) || [];
    const bate = lista.filter((a) => a.handle.toLowerCase().slice(1).startsWith(f) || (a.nome && a.nome.toLowerCase().includes(f))).slice(0, 12);
    dl.replaceChildren(...bate.map((a) => el('option', { value: a.handle, label: (a.nome ? a.nome + ' · ' : '') + a.n + (a.n === 1 ? ' imagem' : ' imagens') })));
  }
  /* campo "Filtrar" no pé da barra lateral: esconde pastas, coleções, artistas e tags que não batem */
  const _semAcento = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  /* Tags e Artistas (@) da lateral ficam fechados até clicar no título (lembra a escolha); com algo no "Filtrar" eles abrem
   * para mostrar o que bate. */
  const DOBRAS = { tags: '#tagsSb', art: '#artistasSb' };
  function aplicaDobras() {
    const filtrando = !!((($('#sbq') || {}).value || '').trim());
    for (const [sec, sel] of Object.entries(DOBRAS)) {
      const aberto = filtrando || lidoLs('galeria.sbAberto.' + sec);
      const box = $(sel), bt = document.querySelector('.dobra[data-sec="' + sec + '"]');
      if (box) box.hidden = !aberto;
      if (bt) bt.setAttribute('aria-expanded', aberto ? 'true' : 'false');
    }
  }
  document.addEventListener('click', (e) => {
    const bt = e.target.closest && e.target.closest('.dobra');
    if (!bt) return;
    const k = 'galeria.sbAberto.' + bt.dataset.sec;
    gravaLs(k, !lidoLs(k));
    aplicaDobras();
  });
  function filtraSb() {
    aplicaDobras();
    const q = _semAcento(($('#sbq') || {}).value || '').trim();
    for (const sel of ['#pastas', '#eagleBox', '#colecoes', '#artistasSb', '#tagsSb']) {
      const box = $(sel); if (!box) continue;
      for (const n of box.querySelectorAll('.nav, .tagsSb > button')) n.classList.toggle('sbOculto', !!q && !_semAcento(n.textContent).includes(q));
    }
  }
  async function sugestoes() {
    const v = $('#q').value;
    const m = /(^|\s)(-?#)("?)([^\s"]*)$/.exec(v);
    const dl = $('#dlArt');
    if (!m) { if (/^@[\w.-]*$/.test(v)) sugereArtistas(v); else if (dl.firstChild) dl.replaceChildren(); return; }
    const antes = v.slice(0, v.length - m[0].length) + m[1];
    let l = [];
    try { l = await G.tags(m[4]); } catch (_) {}
    dl.replaceChildren(...(l || []).map((t) => el('option', { value: antes + m[2] + (/\s/.test(t.nome) ? '"' + t.nome + '"' : t.nome) + ' ', label: t.qtd + (t.qtd === 1 ? ' imagem' : ' imagens') })));
  }
  function buscaArtista(h) { $('#q').value = h; S.texto = h; S.vista = 'tudo'; S.filtro = {}; marcaNav(); carregar(); artistasSb(); }
  /* árvore das pastas do Eagle: clicar mostra a pasta com as subpastas; a seta abre/fecha */
  const _abertas = (() => { try { return new Set(JSON.parse(localStorage.getItem('galeria.eagleAbertas') || '[]')); } catch (_) { return new Set(); } })();
  function arvoreEagle(pastas) {
    const temFilho = new Set(pastas.filter((f) => f.pai).map((f) => f.pai));
    const visivel = (f) => { let p = f.pai; while (p) { if (!_abertas.has(p)) return false; const pai = pastas.find((x) => x.id === p); p = pai && pai.pai; } return true; };
    return pastas.filter(visivel).map((f) => {
      const seta = temFilho.has(f.id)
        ? el('span', { class: 'seta', title: _abertas.has(f.id) ? 'Fechar' : 'Abrir', text: _abertas.has(f.id) ? '▾' : '▸', onclick: (ev) => {
            ev.stopPropagation();
            if (_abertas.has(f.id)) _abertas.delete(f.id); else _abertas.add(f.id);
            try { localStorage.setItem('galeria.eagleAbertas', JSON.stringify([..._abertas])); } catch (_) {}
            sidebar();
          } })
        : el('span', { class: 'seta' });
      const b = el('button', { class: 'nav pe', style: 'padding-left:' + (8 + f.nivel * 14) + 'px', title: f.nome, onclick: () => { S.vista = 'tudo'; S.filtro = { fonte: 'eagle', pastaEagle: f.id }; S._nomePastaE = f.nome; marcaNav(); carregar(); } },
        seta, el('span', { text: f.nome }), el('em', { text: f.n || '' }));
      b.dataset.peid = f.id;
      return b;
    });
  }

  function tagsSb() {
    const e = S.est || {};
    const com = S.filtro.tags || [], sem = S.filtro.semTags || [];
    const chip = (t, cor) => {
      const b = el('button', { class: (com.includes(t.nome) || S.filtro.tag === t.nome ? 'on' : sem.includes(t.nome) ? 'fora' : '') + (cor ? ' gc' : ''), style: cor ? '--gc:' + cor : '', title: t.qtd + ' imagens · clique soma ao filtro, botão direito exclui', text: t.nome, onclick: () => alternaTag(t.nome, false) });
      b.addEventListener('contextmenu', (ev) => { ev.preventDefault(); alternaTag(t.nome, true); });
      return b;
    };
    const grupos = e.tagGrupos || [];
    const noGrupo = new Set(grupos.flatMap((g) => g.tags.map((t) => t.nome.toLowerCase())));
    const blocos = grupos.map((g) => {
      const cab = el('button', { class: 'tgCab' + (g.aberto ? '' : ' fechado'), title: 'Abrir ou fechar o grupo', onclick: () => alternaGrupo(g.id) },
        el('span', { class: 'car', text: '▼' }), el('i', { style: 'background:' + g.cor }), el('span', { text: g.nome }), el('em', { text: g.tags.length }));
      return el('div', { class: 'tgGrupo' }, cab, g.aberto ? el('div', { class: 'tagsSb' }, g.tags.filter((t) => t.qtd).map((t) => chip(t, g.cor))) : null);
    });
    const outras = (e.tags || []).filter((t) => !noGrupo.has(t.nome.toLowerCase()));
    const abertoO = !lidoLs('galeria.outrasFechado');
    const blOutras = grupos.length ? el('div', { class: 'tgGrupo' },
      el('button', { class: 'tgCab' + (abertoO ? '' : ' fechado'), onclick: () => { gravaLs('galeria.outrasFechado', abertoO); tagsSb(); filtraSb(); } }, el('span', { class: 'car', text: '▼' }), el('i', { style: 'background:var(--mu)' }), el('span', { text: 'Outras' }), el('em', { text: outras.length })),
      abertoO ? el('div', { class: 'tagsSb' }, outras.map((t) => chip(t))) : null) : null;
    const box = $('#tagsSb');
    if (!(e.tags || []).length && !grupos.length) { box.classList.add('tagsSb'); box.replaceChildren(el('div', { class: 'vazioSb', text: 'As tags aparecem aqui conforme as imagens são marcadas.' })); return; }
    box.classList.toggle('tagsSb', !grupos.length);
    box.replaceChildren(...(grupos.length ? [...blocos, blOutras] : outras.map((t) => chip(t))));
  }
  /* agrupar as tags por categoria (sugestão do Prognosis, 26/12): cria grupos Personagem, Roupa, Cabelo, Cenário e Cor
   * pelas palavras de cada tag. Só mexe nas tags que ainda não estão num grupo; os grupos da pessoa ficam como estão. */
  const CATS = [
    ['cabelo', 'Cabelo', '#c084fc', /\b(cabelo|franja|rabo de cavalo|tranca|trança|coque|careca|mecha|ahoge|penteado|marias?-chiquinhas?)/],
    ['roupa', 'Roupa', '#60a5fa', /\b(camis|vestido|saia|calca|calça|jaqueta|casaco|moletom|uniforme|sapato|tenis|tênis|bota|chapeu|chapéu|bone|boné|luva|meia|gravata|kimono|quimono|biquini|biquíni|maio|maiô|short|colete|cachecol|brinco|colar|armadura|capuz|avental|roupa|blusa|sueter|suéter|terno|pijama|cinto|laço|laco|manga)/],
    ['cenario', 'Cenário', '#34d399', /\b(ceu|céu|nuvem|cidade|rua|floresta|arvore|árvore|praia|mar\b|oceano|montanha|quarto|sala|escola|interior|exterior|noite|chuva|neve|predio|prédio|paisagem|fundo|janela|jardim|campo|rio|lago|ponte|estrada|por do sol|pôr do sol|lua\b|estrelas?)/],
    ['personagem', 'Personagem', '#fb923c', /\b(menina|garota|menino|garoto|mulher|homem|crianca|criança|olhos?|sorri|maos|mãos|mao\b|mão\b|pose|rosto|orelha|boca|corpo|pernas?|bracos?|braços?|solo|dois|duas|grupo|personagem)/],
    ['cor', 'Cor', '#f472b6', /^(vermelh|azul|verde|amarel|pret|branc|rosa|roxo|roxa|laranja|cinza|marrom|dourad|prateado|monocrom|colorid)/]
  ];
  async function agrupaTags() {
    const e = S.est || {}, grupos = (e.tagGrupos || []).map((g) => ({ id: g.id, nome: g.nome, cor: g.cor, tags: g.tags.map((t) => t.nome), aberto: g.aberto }));
    const usadas = new Set(grupos.flatMap((g) => g.tags.map((t) => t.toLowerCase())));
    let n = 0;
    for (const t of (e.tags || [])) {
      const nm = String(t.nome || ''), k = nm.toLowerCase();
      if (usadas.has(k)) continue;
      const c = CATS.find((x) => x[3].test(k));
      if (!c) continue;
      let g = grupos.find((x) => x.nome === c[1]);
      if (!g) { g = { id: 'auto-' + c[0], nome: c[1], cor: c[2], tags: [], aberto: true }; grupos.push(g); }
      g.tags.push(nm); usadas.add(k); n++;
    }
    if (!n) { toast('Nenhuma tag nova para agrupar.'); return; }
    await G.tagGrupos(grupos); await atualizaEstado(); tagsSb(); filtraSb();
    toast(n + (n === 1 ? ' tag agrupada' : ' tags agrupadas') + ' por categoria. Dá para ajustar em ⋯.');
  }
  /* roda de programas aberta em cima da Galeria: ações daqui (windows.js RODA_ACOES) */
  if (window.api && window.api.roda && window.api.roda.aoAcao) window.api.roda.aoAcao((a) => {
    const id = S.sel && S.sel.size ? [...S.sel][0] : ((S.itens || [])[S.lbIdx] || {}).id;
    const precisa = () => { if (!id) { toast('Escolha uma imagem primeiro.'); return false; } return true; };
    if (a === 'aleatorio') { const b = document.getElementById('btAlea'); if (b) b.click(); }
    else if (a === 'parecidas') { if (precisa()) { S.base = id; vista('parecidas'); } }
    else if (a === 'nebulosa') { if (precisa() && window.api.ponte) { const it = (S.itens || []).find((x) => x.id === id) || {}; window.api.ponte.mandar('nebulosa:aberto', { tipo: 'imagem', gal: id, nome: it.nome || '', origem: 'galeria' }).then((r) => toast((r && r.msg) || 'Pronto.')); } }
    else if (a === 'favoritar') { if (precisa()) G.item(id).then((it) => G.salvar(id, { estrelas: it && it.estrelas ? 0 : 5 })).then((r) => { toast(r && r.ok ? (r.item && r.item.estrelas ? 'Favoritada.' : 'Tirada das favoritas.') : 'Não consegui.'); painel(); }); }
    else if (a === 'ocultar') { if (precisa()) ocultarIds(S.sel && S.sel.size ? [...S.sel] : [id]); }
    else if (a === 'board') vista('board');
    else if (a === 'tudo') { S.filtro = {}; vista('tudo'); }
    else if (a === 'estilos') { const b = document.getElementById('estCalc'); if (b) b.click(); }
  });
  { const ba = document.getElementById('agrTags'); if (ba && G.tagGrupos) ba.addEventListener('click', () => agrupaTags().catch(() => toast('Não consegui agrupar agora.', true))); }
  const lidoLs = (k) => { try { return !!localStorage.getItem(k); } catch (_) { return false; } };
  const gravaLs = (k, v) => { try { localStorage.setItem(k, v ? '1' : ''); } catch (_) {} };
  async function alternaGrupo(id) {
    const gs = ((S.est && S.est.tagGrupos) || []).map((g) => ({ id: g.id, nome: g.nome, cor: g.cor, tags: g.tags.map((t) => t.nome), aberto: g.id === id ? !g.aberto : g.aberto }));
    await G.tagGrupos(gs); await atualizaEstado(); tagsSb(); filtraSb();
  }

  /* ---------------- filtros do "Filtrar" ---------------- */
  const _FSEL = { fFormato: 'formato', fMinLado: 'minLado', fExt: 'ext', fDesde: 'desde', fEst: 'estrelas' };
  const _NUM = new Set(['minLado', 'desde', 'estrelas']);
  function filtrosAtivos() {
    return !!(S.filtro.cor || S.ordem || S.filtro.formato || S.filtro.minLado || S.filtro.ext || S.filtro.desde || (S.filtro.estrelas && S.vista !== 'estrelas') || (S.est && S.est.esconderAdulto));
  }
  function syncFiltros() {
    for (const [id, k] of Object.entries(_FSEL)) { const v = S.filtro[k]; $('#' + id).value = v == null ? '' : String([].concat(v)[0]); }
    $('#ordem').value = S.ordem || '';
    $('#btEmbaralha').hidden = S.ordem !== 'aleatorio';
    $('#btAlea').classList.toggle('on', S.ordem === 'aleatorio');
    $('#btFiltro').classList.toggle('ativo', filtrosAtivos());
  }
  function embaralha() { S.semente = Math.floor(Math.random() * 1e9); if (S.ordem !== 'aleatorio') { S.ordem = 'aleatorio'; syncFiltros(); } carregar(); }

  /* ---------------- pastas inteligentes ---------------- */
  /* a regra da pasta = os filtros + o texto da busca; ela fica "acesa" enquanto a tela mostra exatamente essa regra */
  const _CH_REGRA = ['texto', 'tags', 'semTags', 'tagsModo', 'estrelas', 'tipo', 'cor', 'formato', 'minLado', 'ext', 'desde', 'fonte', 'semTag', 'raiz', 'pastaEagle', 'colecao', 'estilo'];
  function regraAtual() {
    const q = Object.assign({}, S.filtro, { texto: S.texto });
    if (S.vista === 'semtag') q.semTag = true;
    if (S.vista === 'estrelas') q.estrelas = q.estrelas || 1;
    return regraNorm(q);
  }
  function regraNorm(q) {
    const r = {};
    for (const k of _CH_REGRA) {
      let v = q && q[k];
      if (v == null || v === '' || v === false || (Array.isArray(v) && !v.length)) continue;
      if (k === 'texto') { v = String(v).trim(); if (!v) continue; }
      if (_NUM.has(k)) v = +v;
      if (k === 'ext') v = [].concat(v).map(String);
      r[k] = v;
    }
    return r;
  }
  const _igual = (a, b) => JSON.stringify(a, Object.keys(a).sort()) === JSON.stringify(b, Object.keys(b).sort()) && Object.keys(a).length === Object.keys(b).length;
  function intelAtual() {
    if (S.vista !== 'tudo' && S.vista !== 'semtag' && S.vista !== 'estrelas') return null;
    const l = (S.est && S.est.inteligentes) || [];
    const r = regraAtual();
    if (!Object.keys(r).length) return null;
    return l.find((p) => _igual(regraNorm(p.q), r)) || null;
  }
  function abreIntel(p) {
    const q = regraNorm(p.q);
    S.vista = 'tudo'; S.base = null;
    S.texto = q.texto || ''; delete q.texto;
    if (q.semTag) { S.vista = 'semtag'; delete q.semTag; }
    S.filtro = q;
    $('#q').value = S.texto;
    syncFiltros(); cores(); tagsSb(); marcaNav(); carregar();
  }
  function inteligentesSb() {
    const box = $('#inteligentes');
    const l = (S.est && S.est.inteligentes) || [];
    box.replaceChildren(...(l.length ? l.map((p) => {
      const b = el('button', { class: 'nav', title: resumoRegra(p.q), onclick: () => abreIntel(p) },
        el('svg', {}), el('span', { text: p.nome }), el('em', { text: p.n == null ? '' : p.n }),
        el('button', { class: 'x', title: 'Renomear ou trocar a regra', text: '✎', onclick: (ev) => { ev.stopPropagation(); modalIntel(p); } }),
        el('button', { class: 'x', title: 'Apagar a pasta inteligente (as imagens não são apagadas)', text: '×', onclick: async (ev) => { ev.stopPropagation(); if (!confirm('Apagar a pasta inteligente "' + p.nome + '"? As imagens continuam onde estão.')) return; resp(await G.inteligente({ apagar: true, id: p.id })); atualizaEstado(); } }));
      b.dataset.int = p.id;
      b.querySelector('svg').outerHTML = '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="m13 10-2.5 3.5h3L11 17" stroke-width="1.6"/></svg>';
      return b;
    }) : [el('div', { class: 'vazioSb', text: 'Filtre do jeito que quiser (tags, cor, formato…) e salve: a pasta se atualiza sozinha.' })]));
  }
  function resumoRegra(q) {
    q = regraNorm(q);
    const p = [];
    if (q.texto) p.push('busca "' + q.texto + '"');
    if (q.tags) p.push(q.tags.map((t) => '#' + t).join(q.tagsModo === 'qualquer' ? ' ou ' : ' + '));
    if (q.semTags) p.push('sem ' + q.semTags.join(', '));
    if (q.cor) p.push('cor ' + q.cor);
    if (q.formato) p.push(q.formato);
    if (q.minLado) p.push(q.minLado + ' px ou mais');
    if (q.ext) p.push(q.ext.join('/').toUpperCase());
    if (q.desde) p.push('salvas nos últimos ' + q.desde + (q.desde === 1 ? ' dia' : ' dias'));
    if (q.estrelas) p.push(q.estrelas + '★ ou mais');
    if (q.tipo) p.push('tipo ' + q.tipo);
    if (q.semTag) p.push('sem tags');
    if (q.raiz) p.push('na pasta ' + nomePasta(q.raiz));
    if (q.pastaEagle) p.push('numa pasta do Eagle');
    else if (q.fonte === 'eagle') p.push('só do Eagle');
    if (q.colecao) p.push('na coleção ' + q.colecao);
    return p.join(' · ') || 'sem regra';
  }
  function modalIntel(p) {
    const r = regraAtual();
    if (!p && !Object.keys(r).length) { toast('Escolha algum filtro primeiro (tag, cor, formato, busca…): a pasta inteligente guarda esses filtros.', true); return; }
    const fundo = el('div', { class: 'modalF' });
    const inp = el('input', { placeholder: 'Nome (ex.: Poses de corpo inteiro)', maxlength: '60' });
    inp.value = p ? p.nome : '';
    const temNova = p && Object.keys(r).length && !_igual(regraNorm(p.q), r);
    const troca = el('input', { type: 'checkbox' });
    const msg = el('div', { class: 'dica' });
    const salvar = async () => {
      const q = !p || (temNova && troca.checked) ? r : undefined;
      const x = await G.inteligente({ id: p ? p.id : undefined, nome: inp.value, q });
      if (x && x.ok) { fundo.remove(); toast(x.msg); await atualizaEstado(); marcaNav(); $('#titulo').textContent = tituloVista(); } else msg.textContent = (x && x.msg) || 'Não deu certo.';
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') salvar(); if (e.key === 'Escape') fundo.remove(); });
    fundo.append(el('div', { class: 'modal' },
      el('b', { text: p ? 'Pasta inteligente' : 'Nova pasta inteligente' }),
      el('div', { class: 'dica', text: 'Regra: ' + resumoRegra(p ? p.q : r) }),
      inp,
      temNova ? el('label', { class: 'popChk' }, troca, el('span', { text: 'Trocar a regra pelos filtros de agora (' + resumoRegra(r) + ')' })) : null,
      el('div', { class: 'dica', text: 'As imagens entram e saem sozinhas conforme a regra; nada é copiado nem movido.' }),
      msg,
      el('div', { class: 'botoes' }, el('button', { class: 'pri', text: 'Salvar', onclick: salvar }), el('button', { text: 'Cancelar', onclick: () => fundo.remove() }))));
    fundo.addEventListener('mousedown', (e) => { if (e.target === fundo) fundo.remove(); });
    document.body.append(fundo);
    inp.focus();
  }

  /* "Organizar sozinha" (27/12): a Galeria sugere coleções juntando as imagens parecidas (busca por imagem, no PC) e dá
   * nome pelas tags; dá para renomear, desmarcar e escolher quantos grupos antes de criar. Nada muda até "Criar". */
  async function modalOrganiza(k) {
    const fundo = el('div', { class: 'modalF' }), lista = el('div', { class: 'orgLista' }), msg = el('div', { class: 'dica', text: 'Pensando…' });
    const qtd = el('input', { type: 'number', min: '2', max: '24', value: String(k || ''), placeholder: 'auto', style: 'width:70px' });
    const criar = el('button', { class: 'pri', text: 'Criar as coleções marcadas', disabled: true });
    fundo.append(el('div', { class: 'modal orgModal' },
      el('b', { text: '🪄 Organizar sozinha' }),
      el('div', { class: 'dica', text: 'Junta as imagens parecidas e dá nome pelas tags. Tudo no seu PC, sem IA de conversa. Cada grupo vira uma coleção (as imagens não saem do lugar).' }),
      el('div', { class: 'lin', style: 'display:flex;gap:8px;align-items:center' }, 'Quantos grupos:', qtd, el('button', { text: 'Refazer', onclick: () => { fundo.remove(); modalOrganiza(+qtd.value || 0); } })),
      msg, lista,
      el('div', { class: 'botoes' }, criar, el('button', { text: 'Fechar', onclick: () => fundo.remove() }))));
    fundo.addEventListener('mousedown', (e) => { if (e.target === fundo) fundo.remove(); });
    document.body.append(fundo);
    const r = await G.organizaSugerir({ k: k || 0 });
    if (!r || !r.ok) { msg.textContent = (r && r.msg) || 'Não deu para organizar agora.'; return; }
    msg.textContent = r.grupos.length + ' grupo(s) de ' + r.total + ' imagens' + (r.modo === 'tags' ? ' (só pelas tags: a busca por imagem ainda não leu as imagens)' : r.semVetor ? ' · ' + r.semVetor + ' ainda sem leitura da busca por imagem ficaram de fora' : '') + '.';
    const linhas = r.grupos.map((g) => {
      const marca = el('input', { type: 'checkbox' }); marca.checked = true;
      const nome = el('input', { value: g.nome, maxlength: '60', class: 'orgNome' });
      const lin = el('div', { class: 'orgLin' }, marca, el('div', { class: 'orgInfo' }, nome, el('small', { text: g.n + ' imagens · ' + (g.tags || []).slice(0, 4).join(', ') })),
        el('div', { class: 'orgTiras' }, ...g.amostra.map((id) => el('img', { src: MINI(id), loading: 'lazy', alt: '' }))));
      return { g, marca, nome, lin };
    });
    lista.replaceChildren(...linhas.map((x) => x.lin));
    criar.disabled = false;
    criar.onclick = async () => {
      const esc = linhas.filter((x) => x.marca.checked && x.nome.value.trim()).map((x) => ({ nome: x.nome.value.trim(), ids: x.g.ids }));
      if (!esc.length) return;
      criar.disabled = true; msg.textContent = 'Criando…';
      const q = await G.organizaAplicar(esc);
      fundo.remove(); toast((q && q.msg) || 'Pronto.'); await atualizaEstado();
    };
  }

  /* ---------------- layout ---------------- */
  function trocaLayout(l) {
    S.lay = l;
    try { localStorage.setItem('galeria.layout', l); } catch (_) {}
    document.querySelectorAll('#popLay .lay').forEach((b) => b.classList.toggle('on', b.dataset.lay === l));
    for (const n of S.nos.values()) n.remove();
    S.nos.clear();
    layout(); desenha();
  }

  /* ---------------- colar (Ctrl+V), soltar arquivos do PC e capturar a tela ---------------- */
  const raizAberta = () => (S.filtro.raiz && S.filtro.fonte !== 'eagle' ? S.filtro.raiz : undefined);
  const b64De = (blob) => new Promise((ok, erro) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1] || ''); f.onerror = erro; f.readAsDataURL(blob); });
  async function importaArquivos(files) {
    const lista = [...(files || [])].filter((f) => f && (/^image\//.test(f.type) || /\.(png|jpe?g|jfif|gif|webp|bmp|avif|tiff?)$/i.test(f.name || '')));
    if (!lista.length) return false;
    const caminhos = lista.map((f) => G.caminhoDe(f)).filter(Boolean);
    let r;
    if (caminhos.length) r = await G.importar({ caminhos, raiz: raizAberta() });
    else {
      /* imagem sem arquivo (copiada de um site ou de um programa): vai pelos dados */
      let n = 0, ult = null;
      for (const f of lista.slice(0, 50)) { ult = await G.importar({ dados: await b64De(f), raiz: raizAberta() }); if (ult && ult.ok) n += ult.n; }
      r = n > 1 ? Object.assign({}, ult, { msg: n + ' imagens salvas.' }) : ult;
    }
    if (resp(r)) { await atualizaEstado(); carregar(true); }
    return true;
  }
  async function capturaTela() {
    const bt = $('#btCaptura');
    if (bt.classList.contains('esperando')) return;
    bt.classList.add('esperando');
    toast('Selecione um pedaço da tela… (a Galeria volta sozinha depois)');
    try {
      const r = await G.capturar({ raiz: raizAberta(), esconder: true });
      if (resp(r)) { await atualizaEstado(); await carregar(true); }
    } finally { bt.classList.remove('esperando'); }
  }

  function cores() {
    const c = $('#cores');
    c.replaceChildren(...CORES.map(([hex, nome]) => el('button', { class: S.filtro.cor === hex ? 'on' : '', title: nome, style: 'background:' + hex, onclick: () => { if (S.filtro.cor === hex) delete S.filtro.cor; else S.filtro.cor = hex; cores(); carregar(); } })));
  }

  /* ---------------- rodapé ---------------- */
  const _mb = (b) => Math.round((b || 0) / 1048576) + ' MB';
  /* barrinha: quantas imagens já têm marcação × quantas ainda não */
  const _n = (v) => (+v || 0).toLocaleString('pt-BR');
  function barraMarcadas(e, grande) {
    const tot = +e.total || 0, feitas = Math.min(tot, +e.marcadas || 0), faltam = tot - feitas;
    const pct = tot ? Math.floor(feitas / tot * 1000) / 10 : 0;
    return el('span', { class: 'progM' + (grande ? ' grande' : ''), title: _n(feitas) + ' marcadas · ' + _n(faltam) + ' sem marcação' },
      el('span', { class: 'tr' }, el('i', { style: 'width:' + pct + '%' })),
      el('span', { text: grande ? _n(feitas) + ' de ' + _n(tot) + ' marcadas (' + String(pct).replace('.', ',') + '%) · ' + _n(faltam) + ' sem marcação' : String(pct).replace('.', ',') + '% marcadas' }));
  }
  /* faixa da primeira leitura: aparece só quando há imagens NOVAS sendo lidas (pasta nova, primeira vez) */
  function faixaLeitura() {
    const f = $('#faixaLeitura'); if (!f) return;
    const ix = (S.est || {}).indexando;
    if (!ix || !(ix.novos > 0)) { f.hidden = true; return; }
    f.hidden = false;
    f.classList.toggle('pausada', !!ix.pausado);
    const n = (ix.novos || 0).toLocaleString('pt-BR');
    f.querySelector('.txt').textContent = ix.pausado
      ? 'Leitura das pastas pausada por até 30 min (' + n + ' imagens novas lidas até agora).'
      : 'Lendo suas pastas: ' + n + ' imagens novas até agora. O PC pode ficar um pouco mais lento até terminar.';
    const b = $('#btPausaLeitura');
    b.textContent = ix.pausado ? 'Continuar' : 'Pausar';
    b.onclick = async () => { b.disabled = true; try { await G.pausarLeitura(!ix.pausado); await atualizaEstado(); } finally { b.disabled = false; } };
  }
  function rodape() {
    const e = S.est || {};
    faixaLeitura();
    const fi = $('#fIdx');
    fi.textContent = e.indexando ? 'Indexando ' + nomePasta(e.indexando.raiz) + '… ' + (e.indexando.feitos || 0) : (e.total || 0) + (e.total === 1 ? ' imagem' : ' imagens');
    if (!e.indexando && e.total) fi.append(barraMarcadas(e));
    const m = e.marcador || {}, fm = $('#fMarc');
    const btn = (t, fn) => el('button', { text: t, onclick: fn });
    let txt = '', b = null;
    const lim = m.limite ? m.hoje + '/' + m.limite + ' hoje' : m.hoje + ' hoje';
    switch (m.motivo) {
      case 'marcando':
        if (!m.fila && m.refazer) txt = 'Padronizando com ' + (m.provedor || 'o Ollama') + ' · faltam ' + m.refazer;
        else txt = 'Marcando' + (m.provedor ? ' com ' + m.provedor : '') + ' · faltam ' + m.fila + (m.local ? '' : ' · ' + lim);
        if (m.leve && m.leve.usando && m.local) txt += ' · sem o Ollama enquanto você usa o PC';
        b = btn('Pausar', () => G.marcador(false).then(atualizaEstado)); break;
      case 'sem-ia': txt = 'Nenhuma IA para marcar as imagens ainda '; b = btn('Configurar', modalIa); break;
      case 'teto': txt = 'Teto de hoje atingido (' + lim + '); continuo amanhã'; break;
      case 'pausa': txt = 'Cota grátis do dia acabou' + (m.pausaAte ? ', volto às ' + new Date(m.pausaAte).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '') + ' · faltam ' + m.fila; break;
      case 'nuvem': txt = 'IA local desligada: marcando pela nuvem' + (m.fila ? ' · faltam ' + m.fila : ''); break;
      case 'desligado': txt = 'Marcação automática pausada' + (m.fila ? ' · faltam ' + m.fila : ''); b = btn('Continuar', () => G.marcador(true).then(atualizaEstado)); break;
      case 'em-dia': txt = e.total ? 'Todas as imagens marcadas ✓' + (m.refazer ? ' · ' + m.refazer + ' para padronizar quando a IA local abrir' : '') + (m.leve && m.leve.pendentes ? ' · ' + m.leve.pendentes + ' descrições/fotos pro Ollama quando o PC ficar parado' : '') : ''; break;
      default: txt = m.fila ? 'Na fila da IA: ' + m.fila + ' · ' + lim : '';
    }
    const ol = m.ollama || {};
    if (m.comparando) { txt = 'Comparando modelos… ' + m.comparando.feito + '/' + m.comparando.total; b = null; }
    else if (ol.ligado && ol.online && ol.emJogo) txt += ' · Ollama em pausa (jogo)';
    const pg = m.pago || {};
    if (pg.rodando) txt = 'OpenRouter pago: ' + pg.feitos + ' marcadas · US$ ' + pg.gasto.toFixed(2).replace('.', ',') + ' de ' + pg.limite.toFixed(2).replace('.', ',') + ' · ' + pg.paralelos + ' por vez' + (txt ? ' · ' + txt : '');
    const aj = m.ajudantes;
    if (aj) { const pa = []; if (aj.gemini.ligado && aj.gemini.hoje) pa.push('Gemini hoje: ' + aj.gemini.hoje); if (aj.nvidia.ligado && aj.nvidia.hoje) pa.push('NVIDIA hoje: ' + aj.nvidia.hoje); if (pa.length) txt += (txt ? ' · ' : '') + pa.join(' · '); }
    const wd = m.wd || {};
    if (wd.baixando) txt += ' · baixando WD Tagger ' + _mb(wd.baixando.feito) + (wd.baixando.total ? '/' + _mb(wd.baixando.total) : '');
    if (m.erro && m.motivo !== 'em-dia') fm.title = 'Último erro: ' + m.erro; else fm.removeAttribute('title');
    fm.replaceChildren(txt, b || '', btn('IA…', modalIa), btn('Extensões…', modalExtensoes));
    const fs = $('#fSent');
    if (e.sentido) fs.replaceChildren('Busca pelo sentido ligada' + (e.comVetor < e.marcadas ? ' (' + e.comVetor + '/' + e.marcadas + ')' : ''));
    else if (e.mlLigado) fs.replaceChildren('Carregando busca pelo sentido…');
    else fs.replaceChildren('Busca pelo sentido desligada ', btn('Ligar', () => G.ligarSentido().then(() => { toast('Ligando o Machine Learning Local (baixa ~120 MB na primeira vez).'); setTimeout(atualizaEstado, 1500); })));
    /* busca por imagem (CLIP): quanto da galeria já está preparado */
    const bi = e.buscaImg;
    if (bi && bi.ligado) {
      let t = '';
      if (bi.carregando) t = 'Busca por imagem: baixando o modelo' + (bi.pct ? ' ' + bi.pct + '%' : '') + '…';
      else if (bi.erro) t = 'Busca por imagem: o modelo não carregou';
      else if (bi.rodando && bi.feitos != null && bi.feitos < bi.total) t = 'Busca por imagem: preparando ' + fmtN(bi.feitos) + ' de ' + fmtN(bi.total);
      if (t) fs.append(' · ' + t);
      if (bi.erro) fs.title = bi.erro; else fs.removeAttribute('title');
    }
  }
  const fmtN = (n) => Number(n || 0).toLocaleString('pt-BR');

  /* janelinha para colar a chave grátis do Gemini */
  function pedeChave() {
    const fundo = el('div', { class: 'modalF' });
    const inp = el('input', { type: 'password', placeholder: 'Cole a chave aqui (AQ.… ou AIza…)', autocomplete: 'off', spellcheck: 'false' });
    const msg = el('div', { class: 'dica' });
    const salvar = async () => {
      salvarB.disabled = true; msg.textContent = 'Testando a chave…';
      const r = await G.chaveGemini(inp.value);
      salvarB.disabled = false;
      if (r && r.ok) { fundo.remove(); toast(r.msg); atualizaEstado(); } else msg.textContent = (r && r.msg) || 'Não deu certo.';
    };
    const salvarB = el('button', { class: 'pri', text: 'Salvar', onclick: salvar });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') salvar(); if (e.key === 'Escape') fundo.remove(); });
    fundo.append(el('div', { class: 'modal' },
      el('b', { text: 'Chave grátis do Gemini' }),
      el('div', { class: 'dica', text: 'A marcação usa só IA grátis: o Gemini grátis e os modelos grátis do OpenRouter (nunca o seu crédito). Com as duas chaves, quando a cota de uma acaba a outra continua. Crie a chave no Google AI Studio (é de graça, com a sua conta Google) e cole aqui. Isso não muda o provedor de IA principal do Du-Du.' }),
      el('button', { class: 'sm', text: 'Abrir o Google AI Studio ↗', onclick: () => G.pegarChaveGemini() }),
      inp, msg,
      el('div', { class: 'botoes', style: 'justify-content:flex-end' }, el('button', { text: 'Cancelar', onclick: () => fundo.remove() }), salvarB)));
    fundo.addEventListener('click', (e) => { if (e.target === fundo) fundo.remove(); });
    document.body.append(fundo);
    inp.focus();
  }

  /* abre uma imagem pelo id no visualizador (pedido da barra: "abre uma ref de…") */
  function abreId(id) {
    const k = S.itens.findIndex((i) => i.id === id);
    if (k >= 0) { S.sel.clear(); S.sel.add(id); marcaSel(); abreLb(k); }
  }

  /* ---------------- arraste: pilha de miniaturas com o número (como no Eagle) ---------------- */
  const _mini = new Map();
  async function preparaMinis(ids) {
    const falta = ids.slice(0, 3).filter((id) => !_mini.has(id));
    if (!falta.length || !G.miniDados) return;
    let r = {};
    try { r = await G.miniDados(falta); } catch (_) {}
    for (const [id, url] of Object.entries(r || {})) {
      const im = new Image(); im.src = url; _mini.set(id, im);
      if (_mini.size > 300) _mini.delete(_mini.keys().next().value);
    }
  }
  /* animação do arraste: o que está indo para outro programa fica "levantado" (menor e apagadinho) e pousa de volta
     quando o Windows avisa que soltou (galeria:arrasteFim); se o aviso não vier, pousa no próximo mexer do mouse aqui */
  let _voando = [], _voaT = 0;
  function pousar() {
    clearTimeout(_voaT); document.removeEventListener('mousemove', pousar, true);
    const els = _voando; _voando = [];
    els.forEach((el) => { el.classList.remove('voando'); el.classList.add('pousa'); setTimeout(() => el.classList.remove('pousa'), 380); });
  }
  function voar(els) {
    if (_voando.length) pousar();
    _voando = els; els.forEach((el) => { el.classList.remove('pousa'); el.classList.add('voando'); });
    _voaT = setTimeout(pousar, 8000);
    setTimeout(() => { if (_voando === els) document.addEventListener('mousemove', pousar, true); }, 300);
  }
  if (G && G.onArrasteFim) G.onArrasteFim(pousar);
  function fantasma(ids) {
    try {
      const ims = ids.slice(0, 3).map((id) => _mini.get(id)).filter((im) => im && im.complete && im.naturalWidth);
      if (!ims.length) return null;
      const T = 150, cv = document.createElement('canvas'); cv.width = cv.height = T;
      const x = cv.getContext('2d');
      const ang = ims.length === 1 ? [0] : ims.length === 2 ? [-6, 5] : [-9, 7, 0];
      for (let k = ims.length - 1; k >= 0; k--) {
        const im = ims[k], sc = 92 / Math.max(im.naturalWidth, im.naturalHeight);
        const w = im.naturalWidth * sc, h = im.naturalHeight * sc;
        x.save(); x.translate(T / 2 - 6, T / 2 + 8); x.rotate(ang[k] * Math.PI / 180);
        x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 10; x.shadowOffsetY = 3;
        x.fillStyle = '#fff'; x.fillRect(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6);
        x.shadowColor = 'transparent'; x.drawImage(im, -w / 2, -h / 2, w, h);
        x.restore();
      }
      if (ids.length > 1) {
        const cx = T - 28, cy = 26, txt = ids.length > 999 ? '999+' : String(ids.length);
        x.font = 'bold 14px "Segoe UI", system-ui, sans-serif';
        const rw = Math.max(15, x.measureText(txt).width / 2 + 9);
        x.beginPath(); x.roundRect(cx - rw, cy - 14, rw * 2, 28, 14);
        x.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() || '#3d82f6'; x.fill();
        x.lineWidth = 2.5; x.strokeStyle = '#fff'; x.stroke();
        x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, cx, cy + 1);
      }
      return cv.toDataURL('image/png');
    } catch (_) { return null; }
  }

  /* ---------------- favoritas e recentes ao marcar ---------------- */
  function recentes() { try { const r = JSON.parse(localStorage.getItem('galeria.tagRec') || '[]'); return Array.isArray(r) ? r : []; } catch (_) { return []; } }
  function lembraRecentes(ts) { const r = [...ts, ...recentes().filter((x) => !ts.includes(x))].slice(0, 10); try { localStorage.setItem('galeria.tagRec', JSON.stringify(r)); } catch (_) {} }
  function sugTags(jaTem, usa) {
    const tem = new Set((jaTem || []).map((t) => t.toLowerCase()));
    const fav = ((S.est && S.est.tagFav) || []).filter((t) => !tem.has(t.toLowerCase()));
    const rec = recentes().filter((t) => !tem.has(t.toLowerCase()) && !fav.includes(t)).slice(0, 8);
    if (!fav.length && !rec.length) return null;
    return el('div', { class: 'sugTags' },
      fav.length ? el('span', { class: 'r', text: '⭐ Favoritas' }) : null, fav.map((t) => el('button', { text: t, title: 'Adicionar', onclick: () => usa(t) })),
      rec.length ? el('span', { class: 'r', text: '🕘 Recentes' }) : null, rec.map((t) => el('button', { text: t, title: 'Adicionar', onclick: () => usa(t) })));
  }

  /* ---------------- Todas as tags (como no Eagle): juntar, renomear, apagar, grupos, favoritas ---------------- */
  async function gerTags() {
    const fundo = el('div', { class: 'modalF' });
    const caixa = el('div', { class: 'modal largo' });
    const SEL = new Set();
    let todas = [], grupos = [], gAtivo = null, q = '';
    const CORESG = ['#4d8dff', '#3fb950', '#f0883e', '#a371f7', '#e5484d', '#f2c94c', '#2bb6c4', '#ec6cb9', '#8b949e'];
    const fechar = () => { fundo.remove(); atualizaEstado().then(() => { tagsSb(); filtraSb(); marcaNav(); carregar(true); }); };
    async function recarrega() {
      todas = (await G.tagsTodas()) || [];
      await atualizaEstado();
      grupos = ((S.est && S.est.tagGrupos) || []).map((g) => ({ id: g.id, nome: g.nome, cor: g.cor, aberto: g.aberto, tags: g.tags.map((t) => t.nome) }));
      for (const t of [...SEL]) if (!todas.some((x) => x.nome === t)) SEL.delete(t);
      desenhaG();
    }
    const salvaGrupos = async () => { const r = await G.tagGrupos(grupos); if (resp(r)) await recarrega(); };
    const resultado = async (r) => { if (resp(r)) { SEL.clear(); await recarrega(); } };
    const corpo = el('div', { class: 'gerT' });
    function desenhaG() {
      const busca = el('input', { class: 'busca2', placeholder: 'Procurar tag…' });
      busca.value = q;
      busca.addEventListener('input', () => { q = busca.value; desenhaLista(); });
      const desf = (S.est && S.est.tagDesfazer) || '';
      const online = !!(S.est && S.est.eagleStatus && S.est.eagleStatus.online);
      const topo = el('div', { class: 'lin' }, busca,
        desf ? el('button', { class: 'sm', title: 'Desfazer: ' + desf, text: '↶ Desfazer', onclick: async () => resultado(await G.tagOp({ op: 'desfazer' })) }) : null,
        online ? el('button', { class: 'sm', title: 'Aplicar nas imagens do Eagle as tags renomeadas, juntadas e apagadas aqui', text: 'Levar pro Eagle', onclick: async () => { if (confirm('Mudar as tags das imagens do Eagle para ficarem iguais às daqui? (No Eagle não tem desfazer.)')) resp(await G.tagsNoEagle()); } }) : null,
        el('button', { class: 'sm', title: 'Escreva uma tag (ou selecione uma aqui) e a IA acha as imagens onde ela encaixa', text: '✨ Sugerir onde pôr', onclick: () => { const t = [...SEL][0] || ''; fechar(); modalSugTag(t); } }),
        el('button', { class: 'sm', text: 'Fechar', onclick: fechar }));
      const gbar = el('div', { class: 'gbar' },
        el('button', { class: gAtivo === null ? 'on' : '', onclick: () => { gAtivo = null; desenhaG(); } }, 'Todas (' + todas.length + ')'),
        el('button', { class: gAtivo === '__fav' ? 'on' : '', onclick: () => { gAtivo = '__fav'; desenhaG(); } }, '⭐ Favoritas'),
        ...grupos.map((g) => el('button', { class: gAtivo === g.id ? 'on' : '', onclick: () => { gAtivo = g.id; desenhaG(); } }, el('i', { style: 'background:' + g.cor }), g.nome + ' (' + g.tags.length + ')')),
        el('button', { title: 'Criar um grupo de tags (com as selecionadas, se houver)', onclick: () => novoGrupo() }, '+ Grupo'));
      const g = grupos.find((x) => x.id === gAtivo);
      let edG = null;
      if (g) {
        const nomeG = el('input', { maxlength: '40', style: 'width:180px' });
        nomeG.value = g.nome;
        nomeG.addEventListener('change', () => { g.nome = nomeG.value.trim() || g.nome; salvaGrupos(); });
        edG = el('div', { class: 'lin' }, el('span', { class: 'dica', text: 'Grupo:' }), nomeG,
          el('div', { class: 'cores9' }, CORESG.map((c) => el('button', { class: g.cor === c ? 'on' : '', style: 'background:' + c, title: 'Cor do grupo', onclick: () => { g.cor = c; salvaGrupos(); } }))),
          el('button', { class: 'sm', text: 'Apagar grupo', onclick: () => { if (!confirm('Apagar o grupo "' + g.nome + '"? As tags continuam.')) return; grupos = grupos.filter((x) => x !== g); gAtivo = null; salvaGrupos(); } }));
      }
      corpo.replaceChildren(el('div', { class: 'lin', style: 'justify-content:space-between' }, el('b', { text: 'Todas as tags' }), el('span', { class: 'dica', text: 'Juntar e renomear valem para toda a Galeria, inclusive para as tags que a IA ainda vai criar. Dá pra desfazer.' })),
        topo, gbar, edG, el('div', { class: 'lista' }), el('div', { class: 'acoes' }));
      desenhaLista();
    }
    function novoGrupo() {
      if (corpo.querySelector('.novoG')) return;
      const lin = el('div', { class: 'lin novoG' });
      const i = el('input', { placeholder: 'Nome do grupo (ex.: Enquadramento)', maxlength: '40', style: 'width:260px' });
      const cor = CORESG[grupos.length % CORESG.length];
      const ok = async () => { const n = i.value.trim(); if (!n) { i.focus(); return; } const id = 'g' + Date.now().toString(36); grupos.push({ id, nome: n, cor, tags: [...SEL], aberto: true }); gAtivo = id; SEL.clear(); await salvaGrupos(); };
      i.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') lin.remove(); });
      lin.append(i, el('button', { class: 'sm pri', text: 'Criar' + (SEL.size ? ' com ' + SEL.size + (SEL.size === 1 ? ' tag' : ' tags') : ''), onclick: ok }), el('button', { class: 'sm', text: 'Cancelar', onclick: () => lin.remove() }));
      corpo.insertBefore(lin, corpo.querySelector('.lista'));
      i.focus();
    }
    function desenhaLista() {
      const qq = _semAcento(q).trim();
      const g = grupos.find((x) => x.id === gAtivo);
      let l = todas;
      if (gAtivo === '__fav') l = l.filter((t) => t.fav);
      else if (g) { const gs = new Set(g.tags.map((t) => _semAcento(t))); l = l.filter((t) => gs.has(_semAcento(t.nome))); }
      if (qq) l = l.filter((t) => _semAcento(t.nome).includes(qq));
      const mostra = l.slice(0, 600);
      const lista = corpo.querySelector('.lista');
      lista.replaceChildren(...mostra.map((t) => {
        const ck = el('input', { type: 'checkbox' }); ck.checked = SEL.has(t.nome);
        return el('div', { class: 'row' + (SEL.has(t.nome) ? ' on' : ''), onclick: (e) => { if (e.target.closest('.st')) return; if (SEL.has(t.nome)) SEL.delete(t.nome); else SEL.add(t.nome); desenhaLista(); } },
          ck,
          el('button', { class: 'st' + (t.fav ? ' on' : ''), title: t.fav ? 'Tirar das favoritas' : 'Favorita: aparece primeiro ao marcar', text: '★', onclick: async () => { const f = todas.filter((x) => x.fav).map((x) => x.nome); const nf = t.fav ? f.filter((x) => x !== t.nome) : f.concat([t.nome]); await G.tagFav(nf); await recarrega(); } }),
          el('span', { text: t.nome }),
          el('span', { class: 'gd' }, (t.grupos || []).map((id) => { const gg = grupos.find((x) => x.id === id); return gg ? el('i', { title: gg.nome, style: 'background:' + gg.cor }) : null; })),
          el('em', { text: t.qtd }));
      }), ...(l.length > mostra.length ? [el('div', { class: 'dica', style: 'padding:8px 10px', text: 'Mostrando ' + mostra.length + ' de ' + l.length + '. Use a busca para achar as outras.' })] : []),
      ...(!l.length ? [el('div', { class: 'dica', style: 'padding:14px', text: gAtivo ? 'Nenhuma tag aqui ainda. Selecione tags em "Todas" e use "Pôr no grupo".' : 'Nenhuma tag.' })] : []));
      desenhaAcoes();
    }
    function desenhaAcoes() {
      const ac = corpo.querySelector('.acoes');
      const sel = [...SEL];
      if (!sel.length) { ac.replaceChildren(el('span', { class: 'dica', text: 'Selecione tags na lista para juntar, renomear, apagar ou pôr num grupo. A ⭐ deixa a tag nas favoritas.' })); return; }
      const alvo = el('input', { placeholder: sel.length === 1 ? 'Novo nome' : 'Juntar todas em…', list: 'dlTodas', maxlength: '60' });
      const dl = el('datalist', { id: 'dlTodas' }, todas.slice(0, 400).map((t) => el('option', { value: t.nome })));
      const aplicar = async () => {
        const v = alvo.value.trim(); if (!v) { alvo.focus(); return; }
        if (sel.length === 1) await resultado(await G.tagOp({ op: 'renomear', de: sel[0], para: v }));
        else await resultado(await G.tagOp({ op: 'juntar', origens: sel, destino: v }));
      };
      alvo.addEventListener('keydown', (e) => { if (e.key === 'Enter') aplicar(); });
      const g = grupos.find((x) => x.id === gAtivo);
      const selG = el('select', {}, el('option', { value: '', text: 'Pôr no grupo…' }), grupos.map((gg) => el('option', { value: gg.id, text: gg.nome })));
      selG.addEventListener('change', async () => { const gg = grupos.find((x) => x.id === selG.value); if (gg) { gg.tags = [...new Set(gg.tags.concat(sel))]; toast(sel.length + (sel.length === 1 ? ' tag' : ' tags') + ' no grupo "' + gg.nome + '".'); SEL.clear(); await salvaGrupos(); } });
      ac.replaceChildren(el('b', { text: sel.length + (sel.length === 1 ? ' tag' : ' tags') }), alvo, dl,
        el('button', { class: 'sm pri', text: sel.length === 1 ? 'Renomear' : 'Juntar', onclick: aplicar }),
        el('button', { class: 'sm', text: 'Apagar', onclick: async () => { if (confirm('Apagar ' + (sel.length === 1 ? '"' + sel[0] + '"' : sel.length + ' tags') + ' de todas as imagens? As imagens continuam, e dá pra desfazer.')) await resultado(await G.tagOp({ op: 'apagar', tags: sel })); } }),
        grupos.length ? selG : null,
        g ? el('button', { class: 'sm', text: 'Tirar do grupo', onclick: async () => { g.tags = g.tags.filter((t) => !SEL.has(t)); SEL.clear(); await salvaGrupos(); } }) : null,
        el('button', { class: 'sm', text: 'Filtrar a galeria', onclick: () => { S.filtro = { tags: sel }; if (sel.length > 1) S.filtro.tagsModo = 'qualquer'; S.vista = 'tudo'; S.texto = ''; $('#q').value = ''; fechar(); } }),
        el('button', { class: 'sm', text: 'Limpar seleção', onclick: () => { SEL.clear(); desenhaLista(); } }));
    }
    caixa.append(corpo);
    fundo.append(caixa);
    fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
    document.body.append(fundo);
    corpo.append(el('div', { class: 'dica', text: 'Carregando as tags…' }));
    await recarrega();
  }

  /* ---------------- board ---------------- */
  const noBoard = (id) => ((S.est && S.est.board) || []).includes(id);
  function pulsaBoard() { const nb = $('#navBoard'); nb.classList.remove('pulso'); void nb.offsetWidth; nb.classList.add('pulso'); }
  async function alternaBoard(ids) {
    const tirar = ids.every(noBoard);
    const r = await G.board(tirar ? 'tira' : 'poe', ids);
    if (!resp(r)) return;
    toast(tirar ? (ids.length === 1 ? 'Tirada do board.' : ids.length + ' tiradas do board.') : (r.novos === 1 ? '1 imagem' : r.novos + ' imagens') + ' no board (' + r.n + ' no total).');
    if (!tirar) pulsaBoard();
    await atualizaEstado();
    if (S.vista === 'board') carregar(true); else { _pnlId = null; painel(); }
  }
  async function mandaPureRef() {
    const ids = S.itens.map((i) => i.id);
    let r = await G.pureref(ids);
    if (r && r.precisaExe) {
      if (!confirm(r.msg + '\n\nEscolher o PureRef.exe agora?')) return;
      const e = await G.escolherPureRef();
      if (!resp(e)) return;
      r = await G.pureref(ids);
    }
    resp(r);
  }

  /* janela do Ollama: modelo, opções e "Comparar modelos" */
  /* ---------------- extensões do navegador (vêm no instalador) ---------------- */
  async function modalExtensoes() {
    const fundo = el('div', { class: 'modalF' });
    const caixa = el('div', { class: 'modal largo extM' });
    const fechar = () => fundo.remove();
    async function monta(lista) {
      if (!lista) { const r = await G.extensoes({ acao: 'lista' }); lista = (r && r.lista) || []; }
      caixa.replaceChildren(
        el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px' }, el('b', { text: 'Extensões do navegador' }), el('button', { class: 'sm', text: 'Fechar', onclick: fechar })),
        el('div', { class: 'dica', text: 'Funcionam no Chrome, Vivaldi, Edge, Brave e Opera. Instala uma vez; quando o Du-Du atualizar, elas se atualizam sozinhas (o navegador pega na próxima vez que abrir).' }),
        el('ol', { class: 'passos' },
          el('li', {}, 'No navegador, abra a página de extensões: ', ...['chrome', 'vivaldi', 'edge'].map((n) => el('button', { class: 'sm', title: 'Copiar o endereço e colar na barra do navegador', text: n + '://extensions', onclick: async () => { await G.extensoes({ acao: 'copiarTexto', texto: n + '://extensions' }); toast('Copiado: cole na barra de endereço do navegador.'); } }))),
          el('li', { text: 'Ligue o "Modo do desenvolvedor" (canto de cima).' }),
          el('li', { text: 'Clique em "Carregar sem compactação" (ou "Carregar expandida") e escolha a pasta da extensão: use "Copiar caminho" abaixo e cole na janela, ou "Abrir a pasta".' })),
        ...lista.map((x) => el('div', { class: 'iaBox' },
          el('b', { text: x.nome + (x.versao ? ' · v' + x.versao : '') }),
          el('div', { class: 'dica', text: x.desc }),
          x.copiada ? el('div', { class: 'dica', text: 'Pasta: ' + x.caminho }) : null,
          el('div', { class: 'botoes' },
            el('button', { class: 'pri', text: 'Copiar caminho', onclick: async () => { const r = await G.extensoes({ acao: 'copiar', id: x.id }); if (resp(r)) { toast('Caminho copiado: cole na janela "Carregar sem compactação".'); monta(r.lista); } } }),
            el('button', { text: 'Abrir a pasta', onclick: async () => { const r = await G.extensoes({ acao: 'abrir', id: x.id }); if (resp(r)) monta(r.lista); } })))),
        el('div', { class: 'dica', text: 'A extensão de arrastar pede para parear com o Du-Du na primeira vez: é só aceitar a janelinha que aparece aqui.' }));
    }
    fundo.append(caixa);
    fundo.addEventListener('mousedown', (e) => { if (e.target === fundo) fechar(); });
    document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { fechar(); document.removeEventListener('keydown', esc); } });
    document.body.append(fundo);
    await monta();
  }

  /* ---------- "Quero desenhar…": a pessoa diz o que vai desenhar e as refs de cada parte vão direto pro Board ---------- */
  function modalDesenhar(texto) {
    const fundo = el('div', { class: 'modalF' });
    const caixa = el('div', { class: 'modal largo desM', style: 'width:min(680px,calc(100vw - 40px))' });
    const fechar = () => { fundo.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') fechar(); };
    const ta = el('textarea', { placeholder: 'Ex.: um samurai correndo na chuva', 'aria-label': 'O que você quer desenhar', maxlength: '300' });
    const qtd = el('select', { 'aria-label': 'Refs por parte' }, ...[4, 6, 10, 15].map((n) => el('option', { value: String(n), text: String(n), selected: n === 6 ? '' : null })));
    const limpar = el('input', { type: 'checkbox', id: 'desLimpa' });
    const btB = el('button', { class: 'pri', text: 'Juntar refs no Board' });
    const status = el('div', { class: 'dica', text: 'O Du-Du separa o pedido nas partes que você vai precisar (a cena inteira, pose, roupa, ambiente…) e põe as melhores refs de cada uma no Board. Tudo no seu PC.' });
    const res = el('div', { class: 'partes' });
    const exemplos = ['uma garota lendo debaixo de uma árvore', 'mãos segurando uma espada', 'um dragão voando sobre uma cidade'];
    const ex = el('div', { class: 'ex' }, ...exemplos.map((e) => el('button', { class: 'sm', text: e, onclick: () => { ta.value = e; ta.focus(); } })));
    async function vai() {
      const t = ta.value.trim();
      if (!t) { ta.focus(); toast('Escreva o que você quer desenhar.', true); return; }
      btB.disabled = true; res.replaceChildren();
      status.textContent = 'Separando o pedido e procurando refs… (na primeira vez pode demorar um pouco: o Du-Du prepara os modelos)';
      let r;
      try { r = await G.queroDesenhar({ texto: t, porParte: +qtd.value, limparBoard: limpar.checked }); } finally { btB.disabled = false; }
      if (!r || r.ok === false) { status.textContent = (r && r.msg) || 'Não deu certo.'; return; }
      status.textContent = '✓ ' + r.msg + (r.semImagem ? ' ' + r.semImagem : '');
      res.replaceChildren(...r.partes.filter((p) => p.ids.length).map((p) => el('div', { class: 'parte' },
        el('b', { text: p.nome }), el('small', { text: p.busca }),
        el('div', { class: 'tiras' }, ...p.ids.map((id) => el('img', { src: MINI(id), loading: 'lazy', alt: '' }))))),
        el('div', { class: 'botoes' },
          el('button', { class: 'pri', text: 'Ver o Board', onclick: () => { fechar(); vista('board'); } }),
          el('button', { text: 'Pedir outra coisa', onclick: () => { ta.select(); ta.focus(); } })));
      await atualizaEstado(); marcaNav();
      if (S.vista === 'board') carregar(true);
    }
    btB.onclick = vai;
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); vai(); } });
    caixa.append(
      el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px' }, el('b', { text: '🎨 O que você quer desenhar?' }), el('button', { class: 'sm', text: 'Fechar', onclick: fechar })),
      ta, ex,
      el('div', { class: 'opc' }, el('label', {}, 'Refs por parte ', qtd), el('label', { for: 'desLimpa', style: 'display:flex;gap:6px;align-items:center' }, limpar, 'Esvaziar o Board antes'), el('span', { style: 'flex:1' }), btB),
      status, res);
    fundo.append(caixa);
    fundo.addEventListener('mousedown', (e) => { if (e.target === fundo) fechar(); });
    document.addEventListener('keydown', esc);
    document.body.append(fundo);
    if (texto) { ta.value = texto; vai(); } else ta.focus();
  }

  /* ---------- sugerir tag: escreve uma tag, a IA (no PC) acha onde encaixa, a pessoa confere e aplica ---------- */
  function modalSugTag(tagInicial) {
    const fundo = el('div', { class: 'modalF' });
    const caixa = el('div', { class: 'modal largo sugT' });
    let mudou = false;
    const fechar = () => { fundo.remove(); document.removeEventListener('keydown', esc); if (mudou) atualizaEstado().then(() => { tagsSb(); filtraSb(); carregar(true); }); };
    const esc = (e) => { if (e.key === 'Escape') fechar(); };
    const inTag = el('input', { placeholder: 'Tag (ex.: estudo de mãos)', 'aria-label': 'Tag', maxlength: '60' });
    const inEn = el('input', { class: 'en', placeholder: 'Em inglês, para olhar as imagens (ex.: hand study)', 'aria-label': 'A tag em inglês', maxlength: '80' });
    const btP = el('button', { class: 'pri', text: 'Procurar' });
    const status = el('div', { class: 'dica', text: 'Tudo roda no seu PC, sem gastar nada. O Du-Du procura pelo que já está escrito nas imagens, pelo sentido e olhando a própria imagem (esse último só entende inglês: o campo do lado é preenchido sozinho quando dá).' });
    const area = el('div');
    let enMexido = false, tT = null;
    inEn.addEventListener('input', () => { enMexido = !!inEn.value.trim(); });
    inTag.addEventListener('input', () => {
      clearTimeout(tT);
      tT = setTimeout(async () => { if (!enMexido) { try { inEn.value = (await G.traduzTag(inTag.value)) || ''; } catch (_) {} } }, 250);
    });
    const enter = (e) => { if (e.key === 'Enter') { e.preventDefault(); procura(); } };
    inTag.addEventListener('keydown', enter); inEn.addEventListener('keydown', enter);
    btP.onclick = () => procura();
    let ult = null;
    async function procura() {
      const tag = inTag.value.trim();
      if (!tag) { inTag.focus(); toast('Escreva a tag primeiro.', true); return; }
      btP.disabled = true;
      status.textContent = 'Procurando… (na primeira vez o Du-Du baixa a parte do modelo que lê texto, uns 60 MB)';
      area.replaceChildren();
      let r;
      try { r = await G.sugerirTag({ tag, en: inEn.value, lim: 300 }); } finally { btP.disabled = false; }
      if (!r || r.ok === false) { status.textContent = (r && r.msg) || 'Não deu certo.'; return; }
      ult = r;
      mostra(r);
    }
    function mostra(r) {
      const avisos = [];
      if (r.ja) avisos.push(fmtN(r.ja) + (r.ja === 1 ? ' imagem já tem' : ' imagens já têm') + ' essa tag (ficaram de fora).');
      if (!r.sentido) avisos.push('A busca pelo sentido está desligada: liguei só as outras pistas.');
      if (!r.imagem) avisos.push(r.clipMsg || 'Não deu para olhar as imagens desta vez.');
      else if (r.feitasImg) avisos.push('Olhei ' + fmtN(r.feitasImg) + ' imagens pelo CLIP (as que a busca por imagem já preparou).');
      status.textContent = r.total
        ? (r.total > r.itens.length ? 'Achei ' + fmtN(r.total) + ' possíveis; mostrando as ' + r.itens.length + ' mais prováveis. ' : 'Achei ' + r.itens.length + ' possíveis. ') + 'As que vieram marcadas são as mais certeiras: desmarque as que não servem. ' + avisos.join(' ')
        : 'Não achei nenhuma imagem para "' + r.tag + '". ' + avisos.join(' ');
      if (!r.itens.length) { area.replaceChildren(); return; }
      const sel = new Set(r.itens.filter((x) => x.marcar).map((x) => x.id));
      const cont = el('span', { class: 'cont' });
      const btA = el('button', { class: 'pri' });
      const conta = () => { cont.textContent = sel.size + ' de ' + r.itens.length + ' marcadas'; btA.textContent = 'Pôr "' + r.tag + '" em ' + sel.size; btA.disabled = !sel.size; };
      const NOMES = { texto: 'Texto', sentido: 'Sentido', imagem: 'Imagem' };
      const DIC = { texto: 'Já está escrito no nome, nas tags ou na descrição', sentido: 'Parecida pelo sentido da descrição', imagem: 'Parecida olhando a própria imagem' };
      const cards = r.itens.map((x) => {
        const b = el('button', { class: 'gi' + (sel.has(x.id) ? ' on' : ''), title: (x.nome || '') + (x.por.length ? ' · ' + x.por.map((p) => DIC[p]).join('; ') : ''), 'aria-pressed': String(sel.has(x.id)) },
          el('img', { src: MINI(x.id), loading: 'lazy', alt: '' }),
          el('span', { class: 'ck', text: '✓' }),
          el('span', { class: 'por' }, ...x.por.map((p) => el('i', { text: NOMES[p] }))));
        b.onclick = () => { if (sel.has(x.id)) sel.delete(x.id); else sel.add(x.id); const on = sel.has(x.id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); conta(); };
        b._id = x.id;
        return b;
      });
      const refaz = () => { for (const b of cards) { const on = sel.has(b._id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } conta(); };
      btA.onclick = async () => {
        const ids = [...sel];
        btA.disabled = true;
        const res = await G.aplicarTag({ tag: r.tag, ids });
        if (!resp(res)) { btA.disabled = false; return; }
        mudou = true;
        const desf = el('button', { text: '↶ Desfazer' });
        desf.onclick = async () => { desf.disabled = true; const d = await G.aplicarTag({ tag: r.tag, ids, tirar: true }); if (resp(d)) { pronto.replaceChildren(el('span', { text: 'Desfeito: ' + d.msg })); } };
        const pronto = el('div', { class: 'pronto' }, el('b', { text: '✓ ' + res.msg }), desf, el('button', { class: 'pri', text: 'Fechar', onclick: fechar }));
        area.replaceChildren(pronto);
        status.textContent = 'Dá para procurar outra tag aqui mesmo.';
      };
      area.replaceChildren(
        el('div', { class: 'barra' },
          el('button', { class: 'sm', text: 'Marcar todas', onclick: () => { r.itens.forEach((x) => sel.add(x.id)); refaz(); } }),
          el('button', { class: 'sm', text: 'Desmarcar todas', onclick: () => { sel.clear(); refaz(); } }),
          el('button', { class: 'sm', title: 'Volta a marcar só as mais certeiras', text: 'Só as certeiras', onclick: () => { sel.clear(); r.itens.forEach((x) => { if (x.marcar) sel.add(x.id); }); refaz(); } }),
          cont, btA),
        el('div', { class: 'grade' }, ...cards));
      conta();
    }
    caixa.append(
      el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px' }, el('b', { text: '✨ Sugerir onde pôr uma tag' }), el('button', { class: 'sm', text: 'Fechar', onclick: fechar })),
      el('div', { class: 'lin' }, inTag, inEn, btP),
      status, area);
    fundo.append(caixa);
    fundo.addEventListener('mousedown', (e) => { if (e.target === fundo) fechar(); });
    document.addEventListener('keydown', esc);
    document.body.append(fundo);
    if (tagInicial) { inTag.value = tagInicial; G.traduzTag(tagInicial).then((t) => { if (!enMexido) inEn.value = t || ''; }).catch(() => {}); }
    inTag.focus();
  }

  function modalIa() {
    const fundo = el('div', { class: 'modalF' });
    const caixa = el('div', { class: 'modal largo' });
    const corpo = el('div', { class: 'iaCorpo' });
    const fechar = () => { clearInterval(poll); fundo.remove(); };
    let poll = null;
    const chk = (txt, on, fn) => { const c = el('input', { type: 'checkbox' }); c.checked = !!on; c.onchange = () => fn(c.checked); return el('label', { class: 'iaChk' }, c, el('span', { text: txt })); };
    const monta = () => {
      const ol = ((S.est || {}).marcador || {}).ollama || {};
      const m = (S.est || {}).marcador || {};
      const linhas = [];
      if ((S.est || {}).total) linhas.push(barraMarcadas(S.est, true));
      const wd = m.wd;
      if (wd) {
        if (wd.baixando) {
          const b = wd.baixando, pct = b.total ? Math.round(b.feito / b.total * 100) : null;
          linhas.push(el('div', { class: 'iaInst' }, el('div', { text: 'Baixando o WD Tagger… ' + _mb(b.feito) + (b.total ? ' de ' + _mb(b.total) : '') }),
            el('div', { class: 'barra' }, el('i', { style: 'width:' + (pct == null ? 100 : pct) + '%' + (pct == null ? ';opacity:.45;animation:iaPulso 1.4s ease-in-out infinite' : '') })),
            el('div', { class: 'dica', text: 'Pode fechar esta janela: o download continua e as tags começam sozinhas no fim.' })));
          vigiaWd();
        } else if (!wd.instalado) {
          linhas.push(el('div', { class: 'iaBox' },
            el('b', { text: 'WD Tagger: tags precisas para ilustração e anime' }),
            el('div', { class: 'dica', text: 'Um modelo feito só para marcar desenhos: personagem, obra, roupa, cabelo, pose e enquadramento, escolhidos de uma lista fixa (quase não inventa nada). Roda na sua placa de vídeo, bem mais rápido que o Ollama. O Ollama continua escrevendo a descrição, e foto ou 3D realista seguem com ele.' }),
            wd.erro ? el('div', { class: 'dica er', text: 'Não deu certo da última vez: ' + wd.erro }) : '',
            el('div', { class: 'botoes' }, el('button', { class: 'pri', text: 'Instalar WD Tagger (~470 MB)', onclick: instalaWd }))));
        } else {
          linhas.push(chk('Usar o WD Tagger para as tags' + (wd.placa === 'dml' ? ' (na placa de vídeo)' : wd.placa === 'cpu' ? ' (no processador)' : '') + '; o Ollama só escreve a descrição. Pausa sozinho durante jogos.', wd.ligado, (v) => G.wdOpcoes({ ligado: v }).then(atualizaEstado).then(monta)));
        }
      }
      linhas.push(chk('Modo leve: enquanto eu uso o PC, o Ollama não roda (o WD continua marcando; as descrições e as fotos ficam para quando o PC estiver parado há 1 minuto)' + (m.leve && m.leve.pendentes ? ' · ' + m.leve.pendentes + ' pendentes' : ''), !m.leve || m.leve.ligado !== false, (v) => G.leveOpcoes({ ligado: v }).then(atualizaEstado).then(monta)));
      const pg = m.pago;
      if (pg) {
        const fmt = (v) => 'US$ ' + (+v || 0).toFixed(2).replace('.', ',');
        const inLim = el('input', { type: 'number', min: '0.05', max: '50', step: '0.5', value: String(pg.limitePadrao || 3), style: 'width:80px' });
        const inMod = el('input', { value: pg.modeloPadrao || '', style: 'width:260px', spellcheck: 'false' });
        const linhaSt = pg.rodando
          ? el('div', {}, el('b', { text: pg.feitos + ' marcadas' }), ' · ' + fmt(pg.gasto) + ' de ' + fmt(pg.limite) + ' · ' + pg.paralelos + ' por vez' + (pg.feitos ? ' · ~' + fmt(pg.gasto / pg.feitos * 1000) + ' a cada mil' : '') + (pg.recusadas ? ' · ' + pg.recusadas + ' bloqueadas pelo fornecedor (o WD marca)' : '') + (pg.falhas ? ' · ' + pg.falhas + ' com erro (o WD marca)' : ''),
            pg.erro ? el('div', { class: 'dica', text: 'Erros: ' + pg.erroN + ' (tenta de novo até 5 vezes) · último: ' + pg.erro }) : null)
          : pg.ultimo ? el('div', { class: 'dica', text: 'Último lote: ' + pg.ultimo.feitos + ' imagens por ' + fmt(pg.ultimo.gasto) + (pg.ultimo.feitos ? ' (~' + fmt(pg.ultimo.gasto / pg.ultimo.feitos * 1000) + ' a cada mil)' : '') + ' · ' + (pg.ultimo.msg || '') + (pg.ultimo.erro ? ' · último erro: ' + pg.ultimo.erro : '') }) : null;
        linhas.push(el('div', { class: 'iaBox' },
          el('b', { text: 'Marcar com um modelo pago do OpenRouter' }),
          el('div', { class: 'dica', text: 'Marca as imagens sem tags com um modelo da nuvem (padrão: Gemini 2.5 Flash-Lite, bem mais preciso que o Ollama), várias ao mesmo tempo, e para sozinho no teto de gasto. Não pesa no PC. O WD continua junto, pelas mais novas.' + (pg.gastoTotal ? ' Gasto total até hoje: ' + fmt(pg.gastoTotal) + '.' : '') }),
          !pg.temChave ? (() => {
            const inO = el('input', { type: 'password', placeholder: 'sk-or-…', style: 'width:300px', spellcheck: 'false', autocomplete: 'off' });
            return el('div', {},
              el('div', { class: 'dica er', text: 'Falta a chave do OpenRouter (crie em openrouter.ai → Keys e coloque crédito).' }),
              el('div', { class: 'lin', style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, 'Chave do OpenRouter:', inO,
                el('button', { class: 'sm', text: 'Guardar', onclick: async () => { const r = await G.ajudantes({ acao: 'chaveOpenrouter', chave: inO.value }); if (resp(r)) { inO.value = ''; await atualizaEstado(); monta(); } } })));
          })() : null,
          el('div', { class: 'lin', style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, 'Teto: US$', inLim, 'Modelo:', inMod),
          linhaSt,
          pg.rodando && pg.msg ? el('div', { class: 'dica', text: pg.msg }) : null,
          el('div', { class: 'botoes' }, pg.rodando
            ? el('button', { text: 'Parar', onclick: async () => { await G.lotePago({ acao: 'parar' }); await atualizaEstado(); monta(); } })
            : el('button', { class: 'pri', text: 'Começar (até ' + fmt(+inLim.value) + ')', onclick: async (ev) => {
              const lim = +inLim.value;
              if (!confirm('Marcar as imagens sem tags com ' + inMod.value + ', gastando no máximo US$ ' + lim.toFixed(2) + ' do seu crédito no OpenRouter?')) return;
              ev.target.disabled = true;
              const r = await G.lotePago({ acao: 'iniciar', limite: lim, modelo: inMod.value });
              resp(r); await atualizaEstado(); monta(); vigiaPago();
            } }))));
        inLim.addEventListener('input', () => { const b = caixa.querySelector('.iaBox .botoes .pri'); if (b && /^Começar/.test(b.textContent)) b.textContent = 'Começar (até ' + fmt(+inLim.value) + ')'; });
        if (pg.rodando) vigiaPago();
      }
      const aj = m.ajudantes;
      if (aj) {
        const hora = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const MOT = { cota: 'cota de hoje acabou', minuto: 'limite por minuto, já volta', 'em-dia': 'nada para marcar agora', chave: 'chave recusada', 'sem-chave': 'falta a chave', jogo: 'em pausa durante o jogo', erro: 'erro, tentando de novo', 'sem-modelo': 'nenhum modelo de visão disponível' };
        const situ = (a) => {
          if (!a.ligado) return 'Desligado.';
          const partes = [a.hoje + ' imagens hoje'];
          if (a.motivo && MOT[a.motivo]) partes.push(MOT[a.motivo] + (a.pausaAte ? ' (volto às ' + hora(a.pausaAte) + ')' : ''));
          else if (a.rodando) partes.push('trabalhando');
          return partes.join(' · ');
        };
        const g = aj.gemini, nv = aj.nvidia;
        const inChave = el('input', { type: 'password', placeholder: nv.temChave ? 'chave guardada (cole outra para trocar)' : 'nvapi-…', style: 'width:300px', spellcheck: 'false', autocomplete: 'off' });
        linhas.push(el('div', { class: 'iaBox' },
          el('b', { text: 'Ajudantes grátis da nuvem' }),
          el('div', { class: 'dica', text: 'Com um deles ligado, a IA local (WD Tagger e Ollama) fica desligada e sai da placa de vídeo: o PC não pesa. Marcam primeiro as imagens sem marcação, depois as fotos que o WD marcou mal e as descrições que ficaram para o Ollama. As imagens (512 px) vão para o Google / a NVIDIA.' }),
          chk('Usar a cota grátis do Gemini todo dia (só os modelos Flash-Lite, ' + g.porPedido + ' imagens por pedido; deixo um pouco da cota para a conversa)', g.ligado, async (v) => { resp(await G.ajudantes({ acao: 'ligar', qual: 'gemini', on: v })); await atualizaEstado(); monta(); }),
          !g.temChave ? (() => {
            const inG = el('input', { type: 'password', placeholder: 'AQ.… ou AIza…', style: 'width:300px', spellcheck: 'false', autocomplete: 'off' });
            return el('div', { class: 'lin', style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, 'Chave do Gemini:', inG,
              el('button', { class: 'sm', text: 'Guardar', onclick: async () => { const r = await G.ajudantes({ acao: 'chaveGemini', chave: inG.value }); if (resp(r)) { inG.value = ''; await atualizaEstado(); monta(); } } }));
          })() : '',
          el('div', { class: 'dica', text: !g.temChave ? 'Falta a chave do Gemini: crie grátis em aistudio.google.com ("Get API key") e cole aqui.' : situ(g) + (g.ligado && g.restamImagens != null ? ' · ainda cabem ~' + g.restamImagens + ' hoje' : '') + (g.erro && g.ligado ? ' · último erro: ' + g.erro : '') }),
          chk('Usar a NVIDIA (build.nvidia.com): sem cota por dia, até ~30 imagens por minuto' + (nv.modelo ? ' · ' + nv.modelo : ''), nv.ligado, async (v) => { resp(await G.ajudantes({ acao: 'ligar', qual: 'nvidia', on: v })); await atualizaEstado(); monta(); }),
          el('div', { class: 'lin', style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, 'Chave da NVIDIA:', inChave,
            el('button', { class: 'sm', text: 'Guardar', onclick: async () => { const r = await G.ajudantes({ acao: 'chaveNvidia', chave: inChave.value }); if (resp(r)) { inChave.value = ''; await atualizaEstado(); monta(); } } })),
          el('div', { class: 'dica', text: (nv.temChave ? situ(nv) + (nv.erro && nv.ligado ? ' · último erro: ' + nv.erro : '') : 'Crie a chave grátis em build.nvidia.com (entre com a conta NVIDIA → "Get API Key").') + ' Os termos da NVIDIA dizem que o acesso grátis é para desenvolvimento e testes.' })));
        if (g.rodando || nv.rodando) vigiaAj();
      }
      const inst = ol.instalacao;
      const instalando = inst && !['pronto', 'erro'].includes(inst.etapa);
      if (instalando) {
        linhas.push(el('div', { class: 'iaInst' }, el('div', { text: inst.msg }), el('div', { class: 'barra' }, el('i', { style: 'width:' + (inst.pct == null ? 100 : inst.pct) + '%' + (inst.pct == null ? ';opacity:.45;animation:iaPulso 1.4s ease-in-out infinite' : '') })),
          el('div', { class: 'dica', text: 'Pode fechar esta janela: a instalação continua e a marcação começa sozinha no fim.' })));
        vigiaInst();
      } else {
        if (inst && inst.etapa === 'erro') linhas.push(el('div', { class: 'dica er', text: 'Não deu certo: ' + inst.msg }));
        if (inst && inst.etapa === 'pronto' && ol.online) linhas.push(el('div', { class: 'dica ok', text: '✓ ' + inst.msg }));
        if (!ol.online && !ol.instalado) {
          linhas.push(el('div', { class: 'iaBox' },
            el('b', { text: 'Marcar as imagens no seu PC, de graça' }),
            el('div', { class: 'dica', text: 'O Ollama roda a IA na sua placa de vídeo: sem chave, sem limite por dia e sem as imagens saírem do PC. O botão instala o Ollama e baixa o modelo básico (gemma3:4b, uns 3,3 GB).' }),
            el('div', { class: 'dica', id: 'iaPlaca', text: 'Conferindo a placa de vídeo…' }),
            el('div', { class: 'botoes' },
              el('button', { class: 'pri', text: 'Instalar Ollama + modelo', onclick: instala }),
              el('button', { class: 'sm', text: 'Instalar manualmente ↗', onclick: () => G.ollamaSite() }))));
          G.ollamaPlaca().then((pl) => { const d = caixa.querySelector('#iaPlaca'); if (!d) return; d.textContent = !pl ? 'Não achei placa NVIDIA: o Ollama roda no processador, bem mais devagar (ainda funciona).' : pl.gb && pl.gb < 4 ? 'Placa: ' + pl.nome + ' (' + pl.gb + ' GB). Pouca memória para o modelo: vai funcionar, mas devagar.' : 'Placa: ' + pl.nome + (pl.gb ? ' (' + pl.gb + ' GB)' : '') + ' ✓'; }).catch(() => {});
        } else if (!ol.online) {
          linhas.push(el('div', { class: 'iaBox' }, el('div', { class: 'dica', text: 'O Ollama está instalado, mas fechado. Enquanto isso, a marcação usa o Gemini e o OpenRouter grátis (se houver chave).' }),
            el('div', { class: 'botoes' }, el('button', { class: 'pri', text: 'Abrir o Ollama', onclick: () => G.ollamaAbrir().then((q) => { if (resp(q, 'Abrindo o Ollama… a Galeria percebe em alguns segundos.')) setTimeout(() => atualizaEstado().then(monta), 7000); }) }))));
        } else if (!ol.modelos.length) {
          linhas.push(el('div', { class: 'iaBox' }, el('div', { class: 'dica', text: 'O Ollama está aberto, mas não tem nenhum modelo que entende imagem.' }),
            el('div', { class: 'botoes' }, el('button', { class: 'pri', text: 'Baixar o modelo básico (gemma3:4b, 3,3 GB)', onclick: instala }))));
        }
      }
      if (!ol.online || !ol.modelos.length) {
        if (!(m.gemini || m.openrouter)) linhas.push(el('div', { class: 'dica', text: 'Outra opção, sem instalar nada: a chave grátis do Gemini (só precisa de uma conta Google).' }), el('button', { class: 'sm', text: 'Colocar chave do Gemini', onclick: () => { fechar(); pedeChave(); } }));
      } else {
        const sel = el('select', { onchange: () => G.ollamaModelo(sel.value).then((r) => { if (r && r.ok) toast('Modelo: ' + r.modelo); else resp(r); atualizaEstado(); }) },
          ...ol.modelos.map((x) => el('option', { value: x.nome, text: x.nome + (x.gb ? ' · ' + x.gb + ' GB' : '') })));
        sel.value = ol.modelo;
        linhas.push(el('label', { class: 'iaLinha' }, el('span', { text: 'Modelo' }), sel));
      }
      linhas.push(chk('Usar o Ollama (no seu PC, sem limite por dia; pausa sozinho durante jogos)', ol.ligado, (v) => G.ollamaOpcoes({ ligado: v }).then(atualizaEstado)));
      linhas.push(chk((m.wd && m.wd.instalado && m.wd.ligado ? 'Refazer as tags das imagens já marcadas com o WD Tagger (a descrição continua)' : 'Refazer com o Ollama as imagens que a nuvem marcou, para ficar tudo no mesmo padrão') + (m.refazer ? ' (' + m.refazer + ')' : ''), ol.refazer, (v) => G.ollamaOpcoes({ refazer: v }).then(atualizaEstado)));
      const cmp = el('button', { class: 'pri', text: 'Comparar modelos', disabled: !ol.online || !ol.modelos.length || !!m.comparando, onclick: comparar });
      linhas.push(el('div', { class: 'botoes' }, cmp, el('span', { class: 'dica', style: 'align-self:center', text: 'Marca as mesmas 8 imagens com cada modelo e mostra o tempo e as tags lado a lado.' })));
      corpo.replaceChildren(...linhas);
    };
    const res = el('div', { class: 'iaRes' });
    let vInst = null;
    function vigiaInst() {
      if (vInst) return;
      vInst = setInterval(async () => {
        if (!fundo.isConnected) { clearInterval(vInst); vInst = null; return; }
        await atualizaEstado();
        const i = (((S.est || {}).marcador || {}).ollama || {}).instalacao;
        monta();
        if (!i || ['pronto', 'erro'].includes(i.etapa)) { clearInterval(vInst); vInst = null; }
      }, 1000);
    }
    let vPg = null;
    function vigiaPago() {
      if (vPg) return;
      vPg = setInterval(async () => {
        if (!fundo.isConnected) { clearInterval(vPg); vPg = null; return; }
        if (document.activeElement && caixa.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;   // não atrapalha quem digita
        await atualizaEstado(); monta();
        const p = ((S.est || {}).marcador || {}).pago;
        if (!p || !p.rodando) { clearInterval(vPg); vPg = null; if (p && p.msg) toast(p.msg); }
      }, 1500);
    }
    let vAj = null;
    function vigiaAj() {
      if (vAj) return;
      vAj = setInterval(async () => {
        if (!fundo.isConnected) { clearInterval(vAj); vAj = null; return; }
        if (document.activeElement && caixa.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;   // não atrapalha quem digita
        await atualizaEstado(); monta();
        const a = ((S.est || {}).marcador || {}).ajudantes;
        if (!a || (!a.gemini.rodando && !a.nvidia.rodando)) { clearInterval(vAj); vAj = null; }
      }, 3000);
    }
    let vWd = null;
    function vigiaWd() {
      if (vWd) return;
      vWd = setInterval(async () => {
        if (!fundo.isConnected) { clearInterval(vWd); vWd = null; return; }
        await atualizaEstado(); monta();
        const w = ((S.est || {}).marcador || {}).wd;
        if (!w || !w.baixando) { clearInterval(vWd); vWd = null; if (w && w.instalado) toast('WD Tagger instalado ✓'); }
      }, 1000);
    }
    async function instalaWd() {
      if (!confirm('Baixar o WD Tagger (SmilingWolf/wd-swinv2-tagger-v3, uns 470 MB, do Hugging Face)?')) return;
      const q = await G.wdInstalar();
      if (!resp(q)) return;
      await atualizaEstado(); monta();
    }
    async function instala() {
      const ol = ((S.est || {}).marcador || {}).ollama || {};
      const txt = !ol.online && !ol.instalado
        ? 'Instalar o Ollama (instalador oficial) e baixar o modelo gemma3:4b (uns 3,3 GB)?\n\nO Windows pode pedir permissão durante a instalação.'
        : 'Baixar o modelo gemma3:4b (uns 3,3 GB) no Ollama?';
      if (!confirm(txt)) return;
      const q = await G.ollamaInstalar();
      if (!resp(q)) return;
      await atualizaEstado(); monta();
    }
    async function comparar() {
      res.replaceChildren(el('div', { class: 'dica', text: 'Comparando… a primeira imagem de cada modelo demora mais (ele carrega na placa).' }));
      poll = setInterval(async () => { await atualizaEstado(); const c = ((S.est || {}).marcador || {}).comparando; if (c) res.firstChild.textContent = 'Comparando ' + c.modelo + '… ' + c.feito + '/' + c.total; }, 1000);
      monta();
      const r = await G.compararModelos(8);
      clearInterval(poll); poll = null;
      await atualizaEstado(); monta();
      if (!r || !r.ok) { res.replaceChildren(el('div', { class: 'dica', text: (r && r.msg) || 'Não deu certo.' })); return; }
      const seg = (ms) => (ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' s';
      const tab = el('table', { class: 'iaTab' });
      tab.append(el('tr', {}, el('th', {}), ...r.modelos.map((x) => el('th', {},
        el('b', { text: x.nome }),
        el('div', { class: 'dica', text: '≈ ' + seg(x.mediaMs) + ' por imagem · ~' + x.porDia.toLocaleString('pt-BR') + ' por dia' + (x.falhas ? ' · ' + x.falhas + ' falha(s)' : '') }),
        el('div', { class: 'dica', text: 'primeira (carregando): ' + seg(x.primeiraMs) }),
        el('button', { class: 'sm', text: 'Usar este', onclick: () => G.ollamaModelo(x.nome).then((q) => { if (q && q.ok) toast('Modelo: ' + q.modelo); atualizaEstado().then(monta); }) })))));
      r.imagens.forEach((id, k) => tab.append(el('tr', {}, el('td', {}, el('img', { src: MINI(id), loading: 'lazy' })),
        ...r.modelos.map((x) => { const q = x.resultados[k] || {}; return el('td', { title: q.desc || q.erro || '' }, q.pt ? el('div', { class: 'iaTags' }, ...q.pt.slice(0, 10).map((t) => el('span', { text: t }))) : el('span', { class: 'dica', text: 'falhou: ' + (q.erro || '') })); }))));
      res.replaceChildren(tab);
    }
    caixa.append(el('div', { class: 'iaTopo' }, el('b', { text: 'IA da marcação' }), el('button', { class: 'sm', text: 'Fechar', onclick: fechar })),
      el('div', { class: 'dica', text: 'Ordem: WD Tagger (se instalado) e Ollama no seu PC primeiro. Quando eles estão fechados ou você está jogando, o Gemini e o OpenRouter grátis continuam (com o limite do dia deles).' }),
      corpo, res);
    fundo.append(caixa);
    fundo.addEventListener('click', (e) => { if (e.target === fundo && !poll) fechar(); });
    document.body.append(fundo);
    monta();
  }

  async function atualizaEstado() {
    S.est = await G.estado();
    sidebar(); rodape();
    const ea = $('#escAdulto'); if (ea) ea.checked = !!S.est.esconderAdulto;
    const io = $('#ignOcultas'); if (io) io.checked = !!S.est.ignorarOcultas;
    const no = $('#navOcultas'); if (no) { no.hidden = !(S.est.ocultas || S.vista === 'ocultas'); no.querySelector('span').textContent = 'Ocultas' + (S.est.ocultas ? ' (' + S.est.ocultas + ')' : ''); }
    listaIgnoradas();
    $('#btFiltro').classList.toggle('ativo', filtrosAtivos());
  }

  async function addPasta() {
    const r = await G.adicionarPasta();
    if (resp(r, 'Indexando… as imagens vão aparecendo.')) { await atualizaEstado(); carregar(); }
  }

  /* ---------------- eventos ---------------- */
  function liga() {
    const g = $('#grade');
    let raf = null;
    g.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = null; desenha(); }); });
    new ResizeObserver(() => layoutDepois()).observe(g);
    $('#tam').addEventListener('input', () => { layout(); desenha(); });

    const tr = $('#trilho');
    /* 1º clique escolhe a imagem (o painel mostra os detalhes); clicar de novo na que já está escolhida abre em tela
       cheia (pedido do Lucas, 23/12). Ctrl/Shift+clique só escolhe. Depois de arrastar (PureRef…) não abre */
    tr.addEventListener('click', (e) => {
      const pb = e.target.closest('.pb');
      if (pb) {   // botões do cartão no modo Pinterest: não escolhem nem abrem a imagem
        e.stopPropagation(); const id = pb.closest('.card').dataset.id, pa = pb.dataset.pa;
        if (pa === 'parecidas') { S.base = id; vista('parecidas'); }
        else if (pa === 'mural' && window.api.ponte) { const it = (S.itens || []).find((x) => x.id === id) || {}; window.api.ponte.mandar('nebulosa:aberto', { tipo: 'imagem', gal: id, nome: it.nome || '', origem: 'galeria' }).then((r) => toast((r && r.msg) || 'Pronto.')); }
        else if (pa === 'fav') G.item(id).then((it) => G.salvar(id, { estrelas: it && it.estrelas ? 0 : 5 })).then((r) => { if (r && r.ok) { const ii = (S.itens || []).find((x) => x.id === id); if (ii) ii.estrelas = r.item && r.item.estrelas; const no = S.nos.get(id); if (no) { no.remove(); S.nos.delete(id); } desenha(); toast(r.item && r.item.estrelas ? 'Favoritada.' : 'Tirada das favoritas.'); } }).catch((er) => toast('Não consegui: ' + (er && er.message), true));
        return;
      }
      const c = e.target.closest('.card'); if (!c) return;
      const jaEscolhida = S.sel.size === 1 && S.sel.has(c.dataset.id);
      clica(e, c.dataset.id);
      if (!jaEscolhida || S.arrastou || e.ctrlKey || e.metaKey || e.shiftKey) return;
      abreLb(S.itens.findIndex((i) => i.id === c.dataset.id));
    });
    tr.addEventListener('auxclick', (e) => { const c = e.target.closest('.card'); if (c && e.button === 1) { e.preventDefault(); explorar(c.dataset.id); } });   // botão do meio: Explorar
    tr.addEventListener('dragstart', (e) => {
      const c = e.target.closest('.card'); if (!c) return;
      e.preventDefault();
      const id = c.dataset.id;
      const ids = S.sel.has(id) ? [...S.sel] : [id];
      S.arrastando = ids; S.arrastandoT = Date.now(); S.arrastou = true;
      voar(ids.map((x) => S.nos.get(x)).filter(Boolean));
      G.arrastar(ids, fantasma(ids));
    });
    // as miniaturas da pilha chegam antes do arraste começar (no apertar do botão)
    tr.addEventListener('mousedown', (e) => {
      const c = e.target.closest('.card'); if (!c || e.button !== 0) return;
      S.arrastou = false;
      const id = c.dataset.id;
      preparaMinis(S.sel.has(id) ? [...S.sel] : [id]);
    });
    g.addEventListener('click', (e) => { if (e.target === g || e.target === tr) { S.sel.clear(); marcaSel(); } });

    /* botão direito numa imagem (grade, painel ou imagem aberta): menu com Copiar imagem / Mostrar na pasta */
    let ctx = null;
    const fechaCtx = () => { if (ctx) { ctx.remove(); ctx = null; } };
    document.addEventListener('contextmenu', (e) => {
      if (e.defaultPrevented) return;
      let id = null;
      const c = e.target.closest && e.target.closest('.card, .prev, .expC');
      if (c && c.dataset.id) id = c.dataset.id;
      else if (e.target.id === 'lbI' && S.itens[S.lbIdx]) id = S.itens[S.lbIdx].id;
      fechaCtx();
      if (!id) return;
      e.preventDefault();
      const it = (S.itens || []).find((x) => x.id === id);
      const op = (txt, f) => el('button', { type: 'button', text: txt, onclick: () => { fechaCtx(); f(); } });
      ctx = el('div', { class: 'ctxMenu', role: 'menu' },
        op('Copiar imagem', () => G.copiar(id).then((r) => resp(r, 'Imagem copiada.')).catch(() => toast('Não consegui copiar essa imagem.', true))),
        op('Explorar a partir desta', () => explorar(id)),
        ...(it && it.video && G.abrirEm ? [op('Ver quadro a quadro (Quadros)', () => G.abrirEm(id, 'quadros').then(resp))] : []),
        ...(it && it.anim && G.abrirEm ? [op('Abrir no Eizou (animação)', () => G.abrirEm(id, 'bancada').then(resp)), op('Ver quadro a quadro (Quadros)', () => G.abrirEm(id, 'quadros').then(resp))] : []),
        ...(window.mandarPara ? [op('Mandar para…', () => window.mandarPara({ tipo: 'imagem', gal: id, nome: it && it.nome ? it.nome + (it.ext ? '.' + it.ext : '') : '', origem: 'galeria' }, e.clientX, e.clientY, 'galeria', (m) => toast(m)))] : []),
        op('Mostrar na pasta', () => G.mostrar(id).then(resp).catch(() => {})),
        op(S.vista === 'ocultas' ? 'Mostrar de novo na Galeria' : 'Ocultar da Galeria', () => ocultarIds(S.sel.has(id) && S.sel.size > 1 ? [...S.sel] : [id])),
        ...(it && it.fonte === 'pasta' && S.vista !== 'ocultas' ? [op('Não ler esta pasta…', () => ignorarPastaDe({ id }))] : []),
        ...(it && it.nome ? [op('Copiar nome', () => { navigator.clipboard.writeText(it.nome + (it.ext ? '.' + it.ext : '')).then(() => toast('Nome copiado.')).catch(() => toast('Não consegui copiar.', true)); })] : []));
      document.body.append(ctx);
      const r = ctx.getBoundingClientRect();
      ctx.style.left = Math.min(e.clientX, innerWidth - r.width - 6) + 'px';
      ctx.style.top = Math.min(e.clientY, innerHeight - r.height - 6) + 'px';
      ctx.querySelector('button').focus();
    });
    document.addEventListener('mousedown', (e) => { if (ctx && !ctx.contains(e.target)) fechaCtx(); }, true);
    document.addEventListener('keydown', (e) => { if (ctx && e.key === 'Escape') { e.stopPropagation(); fechaCtx(); } }, true);
    window.addEventListener('blur', fechaCtx);
    $('#grade').addEventListener('scroll', fechaCtx);

    let tq = null;
    let tSug = null;
    $('#q').addEventListener('input', () => { clearTimeout(tSug); tSug = setTimeout(sugestoes, 120); });
    $('#q').addEventListener('input', () => {
      clearTimeout(tq);
      tq = setTimeout(() => { S.texto = $('#q').value.trim(); if (S.vista === 'duplicadas' || S.vista === 'parecidas') { S.vista = 'tudo'; marcaNav(); } carregar(); }, 260);
    });
    $('#ordem').addEventListener('change', () => { S.ordem = $('#ordem').value; if (S.ordem === 'aleatorio') S.semente = Math.floor(Math.random() * 1e9); syncFiltros(); carregar(); });
    for (const [id, k] of Object.entries(_FSEL)) {
      $('#' + id).addEventListener('change', () => {
        const v = $('#' + id).value;
        if (!v) delete S.filtro[k]; else S.filtro[k] = _NUM.has(k) ? +v : v;
        syncFiltros(); carregar();
      });
    }
    $('#btEmbaralha').addEventListener('click', embaralha);
    $('#btAlea').addEventListener('click', embaralha);
    $('#btAlea').addEventListener('contextmenu', (e) => { e.preventDefault(); if (S.ordem === 'aleatorio') { S.ordem = ''; syncFiltros(); carregar(); toast('Ordem normal de novo.'); } });
    try { $('#aleaSempre').checked = localStorage.getItem('galeria.aleatorioSempre') === '1'; } catch (_) {}
    $('#aleaSempre').addEventListener('change', () => {
      const on = $('#aleaSempre').checked;
      try { localStorage.setItem('galeria.aleatorioSempre', on ? '1' : '0'); } catch (_) {}
      if (on && S.ordem !== 'aleatorio') embaralha();
    });
    $('#btLimpaF').addEventListener('click', () => {
      for (const k of ['cor', 'formato', 'minLado', 'ext', 'desde']) delete S.filtro[k];
      if (S.vista !== 'estrelas') delete S.filtro.estrelas;
      S.ordem = '';
      syncFiltros(); cores(); carregar();
    });
    $('#btSalvaInt').addEventListener('click', () => { $('#popFiltro').classList.remove('on'); modalIntel(null); });
    $('#addInt').addEventListener('click', () => modalIntel(null));
    if ($('#orgSozinha')) $('#orgSozinha').addEventListener('click', () => modalOrganiza(0));
    $('#btLay').addEventListener('click', (e) => { e.stopPropagation(); $('#popFiltro').classList.remove('on'); $('#popLay').classList.toggle('on'); });
    $('#popLay').addEventListener('click', (e) => { e.stopPropagation(); const b = e.target.closest('.lay'); if (b) { trocaLayout(b.dataset.lay); $('#popLay').classList.remove('on'); } });
    document.addEventListener('click', () => $('#popLay').classList.remove('on'));
    document.querySelectorAll('#popLay .lay').forEach((b) => b.classList.toggle('on', b.dataset.lay === S.lay));
    syncFiltros();
    $('#btCaptura').addEventListener('click', capturaTela);
    document.addEventListener('paste', async (e) => {
      const ae = document.activeElement;
      const cd = e.clipboardData;
      if (!cd) return;
      const files = [...(cd.files || [])];
      const temImg = files.some((f) => /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name || ''));
      /* imagem colada na busca: procura as parecidas em vez de importar */
      if (ae && ae.id === 'q' && temImg && !cd.getData('text/plain')) {
        e.preventDefault();
        const f = files.find((x) => /^image\//.test(x.type) || /\.(png|jpe?g|gif|webp|bmp)$/i.test(x.name || ''));
        if (f) await porImgDeArquivo(f);
        return;
      }
      /* colando texto num campo: deixa o campo cuidar */
      if (/^(INPUT|TEXTAREA)$/.test(ae && ae.tagName) && (!temImg || cd.getData('text/plain'))) return;
      if (!temImg) return;
      e.preventDefault();
      await importaArquivos(files);
    });
    /* soltar imagens do Explorer (ou do navegador) na janela: copia pra pasta aberta (ou a de entrada) */
    const sol = $('#soltar'), zb = $('#soltaBusca');
    /* de fora: arquivos (Explorer, outro programa) ou o endereço da imagem (arrastada direto de um site, sem a extensão) */
    const deFora = (e) => { if (arrastandoDaqui() || !e.dataTransfer) return false; const t = [...e.dataTransfer.types]; return t.includes('Files') || t.includes('text/uri-list'); };
    const _ehImgUrl = (u) => /^data:image\//i.test(u) || /^https?:\/\//i.test(u);
    /* endereço da imagem no arraste: o src do <img> (se a imagem estiver dentro de um link, o uri-list é o link) e senão o uri-list */
    const urlDoArraste = (dt) => {
      try {
        const html = dt.getData('text/html') || '';
        const m = /<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/i.exec(html);
        if (m) { const u = m[1].replace(/&amp;/g, '&'); if (_ehImgUrl(u)) return u; }
        const ul = (dt.getData('text/uri-list') || '').split(/\r?\n/).map((x) => x.trim()).find((x) => x && !x.startsWith('#'));
        if (ul && _ehImgUrl(ul)) return ul;
        const tx = (dt.getData('text/plain') || '').trim();
        if (/^https?:\/\/\S+\.(png|jpe?g|gif|webp|bmp|avif)(\?\S*)?$/i.test(tx)) return tx;
      } catch (_) {}
      return '';
    };
    const imgDoArraste = (dt) => [...(dt.files || [])].find((x) => /^image\//.test(x.type) || /\.(png|jpe?g|jfif|gif|webp|bmp|avif)$/i.test(x.name || ''));
    let solT = null;
    const escondeZona = () => { sol.classList.remove('on', 'naBusca'); zb.classList.remove('vis', 'alvo'); setTimeout(() => { if (!zb.classList.contains('vis')) zb.classList.remove('on'); }, 130); };
    const mostraZona = () => {
      if (!zb.classList.contains('on')) {
        const tp = document.querySelector('.topo'); zb.style.top = ((tp ? tp.getBoundingClientRect().bottom : 48) + 10) + 'px';
        zb.classList.add('on'); requestAnimationFrame(() => zb.classList.add('vis'));
      }
    };
    document.addEventListener('dragover', (e) => {
      const fora = deFora(e), daqui = !!arrastandoDaqui();
      if (!fora && !daqui) return;
      mostraZona();   // também para uma imagem da própria Galeria: soltar na área busca as parecidas com ela
      clearTimeout(solT); solT = setTimeout(escondeZona, 250);
      if (!fora) return;
      e.preventDefault(); try { e.dataTransfer.dropEffect = 'copy'; } catch (_) {}
      sol.classList.add('on');
    });
    document.addEventListener('drop', async (e) => {
      escondeZona();
      if (e.defaultPrevented) return;   // já tratado (Board, coleção, área de busca)
      if (!deFora(e)) { if (arrastandoDaqui() && !e.defaultPrevented) { e.preventDefault(); S.arrastando = null; } return; }
      e.preventDefault();
      if ([...(e.dataTransfer.files || [])].length) {
        const ok = await importaArquivos(e.dataTransfer.files);
        if (ok) return;
      }
      const url = urlDoArraste(e.dataTransfer);
      if (!url) { toast('Solte arquivos de imagem (png, jpg, gif, webp…).', true); return; }
      if (G.pinterestPasta && ehPastaPin(url)) { pedePinterest(url); return; }   // soltou o link de uma pasta do Pinterest
      toast('Baixando a imagem…');
      const r = await G.importarUrl({ url, raiz: raizAberta() });
      if (resp(r)) { await atualizaEstado(); carregar(true); }
    });
    /* o arraste que saiu daqui terminou (o mouse voltou a mexer sem botão apertado) */
    document.addEventListener('mousemove', (e) => { if (!e.buttons && S.arrastando && Date.now() - S.arrastandoT > 400) S.arrastando = null; });
    $('#escAdulto').addEventListener('change', async () => { await G.esconderAdulto($('#escAdulto').checked); await atualizaEstado(); carregar(); });
    $('#ignOcultas').addEventListener('change', async () => { const r = await G.ignorarOcultas($('#ignOcultas').checked); resp(r); await atualizaEstado(); carregar(true); });
    $('#btIgnPasta').addEventListener('click', () => ignorarPastaDe({ escolher: true }));
    // barra de cima no estilo do Eagle
    const lembra = (k, v) => { try { localStorage.setItem(k, v ? '1' : ''); } catch (_) {} };
    const lido = (k) => { try { return !!localStorage.getItem(k); } catch (_) { return false; } };
    document.body.classList.toggle('semSb', lido('galeria.semSb'));
    document.body.classList.toggle('semPnl', lido('galeria.semPnl'));
    $('#tgSb').addEventListener('click', () => lembra('galeria.semSb', document.body.classList.toggle('semSb')));
    $('#tgPnl').addEventListener('click', () => { lembra('galeria.semPnl', document.body.classList.toggle('semPnl')); corJanela(); });
    $('#volta').addEventListener('click', () => anda(-1));
    $('#avanca').addEventListener('click', () => anda(1));
    const passoTam = (d) => { const t = $('#tam'); t.value = String(Math.max(+t.min, Math.min(+t.max, +t.value + d))); t.dispatchEvent(new Event('input')); };
    $('#tamMenos').addEventListener('click', () => passoTam(-30));
    $('#tamMais').addEventListener('click', () => passoTam(30));
    $('#btFiltro').addEventListener('click', (e) => { e.stopPropagation(); $('#popFiltro').classList.toggle('on'); });
    $('#popFiltro').addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => $('#popFiltro').classList.remove('on'));
    $('#btTopo').addEventListener('click', () => alternaTopo());
    /* busca imagem com imagem: pela câmera, colando (Ctrl+V) na busca ou arrastando uma imagem até a busca */
    const mostraPorImg = (r) => {
      if (!resp(r)) return;
      S.porImg = r; S.vista = 'porimagem'; S.base = null; marcaNav(); carregar();
      const prep = r.preparadas ? ' (a busca por imagem ainda está preparando a galeria: ' + fmtN(r.preparadas.feitos) + ' de ' + fmtN(r.preparadas.total) + ')' : '';
      toast((r.total ? r.total + (r.total === 1 ? ' imagem parecida.' : ' imagens parecidas.') : 'Nenhuma imagem parecida na galeria.') + prep);
    };
    const esperandoImg = () => { const bi = S.est && S.est.buscaImg; toast(bi && !bi.pronto ? 'Procurando… (na primeira vez o modelo da busca por imagem é baixado, ~90 MB)' : 'Procurando imagens parecidas…'); };
    const porImgDeArquivo = async (f) => {
      const cam = G.caminhoDe ? G.caminhoDe(f) : '';
      esperandoImg();
      if (cam) return mostraPorImg(await G.porImagemArquivo(cam));
      const dados = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(''); fr.readAsDataURL(f); });
      mostraPorImg(await G.porImagemDados(dados));
    };
    $('#btPorImagem').addEventListener('click', async () => {
      const r = await G.porImagem();
      if (r && r.cancelado) return;
      mostraPorImg(r);
    });
    /* soltar na busca ou na área que desce embaixo dela: procura as parecidas em vez de salvar */
    const buscaPorArraste = async (e) => {
      if (arrastandoDaqui()) {   // imagem da própria Galeria
        const id = S.arrastando && S.arrastando[0];
        S.arrastando = null;
        if (id) { S.base = id; vista('parecidas'); }
        return;
      }
      const f = imgDoArraste(e.dataTransfer);
      if (f) return porImgDeArquivo(f);
      const url = urlDoArraste(e.dataTransfer);
      if (!url) { toast('Solte uma imagem aqui para achar as parecidas.', true); return; }
      esperandoImg();
      mostraPorImg(await G.porImagemUrl(url));
    };
    const alvoBusca = (el, cls) => {
      el.addEventListener('dragover', (e) => {
        if (!deFora(e) && !arrastandoDaqui()) return;
        e.preventDefault(); e.stopPropagation();
        try { e.dataTransfer.dropEffect = 'copy'; } catch (_) {}
        el.classList.add(cls); sol.classList.add('naBusca');
        mostraZona(); clearTimeout(solT); solT = setTimeout(escondeZona, 250);
      });
      el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) { el.classList.remove(cls); sol.classList.remove('naBusca'); } });
      el.addEventListener('drop', async (e) => {
        el.classList.remove(cls);
        if (!deFora(e) && !arrastandoDaqui()) return;
        e.preventDefault(); e.stopPropagation();
        escondeZona();
        await buscaPorArraste(e);
      });
    };
    alvoBusca($('#q').parentElement, 'alvoImg');
    alvoBusca(zb, 'alvo');
    $('#sbq').addEventListener('input', filtraSb);
    $('#gerTags').addEventListener('click', gerTags);
    $('#sugTag').addEventListener('click', () => modalSugTag(''));
    $('#navDesenhar').addEventListener('click', () => modalDesenhar(''));
    if ($('#navWeb')) $('#navWeb').addEventListener('click', () => modalWeb());
    document.querySelectorAll('.nav[data-vista]').forEach((n) => n.addEventListener('click', () => vista(n.dataset.vista)));
    $('#addPasta').addEventListener('click', addPasta);
    $('#eagleSync').addEventListener('click', async () => { toast('Atualizando do Eagle…'); const r = await G.eagle(); if (resp(r, r && r.ok ? (r.n + ' imagens no Eagle' + (r.novos ? ', ' + r.novos + ' novas' : '') + '.') : '')) { await atualizaEstado(); carregar(true); } });

    ligaVisualizador();

    document.addEventListener('keydown', (e) => {
      const digitando = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
      if ($('#lb').classList.contains('on')) {
        if (/^(INPUT|SELECT)$/.test(document.activeElement && document.activeElement.tagName) && e.key !== 'Escape') return;
        teclaVisualizador(e);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#q').focus(); $('#q').select(); return; }
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); anda(e.key === 'ArrowLeft' ? -1 : 1); return; }
      if (digitando) { if (e.key === 'Escape') document.activeElement.blur(); return; }
      if (/^Arrow(?:Left|Right|Up|Down)$/.test(e.key) && !e.ctrlKey && !e.metaKey) { e.preventDefault(); andaSetas(e.key, e.shiftKey); }
      else if ((e.key === ' ' || e.key === 'Enter') && S.sel.size) { e.preventDefault(); abreLb(S.itens.findIndex((i) => i.id === [...S.sel][0])); }
      else if (e.key === 'Escape') { S.sel.clear(); marcaSel(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); S.itens.forEach((i) => S.sel.add(i.id)); marcaSel(); }
      else if (e.key.toLowerCase() === 'b' && !e.ctrlKey && !e.metaKey && !e.altKey && S.sel.size) { e.preventDefault(); alternaBoard([...S.sel]); }
      else if (e.key === 'Delete' && !e.ctrlKey && !e.metaKey && !e.altKey && S.sel.size) { e.preventDefault(); excluirIds([...S.sel]); }
      else if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey && S.sel.size) { e.preventDefault(); ocultarIds([...S.sel]); }
      else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey && S.ordem === 'aleatorio') { e.preventDefault(); embaralha(); }
    });

    /* soltar imagens da grade em "Board" na barra lateral */
    const nb = $('#navBoard');
    const arrastandoDaqui = () => S.arrastando && Date.now() - S.arrastandoT < 60000;
    nb.addEventListener('dragover', (e) => { if (!arrastandoDaqui()) return; e.preventDefault(); try { e.dataTransfer.dropEffect = 'copy'; } catch (_) {} nb.classList.add('alvo'); });
    nb.addEventListener('dragleave', () => nb.classList.remove('alvo'));
    nb.addEventListener('drop', async (e) => {
      nb.classList.remove('alvo');
      if (!arrastandoDaqui()) return;
      e.preventDefault();
      const ids = S.arrastando; S.arrastando = null;
      const r = await G.board('poe', ids);
      if (resp(r)) { toast(r.novos ? (r.novos === 1 ? '1 imagem' : r.novos + ' imagens') + ' no board (' + r.n + ' no total).' : 'Já estavam no board.'); pulsaBoard(); await atualizaEstado(); if (S.vista === 'board') carregar(true); }
    });
    /* soltar numa coleção da lateral (como soltar numa pasta no Eagle) */
    const cs = $('#colecoes');
    const colDe = (e) => { const n = e.target.closest && e.target.closest('.nav[data-col]'); return n && cs.contains(n) ? n : null; };
    cs.addEventListener('dragover', (e) => { const n = colDe(e); if (!n || !arrastandoDaqui()) return; e.preventDefault(); try { e.dataTransfer.dropEffect = 'copy'; } catch (_) {} cs.querySelectorAll('.alvo').forEach((x) => x !== n && x.classList.remove('alvo')); n.classList.add('alvo'); });
    cs.addEventListener('dragleave', (e) => { const n = colDe(e); if (n && !n.contains(e.relatedTarget)) n.classList.remove('alvo'); });
    cs.addEventListener('drop', async (e) => {
      const n = colDe(e); cs.querySelectorAll('.alvo').forEach((x) => x.classList.remove('alvo'));
      if (!n || !arrastandoDaqui()) return;
      e.preventDefault();
      const ids = S.arrastando; S.arrastando = null;
      const col = n.dataset.col; let ok = 0;
      for (const id of ids) { const it = await G.item(id); if (!it) continue; if (it.colecoes.includes(col)) { ok++; continue; } const q = await G.salvar(id, { colecoes: it.colecoes.concat([col]) }); if (q && q.ok) ok++; }
      n.classList.remove('pulso'); void n.offsetWidth; n.classList.add('pulso');
      toast((ok === 1 ? '1 imagem' : ok + ' imagens') + ' na coleção "' + col + '".');
      await atualizaEstado(); _pnlId = null; painel();
    });

    let tm = null, recarregar = false, tagsMudaram = false, ultRecIa = 0;
    /* a lista mostrada depende das tags da IA? (busca, filtro de tag, "sem tags", tipo, lista com tags) */
    const dependeDaIa = () => !!(S.texto || (S.filtro.tags || []).length || (S.filtro.semTags || []).length || S.filtro.tag || S.filtro.tipo || S.vista === 'semtag' || S.lay === 'lista');
    /* registro de lentidão: travadas da própria janela (desenhar a grade, montar painéis) */
    try {
      if (G.lentidao && window.PerformanceObserver) new PerformanceObserver((l) => {
        for (const e of l.getEntries()) if (e.duration >= 100) G.lentidao({ tipo: 'longtask', ms: e.duration, onde: (S.texto ? 'com busca "' + S.texto + '"' : 'sem busca') + ' · ' + S.vista + ' · ' + S.itens.length + ' na grade' });
      }).observe({ type: 'longtask' });
    } catch (_) {}
    G.onMudou((ev) => {
      clearTimeout(tm);
      /* um aviso de progresso/contagem logo depois de "itens" não pode apagar o recarregar da grade */
      if (ev && (ev.tipo === 'itens' || ev.tipo === 'eagle')) recarregar = true;
      if (ev && ev.tipo === 'ia') tagsMudaram = true;
      tm = setTimeout(async () => {
        let rec = recarregar; recarregar = false;
        const ia = tagsMudaram; tagsMudaram = false;
        /* a IA marcando (1 imagem por segundo): só recarrega a grade se o que está na tela depende das tags,
         * e no máximo a cada 20 s; o painel da imagem aberta atualiza na hora */
        if (!rec && ia && dependeDaIa() && Date.now() - ultRecIa > 20000) { rec = true; ultRecIa = Date.now(); }
        await atualizaEstado();
        if (rec) await carregar(true);
        if ((rec || ia) && S.sel.size === 1) {
          /* redesenha o painel só se a imagem aberta mudou de verdade, e nunca enquanto você digita nele */
          const id = [...S.sel][0];
          const it = await G.item(id).catch(() => null);
          const digitando = $('#pnl').contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
          const mudou = it && S.atual && S.atual.id === id && JSON.stringify([it.ia, it.nome, it.tagsPessoa, it.nota]) !== JSON.stringify([S.atual.ia, S.atual.nome, S.atual.tagsPessoa, S.atual.nota]);
          if (mudou && !digitando) { _pnlId = null; painel(); }
        }
      }, ev && (ev.tipo === 'progresso' || ev.tipo === 'contagem' || ev.tipo === 'ia') && !recarregar ? 300 : 900);
    });
    G.onConsulta(async (q, x) => {
      if (x && x.vista === 'board') { $('#q').value = ''; S.texto = ''; vista('board'); return; }
      $('#q').value = q || ''; S.texto = q || ''; S.vista = 'tudo'; S.filtro = {}; marcaNav();
      await carregar();
      if (x && x.abrir) abreId(x.abrir);
    });
    setInterval(() => { if (!document.hidden) atualizaEstado(); }, 15000);
  }

  /* ---------------- visual da barra (◐) ---------------- */
  let _look = null;
  const barSty = () => { try { return localStorage.getItem('gadget.sty.gal') !== 'padrao'; } catch (_) { return true; } };
  function tema(look) {
    if (look) _look = look;
    const root = document.documentElement, on = barSty() && _look && typeof window.estiloApply === 'function';
    $('#sty').classList.toggle('on', !!on);
    if (on) { window.estiloApply(root, { estilo: _look.estilo, cor: _look.cor, cor2: _look.cor2, dark: _look.dark, wh: _look.wh, ws: _look.ws }); root.classList.add('wsty', 'gsty'); }
    else {
      root.classList.remove('wsty', 'gsty'); root.removeAttribute('data-sty'); root.removeAttribute('data-eye'); root.removeAttribute('data-pv');
      ['--h', '--s', '--dk', '--au', '--ac2', '--cur-a', '--cur-p', '--cur-t'].forEach((k) => root.style.removeProperty(k));
      if (window.estiloTiraCursores) window.estiloTiraCursores(root);   // os outros cursores do estilo (agarrar, lupa...)
    }
    layoutDepois();
    setTimeout(corJanela, 60);
  }
  function corJanela() {
    if (!G.barraJanela) return;
    const hex = (c) => { const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(c || ''); return m ? '#' + [m[1], m[2], m[3]].map((v) => (+v).toString(16).padStart(2, '0')).join('') : null; };
    const transp = (c) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
    /* cor de fundo que aparece de fato atrás de el: sobe pelos elementos até achar uma cor sólida ou um degradê
     * (Aero e parecidos: usa a primeira cor do degradê, que é a do topo) */
    const fundoDe = (el) => {
      for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
        const c = getComputedStyle(e);
        if (!transp(c.backgroundColor)) return hex(c.backgroundColor);
        const g = (/rgba?\([^)]*\)/.exec(c.backgroundImage || '') || [])[0];
        if (g && !transp(g)) return hex(g);
      }
      return null;
    };
    /* os botões do Windows ficam por cima do painel da direita; com ele escondido, por cima da barra de cima */
    const alvo = document.body.classList.contains('semPnl') ? $('.topo') : $('#pnl');
    const fundo = fundoDe(alvo) || '#232428';
    const tinta = hex(getComputedStyle(alvo).color) || '#e9e9ec';
    G.barraJanela(fundo, tinta).catch(() => {});
  }


  async function inicio() {
    if (!G) { document.body.textContent = 'Erro: a ponte da galeria não carregou.'; return; }
    if (window.api.onCmdTheme) window.api.onCmdTheme(tema);
    $('#sty').addEventListener('click', () => { try { localStorage.setItem('gadget.sty.gal', barSty() ? 'padrao' : 'barra'); } catch (_) {} tema(); toast(barSty() ? 'Galeria no visual da barra.' : 'Galeria no visual padrão.'); });
    tema();
    cores(); liga();
    await atualizaEstado();
    const q = await G.consultaInicial();
    const x = G.extraInicial ? await G.extraInicial() : null;
    if (q) { $('#q').value = q; S.texto = q; }
    if (x && x.vista === 'board') S.vista = 'board';
    marcaNav();
    await carregar();
    if (x && x.abrir) abreId(x.abrir);
    else if (!q) $('#q').focus();
  }
  inicio();
})();
