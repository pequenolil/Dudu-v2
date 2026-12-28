'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module ipc/janelas-v1
 * @description Canais diretos (sem { ok, data }) das janelas da v1: aparência, mixer (e o player oculto), glitch da
 * barra, Galeria, gatilhos, modos, diário (e metas), folga, tarefas, atalho e as chaves de voz (ElevenLabs/Fish).
 * Separado do ipc-registry.js em 22/12/2026 (etapa 3; mesmo código, só mudou de arquivo). Registrado no mesmo
 * ponto de antes: o register() do ipc-registry chama _registerJanelasV1(windows, { trocaAtalho }).
 * Nesta etapa saíram também 43 registros mortos (h() desses mesmos canais, que estes daqui substituíam logo depois).
 */
const { ipcMain } = require('electron');
const { pathToFileURL } = require('url');
const config    = require('../config-store');
const state     = require('../state-store');
const tts       = require('../tts/tts-manager');
const cloud     = require('../tts/cloud-provider');
const companion = require('../features/companion');
const mixer     = require('../features/sound-mixer');
const diary     = require('../features/diary');

/* ---- "Tema aleatório a cada vez que a barra abre" (Aparência → Ajustes): a opção era salva (barAleat) mas nada a
 * usava (relato do Lucas, 27/12). A lista de estilos vem do próprio estilos.js da barra, para valer também para os
 * estilos novos sem mexer aqui. ---- */
let _estilosCache = null;
function _estilosDaBarra() {
  if (_estilosCache) return _estilosCache;
  try {
    const s = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'renderer', 'shared', 'estilos.js'), 'utf8');
    const ini = s.indexOf('var STY = {');   // a lista de estilos do estilos.js (até o primeiro "  };")
    const fim = ini < 0 ? -1 : s.indexOf('\n  };', ini);
    const bloco = ini < 0 ? '' : s.slice(ini, fim < 0 ? undefined : fim);
    _estilosCache = [...bloco.matchAll(/^\s+([a-z0-9_]+):\s+\{ n: '/gm)].map((m) => m[1]);
  } catch (e) { _avisaErro('ipc-compat-janelas:33', e); _estilosCache = []; }
  return _estilosCache;
}
/** Sorteia um estilo diferente do atual (ou null se não der). */
function _sorteiaEstilo(atual, rnd = Math.random) {
  const l = _estilosDaBarra().filter((k) => k !== atual);
  return l.length ? l[Math.floor(rnd() * l.length)] : null;
}

/**
 * @param {object} windows módulo windows.js
 * @param {{ trocaAtalho: (atalho: string, windows: object) => (true|{error:string}) }} o
 */
function _registerJanelasV1(windows, { trocaAtalho: _trocaAtalho }) {
  /* manda o visual atual para a barra, o mascote e o Lembretes (o mesmo que a Aparência fazia ao salvar) */
  function _aplicaLook() {
    const look = { estilo: state.get('barEstilo') || 'cmin', cor: require('../features/capa-cor').cor() || config.get('appearance.cor'), cor2: config.get('appearance.cor2'), dark: config.get('appearance.dark'), alpha: config.get('appearance.alpha'), voz: config.get('tts'), ja: config.get('appearance.ja'), limpo: config.get('appearance.limpo', true), extra: config.get('appearance.extra', null), gv: config.get('appearance.gv') };
    windows.broadcast('cmd:theme', look);
    companion.syncTheme(look);
    try { windows.pushNoteTheme(); } catch (_e) { _avisaErro('ipc-compat-janelas:52', _e); }   // Lembretes herda o tema se "nota" estiver marcado
  }
  /* tema aleatório: o windows.showCommand chama isto antes de mostrar a barra */
  if (windows.setAntesDeAbrirBarra) windows.setAntesDeAbrirBarra(() => {
    if (state.get('barAleat', false) !== true) return;
    const novo = _sorteiaEstilo(state.get('barEstilo'));
    if (!novo) return;
    state.set('barEstilo', novo); config.set('appearance.style', novo);
    _aplicaLook();
  });
  /* Player (player.html): é a janela oculta que toca de verdade os sons ambiente. */
  const playerJs = async (js) => {
    try {
      const w = await windows.getPlayerWin();
      if (w && !w.isDestroyed()) return await w.webContents.executeJavaScript(js);
    } catch (e) { console.error('[mixer] player:', e.message); }
    return null;
  };

  /* ---- Direct V1 Compatibility Handlers (Part 1) ---- */
  try { ipcMain.removeHandler('aparencia:get'); } catch (_) {}
  ipcMain.handle('aparencia:get', () => {
    const paths = require('../utils/paths');
    return {
      estilo: state.get('barEstilo') || config.get('appearance.style', 'cmin'),
      cor: require('../features/capa-cor').cor() || config.get('appearance.cor', null),
      cor2: config.get('appearance.cor2', null),
      ja: config.get('appearance.ja', false),
      limpo: config.get('appearance.limpo', true),
      nota: state.get('noteSty', false),
      menus: state.get('menuSty', true),
      aleat: state.get('barAleat', false),
      voz: config.get('tts', {}),
      opac: config.get('appearance.alpha', 0),
      tela: state.get('barMode', 'tela') === 'tela',
      palette: [],
      wp: null,
      dark: config.get('appearance.dark', false)
    };
  });

  /* Editor da barra (features/editor-barra.js): prévia na própria barra sem gravar; aplicar grava; meus estilos; exportar/importar */
  for (const c of ['editor:get', 'editor:previa', 'editor:aplicar', 'editor:salvarComo', 'editor:usar', 'editor:apagar', 'editor:exportar', 'editor:importar']) { try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ } }
  const EB = () => require('../features/editor-barra');
  ipcMain.handle('editor:get', () => ({ atual: EB().atual(), meus: EB().meus() }));
  try { ipcMain.removeHandler('editor:abrir'); } catch (_) { /* esperado: ainda não registrado */ }
  ipcMain.handle('editor:abrir', () => { windows.openEditorBarra(); return true; });
  ipcMain.handle('editor:previa', (_e, look) => { windows.broadcast('cmd:theme', EB().payload(look)); return true; });
  ipcMain.handle('editor:aplicar', (_e, look) => { const r = EB().aplicar(look); _aplicaLook(); return r; });
  ipcMain.handle('editor:salvarComo', (_e, nome, look) => EB().salvarComo(nome, look));
  ipcMain.handle('editor:usar', (_e, nome) => { const r = EB().usar(nome); if (r.ok) _aplicaLook(); return r; });
  ipcMain.handle('editor:apagar', (_e, nome) => EB().apagar(String(nome || '')));
  ipcMain.handle('editor:exportar', async (e, nome, look) => {
    const { dialog, BrowserWindow } = require('electron');
    const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Exportar estilo da barra', defaultPath: String(nome || 'meu-estilo').replace(/[^\w\- ]+/g, '') + '.dudu-estilo.json', filters: [{ name: 'Estilo do Du-Du', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return { ok: false };
    require('fs').writeFileSync(r.filePath, EB().exportarTexto(nome, look), 'utf8');
    return { ok: true, msg: 'Estilo exportado. Mande o arquivo para um amigo importar.' };
  });
  ipcMain.handle('editor:importar', async (e) => {
    const { dialog, BrowserWindow } = require('electron');
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Importar estilo da barra', properties: ['openFile'], filters: [{ name: 'Estilo do Du-Du', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    let txt = ''; try { txt = require('fs').readFileSync(r.filePaths[0], 'utf8').slice(0, 20000); } catch (er) { return { ok: false, msg: 'Não consegui ler o arquivo.' }; }
    return EB().importarTexto(txt);
  });
  try { ipcMain.removeHandler('aparencia:set'); } catch (_) {}
  ipcMain.handle('aparencia:set', (_e, p) => {
    p = p || {};
    if (p.estilo) { state.set('barEstilo', p.estilo); config.set('appearance.style', p.estilo); }
    if ('cor' in p) config.set('appearance.cor', p.cor);
    if ('cor2' in p) config.set('appearance.cor2', p.cor2);
    if ('ja' in p) config.set('appearance.ja', p.ja);
    if ('limpo' in p) config.set('appearance.limpo', !!p.limpo);
    if ('opac' in p) config.set('appearance.alpha', p.opac);
    // ✓ Salvar as configurações da seção AJUSTES
    if ('tela' in p) state.set('barMode', p.tela ? 'tela' : 'default');
    if ('nota' in p) state.set('noteSty', p.nota);
    if ('menus' in p) state.set('menuSty', p.menus);
    if ('aleat' in p) state.set('barAleat', p.aleat);
    // ✓ Testar: abrir a barra
    if (p.testar) windows.showCommand();
    _aplicaLook();
    return { estilo: state.get('barEstilo'), cor: config.get('appearance.cor'), cor2: config.get('appearance.cor2'), ja: config.get('appearance.ja'), limpo: config.get('appearance.limpo', true), nota: state.get('noteSty', false), menus: state.get('menuSty', true), aleat: state.get('barAleat', false), tela: state.get('barMode', 'tela') === 'tela', opac: config.get('appearance.alpha', 0) };
  });

  /* volume de cada som (0–1) e o que o player toca de verdade: volume do som × volume geral */
  const _volSom = (n) => { const v = mixer.getState().volumes[n]; return v != null ? v : 0.4; };
  const _volReal = (n) => _volSom(n) * (state.get('mixer.master', 100) / 100);
  try { ipcMain.removeHandler('mix:get'); } catch (_) {}
  ipcMain.handle('mix:get', () => {
    const paths = require('../utils/paths');
    /* Provedor/modelo de voz: só LEITURA do config-store (nunca grava ao abrir o mixer). */
    const _prov = config.get('tts.provider', 'fish');
    return {
      voz: { provedor: _prov, modelo: config.get('tts.' + _prov + '.voiceId', '') || config.get('tts.' + _prov + '.model', '') },
      master: state.get('mixer.master', 100),
      pasta: paths.sonsDir(),
      sons: mixer.getState().sons.map(n => ({ nome: n, faixas: mixer.getFiles(n).length, tocando: mixer.getState().ativos.includes(n), vol: Math.round(_volSom(n) * 100) }))
    };
  });

  try { ipcMain.removeHandler('mix:vol'); } catch (_) {}
  ipcMain.handle('mix:vol', async (_e, nome, v) => {
    // nome === null => volume master (barra do mixer); senão, volume do som
    if (nome == null) {
      const m = Math.max(0, Math.min(100, Math.round(+v || 0)));
      state.set('mixer.master', m);
      /* volume geral multiplica o de cada som (antes igualava todos ao geral e o ajuste de cada um se perdia) */
      for (const n of mixer.getState().ativos) await playerJs('window.vol(' + _volReal(n) + ',' + JSON.stringify(String(n)) + ')');
      return true;
    }
    mixer.setVolume(nome, (+v || 0) / 100);
    if (mixer.getState().ativos.includes(nome)) {
      await playerJs('window.vol(' + _volReal(nome) + ',' + JSON.stringify(String(nome)) + ')');
    }
    return true;
  });

  try { ipcMain.removeHandler('mix:toggle'); } catch (_) {}
  ipcMain.handle('mix:toggle', async (_e, nome) => {
    nome = String(nome || '');
    if (mixer.getState().ativos.includes(nome)) {   // estava tocando: para só esse som
      mixer.toggle(nome);
      await playerJs('window.parar(' + JSON.stringify(nome) + ')');
      return false;
    }
    const urls = mixer.getFiles(nome).map((p) => pathToFileURL(p).href);
    if (!urls.length) return false;
    mixer.toggle(nome);
    await playerJs('window.tocar(' + JSON.stringify(nome) + ',' + JSON.stringify(urls) + ',' + _volReal(nome) + ')');
    return true;
  });

  /* Glitch da barra: canais ainda não registrados no main (o mixer.html chama estes). */
  const GLITCH_ESTILOS = { cyber: 'Cyber', cmin: 'Cyber Mínimo', capri: 'Capri', gameboy: 'Game Boy', vhs: 'VHS' };
  const GLITCH_PADRAO  = (k) => (k === 'cmin' ? 15 : 100);
  try { ipcMain.removeHandler('mix:glitch-get'); } catch (_) {}
  ipcMain.handle('mix:glitch-get', () => {
    return Object.keys(GLITCH_ESTILOS).map((k) => ({
      k, nome: GLITCH_ESTILOS[k],
      vol: state.get('mixer.glitchVol.' + k, GLITCH_PADRAO(k))
    }));
  });

  try { ipcMain.removeHandler('mix:glitch-set'); } catch (_) {}
  ipcMain.handle('mix:glitch-set', (_e, k, v) => {
    if (!GLITCH_ESTILOS[k]) return false;
    state.set('mixer.glitchVol.' + k, Math.max(0, Math.min(200, Math.round(+v || 0))));
    /* avisa a barra na hora (ela só lia o volume dos glitches ao trocar de tema) */
    try { windows.broadcast('cmd:theme', require('../utils/bar-look').buildLook(state.get('barEstilo', undefined))); } catch (_e) { _avisaErro('ipc-compat-janelas:202', _e); }
    return true;
  });

  try { ipcMain.removeHandler('mix:stop'); } catch (_) {}
  ipcMain.handle('mix:stop', async () => {
    mixer.stopAll();
    await playerJs('window.parar()');
    return true;
  });

  /* Galeria do Du-Du (features/galeria): canais galeria:* da janela galeria.html */
  try { require('../features/galeria/ipc').register(windows); } catch (e) { console.error('[ipc] galeria:', e && e.message); }
  /* Guarda-roupa do Du-Du 3D (renderer/guarda-roupa.html) */
  for (const c of ['guarda:dados', 'guarda:vestir', 'guarda:layout']) { try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ } }
  ipcMain.handle('guarda:dados', () => companion.guardaRoupa());
  ipcMain.handle('guarda:vestir', (_e, r) => companion.vestir(String(r || ''), windows));
  ipcMain.handle('guarda:layout', (_e, p) => ({ ok: true, msg: companion.setLayout(p && typeof p === 'object' ? { side: p.side, size: p.size } : {}) }));
  try { require('../features/bancada').register({ dudu: true, getWin: () => windows.getBancada() }); } catch (e) { _avisaErro('ipc-compat-janelas:220', e); }   // Bancada refeita (27/12)

  /* janela Gatilhos ("quando eu abrir X, faça Y") */
  for (const ch of ['gatilhos:get', 'gatilhos:save', 'gatilhos:run']) { try { ipcMain.removeHandler(ch); } catch (_) {} }
  ipcMain.handle('gatilhos:get', () => require('../features/gatilhos').painel());
  ipcMain.handle('gatilhos:save', (_e, l) => require('../features/gatilhos').salvarLista(l));
  ipcMain.handle('gatilhos:run', async (_e, id) => {
    try { return await require('../features/gatilhos').testar(id); } catch (e) { return { error: 'Não consegui rodar o comando.' }; }
  });

  try { ipcMain.removeHandler('modos:get'); } catch (_) {}
  /* Modos (features/modos.js): "Executar" roda os itens de verdade (antes chamava skillEngine com o nome
   * do modo, que não existe como skill, e não acontecia nada). */
  ipcMain.handle('modos:get', () => {
    const modos = require('../features/modos');
    return { modos: modos.ler(), sugestoes: modos.sugestoes(), arquivo: 'dentro do Du-Du' };
  });

  try { ipcMain.removeHandler('modos:save'); } catch (_) {}
  ipcMain.handle('modos:save', (_e, m) => require('../features/modos').salvar(m));

  try { ipcMain.removeHandler('modos:run'); } catch (_) {}
  ipcMain.handle('modos:run', async (_e, nome) => {
    try { return await require('../features/modos').rodar(String(nome || '')); }
    catch (e) { return { error: 'Não consegui executar o modo.' }; }
  });


  /* ---- Direct V1 Compatibility Handlers (Part 2) ---- */
  try { ipcMain.removeHandler('dia:estado'); } catch (_) {}
  ipcMain.handle('dia:estado', () => diary.estado());

  try { ipcMain.removeHandler('dia:look'); } catch (_) {}
  ipcMain.handle('dia:look', () => diary.look());

  try { ipcMain.removeHandler('dia:lookSet'); } catch (_) {}
  ipcMain.handle('dia:lookSet', (_e, x) => diary.lookSet(x));

  try { ipcMain.removeHandler('dia:unlock'); } catch (_) {}
  ipcMain.handle('dia:unlock', (_e, p) => diary.unlock(p));

  try { ipcMain.removeHandler('dia:lock'); } catch (_) {}
  ipcMain.handle('dia:lock', () => diary.lock());

  try { ipcMain.removeHandler('dia:salvar'); } catch (_) {}
  ipcMain.handle('dia:salvar', (_e, e) => diary.salvar(e));

  try { ipcMain.removeHandler('dia:apagar'); } catch (_) {}
  ipcMain.handle('dia:apagar', (_e, id) => diary.apagar(id));

  /* metas de longo prazo (diário) */
  for (const ch of ['dia:metas', 'dia:metaSalvar', 'dia:metaApagar']) { try { ipcMain.removeHandler(ch); } catch (_) {} }
  ipcMain.handle('dia:metas', () => diary.metas());
  ipcMain.handle('dia:metaSalvar', (_e, m) => diary.metaSalvar(m));
  ipcMain.handle('dia:metaApagar', (_e, id) => diary.metaApagar(id));

  try { ipcMain.removeHandler('dia:auto'); } catch (_) {}
  ipcMain.handle('dia:auto', (_e, d) => diary.auto(d));

  try { ipcMain.removeHandler('dia:autoSet'); } catch (_) {}
  ipcMain.handle('dia:autoSet', (_e, v) => diary.autoSet(v));

  /* dia:pin = PIN do diário (diario.html: diaPin(novo, antigo)). Fixar notas usa diary.pin(nome, acao). */
  try { ipcMain.removeHandler('dia:pin'); } catch (_) {}
  ipcMain.handle('dia:pin', (_e, novo, antigo) => diary.setPin(novo, antigo));

  try { ipcMain.removeHandler('dia:resumo'); } catch (_) {}
  ipcMain.handle('dia:resumo', (_e, d) => diary.resumo(d));

  try { ipcMain.removeHandler('dia:exportar'); } catch (_) {}
  ipcMain.handle('dia:exportar', (_e, md) => diary.exportar(md));

  try { ipcMain.removeHandler('folga:get'); } catch (_) {}
  ipcMain.handle('folga:get', () => state.get('folga', { on: false, horarios: [] }));

  try { ipcMain.removeHandler('folga:set'); } catch (_) {}
  ipcMain.handle('folga:set', (_e, a) => { state.set('folga', a); return true; });

  /* mural (features/mural.js, renderer/mural.html) */
  {
    const mural = () => require('../features/mural');
    const { shell, BrowserWindow, app } = require('electron');
    for (const c of ['mural:ler', 'mural:gravar', 'mural:lista', 'mural:apagar', 'mural:arquivo', 'mural:abrirArquivo', 'mural:link', 'mural:novoFilho', 'mural:abrir', 'mural:exportar', 'mural:metas']) {
      try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ }
    }
    ipcMain.handle('mural:ler', (_e, id) => { try { require('../features/ponte').muralAberto(id); } catch (e) { _avisaErro('ipc-compat-janelas:305', e); } return mural().ler(id); });
    ipcMain.handle('mural:gravar', (_e, id, m) => mural().gravar(id, m));
    ipcMain.handle('mural:lista', () => mural().lista());
    ipcMain.handle('mural:apagar', (_e, id) => mural().apagar(String(id || '')));
    ipcMain.handle('mural:arquivo', (_e, c) => mural().guardaArquivo(String(c || '')));
    try { ipcMain.removeHandler('mural:baixar'); } catch (_) { /* esperado: ainda não registrado */ }
    ipcMain.handle('mural:baixar', (_e, u, ref) => mural().guardaUrl(String(u || ''), ref));
    try { ipcMain.removeHandler('mural:colar'); } catch (_) { /* esperado: ainda não registrado */ }
    ipcMain.handle('mural:colar', () => require('../features/mural-colar').ler());
    ipcMain.handle('mural:novoFilho', () => mural().novoIdFilho());
    ipcMain.handle('mural:abrir', (_e, id) => mural().abrir(String(id || 'geral')));
    ipcMain.handle('mural:metas', () => { try { const m = require('../features/diary').metas(); return Array.isArray(m) ? m.map((x) => String((x && x.titulo) || '')).filter(Boolean).slice(0, 30) : []; } catch (e) { _avisaErro('ipc-compat-janelas:316', e); return []; } });
    ipcMain.handle('mural:abrirArquivo', async (_e, src) => {
      try {
        const p = require('url').fileURLToPath(String(src || ''));
        if (!p.startsWith(require('path').join(app.getPath('userData'), 'murais'))) return { ok: false };   // só o que o mural guardou
        const r = await shell.openPath(p); return { ok: !r, msg: r || '' };
      } catch (e) { _avisaErro('ipc-compat-janelas:322', e); return { ok: false }; }
    });
    ipcMain.handle('mural:link', (_e, url) => { if (/^https?:\/\//i.test(String(url || ''))) { shell.openExternal(String(url)); return { ok: true }; } return { ok: false }; });
    /* o: { fmt: 'png' | 'pdf' } (28/12: PDF; o mural põe a tela no jeito antes — mural/exportar.js) */
    ipcMain.handle('mural:exportar', async (e, nome, o) => {
      try {
        const w = BrowserWindow.fromWebContents(e.sender);
        const img = await w.webContents.capturePage();
        const pdf = !!(o && o.fmt === 'pdf');
        const pasta = require('path').join(app.getPath('pictures'), 'Du-Du Murais');
        require('fs').mkdirSync(pasta, { recursive: true });
        const base = String(nome || 'mural').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60) || 'mural';
        const arq = require('path').join(pasta, base + ' ' + new Date().toISOString().slice(0, 10) + (pdf ? '.pdf' : '.png'));
        if (pdf) { const t = img.getSize(); require('fs').writeFileSync(arq, require('../features/mural-pdf').jpegParaPdf(img.toJPEG(92), t.width, t.height)); }
        else require('fs').writeFileSync(arq, img.toPNG());
        shell.showItemInFolder(arq);
        return { ok: true, arq };
      } catch (err) { _avisaErro('ipc-compat-janelas:339', err); return { ok: false, msg: 'Não consegui salvar a imagem.' }; }
    });
  }

  /* atalhos do Du-Du (Configurações → Atalhos; features/atalhos.js) */
  try { ipcMain.removeHandler('atalhos:ler'); } catch (_) { /* esperado: ainda não registrado */ }
  try { ipcMain.removeHandler('atalhos:trocar'); } catch (_) { /* esperado: ainda não registrado */ }
  ipcMain.handle('atalhos:ler', () => require('../features/atalhos').ler());
  ipcMain.handle('atalhos:trocar', (_e, qual, novo) => require('../features/atalhos').trocar(String(qual || ''), String(novo || ''), { windows, trocaBarra: _trocaAtalho }));

  /* PureRef no mural (features/pureref.js) */
  {
    const pr = () => require('../features/pureref');
    const { dialog, BrowserWindow } = require('electron');
    for (const c of ['pureref:abrir', 'pureref:previa', 'pureref:extrair', 'pureref:mandar', 'pureref:escolherExe', 'pureref:tem']) {
      try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ }
    }
    ipcMain.handle('pureref:tem', () => !!pr().achar());
    ipcMain.handle('pureref:abrir', (_e, p) => pr().abrir(String(p || '')));
    ipcMain.handle('pureref:previa', (_e, p) => pr().previa(String(p || '')));
    ipcMain.handle('pureref:extrair', (_e, p) => pr().extrair(String(p || '')));
    ipcMain.handle('pureref:mandar', (_e, srcs) => {
      /* o mural manda file:// (cópias do mural) ou dudu-asset://gal/o/<id> (Galeria): vira caminho no disco */
      const caminhos = (Array.isArray(srcs) ? srcs : []).slice(0, 300).map((s) => {
        s = String(s || '');
        try {
          if (/^file:\/\//.test(s)) return require('url').fileURLToPath(s);
          const m = /^dudu-asset:\/\/gal\/[ot]\/(.+)$/.exec(s);
          if (m) { const g = require('../features/galeria'); const id = decodeURIComponent(m[1]); const it = g.item && g.item(id); return (it && it.path) || g.arquivo(id); }
        } catch (e) { _avisaErro('ipc-compat-janelas:368', e); }
        return null;
      }).filter(Boolean);
      return pr().mandar(caminhos);
    });
    ipcMain.handle('pureref:escolherExe', async (e) => {
      const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Onde está o PureRef.exe?', properties: ['openFile'], filters: [{ name: 'PureRef', extensions: ['exe'] }] });
      if (r.canceled || !r.filePaths.length) return { ok: false, cancelado: true };
      return pr().guardarExe(r.filePaths[0]);
    });
  }

  /* roda de programas (windows.openRoda, renderer/roda) */
  try { ipcMain.removeHandler('roda:itens'); } catch (_) { /* esperado: ainda não registrado */ }
  ipcMain.handle('roda:itens', () => windows.rodaItens());
  ipcMain.removeAllListeners('roda:escolher');
  ipcMain.removeAllListeners('roda:adicionar');
  ipcMain.on('roda:escolher', (_e, id) => windows.rodaEscolhe(String(id || '')));
  /* Obsidian (27/12): vault, mandar, trazer quadro, abrir */
  for (const c of ['obsidian:estado', 'obsidian:definir', 'obsidian:escolher', 'obsidian:auto', 'obsidian:mandar', 'obsidian:trazer', 'obsidian:abrir', 'obsidian:puxar', 'obsidian:instalarRest']) { try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ } }
  const obs = () => require('../features/obsidian');
  ipcMain.handle('obsidian:estado', () => obs().estado());
  ipcMain.handle('obsidian:definir', (_e, p) => obs().definir(String(p || '')));
  ipcMain.handle('obsidian:auto', (_e, v) => obs().setAuto(!!v));
  ipcMain.handle('obsidian:mandar', () => obs().mandar());
  ipcMain.handle('obsidian:puxar', () => obs().puxar());
  ipcMain.handle('obsidian:instalarRest', () => obs().instalarRest());   // baixa o plugin Local REST API para o vault   // traz o que mudou no Obsidian (tarefas e diário)
  setTimeout(() => { try { obs().vigiar(); } catch (e) { _avisaErro('ipc-compat-janelas:395', e); } }, 6000);   // "sozinho" ligado: fica de olho no vault
  ipcMain.handle('obsidian:escolher', async (e) => { const { dialog, BrowserWindow } = require('electron'); const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Pasta do seu vault do Obsidian', properties: ['openDirectory'], defaultPath: obs().vault() || undefined }); return r.canceled ? null : r.filePaths[0]; });
  ipcMain.handle('obsidian:trazer', async (e) => {
    const { dialog, BrowserWindow } = require('electron'), v = obs().vault();
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Quadro do Obsidian (.canvas)', properties: ['openFile'], defaultPath: v || undefined, filters: [{ name: 'Quadro do Obsidian', extensions: ['canvas'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    try { const t = obs().trazer(r.filePaths[0]); if (t.ok) { try { require('../windows').openMural(t.id); } catch (er) { _avisaErro('ipc-compat-janelas:401', er); } } return t; } catch (er) { _avisaErro('ipc-compat-janelas:401', er); return { ok: false, msg: 'Não consegui ler esse quadro.' }; }
  });
  // sons dos programas (27/12): pacote (auto/suave/maquina/mecanico/madeira/bolha/chip/papel/mudo), volume, mudo geral e por programa
  for (const c of ['sons:uiLer', 'sons:uiDefinir']) { try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ } }
  const SONS_PAC = ['auto', 'suave', 'maquina', 'mecanico', 'madeira', 'bolha', 'chip', 'papel', 'mudo'];
  const sonsLer = () => {
    const c = config.get('sons.ui', {}) || {};
    return { pacote: SONS_PAC.includes(c.pacote) ? c.pacote : 'auto', volume: typeof c.volume === 'number' ? Math.max(0, Math.min(1, c.volume)) : 0.6, mudo: c.mudo === true, programas: (c.programas && typeof c.programas === 'object') ? c.programas : {} };
  };
  ipcMain.handle('sons:uiLer', () => sonsLer());
  ipcMain.handle('sons:uiDefinir', (_e, p) => {
    const c = sonsLer(); p = p || {};
    if (SONS_PAC.includes(p.pacote)) c.pacote = p.pacote;
    if (typeof p.volume === 'number' && isFinite(p.volume)) c.volume = Math.max(0, Math.min(1, p.volume));
    if (typeof p.mudo === 'boolean') c.mudo = p.mudo;
    if (p.programa && typeof p.programa === 'string' && typeof p.ligado === 'boolean') c.programas[p.programa.slice(0, 30)] = p.ligado;
    try { config.set('sons.ui', c); } catch (e) { _avisaErro('ipc-compat-janelas:417', e); }
    return c;
  });
  ipcMain.handle('obsidian:abrir', () => { const v = obs().vault(); if (!v) return { ok: false }; require('electron').shell.openExternal('obsidian://open?path=' + encodeURIComponent(require('path').join(v, 'Du-Du', 'Leia-me.md'))); return { ok: true }; });
  /* Alt + arrastar move a janela inteira, como no PureRef (27/12, Mural): o main segue o mouse a cada 8 ms */
  let _segue = null;
  const _soltaJanela = () => { if (_segue) { clearInterval(_segue.t); _segue = null; } };
  ipcMain.removeAllListeners('janela:pega'); ipcMain.removeAllListeners('janela:solta');
  ipcMain.on('janela:pega', (e) => {
    _soltaJanela();
    const { BrowserWindow, screen } = require('electron');
    const w = BrowserWindow.fromWebContents(e.sender); if (!w || w.isDestroyed() || w.isMaximized() || w.isFullScreen()) return;
    const p = screen.getCursorScreenPoint(), [x, y] = w.getPosition(), [lw, lh] = w.getSize(), t0 = Date.now();
    const a = { w, dx: p.x - x, dy: p.y - y, lx: p.x, ly: p.y, t0, lw, lh };
    a.t = setInterval(() => {
      if (w.isDestroyed() || Date.now() - a.t0 > 60000) { _soltaJanela(); return; }   // nunca fica preso no mouse
      const q = screen.getCursorScreenPoint(); if (q.x === a.lx && q.y === a.ly) return;
      a.lx = q.x; a.ly = q.y;
      try { w.setBounds({ x: Math.round(q.x - a.dx), y: Math.round(q.y - a.dy), width: a.lw, height: a.lh }); } catch (er) { _soltaJanela(); /* esperado: janela fechando */ }
    }, 8);
    _segue = a;
  });
  ipcMain.on('janela:solta', () => _soltaJanela());
  for (const c of ['roda:icone', 'roda:subMenu', 'icones:ler']) { try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ } }
  ipcMain.handle('roda:subMenu', (_e, nome, tipo) => require('../windows').rodaSubMenu(String(nome || ''), tipo === 'pasta' ? 'pasta' : 'site'));   // botão direito num site/pasta da roda
  ipcMain.handle('roda:icone', (e, id, nome) => { require('../windows').rodaIconeMenu(String(id || '').slice(0, 300), String(nome || '').slice(0, 60), require('electron').BrowserWindow.fromWebContents(e.sender)); return true; });
  ipcMain.handle('icones:ler', () => require('../windows').iconesProprios());   // ícones trocados pela pessoa (roda e coluna)   // botão direito numa fatia: trocar o ícone
  for (const c of ['roda:subAdicionar', 'roda:subTirar']) { try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ } }
  ipcMain.handle('roda:subAdicionar', (_e, i, s) => require('../features/roda').subAdicionar(i, s && typeof s === 'object' ? s : {}));
  ipcMain.handle('roda:subTirar', (_e, i, j) => require('../features/roda').subTirar(i, j));
  ipcMain.on('roda:adicionar', (_e, d) => windows.rodaAdicionar(d && typeof d === 'object' ? d : {}));   // "+" numa vaga vazia
  ipcMain.removeAllListeners('roda:fechar');
  ipcMain.on('roda:fechar', () => windows.rodaFecha());
  /* 2ª aba da roda: programas do PC (Configurações → Roda de programas) */
  for (const c of ['roda:pcLer', 'roda:pcSalvar', 'roda:pcEscolher', 'roda:mapeados', 'roda:dock', 'roda:engrenagem', 'roda:fixo', 'roda:todos', 'roda:ordem', 'roda:pcAuto', 'roda:pcTroca']) { try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ } }
  ipcMain.handle('roda:pcLer', () => require('../features/roda').pcLer());
  ipcMain.handle('roda:pcSalvar', (_e, l) => require('../features/roda').pcSalvar(l));
  ipcMain.handle('roda:mapeados', () => Object.entries(config.get('programs', {}) || {}).filter(([, c]) => typeof c === 'string' && c).map(([nome, caminho]) => ({ nome, caminho })).slice(0, 80));
  /* coluna de programas ao lado da barra: desligada por padrão (a roda faz o mesmo); o código continua, só liga se a pessoa quiser */
  for (const c of ['ponte:destinos', 'ponte:mandar']) { try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ } }
  ipcMain.handle('ponte:destinos', (_e, origem) => require('../features/ponte').destinos(String(origem || '')));
  ipcMain.handle('ponte:mandar', (_e, destino, item) => require('../features/ponte').mandar(destino, item));
  /* Fase 0 parte 3: histórico de mudanças dos dados e "voltar para esta versão" (Configurações → Desfazer mudanças) */
  for (const c of ['dados:historico', 'dados:restaurar']) { try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ } }
  ipcMain.handle('dados:historico', () => require('../dados').historico());
  ipcMain.handle('dados:restaurar', (_e, id, reiniciar) => {
    const r = require('../dados').restaurar(String(id || ''));
    if (r.ok && reiniciar) setTimeout(() => { try { const { app } = require('electron'); app.relaunch(); app.quit(); } catch (e) { _avisaErro('ipc-compat-janelas:464', e); } }, 600);
    return r;
  });
  ipcMain.handle('roda:todos', () => require('../windows').rodaTodos());
  ipcMain.handle('roda:ordem', (_e, ids) => require('../windows').rodaSalvar(ids));
  ipcMain.handle('roda:pcTroca', (_e, i, j) => require('../features/roda').pcTroca(i, j));
  ipcMain.handle('roda:pcAuto', (_e, v) => { if (typeof v === 'boolean') config.set('roda.pcAuto', v); return config.get('roda.pcAuto', true) !== false; });
  ipcMain.handle('roda:dock', (_e, v) => {
    if (typeof v === 'boolean') { config.set('barra.dock', v); try { require('../windows').dockVer(v); } catch (e) { _avisaErro('ipc-compat-janelas:472', e); } }
    return config.get('barra.dock', false) === true;
  });
  ipcMain.handle('roda:fixo', (_e, v) => {   // roda fixa no meio da tela (direção a partir de onde o mouse estava)
    if (typeof v === 'boolean') { try { config.set('roda.fixo', v); } catch (e) { _avisaErro('ipc-compat-janelas:476', e); } }
    return config.get('roda.fixo', false) === true;
  });
  ipcMain.handle('roda:engrenagem', (_e, v) => {   // engrenagem solta ao lado da barra (abre as Configurações)
    if (typeof v === 'boolean') { try { require('../windows').engrenagemVer(v); } catch (e) { _avisaErro('ipc-compat-janelas:480', e); } }
    return config.get('barra.engrenagem', true) !== false;
  });
  ipcMain.handle('roda:pcEscolher', async (e) => {
    const { dialog, BrowserWindow } = require('electron');
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Escolha um programa para a roda', properties: ['openFile'], filters: [{ name: 'Programas e atalhos', extensions: ['exe', 'lnk', 'bat', 'cmd', 'url'] }] });
    return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
  });

  /* tarefas: a janela manda { op, ... } e espera { listas, tarefas, ... } (features/tarefas.js). Antes este bloco
   * guardava uma lista simples num formato que a janela não entendia: ela abria vazia. */
  try { ipcMain.removeHandler('tarefas:get'); } catch (_) {}
  ipcMain.handle('tarefas:get', () => require('../features/tarefas').dados());

  try { ipcMain.removeHandler('tarefas:op'); } catch (_) {}
  ipcMain.handle('tarefas:op', (_e, o) => require('../features/tarefas').op(o));
  /* página do projeto (27/12): diário de bordo e pasta do PC */
  for (const c of ['tarefas:bordo', 'tarefas:pasta', 'tarefas:visao']) { try { ipcMain.removeHandler(c); } catch (_) { /* esperado: ainda não registrado */ } }
  ipcMain.handle('tarefas:bordo', (_e, nome) => { try { return require('../features/diary').doProjeto(String(nome || '')); } catch (e) { _avisaErro('ipc-compat-janelas:498', e); return { trancado: false, itens: [] }; } });
  ipcMain.handle('tarefas:pasta', async (e, id, escolher) => {
    const T = require('../features/tarefas'), l = T.dados().listas.find((x) => x.id === id);
    if (!l) return { ok: false };
    if (escolher || !l.pasta) {
      const { dialog, BrowserWindow } = require('electron');
      const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Pasta do projeto “' + l.nome + '”', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths[0]) return { ok: false };
      T.op({ op: 'lproj', id, pasta: r.filePaths[0] });
      return { ok: true, pasta: r.filePaths[0] };
    }
    const erro = await require('electron').shell.openPath(l.pasta);
    return { ok: !erro, msg: erro || '' };
  });
  ipcMain.handle('tarefas:visao', (_e, ano) => { const a = +ano || new Date().getFullYear(); return require('../features/mural').abrir('visao-' + a); });

  try { ipcMain.removeHandler('tarefas:lemb'); } catch (_) {}
  ipcMain.handle('tarefas:lemb', (_e, o) => require('../features/tarefas').lemb(o));

  try { ipcMain.removeHandler('shortcut:get'); } catch (_) {}
  ipcMain.handle('shortcut:get', () => state.get('atalho', 'Control+Alt+L'));

  try { ipcMain.removeHandler('shortcut:set'); } catch (_) {}
  ipcMain.handle('shortcut:set', (_e, a) => _trocaAtalho(a, windows));

  try { ipcMain.removeHandler('shortcut:reset'); } catch (_) {}
  ipcMain.handle('shortcut:reset', () => {
    const a = 'Control+Alt+L';
    _trocaAtalho(a, windows);   // se o padrão também estiver ocupado, mantém o atual
    return state.get('atalho', a);
  });

  try { ipcMain.removeHandler('eleven:vozes'); } catch (_) {}
  ipcMain.handle('eleven:vozes', () => cloud.elevenVoices());

  try { ipcMain.removeHandler('eleven:chave'); } catch (_) {}
  ipcMain.handle('eleven:chave', (_e, k) => { config.set('tts.eleven.key', k); try { tts.resetAvisos(); } catch (_e) { _avisaErro('ipc-compat-janelas:534', _e); } return true; });

  try { ipcMain.removeHandler('fish:chave'); } catch (_) {}
  ipcMain.handle('fish:chave', (_e, k) => { config.set('tts.fish.key', k); try { tts.resetAvisos(); } catch (_e) { _avisaErro('ipc-compat-janelas:537', _e); } return true; });   // config.set já tira espaços
}

module.exports = { _sorteiaEstilo, _estilosDaBarra, _registerJanelasV1 };
