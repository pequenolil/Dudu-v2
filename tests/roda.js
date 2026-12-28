'use strict';
/**
 * Roda de programas (ideia do Lucas, 24/12; feita em 27/12): atalho global (fora de jogo), janela em volta do cursor,
 * fatias pela direção do mouse, páginas com mais de 8 itens, Esc/clique fora fecha.
 *   node tests/roda.js
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
let ok = 0, falhas = 0;
const checa = (nome, c, det) => { if (c) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const cfg = {};
let abriu = 0;
const original = Module._load;
Module._load = function (req, parent, ...r) {
  if (req === 'electron') return { globalShortcut: { register: () => true, unregister() {} } };
  if (/config-store$/.test(req)) return { get: (k, d) => (k in cfg ? cfg[k] : d), set: (k, v) => { cfg[k] = v; } };
  if (/\.\.\/windows$/.test(req)) return { openRoda: () => { abriu++; } };
  return original.call(this, req, parent, ...r);
};
const R = require(path.join(RAIZ, 'src/main/features/roda.js'));
const reg = [];
R._teste.gs(() => ({ register: (a, f) => { reg.push(a); return a !== 'Ctrl+Ocupado'; }, unregister() {} }));
let jogo = false; R._teste.emJogo(() => jogo);
let r = R.iniciar();
checa('registra o atalho padrão (Alt+Q)', r.ok && reg[0] === 'Alt+Q');
R.aoApertar();
checa('o atalho abre a roda', abriu === 1);
jogo = true; R.aoApertar();
checa('com jogo aberto não abre (a não ser que a pessoa ligue)', abriu === 1);
cfg['roda.emJogo'] = true; R.aoApertar();
checa('com "roda.emJogo" ligado abre no jogo também', abriu === 2);
let lp = R.pcSalvar([{ caminho: 'C:\\Program Files\\Krita\\krita.exe' }, { nome: 'Clip', caminho: 'C:\\CSP\\CLIPStudioPaint.exe' }, { caminho: 'relativo.exe' }].concat(Array(10).fill({ caminho: 'C:\\x.exe' })));
checa('aba PC: guarda até 32 programas (4 páginas de 8), com nome', lp.length === 12 && lp[0].nome === 'krita' && lp[1].nome === 'Clip' && !lp.some((x) => x.caminho === 'relativo.exe'), JSON.stringify(lp.slice(0, 2)));
cfg['roda.atalho'] = 'Ctrl+Ocupado'; r = R.iniciar();
checa('atalho já usado por outro programa: avisa em vez de quebrar', !r.ok && /em uso/.test(r.msg));
cfg['roda.atalho'] = ''; r = R.iniciar();
checa('atalho vazio desliga', r.ok && r.atalho === '');
// (o mock fica até o fim: a parte assíncrona ainda usa o config)
const win = fs.readFileSync(path.join(RAIZ, 'src/main/windows.js'), 'utf8');
checa('janela: em volta do cursor, fecha ao perder o foco, lista configurável', /function openRoda\(\)/.test(win) && /getCursorScreenPoint/.test(win) && /win\.on\('blur'/.test(win) && /config\.get\('roda\.itens'/.test(win));
const jv = fs.readFileSync(path.join(RAIZ, 'src/main/ipc/janelas-v1.js'), 'utf8'), pre = fs.readFileSync(path.join(RAIZ, 'src/preload/preload.js'), 'utf8');
checa('ponte (ipc e preload)', /'roda:itens'/.test(jv) && /'roda:escolher'/.test(jv) && /'roda:fechar'/.test(jv) && /aoAbrir: \(fn\)/.test(pre));
const b = fs.readFileSync(path.join(RAIZ, 'src/main/ipc/barra.js'), 'utf8');
checa('"roda" na barra abre', /roda\(\?: de programas\)\?\$/.test(b) && /windows\.openRoda\(\)/.test(b));
/* a conta da fatia pela direção do mouse (mesmo código da página, rodado aqui) */
const h = fs.readFileSync(path.join(RAIZ, 'src/renderer/roda/index.html'), 'utf8');
const q = h.match(/function qual\(x, y\)\{([\s\S]*?)\n  \}/);
const qual0 = new Function('C', 'R1', 'R2', 'pagina', 'vagas', 'x', 'y', q[1]);
const pg8 = () => ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], pg3 = () => ['a', 'b', 'c'];
const qual = (C, R1, R2, pagina, x, y) => qual0(C, R1, R2, pagina, () => Math.max(pagina().length, 8), x, y);
const pg = pg8;
checa('sempre 8 lugares: cima = 1º, direita = 3º, baixo = 5º, esquerda = 7º', qual(210, 82, 186, pg8, 210, 50) === 0 && qual(210, 82, 186, pg8, 370, 210) === 2 && qual(210, 82, 186, pg8, 210, 370) === 4 && qual(210, 82, 186, pg8, 50, 210) === 6);
checa('com poucos programas, as vagas vazias não escolhem nada', qual(210, 82, 186, pg3, 210, 50) === 0 && qual(210, 82, 186, pg3, 50, 210) === -1);
checa('no centro não escolhe nada', qual(210, 82, 186, pg, 212, 208) === -1);
const h2 = h;
checa('sem fundo atrás da roda e a fatia escolhida cresce de leve', /background:transparent!important/.test(h2) && /g\.f\.on\{transform:scale\(1\.0[5-9]/.test(h2) && !/estiloJanela\(\)/.test(h2));
checa('segue as cores do estilo da barra', /window\.estiloApply\(document\.documentElement/.test(h2) && /--rf:var\(--t1/.test(h2));
checa('a 2ª aba mostra os programas do PC (ou "escolher programas")', /montaPags\(/.test(h) && /"pc:\+"/.test(h) && /if \(id === 'pc:\+'\) \{ openSettings\(\)/.test(win) && /pcAbrir\(String\(id\)\.slice\(3\)\)/.test(win));
checa('a cada abertura a roda recebe o estilo atual da barra', /send\('note:theme', _temaMenus\(\)\)[^\n]*\n\s*try \{ if \(!_roda\.isDestroyed\(\)\) _roda\.webContents\.send\('roda:abre'/.test(win) && /_gatilhos, _roda, _mural/.test(win));
checa('páginas com mais de 8 itens e Esc fecha', /POR_PAG = 8/.test(h) && /e\.key === "Escape"\) fecha\(\)/.test(h));
(async () => {
  R._teste.zeraUso(); cfg['roda.uso'] = {}; cfg['roda.pc'] = [{ nome: 'Krita', caminho: 'C:\\K\\krita.exe' }];
  let fr = { exePath: 'C:\\CSP\\CLIPStudioPaint.exe', processName: 'CLIPStudioPaint' };
  R._teste.frente(async () => fr);
  for (let i = 0; i < 4; i++) await R.contaUso();
  fr = { exePath: 'C:\\Windows\\explorer.exe', processName: 'explorer' }; await R.contaUso();
  fr = { exePath: 'C:\\K\\krita.exe', processName: 'krita' }; for (let i = 0; i < 6; i++) await R.contaUso();
  const pl = R.pcLista();
  checa('2ª aba: escolhidos primeiro, depois os mais usados (sem repetir, sem o Explorer)', pl.length === 2 && pl[0].nome === 'Krita' && pl[1].auto && /CLIPStudioPaint/.test(pl[1].caminho), JSON.stringify(pl));
  /* tirar um dos "mais usados" (28/12): some e não volta sozinho; pôr de volta à mão traz */
  R.pcTirar(1);
  checa('tirar um automático: some da roda e não volta sozinho', R.pcLista().length === 1 && R.pcLista()[0].nome === 'Krita', JSON.stringify(R.pcLista()));
  R.pcTirar(0);
  checa('tirar um escolhido: sai da lista', R.pcLer().length === 0);
  R.pcSalvar([{ nome: 'Clip', caminho: 'C:\\CSP\\CLIPStudioPaint.exe' }]);
  checa('pôr de volta à mão: volta', R.pcLista().some((x) => /CLIPStudio/i.test(x.caminho)));
  cfg['roda.pc'] = [{ nome: 'Krita', caminho: 'C:\\K\\krita.exe' }]; cfg['roda.pcEscondidos'] = [];
  cfg['roda.pcAuto'] = false;
  checa('dá para desligar o "mais usados"', R.pcLista().length === 1);
  checa('Configurações: ordem da 1ª aba e opção dos mais usados', /function rodaSalvar\(ids\)/.test(win) && /id="rodaOrdem"/.test(fs.readFileSync(path.join(RAIZ, 'src/renderer/settings/index.html'), 'utf8')) && /id="rodaPcAuto"/.test(fs.readFileSync(path.join(RAIZ, 'src/renderer/settings/index.html'), 'utf8')));
  checa('em cima de um programa do Du-Du, a 1ª aba vira as ações dele', /function _rodaContexto\(p\)/.test(win) && /ctx, cx: p\.x - x/.test(win) && /PAGS\.unshift\(ctx\.acoes/.test(h) && /send\('roda:acao', ma\[2\]\)/.test(win));
  checa('Galeria, Nebulosa, Tarefas e Diário respondem às ações da roda', ['src/renderer/galeria.js', 'src/renderer/mural.html', 'src/renderer/tarefas.html', 'src/renderer/diario.html'].every((f) => /roda\.aoAcao\(/.test(fs.readFileSync(path.join(RAIZ, f), 'utf8'))));
  { const qd = h.match(/function qualDir\(x, y\)\{([\s\S]*?)\n  \}/); const qDir = new Function('C', 'pagina', 'vagas', 'x', 'y', qd[1]); const p8 = () => ['a','b','c','d','e','f','g','h'], v8 = () => 8;
    checa('gesto: arrastar além da roda ainda escolhe pela direção (e perto do meio não escolhe)', qDir(210, p8, v8, 210, -300) === 0 && qDir(210, p8, v8, 900, 210) === 2 && qDir(210, p8, v8, 215, 212) === -1 && /pointerup[\s\S]{0,400}var i = qualDir\(/.test(h) && /setPointerCapture/.test(h)); }
  checa('roda: escolhe pela direção ao passar o mouse, ponteiro no miolo, segurar e soltar o atalho escolhe, números 1–8', /var i = qualDir\(px\(e\), py\(e\)\); if \(i !== sel\)/.test(h) && /function aponta\(/.test(h) && /dt > 300 && dt < 8000 && sel >= 0/.test(h) && /className = "num"/.test(h));
  checa('roda: fatia escolhida cresce (entrada sem prender o transform) e sons ao passar e ao abrir, seguindo o liga/desliga da barra', /g\.f\.on\{transform:scale\(1\.0[5-9]/.test(h) && /entra \.22s[^;]*backwards/.test(h) && /som\("passa", i\)/.test(h) && /som\("abre", i\)/.test(h) && /cmdSfxConfig/.test(h));
  checa('roda: "+" nas vagas vazias (menu na hora) e opção de roda fixa no meio da tela', /function podeAdd\(\)/.test(h) && /window\.api\.roda\.adicionar\(/.test(h) && /body\.fixo #r/.test(h) && /function rodaAdicionar\(d\)/.test(fs.readFileSync(path.join(__dirname, '..', 'src/main/windows.js'), 'utf8')) && /roda\.fixo/.test(fs.readFileSync(path.join(__dirname, '..', 'src/main/windows.js'), 'utf8')));
  checa('ícones da roda: os de sempre (famílias desligadas)', /FAMILIAS_LIGADAS = false/.test(h));
  console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})();
