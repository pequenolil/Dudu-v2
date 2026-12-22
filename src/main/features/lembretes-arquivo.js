'use strict';
/**
 * @module features/lembretes-arquivo
 * @description Fase 0, parte 1: os lembretes do quadro (notes.html) ficam num arquivo, não só no localStorage da janela.
 *   %AppData%\dudu-v2\lembretes.json = { versao: 1, salvo: ISO, tarefas: [...] } (o mesmo formato de "lembretes-v1")
 * Por quê: o localStorage some se a pasta do Chromium estragar, não é legível, e só existe com o quadro aberto.
 * Migração: na primeira vez o quadro não acha o arquivo, lê o localStorage de sempre e grava aqui. O localStorage
 * NÃO é apagado e continua sendo gravado junto (reserva). Se o arquivo estragar, vale o .bak (a versão anterior);
 * se os dois estragarem, o quadro volta a usar o localStorage.
 * Gravar é em segundo plano (junta pedidos seguidos em 400 ms) e atômico: escreve .tmp, guarda o atual em .bak e troca.
 * Ao fechar o Du-Du, o que estiver pendente é gravado na hora.
 */
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 4 * 1024 * 1024, MAX_ITENS = 5000, ESPERA = 400;
let _dir = null, _pendente = null, _timer = null, _ligado = false;

function _arq() {
  if (!_dir) { try { _dir = require('electron').app.getPath('userData'); } catch (_) { _dir = process.cwd(); } }
  return path.join(_dir, 'lembretes.json');
}

/** { ok, existe, tarefas: [...] | null, deBak } — tarefas null = não há arquivo bom (o quadro usa o localStorage) */
function ler() {
  if (_pendente) return { ok: true, existe: true, tarefas: _pendente, deBak: false };   // gravação ainda na fila: vale a mais nova
  const f = _arq();
  for (const p of [f, f + '.bak']) {
    try {
      const o = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (o && Array.isArray(o.tarefas)) {
        if (p !== f) console.warn('[lembretes] lembretes.json ilegível: usei a cópia anterior (.bak)');
        return { ok: true, existe: true, tarefas: o.tarefas, deBak: p !== f };
      }
    } catch (_) { /* não existe ou estragado: tenta o próximo */ }
  }
  let existe = false; try { existe = fs.existsSync(f); } catch (_) {}
  return { ok: true, existe, tarefas: null, deBak: false };
}

function _valida(t) {
  if (!Array.isArray(t)) return null;
  if (t.length > MAX_ITENS) return null;
  const limpo = t.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
  try { if (Buffer.byteLength(JSON.stringify(limpo)) > MAX_BYTES) return null; } catch (_) { return null; }
  return limpo;
}

function _gravaAgora() {
  clearTimeout(_timer); _timer = null;
  if (!_pendente) return false;
  const tarefas = _pendente; _pendente = null;
  const f = _arq(), tmp = f + '.tmp';
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ versao: 1, salvo: new Date().toISOString(), tarefas }, null, 1), 'utf8');
    try { if (fs.existsSync(f)) fs.copyFileSync(f, f + '.bak'); } catch (_) { /* sem .bak desta vez */ }
    fs.renameSync(tmp, f);
    return true;
  } catch (e) {
    console.error('[lembretes] não consegui gravar lembretes.json:', e && e.message);
    try { fs.unlinkSync(tmp); } catch (_) {}
    return false;
  }
}

/** pede para gravar (o quadro chama a cada mudança); false = recusado (formato/tamanho) */
function gravar(t) {
  const v = _valida(t);
  if (!v) return false;
  _pendente = v;
  clearTimeout(_timer);
  _timer = setTimeout(_gravaAgora, ESPERA);
  if (_timer.unref) _timer.unref();
  return true;
}

function iniciar() {
  if (_ligado) return;
  _ligado = true;
  const { ipcMain, BrowserWindow } = require('electron');
  const doDu = (e) => { try { return !!BrowserWindow.fromWebContents(e.sender); } catch (_) { return false; } };
  ipcMain.removeAllListeners('lembretes:ler');
  ipcMain.on('lembretes:ler', (e) => { e.returnValue = doDu(e) ? ler() : { ok: false, tarefas: null }; });
  ipcMain.removeAllListeners('lembretes:gravar');
  ipcMain.on('lembretes:gravar', (e, t) => { if (doDu(e)) gravar(t); });
}
function parar() { _gravaAgora(); }

/** Tem aviso que ainda vai tocar? (aviso repetido do dia, ou aviso único ainda não feito). Com aviso, o quadro de
 *  lembretes fica vivo escondido: é ele que conta o tempo e toca. */
function temAvisos() {
  const r = ler();
  return !!(r && Array.isArray(r.tarefas) && r.tarefas.some((t) => t && t.kind === 'sch' && (!t.once || !t.doneDate)));
}

module.exports = { iniciar, parar, ler, gravar, temAvisos, _teste: { setDir: (d) => { _dir = d; _pendente = null; clearTimeout(_timer); _timer = null; }, gravaAgora: _gravaAgora } };
