'use strict';
/**
 * @module feedback-webhook
 * @description Send bug reports and feedback to Discord via webhook.
 * - Coleta: mensagem, versão do app, Windows, IA ativa, jogo em foco, últimos erros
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
    const l = require('../utils/logger').ultimasLinhas(3, 'erro');
    if (l.length) return l.join('\n').slice(0, 400);
  } catch (_) {}
  try {
    // Tenta ler arquivo de log se existir
    const path = require('path');
    const fs = require('fs');
    const logPath = path.join(app.getPath('userData'), 'error.log');
    if (fs.existsSync(logPath)) {
      const content = fs.readFileSync(logPath, 'utf8');
      const lines = content.trim().split('\n');
      return lines.slice(-3).join('\n').slice(0, 200); // últimas 3 linhas, máx 200 chars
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
    // Provedor efetivo (resolve 'auto' pelas chaves configuradas), não só o valor salvo
    return require('../ai/ai-router').currentProvider() || 'nenhum';
  } catch (_) {
    return 'desconhecido';
  }
}

/** Endpoint padrão: proxy Cloudflare Worker (a URL real do webhook fica só no Worker). */
const PROXY_PADRAO = 'https://dudu-feedback.pequenolilcomissions.workers.dev';

/** URL de envio: Configurações primeiro, depois variável de ambiente, depois o proxy padrão. */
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
  if (/^(bug|reportar)/.test(t)) return { tipo: 'bug', legivel: 'relatório de bug', title: '🐛 Bug Report', color: 0xFF0000 };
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
    const version = app.getVersion ? app.getVersion() : 'unknown';
    const osInfo = `${os.platform()} ${os.release()}`;
    const activeAI = getActiveAI();
    const focusedGame = getFocusedGame();
    const recentErrors = getRecentErrors();

    // Mostrar ao usuário exatamente o que vai sair, e só seguir se ele confirmar
    const info = infoTipo(type);
    const tipoLegivel = info.legivel;
    const confirmou = await _confirmaEnvio(tipoLegivel, [
      ['Mensagem', msg],
      ['Versão', version],
      ['Sistema', osInfo],
      ['IA ativa', activeAI],
      ['Jogo em foco', focusedGame],
      ['Erros recentes', recentErrors]
    ]);
    if (!confirmou) return { ok: false, msg: 'Envio cancelado. Nada foi enviado.' };
    _lastReportTime = Date.now();

    // Montar Embed
    const { color, title } = info;

    const embed = {
      title,
      color,
      description: msg,
      fields: [
        { name: 'Version', value: version, inline: true },
        { name: 'OS', value: osInfo, inline: true },
        { name: 'Active AI', value: activeAI, inline: true },
        { name: 'Focused Game', value: focusedGame, inline: true },
        { name: 'Recent Errors', value: '```\n' + recentErrors + '\n```', inline: false }
      ],
      timestamp: new Date().toISOString(),
      footer: { text: 'Du-Du v2 Feedback System' }
    };

    // Enviar ao Discord
    const payload = { embeds: [embed] };
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000)
    });

    if (res.ok) {
      return { ok: true, msg: 'Relatório enviado com sucesso!' };
    } else if (res.status === 401 || res.status === 404) {
      return { ok: false, msg: 'Webhook inválido ou expirado.' };
    } else {
      return { ok: false, msg: `Erro ao enviar (${res.status}).` };
    }
  } catch (e) {
    console.error('[feedback-webhook]', e && e.message);
    return { ok: false, msg: 'Erro ao enviar relatório.' };
  }
}

module.exports = { sendFeedback, infoTipo, getRecentErrors, getFocusedGame, getActiveAI };
