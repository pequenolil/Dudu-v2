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

/**
 * @param {object} windows módulo windows.js
 * @param {{ trocaAtalho: (atalho: string, windows: object) => (true|{error:string}) }} o
 */
function _registerJanelasV1(windows, { trocaAtalho: _trocaAtalho }) {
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
      cor: config.get('appearance.cor', null),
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
    const look = { estilo: state.get('barEstilo') || 'cmin', cor: config.get('appearance.cor'), cor2: config.get('appearance.cor2'), dark: config.get('appearance.dark'), alpha: config.get('appearance.alpha'), voz: config.get('tts'), ja: config.get('appearance.ja'), limpo: config.get('appearance.limpo', true), gv: config.get('appearance.gv') };
    windows.broadcast('cmd:theme', look);
    companion.syncTheme(look);
    try { windows.pushNoteTheme(); } catch (_e) { _avisaErro('ipc-compat-janelas:76', _e); }   // Lembretes herda o tema se "nota" estiver marcado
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
    try { windows.broadcast('cmd:theme', require('../utils/bar-look').buildLook(state.get('barEstilo', undefined))); } catch (_e) { _avisaErro('ipc-compat-janelas:144', _e); }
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

  /* tarefas: a janela manda { op, ... } e espera { listas, tarefas, ... } (features/tarefas.js). Antes este bloco
   * guardava uma lista simples num formato que a janela não entendia: ela abria vazia. */
  try { ipcMain.removeHandler('tarefas:get'); } catch (_) {}
  ipcMain.handle('tarefas:get', () => require('../features/tarefas').dados());

  try { ipcMain.removeHandler('tarefas:op'); } catch (_) {}
  ipcMain.handle('tarefas:op', (_e, o) => require('../features/tarefas').op(o));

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
  ipcMain.handle('eleven:chave', (_e, k) => { config.set('tts.eleven.key', k); try { tts.resetAvisos(); } catch (_e) { _avisaErro('ipc-compat-janelas:262', _e); } return true; });

  try { ipcMain.removeHandler('fish:chave'); } catch (_) {}
  ipcMain.handle('fish:chave', (_e, k) => { config.set('tts.fish.key', k); try { tts.resetAvisos(); } catch (_e) { _avisaErro('ipc-compat-janelas:265', _e); } return true; });   // config.set já tira espaços
}

module.exports = { _registerJanelasV1 };
