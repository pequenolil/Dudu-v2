'use strict';
/**
 * @module features/cursores
 * @description Cursores personalizados: o cursor do Windows acompanha o estilo da barra (como no Du-Du antigo).
 *
 * Usa assets/cursores/aplicar-cursores.ps1 (um conjunto de .cur por estilo; backup do cursor original em
 * %LOCALAPPDATA%\DuDuCursores\backup.json). Liga/desliga pelo switch "Cursores personalizados" (config
 * appearance.cursor) ou pelos comandos "ativar cursores" / "desativar cursores".
 *
 * Public surface:
 *   start()        — aplica o do estilo atual (se ligado) e passa a acompanhar a troca de estilo
 *   stop()
 *   ligar(on)      → Promise<{ ok, msg }>
 *   segue()        — reaplica se o estilo da barra mudou
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const config = require('../config-store');
const state = require('../state-store');
const paths = require('../utils/paths');

let _aplicado = null;   // estilo cujo cursor já está no Windows
let _rodando = false;
let _timer = null;

const _ps1 = () => path.join(paths.cursoresDir(), 'aplicar-cursores.ps1');
const ligado = () => config.get('appearance.cursor', false) === true;
const _estiloBarra = () => String(state.get('barEstilo', '') || config.get('appearance.style', 'cmin') || '');
const temEstilo = (e) => !!e && fs.existsSync(path.join(paths.cursoresDir(), e, 'Arrow.cur'));

function _roda(args) {
  return new Promise((res) => {
    if (process.platform !== 'win32' || !fs.existsSync(_ps1())) return res({ ok: false, erro: 'sem script' });
    try {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', _ps1(), ...args],
        { windowsHide: true, timeout: 25000 }, (er, so, se) => {
          try { require('fs').writeFileSync(path.join(require('electron').app.getPath('userData'), 'cursor.log'), new Date().toISOString() + ' ' + args.join(' ') + '\n' + (er ? 'ERRO: ' + er.message + '\n' : '') + String(so || '') + String(se || '')); } catch (_) {}
          res({ ok: !er, erro: er ? er.message : '' });
        });
    } catch (e) { res({ ok: false, erro: e.message }); }
  });
}

/** Reaplica o cursor se o estilo da barra mudou (e o switch estiver ligado). */
async function segue() {
  if (!ligado() || _rodando) return;
  const e = _estiloBarra();
  if (e === _aplicado || !temEstilo(e)) return;   // estilo sem cursor próprio: mantém o último
  _rodando = true;
  const r = await _roda(['-Estilo', e]);
  _rodando = false;
  _aplicado = r.ok ? e : null;
}

/** Liga (aplica o do estilo atual) ou desliga (volta ao cursor que o Windows tinha antes). */
async function ligar(on) {
  if (process.platform !== 'win32' || !fs.existsSync(_ps1())) return { ok: false, msg: 'Não achei a pasta “cursores” do Du-Du, então não consigo mexer nos cursores.' };
  if (config.get('appearance.cursor', false) !== !!on) config.set('appearance.cursor', !!on);
  _aplicado = null;
  if (on) {
    const e = _estiloBarra();
    if (!temEstilo(e)) return { ok: true, msg: 'Cursores personalizados ligados. O estilo atual da barra não tem cursor próprio; ele muda quando você usar um estilo que tenha.' };
    await segue();
    return { ok: !!_aplicado, msg: _aplicado ? 'Cursores personalizados ligados (estilo ' + e + ').' : 'Liguei, mas o Windows não deixou trocar o cursor agora.' };
  }
  const r = await _roda(['-Restaurar']);
  return { ok: r.ok, msg: r.ok ? 'Cursores personalizados desligados. Voltei ao cursor normal do Windows.' : 'Desliguei, mas o Windows não deixou restaurar. Use restaurar-cursores.bat na pasta cursores.' };
}

function start() {
  if (_timer) return;
  setTimeout(() => { segue().catch(() => {}); }, 2500);
  _timer = setInterval(() => { segue().catch(() => {}); }, 4000);   // acompanha a troca de estilo da barra
}
function stop() { if (_timer) { clearInterval(_timer); _timer = null; } }

module.exports = { start, stop, ligar, segue, ligado };
