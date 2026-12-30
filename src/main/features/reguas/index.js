'use strict';
const { avisa: _avisaErro } = require('../../utils/aviso-erro');
/**
 * @module reguas
 * @description Réguas por cima da tela (28/12, pedido do Lucas: "as réguas com overlay do Lazy Nezumi", sem a
 * estabilização). Uma janela transparente, sempre por cima, que deixa o clique passar, desenhando câmera, guias,
 * perspectiva e réguas por cima de qualquer programa (Clip Studio, Krita, Photoshop…). Reaproveita os módulos de
 * renderer/bancada/extras (os mesmos do Eizou).
 *
 * Módulo separado de propósito: tudo fica aqui, em renderer/reguas/ e no preload/reguas-preload.js. Para tirar,
 * apague a linha `_passo('reguas', …)` no index.js. Nada do Du-Du depende dele.
 *
 *   atalhos (config):  reguas.atalho        "Ctrl+Alt+R"  mostra/esconde
 *                      reguas.atalhoEditar  "Ctrl+Alt+E"  modo ajustar (a janela pega o mouse; Esc volta)
 *                      reguas.atalhoPredef  true          Ctrl+Alt+1…9 trocam de predefinição
 *   reguas.auto   'clip' | 'desenho' | 'sempre'   — 'clip': só com o Clip Studio na frente; 'desenho' (28/12): com qualquer
 *                 programa de desenho conhecido (Krita, Photoshop, SAI, MediBang…); esconde nos outros e em jogo
 *   reguas.atual  { camera, guias, persp, reguas }   (o "D.extras" da tela)
 *   reguas.predef [{ nome, extras }]
 */
const path = require('path');
const config = () => require('../../config-store');
let _win = null, _ligado = false, _editando = false, _poll = null, _regs = [], _capturando = false, _sobreAlca = false;
const PADRAO_ATUAL = { camera: { on: true, escurece: 0, prop: '16:9', tam: 70 }, guias: {}, persp: { on: true, pts: [] }, reguas: { on: true, lista: [] } };
const PROG = {
  clip: /clipstudiopaint|clip studio/i,
  /* 28/12 (LIL: "fazer o overlay funcionar pra outros programas de desenho"): nome do processo ou do .exe */
  desenho: /clipstudiopaint|clip studio|krita|photoshop|sai2?\.exe|paint ?tool ?sai|medibang|firealpaca|aseprite|opentoonz|tahoma|tvpaint|toon ?boom|harmony|blender|affinity|rebelle|artrage|paintstorm|gimp|inkscape|illustrator|animate\.exe|mypaint|corelpainter|painter|procreate|ibispaint|autodesk sketchbook|sketchbook|xppen|huion|zbrush|substance/i
};

function _janela() {
  if (_win && !_win.isDestroyed()) return _win;
  const { BrowserWindow } = require('electron');
  _win = new BrowserWindow({
    width: 800, height: 600, show: false, transparent: true, frame: false, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false,
    /* focusable fica ligado: no Windows, uma janela criada sem foco nunca mais aceita teclado (o modo ajustar não
     * funcionava). Ela não rouba o foco porque só aparece com showInactive e deixa o clique passar. */
    alwaysOnTop: true, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, '..', '..', '..', 'preload', 'reguas-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false }
  });
  _win.setMenu(null);
  _win.setAlwaysOnTop(true, 'screen-saver', 1);
  _win.setIgnoreMouseEvents(true, { forward: true });
  _win.loadFile(require('../../utils/paths').rendererHtml('reguas', 'index.html')).catch((e) => _avisaErro('reguas:45', e));
  _win.on('closed', () => { _win = null; _ligado = false; _editando = false; _sobreAlca = false; });
  /* 28/12 (Lucas: "não posso mexer na minha tela enquanto não liberar, e quando dou tab ele não libera sozinho"):
   * no modo ajustar, trocar de janela (Alt+Tab, clicar na barra de tarefas, Win) devolve o clique para o programa */
  _win.on('blur', () => {
    if (_editando && !_capturando) { console.log('[reguas] perdeu o foco: deixando o clique passar'); editar(false); }
    else if (_sobreAlca) { _sobreAlca = false; _aplicaMouse(); }
  });
  return _win;
}
/* 30/12: o overlay só captura o mouse em cima de um ponto de fuga/alça (ou no modo ajustar). O resto atravessa. */
function _aplicaMouse() {
  if (!_win || _win.isDestroyed()) return;
  const captura = _editando || (_sobreAlca && _ligado);
  _win.setIgnoreMouseEvents(!captura, { forward: true });
}
function mouseAlca(on) {
  _sobreAlca = !!on && _ligado && !_editando && !!_win && !_win.isDestroyed() && _win.isVisible();
  _aplicaMouse();
  if (!_sobreAlca && !_editando && _win && !_win.isDestroyed() && _win.isFocused && _win.isFocused() && _win.blur) _win.blur();
  return { ok: true, captura: _editando || _sobreAlca };
}
function _cobreTela() {
  const { screen } = require('electron');
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const b = d.bounds;
  _janela().setBounds({ x: b.x, y: b.y, width: b.width, height: b.height });
}
function _manda(canal, dado) { try { if (_win && !_win.isDestroyed()) _win.webContents.send(canal, dado); } catch (e) { _avisaErro('reguas:73', e); } }

function estado() {
  const a = config().get('reguas.atual', null);
  return { atual: a && typeof a === 'object' ? a : JSON.parse(JSON.stringify(PADRAO_ATUAL)), predef: predefs(), auto: config().get('reguas.auto', 'clip'), editando: _editando, ligado: _ligado,
    atalhos: { mostrar: config().get('reguas.atalho', 'Ctrl+Alt+R'), editar: config().get('reguas.atalhoEditar', 'Ctrl+Alt+E') } };
}
function predefs() { const v = config().get('reguas.predef', []); return (Array.isArray(v) ? v : []).filter((p) => p && p.nome && p.extras).slice(0, 30); }
const _pequeno = (x) => { try { const s = JSON.stringify(x); return s.length < 60000 ? JSON.parse(s) : null; } catch (e) { return null; /* esperado: não vira JSON */ } };
function gravar(atual) { const a = _pequeno(atual); if (a && typeof a === 'object') config().set('reguas.atual', a); return { ok: !!a }; }
function salvarPredef(nome, extras) {
  const n = String(nome || '').trim().slice(0, 40), e = _pequeno(extras);
  if (!n || !e) return { ok: false, msg: 'Dê um nome.' };
  const L = predefs().filter((p) => p.nome.toLowerCase() !== n.toLowerCase()); L.push({ nome: n, extras: e });
  config().set('reguas.predef', L.slice(-30));
  return { ok: true, predef: predefs() };
}
function apagarPredef(nome) { config().set('reguas.predef', predefs().filter((p) => p.nome !== nome)); return { ok: true, predef: predefs() }; }
function usarPredef(i) { const p = predefs()[i]; if (!p) return false; config().set('reguas.atual', p.extras); _manda('reguas:estado', estado()); return true; }

function _emJogo() { try { return !!require('../../game/game-detector').isActive(); } catch (e) { return false; /* esperado: sem detector */ } }
/* modo automático: olha o programa da frente (o mesmo PowerShell quente da roda) e mostra só com o Clip Studio */
async function _confere() {
  if (!_ligado || _editando) return;
  const modo = config().get('reguas.auto', 'clip');
  let ver = true;
  if (_emJogo()) ver = false;
  else if (PROG[modo]) {
    try {
      const f = await require('../../capture/window-detect').getForegroundWindow({ timeoutMs: 3000 });
      const nome = (f && (f.processName + ' ' + f.exePath)) || '';
      if (/du-?du|electron/i.test(nome)) return;   // o próprio Du-Du na frente: deixa como está
      ver = PROG[modo].test(nome);
    } catch (e) { return; /* esperado: PowerShell ocupado — tenta de novo no próximo */ }
  }
  if (!_win || _win.isDestroyed()) return;
  if (ver && !_win.isVisible()) { _cobreTela(); _win.showInactive(); }
  else if (!ver && _win.isVisible()) _win.hide();
}
function mostrar(on) {
  _ligado = on === undefined ? !_ligado : !!on;
  _sobreAlca = false;
  if (_ligado) { _janela(); _cobreTela(); _win.showInactive(); clearInterval(_poll); _poll = setInterval(_confere, 1500); _confere(); }
  else { clearInterval(_poll); _poll = null; editar(false); if (_win && !_win.isDestroyed()) _win.hide(); }
  _aplicaMouse();
  _manda('reguas:modo', _modo());
  return { ok: true, ligado: _ligado, msg: _ligado ? 'Réguas na tela (' + config().get('reguas.atalho', 'Ctrl+Alt+R') + ' esconde; duas vezes rápido ajusta).' : 'Réguas escondidas.' };
}
const _modo = () => ({ editando: _editando, ligado: _ligado });
/* 29/12 (Lucas: "ligar/desligar overlay ficasse aqui, não na roda"): o olho no título do painel Layout. Desligar daqui
 * tira as guias da tela e deixa o painel aberto (para ligar de novo no mesmo botão); a janela só some ao fechar o ajuste. */
function ligar(on) {
  if (!_editando) return mostrar(on);
  _ligado = !!on; if (!_ligado) _sobreAlca = false; clearInterval(_poll); _poll = _ligado ? setInterval(_confere, 1500) : null;
  _aplicaMouse();
  _manda('reguas:modo', _modo());
  return { ok: true, ligado: _ligado };
}
/* ajustar: a janela passa a pegar o mouse e o teclado; sair devolve o clique para o programa de baixo */
function editar(on) {
  _editando = on === undefined ? !_editando : !!on;
  _sobreAlca = false;
  if (_editando && !_ligado) mostrar(true);
  if (!_win || _win.isDestroyed()) return { ok: true, editando: _editando };
  if (_editando) { _cobreTela(); _win.setIgnoreMouseEvents(false); _win.show(); _win.moveTop(); _win.focus(); }
  else { _sobreAlca = false; _win.setIgnoreMouseEvents(true, { forward: true }); _win.blur(); if (!_ligado) _win.hide(); }
  console.log('[reguas] ' + (_editando ? 'ajustando' : 'pronto (clique passa)'));
  _manda('reguas:modo', _modo());
  return { ok: true, editando: _editando };
}

/* 28/12: atalho da roda (🛠️ › Detectar perspectiva da tela): entra no modo ajustar e pede para o painel começar a escolher a área */
function detectar() {
  editar(true);
  setTimeout(() => _manda('reguas:detectar', {}), 350);   // dá tempo da janela pegar o mouse e o painel abrir
  return { ok: true, msg: 'Arraste um retângulo em volta do desenho.' };
}
/* 30/12: comandos da fatia Réguas / Layout da roda. Os que dependem da janela vão para o renderer, que usa as funções
 * já existentes (pontos de fuga, realinhar, acompanhamento). O clique continua atravessando fora do modo ajustar. */
function _mandaComando(acao, atraso) {
  const env = () => _manda('reguas:comando', { acao: acao });
  const wc = _win && !_win.isDestroyed() ? _win.webContents : null;
  if (wc && wc.isLoading && wc.isLoading()) wc.once('did-finish-load', () => setTimeout(env, atraso || 60));
  else setTimeout(env, atraso || 0);
}
function comandoRoda(acao) {
  const a = String(acao || '');
  if (a === 'mostrar') {
    const on = !_ligado;
    if (_editando) ligar(on); else mostrar(on);
    return { ok: true, ligado: _ligado, msg: _ligado ? 'Réguas na tela.' : 'Réguas escondidas.' };
  }
  if (a === 'ajustar') { editar(); return { ok: true, editando: _editando, msg: _editando ? 'Ajustando as réguas.' : 'Clique volta a passar.' }; }
  if (a === 'painel') { if (!_ligado) mostrar(true); editar(true); return { ok: true, editando: _editando, msg: 'Painel Layout aberto.' }; }
  if (a === 'realinhar') {
    if (!_ligado) mostrar(true);
    editar(true);
    _mandaComando('realinhar', 350);
    return { ok: true, msg: 'Realinhar: clique os 2 primeiros pontos na folha.' };
  }
  if (a === 'pontos' || a === 'acompanhar') {
    const visivel = _win && !_win.isDestroyed() && _win.isVisible();
    if (!_ligado || !visivel) mostrar(true);
    _mandaComando(a, visivel ? 0 : 350);
    return { ok: true, msg: a === 'pontos' ? 'Trocando os pontos de fuga…' : 'Alternando o acompanhamento da folha…' };
  }
  return { ok: false, msg: 'Comando das réguas desconhecido.' };
}
function iniciar() {
  parar();
  const { globalShortcut, ipcMain } = require('electron');
  const reg = (a, fn) => { if (!a) return false; try { if (globalShortcut.register(a, fn)) { _regs.push(a); return true; } console.warn('[reguas] atalho em uso por outro programa: ' + a); } catch (e) { _avisaErro('reguas:184', e); } return false; };
  /* Ctrl+Alt+R: mostra/esconde; apertar DUAS vezes rápido entra no modo ajustar (o Ctrl+Alt+E pode estar com outro
   * programa ou virar caractere do AltGr em alguns teclados — 28/12, "Ctrl+Alt+E não faz nada") */
  let _ultR = 0, _timerR = null;
  const okR = reg(config().get('reguas.atalho', 'Ctrl+Alt+R'), () => {
    const agora = Date.now();
    if (agora - _ultR < 450) { clearTimeout(_timerR); _ultR = 0; editar(true); return; }
    _ultR = agora; clearTimeout(_timerR);
    _timerR = setTimeout(() => { if (_editando) editar(false); else mostrar(); }, 460);
  });
  const okE = reg(config().get('reguas.atalhoEditar', 'Ctrl+Alt+E'), () => { console.log('[reguas] Ctrl+Alt+E apertado'); editar(); });
  console.log('[reguas] atalhos: ' + config().get('reguas.atalho', 'Ctrl+Alt+R') + (okR ? ' ok' : ' FALHOU') + ' (2x = ajustar), ' + config().get('reguas.atalhoEditar', 'Ctrl+Alt+E') + (okE ? ' ok' : ' FALHOU'));
  if (config().get('reguas.atalhoPredef', true) !== false) for (let i = 1; i <= 9; i++) reg('Ctrl+Alt+' + i, () => { if (usarPredef(i - 1) && !_ligado) mostrar(true); });
  const h = (c, f) => { try { ipcMain.removeHandler(c); } catch (e) { /* esperado: ainda não tinha */ } ipcMain.handle(c, f); };
  h('reguas:estado', () => estado());
  h('reguas:gravar', (_e, a) => gravar(a));
  h('reguas:salvarPredef', (_e, n, x) => salvarPredef(n, x));
  h('reguas:apagarPredef', (_e, n) => apagarPredef(n));
  h('reguas:usarPredef', (_e, i) => ({ ok: usarPredef(+i) }));
  h('reguas:editar', (_e, on) => editar(on));
  h('reguas:mostrar', (_e, on) => mostrar(on));
  h('reguas:ligar', (_e, on) => ligar(on));
  h('reguas:mouseAlca', (_e, on) => mouseAlca(on));
  /* 28/12: foto de um pedaço da tela para o "Detectar perspectiva" das réguas. A janela das réguas fica fora da foto
   * (proteção de captura do Windows) e volta logo depois; r em pixels da tela (DIP), devolve PNG em data: */
  h('reguas:captura', async (_e, r) => {
    const { desktopCapturer, screen } = require('electron');
    if (!_win || _win.isDestroyed()) return { ok: false, msg: 'Réguas fechadas.' };
    const d = screen.getDisplayMatching(_win.getBounds()), sf = d.scaleFactor || 1;
    try {
      _capturando = true; _win.setContentProtection(true);
      await new Promise((ok) => setTimeout(ok, 120));
      const fontes = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * sf), height: Math.round(d.size.height * sf) } });
      const f = fontes.find((x) => String(x.display_id) === String(d.id)) || fontes[0];
      if (!f) return { ok: false, msg: 'Não consegui tirar a foto da tela.' };
      const q = r && r.w > 8 && r.h > 8 ? { x: Math.max(0, Math.round(r.x * sf)), y: Math.max(0, Math.round(r.y * sf)), width: Math.round(r.w * sf), height: Math.round(r.h * sf) } : null;
      const img = q ? f.thumbnail.crop(q) : f.thumbnail;
      const s = img.getSize();
      return { ok: true, url: img.toDataURL(), w: s.width, h: s.height, escala: sf };
    } catch (e) { _avisaErro('reguas:223', e); return { ok: false, msg: 'Não consegui tirar a foto da tela.' }; }
    finally { _capturando = false; try { if (_win && !_win.isDestroyed()) _win.setContentProtection(false); } catch (e) { /* esperado: janela fechou */ } }
  });
  h('reguas:auto', (_e, m) => { config().set('reguas.auto', m === 'sempre' || m === 'desenho' ? m : 'clip'); _confere(); return estado(); });
  require('./rastreio').iniciar(h);   // 30/12: tracking › etapa 1 (só o teste da captura da janela do Clip)
  return { ok: true };
}
function parar() {
  try { const { globalShortcut } = require('electron'); _regs.forEach((a) => { try { globalShortcut.unregister(a); } catch (e) { /* esperado: já saiu */ } }); } catch (e) { /* esperado: fora do Electron */ }
  _regs = []; clearInterval(_poll); _poll = null;
}

module.exports = { iniciar, parar, mostrar, ligar, editar, detectar, mouseAlca, comandoRoda, estado, gravar, salvarPredef, apagarPredef, usarPredef, predefs, _teste: { PADRAO_ATUAL } };
