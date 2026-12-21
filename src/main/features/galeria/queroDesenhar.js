'use strict';
/**
 * @module galeria/queroDesenhar
 * @description "Quero desenhar um samurai correndo na chuva": quebra o pedido nas partes que a pessoa vai precisar
 * estudar (a cena inteira, pose, roupa e objetos, ambiente…), acha as melhores refs de cada parte na Galeria e
 * põe tudo direto no Board. Tudo no PC: o Ollama quebra o pedido (se estiver ligado); sem ele, as partes saem
 * das próprias palavras. As refs vêm das mesmas pistas da sugestão de tag (texto, sentido e CLIP).
 */
const gal = () => require('./index');
const board = () => require('./board');
const ollama = () => require('./ollama');

const PROMPT = 'Você ajuda um desenhista a juntar imagens de referência. Receba o que a pessoa quer desenhar e divida ' +
  'em 2 a 4 partes que ela vai precisar estudar, como pose ou ação, anatomia, roupa e objetos, ambiente e luz. ' +
  'Só partes que o pedido realmente tem; não invente. Responda só JSON, assim: ' +
  '{"partes":[{"nome":"Pose","busca":"pessoa correndo","en":"person running"}]}. ' +
  '"nome": 1 ou 2 palavras. "busca": 2 a 5 palavras em português, como uma busca de imagens. "en": a mesma busca em inglês.';

/* tira "quero desenhar", "me ajuda a desenhar", artigos… → "samurai correndo na chuva" */
function limpaPedido(t) {
  let s = String(t || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:du ?du[,:]?\s+)?(?:eu\s+)?(?:quero|vou|preciso|queria|gostaria de|me ajuda(?:r)? a|ajuda(?:r)? a)\s+(?:desenhar|fazer um desenho de|desenhar um[a]?|praticar|treinar)\s*/i, '');
  s = s.replace(/^(?:refs?|refer[eê]ncias?)\s+(?:pra|para|de)\s+(?:desenhar\s+)?/i, '');
  s = s.replace(/^(?:um|uma|uns|umas|o|a|os|as)\s+/i, '').replace(/[.!?]+$/, '').trim();
  return s.slice(0, 200);
}

/* sem Ollama: cada pedaço do pedido vira uma parte ("samurai", "correndo", "na chuva") */
function partesSimples(pedido) {
  const pedacos = pedido.split(/\s*(?:,|;|\be\b|\bcom\b|\bsegurando\b|\busando\b|\bvestindo\b|\bna\b|\bno\b|\bnum\b|\bnuma\b|\bem\b|\bde noite\b|\bà noite\b|\bdebaixo d[eoa]s?\b|\bembaixo d[eoa]s?\b|\bem cima d[eoa]s?\b|\bsobre\b|\batr[aá]s d[eoa]s?\b|\bperto d[eoa]s?\b|\bdentro d[eoa]s?\b|\bao lado d[eoa]s?\b|\bcontra\b|\bentre\b)\s*/i)
    .map((x) => x.replace(/^(?:um|uma|o|a|os|as)\s+/i, '').trim())
    /* "samurai correndo" → "samurai" + "correndo" (o verbo no gerúndio costuma ser a pose) */
    .flatMap((x) => { const w = x.split(' '); const k = w.findIndex((p, i) => i > 0 && /(?:ando|endo|indo|ondo)$/i.test(p)); return k > 0 ? [w.slice(0, k).join(' '), w.slice(k).join(' ')] : [x]; })
    .filter((x) => x.length >= 3);
  const vistos = new Set();
  return pedacos.filter((p) => { const k = p.toLowerCase(); if (vistos.has(k)) return false; vistos.add(k); return true; })
    .slice(0, 4).map((p) => ({ nome: p.charAt(0).toUpperCase() + p.slice(1), busca: p, en: '' }));
}

const _emJogo = () => { try { return require('../../game/game-overlay').isGameMode(); } catch (_) { return false; } };
let _aquecendo = null;
/* O Ollama só entra se responder rápido: com o modelo já na placa, ~1–3 s. Se ele não estiver carregado (carregar do
 * zero leva de 5 s a mais de 30 s, e era isso o atraso), este pedido sai na hora com as partes simples e o modelo
 * carrega em segundo plano para o próximo (nunca em jogo, para não ocupar a placa). Teto de 12 s mesmo carregado. */
/* por que o Ollama não entrou no último pedido (para a mensagem dizer a verdade): '' = entrou, ou não foi tentado */
let _motivo = '';
const AVISO = {
  fora: ' (Com o Ollama aberto eu separo melhor as partes do pedido.)',
  semModelo: ' (O Ollama está aberto, mas sem modelo baixado: dá pra baixar pelo botão IA… da Galeria.)',
  carregando: ' (O Ollama está carregando o modelo na placa; no próximo pedido eu separo melhor as partes.)',
  jogo: ' (Durante o jogo eu não carrego o Ollama, pra não ocupar a placa.)',
  falhou: ' (O Ollama não respondeu a tempo, então separei pelas palavras.)'
};
async function partesComOllama(pedido) {
  _motivo = 'fora';
  try {
    const st = await ollama().status();
    if (!st || !st.online) return null;
    /* para texto serve qualquer modelo: o de visão escolhido para marcar imagens, senão o primeiro que houver */
    const m = ollama().modelo() || ((st.modelos || [])[0] || {}).nome || '';
    if (!m) { _motivo = 'semModelo'; return null; }
    const pronto = await ollama().carregado(m);
    if (pronto === false) {
      if (_emJogo()) { _motivo = 'jogo'; return null; }
      if (!_aquecendo) _aquecendo = ollama().aquecer(m).finally(() => { _aquecendo = null; });
      _motivo = 'carregando';
      return null;
    }
    _motivo = 'falhou';
    const txt = await ollama().textoJson(PROMPT, pedido, m, 12000, 250);
    const j = JSON.parse(String(txt).replace(/^[^{]*/, '').replace(/[^}]*$/, ''));
    const l = (Array.isArray(j.partes) ? j.partes : []).map((p) => ({
      nome: String((p && p.nome) || '').trim().slice(0, 30),
      busca: String((p && p.busca) || '').trim().slice(0, 80),
      en: String((p && p.en) || '').trim().slice(0, 80)
    })).filter((p) => p.nome && p.busca);
    if (!l.length) { console.warn('[desenhar] Ollama (' + m + ') respondeu sem partes: ' + String(txt).slice(0, 120)); return null; }
    _motivo = '';
    return l.slice(0, 4);
  } catch (e) { if (_motivo === 'falhou') console.warn('[desenhar] Ollama falhou: ' + ((e && e.message) || e)); return null; }
}

/**
 * @param {string} texto  o pedido ("quero desenhar um samurai correndo na chuva")
 * @param {object} o      { porParte: refs por parte (padrão 6), limparBoard: esvazia o Board antes }
 * @returns {{ ok, msg, pedido, partes:[{nome,busca,ids}], board }}
 */
async function queroDesenhar(texto, o = {}) {
  const pedido = limpaPedido(texto);
  const VAGO = /^(?:mais|algo|alguma coisa|qualquer coisa|hoje|agora|amanha|amanhã|depois|isso|aquilo|de novo|melhor|bem)$/i;
  if (!pedido || VAGO.test(pedido)) return { ok: false, msg: 'Diga o que você quer desenhar (ex.: "um samurai correndo na chuva").' };
  const porParte = Math.max(2, Math.min(20, Math.round(+o.porParte || 6)));
  const G = gal();
  /* a cena inteira é buscada enquanto o Ollama pensa nas partes (antes era um depois do outro) */
  const cena = { nome: 'A cena inteira', busca: pedido, en: '' };
  const busca = (p, lim) => G.refsPara(p.busca, p.en || G.traduzTag(p.busca), { lim, tirar: new Set() }).catch(() => ({ lista: [] }));
  const [ollamaPartes, rCena] = await Promise.all([partesComOllama(pedido), busca(cena, porParte * 3)]);
  let partes = ollamaPartes;
  const viaIa = !!partes;
  if (!partes) partes = partesSimples(pedido);
  /* partes iguais ao pedido inteiro não se repetem */
  const pk = pedido.toLowerCase();
  partes = partes.filter((p) => p.busca.toLowerCase() !== pk);
  /* as partes também ao mesmo tempo; cada uma pede a mais para sobrar depois de tirar as repetidas */
  const rs = [rCena].concat(await Promise.all(partes.map((p) => busca(p, porParte * 3))));
  partes = [cena].concat(partes);
  const usados = new Set(), saida = [];
  let semImagem = '';
  for (let k = 0; k < partes.length; k++) {
    const p = partes[k], r0 = rs[k] || { lista: [] };
    const r = Object.assign({}, r0, { lista: (r0.lista || []).filter((x) => !usados.has(x.id)).slice(0, porParte) });
    if (!r.imagem && r.clipMsg && !semImagem) semImagem = r.clipMsg;
    const ids = r.lista.map((x) => x.id);
    ids.forEach((id) => usados.add(id));
    saida.push({ nome: p.nome, busca: p.busca, ids });
  }
  const todos = saida.flatMap((p) => p.ids);
  if (!todos.length) return { ok: false, msg: 'Não achei refs para "' + pedido + '" na Galeria. Tente com outras palavras (ou espere a IA marcar mais imagens).', pedido, partes: saida };
  if (o.limparBoard) board().limpa();
  const b = board().poe(todos);
  if (!b.ok) return Object.assign(b, { pedido, partes: saida });
  const comRefs = saida.filter((p) => p.ids.length);
  const msg = (b.novos === 1 ? '1 ref' : b.novos + ' refs') + ' para "' + pedido + '" no Board: ' +
    comRefs.map((p) => p.nome.toLowerCase() + ' (' + p.ids.length + ')').join(', ') + '.' +
    (viaIa ? '' : (AVISO[_motivo] || AVISO.fora));
  return { ok: true, msg, pedido, partes: saida, board: b, viaIa, semImagem };
}

module.exports = { queroDesenhar, limpaPedido, partesSimples, PROMPT };
