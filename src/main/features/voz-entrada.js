'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module features/voz-entrada
 * @description Comando por voz e wake word "Dudu" (portado do main.js antigo: watchVoz + vozAmigosStart).
 *
 * Como funciona (igual ao protótipo):
 *   - O voz-amigos.py (processo Python local, faster-whisper) ouve o microfone (tecla F1 ou o nome "Dudu")
 *     e grava o texto reconhecido em userData/voz-entrada.txt.
 *   - start() observa esse arquivo e, quando há texto, entrega o comando ao callback (barra: cmd:voice).
 *   - "@personagem\ntexto" no arquivo troca o personagem antes de executar o comando.
 *   - O voz-amigos.py só sobe se a instalação foi feita (userData/voz-ok.txt).
 *
 * Nada aqui usa SpeechRecognition do navegador: o reconhecimento é local (Python).
 *
 * Wake word: qualquer frase que comece com "dudu" / "du-du" / "ei dudu" tem o prefixo removido (semWake) e o resto
 * vira o comando. O mesmo vale para a escuta contínua do Whisper na barra (ver ipc-registry: cmd:transcribe).
 *
 * Public surface:
 *   start(onComando)   — começa a vigiar voz-entrada.txt; onComando(texto, personagem)
 *   stop()             — para a vigilância e o processo do voz-amigos.py
 *   status()           — { ouvindo, processo, arquivo }
 *   semWake(texto)     — { wake, resto }: detecta e remove a wake word do começo da frase
 */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { spawn } = require('child_process');

let _timer = null, _watcher = null, _proc = null, _lendo = false, _onComando = null;

const dataDir = () => app.getPath('userData');
const entradaFile = () => path.join(dataDir(), 'voz-entrada.txt');
const okFile = () => path.join(dataDir(), 'voz-ok.txt');

/* Wake word no começo da frase: "dudu", "du-du", "du du", "dudú", opcionalmente com "ei/ô/oi/opa/fala/ok/olá/e aí" antes.
 * Também os jeitos que o Whisper costuma escrever "Dudu": "dudo", "dodu", "dodô", "doudou". */
const RE_WAKE = /^[\s"'“”¿¡.,!?-]*(?:(?:ei|hey|hei|ô|oi|oie|opa|fala|olá|ola|ok|e\s+a[ií])[\s,.!?-]+)?d[oô]?[uúoô]+[\s-]*d[oô]?[uúoô]+(?=[\s,.:;!?-]|$)[\s,.:;!?-]*/i;

/** Detecta e remove a wake word do começo do texto. @returns {{wake:boolean, resto:string}} */
function semWake(texto) {
  const t = String(texto || '').trim();
  const m = t.match(RE_WAKE);
  if (!m) return { wake: false, resto: t };
  return { wake: true, resto: t.slice(m[0].length).trim() };
}

/* Lê o arquivo de entrada, limpa e chama o callback. Sempre esvazia o arquivo depois de ler. */
function _ler() {
  if (_lendo) return;
  _lendo = true;
  try {
    const f = entradaFile();
    if (!fs.existsSync(f) || !fs.statSync(f).size) return;
    let t = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trim().slice(0, 240);
    fs.writeFileSync(f, '');
    let personagem = null;
    const m = t.match(/^@(\S+)\r?\n([\s\S]*)$/);   // "@personagem\ntexto": o nome chamado escolhe o personagem
    if (m) { personagem = m[1].toLowerCase(); t = m[2].trim(); }
    const w = semWake(t);   // "ei dudu, abre o spotify" -> "abre o spotify"
    if (w.wake) t = w.resto;
    // só a wake word ("dudu"): chama o callback com texto vazio, a barra apenas abre e fica ouvindo
    if ((t || w.wake) && _onComando) _onComando(t.slice(0, 200), personagem);
  } catch (_) {
    /* esperado: arquivo em uso ou ausente: tenta de novo no próximo ciclo */
  } finally { _lendo = false; }
}

/** Começa a vigiar a entrada por voz. */
function start(onComando) {
  _onComando = typeof onComando === 'function' ? onComando : null;
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(entradaFile(), '');   // descarta comando velho que ficou parado no arquivo
  } catch (_e) { _avisaErro('voz-entrada:75', _e); }
  try { _watcher = fs.watch(entradaFile(), () => setTimeout(_ler, 30)); } catch (_e) { _avisaErro('voz-entrada:76', _e); }   // reage na hora
  _timer = setInterval(_ler, 2500);                                                       // rede de segurança
  _subirPython();
}

/** Sobe o voz-amigos.py (pythonw) se a instalação de voz foi feita (voz-ok.txt). */
function _subirPython() {
  try {
    if (!fs.existsSync(okFile())) return;   // sem a instalação "Amigos", não sobe nada
    const py = path.join(__dirname, '..', '..', '..', 'assets', 'voz', 'voz-amigos.py');
    if (!fs.existsSync(py)) return;
    const env = Object.assign({}, process.env, {
      DUDU_DADOS: dataDir(),
      DUDU_EXEDIR: path.dirname(process.execPath)
    });
    const la = process.env.LOCALAPPDATA || '';
    const win = process.env.SystemRoot || 'C:\\Windows';
    const cands = ['pyw', 'pythonw', path.join(win, 'pyw.exe'), path.join(la, 'Programs', 'Python', 'Launcher', 'pyw.exe')];
    try {
      for (const v of fs.readdirSync(path.join(la, 'Programs', 'Python')))
        if (/^Python3/i.test(v)) cands.push(path.join(la, 'Programs', 'Python', v, 'pythonw.exe'));
    } catch (_) { /* esperado: sem Python instalado nessa pasta (normal) */ }
    const run = (i) => {
      if (i >= cands.length) return null;
      const p = spawn(cands[i], [py], { env, windowsHide: true, stdio: 'ignore' });
      p.on('error', () => { _proc = run(i + 1); });
      return p;
    };
    _proc = run(0);
  } catch (_e) { _avisaErro('voz-entrada:105', _e); }
}

/** Para a vigilância e fecha o processo do voz-amigos.py. */
function stop() {
  if (_timer) { clearInterval(_timer); _timer = null; }
  if (_watcher) { try { _watcher.close(); } catch (_) { /* esperado: o vigia já estava fechado */ } _watcher = null; }
  if (_proc && _proc.pid) {
    try { spawn('taskkill', ['/pid', String(_proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch (_e) { _avisaErro('voz-entrada:113', _e); }
  }
  _proc = null;
}

function status() {
  return { ouvindo: !!_timer, processo: !!_proc, pid: (_proc && _proc.pid) || 0, arquivo: entradaFile() };
}

module.exports = { start, stop, status, semWake };
