'use strict';
/*
 * Roda dentro das páginas do Pinterest (content script).
 * Lista os pins da pasta aberta pela mesma API interna que o site usa (com os cookies da pessoa, então
 * pastas secretas também funcionam) e entrega a lista para o background baixar.
 * Se a API falhar, cai no plano B: rola a página e coleta as imagens que aparecem.
 */
(function () {
  const PAGINA = 250;
  const PAUSA_MS = 450;          // entre páginas da API: devagar de propósito
  const RESERVADAS = new Set(['pin', 'search', 'ideas', 'today', 'settings', 'business', 'login', 'logout', 'signup', 'notifications', 'news_hub', 'resource', 'explore', 'videos', 'shopping', 'categories', 'topics', '_', 'oauth', 'password', 'about']);

  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const LIMITE_SEM_NOVO = 240;   // 240 × 0,75 s = 3 min parado no fim da página sem pin novo
  let pararRolagem = false;

  /** /usuario/pasta/ ou /usuario/pasta/secao/ -> { usuario, pasta, secao } | null */
  function lerCaminho(pathname) {
    const p = String(pathname || '').split('/').filter(Boolean).map((s) => decodeURIComponent(s));
    if (!p.length || RESERVADAS.has(p[0].toLowerCase())) return null;
    // perfil: /usuario/, /usuario/_pins/, /usuario/_saved/, /usuario/_created/, /usuario/boards/
    if (p.length === 1 || (p.length === 2 && /^(_pins|_saved|_created|boards|pins|_profile)$/i.test(p[1]))) return { usuario: p[0], perfil: true };
    if (p.length < 2 || p.length > 3) return null;
    if (/^(_saved|_created|pins|boards|_shop|_tools|followers|following|_profile)$/i.test(p[1])) return null;
    if (p[2] && /^(more_ideas|organize|_tools|shop|pins)$/i.test(p[2])) return { usuario: p[0], pasta: p[1], secao: null };
    return { usuario: p[0], pasta: p[1], secao: p[2] || null };
  }

  /** Melhor URL de imagem de um pin (original) + uma alternativa menor caso a original falhe. */
  function urlsDoPin(pin) {
    const im = (pin && pin.images) || {};
    let orig = im.orig && im.orig.url;
    let maior = null, area = 0;
    for (const [k, v] of Object.entries(im)) {
      if (!v || !v.url || k === 'orig') continue;
      const a = (v.width || 0) * (v.height || 0) || parseInt(k, 10) || 0;
      if (a > area) { area = a; maior = v.url; }
    }
    if (!orig && maior) orig = maior.replace(/\/\d+x\d*\//, '/originals/');
    // pin de história/ideia: a primeira página
    if (!orig && pin && pin.story_pin_data && Array.isArray(pin.story_pin_data.pages)) {
      const pg = pin.story_pin_data.pages[0];
      const bl = pg && Array.isArray(pg.blocks) ? pg.blocks.find((b) => b.image && b.image.images) : null;
      if (bl) { const ims = bl.image.images; orig = (ims.originals || ims.orig || ims['736x'] || {}).url; }
    }
    const alt = maior && maior !== orig ? maior : (orig ? orig.replace('/originals/', '/736x/') : null);
    return { url: orig || null, alt: alt && alt !== orig ? alt : null };
  }

  function extensao(url) {
    const m = /\.(jpe?g|png|gif|webp)(?:\?|$)/i.exec(String(url || ''));
    return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
  }

  /** Dados que interessam de um pin; null para anúncio ou item que não é pin. */
  function infoDoPin(pin, secao, grupo) {
    if (!pin || !pin.id || (pin.type && pin.type !== 'pin') || pin.is_promoted) return null;
    const { url, alt } = urlsDoPin(pin);
    if (!url) return null;
    const video = !!(pin.videos || (pin.story_pin_data && pin.story_pin_data.metadata && pin.story_pin_data.metadata.is_video) || pin.is_video);
    return {
      id: String(pin.id), url, alt, ext: extensao(url), video,
      titulo: String(pin.grid_title || pin.title || '').trim().slice(0, 200),
      desc: String(pin.description || pin.closeup_unified_description || '').trim().slice(0, 1000),
      link: String(pin.link || '').slice(0, 500),
      cor: pin.dominant_color || '',
      secao: secao || '', grupo: grupo || ''
    };
  }

  /* cabeçalhos que o próprio site manda nas chamadas da API (o token CSRF vem do cookie) */
  function cabecalhos(sourceUrl) {
    const h = { 'Accept': 'application/json, text/javascript, */*; q=0.01', 'X-Requested-With': 'XMLHttpRequest', 'X-Pinterest-AppState': 'active', 'X-Pinterest-Source-Url': sourceUrl, 'X-Pinterest-PWS-Handler': 'www/[username]/[slug].js' };
    try {
      const m = /(?:^|;\s*)csrftoken=([^;]+)/.exec(document.cookie || '');
      if (m) h['X-CSRFToken'] = decodeURIComponent(m[1]);
    } catch (_) {}
    return h;
  }

  /** Chamada à API interna do Pinterest. */
  async function recurso(nome, options, sourceUrl, fetchFn) {
    const f = fetchFn || fetch;
    const data = JSON.stringify({ options, context: {} });
    const u = '/resource/' + nome + '/get/?source_url=' + encodeURIComponent(sourceUrl) + '&data=' + encodeURIComponent(data) + '&_=' + Date.now();
    let ultimo = null;
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      const r = await f(u, { credentials: 'include', headers: cabecalhos(sourceUrl) });
      if (r.status === 429 || r.status >= 500) { ultimo = new Error(nome + ': HTTP ' + r.status); await espera(3000 * (tentativa + 1)); continue; }
      if (!r.ok) { let corpo = ''; try { corpo = (await r.text()).slice(0, 160); } catch (_) {} throw new Error(nome + ': HTTP ' + r.status + (corpo ? ' ' + corpo : '')); }
      const j = await r.json();
      if (!j || !j.resource_response) throw new Error('resposta sem dados');
      // o marcador de "próxima página" já apareceu em lugares diferentes, conforme a versão do site
      const op = (j.resource && j.resource.options) || {};
      const bm = j.resource_response.bookmark || (Array.isArray(op.bookmarks) ? op.bookmarks[0] : null) || op.bookmark || null;
      return Object.assign({}, j.resource_response, { bookmark: bm });
    }
    throw ultimo || new Error('falhou');
  }

  async function paginar(nome, options, sourceUrl, aoPagina, fetchFn) {
    let bm = null, n = 0;
    for (let i = 0; i < 1000; i++) {
      const opt = Object.assign({}, options, bm ? { bookmarks: [bm] } : {});
      const rr = await recurso(nome, opt, sourceUrl, fetchFn);
      const lista = Array.isArray(rr.data) ? rr.data : [];
      n += lista.length;
      await aoPagina(lista);
      bm = rr.bookmark || (rr.data && rr.data.bookmark) || null;
      if (!bm || bm === '-end-' || !lista.length) break;
      await espera(PAUSA_MS);
    }
    return n;
  }

  /** Procura a pasta nos dados que o Pinterest já põe dentro da página (__PWS_INITIAL_PROPS__ / __PWS_DATA__). */
  function pastaNaPagina(cam, doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return null;
    const alvo = ('/' + cam.usuario + '/' + cam.pasta + '/').toLowerCase();
    for (const id of ['__PWS_INITIAL_PROPS__', '__PWS_DATA__']) {
      const el = d.getElementById(id);
      if (!el || !el.textContent) continue;
      let j; try { j = JSON.parse(el.textContent); } catch (_) { continue; }
      const pilha = [j]; let visitados = 0, achado = null;
      while (pilha.length && visitados < 400000) {
        const o = pilha.pop(); visitados++;
        if (!o || typeof o !== 'object') continue;
        if (o.id && (o.type === 'board' || o.pin_count !== undefined) && typeof o.url === 'string') {
          let u = o.url.toLowerCase(); try { u = decodeURIComponent(o.url).toLowerCase(); } catch (_) {}
          if (u === alvo || u === alvo.slice(0, -1)) { achado = o; break; }
        }
        for (const k in o) { const v = o[k]; if (v && typeof v === 'object') pilha.push(v); }
      }
      if (achado) return { id: String(achado.id), nome: String(achado.name || cam.pasta), pins: +achado.pin_count || 0, secoes: +achado.section_count || 0, url: achado.url, daPagina: true };
    }
    return null;
  }

  /** Informações da pasta (nome, nº de pins, seções): pela API e, se ela falhar, pelos dados da página. */
  async function infoPasta(cam, fetchFn, doc) {
    const src = '/' + cam.usuario + '/' + cam.pasta + '/';
    let erroApi = null;
    try {
      const rr = await recurso('BoardResource', { username: cam.usuario, slug: cam.pasta, field_set_key: 'detailed' }, src, fetchFn);
      const b = rr.data || {};
      if (b.id) return { id: String(b.id), nome: String(b.name || cam.pasta), pins: +b.pin_count || 0, secoes: +b.section_count || 0, url: b.url || src };
      erroApi = new Error('BoardResource: resposta sem a pasta');
    } catch (e) { erroApi = e; }
    const daPagina = pastaNaPagina(cam, doc);
    if (daPagina) return daPagina;
    throw erroApi;
  }

  /** Lista todos os pins (pasta + seções, ou só a seção aberta). aoProgresso(n) a cada página. */
  async function listarPins(cam, opcoes, aoProgresso, fetchFn, doc) {
    const info = await infoPasta(cam, fetchFn, doc);
    const vistos = new Map();
    return pinsDaPasta(cam, info, opcoes, vistos, '', aoProgresso, fetchFn);
  }

  /** Pins de uma pasta (soltos + seções) para dentro de `vistos`. grupo = nome da pasta no modo perfil. */
  async function pinsDaPasta(cam, info, opcoes, vistos, grupo, aoProgresso, fetchFn) {
    const src = info.url && /^\//.test(info.url) ? info.url : '/' + cam.usuario + '/' + cam.pasta + '/';
    const junta = (secao) => async (lista) => {
      for (const p of lista) { const i = infoDoPin(p, secao, grupo); if (i && !vistos.has(i.id)) vistos.set(i.id, i); }
      if (aoProgresso) aoProgresso(vistos.size);
    };
    let secoes = [];
    if (cam.secao || (opcoes.secoes && info.secoes)) {
      await paginar('BoardSectionsResource', { board_id: info.id }, src, async (l) => { secoes = secoes.concat(l); }, fetchFn);
    }
    if (cam.secao) {
      const s = secoes.find((x) => x.slug === cam.secao || x.title === cam.secao);
      if (!s) throw new Error('seção não encontrada');
      await paginar('BoardSectionPinsResource', { section_id: s.id, page_size: PAGINA }, src + cam.secao + '/', junta(s.title), fetchFn);
      return { info: Object.assign({}, info, { nome: info.nome + ' - ' + s.title }), pins: [...vistos.values()] };
    }
    // pins soltos primeiro (sem as seções), depois cada seção com o nome dela
    await paginar('BoardFeedResource', { board_id: info.id, board_url: src, page_size: PAGINA, field_set_key: 'react_grid_pin', filter_section_pins: true, layout: 'default', sort: 'default' }, src, junta(''), fetchFn);
    for (const s of secoes) {
      await espera(PAUSA_MS);
      await paginar('BoardSectionPinsResource', { section_id: s.id, page_size: PAGINA }, src + (s.slug || '') + '/', junta(String(s.title || s.slug || 'Seção')), fetchFn);
    }
    return { info, pins: [...vistos.values()] };
  }

  /* ---------- perfil inteiro ---------- */
  async function infoPerfil(cam, fetchFn) {
    try {
      const rr = await recurso('UserResource', { username: cam.usuario, field_set_key: 'profile' }, '/' + cam.usuario + '/', fetchFn);
      const u = rr.data || {};
      return { id: 'perfil:' + cam.usuario, nome: String(u.full_name || u.username || cam.usuario), usuario: cam.usuario, pins: +u.pin_count || 0, pastas: +u.board_count || 0 };
    } catch (_) { return { id: 'perfil:' + cam.usuario, nome: cam.usuario, usuario: cam.usuario, pins: 0, pastas: 0 }; }
  }

  /**
   * Perfil inteiro. modo 'pastas': cada pasta do Pinterest vira uma subpasta (com as seções dentro);
   * modo 'todos': a lista "todos os pins" do perfil, tudo junto.
   */
  async function listarPerfil(cam, opcoes, aoProgresso, fetchFn) {
    const info = await infoPerfil(cam, fetchFn);
    const src = '/' + cam.usuario + '/';
    const vistos = new Map();
    if (opcoes.modo === 'todos') {
      await paginar('UserPinsResource', { username: cam.usuario, field_set_key: 'grid_item', is_own_profile_pins: true, page_size: PAGINA }, src + '_pins/', async (lista) => {
        for (const p of lista) { const i = infoDoPin(p, ''); if (i && !vistos.has(i.id)) vistos.set(i.id, i); }
        if (aoProgresso) aoProgresso(vistos.size);
      }, fetchFn);
      return { info: Object.assign({}, info, { nome: info.usuario }), pins: [...vistos.values()] };
    }
    let pastas = [];
    await paginar('BoardsResource', { username: cam.usuario, page_size: PAGINA, privacy_filter: 'all', sort: 'last_pinned_to', field_set_key: 'profile_grid_item', include_archived: true }, src, async (l) => { pastas = pastas.concat(l); }, fetchFn);
    pastas = pastas.filter((b) => b && b.id && (b.type === undefined || b.type === 'board'));
    if (!pastas.length) throw new Error('BoardsResource: nenhuma pasta encontrada');
    for (const b of pastas) {
      const ib = { id: String(b.id), nome: String(b.name || 'Pasta'), pins: +b.pin_count || 0, secoes: +b.section_count || 0, url: b.url || null };
      const camB = { usuario: cam.usuario, pasta: (b.url || '').split('/').filter(Boolean)[1] || ib.nome, secao: null };
      try { await pinsDaPasta(camB, ib, { secoes: opcoes.secoes !== false }, vistos, ib.nome, aoProgresso, fetchFn); }
      catch (e) { if (aoProgresso) aoProgresso(vistos.size, 'Pulei a pasta "' + ib.nome + '": ' + String(e.message || e).slice(0, 80)); }
      await espera(PAUSA_MS);
    }
    return { info: Object.assign({}, info, { nome: info.usuario, pastas: pastas.length }), pins: [...vistos.values()] };
  }

  /* ---------- plano B: rolar a página e coletar as imagens ---------- */
  async function listarRolando(aoProgresso) {
    const vistos = new Map();
    const coleta = () => {
      document.querySelectorAll('a[href*="/pin/"]').forEach((a) => {
        const m = /\/pin\/(\d+)/.exec(a.getAttribute('href') || '');
        const img = a.querySelector('img[src*="pinimg.com"]');
        if (!m || !img || vistos.has(m[1])) return;
        let src = img.getAttribute('src');
        const ss = img.getAttribute('srcset');
        if (ss) { const ult = ss.split(',').map((s) => s.trim().split(' ')[0]).filter(Boolean).pop(); if (ult) src = ult; }
        const orig = src.replace(/\/\d+x\d*\//, '/originals/');
        vistos.set(m[1], { id: m[1], url: orig, alt: src !== orig ? src : null, ext: extensao(orig), video: false, titulo: img.getAttribute('alt') || '', desc: '', link: '', cor: '', secao: '' });
      });
      if (aoProgresso) aoProgresso(vistos.size);
    };
    // desce aos poucos (o Pinterest só carrega o que chega perto da tela) e só desiste depois de ~3 min sem pin novo
    // no fim da página (pastas enormes demoram para carregar). O botão "Parar e baixar o que já achei" corta antes.
    let semNovo = 0, antes = 0;
    pararRolagem = false;
    while (semNovo < LIMITE_SEM_NOVO && !pararRolagem) {
      coleta();
      window.scrollBy(0, Math.round(window.innerHeight * 0.85));
      await espera(750);
      const noFim = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 50;
      if (vistos.size > antes) { antes = vistos.size; semNovo = 0; } else if (noFim) semNovo++;
    }
    coleta();
    return [...vistos.values()];
  }

  /* ---------- conversa com o popup ---------- */
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
      if (!msg || !msg.dudu) return;
      if (msg.dudu === 'info') {
        const cam = lerCaminho(location.pathname);
        if (!cam) { responder({ ok: false, motivo: 'nao-pasta' }); return; }
        if (cam.perfil) { infoPerfil(cam).then((info) => responder({ ok: true, cam, info })); return true; }
        infoPasta(cam).then((info) => responder({ ok: true, cam, info })).catch((e) => responder({ ok: true, cam, info: null, erro: String((e && e.message) || e).slice(0, 220) }));
        return true;
      }
      if (msg.dudu === 'pararRolagem') { pararRolagem = true; responder({ ok: true }); return; }
      if (msg.dudu === 'listar') {
        const cam = lerCaminho(location.pathname);
        if (!cam) { responder({ ok: false, motivo: 'nao-pasta' }); return; }
        responder({ ok: true });
        // o popup pode fechar e abrir de novo no meio: a listagem em andamento fica anotada (com a hora) no storage
        const prog = (n, aviso) => {
          try { chrome.runtime.sendMessage({ dudu: 'progresso-lista', n, aviso: aviso || '' }); } catch (_) {}
          try { chrome.storage.local.set({ listando: { n, t: Date.now(), nome: cam.perfil ? cam.usuario : cam.pasta } }); } catch (_) {}
        };
        prog(0);
        (async () => {
          let r, modo = 'api';
          let erroApi = '';
          try { r = cam.perfil ? await listarPerfil(cam, { secoes: msg.secoes !== false, modo: msg.modo }, prog) : await listarPins(cam, { secoes: msg.secoes !== false }, prog); }
          catch (e) {
            modo = 'rolando'; erroApi = String((e && e.message) || e).slice(0, 220);
            try { chrome.runtime.sendMessage({ dudu: 'rolando' }); } catch (_) {}
            prog(0);
            const pins = await listarRolando(prog);
            r = cam.perfil
              ? { info: { id: 'perfil:' + cam.usuario, nome: cam.usuario, pins: pins.length, secoes: 0 }, pins }
              : { info: { id: cam.usuario + '/' + cam.pasta, nome: cam.secao ? cam.pasta + ' - ' + cam.secao : cam.pasta, pins: pins.length, secoes: 0 }, pins };
          }
          try { chrome.storage.local.remove('listando'); } catch (_) {}
          // a lista vai em pedaços (50 mil pins numa mensagem só pesava demais no navegador)
          const sessao = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
          const LOTE = 1500;
          let lotes = 0;
          for (let k = 0; k < r.pins.length; k += LOTE) {
            await chrome.runtime.sendMessage({ dudu: 'lote', sessao, n: lotes++, pins: r.pins.slice(k, k + LOTE) });
          }
          chrome.runtime.sendMessage({ dudu: 'enfileirar', modo, erroApi, info: r.info, cam, sessao, lotes, total: r.pins.length, videos: msg.videos || 'capa', esperado: (!cam.secao && msg.secoes !== false && r.info && r.info.pins && !(cam.perfil && msg.modo !== 'todos')) ? r.info.pins : 0 });
        })().catch((e) => { try { chrome.storage.local.remove('listando'); chrome.runtime.sendMessage({ dudu: 'erro-lista', msg: String(e.message || e) }); } catch (_) {} });
        return;
      }
    });
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { lerCaminho, urlsDoPin, infoDoPin, extensao, recurso, paginar, infoPasta, listarPins, pastaNaPagina, listarPerfil, infoPerfil };
})();
