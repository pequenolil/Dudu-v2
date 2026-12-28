'use strict';
/**
 * Versão estável (28/12): a cópia .estavel é o último commit "release: vX" (git worktree), atualiza quando sai outro
 * release, o "usar" marca .estavel\USAR e reinicia pela cópia, e o Du-Du.bat abre a cópia enquanto a marca existir.
 *   node tests/versao-estavel.js
 */
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module'), { execFileSync } = require('child_process');
let ok = 0, ruim = 0;
const checa = (n, c, d) => { if (c) { ok++; console.log('  ok   ' + n); } else { ruim++; console.log('  FALHA ' + n + (d ? ' — ' + d : '')); } };
let relancou = null;
const _load = Module._load;
Module._load = function (req, ...r) { if (req === 'electron') return { app: { relaunch: (o) => { relancou = o; }, exit() {} }, dialog: {} }; return _load.call(this, req, ...r); };
const V = require('../src/main/features/versao-estavel');
const R = fs.mkdtempSync(path.join(os.tmpdir(), 'est-'));
const git = (...a) => execFileSync('git', a, { cwd: R, encoding: 'utf8' });
const versao = (v) => fs.writeFileSync(path.join(R, 'package.json'), JSON.stringify({ name: 't', version: v }));
(async () => {
  try {
    git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
    fs.writeFileSync(path.join(R, '.gitignore'), '.estavel/\n');
    versao('1.0.0'); git('add', '-A'); git('commit', '-qm', 'release: v1.0.0');
    versao('1.0.1-dev'); fs.writeFileSync(path.join(R, 'quebrado.js'), 'x'); git('add', '-A'); git('commit', '-qm', 'mudanças em andamento');
    V._teste.raiz(() => R);
    let g = await V.guardar();
    checa('guarda a última versão PUBLICADA (não a em andamento)', g.ok && V.info().existe && V.info().versao === '1.0.0' && !fs.existsSync(path.join(R, '.estavel', 'quebrado.js')), JSON.stringify(g));
    checa('rodar de novo sem release novo não mexe', (await V.guardar()).msg.includes('já é'));
    versao('1.0.2'); git('add', '-A'); git('commit', '-qm', 'release: v1.0.2');
    g = await V.guardar();
    checa('saiu outra versão: a cópia vai junto', g.ok && V.info().versao === '1.0.2');
    const t = V.trocar(true); await new Promise((r) => setTimeout(r, 400));
    checa('usar a publicada: marca USAR e reinicia pela cópia', t.ok && fs.existsSync(path.join(R, '.estavel', 'USAR')) && relancou && relancou.args[0] === path.join(R, '.estavel'));
    V._teste.raiz(() => path.join(R, '.estavel'));
    checa('rodando pela cópia: sabe disso e não atualiza a si mesma', V.rodandoEstavel() && !(await V.guardar()).ok && V.info().usando);
    V.trocar(false); await new Promise((r) => setTimeout(r, 400));
    checa('voltar para a nova: tira a marca e reinicia pela pasta do projeto', !fs.existsSync(path.join(R, '.estavel', 'USAR')) && relancou.args[0] === R);
  } catch (e) { checa('sem erro', false, e.message); }
  const bat = fs.readFileSync(path.join(__dirname, '..', 'Du-Du.bat'), 'utf8');
  checa('Du-Du.bat abre a cópia enquanto existir .estavel\\USAR', /if exist "\.estavel\\USAR"/.test(bat) && /electron\.exe" "\.estavel"/.test(bat));
  checa('.bat de emergência nos dois sentidos', fs.existsSync(path.join(__dirname, '..', 'Du-Du - usar a versao publicada.bat')) && fs.existsSync(path.join(__dirname, '..', 'Du-Du - voltar para a versao nova.bat')));
  checa('.estavel fora do git e o publicador não publica da cópia', /\.estavel\//.test(fs.readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8')) && /rodandoEstavel\(\)/.test(fs.readFileSync(path.join(__dirname, '..', 'src/main/features/release-publisher.js'), 'utf8')));
  console.log('\n' + ok + ' ok, ' + ruim + ' falha(s)'); process.exit(ruim ? 1 : 0);
})();
