'use strict';
/**
 * @module features/cursores
 * @description Cursores personalizados: o cursor do Windows acompanha o estilo da barra (como no Du-Du antigo).
 *
 * Usa assets/cursores/aplicar-cursores.ps1 (um conjunto de .cur por estilo; backup do cursor original em
 * %LOCALAPPDATA%\DuDuCursores\backup.json). Liga/desliga pelo switch "Cursores personalizados" (config
 * appearance.cursor) ou pelos comandos "ativar cursores" / "desativar cursores". O estilo do cursor pode ser
 * escolhido à parte da barra (appearance.cursorEstilo, lista "Estilo do cursor" nas Configurações).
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
let _denovo = false;    // pediram outra troca enquanto uma rodava: roda de novo no fim
let _timer = null;

const _ps1 = () => path.join(paths.cursoresDir(), 'aplicar-cursores.ps1');
const ligado = () => config.get('appearance.cursor', false) === true;
const _estiloBarra = () => String(state.get('barEstilo', '') || config.get('appearance.style', 'cmin') || '');
/* Cursor escolhido à parte nas Configurações (appearance.cursorEstilo); vazio = igual à barra. */
const escolhido = () => { const e = String(config.get('appearance.cursorEstilo', '') || ''); return /^[a-z0-9]{1,24}$/.test(e) ? e : ''; };
const _alvo = () => { const e = escolhido(); return e && temEstilo(e) ? e : _estiloBarra(); };
/* Os cursores ficam num pacote só (cursores.zip, uma pasta por estilo). Lê o índice do zip (sem biblioteca)
 * para saber quais estilos existem; pastas soltas antigas também valem. */
let _zipCache = null;
function _estilosDoZip() {
  const z = path.join(paths.cursoresDir(), 'cursores.zip');
  try {
    const st = fs.statSync(z);
    if (_zipCache && _zipCache.m === st.mtimeMs) return _zipCache.s;
    const b = fs.readFileSync(z);
    let i = b.length - 22;
    while (i >= 0 && b.readUInt32LE(i) !== 0x06054b50) i--;   // fim do diretório central
    const s = new Set();
    if (i >= 0) {
      const n = b.readUInt16LE(i + 10);
      let p = b.readUInt32LE(i + 16);
      for (let k = 0; k < n && p + 46 <= b.length && b.readUInt32LE(p) === 0x02014b50; k++) {
        const ln = b.readUInt16LE(p + 28), le = b.readUInt16LE(p + 30), lc = b.readUInt16LE(p + 32);
        const m = /^([^/]+)\/Arrow\.cur$/.exec(b.toString('utf8', p + 46, p + 46 + ln));
        if (m) s.add(m[1]);
        p += 46 + ln + le + lc;
      }
    }
    _zipCache = { m: st.mtimeMs, s };
    return s;
  } catch (_) { return new Set(); }
}
const temEstilo = (e) => !!e && (_estilosDoZip().has(e) || fs.existsSync(path.join(paths.cursoresDir(), e, 'Arrow.cur')));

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

/** Reaplica o cursor se o estilo dele mudou (o da barra, ou o escolhido à parte) e o switch estiver ligado. */
async function segue() {
  if (!ligado()) return;
  if (_rodando) { _denovo = true; return; }
  const e = _alvo();
  if (e === _aplicado || !temEstilo(e)) return;   // estilo sem cursor próprio: mantém o último
  _rodando = true;
  const r = await _roda(['-Estilo', e]);
  _rodando = false;
  _aplicado = r.ok ? e : null;
  if (_denovo) { _denovo = false; return segue(); }
}

/** Escolhe o cursor à parte da barra ('' = igual à barra). Escolher um estilo liga os cursores personalizados. */
async function escolher(e) {
  const v = /^[a-z0-9]{1,24}$/.test(String(e || '')) && temEstilo(String(e)) ? String(e) : '';
  if (config.get('appearance.cursorEstilo', '') !== v) config.set('appearance.cursorEstilo', v);
  if (v && !ligado()) return ligar(true);
  await segue();
  return { ok: true, estilo: _alvo() };
}

/** Liga (aplica o do estilo atual) ou desliga (volta ao cursor que o Windows tinha antes). */
async function ligar(on) {
  if (process.platform !== 'win32' || !fs.existsSync(_ps1())) return { ok: false, msg: 'Não achei a pasta “cursores” do Du-Du, então não consigo mexer nos cursores.' };
  if (config.get('appearance.cursor', false) !== !!on) config.set('appearance.cursor', !!on);
  _aplicado = null;
  if (on) {
    const e = _alvo();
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

module.exports = { start, stop, ligar, segue, escolher, escolhido, ligado, temEstilo, _estilosDoZip };
