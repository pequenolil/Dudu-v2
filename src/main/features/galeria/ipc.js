'use strict';
/**
 * @module galeria/ipc
 * @description Canais da janela da Galeria (galeria.html). Registrado pelo ipc-registry.
 *   invoke 'galeria:<acao>'  e  send 'galeria:arrastar' (arrastar imagens para fora: PureRef, Clip Studio, Explorer...).
 *   push   'galeria:mudou'   (itens/progresso/eagle mudaram)  e  'galeria:consulta' (a barra pediu uma busca).
 */
const { ipcMain, dialog, shell, clipboard, nativeImage, BrowserWindow } = require('electron');
const path = require('path');

function register(windows) {
  const gal = require('./index');
  const marcador = require('./marcador');
  const eagle = require('../eagle-bridge');

  const h = (canal, fn) => {
    try { ipcMain.removeHandler(canal); } catch (_) {}
    ipcMain.handle(canal, async (_e, ...a) => {
      try { return await fn(...a); }
      catch (e) { console.error('[galeria]', canal, e && e.message); return { ok: false, msg: 'Deu erro na galeria: ' + String((e && e.message) || e).slice(0, 140) }; }
    });
  };

  h('galeria:estado', () => gal.estado());
  h('galeria:buscar', (q) => gal.buscar(q || {}));
  h('galeria:item', (id) => gal.item(String(id || '')));
  h('galeria:salvar', (id, patch) => gal.salvar(String(id || ''), patch || {}));
  h('galeria:explorar', (id, vistos) => gal.explorar(String(id || ''), Array.isArray(vistos) ? vistos.slice(-200) : []));
  h('galeria:parecidas', (id, lim) => gal.parecidas(String(id || ''), Math.max(1, Math.min(300, Math.round(+lim) || 300))));
  h('galeria:duplicadas', () => gal.duplicadas());
  h('galeria:consultaInicial', () => windows.galeriaConsultaInicial());
  h('galeria:extraInicial', () => (windows.galeriaExtraInicial ? windows.galeriaExtraInicial() : null));
  h('galeria:reindexar', () => gal.reindexar());
  h('galeria:pausarLeitura', (on) => gal.pausarLeitura(!!on));   // (antes o 1º argumento era tratado como o evento e o Pausar nunca pausava)   // faixa "Lendo suas pastas…": pausar/continuar
  h('galeria:removerPasta', (p) => gal.removerPasta(p));
  h('galeria:mudarPasta', async (antiga) => {   // botão "mudou de lugar" da pasta: escolhe onde ela está agora
    const win = BrowserWindow.getFocusedWindow() || windows.getGaleria();
    const r = await dialog.showOpenDialog(win, { title: 'Onde está a pasta “' + path.basename(String(antiga || '')) + '” agora?', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths.length) return { ok: false, cancelado: true };
    return gal.mudarPasta(antiga, r.filePaths[0]);
  });
  h('galeria:adicionarPasta', async () => {
    const win = BrowserWindow.getFocusedWindow() || windows.getGaleria();
    const r = await dialog.showOpenDialog(win, { title: 'Escolha pastas de imagens para a galeria', properties: ['openDirectory', 'multiSelections'] });
    if (r.canceled || !r.filePaths.length) return { ok: false, cancelado: true };
    const res = [];
    for (const p of r.filePaths) {
      /* parece uma pasta da galeria que mudou de lugar (ex.: depois de formatar)? oferece trazer as tags */
      let orfa = null; try { orfa = gal.pastaOrfaParecida(p); } catch (_) {}
      if (orfa) {
        const c = await dialog.showMessageBox(win, { type: 'question', title: 'A pasta mudou de lugar?', buttons: ['Trazer as tags', 'Não, é outra pasta'], defaultId: 0, cancelId: 1,
          message: 'Parece que é a pasta “' + path.basename(orfa.antiga) + '” que mudou de lugar.',
          detail: 'Antes: ' + orfa.antiga + '\nAgora: ' + p + '\n\nTrazer as tags, notas, estrelas, coleções e o que a IA marcou das ' + orfa.n + ' imagens?' });
        if (c.response === 0) { res.push(await gal.mudarPasta(orfa.antiga, p)); continue; }
      }
      res.push(await gal.adicionarPasta(p));
    }
    const ruim = res.find((x) => !x.ok);
    return ruim ? ruim : { ok: true, n: res.length };
  });
  h('galeria:abrir', (id) => { const p = gal.arquivo(String(id || '')); if (!p) return { ok: false, msg: 'Arquivo não encontrado.' }; shell.openPath(p); return { ok: true }; });
  h('galeria:mostrar', (id) => { const p = gal.arquivo(String(id || '')); if (!p) return { ok: false, msg: 'Arquivo não encontrado.' }; shell.showItemInFolder(p); return { ok: true }; });
  h('galeria:abrirEagle', (id) => {
    const i = gal.item(String(id || ''));
    if (!i || !i.eid) return { ok: false, msg: 'Essa imagem não é do Eagle.' };
    return eagle.abrirNoEagle(i.eid) ? { ok: true } : { ok: false, msg: 'Não consegui abrir o Eagle.' };
  });
  h('galeria:copiar', async (id) => {
    const p = gal.arquivo(String(id || ''));
    if (!p) return { ok: false, msg: 'Arquivo não encontrado.' };
    let ni = nativeImage.createFromPath(p);
    if (!ni || ni.isEmpty()) ni = await require('./imagem').miniatura(p, 2048);
    if (!ni || ni.isEmpty()) return { ok: false, msg: 'Não consegui copiar essa imagem.' };
    clipboard.writeImage(ni);
    return { ok: true, msg: 'Imagem copiada.' };
  });
  h('galeria:marcador', (on) => marcador.ligar(!!on));
  h('galeria:marcarAgora', (ids) => marcador.marcarAgora([].concat(ids || []).map(String)));
  h('galeria:compararModelos', (n) => marcador.comparar(n));
  /* gerenciar tags (Todas as tags, grupos, favoritas) */
  const tgs = () => require('./tagsGer');
  h('galeria:tagsTodas', () => gal.todasAsTags());
  /* sugerir tag: escreve uma tag e o Du-Du acha onde ela encaixa (sem API paga) */
  h('galeria:sugerirTag', (o) => { o = o && typeof o === 'object' ? o : {}; return gal.sugerirTag({ tag: String(o.tag || '').slice(0, 60), en: typeof o.en === 'string' ? o.en.slice(0, 80) : undefined, lim: +o.lim || 300 }); });
  h('galeria:aplicarTag', (o) => { o = o && typeof o === 'object' ? o : {}; return gal.aplicarTag({ tag: String(o.tag || '').slice(0, 60), ids: Array.isArray(o.ids) ? o.ids.slice(0, 5000).map(String) : [], tirar: !!o.tirar }); });
  h('galeria:traduzTag', (t) => gal.traduzTag(String(t || '').slice(0, 60)));
  h('galeria:excluir', (ids) => gal.excluir(Array.isArray(ids) ? ids.slice(0, 5000).map(String) : []));   // vai para a lixeira (recuperável)
  /* "Quero desenhar…": quebra o pedido em partes, acha refs de cada uma e põe tudo no Board */
  h('galeria:queroDesenhar', (o) => { o = o && typeof o === 'object' ? o : {}; return require('./queroDesenhar').queroDesenhar(String(o.texto || '').slice(0, 300), { porParte: +o.porParte || 6, limparBoard: !!o.limparBoard }); });
  h('galeria:tagOp', (o) => {
    const x = o && typeof o === 'object' ? o : {};
    const lst = (v) => (Array.isArray(v) ? v : [v]).filter((t) => typeof t === 'string').slice(0, 500);
    if (x.op === 'renomear') return tgs().renomear(String(x.de || ''), String(x.para || ''));
    if (x.op === 'juntar') return tgs().juntar(lst(x.origens), String(x.destino || ''));
    if (x.op === 'apagar') return tgs().apagar(lst(x.tags));
    if (x.op === 'desfazer') return tgs().desfazer();
    return { ok: false, msg: 'Operação desconhecida.' };
  });
  h('galeria:tagGrupos', (l) => tgs().salvarGrupos(l));
  h('galeria:tagFav', (l) => tgs().salvarFavoritas(Array.isArray(l) ? l.filter((t) => typeof t === 'string') : []));
  h('galeria:tagsNoEagle', () => gal.aplicarTagsNoEagle());
  h('galeria:tags', (frag) => gal.tagsQueBatem(typeof frag === 'string' ? frag.slice(0, 60) : '', 30));
  /* miniaturas em dados (para a janela montar a pilha do arraste) — até 3 por vez */
  h('galeria:miniDados', (ids) => {
    const out = {};
    for (const id of [].concat(ids || []).slice(0, 3).map(String)) {
      const m = gal.miniaturaArquivo(id);
      try { if (m) { const b = require('fs').readFileSync(m); if (b.length < 600000) out[id] = 'data:image/jpeg;base64,' + b.toString('base64'); } } catch (_) {}
    }
    return out;
  });
  /* busca por imagem a partir de uma imagem colada (Ctrl+V na busca) ou arrastada para a busca */
  h('galeria:porImagemDados', async (dados) => {
    const m = /^data:image\/(png|jpe?g|webp|gif|bmp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dados || ''));
    if (!m || m[2].length > 40 * 1024 * 1024) return { ok: false, msg: 'Não consegui ler essa imagem.' };
    const arq = require('path').join(require('os').tmpdir(), 'dudu-busca-imagem.' + (m[1] === 'jpeg' ? 'jpg' : m[1]));
    require('fs').writeFileSync(arq, Buffer.from(m[2], 'base64'));
    const r = await gal.parecidasDeArquivo(arq);
    return Object.assign(r, { nome: 'imagem colada' });
  });
  h('galeria:porImagemUrl', async (url) => gal.parecidasDeUrl(String(url || '').slice(0, 60 * 1024 * 1024)));
  h('galeria:quadros', () => gal.quadros());
  /* pasta do Pinterest pelo link (28/12, galeria/pinterest-pasta.js): o andamento vai para a janela que pediu */
  try { ipcMain.removeHandler('galeria:pinterestPasta'); } catch (_) { /* esperado: ainda não registrado */ }
  ipcMain.handle('galeria:pinterestPasta', async (e, url) => {
    const quem = e.sender;
    try { return await require('./pinterest-pasta').importar(String(url || '').slice(0, 600), { aoProgresso: (t) => { if (!quem.isDestroyed()) quem.send('galeria:pinProgresso', String(t)); } }); }
    catch (err) { console.error('[galeria] pinterestPasta', err && err.message); return { ok: false, msg: 'Não consegui baixar essa pasta do Pinterest.' }; }
  });
  /* vídeo da Galeria (28/12): o endereço do arquivo, só se o id é um vídeo do índice */
  h('galeria:videoSrc', (id) => { const i = require('./banco').pega(String(id || '')); if (!i || !i.video) return ''; const a = gal.arquivo(i.id); return a ? require('url').pathToFileURL(a).href : ''; });
  h('galeria:gifs', () => gal.marcaGifs());   // confere quais GIFs mexem (aba GIFs)
  h('galeria:abrirEm', (id, onde) => {   // GIF/vídeo: na Bancada (GIF ref) ou no Quadros de vídeo
    const p = gal.caminhoDe(id); if (!p) return { ok: false, msg: 'Não achei o arquivo dessa imagem.' };
    if (onde === 'bancada') windows.openBancada([p]); else windows.openQuadros(p);
    return { ok: true };
  });
  h('galeria:secoes', (q) => gal.secoes(q && typeof q === 'object' ? q : {}));   // seções automáticas de uma pasta grande (tags e estilos)   // vista Pastas (capas das coleções e subpastas)
  h('galeria:importarUrl', async (o) => {
    o = o && typeof o === 'object' ? o : {};
    return gal.importarUrl({ url: String(o.url || '').slice(0, 60 * 1024 * 1024), pagina: String(o.pagina || '').slice(0, 2000), raiz: typeof o.raiz === 'string' ? o.raiz : undefined });
  });
  h('galeria:porImagemArquivo', async (arq) => {
    const a = String(arq || '');
    if (!a || !/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(a) || !require('fs').existsSync(a)) return { ok: false, msg: 'Isso não parece uma imagem.' };
    return gal.parecidasDeArquivo(a);
  });
  h('galeria:porImagem', async () => {
    const w = windows.getGaleria();
    const r = await dialog.showOpenDialog(w || undefined, { title: 'Buscar imagens parecidas com…', properties: ['openFile'], filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif'] }] });
    if (r.canceled || !r.filePaths.length) return { ok: false, cancelado: true };
    return gal.parecidasDeArquivo(r.filePaths[0]);
  });
  /* cor dos botões de minimizar/fechar (a janela não tem barra de título, como no Eagle) */
  h('galeria:barraJanela', (cor, simbolo) => {
    const w = windows.getGaleria();
    const ok = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
    if (!w || !ok(cor) || !ok(simbolo) || typeof w.setTitleBarOverlay !== 'function' || process.platform !== 'win32') return { ok: false };
    try { w.setTitleBarOverlay({ color: cor, symbolColor: simbolo, height: 39 }); return { ok: true }; } catch (_) { return { ok: false }; }   // 39: a linha de baixo da barra (no px 40) continua aparecendo
  });
  h('galeria:ollamaInstalar', () => { const r = require('./instalaOllama').instalar(); if (r.ok) require('../../config-store').set('galeria.ollama', true); return { ok: r.ok, msg: r.msg }; });   // pediu para instalar: quer usar (o padrão é desligado)
  h('galeria:ollamaAbrir', () => { require('../../config-store').set('galeria.ollama', true); const r = require('./instalaOllama').abrir(); setTimeout(() => { marcador._vigiar().catch(() => {}); }, 6000); return r; });
  h('galeria:ollamaPlaca', () => require('./instalaOllama').placa());
  h('galeria:ollamaSite', () => { shell.openExternal('https://ollama.com/download'); return { ok: true }; });
  /* board: juntar imagens e mandar todas pro PureRef */
  h('galeria:board', (acao, ids) => {
    const b = require('./board');
    const l = [].concat(ids || []).map(String).slice(0, 2000);
    if (acao === 'poe') return b.poe(l);
    if (acao === 'tira') return b.tira(l);
    if (acao === 'limpa') return b.limpa();
    return { ok: true, ids: b.lista() };
  });
  h('galeria:pureref', (ids) => require('./board').mandarPureRef([].concat(ids || []).map(String).slice(0, 2000)));
  h('galeria:escolherPureRef', async () => {
    const w = windows.getGaleria();
    const r = await dialog.showOpenDialog(w || undefined, { title: 'Onde está o PureRef.exe?', properties: ['openFile'], filters: [{ name: 'PureRef', extensions: ['exe'] }] });
    if (r.canceled || !r.filePaths.length) return { ok: false, cancelado: true };
    return require('./board').definirPureRef(r.filePaths[0]);
  });
  h('galeria:ollamaModelo', (nome) => marcador.escolherModelo(typeof nome === 'string' ? nome : ''));
  h('galeria:inteligente', (o) => {
    o = o && typeof o === 'object' ? o : {};
    if (o.apagar) return gal.apagarInteligente(String(o.id || ''));
    return gal.salvarInteligente({ id: typeof o.id === 'string' ? o.id : undefined, nome: o.nome, q: o.q });
  });
  h('galeria:importar', (o) => {
    o = o && typeof o === 'object' ? o : {};
    const dados = typeof o.dados === 'string' && o.dados.length <= 120 * 1048576 ? o.dados : undefined;
    const caminhos = Array.isArray(o.caminhos) ? o.caminhos.filter((c) => typeof c === 'string').slice(0, 500) : undefined;
    return gal.importar({ dados, caminhos, raiz: typeof o.raiz === 'string' ? o.raiz : undefined });
  });
  h('galeria:pastaEntrada', (p) => gal.definirPastaEntrada(String(p || '')));
  h('galeria:capturar', async (o) => {
    const w = windows.getGaleria();
    const esconder = !!(o && o.esconder) && w && !w.isDestroyed();
    if (esconder) w.minimize();
    try { return await gal.capturarTela({ raiz: o && typeof o.raiz === 'string' ? o.raiz : undefined }); }
    finally { if (esconder && !w.isDestroyed()) { w.restore(); w.focus(); } }
  });
  h('galeria:extensoes', async (o) => {
    const ext = require('./extensoes');
    o = o && typeof o === 'object' ? o : {};
    if (o.acao === 'abrir' || o.acao === 'copiar') {
      const r = ext.preparar(String(o.id || ''));
      if (!r.ok) return r;
      if (o.acao === 'abrir') { const erro = await shell.openPath(r.caminho); if (erro) return { ok: false, msg: erro }; }
      else clipboard.writeText(r.caminho);
      return Object.assign(r, { lista: ext.lista() });
    }
    if (o.acao === 'copiarTexto') {
      const t = String(o.texto || '');
      if (!/^(chrome|vivaldi|edge|brave|opera):\/\/extensions$/.test(t)) return { ok: false, msg: 'Texto não permitido.' };
      clipboard.writeText(t); return { ok: true };
    }
    return { ok: true, lista: ext.lista() };
  });
  h('galeria:wdInstalar', () => { const r = marcador.instalarWd(); return { ok: !!r.ok, msg: r.msg }; });
  h('galeria:lentidao', (o) => { try { require('./lentidao').daJanela(o); } catch (_) {} return true; });
  h('galeria:lotePago', (o) => {
    const lp = require('./lotePago');
    o = o && typeof o === 'object' ? o : {};
    if (o.acao === 'parar') return lp.parar();
    if (o.acao === 'iniciar') return lp.iniciar({ limite: +o.limite, modelo: typeof o.modelo === 'string' ? o.modelo : undefined });
    return { ok: true, estado: lp.estado() };
  });
  h('galeria:ajudantes', (o) => {
    const aj = require('./ajudantes');
    o = o && typeof o === 'object' ? o : {};
    if (o.acao === 'ligar' && (o.qual === 'gemini' || o.qual === 'nvidia')) return aj.ligar(o.qual, o.on === true);
    if (o.acao === 'chaveNvidia') return aj.salvarChaveNvidia(typeof o.chave === 'string' ? o.chave : '');
    if (o.acao === 'chaveGemini') return aj.salvarChaveGemini(typeof o.chave === 'string' ? o.chave : '');
    if (o.acao === 'chaveOpenrouter') {   // lote pago: na Galeria sozinha não existe a tela de Configurações do Du-Du
      const k = String(o.chave || '').trim();
      if (!/^sk-or-[\w-]{20,200}$/.test(k)) return { ok: false, msg: 'Essa chave não parece do OpenRouter (começa com "sk-or-").' };
      const cfg = require('../../config-store');
      if (String(cfg.get('ai.openrouter.key', '') || '').trim()) return { ok: false, msg: 'Já tem uma chave do OpenRouter guardada.' };
      cfg.set('ai.openrouter.key', k);
      return { ok: true, msg: 'Chave do OpenRouter guardada.' };
    }
    return { ok: true, estado: aj.estado() };
  });
  h('galeria:leveOpcoes', (o) => marcador.opcoesLeve(o && typeof o === 'object' && typeof o.ligado === 'boolean' ? { ligado: o.ligado } : {}));
  h('galeria:wdOpcoes', (o) => marcador.opcoesWd(o && typeof o === 'object' && typeof o.ligado === 'boolean' ? { ligado: o.ligado } : {}));
  h('galeria:esconderAdulto', (on) => require('./index').esconderAdulto(on === true));
  /* o que fica de fora (pedido do Otaene, 23/12): imagens ocultas, subpastas ignoradas e pastas ocultas do Windows */
  /* Estilo/estética (galeria/estilos.js): lista com contagem, calcular com o CLIP, corrigir à mão, estilos próprios */
  /* "Organizar sozinha": grupos pelas parecidas (vetores da busca por imagem) com nome pelas tags; sem IA de conversa */
  h('galeria:organizaSugerir', (o) => require('./organiza').sugerir(o && typeof o === 'object' ? { k: +o.k || 0 } : {}));
  h('galeria:organizaAplicar', (grupos) => require('./organiza').aplicar(grupos, gal.salvar));
  const est = () => require('./estilos');
  h('galeria:estilos', () => est().lista());
  h('galeria:estilosCalcular', () => est().calcular((n, tot) => { try { const w = windows.getGaleria(); if (w && !w.isDestroyed()) w.webContents.send('galeria:estilosAndar', { n, tot }); } catch (e) { /* esperado: janela fechou */ } }));
  h('galeria:estiloMarca', (id, e, on) => ({ ok: true, estilos: est().marca(String(id || ''), String(e || ''), !!on) }));
  h('galeria:estiloNovo', (nome, en) => est().addProprio(nome, en));
  h('galeria:estiloTira', (id) => est().tiraProprio(String(id || '')));
  /* Internet (27/12): procurar imagens (busca-web) e guardar numa pasta da Galeria ("Da internet" dentro da 1ª pasta;
   * sem pasta nenhuma, cria Imagens\\Galeria Du-Du). A imagem entra na hora, com o link de onde veio. */
  const web = () => require('../busca-web');
  h('galeria:webBuscar', async (fonte, texto, pagina) => {
    const r = await web().buscar(String(fonte || ''), String(texto || '').slice(0, 120), +pagina || 1);
    if (r.ok) { r.itens = r.itens.filter((i) => i.tipo !== 'video'); await web().comMinis(r.itens); }   // a Galeria é de imagens (GIF entra)
    return r;
  });
  h('galeria:webGuardar', async (item) => {
    if (!item || typeof item !== 'object' || !/^https:\/\//.test(String(item.url || ''))) return { ok: false, msg: 'Endereço inválido.' };
    const cfg = require('../../config-store');
    let raiz = ((cfg.get('galeria.pastas', []) || []).filter((x) => typeof x === 'string' && x.trim())[0]) || '';
    if (!raiz) {
      raiz = path.join(require('electron').app.getPath('pictures'), 'Galeria Du-Du');
      require('fs').mkdirSync(raiz, { recursive: true });
      const a = await gal.adicionarPasta(raiz); if (!a.ok) return a;
    }
    const b = await web().baixar({ id: String(item.id || ''), titulo: String(item.titulo || ''), url: String(item.url), fonte: String(item.fonte || '') }, path.join(raiz, 'Da internet'));
    if (!b.ok) return b;
    const id = await gal.adicionarArquivo(b.arquivo, raiz, { url: /^https:\/\//.test(String(item.pagina || '')) ? item.pagina : item.url });
    return { ok: true, id, ja: !!b.ja, arquivo: b.arquivo, msg: b.ja ? 'Já estava guardada.' : 'Guardada em ' + path.basename(raiz) + ' › Da internet.' };
  });
  h('galeria:ocultar', (ids, on) => gal.ocultar([].concat(ids || []).slice(0, 5000).map(String), on !== false));
  h('galeria:ignorarOcultas', (on) => gal.ignorarOcultas(on === true));
  h('galeria:ignorarPasta', async (o) => {
    o = o && typeof o === 'object' ? o : {};
    let p = typeof o.caminho === 'string' ? o.caminho : null;
    if (!p && o.id) { const it = gal.item(String(o.id)); if (!it || it.fonte !== 'pasta' || !it.path) return { ok: false, msg: 'Essa imagem não vem de uma pasta do PC.' }; p = path.dirname(it.path); }
    if (!p && o.escolher) {
      const win = BrowserWindow.getFocusedWindow() || windows.getGaleria();
      const r = await dialog.showOpenDialog(win, { title: 'Escolha a pasta que a Galeria não deve ler', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths.length) return { ok: false, cancelado: true };
      p = r.filePaths[0];
    }
    return gal.ignorarPasta(p, o.on !== false);
  });
  h('galeria:ollamaOpcoes', (o) => marcador.opcoesOllama(o && typeof o === 'object' ? { ligado: o.ligado, refazer: o.refazer } : {}));
  h('galeria:mandarEagle', (ids) => gal.mandarProEagle([].concat(ids || []).map(String)));
  h('galeria:eagle', async (on) => {
    if (typeof on === 'boolean') require('../../config-store').set('galeria.eagle', on);
    return gal.sincronizarEagle();
  });
  h('galeria:ligarSentido', () => { require('../../ai/ml-brain').setEnabled(true); return { ok: true }; });
  h('galeria:pastasEagle', () => eagle.pastas());
  /* Chave grátis do Gemini direto pela galeria: grava só ai.gemini.key (a tela de Configurações também troca o
   * provedor principal, o que a pessoa que usa OpenRouter não quer). Testa com um pedido curto; se o Google
   * recusar, volta a chave anterior. */
  h('galeria:chaveGemini', async (chave) => {
    const k = String(chave || '').trim();
    if (!/^(?:[\w-]{20,80}|AQ\.[\w.-]{20,200})$/.test(k)) return { ok: false, msg: 'Essa chave não parece uma chave do Gemini (começa com "AQ." ou "AIza").' };   // AQ.…: formato novo do AI Studio
    const cfg = require('../../config-store');
    const antiga = cfg.get('ai.gemini.key', '');
    cfg.set('ai.gemini.key', k);
    try {
      await require('../../ai/gemini-client').call('Responda apenas: ok', [{ role: 'user', content: 'ok?' }], { light: true, maxTokens: 20 });
    } catch (e) {
      const m = String((e && e.message) || e);
      if (/não foi aceita|API key|chave/i.test(m)) { cfg.set('ai.gemini.key', antiga); return { ok: false, msg: 'O Google não aceitou essa chave. Confira se copiou inteira.' }; }
      // limite/sobrecarga não quer dizer chave errada: fica salva
    }
    try { require('./marcador').acorda(); } catch (_) {}
    return { ok: true, msg: 'Chave do Gemini salva. A marcação começa em instantes.' };
  });
  h('galeria:pegarChaveGemini', () => { shell.openExternal('https://aistudio.google.com/apikey'); return { ok: true }; });
  h('galeria:sempreTopo', (on) => {
    const w = windows.getGaleria();
    if (!w) return { ok: false, msg: 'A galeria não está aberta.' };
    w.setAlwaysOnTop(!!on, 'floating');
    return { ok: true, on: w.isAlwaysOnTop() };
  });

  try { ipcMain.removeAllListeners('galeria:arrastar'); } catch (_) {}
  ipcMain.on('galeria:arrastar', (e, ids, icone) => {
    try {
      const lista = [].concat(ids || []).slice(0, 500).map(String);
      const files = lista.map((id) => gal.arquivo(id)).filter(Boolean);
      if (!files.length) return;
      let icon = null;
      // pilha de miniaturas com o número de imagens, montada pela janela (como no Eagle)
      if (typeof icone === 'string' && icone.length < 3000000 && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(icone)) {
        try { const ni = nativeImage.createFromDataURL(icone); if (ni && !ni.isEmpty()) icon = ni; } catch (_) {}
      }
      const m = icon ? null : gal.miniaturaArquivo(lista[0]);
      if (m) { const ni = nativeImage.createFromPath(m); if (ni && !ni.isEmpty()) icon = ni.resize({ width: 72 }); }
      if (!icon || icon.isEmpty()) icon = nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAH0lEQVR4XmO8WR7+n4ECwESBXjAYNWA0DEbTwWDJCwABTQLGw7YwuAAAAABJRU5ErkJggg==');
      e.sender.startDrag({ file: files[0], files, icon });
      try { require('../../windows').soltouNaNebulosa(files); } catch (err) { require('../../utils/aviso-erro').avisa('galeria-ipc:soltou', err); }   // soltou no Mural (drop entre janelas do Du-Du)
      try { e.sender.send('galeria:arrasteFim'); } catch (_) {}   // no Windows o startDrag só volta depois de soltar: a miniatura "pousa"
    } catch (err) { console.error('[galeria] arrastar:', err && err.message); }
  });

  gal.onMudou((ev) => {
    const w = windows.getGaleria();
    if (w) { try { w.webContents.send('galeria:mudou', ev); } catch (_) {} }
  });
}

module.exports = { register };
