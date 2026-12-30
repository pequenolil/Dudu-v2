'use strict';
/* Tracking das réguas › etapas 1 e 3 (30/12/2026):
 * - etapa 1: testa a captura da janela do Clip e salva uma foto em <AppData>\dudu-v2\tracking-teste\.
 * - etapa 3: lê a janela da frente (título, retângulo, monitor e escala do Windows) para o acompanhamento;
 *   quando o Clip está em foco, a leitura do zoom do título desenhado pelo Clip fica no rastreio-ocr.js.
 * A janela é escolhida pelo título na lista de janelas (quando o botão do painel é clicado, quem está em foco é o
 * próprio Du-Du). Módulo separado: apagar a chamada em features/reguas/index.js desliga tudo. */
const path = require('path');
const { avisa: _avisaErro } = require('../../utils/aviso-erro');

const CLIP = /clipstudiopaint|clip studio/i;
const CLIP_DOC = /\(\s*\d{2,6}\s*[x×]\s*\d{2,6}\s*px\b[^)]*?\d{1,4}(?:[.,]\d+)?\s*%\s*\)/i;
const DUDU = /du-?du|electron/i;

function _melhorClip(fontes, titulo) {
  const lista = (fontes || []).filter((f) => CLIP.test(String((f && f.name) || '')));
  if (!lista.length) return null;
  const procurado = String(titulo || '').trim();
  if (procurado) {
    const exata = lista.find((f) => String(f.name || '').trim() === procurado);
    if (exata) return exata;
  }
  const comZoom = lista.filter((f) => CLIP_DOC.test(String(f.name || '')));
  return (comZoom.length ? comZoom : lista)[0];
}

function _hwndDaFonte(id) {
  const m = /^window:(\d+):/.exec(String(id || ''));
  return m ? Number(m[1]) : 0;
}
/* 30/12: retângulo visível (DWM, sem a borda invisível) da janela capturada. O id da fonte do
 * desktopCapturer é "window:<hwnd>:<índice>"; com o retângulo visível dá para cortar a área marcada
 * no lugar certo mesmo com a borda preta que a captura da janela costuma trazer em volta. */
async function _rectDaFonte(id) {
  const hwnd = _hwndDaFonte(id);
  if (!hwnd) return null;
  try {
    const lista = await require('../../capture/window-detect').janelasRetangulos({ timeoutMs: 4000 });
    const j = (lista || []).find((w) => Number(w.hwnd) === hwnd);
    return j ? { x: j.L, y: j.T, w: j.R - j.L, h: j.B - j.T, max: !!j.max } : null;
  } catch (e) {
    _avisaErro('rastreio:42', e);
    return null;
  }
}

async function fonteClip(titulo, comRect) {
  try {
    const { desktopCapturer } = require('electron');
    const fontes = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } });
    const f = _melhorClip(fontes, titulo);
    if (!f) return { ok: false, msg: 'Não achei a janela do Clip Studio aberta.' };
    const out = { ok: true, id: f.id, nome: f.name };
    if (comRect) {
      const r = await _rectDaFonte(f.id);
      if (r) out.rect = r;
    }
    return out;
  } catch (e) {
    _avisaErro('rastreio:60', e);
    return { ok: false, msg: 'Não consegui listar as janelas: ' + ((e && e.message) || e) };
  }
}

let _lendoJanela = false;
/* Etapa 3: uma leitura por vez da janela da frente. Devolve também a escala do monitor das réguas
 * (tela = { x, y, w, h } em pixels DIP da janela do overlay). */
async function janelaAtual(tela) {
  if (_lendoJanela) return { ok: false, ocupado: true };
  _lendoJanela = true;
  try {
    const fg = await require('../../capture/window-detect').getForegroundWindow({ timeoutMs: 2000 });
    const nome = String((fg && fg.processName) || '') + ' ' + String((fg && fg.exePath) || '');
    const titulo = String((fg && fg.title) || '');
    let sf = 1;
    try {
      const { screen } = require('electron');
      const r = tela && Number.isFinite(+tela.w) && +tela.w > 0 && Number.isFinite(+tela.h) && +tela.h > 0
        ? { x: Math.round(+tela.x || 0), y: Math.round(+tela.y || 0), width: Math.round(+tela.w), height: Math.round(+tela.h) } : null;
      const d = r && screen.getDisplayMatching ? screen.getDisplayMatching(r) : screen.getPrimaryDisplay();
      sf = (d && d.scaleFactor) || 1;
    } catch (e) {
      _avisaErro('rastreio:83', e);
    }
    return {
      ok: true, titulo: titulo, processo: (fg && fg.processName) || '', pid: (fg && fg.pid) || 0,
      rect: (fg && fg.rect) || null, monitor: (fg && fg.monitor) || null,
      ehClip: CLIP.test(nome) || CLIP.test(titulo), ehDuDu: DUDU.test(nome), sf: sf
    };
  } catch (e) {
    _avisaErro('rastreio:91', e);
    return { ok: false, msg: 'Não consegui ler a janela da frente: ' + ((e && e.message) || e) };
  } finally {
    _lendoJanela = false;
  }
}

async function salvarFoto(dataUrl) {
  try {
    const m = /^data:image\/png;base64,(.+)$/i.exec(String(dataUrl || ''));
    if (!m) return { ok: false, msg: 'A foto não veio em PNG.' };
    const fs = require('fs');
    const { app } = require('electron');
    const buf = Buffer.from(m[1], 'base64');
    const pasta = path.join(app.getPath('userData'), 'tracking-teste');
    fs.mkdirSync(pasta, { recursive: true });
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const nome = 'captura-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '.png';
    const caminho = path.join(pasta, nome);
    fs.writeFileSync(caminho, buf);
    return { ok: true, caminho: caminho, bytes: buf.length };
  } catch (e) {
    _avisaErro('rastreio:114', e);
    return { ok: false, msg: 'Não consegui salvar a foto: ' + ((e && e.message) || e) };
  }
}

function iniciar(h) {
  h('reguas:rastreio-fonte', (_e, titulo, comRect) => fonteClip(titulo, comRect));
  h('reguas:rastreio-janela', (_e, tela) => janelaAtual(tela));
  h('reguas:rastreio-salvar', (_e, url) => salvarFoto(url));
  require('./rastreio-ocr').iniciar(h);   // 30/12: OCR do título desenhado pelo Clip (o título nativo não traz o zoom)
}

module.exports = { iniciar, fonteClip, janelaAtual, salvarFoto, _teste: { _melhorClip, _hwndDaFonte } };
