'use strict';
/**
 * @module feedback-webhook
 * @description Send bug reports and feedback to Discord via webhook.
 * - Coleta: mensagem, versão do app, Windows, IA ativa, jogo em foco, últimos erros
 * - Bug e reclamação levam também o diagnóstico (features/diagnostico-relatorio.js): Galeria, travadas, placa de vídeo,
 *   memória por parte e últimos avisos, tudo limpo de buscas, nomes de arquivo, chaves e nome do usuário
 * - Envia um Embed formatado ao Discord
 * - Cooldown de 15s entre reportes
 * - Sem expor chaves de API
 * - Mostra ao usuário TUDO o que vai ser enviado e só envia se ele confirmar
 * - A URL real do webhook do Discord NÃO fica no código: por padrão o envio vai para o proxy
 *   (Cloudflare Worker), que guarda o webhook. Pode ser trocada nas Configurações
 *   (feedback.discordWebhook, guardada criptografada) ou pela variável DUDU_FEEDBACK_WEBHOOK
 */

const os = require('os');
const config = require('../config-store');
const { app } = require('electron');

let _lastReportTime = 0;
const COOLDOWN_MS = 15000; // 15 segundos

/**
 * Obter últimos erros do log local (últimas 3 linhas do stderr/stdout).
 * @returns {string}
 */
function getRecentErrors() {
  // F1: os avisos/erros agora ficam no log rotativo (<userData>/logs/dudu.log); o error.log antigo nunca era escrito
  try {
    const L = require('../utils/logger');
    const l = L.ultimasLinhas(3, 'erro');
    if (l.length) return L.limpa(l.join('\n')).slice(0, 400);   // sem nome de usuário/PC nem chaves
  } catch (_) {}
  try {
    // Tenta ler arquivo de log se existir
    const path = require('path');
    const fs = require('fs');
    const logPath = path.join(app.getPath('userData'), 'error.log');
    if (fs.existsSync(logPath)) {
      const content = fs.readFileSync(logPath, 'utf8');
      const lines = content.trim().split('\n');
      let txt = lines.slice(-3).join('\n');
      try { txt = require('../utils/logger').limpa(txt); } catch (_) {}   // sem nome de usuário/PC nem chaves
      return txt.slice(0, 200); // últimas 3 linhas, máx 200 chars
    }
  } catch (_) {}
  return 'Sem log disponível.';
}

/**
 * Obter informação do jogo em foco (simplificado).
 * @returns {string}
 */
function getFocusedGame() {
  try {
    const g = require('../game/game-detector').current();   // lazy: evita require circular
    return (g && (g.name || g.processName)) || 'nenhum';
  } catch (_) {
    return 'desconhecido';
  }
}

/**
 * Obter IA ativa.
 * @returns {string}
 */
function getActiveAI() {
  try {
    // Provedor efetivo (resolve 'auto' pelas chaves configuradas), não só o valor salvo.
    // Sem nenhuma chave, o roteador cai no Ollama local: isso aparecia como "ollama" e parecia que o Ollama
    // estava rodando (o Du-Du não abre o Ollama; só tenta conversar com ele se você tiver instalado).
    const r = require('../ai/ai-router');
    const p = r.currentProvider() || 'nenhum';
    if (p === 'ollama' && !r.hasCloudProvider()) return 'nenhuma chave de IA salva';
    return p;
  } catch (_) {
    return 'desconhecido';
  }
}

/** Memória somando todos os processos do Du-Du (o Electron abre um processo por janela). */
function getMemoria() {
  try {
    const m = app.getAppMetrics();
    const mb = Math.round(m.reduce((s, p) => s + ((p.memory && p.memory.workingSetSize) || 0), 0) / 1024);
    return mb + ' MB em ' + m.length + ' processos';
  } catch (_) {
    return 'desconhecida';
  }
}

/** Recursos que mais pesam na memória: ML local e escuta por "Dudu" (Whisper). */
function getRecursos() {
  const out = [];
  try { const ml = require('../ai/ml-brain'); out.push('ML local: ' + (ml.isEnabled() ? (ml.isReady() ? 'ligado' : 'ligado, carregando') : 'desligado')); } catch (_) {}
  try { out.push('escuta "Dudu": ' + (config.get('voz.wakeWord', false) === true ? 'ligada' : 'desligada')); } catch (_) {}
  try { const w = require('./whisper-stt').status(); out.push('Whisper: ' + (w.carregado ? 'na memória' : 'fora da memória')); } catch (_) {}
  return out.join(' · ') || 'desconhecido';
}

/** Endpoint padrão: proxy Cloudflare Worker (a URL real do webhook fica só no Worker). */
const PROXY_PADRAO = 'https://dudu-feedback.pequenolilcomissions.workers.dev';

/** URL de envio: Configurações primeiro, depois variável de ambiente, depois o proxy padrão. */
/** Fim do log (n linhas), cada linha pelo limpa() do aviso-erro: sem o que estava entre aspas, chaves, webhook e
 * nome de usuário/PC. Vai como anexo no relatório de bug. */
function _fimDoLog(n) {
  const L = require('../utils/logger');
  const { limpa } = require('../utils/aviso-erro');
  return L.ultimasLinhas(n).map((l) => L.limpa(limpa(l))).join('\n').slice(-60000);
}

function _webhookUrl() {
  const cfg = String(config.get('feedback.discordWebhook', '') || '').trim();
  if (cfg) return cfg;
  const env = String(process.env.DUDU_FEEDBACK_WEBHOOK || '').trim();
  if (env) return env;
  return PROXY_PADRAO;
}

/** Mostra o que vai ser enviado e pergunta. @returns {Promise<boolean>} */
async function _confirmaEnvio(tipoLegivel, campos) {
  try {
    const { dialog } = require('electron');
    const detalhe = campos.map(([k, v]) => k + ':\n' + v).join('\n\n');
    const r = await dialog.showMessageBox({
      type: 'question',
      title: 'Enviar relatório do Du-Du?',
      message: 'Vou enviar este ' + tipoLegivel + ' para o desenvolvedor (canal do Discord). Confere?',
      detail: detalhe + '\n\nNenhuma chave de API é enviada.',
      buttons: ['Enviar', 'Cancelar'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    });
    return r.response === 0;
  } catch (_) {
    return false;   // sem como perguntar = não envia
  }
}

/** Tipo do relatório → título e cor do embed no Discord. Aceita 'bug', 'reclamar'/'complaint', 'feedback'/'sugestao'. */
function infoTipo(type) {
  const t = String(type || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/^(bug|reportar)/.test(t)) return { tipo: 'bug', legivel: 'relatório de bug', title: '🐛 Relatório de bug', color: 0xFF0000 };
  if (/^(reclam|complain)/.test(t)) return { tipo: 'reclamar', legivel: 'reclamação', title: '😤 Reclamação', color: 0xFFAA00 };
  return { tipo: 'feedback', legivel: 'sugestão / feedback', title: '💡 Sugestão / Feedback', color: 0x0099FF };
}

/**
 * Enviar feedback/bug report ao Discord.
 * @param {string} message - Mensagem do usuário
 * @param {string} [type='bug'] - Tipo: 'bug', 'reclamar' (ou 'complaint'), 'feedback' (ou 'sugestao')
 * @returns {Promise<{ok: boolean, msg: string}>}
 */
async function sendFeedback(message, type = 'bug') {
  try {
    // Cooldown
    const now = Date.now();
    if (now - _lastReportTime < COOLDOWN_MS) {
      return { ok: false, msg: `Aguarde ${Math.ceil((COOLDOWN_MS - (now - _lastReportTime)) / 1000)}s antes de enviar outro relatório.` };
    }

    const webhookUrl = _webhookUrl();
    if (!webhookUrl) {
      return { ok: false, msg: 'O envio de relatórios não está configurado. Cole o Discord Webhook nas Configurações.' };
    }

    const msg = String(message || '').trim().slice(0, 500);
    if (!msg) {
      return { ok: false, msg: 'Mensagem vazia.' };
    }

    // Coletar informações
    const version = app.getVersion ? app.getVersion() : 'desconhecida';
    const osInfo = `${os.platform()} ${os.release()}`;
    const activeAI = getActiveAI();
    const focusedGame = getFocusedGame();
    const recentErrors = getRecentErrors();
    const memoria = getMemoria();
    const recursos = getRecursos();
    /* bug/reclamação: o diagnóstico vai junto, sem ninguém precisar caçar arquivo (no máximo 5 s para juntar) */
    let diag = [];
    if (/^(bug|reclam|complain|reportar)/i.test(String(type || ''))) {
      try {
        diag = await Promise.race([require('./diagnostico-relatorio').coletar(), new Promise((r) => setTimeout(() => r([]), 5000))]);
      } catch (_e) { console.warn('[feedback-webhook] diagnóstico:', _e && _e.message); diag = []; }
    }

    /* bug: vai junto (1) onde o Du-Du estava se caiu da última vez e (2) o fim do log como arquivo anexo, limpo
     * (sem aspas, chaves, nome de usuário) — assim ninguém precisa pedir print nem arquivo (28/12) */
    let queda = null, logTxt = '';
    if (/^(bug|reclam|complain|reportar)/i.test(String(type || ''))) {
      try {
        const q = require('../utils/rastro').quedaAnterior();
        if (q) queda = 'fazendo: ' + (q.acao || '?') + '\n' + q.ultimas.slice(-8).join('\n');
      } catch (e) { /* esperado: rastro desligado */ }
      try { logTxt = _fimDoLog(200); } catch (e) { console.warn('[feedback-webhook] log:', e && e.message); }
      if (queda) diag.unshift(['Caiu da última vez', queda]);
    }

    // Mostrar ao usuário exatamente o que vai sair, e só seguir se ele confirmar
    const info = infoTipo(type);
    const tipoLegivel = info.legivel;
    const confirmou = await _confirmaEnvio(tipoLegivel, [
      ['Mensagem', msg],
      ['Versão', version],
      ['Sistema', osInfo],
      ['IA ativa', activeAI],
      ['Jogo em foco', focusedGame],
      ['Memória', memoria],
      ['Recursos', recursos],
      ['Erros recentes', recentErrors]
    ].concat(diag).concat(logTxt ? [['Anexo: fim do log (' + logTxt.split('\n').length + ' linhas, limpo)', logTxt.split('\n').slice(-6).join('\n') + '\n…']] : []));
    if (!confirmou) return { ok: false, msg: 'Envio cancelado. Nada foi enviado.' };
    _lastReportTime = Date.now();

    // Montar Embed
    const { color, title } = info;

    const embed = {
      title,
      color,
      description: msg,
      fields: [
        { name: 'Versão', value: version, inline: true },
        { name: 'Sistema', value: osInfo, inline: true },
        { name: 'IA ativa', value: activeAI, inline: true },
        { name: 'Jogo em foco', value: focusedGame, inline: true },
        { name: 'Memória', value: memoria, inline: true },
        { name: 'Recursos', value: recursos, inline: false },
        { name: 'Erros recentes', value: '```\n' + recentErrors + '\n```', inline: false }
      ].concat(diag.map(([k, v]) => ({ name: k, value: '```\n' + String(v).replace(/```/g, "'''") + '\n```', inline: false }))),
      timestamp: new Date().toISOString(),
      footer: { text: 'Sistema de relatórios do Du-Du v2' }
    };

    /* limites do Discord (passou = HTTP 400 e o relatório "sumia"): valor de campo até 1024, até 25 campos, embed
     * inteiro até 6000 letras. Corta cada campo e, se ainda passar, encurta os do diagnóstico (Lucas, 27/12). */
    const corta = (s, n) => { s = String(s == null ? '' : s); if (s.length <= n) return s; const bloco = s.startsWith('```'); return (bloco ? s.slice(0, n - 8) + '…\n```' : s.slice(0, n - 1) + '…'); };
    embed.description = corta(embed.description, 3000);
    embed.fields = embed.fields.slice(0, 25).map((f) => ({ name: corta(f.name, 250) || '-', value: corta(f.value, 1000) || '-', inline: f.inline }));
    const tamanho = () => embed.title.length + embed.description.length + embed.footer.text.length + embed.fields.reduce((t, f) => t + f.name.length + f.value.length, 0);
    for (let lim = 600; tamanho() > 5800 && lim >= 100; lim -= 100) embed.fields = embed.fields.map((f, i) => (i >= 7 ? { name: f.name, value: corta(f.value, lim), inline: f.inline } : f));
    while (tamanho() > 5800 && embed.fields.length > 7) embed.fields.pop();
    // Enviar ao Discord
    const payload = { embeds: [embed] };
    let corpoReq, cab = { 'Content-Type': 'application/json' };
    if (logTxt && typeof FormData === 'function' && typeof Blob === 'function') {
      corpoReq = new FormData();
      corpoReq.append('payload_json', JSON.stringify(payload));
      corpoReq.append('files[0]', new Blob([logTxt], { type: 'text/plain' }), 'log-dudu.txt');
      cab = {};   // o fetch põe o multipart/form-data com o boundary
    } else corpoReq = JSON.stringify(payload);
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: cab,
      body: corpoReq,
      signal: AbortSignal.timeout(15000)
    });

    if (res.ok) {
      return { ok: true, msg: 'Relatório enviado com sucesso!' };
    } else if (res.status === 401 || res.status === 404) {
      return { ok: false, msg: 'Webhook inválido ou expirado.' };
    } else {
      let corpo = ''; try { corpo = (await res.text()).slice(0, 200); } catch (e2) { /* esperado: sem corpo */ }
      console.warn('[feedback-webhook] o Discord recusou (' + res.status + '): ' + corpo);
      return { ok: false, msg: `O Discord recusou o relatório (${res.status}). O motivo ficou no log.` };
    }
  } catch (e) {
    console.error('[feedback-webhook]', e && e.message);
    return { ok: false, msg: 'Erro ao enviar relatório.' };
  }
}

module.exports = { sendFeedback, infoTipo, getRecentErrors, getFocusedGame, getActiveAI, _fimDoLog };
