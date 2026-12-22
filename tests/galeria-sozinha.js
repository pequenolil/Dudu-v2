'use strict';
/**
 * "Galeria do Du-Du" sozinha (src/galeria-app/main.js) — sem Electron de verdade:
 * dados separados do Du-Du (e ao lado do .exe na versão portátil), só a Galeria e o arrastar ligam,
 * fechar a janela fecha o programa, e o `electron . --galeria` do index.js passa para ela.
 *   node tests/galeria-sozinha.js   (roda também no `npm test`)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');
const RAIZ = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'dudu-gs-'));

let falhas = 0, ok = 0;
const checa = (nome, cond, det) => { if (cond) { ok++; console.log('  ok   ' + nome); } else { falhas++; console.log('  FALHA ' + nome + (det ? ' — ' + det : '')); } };
const noop = () => undefined;

function carrega(env) {
  const reg = { setPath: {}, janelas: [], quit: 0, eventos: {}, iniciou: [], registrou: null, cfg: {} };
  class Win {
    constructor(o) { this.o = o; this.ev = {}; reg.janelas.push(this); }
    setMenu() {} loadFile(f) { this.arquivo = f; } on(e, f) { this.ev[e] = f; } isDestroyed() { return false; } isMinimized() { return false; } show() {} focus() {}
  }
  const electron = {
    app: {
      setName: (n) => { reg.nome = n; }, getPath: (k) => (k === 'appData' ? path.join(TMP, 'AppData') : (reg.setPath[k] || TMP)), setPath: (k, v) => { reg.setPath[k] = v; },
      setAppUserModelId: noop, commandLine: { appendSwitch: noop }, requestSingleInstanceLock: () => true, quit: () => { reg.quit++; },
      on: (e, f) => { reg.eventos[e] = f; }, whenReady: () => ({ then: (f) => { reg.pronto = f; } }), isPackaged: false
    },
    BrowserWindow: Win,
    session: { defaultSession: { setPermissionRequestHandler: noop, setPermissionCheckHandler: noop } }
  };
  const orig = Module._load;
  Module._load = function (req, parent, ...r) {
    const b = String(req).replace(/\\/g, '/');
    if (req === 'electron') return electron;
    if (/utils\/logger$/.test(b)) return { instalar: noop };
    if (/utils\/asset-protocol$/.test(b)) return { registrarEsquema: () => { reg.esquema = true; }, ativar: () => { reg.ativo = true; } };
    if (/config-store$/.test(b)) return { init: noop, get: (k, d) => (k in reg.cfg ? reg.cfg[k] : d), set: (k, v) => { reg.cfg[k] = v; } };
    if (/state-store$/.test(b)) return { init: noop };
    if (/galeria\/ipc$/.test(b)) return { register: (w) => { reg.registrou = w; } };
    if (/features\/galeria$/.test(b)) return { init: () => reg.iniciou.push('galeria'), shutdown: noop };
    if (/arrastar-universal$/.test(b)) return { iniciar: () => reg.iniciou.push('arrastar'), parar: noop };
    if (/utils\/paths$/.test(b)) return { iconeDe: () => 'icone.ico' };
    return orig.call(this, req, parent, ...r);
  };
  const salvo = Object.assign({}, process.env);
  Object.assign(process.env, env || {});
  if (!(env && env.PORTABLE_EXECUTABLE_DIR)) delete process.env.PORTABLE_EXECUTABLE_DIR;
  const arq = path.join(RAIZ, 'src/galeria-app/main.js');
  delete require.cache[arq];
  require(arq);
  reg.restaura = () => { Module._load = orig; };
  reg.dudu_dados = process.env.DUDU_DADOS;
  process.env = salvo;
  return reg;
}

console.log('1) Dados separados do Du-Du');
let r = carrega(); r.restaura();
checa('instalada: %AppData%\\dudu-galeria (não mexe no dudu-v2)', r.setPath.userData === path.join(TMP, 'AppData', 'dudu-galeria') && r.dudu_dados === r.setPath.userData, r.setPath.userData);
checa('nome próprio', r.nome === 'Galeria do Du-Du');
const pend = path.join(TMP, 'pendrive');
r = carrega({ PORTABLE_EXECUTABLE_DIR: pend });
checa('portátil: dados numa pasta ao lado do .exe (vai junto no pendrive)', r.setPath.userData === path.join(pend, 'Galeria do Du-Du - dados') && fs.existsSync(r.setPath.userData), r.setPath.userData);

console.log('2) Só a Galeria');
r.pronto();
checa('liga a Galeria e o arrastar (e nada do Du-Du)', JSON.stringify(r.iniciou) === JSON.stringify(['galeria', 'arrastar']), JSON.stringify(r.iniciou));
checa('protocolo das miniaturas ativo', r.esquema && r.ativo);
checa('sem mascote: o arrastar só pela borda', r.cfg['arrastar.mascote'] === false);
checa('canais da Galeria registrados com a "janela principal" dela', r.registrou && typeof r.registrou.getGaleria === 'function' && typeof r.registrou.galeriaConsultaInicial === 'function' && r.registrou.getGaleria() === r.janelas[0]);
checa('abre a janela da Galeria', r.janelas.length === 1 && /renderer[\\/]galeria\.html$/.test(r.janelas[0].arquivo) && /preload[\\/]preload\.js$/.test(r.janelas[0].o.webPreferences.preload), r.janelas[0] && r.janelas[0].arquivo);
r.janelas[0].ev.closed();
r.restaura();
checa('fechar a janela fecha o programa', r.quit >= 1);

console.log('3) Ligações');
const idx = fs.readFileSync(path.join(RAIZ, 'src/main/index.js'), 'utf8');
checa('index.js: "electron . --galeria" vai para a Galeria sozinha antes de tudo', /if \(process\.argv\.includes\('--galeria'\)\) \{ require\('\.\.\/galeria-app\/main'\); return; \}/.test(idx.slice(0, idx.indexOf("require('dns')"))));
const pk = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
checa('package.json: npm run galeria e npm run dist:galeria', pk.scripts.galeria === 'electron . --galeria' && /electron-builder-galeria\.yml/.test(pk.scripts['dist:galeria']));
const yml = fs.readFileSync(path.join(RAIZ, 'electron-builder-galeria.yml'), 'utf8');
checa('build próprio: entrada da Galeria, pasta dist-galeria, sem publicar no GitHub', /main: src\/galeria-app\/main\.js/.test(yml) && /output: dist-galeria/.test(yml) && /^publish: null/m.test(yml));
checa('dist-galeria fora do git (não sobe os .exe)', /^dist-galeria\/$/m.test(fs.readFileSync(path.join(RAIZ, '.gitignore'), 'utf8')));
for (const f of ['src/main/features/galeria/banco.js', 'src/main/ai/ml-brain.js']) checa(path.basename(f) + ' usa a pasta de dados da Galeria sozinha (DUDU_DADOS)', /process\.env\.DUDU_DADOS \|\| path\.join\(app\.getPath\('appData'\), 'dudu-v2'\)/.test(fs.readFileSync(path.join(RAIZ, f), 'utf8')));

console.log('\n' + ok + ' ok, ' + falhas + ' falha(s)');
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) { /* temporário */ }
process.exit(falhas ? 1 : 0);
