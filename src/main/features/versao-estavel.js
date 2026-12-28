'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');
/**
 * Versão estável (28/12, Lucas: "um botão pra voltar pra uma att anterior, caso tu não consiga terminar as mudanças
 * antes de chegar ao limite semanal do Claude, e daí eu não uso nada quebrado nem no .bat").
 *
 * Como funciona:
 *   - Uma cópia da última versão PUBLICADA fica em  <projeto>\.estavel  (um "git worktree": os arquivos daquele commit,
 *     sem copiar o node_modules; o Node acha o node_modules da pasta de cima).
 *   - Ela é atualizada sozinha depois de cada publicação (e ao abrir, se faltar ou estiver velha), sempre a partir do
 *     último commit "release: vX".
 *   - "Usar a versão publicada": cria  .estavel\USAR  e reinicia pela cópia. O Du-Du.bat olha esse arquivo e abre a
 *     cópia enquanto ele existir.
 *   - Voltar para a versão nova: botão nas Configurações (quando está na estável) ou o
 *     "Du-Du - voltar para a versao nova.bat" (que funciona mesmo se a estável for de antes deste módulo).
 *   - Os dados (AppData) são os mesmos nas duas: nada se perde ao trocar.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PASTA = '.estavel';
let _raiz = () => path.resolve(__dirname, '..', '..', '..');   // a pasta do projeto que está rodando (testes trocam)
let _git = (args, cwd) => new Promise((res, rej) => execFile('git', args, { cwd, windowsHide: true, timeout: 120000, maxBuffer: 8 * 1024 * 1024 }, (e, out, err) => (e ? rej(new Error(String(err || e.message).trim().slice(0, 300))) : res(String(out).trim()))));
let _ocupado = false;

/** a raiz do projeto "de verdade" (se estiver rodando dentro da .estavel, é a pasta de cima) */
function projeto() { const r = _raiz(); return path.basename(r) === PASTA ? path.dirname(r) : r; }
function rodandoEstavel() { return path.basename(_raiz()) === PASTA; }
function pasta() { return path.join(projeto(), PASTA); }
function usando() { try { return fs.existsSync(path.join(pasta(), 'USAR')); } catch (e) { return false; /* esperado: sem pasta */ } }

/** versão (package.json) e commit da cópia estável, se existir */
function info() {
  const p = pasta(); let versao = '';
  try { versao = JSON.parse(fs.readFileSync(path.join(p, 'package.json'), 'utf8')).version || ''; } catch (e) { versao = ''; /* esperado: cópia ainda não existe */ }
  return { existe: !!versao, versao, usando: usando(), rodandoEstavel: rodandoEstavel(), pasta: p };
}

/** último commit de publicação ("release: vX") */
async function ultimoRelease() {
  const out = await _git(['log', '--grep=^release: v', '-n', '1', '--format=%H%x09%s'], projeto());
  if (!out) return null;
  const [hash, assunto] = out.split('\t'); const m = /v(\d+\.\d+\.\d+)/.exec(assunto || '');
  return { hash, versao: m ? m[1] : '' };
}

/** cria ou atualiza a cópia estável para o último release. Não mexe enquanto ela estiver em uso. */
async function guardar() {
  if (_ocupado || rodandoEstavel()) return { ok: false, msg: 'Agora não: o Du-Du está rodando pela própria cópia estável.' };
  _ocupado = true;
  try {
    const rel = await ultimoRelease(); if (!rel) return { ok: false, msg: 'Não achei nenhuma versão publicada no git.' };
    const raiz = projeto(), p = pasta();
    if (!fs.existsSync(path.join(p, '.git'))) {
      try { await _git(['worktree', 'prune'], raiz); } catch (e) { _avisaErro('versao-estavel:56', e); }
      if (fs.existsSync(p)) return { ok: false, msg: 'A pasta .estavel existe mas não é uma cópia do git; apague-a e tente de novo.' };
      await _git(['worktree', 'add', '--detach', '--force', p, rel.hash], raiz);
    } else {
      const atual = await _git(['rev-parse', 'HEAD'], p).catch((e) => { _avisaErro('versao-estavel:60', e); return ''; });
      if (atual === rel.hash) return { ok: true, versao: rel.versao, msg: 'A cópia estável já é a ' + rel.versao + '.' };
      await _git(['checkout', '--detach', '--force', rel.hash], p);
    }
    console.log('[versao-estavel] cópia estável = ' + rel.versao + ' (' + rel.hash.slice(0, 7) + ')');
    return { ok: true, versao: rel.versao, msg: 'Guardei a ' + rel.versao + ' como versão estável.' };
  } catch (e) { _avisaErro('versao-estavel:66', e); return { ok: false, msg: 'Não consegui guardar a versão estável: ' + e.message }; }
  finally { _ocupado = false; }
}

/** reinicia o Du-Du pela outra versão. estavel=true → pela cópia publicada; false → pela versão nova. */
function trocar(estavel) {
  const p = pasta(), flag = path.join(p, 'USAR');
  if (estavel) {
    if (!info().existe) return { ok: false, msg: 'Ainda não tenho uma cópia da versão publicada. Clique em "Guardar agora" primeiro.' };
    try { fs.writeFileSync(flag, 'Enquanto este arquivo existir, o Du-Du.bat abre a versão publicada (estável).\r\n'); } catch (e) { _avisaErro('versao-estavel:75', e); return { ok: false, msg: 'Não consegui marcar a troca.' }; }
  } else {
    try { fs.rmSync(flag, { force: true }); } catch (e) { _avisaErro('versao-estavel:77', e); }
  }
  const { app } = require('electron');
  setTimeout(() => { try { app.relaunch({ execPath: process.execPath, args: [estavel ? p : projeto()] }); app.exit(0); } catch (e) { _avisaErro('versao-estavel:80', e); } }, 300);
  return { ok: true, msg: estavel ? 'Voltando para a versão publicada…' : 'Voltando para a versão nova…' };
}

/** ao abrir: um minuto depois, garante que a cópia estável existe e é a do último release */
function iniciar() { setTimeout(() => { guardar().then((r) => { if (r && !r.ok && !/Agora não/.test(r.msg)) console.warn('[versao-estavel]', r.msg); }).catch((e) => _avisaErro('versao-estavel:85', e)); }, 60000); }

module.exports = { info, guardar, trocar, iniciar, usando, rodandoEstavel, ultimoRelease, _teste: { raiz: (f) => { _raiz = f; }, git: (f) => { _git = f; } } };

/** janelinha de escolha (Configurações › Sistema e menu da bandeja): nativa, para funcionar mesmo com o resto quebrado */
async function escolher(janela) {
  const { dialog } = require('electron');
  const i = info();
  if (i.rodandoEstavel || i.usando) {
    const r = await dialog.showMessageBox(janela || undefined, { type: 'question', title: 'Versão do Du-Du', noLink: true,
      message: 'Você está usando a versão publicada' + (i.versao ? ' (' + i.versao + ')' : '') + '.',
      detail: 'A versão nova (com as mudanças em andamento) continua guardada. Quer voltar para ela?',
      buttons: ['Voltar para a versão nova', 'Ficar na publicada'], defaultId: 1, cancelId: 1 });
    if (r.response === 0) trocar(false);
    return;
  }
  const r = await dialog.showMessageBox(janela || undefined, { type: 'question', title: 'Versão do Du-Du', noLink: true,
    message: i.existe ? 'Voltar para a última versão publicada (' + i.versao + ')?' : 'Ainda não guardei a versão publicada.',
    detail: (i.existe ? 'Use se alguma mudança nova quebrou algo. O Du-Du reinicia pela versão publicada e o Du-Du.bat continua abrindo ela, até você voltar (por aqui ou pelo "Du-Du - voltar para a versao nova.bat"). Seus dados são os mesmos nas duas.'
      : 'Clique em "Guardar agora" para copiar a última versão publicada (leva alguns segundos).'),
    buttons: i.existe ? ['Usar a versão publicada', 'Atualizar a cópia', 'Cancelar'] : ['Guardar agora', 'Cancelar'], defaultId: i.existe ? 2 : 1, cancelId: i.existe ? 2 : 1 });
  if (i.existe && r.response === 0) { trocar(true); return; }
  if ((i.existe && r.response === 1) || (!i.existe && r.response === 0)) {
    const g = await guardar();
    await dialog.showMessageBox(janela || undefined, { type: g.ok ? 'info' : 'warning', title: 'Versão do Du-Du', message: g.msg, buttons: ['OK'] });
  }
}
module.exports.escolher = escolher;
