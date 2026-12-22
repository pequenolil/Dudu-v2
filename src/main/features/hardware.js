'use strict';
/**
 * @module features/hardware
 * @description O Du-Du olha o PC em que está rodando e se ajusta sozinho.
 *
 * - detectar(): processador, núcleos, RAM, placa de vídeo, bateria → perfil "leve" | "normal" | "forte".
 * - A cada 10 s olha o que o PC precisa e entra no modo economia sozinho quando:
 *     · um jogo está aberto (pausa o segundo plano; o ML fica, porque as lembranças das partidas usam ele);
 *     · o PC está com pouca memória livre (menos de 15%; sai com mais de 22% por 30 s) — jogo pesado, Chrome…;
 *     · o Du-Du passou do teto de RAM dele (sai abaixo de 85% do teto por 1 min);
 *     · o notebook está na bateria;
 *     · o processador está ocupado (acima de 85% por 30 s; sai abaixo de 60% por 30 s) — só pausa, o ML fica.
 *   Economia = solta o modelo do machine learning local (sem desligar a opção) e pausa o trabalho em segundo plano
 *   (lista de arquivos, marcação e vetores da Galeria, vetores das marcas). Tudo volta sozinho.
 *
 * Config: desempenho.tetoRamMB (0 = automático pelo PC), desempenho.perfil ('auto'|'leve'|'normal'|'forte'),
 *         desempenho.economizarNaBateria, desempenho.economizarEmJogo, desempenho.olharPC (RAM livre do PC),
 *         desempenho.olharCPU, desempenho.pesadoSoParado.
 *
 *   detectar() / estado() / economizando() / tetoMB() / iniciar() / parar() / texto()
 */
const os = require('os');
const config = require('../config-store');

let electron = null;
try { electron = require('electron'); } catch (_) {}

const INTERVALO = 10000;
let _usoT = null;
let _hw = null, _t = null, _economia = false, _motivo = '', _soltaML = false, _usoMB = 0, _livrePct = 100, _ouvintes = new Set();
const _st = { teto: false, tetoAbaixo: 0, mem: false, memAcima: 0, cpu: false, cpuAlto: 0, cpuBaixo: 0 };   // motivos que demoram para sair (não fica liga-desliga)
let _cpuAnt = null, _cpuPct = 0;

/* teto automático: ~10% da RAM do PC (8 GB → 768 MB, 16 GB → 1,6 GB, 32 GB ou mais → 3 GB), em passos de 128 MB */
function tetoAuto(ramGB) { return Math.max(768, Math.min(3072, Math.round((ramGB * 102.4) / 128) * 128)); }

function _perfilDe(h) {
  if (h.ramGB <= 8.5 || h.nucleos <= 4) return 'leve';
  if (h.ramGB >= 15.5 && h.nucleos >= 8) return 'forte';
  return 'normal';
}

/* nome da placa: o Chromium dá "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)" */
function _nomePlaca(info) {
  const r = String((info && info.auxAttributes && info.auxAttributes.glRenderer) || '');
  const m = r.match(/ANGLE \(([^,]+),\s*([^,(]+?)(?:\s+Direct3D|\s*\(|,|$)/);
  if (m) return m[2].trim();
  return r.replace(/^ANGLE \(|\)$/g, '').slice(0, 60);
}
function _marca(nome) {
  return /nvidia|geforce|rtx|gtx|quadro/i.test(nome) ? 'NVIDIA' : /amd|radeon/i.test(nome) ? 'AMD' : /intel|iris|uhd/i.test(nome) ? 'Intel' : '';
}

/** O que tem no PC (a placa de vídeo chega depois: pede ao Chromium uma vez só). */
async function detectar() {
  if (_hw && _hw.placa !== undefined) return _hw;
  const c = os.cpus() || [];
  const h = {
    cpu: String((c[0] && c[0].model) || '').replace(/\s+/g, ' ').trim(),
    nucleos: c.length || 1,
    ramGB: Math.round((os.totalmem() / 1073741824) * 10) / 10,
    placa: '', marcaPlaca: '',
    bateria: false
  };
  try { if (electron && electron.app && electron.app.getGPUInfo) { const g = await electron.app.getGPUInfo('complete'); h.placa = _nomePlaca(g); h.marcaPlaca = _marca(h.placa); } } catch (_) {}
  try { h.bateria = !!(electron && electron.powerMonitor && electron.powerMonitor.isOnBatteryPower && electron.powerMonitor.isOnBatteryPower()); } catch (_) {}
  h.perfilDetectado = _perfilDe(h);
  _hw = h;
  return h;
}

function perfil() {
  const p = config.get('desempenho.perfil', 'auto');
  return ['leve', 'normal', 'forte'].includes(p) ? p : (_hw ? _hw.perfilDetectado : 'normal');
}
function tetoMB() {
  const t = +config.get('desempenho.tetoRamMB', 0) || 0;
  if (t >= 300) return Math.min(16000, t);
  const ram = _hw ? _hw.ramGB : os.totalmem() / 1073741824;
  const base = tetoAuto(ram);
  return perfil() === 'leve' ? Math.round(base * 0.8 / 128) * 128 : perfil() === 'forte' ? Math.min(4096, Math.round(base * 1.25 / 128) * 128) : base;
}

/** memória dos processos do Du-Du (motor, janelas, GPU, busca, ML). A voz (Whisper) fica de fora: ela carrega só
 * enquanto você fala e fecha sozinha em 30 s; contar ela ligava a economia toda vez que você falava */
function medirMB() {
  try {
    const l = electron.app.getAppMetrics().filter((p) => !/whisper|du-du voz/i.test(String(p.name || '') + ' ' + String(p.serviceName || '')));
    return Math.round(l.reduce((s, p) => s + ((p.memory && p.memory.workingSetSize) || 0), 0) / 1024);
  } catch (_) { return 0; }
}

/* soltaML: só os motivos de memória soltam o modelo (processador ocupado só pausa o trabalho em segundo plano) */
/* "uso de memória" no log (o que mais pesa: cada janela, motor, placa, processos), no máximo 1 vez a cada 10 min:
 * 3 min depois de abrir, a cada 30 min e quando entra em economia por memória — para descobrir o que pesa no PC real */
let _ultUsoLog = 0;
function registraUso(porque) {
  if (Date.now() - _ultUsoLog < 10 * 60000) return;
  _ultUsoLog = Date.now();
  let U; try { U = require('./uso-memoria'); } catch (_) { return; }
  U.medir().then((r) => {
    const partes = [];
    for (const g of r.grupos) {
      if (g.det) for (const d of g.det) { if (d.mb >= 15) partes.push(d.nome + ' ' + d.mb); }
      else if (g.mb) partes.push(g.nome + ' ' + g.mb);
      if (g.motor) partes.push('(motor: JS ' + g.motor.js + ', buffers ' + g.motor.buffers + ')');
    }
    console.log('[memória] ' + porque + ': ' + r.total + ' MB — ' + partes.join(', '));
  }).catch(() => {});
}

function _aplica(on, motivo, soltaML) {
  soltaML = !!(on && soltaML);
  if (on === _economia && motivo === _motivo && soltaML === _soltaML) return;
  const mudou = on !== _economia;
  _economia = on; _motivo = on ? motivo : '';
  if (soltaML !== _soltaML) { _soltaML = soltaML; try { require('../ai/ml-brain').pausaMemoria(soltaML).catch(() => {}); } catch (_) {} }
  if (mudou || on) {
    console.log('[hardware] ' + (on ? 'modo economia: ' + motivo : 'saiu do modo economia') + ' (Du-Du usando ' + _usoMB + ' MB, teto ' + tetoMB() + ' MB; PC com ' + _livrePct + '% livre)');
    if (on && soltaML) {
      registraUso('entrou em economia (' + motivo + ')');
      /* falta memória: devolve também o que está escondido (janelas na bandeja e o painel de arrastar pré-carregado) */
      const f = []; try { f.push(...require('../windows').liberaEscondidas()); } catch (_) {}
      try { if (require('./arrastar-universal').soltaPainel()) f.push('painel de arrastar'); } catch (_) {}
      if (f.length) console.log('[hardware] fechei para liberar memória: ' + f.join(', '));
    }
    if (mudou) for (const f of _ouvintes) { try { f(on); } catch (_) {} }
  }
}

const _emJogo = () => { try { return !!require('../game/game-overlay').isGameMode(); } catch (_) { return false; } };
function livrePct() { try { return Math.round((os.freemem() / os.totalmem()) * 100); } catch (_) { return 100; } }
/* uso do processador (todos os núcleos) desde a última olhada */
function cpuPct() {
  let c; try { c = os.cpus(); } catch (_) { return 0; }
  let ocioso = 0, total = 0;
  for (const x of c || []) { const t = x.times; ocioso += t.idle; total += t.user + t.nice + t.sys + t.idle + t.irq; }
  const ant = _cpuAnt; _cpuAnt = { ocioso, total };
  if (!ant || total <= ant.total) return _cpuPct;
  _cpuPct = Math.round(100 * (1 - (ocioso - ant.ocioso) / (total - ant.total)));
  return _cpuPct;
}

function checar() {
  _usoMB = medirMB();
  _livrePct = livrePct();
  let bat = false;
  try { bat = !!electron.powerMonitor.isOnBatteryPower(); } catch (_) {}
  if (_hw) _hw.bateria = bat;
  const teto = tetoMB();
  /* teto do próprio Du-Du: entra acima, sai depois de 1 min abaixo de 85% */
  if (_usoMB > teto) { _st.teto = true; _st.tetoAbaixo = 0; }
  else if (_st.teto) { if (_usoMB < teto * 0.85) { if (++_st.tetoAbaixo >= 6) _st.teto = false; } else _st.tetoAbaixo = 0; }
  /* RAM livre do PC: entra abaixo de 15%, sai depois de 30 s acima de 22% */
  const olharPC = config.get('desempenho.olharPC', true) !== false;
  if (olharPC && _livrePct < 15) { _st.mem = true; _st.memAcima = 0; }
  else if (_st.mem) { if (!olharPC || _livrePct > 22) { if (++_st.memAcima >= 3 || !olharPC) _st.mem = false; } else _st.memAcima = 0; }
  /* processador: entra depois de 30 s acima de 85%, sai depois de 30 s abaixo de 60% */
  const cpu = cpuPct(), olharCPU = config.get('desempenho.olharCPU', true) !== false;
  if (olharCPU && cpu > 85) { _st.cpuBaixo = 0; if (++_st.cpuAlto >= 3) _st.cpu = true; }
  else { _st.cpuAlto = 0; if (_st.cpu) { if (!olharCPU || cpu < 60) { if (++_st.cpuBaixo >= 3 || !olharCPU) _st.cpu = false; } else _st.cpuBaixo = 0; } }
  /* o primeiro motivo da lista é o que aparece */
  const m = [
    /* jogo: pausa o segundo plano mas mantém o ML (as lembranças das partidas usam ele); se o jogo puxar a RAM do PC,
     * o motivo de baixo (pouca memória livre) solta o ML também */
    [config.get('desempenho.economizarEmJogo', true) !== false && _emJogo() && !_st.mem, 'jogo aberto', false],
    [_st.mem, 'PC com pouca memória livre', true],
    [_st.teto, 'passou do teto de RAM', true],
    [bat && config.get('desempenho.economizarNaBateria', true) !== false, 'na bateria', true],
    [_st.cpu, 'processador ocupado', false]
  ].find((x) => x[0]);
  if (m) _aplica(true, m[1], m[2]); else _aplica(false, '', false);
}

/** true = o Du-Du está economizando (trabalho pesado em segundo plano espera) */
const economizando = () => _economia;

/* Tarefas pesadas que rodam NO PC (ler documentos, vetores das imagens e do sentido) esperam o PC ficar parado
 * (sem mexer no mouse/teclado há 2 min). O que vai para a API não espera (quase não pesa no PC).
 * desempenho.pesadoSoParado (padrão ligado), desempenho.paradoSeg (padrão 120). */
function parado() {
  try { return electron.powerMonitor.getSystemIdleTime() >= Math.max(30, +config.get('desempenho.paradoSeg', 120) || 120); } catch (_) { return true; }
}
/** true = tarefa local pesada deve esperar agora (PC em uso, ou economizando) */
const esperarParado = () => _economia || (config.get('desempenho.pesadoSoParado', true) !== false && !parado());
function onMuda(fn) { _ouvintes.add(fn); return () => _ouvintes.delete(fn); }

function estado() {
  return { hw: _hw, perfil: perfil(), perfilAuto: config.get('desempenho.perfil', 'auto') === 'auto', teto: tetoMB(), tetoAuto: !(+config.get('desempenho.tetoRamMB', 0) >= 300), uso: _usoMB || medirMB(), livrePct: _livrePct, cpuPct: _cpuPct, economia: _economia, motivo: _motivo, soltouML: _soltaML };
}

const NOME_PERFIL = { leve: 'leve', normal: 'normal', forte: 'forte' };
const fmt = (n) => (n >= 1024 ? (n / 1024).toFixed(1).replace('.', ',') + ' GB' : n + ' MB');
function texto() {
  const e = estado(), h = e.hw || {};
  const L = ['PC: ' + (h.cpu || 'processador') + ' (' + (h.nucleos || '?') + ' núcleos), ' + String(h.ramGB || '?').replace('.', ',') + ' GB de RAM' + (h.placa ? ', ' + h.placa : '') + (h.bateria ? ', na bateria' : '') + '.',
    'Perfil ' + NOME_PERFIL[e.perfil] + (e.perfilAuto ? ' (automático)' : '') + '. Teto de RAM do Du-Du: ' + fmt(e.teto) + (e.tetoAuto ? ' (automático)' : '') + '; usando ' + fmt(e.uso) + ' agora. RAM livre do PC: ' + e.livrePct + '%; processador: ' + e.cpuPct + '%.'];
  if (e.economia) L.push('Modo economia ligado (' + e.motivo + '): ' + (e.soltouML ? 'machine learning solto e ' : '') + 'trabalhos em segundo plano pausados até passar.');
  return L.join('\n');
}

async function iniciar() {
  await detectar();
  console.log('[hardware] ' + texto().split('\n').join(' '));
  clearInterval(_t);
  _t = setInterval(checar, INTERVALO);
  if (_t.unref) _t.unref();
  { const t = setTimeout(checar, 20000); if (t.unref) t.unref(); }   // primeira olhada depois que tudo abriu
  { const t = setTimeout(() => registraUso('3 min depois de abrir'), 180000); if (t.unref) t.unref(); }
  clearInterval(_usoT); _usoT = setInterval(() => registraUso('a cada 30 min'), 30 * 60000); if (_usoT.unref) _usoT.unref();
  try { config.onChange('desempenho.tetoRamMB', () => checar()); config.onChange('desempenho.perfil', () => checar()); } catch (_) {}
}
function parar() { clearInterval(_t); _t = null; clearInterval(_usoT); _usoT = null; }

module.exports = { registraUso, detectar, estado, economizando, parado, esperarParado, onMuda, tetoMB, tetoAuto, medirMB, livrePct, cpuPct, checar, iniciar, parar, texto, _teste: { perfilDe: _perfilDe, nomePlaca: _nomePlaca, aplica: _aplica } };
