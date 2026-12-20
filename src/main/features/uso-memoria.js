'use strict';
/**
 * @module features/uso-memoria
 * @description "uso de memória": quanto cada parte do Du-Du está gastando de RAM agora.
 *
 * - Processos do Electron (app.getAppMetrics): motor, GPU, cada janela (pelo título) e a voz (Whisper),
 *   que roda num utilityProcess separado.
 * - Processos que o Du-Du abriu por fora: escuta da palavra "Dudu" (Python) e os PowerShell de apoio
 *   (música que está tocando, volume). Lidos pelo tasklist, numa chamada só.
 *
 * Usa o "conjunto de trabalho" (o que o Gerenciador de Tarefas mostra na aba Detalhes).
 *
 *   medir() -> Promise<{ total, grupos:[{ nome, mb, det?:[{nome,mb}] }] }>
 *   texto() -> Promise<string>
 */
const { app, webContents } = require('electron');
const { execFile } = require('child_process');

const mb = (kb) => Math.round((+kb || 0) / 1024);

/* PID -> nome da janela (título), para separar a barra, o Lembretes, o Spotify… */
function _janelas() {
  const m = new Map();
  try {
    for (const wc of webContents.getAllWebContents()) {
      let pid = 0; try { pid = wc.getOSProcessId(); } catch (_) {}
      if (!pid || m.has(pid)) continue;
      let arq = '', tit = '';
      try { arq = decodeURIComponent(String(wc.getURL()).replace(/[?#].*$/, '')).split(/[\\/]/).slice(-2).join('/').replace(/\.html$/, ''); } catch (_) {}
      try { tit = wc.getTitle() || ''; } catch (_) {}
      const base = arq.split('/').pop();
      const nome = NOMES[arq] || (base !== 'index' && NOMES[base]) || (tit && !/^(?:file|https?):/.test(tit) ? tit : base);
      m.set(pid, nome || 'janela');
    }
  } catch (_) {}
  return m;
}
const NOMES = { 'command/index': 'barra', 'leitor/index': 'leitor', 'companion/index': 'companheiro', notes: 'Lembretes', 'ytm-mini': 'YouTube Music', spotify: 'Spotify', leitor: 'leitor', timer: 'timer', fab: 'botão flutuante', player: 'sons do mixer', companion: 'companheiro' };

/* Memória (KB) dos PIDs de fora do Electron, pelo tasklist (CSV: "nome","pid","sessão","nº","123.456 K"). */
function _tasklist(pids) {
  return new Promise((ok) => {
    if (!pids.length) return ok(new Map());
    execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024 }, (e, so) => {
      const m = new Map();
      if (!e) {
        for (const ln of String(so || '').split(/\r?\n/)) {
          const c = ln.match(/"([^"]*)"/g); if (!c || c.length < 5) continue;
          const pid = +c[1].replace(/"/g, ''); if (!pids.includes(pid)) continue;
          m.set(pid, +c[4].replace(/[^\d]/g, ''));
        }
      }
      ok(m);
    });
  });
}

async function medir() {
  const grupos = [];
  const jan = _janelas();
  let motor = 0, gpu = 0, voz = 0;
  const det = new Map(), outros = new Map();
  for (const p of app.getAppMetrics()) {
    const kb = (p.memory && p.memory.workingSetSize) || 0;
    /* utilityProcess: "name" é o nome que demos (ex.: "Du-Du voz (Whisper)"); "serviceName" é o interno (node.mojom.NodeService) */
    const nome = String(p.name || '') + ' ' + String(p.serviceName || '');
    if (p.type === 'Browser') motor += kb;
    else if (p.type === 'GPU') gpu += kb;
    else if (/whisper|du-du voz/i.test(nome)) voz += kb;
    else if (p.type === 'Tab' || p.type === 'Renderer') { const n = jan.get(p.pid) || 'janela'; det.set(n, (det.get(n) || 0) + kb); }
    else { const n = _nomeServico(p); outros.set(n, (outros.get(n) || 0) + kb); }
  }
  const outrosEl = [...outros.values()].reduce((a, b) => a + b, 0);
  /* motor por dentro: JavaScript (heap), buffers e o resto nativo (bibliotecas, modelos de IA carregados aqui) */
  const mu = process.memoryUsage();
  const motorDet = { js: Math.round(mu.heapUsed / 1048576), buffers: Math.round((mu.external || 0) / 1048576) };
  const janelas = [...det].map(([n, kb]) => ({ nome: n, mb: mb(kb) })).sort((a, b) => b.mb - a.mb);
  const jTot = janelas.reduce((s, j) => s + j.mb, 0);
  grupos.push({ nome: 'Du-Du (motor, placa de vídeo e janelas)', mb: mb(motor) + mb(gpu) + mb(outrosEl) + jTot,
    det: [{ nome: 'motor', mb: mb(motor) }, { nome: 'placa de vídeo', mb: mb(gpu) }].concat(janelas, [...outros].map(([n, kb]) => ({ nome: n, mb: mb(kb) })).sort((a, b) => b.mb - a.mb)),
    motor: motorDet });
  let ws = null; try { ws = require('./whisper-stt').status(); } catch (_) {}
  const vozNoMotor = !!(ws && /principal/.test(ws.processo) && ws.carregado);
  grupos.push({ nome: 'Voz (Whisper)', mb: mb(voz),
    dica: vozNoMotor ? 'ATENÇÃO: está rodando dentro do motor (modo antigo), por isso o motor está pesado'
      : voz ? 'fecha sozinho depois de 30 s sem uso' : 'fechado agora' });
  let ml = null; try { const b = require('../ai/ml-brain'); ml = b.isEnabled() ? (b.isReady() ? 'ligado (modelo carregado no motor)' : 'ligado') : null; } catch (_) {}
  if (ml) grupos.push({ nome: 'Machine learning', mb: 0, dica: ml });

  /* processos de fora: escuta "Dudu" (Python) e PowerShell de apoio */
  let escuta = 0, ps = [];
  try { escuta = +(require('./voz-entrada').status().pid || 0); } catch (_) {}
  try { ps = require('../utils/powershell-pool').pids(); } catch (_) {}
  const tl = await _tasklist([escuta, ...ps].filter(Boolean));
  if (escuta) grupos.push({ nome: 'Escuta do “Dudu” (Python)', mb: mb(tl.get(escuta)) });
  const psKb = ps.reduce((s, p) => s + (tl.get(p) || 0), 0);
  if (ps.length) grupos.push({ nome: 'PowerShell de apoio (música e volume)', mb: mb(psKb), dica: ps.length + ' aberto' + (ps.length > 1 ? 's' : '') });

  return { total: grupos.reduce((s, g) => s + g.mb, 0), grupos };
}

/* nome legível dos processos auxiliares do Electron */
function _nomeServico(p) {
  const n = String(p.name || p.serviceName || p.type || '');
  if (/network/i.test(n)) return 'rede';
  if (/audio/i.test(n)) return 'áudio';
  if (/storage/i.test(n)) return 'armazenamento';
  if (/video|capture/i.test(n)) return 'vídeo';
  if (/node\.mojom|NodeService/i.test(n)) return 'processo extra';
  return n.replace(/\s*service$/i, '').toLowerCase() || 'outro';
}

const fmt = (n) => (n >= 1024 ? (n / 1024).toFixed(1).replace('.', ',') + ' GB' : n + ' MB');

async function texto() {
  const r = await medir();
  const L = ['Memória do Du-Du agora: ' + fmt(r.total) + ' no total.'];
  for (const g of r.grupos) {
    if (g.nome === 'Machine learning') { L.push('• Machine learning: ' + g.dica); continue; }
    let s = '• ' + g.nome + ': ' + fmt(g.mb);
    if (g.det) s += ' (' + g.det.filter((d) => d.mb > 0).map((d) => d.nome + ' ' + d.mb).join(', ') + ')';
    if (g.motor) s += '\n   motor por dentro: JavaScript ' + g.motor.js + ' MB, buffers ' + g.motor.buffers + ' MB, resto nativo/bibliotecas';
    if (g.dica) s += ' — ' + g.dica;
    L.push(s);
  }
  return L.join('\n');
}

module.exports = { medir, texto };
