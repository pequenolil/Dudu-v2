'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module ipc/diagnostico-voz
 * @description "status gamer" / "status voz", avisos de voz na barra e a escuta pela wake word.
 * Separado do ipc-registry.js em 21/12/2026 (mesmo código, só mudou de arquivo).
 */
const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const config = require('../config-store');
const tts = require('../tts/tts-manager');

let _ultTranscricao = null;   // última frase do Whisper (comando "status voz"); gravada pelo canal da voz (ipc/compat-v1)
function _guardaTranscricao(t) { _ultTranscricao = t; }

/* ---- Diagnóstico por comando ("status gamer" / "status voz") ---- */
const _hhmmss = (ms) => (ms ? new Date(ms).toLocaleTimeString('pt-BR') : 'nunca');
const _seg = (ms) => (ms ? Math.round((Date.now() - ms) / 1000) + 's atrás' : 'nunca');

/** Últimas linhas do powershell-stderr.log (erros dos scripts do detector de janela). */
function _stderrPs(n) {
  try {
    const f = path.join(app.getPath('userData'), 'logs', 'powershell-stderr.log');
    const linhas = fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean);
    return linhas.slice(-n).map((l) => l.slice(0, 200));
  } catch (_) { return null; }
}

async function _statusGamer() {
  const L = ['MODO GAMER'];
  let coach, det, olh, wd;
  try { coach = require('../game/game-coach'); det = require('../game/game-detector'); olh = require('../game/olheiro'); wd = require('../capture/window-detect'); }
  catch (e) { return 'Não consegui carregar os módulos de jogo: ' + e.message; }
  const th = (() => { try { return det.pollStatus(); } catch (_) { return null; } })();
  let ativo = false; try { ativo = require('../scheduler/game-throttle').isGameActive(); } catch (_e) { _avisaErro('ipc-diag:36', _e); }
  L.push('gameCoachEnabled: ' + coach.isEnabled());
  L.push('gameThrottle.isGameActive(): ' + ativo);
  if (th) L.push('polling: ' + (th.rodando ? 'rodando' : 'PARADO (start() não foi chamado ou já parou)') + ' · ' + th.ticks + ' leituras · última ' + _seg(th.ultTick) + ' · ' + th.procsConhecidos + ' processos conhecidos' + (th.ultErro ? ' · ERRO: ' + th.ultErro : ''));
  const cur = det.current();
  L.push('gameDetector.current(): ' + (cur ? cur.name + ' (' + cur.processName + ', pid ' + cur.pid + ', desde ' + _hhmmss(cur.since) + ')' : 'nenhum jogo'));
  const ses = coach.session();
  L.push('gameCoach.session(): ' + (ses ? ses.name + ' (sessão ativa)' : 'nenhuma') + ' · iniciado: ' + coach.iniciado());
  const o = olh.status();
  L.push('olheiro.status(): ' + (o.iniciado ? 'iniciado' : 'NÃO iniciado') + ', ' + (o.ativa ? 'acompanhando ' + o.jogo + ' (perfil ' + o.perfil + ', ' + o.falas + ' falas' + (o.mudo ? ', mudo' : '') + ')' : 'sem sessão'));
  try {
    const fg = await wd.getForegroundWindow({ timeoutMs: 6000 });
    L.push('janela em foco agora: processo "' + fg.processName + '" · título "' + String(fg.title).slice(0, 60) + '" · pid ' + fg.pid + ' · tela cheia: ' + fg.fullscreen + ' · exclusiva: ' + fg.exclusive);
    let origem = null; try { origem = require('../scheduler/game-throttle')._detecta(fg); } catch (_e) { _avisaErro('ipc-diag:49', _e); }
    L.push('isto seria jogo? ' + (origem ? 'SIM (' + origem + ')' : 'não') + ' — dica: o foco está na barra do Du-Du ao digitar o comando; para testar um jogo, dê alt-tab nele e use "status gamer" por voz/atalho depois.');
  } catch (e) { L.push('janela em foco: FALHOU — ' + e.message); }
  const er = _stderrPs(4);
  L.push('powershell-stderr.log: ' + (er === null ? 'sem arquivo (nenhum erro registrado)' : er.length ? '\n  ' + er.join('\n  ') : 'vazio'));
  return L.join('\n');
}

function _statusVoz() {
  const L = ['VOZ'];
  let w = null; try { w = require('../features/whisper-stt').status(); } catch (e) { L.push('whisper: indisponível — ' + e.message); }
  if (w) {
    L.push('modelo Whisper: ' + w.modelo + ' · ' + (w.carregado ? 'carregado na RAM' : w.carregando ? 'carregando/baixando…' : 'ainda não carregado (carrega no 1º uso)'));
    L.push('initial_prompt: ' + (w.initialPrompt ? 'ligado' : 'esta versão do transformers.js não aceitou — transcrevendo sem ele') + (w.ultMs ? ' · última transcrição levou ' + w.ultMs + ' ms' : ''));
    if (w.processo) L.push('processo de voz: ' + w.processo);
    if (w.nuvem) L.push('voz pela nuvem: ' + w.nuvem);
    if (w.ultErro) L.push('último erro: ' + w.ultErro.slice(0, 160));
  }
  L.push('wake word "Dudu": ' + (config.get('voz.wakeWord', false) === true ? 'LIGADA' : 'desligada') + ' · F1: aperte uma vez e fale (para sozinho quando você termina; funciona até dentro do jogo)');
  try { const v = vozEntradaStatus(); L.push('voz-entrada.txt: ' + (v && v.ouvindo ? 'ouvindo' : 'parado')); } catch (_e) { _avisaErro('ipc-diag:68', _e); }
  if (_ultTranscricao) {
    const u = _ultTranscricao;
    L.push('última frase (' + u.modo + ', ' + _seg(u.t) + '): "' + u.bruto + '"' + (u.texto !== u.bruto ? ' → comando "' + u.texto + '"' : '') + (u.modo === 'wake' && !u.wake ? ' (descartada: sem "dudu")' : ''));
  } else L.push('última frase: nenhuma ainda nesta sessão');
  
  // Status TTS e último fallback
  try {
    const st = tts.status();
    L.push('provedor TTS: ' + st.provider + (st.cloudAvailable ? ' (cloud disponível)' : ' (sem cloud)') + ' · cache: ' + (st.cacheCount || 0) + ' áudios');
    if (st.fish && config.get('tts.provider', 'fish') === 'fish') {
      const f = st.fish;
      L.push('Fish Audio: chave ' + (f.temChave ? 'salva' : 'FALTANDO') + ' · Voice ID ' + (f.vozValida ? 'ok (' + f.voz.slice(0, 8) + '…)' : 'INVÁLIDO' + (f.voz ? ' ("' + f.voz.slice(0, 24) + '")' : ' (vazio)')) + ' · modelo ' + f.modelo);
    }
    if (st.fishTempo && st.fishTempo.n) {
      const ft = st.fishTempo;
      L.push('Fish: costuma responder em ' + (ft.mediana / 1000).toFixed(1) + ' s (últimas ' + ft.n + ') · limite do 1º pedaço agora: ' + (ft.limite1 / 1000).toFixed(1) + ' s' + (ft.troca ? ' · usando "' + ft.troca.para + '" por estar lento' : ''));
    }
    if (st.ultimoFallback) {
      const f = st.ultimoFallback;
      L.push('⚠ último fallback (' + _seg(f.t) + '): ' + f.motivo + ' · provedor: ' + f.provider);
      if (f.explicacao) L.push('   → ' + f.explicacao);
    }
  } catch (_e) { _avisaErro('ipc-diag:91', _e); }
  
  return L.join('\n');
}
/** Mensagem de estado da voz (ex.: download do modelo) para o balão da barra. */
function _avisaVoz(msg) {
  try { const c = require('../windows').getCommand(); if (c && !c.isDestroyed()) c.webContents.send('cmd:voz-status', String(msg)); } catch (_e) { _avisaErro('ipc-diag:97', _e); }
}
/** Liga/desliga a escuta contínua pela wake word "Dudu" (guardado em voz.wakeWord e avisado à barra). */
function setWakeWord(on) {
  config.set('voz.wakeWord', !!on);
  try { const c = require('../windows').getCommand(); if (c && !c.isDestroyed()) c.webContents.send('cmd:wake', !!on); } catch (_e) { _avisaErro('ipc-diag:102', _e); }
}
const vozEntradaStatus = () => require('../features/voz-entrada').status();

module.exports = { _statusGamer, _statusVoz, _avisaVoz, setWakeWord, vozEntradaStatus, _guardaTranscricao };
