'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module ai/intencao
 * @description "Entender o pedido" com IA: quando a frase parece um pedido de ação mas nenhuma regra fixa
 * da barra entendeu com certeza, a IA escolhe o que fazer numa lista FECHADA de ações (o roteador de
 * extras.buildRouterPrompt + sites + vários pedidos + pergunta). Quem executa é o v1-command-executor,
 * sempre pelos mesmos comandos de antes; a IA nunca roda nada fora dessa lista.
 *
 * - Frase que a IA já resolveu e deu certo fica guardada (userData/intencoes.json): da próxima vez é na hora.
 * - "não era isso" logo depois apaga o que foi guardado para aquela frase.
 * - Sem IA configurada, sem internet ou demorando demais: devolve null e a barra segue como antes.
 *
 *   precisaDecidir(texto)   -> boolean   (parece pedido de ação, não pergunta/conversa)
 *   decidir(texto, extra)   -> Promise<{ app, ... } | null>
 *   lembrar(texto, dec) / esquecer(texto)
 *   pendente() / setPendente(p) / ultima() / setUltima(texto)
 */
const fs = require('fs');
const path = require('path');
const X = require('../utils/extras');

const VERBOS = 'abrir|abre|abra|abri|entrar|entra|entre|acessar|acessa|acesse|ir|vai|va|coloca|coloque|colocar|bota|bote|botar|toca|toque|tocar|' +
  'liga|ligue|ligar|desliga|desligue|desligar|muda|mude|mudar|troca|troque|trocar|fecha|feche|fechar|pesquisa|pesquise|pesquisar|' +
  'procura|procure|procurar|busca|busque|buscar|mostra|mostre|mostrar|aumenta|aumente|aumentar|abaixa|abaixe|abaixar|diminui|diminua|diminuir|' +
  'sobe|suba|para|pare|parar|pausa|pause|pausar|inicia|inicie|iniciar|joga|jogue|jogar|comeca|comece|comecar|deixa|deixe|deixar|cria|crie|criar|' +
  'anota|anote|anotar|marca|marque|marcar|lembra|lembre|lembrar|ouvir|ouve|ver|assistir|assiste|ler|le|leia|estudar|dormir|tira|tire|tirar|' +
  'manda|mande|bloqueia|libera|libere|liberar|ativa|ative|ativar|desativa|desative|desativar|pula|pule|pular|volta|volte|voltar|salva|salve|salvar';
const PRE = '^(?:du ?du )?(?:(?:oi|ola|opa|ei|por favor|pf|pfv|ai|entao|agora|bora|vamos)\\s+)*(?:(?:eu\\s+)?(?:quero|queria|gostaria de|vou|pode|podia|poderia|consegue|da pra|tem como)\\s+)*(?:me\\s+|pra mim\\s+)?';
const RE_VERBO = new RegExp(PRE + '(?:' + VERBOS + ')\\b');
const RE_PERGUNTA = /^(?:o que|oque|como|por que|porque|pq|qual|quais|quando|onde|quem|quanto|quantos|quantas|sera|voce|vc|tu|sabe|lembra (?:de|que)|me (?:explica|conta|diz|fala) (?:o que|como|por que|porque|sobre))\b/;

/** Parece pedido de ação ("abre o site do X no vivaldi", "quero estudar"), não pergunta nem papo. */
function precisaDecidir(texto) {
  const raw = String(texto || '').trim();
  const t = X.norm(raw);
  if (!t || raw.length > 200) return false;
  const n = t.split(' ').length;
  if (n < 2 || n > 25) return false;
  if (/\?\s*$/.test(raw) || RE_PERGUNTA.test(t.replace(/^(?:du ?du )/, ''))) return false;
  return RE_VERBO.test(t);
}

/* ---- guardadas (frase -> decisão que deu certo) ---- */
let _cache = null;
const MAX = 400;
function _arq() { try { return path.join(require('electron').app.getPath('userData'), 'intencoes.json'); } catch (_) { return null; } }
function _carrega() {
  if (_cache) return _cache;
  _cache = {};
  try { const a = _arq(); if (a) { const j = JSON.parse(fs.readFileSync(a, 'utf8')); if (j && typeof j === 'object') _cache = j; } } catch (_e) { _avisaErro('intencao:51', _e); }
  return _cache;
}
function _grava() {
  try {
    const a = _arq(); if (!a) return;
    const ks = Object.keys(_cache);
    if (ks.length > MAX) ks.sort((x, y) => (_cache[x].t || 0) - (_cache[y].t || 0)).slice(0, ks.length - MAX).forEach((k) => delete _cache[k]);
    fs.writeFileSync(a, JSON.stringify(_cache));
  } catch (_e) { _avisaErro('intencao:60', _e); }
}
const _chave = (texto) => X.norm(texto).replace(/^(?:du ?du )/, '').slice(0, 160);
function lembrar(texto, dec) {
  if (!dec || dec.app === 'pergunta' || dec.app === 'conversa') return;
  _carrega()[_chave(texto)] = { d: dec, t: Date.now() }; _grava();
}
function esquecer(texto) { const c = _carrega(), k = _chave(texto); if (c[k]) { delete c[k]; _grava(); return true; } return false; }

/* ---- pergunta em aberto e última decisão (para "não era isso") ---- */
let _pend = null, _ult = null;
const pendente = () => (_pend && Date.now() - _pend.t < 90_000 ? _pend : null);
const setPendente = (p) => { _pend = p ? Object.assign({ t: Date.now() }, p) : null; };
const ultima = () => (_ult && Date.now() - _ult.t < 90_000 ? _ult.texto : null);
const setUltima = (texto) => { _ult = texto ? { texto, t: Date.now() } : null; };

/* ---- contexto para a IA: o que existe neste PC ---- */
function _ctx() {
  const ctx = {};
  try {
    const idx = require('../features/game-launcher').appsIndex().slice().sort((a, b) => (b.rank || 0) - (a.rank || 0));
    ctx.jogos = idx.filter((a) => a.steam || a.epic).map((a) => a.nome).slice(0, 40);
    ctx.programas = idx.filter((a) => !(a.steam || a.epic)).map((a) => a.nome).slice(0, 30);
  } catch (_e) { _avisaErro('intencao:83', _e); }
  try { ctx.modos = Object.keys(require('../features/modos').ler()).slice(0, 20); } catch (_e) { _avisaErro('intencao:84', _e); }
  try { const s = require('../features/sound-mixer').getState(); ctx.sons = (s.sons || []).map((x) => (typeof x === 'string' ? x : x && (x.nome || x.name))).filter(Boolean).slice(0, 30); } catch (_e) { _avisaErro('intencao:85', _e); }
  return ctx;
}

const EXTRA = `
FORMATOS A MAIS (use estes em vez dos de cima quando servirem melhor):
5) Abrir um site: {"app":"site","nome":"<nome do site como a pessoa disse>","url":"<endereço https completo se você tiver CERTEZA dele, senão null>","navegador":"vivaldi"|"chrome"|"edge"|"firefox"|"opera"|"opera gx"|"brave"|"arc"|null}
   (navegador só se a pessoa citou um). Ex.: "abre o site do jovem nerd no vivaldi" -> {"app":"site","nome":"Jovem Nerd","url":"https://jovemnerd.com.br","navegador":"vivaldi"}
6) Telas do Du-Du: use {"app":"comando","texto":"abrir modos"} | "abrir tarefas" | "abrir folga" | "abrir configurações" | "abrir notas" | "abrir diário" | "abrir programas mapeados" | "abrir novidades" | "abrir leitor" | "abrir youtube music" | "spotify"
7) Mais de um pedido na mesma frase: {"app":"varios","itens":[<cada pedido num dos formatos acima, na ordem>]} (no máximo 3)
8) Se a frase puder ser DUAS ações bem diferentes e você não tiver como saber qual: {"app":"pergunta","pergunta":"<pergunta curta em português>","opcoes":[<ação 1>,<ação 2>]} — use pouco; se uma for bem mais provável, escolha ela.
O mangá/livro (opção 1) só quando a pessoa falar de ler, mangá, livro, volume ou capítulo. Site, jogo e programa NÃO são mangá.
`;

let _prompt = null, _promptEm = 0;
function _sistema() {
  if (_prompt && Date.now() - _promptEm < 10 * 60_000) return _prompt;
  const base = X.buildRouterPrompt(_ctx());
  const i = base.indexOf(X.MARCA_DIN);
  _prompt = i >= 0 ? base.slice(0, i) + EXTRA + base.slice(i) : base + EXTRA;
  _promptEm = Date.now();
  return _prompt;
}

const APPS = new Set(['comando', 'leitor', 'lembretes', 'conversa', 'site', 'varios', 'pergunta']);
function _valida(d, prof = 0) {
  if (!d || typeof d !== 'object' || !APPS.has(d.app)) return null;
  if (d.app === 'comando') { const tx = String(d.texto || '').trim(); return tx && tx.length <= 160 && X.comandoSeguro(tx) ? { app: 'comando', texto: tx } : null; }
  if (d.app === 'site') {
    const nome = String(d.nome || '').trim().slice(0, 60); if (!nome) return null;
    const url = typeof d.url === 'string' && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:[/?#][^\s]*)?$/i.test(d.url.trim()) ? d.url.trim() : null;
    const nav = typeof d.navegador === 'string' ? X.norm(d.navegador) : null;
    return { app: 'site', nome, url, navegador: nav || null };
  }
  if (d.app === 'varios' || d.app === 'pergunta') {
    if (prof > 0) return null;
    const L = (Array.isArray(d.itens) ? d.itens : Array.isArray(d.opcoes) ? d.opcoes : []).slice(0, 3).map((x) => _valida(x, 1)).filter((x) => x && x.app !== 'conversa');
    if (!L.length) return null;
    if (d.app === 'varios') return L.length === 1 ? L[0] : { app: 'varios', itens: L };
    const pg = String(d.pergunta || '').trim().slice(0, 200);
    return L.length >= 2 && pg ? { app: 'pergunta', pergunta: pg, opcoes: L.slice(0, 2) } : L[0];
  }
  return d;   // leitor / lembretes / conversa: o executor confere os campos
}

/**
 * Decide o que fazer com a frase (guardadas primeiro; senão a IA). null = deixa a barra seguir como antes.
 * @param {string} texto
 * @param {string} [extra]  contexto a mais (resposta a uma pergunta do Du-Du)
 */
async function decidir(texto, extra) {
  const k = _chave(texto);
  if (!extra) { const c = _carrega()[k]; if (c && c.d) { c.t = Date.now(); return Object.assign({ guardada: true }, c.d); } }
  let ai; try { ai = require('./ai-router'); } catch (_) { return null; }
  /* sem chave de IA na nuvem só usa o Ollama se ele foi escolhido de propósito (no automático ele pode nem estar rodando) */
  try { if (!ai.hasCloudProvider() && require('../config-store').get('ai.provider', 'auto') !== 'ollama') return null; } catch (_e) { _avisaErro('intencao:140', _e); }
  const pedido = String(texto).trim().slice(0, 300) + (extra ? '\n' + String(extra).slice(0, 300) : '');
  let j = null;
  try {
    j = await Promise.race([
      ai.callJson(_sistema(), pedido, { maxTokens: 300, timeout: 12000 }),
      new Promise((ok) => setTimeout(() => ok(null), 12500))
    ]);
  } catch (e) { console.warn('[intencao] IA:', e && e.message); return null; }
  return _valida(j);
}

module.exports = { precisaDecidir, decidir, lembrar, esquecer, pendente, setPendente, ultima, setUltima, _valida, _sistema };
