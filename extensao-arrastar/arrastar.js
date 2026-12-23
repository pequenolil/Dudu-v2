'use strict';
/*
 * Roda em toda página. Começou a arrastar uma imagem: o painel desliza na direita com as pastas da Galeria do
 * Du-Du e do Eagle. Soltou numa pasta: salva lá (com o link da página) e mostra um aviso com a miniatura.
 *   - No topo: a última pasta usada (área grande) e as recentes.
 *   - No fim: "+ Nova pasta" (solte ali, digite o nome, Enter).
 *   - Alt + botão direito numa imagem: abre o painel; é só clicar na pasta (como no Eagle).
 *   - Alt + arrastar: funciona em qualquer site, até nos que não deixam arrastar a imagem (Instagram, ArtStation…).
 *   - Sons gerados na hora (Web Audio, sem arquivos): "tic" ao passar nas pastas, "plim" ao salvar.
 * O painel vive num shadow DOM fechado: o CSS do site não mexe nele, e ele não mexe no site.
 * As pastas são buscadas antes (ao passar o mouse numa imagem), então o painel abre já pronto.
 */
(function () {
  if (window.__duduArrastar) return;
  window.__duduArrastar = true;

  const MIN_LADO = 90;   // imagem menor que isso (ícone, avatar) não abre o painel
  let host = null, raiz = null, atual = null, fecharT = null, ligado = true, sons = true, cache = null, cacheT = 0, modoClique = false;
  let recentes = [];     // [{ id, nome }]
  try {
    chrome.storage.local.get(['ligado', 'recentes', 'sons']).then((r) => { ligado = r.ligado !== false; sons = r.sons !== false; recentes = Array.isArray(r.recentes) ? r.recentes : []; });
    chrome.storage.onChanged.addListener((c) => {
      if (c.ligado) ligado = c.ligado.newValue !== false;
      if (c.sons) sons = c.sons.newValue !== false;
      if (c.recentes) recentes = c.recentes.newValue || [];
    });
  } catch (_) {}

  /* ---------- sons (sintetizados; nenhum arquivo é baixado) ---------- */
  let _ac = null;
  function ac() {
    if (!sons) return null;
    try { if (!_ac) _ac = new (window.AudioContext || window.webkitAudioContext)(); if (_ac.state === 'suspended') _ac.resume(); return _ac; } catch (_) { return null; }
  }
  function nota(c, freq, ini, dur, vol, tipo, freqFim) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = tipo || 'sine';
    o.frequency.setValueAtTime(freq, ini);
    if (freqFim) o.frequency.exponentialRampToValueAtTime(freqFim, ini + dur);
    g.gain.setValueAtTime(0.0001, ini);
    g.gain.exponentialRampToValueAtTime(vol, ini + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, ini + dur);
    o.connect(g).connect(c.destination);
    o.start(ini); o.stop(ini + dur + 0.02);
  }
  function ruido(c, ini, dur, vol, de, ate) {
    const n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = b; f.type = 'bandpass'; f.Q.value = 0.9;
    f.frequency.setValueAtTime(de, ini); f.frequency.exponentialRampToValueAtTime(ate, ini + dur);
    g.gain.setValueAtTime(vol, ini); g.gain.exponentialRampToValueAtTime(0.0001, ini + dur);
    s.connect(f).connect(g).connect(c.destination);
    s.start(ini);
  }
  const SOM = {
    abre() { const c = ac(); if (c) ruido(c, c.currentTime, 0.22, 0.05, 500, 2400); },                      // "fuuu" do painel entrando
    tic() { const c = ac(); if (c) nota(c, 2100, c.currentTime, 0.035, 0.025, 'sine'); },                   // passou por cima de uma pasta
    ok() {                                                                                                    // salvou: pop + duas notas subindo
      const c = ac(); if (!c) return; const t = c.currentTime;
      nota(c, 300, t, 0.09, 0.09, 'sine', 140);
      nota(c, 880, t + 0.02, 0.22, 0.10, 'triangle');
      nota(c, 1318.5, t + 0.10, 0.34, 0.09, 'triangle');
      nota(c, 2637, t + 0.10, 0.20, 0.015, 'sine');
    },
    erro() { const c = ac(); if (!c) return; const t = c.currentTime; nota(c, 220, t, 0.16, 0.07, 'triangle', 170); nota(c, 165, t + 0.12, 0.2, 0.06, 'triangle', 130); }
  };

  const CSS = `
  :host{all:initial}
  *{box-sizing:border-box}
  .p{position:fixed;top:12px;right:12px;bottom:12px;width:280px;z-index:2147483647;display:none;flex-direction:column;
     background:rgba(24,24,28,.985);color:#ececef;border:1px solid rgba(255,255,255,.11);border-radius:16px;
     box-shadow:0 24px 70px rgba(0,0,0,.55),0 0 0 1px rgba(0,0,0,.35);font:13px "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;
     overflow:hidden;will-change:transform;contain:layout paint;   /* sem backdrop-filter: o desfoque era refeito a cada quadro do arrasto (lag) */
     transform:translateX(calc(100% + 24px));opacity:0;transition:transform .26s cubic-bezier(.2,.9,.25,1.08),opacity .18s ease}
  .p.on{transform:none;opacity:1}
  .h{display:flex;align-items:center;gap:9px;padding:13px 14px 11px;font-weight:650;letter-spacing:.01em}
  .h i{width:18px;height:18px;border-radius:6px;background:linear-gradient(135deg,#d97757,#f2b38f);box-shadow:0 2px 8px rgba(217,119,87,.45)}
  .h b{flex:1}
  .h .x{all:unset;cursor:pointer;color:#8a8a94;font-size:15px;padding:2px 6px;border-radius:6px}
  .h .x:hover{background:rgba(255,255,255,.08);color:#fff}
  .l{flex:1;overflow:auto;padding:2px 8px 8px}
  .l::-webkit-scrollbar{width:8px}.l::-webkit-scrollbar-thumb{background:rgba(255,255,255,.14);border-radius:8px}
  .g{font-size:10.5px;font-weight:700;color:#8a8a94;text-transform:uppercase;letter-spacing:.07em;margin:12px 8px 5px}
  .d{position:relative;display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:10px;margin:2px 0;cursor:copy;
     border:1px solid transparent;transition:background .12s ease,border-color .12s ease,transform .14s cubic-bezier(.2,.9,.3,1.3)}
  .d span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .d svg{width:16px;height:16px;flex:none;fill:none;stroke:#8a8a94;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;transition:stroke .12s}
  .d em{font-style:normal;font-size:10.5px;color:#7c7c86}
  .d:hover,.d.alvo{background:rgba(217,119,87,.16);border-color:rgba(217,119,87,.55)}
  .d.alvo{transform:scale(1.025);background:rgba(217,119,87,.26)}
  .d.alvo svg,.d:hover svg{stroke:#ffb59a}
  .d.ok{animation:okp .55s ease}
  @keyframes okp{0%{background:rgba(111,191,115,.5);border-color:#6fbf73;transform:scale(1.04)}100%{background:transparent;border-color:transparent;transform:none}}
  .ult{margin:4px 0 6px;padding:16px 12px;border-radius:12px;border:1.5px dashed rgba(217,119,87,.55);background:rgba(217,119,87,.07);justify-content:center;text-align:center;flex-direction:column;gap:4px}
  .ult span{flex:none;font-weight:650;font-size:13.5px;max-width:100%}
  .ult em{text-transform:uppercase;letter-spacing:.06em}
  .ult svg{width:22px;height:22px}
  .nova{margin-top:8px;border:1.5px dashed rgba(255,255,255,.16);color:#b8b8c0}
  .nova svg{stroke:#b8b8c0}
  .campo{display:flex;flex-direction:column;gap:8px;padding:12px;margin:8px 0;border-radius:12px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1)}
  .campo input,.campo select{all:unset;background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.16);border-radius:8px;padding:8px 10px;color:#fff;font:13px "Segoe UI",system-ui,sans-serif}
  .campo input:focus{border-color:#d97757}
  .campo small{color:#8a8a94}
  .v{padding:16px 12px;color:#9a9aa3;line-height:1.55}
  .t{position:fixed;left:50%;bottom:26px;z-index:2147483647;display:flex;align-items:center;gap:11px;
     background:rgba(24,24,28,.97);color:#ececef;border:1px solid rgba(255,255,255,.13);border-radius:13px;padding:8px 14px 8px 8px;
     font:13px "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;box-shadow:0 14px 40px rgba(0,0,0,.45);
     opacity:0;transform:translate(-50%,14px) scale(.97);transition:opacity .2s ease,transform .26s cubic-bezier(.2,.9,.25,1.15);pointer-events:none}
  .t.on{opacity:1;transform:translate(-50%,0)}
  .t img{width:38px;height:38px;object-fit:cover;border-radius:8px;background:#333}
  .t.sem img{display:none}.t.sem{padding-left:14px}
  .t.er{border-color:#ee7b72}
  .t .ck{color:#6fbf73;font-weight:700}
  .fant{position:fixed;left:0;top:0;z-index:2147483647;width:84px;height:84px;border-radius:12px;object-fit:cover;pointer-events:none;
     box-shadow:0 10px 30px rgba(0,0,0,.5);opacity:.88;display:none;will-change:transform}
  `;
  const IC = {
    pasta: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    eagle: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.5c1.5-3 5-4 7-2"/></svg>',
    mais: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    alvo: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 19h14"/></svg>',
    rel: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>'
  };

  function garante() {
    if (host && host.isConnected) return;
    host = document.createElement('dudu-arrastar');
    raiz = host.attachShadow({ mode: 'closed' });
    raiz.innerHTML = '<style>' + CSS + '</style><div class="p" id="p"><div class="h"><i></i><b>Soltar no Du-Du</b><button class="x" id="x" title="Fechar">✕</button></div><div class="l" id="l"></div></div><div class="t sem" id="t"><img id="ti" alt=""><div id="tt"></div></div><img class="fant" id="fant" alt="">';
    (document.documentElement || document.body).appendChild(host);
    $('x').addEventListener('click', () => { atual = null; fecha(0); });
    $('l').addEventListener('click', (e) => { if (!modoClique) return; const d = e.target.closest('.d'); if (d) escolhe(d); });
    $('l').addEventListener('mouseover', (e) => { if (!modoClique) return; const d = e.target.closest('.d'); if (d && d !== _ultHover) { _ultHover = d; SOM.tic(); } });
  }
  let _ultHover = null;
  const $ = (id) => raiz.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- aviso com miniatura ---------- */
  let _toastT = null;
  function toast(msg, erro, miniatura) {
    garante();
    const t = $('t');
    $('tt').innerHTML = msg;
    if (miniatura && /^(https?:|data:image)/.test(miniatura)) { $('ti').src = miniatura; t.className = 't' + (erro ? ' er' : ''); }
    else t.className = 't sem' + (erro ? ' er' : '');
    requestAnimationFrame(() => t.classList.add('on'));
    clearTimeout(_toastT); _toastT = setTimeout(() => t.classList.remove('on'), erro ? 4200 : 2600);
  }

  /* ---------- pastas (buscadas antes, para o painel abrir pronto) ---------- */
  /* aba aberta antes de a extensão ser atualizada: o script antigo perde a ligação com ela */
  const orfao = () => { try { return !chrome.runtime || !chrome.runtime.id; } catch (_) { return true; } };
  const ORFAO = { ok: false, msg: 'A extensão foi atualizada. Recarregue esta página (F5) para ver as pastas novas.' };
  function buscaPastas(forcar) {
    if (orfao()) { cache = ORFAO; return Promise.resolve(ORFAO); }
    if (!forcar && cache && Date.now() - cacheT < 15000) return Promise.resolve(cache);
    return chrome.runtime.sendMessage({ dudu: 'destinos', forcar: !!forcar }).then((d) => { cache = d; cacheT = Date.now(); return d; }).catch(() => (orfao() ? (cache = ORFAO) : cache));
  }
  /* o Du-Du com o painel de arrastar ligado: ele mostra as pastas (na borda da tela) e a extensão só conta o que sabe da imagem */
  let _painelDudu = false, _ctxEnviado = false;
  function leModo() { if (orfao()) return; chrome.runtime.sendMessage({ dudu: 'modo' }).then((r) => { _painelDudu = !!(r && r.painel); }).catch(() => {}); }
  leModo();
  let _pre = 0;
  document.addEventListener('mouseover', (e) => {
    if (!ligado || e.target.tagName !== 'IMG' || Date.now() - _pre < 20000) return;
    if (pequena(e.target)) return;
    _pre = Date.now(); leModo(); buscaPastas(false);   // sem forçar: o background guarda a lista por 2 min (antes refazia tudo, até o menu)
  }, { passive: true, capture: true });

  let _desenhado = '';
  function desenha(d) {
    const l = $('l');
    const chave = JSON.stringify([d, recentes]);
    if (chave === _desenhado && l.firstChild) return;   // mesma lista: não refaz o painel no meio do arrasto
    _desenhado = chave;
    if (!d) { l.innerHTML = '<div class="v">Carregando pastas…</div>'; return; }
    if (!d.ok) { l.innerHTML = '<div class="v">' + esc(d.msg || 'O Du-Du não respondeu.') + '</div>'; return; }
    const todos = new Map();
    d.galeria.forEach((f) => todos.set(f.id, f));
    if (d.eagle && d.eagle.online) d.eagle.pastas.forEach((f) => todos.set(f.id, f));
    const valido = recentes.filter((r) => todos.has(r.id));
    const linha = (f) => '<div class="d" data-id="' + esc(f.id) + '" style="padding-left:' + (10 + (f.nivel || 0) * 14) + 'px">' + (String(f.id).startsWith('e:') ? IC.eagle : IC.pasta) + '<span>' + esc(f.nome) + '</span></div>';
    let h = '';
    if (valido.length) {
      const u = valido[0];
      h += '<div class="d ult" data-id="' + esc(u.id) + '">' + IC.alvo + '<em>Última pasta</em><span>' + esc(todos.get(u.id).nome) + '</span></div>';
      if (valido.length > 1) h += '<div class="g">Recentes</div>' + valido.slice(1, 5).map((r) => '<div class="d" data-id="' + esc(r.id) + '">' + IC.rel + '<span>' + esc(todos.get(r.id).nome) + '</span></div>').join('');
    }
    if (d.galeria.length) h += '<div class="g">Galeria</div>' + d.galeria.map(linha).join('');
    if (d.eagle && d.eagle.online && d.eagle.pastas.length) h += '<div class="g">Eagle' + (d.eagle.biblioteca ? ' · ' + esc(d.eagle.biblioteca) : '') + '</div>' + d.eagle.pastas.map(linha).join('');
    if (!d.galeria.length && !(d.eagle && d.eagle.online && d.eagle.pastas.length)) h += '<div class="v">Nenhuma pasta ainda. Crie uma pasta no Windows e adicione na Galeria do Du-Du (botão + em "Minhas pastas").</div>';
    if (d.galeria.length) h += '<div class="d nova" data-id="__nova">' + IC.mais + '<span>Nova pasta…</span></div>';
    l.innerHTML = h;
  }

  function abre(clique) {
    garante();
    clearTimeout(fecharT);
    modoClique = !!clique;
    _ultHover = null;
    const p = $('p');
    p.querySelector('.h b').textContent = clique ? 'Salvar no Du-Du' : 'Soltar no Du-Du';
    const jaAberto = p.classList.contains('on');
    p.style.display = 'flex';
    desenha(cache);
    requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add('on')));
    if (!jaAberto) SOM.abre();
    const velho = !cache || Date.now() - cacheT > 15000;
    if (velho) buscaPastas(true).then((d) => { if (p.style.display !== 'none' && !raiz.querySelector('.campo')) desenha(d); });   // (o "on" só entra no próximo quadro)
  }
  function fecha(atraso) {
    clearTimeout(fecharT);
    fecharT = setTimeout(() => {
      if (!raiz) return;
      const p = $('p'); p.classList.remove('on'); modoClique = false;
      setTimeout(() => { if (!p.classList.contains('on')) p.style.display = 'none'; }, 280);
    }, atraso || 0);
  }

  /* ---------- a imagem arrastada ---------- */
  function maiorDoSrcset(img) {
    const ss = img.getAttribute('srcset');
    if (!ss) return null;
    let melhor = null, mv = 0;
    for (const parte of ss.split(',')) {
      const [u, d] = parte.trim().split(/\s+/);
      const v = parseFloat(d) || 1;
      if (u && v >= mv) { mv = v; melhor = u; }
    }
    try { return melhor ? new URL(melhor, location.href).href : null; } catch (_) { return null; }
  }
  /* carregamento preguiçoso: o src ainda é um quadradinho (gif 1x1, svg) e a imagem de verdade está num data-* */
  const PLACEHOLDER = /^data:image\/(gif|svg)|^data:,|\/(blank|spacer|pixel|placeholder|lazy)[\w-]*\.(gif|png|svg)/i;
  function srcDe(img) {
    const cur = img.currentSrc || img.src || '';
    if (cur && !PLACEHOLDER.test(cur)) return cur;
    for (const a of ['data-src', 'data-original', 'data-lazy-src', 'data-full', 'data-url', 'data-srcset']) {
      let v = img.getAttribute && img.getAttribute(a);
      if (!v) continue;
      if (a === 'data-srcset') v = v.split(',').pop().trim().split(/\s+/)[0];
      try { return new URL(v, location.href).href; } catch (_) {}
    }
    return cur;
  }
  /* Google Imagens / Bing: a miniatura é pequena; o link em volta tem o endereço da imagem original */
  function originalDoLink(img) {
    try {
      const a = img.closest && img.closest('a[href]');
      if (!a) return null;
      const u = new URL(a.getAttribute('href'), location.href);
      const v = u.searchParams.get('imgurl') || u.searchParams.get('mediaurl');
      return v && /^https?:/.test(v) ? v : null;
    } catch (_) { return null; }
  }
  /* o maior entre o tamanho real e o mostrado: com carregamento preguiçoso o real ainda é 1x1 */
  function pequena(img) { const w = Math.max(img.naturalWidth || 0, img.width || 0), h = Math.max(img.naturalHeight || 0, img.height || 0); return w && h && w < MIN_LADO && h < MIN_LADO; }
  function imagemDe(alvo, dt) {
    let img = alvo && alvo.nodeType === 1 ? (alvo.tagName === 'IMG' ? alvo : (alvo.closest && alvo.closest('a') ? alvo.closest('a').querySelector('img') : null)) : null;
    if (!img && alvo && alvo.querySelector) img = alvo.querySelector('img');
    if (img) { if (pequena(img)) return null; const src = srcDe(img); return { url: originalDoLink(img) || maiorDoSrcset(img) || src, mini: src, titulo: img.alt || img.title || document.title }; }
    const lista = dt && dt.getData && dt.getData('text/uri-list');
    if (lista && /\.(png|jpe?g|gif|webp|avif|bmp)(\?|#|$)/i.test(lista.split('\n')[0])) { const u = lista.split('\n')[0].trim(); return { url: u, mini: u, titulo: document.title }; }
    return null;
  }

  /* Sites como o Instagram cobrem a foto com uma camada transparente: o clique cai na camada. Procura a imagem
   * que está embaixo do mouse, atravessando as camadas; aceita também imagem de fundo (CSS) de um bloco grande. */
  function imagemNoPonto(x, y) {
    let pilha = [];
    try { pilha = document.elementsFromPoint(x, y); } catch (_) { return null; }
    for (const el of pilha.slice(0, 15)) {
      if (host && (el === host || host.contains(el))) continue;
      if (el.tagName === 'IMG') { const im = imagemDe(el, null); if (im) return im; continue; }
      if (el.tagName === 'PICTURE') { const i = el.querySelector('img'); if (i) { const im = imagemDe(i, null); if (im) return im; } }
      let bg = '';
      try { bg = getComputedStyle(el).backgroundImage || ''; } catch (_) {}
      const m = /url\(["']?([^"')]+)["']?\)/.exec(bg);
      if (m && !/^data:image\/svg/.test(m[1])) {
        const r = el.getBoundingClientRect();
        if (r.width >= MIN_LADO * 1.5 && r.height >= MIN_LADO * 1.5) { try { const u = new URL(m[1], location.href).href; return { url: u, mini: u, titulo: document.title }; } catch (_) {} }
      }
    }
    return null;
  }

  /* ---------- de onde veio: link do post e quem postou ----------
   * Na timeline, o link da página é "x.com/home" — não serve. Procura o post em volta da imagem. */
  function origemDe(el) {
    const o = { link: '', artista: '', nome: '', perfil: '', titulo: '' };
    try {
      const h = location.hostname.replace(/^(www|mobile|m)\./, '');
      const caminho = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '');
      const e = el && el.nodeType === 1 ? el : null;
      if (/^(x|twitter)\.com$/.test(h)) {
        const art = e && e.closest('article');
        let href = '';
        if (art) { const t = art.querySelector('a[href*="/status/"] time'); const a = t ? t.closest('a') : art.querySelector('a[href*="/status/"]'); href = a ? a.getAttribute('href') : ''; }
        if (!href) { const m = /^\/[^/]+\/status\/\d+/.exec(location.pathname); if (m) href = m[0]; }   // tweet aberto / foto em tela cheia
        const m = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/.exec(caminho(href));
        if (m) { o.link = 'https://x.com/' + m[1] + '/status/' + m[2]; o.artista = '@' + m[1]; o.titulo = '@' + m[1] + ' ' + m[2]; }
        let bloco = art && art.querySelector('[data-testid="User-Name"]');
        const citado = e && e.closest('div[role="link"]');   // imagem de um tweet citado: o artista é o de dentro
        if (art && citado && art.contains(citado)) {
          const un = citado.querySelector('[data-testid="User-Name"]');
          const q = un && /@([A-Za-z0-9_]{1,15})/.exec(un.textContent || '');
          if (q) { o.artista = '@' + q[1]; o.titulo = '@' + q[1] + (m ? ' ' + m[2] : ''); bloco = un; }
        }
        if (bloco) { const sp = bloco.querySelector('span'); const t = sp && sp.textContent.trim(); if (t && !t.startsWith('@')) o.nome = t.slice(0, 80); }
        if (o.artista) o.perfil = 'https://x.com/' + o.artista.slice(1);
      } else if (h === 'instagram.com') {
        const art = (e && e.closest('article')) || null;
        const a = (art || document).querySelector('a[href*="/p/"], a[href*="/reel/"]');
        const m = /\/(p|reel)\/([\w-]+)/.exec(a ? a.getAttribute('href') : location.pathname) || /\/(p|reel)\/([\w-]+)/.exec(location.pathname);
        if (m) o.link = 'https://www.instagram.com/' + m[1] + '/' + m[2] + '/';
        const cab = (art || document).querySelector('header a[href^="/"]');
        const u = cab ? (cab.getAttribute('href') || '').split('/').filter(Boolean)[0] : '';
        if (u && /^[\w.]{1,30}$/.test(u) && !/^(explore|reels?|stories|p|direct|accounts)$/.test(u)) { o.artista = '@' + u; o.perfil = 'https://www.instagram.com/' + u + '/'; }
        if (o.artista) o.titulo = o.artista + (m ? ' ' + m[2] : '');
      } else if (/(^|\.)pinterest\./.test(h)) {
        const a = e && e.closest('a[href*="/pin/"]');
        const m = /\/pin\/(\d+)/.exec(a ? a.getAttribute('href') : location.pathname);
        if (m) o.link = 'https://www.pinterest.com/pin/' + m[1] + '/';
      } else if (/(^|\.)deviantart\.com$/.test(h)) {
        const a = e && e.closest('a[href*="/art/"]');
        const href = a ? a.href : location.href;
        const m = /deviantart\.com\/([\w-]+)\/art\/([\w-]+)/.exec(href);
        if (m) { o.link = href.split(/[?#]/)[0]; o.artista = '@' + m[1]; o.perfil = 'https://www.deviantart.com/' + m[1]; o.titulo = m[2].replace(/-\d+$/, '').replace(/-/g, ' '); }
      } else if (/(^|\.)artstation\.com$/.test(h)) {
        const a = e && e.closest('a[href*="/artwork/"]');
        if (a) o.link = a.href.split(/[?#]/)[0]; else if (/\/artwork\//.test(location.pathname)) o.link = location.href.split(/[?#]/)[0];
      }
    } catch (_) {}
    return o;
  }
  let _ultCtx = null;   // última origem do botão direito (para o "Salvar no Du-Du" do menu)
  document.addEventListener('contextmenu', (e) => { _ultCtx = { t: Date.now(), o: origemDe(e.target) }; }, true);

  async function dataUrlDeBlob(url) {
    const r = await fetch(url); const b = await r.blob();
    return await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); });
  }

  /* ---------- salvar ---------- */
  async function guardaRecente(id, nome) {
    recentes = [{ id, nome }].concat(recentes.filter((r) => r.id !== id)).slice(0, 8);
    try { await chrome.storage.local.set({ recentes }); } catch (_) {}
  }
  async function salvaEm(destino, nome, im, elemento) {
    if (elemento) { elemento.classList.remove('ok'); void elemento.offsetWidth; elemento.classList.add('ok'); }
    toast('Salvando em <b>' + esc(nome) + '</b>…', false, im.mini);
    let dataUrl = null;
    try {
      if (/^data:image\//.test(im.url)) dataUrl = im.url;
      else if (/^blob:/.test(im.url)) dataUrl = await dataUrlDeBlob(im.url);
    } catch (_) {}
    const o = im.origem || {};
    const r = await chrome.runtime.sendMessage({ dudu: 'salvar', destino, url: im.url, dataUrl, pagina: o.link || location.href, titulo: o.titulo || im.titulo, artista: o.artista, artistaNome: o.nome, perfil: o.perfil }).catch((err) => ({ ok: false, msg: String((err && err.message) || err) }));
    if (r && r.ok) { guardaRecente(destino, nome); SOM.ok(); toast('<span class="ck">✓</span> Salvo em <b>' + esc(nome) + '</b>' + (o.artista ? ' · ' + esc(o.artista) : ''), false, im.mini); }
    else { SOM.erro(); toast(esc((r && r.msg) || 'Não deu certo.'), true, im.mini); }
  }

  /* "+ Nova pasta": o painel fica aberto com um campo para o nome */
  function pedeNomeNovaPasta(im) {
    const l = $('l');
    const d = cache && cache.ok ? cache : { galeria: [] };
    const opcoes = d.galeria.map((f) => '<option value="' + esc(f.id) + '">' + '\u2003'.repeat(f.nivel) + esc(f.nome) + '</option>').join('');
    l.insertAdjacentHTML('afterbegin', '<div class="campo"><b>Nova pasta</b><input id="nn" placeholder="Nome da pasta" maxlength="60" autocomplete="off"><small>Dentro de:</small><select id="np">' + opcoes + '</select><small>Enter cria a pasta e salva a imagem nela · Esc cancela</small></div>');
    l.scrollTop = 0;
    clearTimeout(fecharT);
    const inp = raiz.getElementById('nn');
    setTimeout(() => inp.focus(), 30);
    inp.addEventListener('keydown', async (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { raiz.querySelector('.campo').remove(); fecha(0); return; }
      if (e.key !== 'Enter' || !inp.value.trim()) return;
      inp.disabled = true;
      const r = await chrome.runtime.sendMessage({ dudu: 'novaPasta', pai: raiz.getElementById('np').value, nome: inp.value.trim() }).catch(() => null);
      if (!r || !r.ok) { inp.disabled = false; SOM.erro(); toast(esc((r && r.msg) || 'Não consegui criar a pasta.'), true); return; }
      raiz.querySelector('.campo').remove();
      fecha(0);
      cache = null; buscaPastas(true);
      salvaEm(r.id, r.nome, im, null);
    });
  }

  function escolhe(d) {
    const im = atual; atual = null;
    if (!im) return;
    if (d.dataset.id === '__nova') { pedeNomeNovaPasta(im); return; }
    fecha(420);
    salvaEm(d.dataset.id, d.querySelector('span').textContent, im, d);
  }

  /* ---------- arrastar ---------- */
  /* na window (captura): roda antes dos sites que param os eventos de arrastar no document */
  window.addEventListener('dragstart', (e) => {
    if (!ligado || (host && e.composedPath().includes(host))) return;
    const im = imagemDe(e.target, e.dataTransfer) || imagemNoPonto(e.clientX, e.clientY);
    if (!im || !im.url) return;
    im.origem = origemDe(e.target);
    const o = im.origem || {};
    _ctxEnviado = true;
    if (!orfao()) chrome.runtime.sendMessage({ dudu: 'contexto', url: im.url, pagina: o.link || location.href, titulo: o.titulo || im.titulo, artista: o.artista, artistaNome: o.nome, perfil: o.perfil }).catch(() => {});
    if (_painelDudu) return;   // quem mostra as pastas é o painel do Du-Du
    atual = im;
    abre(false);
  }, true);
  window.addEventListener('dragend', () => {
    if (_ctxEnviado && !orfao()) chrome.runtime.sendMessage({ dudu: 'contexto', fim: true }).catch(() => {});
    _ctxEnviado = false;
    setTimeout(() => { if (!modoClique && !(raiz && raiz.querySelector('.campo'))) { atual = null; fecha(300); } }, 60);
  }, true);

  /* durante o arrasto, o navegador nem sempre aponta o painel como alvo do evento (shadow DOM):
   * a decisão é pela posição do mouse */
  function sobrePainel(e) {
    if (!raiz) return false;
    const p = $('p'); if (!p || !p.classList.contains('on')) return false;
    const r = p.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }
  function alvoDe(e) {
    const el = (raiz.elementFromPoint && raiz.elementFromPoint(e.clientX, e.clientY)) || null;
    const d = el && el.closest ? el.closest('.d') : null;
    if (d) return d;
    for (const x of raiz.querySelectorAll('.d')) { const r = x.getBoundingClientRect(); if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return x; }
    return null;
  }
  let marcado = null, rolagem = 0, rolaRaf = null;
  function rola() {
    if (!rolagem || !raiz) { rolaRaf = null; return; }
    $('l').scrollTop += rolagem;
    rolaRaf = requestAnimationFrame(rola);
  }
  /* marca a pasta embaixo do mouse e rola o painel perto das bordas; false = fora do painel */
  function marcaAlvo(e) {
    if (!atual || !sobrePainel(e)) { if (marcado) { marcado.classList.remove('alvo'); marcado = null; } rolagem = 0; return false; }
    const d = alvoDe(e);
    if (d !== marcado) { if (marcado) marcado.classList.remove('alvo'); marcado = d; if (d) { d.classList.add('alvo'); SOM.tic(); } }
    // rolagem suave perto das bordas, mais rápida quanto mais perto
    const r = $('l').getBoundingClientRect(), zona = 56;
    if (e.clientY < r.top + zona) rolagem = -Math.ceil(((r.top + zona - e.clientY) / zona) * 14);
    else if (e.clientY > r.bottom - zona) rolagem = Math.ceil(((e.clientY - (r.bottom - zona)) / zona) * 14);
    else rolagem = 0;
    if (rolagem && !rolaRaf) rolaRaf = requestAnimationFrame(rola);
    return true;
  }
  /* o dragover chega ~60x por segundo: no máximo um cálculo por quadro (antes cada evento media o painel todo) */
  let _ultOver = null, _overRaf = 0;
  window.addEventListener('dragover', (e) => {
    if (!atual) return;
    if (sobrePainel(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
    _ultOver = { clientX: e.clientX, clientY: e.clientY };
    if (!_overRaf) _overRaf = requestAnimationFrame(() => { _overRaf = 0; if (_ultOver) marcaAlvo(_ultOver); });
  }, true);
  window.addEventListener('drop', (e) => {
    if (!atual || !sobrePainel(e)) return;
    e.preventDefault(); e.stopPropagation();
    rolagem = 0;
    const d = alvoDe(e);
    if (marcado) { marcado.classList.remove('alvo'); marcado = null; }
    if (!d) { atual = null; fecha(150); return; }
    escolhe(d);
  }, true);

  /* ---------- X/Twitter: arrastar a foto aberta em tela cheia (23/12) ----------
   * Na foto aberta, o X segura o mousedown (é o gesto de passar de foto com o mouse) e o arraste normal nem começa:
   * só com Alt + a extensão. Ali, o mousedown na foto não chega ao X e a foto vira arrastável de verdade: dá para
   * soltar no PureRef, no Explorer, na Galeria… Passar de foto continua pelas setas do teclado e pelos botões < >. */
  const _noX = /^(?:www\.|mobile\.)?(?:x|twitter)\.com$/.test(location.hostname);
  const _fotoAberta = (e) => {
    if (!_noX || !ligado || e.button !== 0 || e.altKey) return null;
    const t = e.target;
    if (!t || !t.closest || !t.closest('[aria-modal="true"]')) return null;   // só a foto aberta (na timeline já arrasta)
    const im = imagemDe(t, null) || imagemNoPonto(e.clientX, e.clientY);
    if (!im || !/pbs\.twimg\.com\/media\//.test(im.url || '')) return null;
    return im;
  };
  const _orig = (u) => { try { const x = new URL(u); if (x.searchParams.has('name')) x.searchParams.set('name', 'orig'); return x.href; } catch (_) { return u; } };
  let _xArr = null;
  const _seguraX = (e) => {
    const im = _fotoAberta(e); if (!im) return;
    e.stopPropagation();   // o X não vê o mousedown (não bloqueia o arraste); o nosso dragstart e os da página seguem
    const t = e.target;
    if (t.draggable !== true) { try { t.draggable = true; t.style.webkitUserDrag = 'element'; } catch (_) {} }
    _xArr = { el: t, url: _orig(im.url), mini: im.mini };
  };
  window.addEventListener('pointerdown', _seguraX, true);
  window.addEventListener('mousedown', _seguraX, true);
  window.addEventListener('dragstart', (e) => {
    if (!_xArr || e.target !== _xArr.el) return;
    const a = _xArr; _xArr = null;
    e.stopPropagation();   // os dragstart do X (que cancelam) não rodam; o nosso, na janela, já rodou
    if (e.target.tagName === 'IMG' || !e.dataTransfer) return;   // <img>: o navegador já leva a imagem
    /* camada por cima da foto: monta o que o navegador mandaria para uma <img> (o arquivo inteiro, em tamanho original) */
    try {
      const nome = (new URL(a.url).pathname.split('/').pop() || 'imagem') + '.' + ((new URL(a.url).searchParams.get('format')) || 'jpg');
      e.dataTransfer.effectAllowed = 'copy';
      e.dataTransfer.setData('text/uri-list', a.url);
      e.dataTransfer.setData('text/plain', a.url);
      e.dataTransfer.setData('text/html', '<img src="' + a.url.replace(/"/g, '&quot;') + '">');
      e.dataTransfer.setData('DownloadURL', 'image/' + (/png$/.test(nome) ? 'png' : 'jpeg') + ':' + nome + ':' + a.url);
      const fant = new Image(); fant.src = a.mini; e.dataTransfer.setDragImage(fant, 20, 20);
    } catch (_) {}
  }, true);
  window.addEventListener('mouseup', () => { _xArr = null; }, true);

  /* ---------- Alt + arrastar: o arrasto é nosso (funciona onde o site não deixa arrastar a imagem) ---------- */
  let _pd = null, _suprimeClique = 0;
  window.addEventListener('mousedown', (e) => {
    if (!ligado || !e.altKey || e.button !== 0 || (host && e.composedPath().includes(host))) return;
    const im = imagemDe(e.target, null) || imagemNoPonto(e.clientX, e.clientY);
    if (!im || !im.url) return;
    im.origem = origemDe(e.target);
    e.preventDefault(); e.stopPropagation();
    _pd = { im, x0: e.clientX, y0: e.clientY, ativo: false };
  }, true);
  window.addEventListener('mousemove', (e) => {
    if (!_pd) return;
    if (!_pd.ativo) {
      if (Math.hypot(e.clientX - _pd.x0, e.clientY - _pd.y0) < 6) return;
      _pd.ativo = true; atual = _pd.im; abre(false);
      const f = $('fant'); f.src = _pd.im.mini; f.style.display = 'block';
    }
    e.preventDefault();
    $('fant').style.transform = 'translate(' + (e.clientX + 14) + 'px,' + (e.clientY + 14) + 'px)';
    marcaAlvo(e);
  }, true);
  window.addEventListener('mouseup', (e) => {
    if (!_pd) return;
    const pd = _pd; _pd = null;
    if (raiz) $('fant').style.display = 'none';
    if (!pd.ativo) return;
    e.preventDefault(); e.stopPropagation(); _suprimeClique = Date.now();
    rolagem = 0;
    const d = sobrePainel(e) ? alvoDe(e) : null;
    if (marcado) { marcado.classList.remove('alvo'); marcado = null; }
    if (!d) { atual = null; fecha(150); return; }
    escolhe(d);
  }, true);
  window.addEventListener('click', (e) => { if (Date.now() - _suprimeClique < 400) { e.preventDefault(); e.stopPropagation(); } }, true);   // o clique que vem depois do soltar não abre o link da imagem

  /* ---------- Alt + botão direito: abre o painel para clicar na pasta ---------- */
  document.addEventListener('contextmenu', (e) => {
    if (!ligado || !e.altKey) return;
    const im = imagemDe(e.target, null) || imagemNoPonto(e.clientX, e.clientY);
    if (!im || !im.url) return;
    im.origem = origemDe(e.target);
    e.preventDefault();
    atual = im;
    abre(true);
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modoClique) { atual = null; fecha(0); } }, true);

  chrome.runtime.onMessage.addListener((m, _s, responder) => {
    if (m && m.dudu === 'origem') { responder(_ultCtx && Date.now() - _ultCtx.t < 60000 ? _ultCtx.o : null); return; }
    if (m && m.dudu === 'aviso' && m.msg) { if (m.ok && !/Salvando/.test(m.msg)) SOM.ok(); else if (!m.ok) SOM.erro(); toast(esc(m.msg), !m.ok); } });

  if (typeof module !== 'undefined' && module.exports) module.exports = { imagemDe, maiorDoSrcset, origemDe, srcDe, originalDoLink, pequena };
})();
