'use strict';
/**
 * @module utils/aviso-erro
 * @description A função única para registrar no log (dudu.log, como WARN) um erro que antes era engolido em
 * silêncio (catch vazio). O app continua igual: o erro só deixa de ser invisível.
 *
 *   const { avisa: _avisaErro } = require('../utils/aviso-erro');
 *   try { … } catch (_e) { _avisaErro('gatilhos:123', _e); }        // 'arquivo:linha' (o npm test confere a linha;
 *                                                                    //  node tests/renumera-avisos.js corrige)
 *   promessa().catch((e) => _avisaErro('gatilhos:124', e));
 *
 * O que vai para o log: arquivo, linha e a mensagem do erro. Nunca a pilha (stack), nem o objeto do erro.
 * A mensagem passa por limpa(): some o que estiver entre aspas ou chaves (pedaço de arquivo, de JSON, de conversa),
 * chaves de API e tokens, "key=" em endereços e o nome do usuário nos caminhos. Corta em 160 letras.
 *
 * Repetição: a 1ª vez grava "[erro ignorado] arquivo:linha: mensagem"; as seguintes só contam. Quando a conta chega
 * a 10, 100, 1.000… grava "[erro repetido] … (N vezes)", e um resumo das contas que mudaram sai a cada 30 min e ao
 * fechar o Du-Du. Assim um erro em laço não enche o log, mas também não some.
 *
 *   resumo() -> [{ onde, msg, vezes }]   (os mais frequentes primeiro; para diagnóstico)
 *
 * Catch esperado (falhar é normal e não muda nada, ex.: matar um processo que já tinha saído) não usa esta função:
 * fica marcado no código com um comentário "esperado: motivo curto" dentro do catch. O npm test conta os catches
 * vazios que sobraram (tests/catches-silenciosos.js) e falha se o total subir.
 */
const _vistos = new Map();   // chave -> { onde, msg, vezes, gravadas }
const MAX_CHAVES = 500;
const RESUMO_MS = 30 * 60 * 1000;
let _aoRepetir = null;   // features/vigia-problemas: com 10, 100, 1.000… repetições
function aoRepetir(fn) { _aoRepetir = typeof fn === 'function' ? fn : null; }

/** Tira da mensagem do erro o que pode ser conteúdo do usuário ou segredo. */
function limpa(bruto) {
  let t = String(bruto == null ? '' : bruto).replace(/\s+/g, ' ').trim();
  t = t
    // chaves e tokens (Groq gsk_, NVIDIA nvapi-, OpenAI/Anthropic/OpenRouter sk-, Google AIza/AQ., GitHub, Bearer)
    .replace(/\b(?:sk-(?:ant-|or-)?|gsk_|nvapi-|ghp_|github_pat_|hf_|xox[abp]-)[A-Za-z0-9_\-]{8,}/g, '<chave>')
    .replace(/\bAIza[0-9A-Za-z_\-]{20,}/g, '<chave>')
    .replace(/\bAQ\.[0-9A-Za-z_\-.]{16,}/g, '<chave>')
    .replace(/\b(authorization|bearer|x-api-key|api[-_]?key|token|senha|password)\b\s*[:=]\s*\S+/gi, '$1 <chave>')
    .replace(/\bbearer\s+\S+/gi, 'Bearer <chave>')
    .replace(/([?&](?:key|token|access_token|api_key|sig|signature)=)[^&\s]+/gi, '$1<chave>')
    .replace(/https:\/\/(?:discord(?:app)?\.com)\/api\/webhooks\/\S+/gi, '<webhook>')
    // conteúdo: o que vem entre aspas/crases (o JSON.parse cita o texto do arquivo) e blocos {…} / […] longos
    .replace(/"[^"]*"/g, '"…"').replace(/'[^']{2,}'/g, "'…'").replace(/`[^`]*`/g, '`…`')
    .replace(/\{[^{}]{12,}\}/g, '{…}').replace(/\[[^\[\]]{24,}\]/g, '[…]')
    // nome do usuário nos caminhos
    .replace(/([A-Za-z]:[\\/]+(?:Users|Usuarios|Usuários)[\\/]+)[^\\/\s"':*?<>|]+/gi, '$1<usuário>')
    .replace(/(\/(?:Users|home)\/)[^\/\s"']+/g, '$1<usuário>')
    // sequência longa sem espaço (base64, hash, token desconhecido)
    .replace(/[A-Za-z0-9+_\-]{40,}={0,2}/g, '<…>');
  return t.length > 160 ? t.slice(0, 157) + '…' : (t || '?');
}

function _msgDe(e) {
  if (e == null) return '?';
  if (typeof e !== 'object') return String(e);
  try {
    const m = String(e.message || '');
    const c = e.code ? String(e.code) : '';
    return (m && c && !m.includes(c)) ? c + ' ' + m : (m || c || (e.name ? String(e.name) : '') || '?');
  } catch (_) { return '?'; }   /* esperado: getter de erro estranho; não pode derrubar quem avisou */
}

function _grava(prefixo, r) {
  console.warn(prefixo + ' ' + r.onde + ': ' + r.msg + (r.vezes > 1 ? ' (' + r.vezes + ' vezes)' : ''));
  r.gravadas = r.vezes;
}
const _potenciaDe10 = (n) => n >= 10 && /^10+$/.test(String(n));

function avisa(onde, e) {
  try {
    const lugar = String(onde || '?').slice(0, 80);
    const msg = limpa(_msgDe(e));
    const chave = lugar + '|' + msg;
    let r = _vistos.get(chave);
    if (!r) {
      if (_vistos.size >= MAX_CHAVES) return;
      r = { onde: lugar, msg, vezes: 0, gravadas: 0 };
      _vistos.set(chave, r);
    }
    r.vezes++;
    if (r.vezes === 1) _grava('[erro ignorado]', r);
    else if (_potenciaDe10(r.vezes)) { _grava('[erro repetido]', r); if (_aoRepetir) { try { _aoRepetir({ onde: r.onde, msg: r.msg, vezes: r.vezes }); } catch (_) { /* esperado: quem escuta nunca derruba o aviso */ } } }
    _agendaResumo();
  } catch (_) { /* esperado: o aviso nunca pode derrubar quem chamou */ }
}

/** Grava as contas que mudaram desde a última gravação (a cada 30 min e ao fechar). */
function gravaResumo() {
  try {
    for (const r of _vistos.values()) if (r.vezes > r.gravadas) _grava('[erro repetido]', r);
  } catch (_) { /* esperado: ao fechar, o log pode já estar indisponível */ }
}
let _timer = null, _saidaLigada = false;
function _agendaResumo() {
  if (!_timer) { _timer = setInterval(gravaResumo, RESUMO_MS); if (_timer.unref) _timer.unref(); }
  if (!_saidaLigada) { _saidaLigada = true; process.once('exit', gravaResumo); }
}

function resumo() {
  return [..._vistos.values()].map((r) => ({ onde: r.onde, msg: r.msg, vezes: r.vezes })).sort((a, b) => b.vezes - a.vezes);
}

module.exports = { avisa, resumo, limpa, gravaResumo, aoRepetir, _teste: { limpa: () => { _vistos.clear(); } } };
