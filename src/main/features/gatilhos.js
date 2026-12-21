'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module features/gatilhos
 * @description "Quando eu abrir X, faça Y": ao ver um programa abrir, o Du-Du roda um comando da barra.
 *
 *   "quando eu abrir o clip studio, liga o modo desenho"
 *   "quando abrir o lol me lembra de beber água a cada 1h"
 *   "gatilhos" (lista) · "apagar gatilho 2" · "apagar gatilho do lol" · "apagar todos os gatilhos"
 *
 * - Guardado em state 'gatilhos': [{ id, app, acao, criado }].
 * - Vigia as janelas abertas a cada 10 s (só enquanto existe algum gatilho). Dispara quando o programa APARECE:
 *   o que já estava aberto quando o Du-Du abriu não dispara (reiniciar o Du-Du com o LoL aberto não cria outro
 *   lembrete de água), e fechar e abrir de novo em menos de 2 min também não.
 * - O comando roda como se fosse digitado na barra (só comandos locais, sem a IA da nuvem), e o resultado aparece
 *   na barra (em jogo: só no companheiro e na notificação, para não tirar o foco).
 *
 *   parse(texto) -> { tipo:'criar', app, acao } | { tipo:'listar' } | { tipo:'apagar', alvo } | null
 *   executar(p)  -> Promise<{ msg } | { error }>
 *   painel()     -> Promise<{ lista, estado:{id:{aberto,ultimo}}, abertos:[nomes], sugestoes:[comandos] }>  (janela Gatilhos)
 *   salvarLista(lista) -> { ok, lista } | { error }   ·   testar(id) -> Promise<{ msg } | { error }>
 * Cada gatilho pode estar desligado (on:false): continua na lista, mas não dispara.
 */
const state = require('../state-store');

const VIGIA_MS = 10_000;
const DE_NOVO_MS = 2 * 60_000;

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const compacto = (s) => norm(s).replace(/[^a-z0-9]/g, '');

/* apelidos: o nome que a pessoa fala → o que aparece no processo ou no título da janela */
const APELIDOS = {
  lol: ['league of legends', 'leagueclient'], league: ['league of legends', 'leagueclient'],
  cs: ['counter-strike', 'cs2'], cs2: ['counter-strike', 'cs2'], csgo: ['counter-strike', 'csgo'],
  vscode: ['visual studio code', 'code'], 'vs code': ['visual studio code', 'code'],
  clip: ['clipstudio', 'clip studio'], csp: ['clipstudio', 'clip studio'], 'clip studio': ['clipstudio', 'clip studio'],
  ps: ['photoshop'], zap: ['whatsapp'], wpp: ['whatsapp'], disc: ['discord'], yt: ['youtube'],
  valorant: ['valorant'], minecraft: ['minecraft', 'javaw']
};

function _lista() { const g = state.get('gatilhos', []); return Array.isArray(g) ? g : []; }
function _grava(l) { state.set('gatilhos', l); _ajustaVigia(); }

/* ---------------- frases da barra ---------------- */
const VERBO_ACAO = '(?:liga|ligue|ligar|abre|abra|abrir|toca|toque|tocar|me lembra|me lembre|lembra|lembre|lembrar|coloca|coloque|poe|pausa|pause|muda|mude|inicia|inicie|iniciar|comeca|comece|fecha|feche|fechar|ativa|ative|ativar|desliga|desligue|desligar|silencia|abaixa|aumenta|modo|cria|crie|criar|manda|mande|avisa|avise|volume|tarefa|lembrete)';
function parse(texto) {
  const t = norm(texto).replace(/[.!?]+$/, '');
  if (!t) return null;
  if (/^(?:ver |mostrar |mostra |listar |lista (?:de |dos )?)?(?:meus |os )?gatilhos$/.test(t)) return { tipo: 'listar' };
  let m = t.match(/^(?:apaga|apagar|apague|remove|remover|tira|tirar|exclui|excluir|deleta|deletar) (?:o |os )?(?:gatilho|gatilhos)(?: (?:do |da |de |numero |n )?(.+))?$/);
  if (m) {
    const alvo = (m[1] || '').trim();
    if (/^todos$|^tudo$/.test(alvo) || /^(?:apaga|apagar|apague|remove|remover|tira|tirar|exclui|excluir|deleta|deletar) (?:todos )?os gatilhos$/.test(t) && !alvo) return { tipo: 'apagar', alvo: 'todos' };
    return alvo ? { tipo: 'apagar', alvo } : null;
  }
  if (/^(?:apaga|apagar|apague|remove|remover|tira|tirar|exclui|excluir|deleta|deletar) todos os gatilhos$/.test(t)) return { tipo: 'apagar', alvo: 'todos' };
  m = t.match(/^(?:du ?du,? )?(sempre que|toda vez que|todas as vezes que|cada vez que|assim que|quando|ao|se) (?:eu )?(for |estiver |tiver )?(abrir|abro|abrirem|aberto|abrindo|iniciar|inicio|iniciando|ligar|ligo|entrar no|entrar na|entrar em|entro no|entro na|der play no|der play na|jogar|jogo|jogando|usar|uso|usando|rodar|rodo) (?:o |a |no |na |com o |com a )?(.+)$/);
  if (!m) return null;
  /* começo "fraco" ("ao abrir a porta…", "se eu uso…"): só vale com uma ação reconhecível, para conversa comum não virar gatilho */
  const fraco = /^(?:ao|se)$/.test(m[1]) || !!m[2] || /^(?:aberto|abrindo|iniciando|jogando|usar|uso|usando|rodar|rodo)$/.test(m[3]);
  const resto = m[4];
  let app, acao;
  const virg = resto.search(/,|;| entao | e ai | ai /);
  if (virg > 0) {
    app = resto.slice(0, virg);
    acao = resto.slice(virg).replace(/^(?:,|;| entao | e ai | ai )\s*/, '').replace(/^(?:entao|ai|pode|voce|vc|tu)\s+/, '');
  } else {
    const v = resto.match(new RegExp(' (?:voce |vc |tu |pode |por favor )?(' + VERBO_ACAO + ')\\b'));
    if (!v) return fraco ? null : { tipo: 'criar', app: resto.trim(), acao: '' };
    app = resto.slice(0, v.index);
    acao = resto.slice(v.index).trim().replace(/^(?:voce|vc|tu|pode|por favor)\s+/, '');
  }
  app = app.replace(/^(?:o|a|os|as) /, '').replace(/ (?:eu )?(?:quero|queria|gostaria) que$/, '').trim();
  if (fraco && (!acao || !new RegExp('^(?:voce |vc |tu |pode |por favor )?' + VERBO_ACAO + '\\b').test(acao.replace(/^(?:entao|ai)\s+/, '')))) return null;
  acao = acao.replace(/^(?:por favor )/, '').trim();
  /* "liga o modo desenho" → "modo desenho" (é o comando que a barra entende) */
  acao = acao.replace(/^(?:liga|ligue|ligar|ativa|ative|ativar|coloca|coloque|poe|entra no|entre no|inicia|inicie) (?:o |no )?modo /, 'modo ');
  return { tipo: 'criar', app, acao };
}

/* ---------------- comandos ---------------- */
/* parece um gatilho, mas não deu para entender: a barra responde com o exemplo em vez de mandar para a IA (que só fingia que criou) */
function pareceGatilho(texto) {
  const t = norm(texto);
  return !parse(texto) && /^(?:du ?du,? )?(?:sempre que|toda vez que|cada vez que|assim que|quando) (?:eu )?\S*\s*(?:abr|inici|lig|jog|entr|us|rod)/.test(t) && /\b(?:abr\w*|inici\w*|jog\w*|rod\w*)\b/.test(t) && t.split(' ').length >= 5;
}
function _descreve(g, k) { return (k + 1) + '. ao abrir “' + g.app + '”: ' + g.acao; }
async function executar(p) {
  const l = _lista();
  if (!p) return null;
  if (p.tipo === 'listar') {
    try { require('../windows').openGatilhos(); } catch (_e) { _avisaErro('gatilhos:93', _e); }
    if (!l.length) return { msg: 'Você ainda não tem gatilhos. Exemplo: “quando eu abrir o clip studio, liga o modo desenho”.', humor: 'ok' };
    return { msg: 'Seus gatilhos:\n' + l.map(_descreve).join('\n') + '\n(“apagar gatilho 2” apaga um)', humor: 'ok', semFala: true };
  }
  if (p.tipo === 'apagar') {
    if (!l.length) return { msg: 'Não tem nenhum gatilho para apagar.', humor: 'ok' };
    if (p.alvo === 'todos') { _grava([]); return { msg: 'Apaguei todos os ' + l.length + ' gatilhos.', humor: 'ok' }; }
    let k = /^\d+$/.test(p.alvo) ? +p.alvo - 1 : -1;
    if (k < 0) { const a = compacto(p.alvo); k = l.findIndex((g) => compacto(g.app) === a); if (k < 0) k = l.findIndex((g) => compacto(g.app).includes(a) || a.includes(compacto(g.app))); }
    if (k < 0 || k >= l.length) return { error: 'Não achei esse gatilho. Escreva “gatilhos” para ver a lista.' };
    const [g] = l.splice(k, 1); _grava(l);
    return { msg: 'Apaguei o gatilho de “' + g.app + '”.', humor: 'ok' };
  }
  if (p.tipo === 'criar') {
    if (!p.app || p.app.length < 2) return { error: 'Qual programa? Exemplo: “quando eu abrir o clip studio, liga o modo desenho”.' };
    if (!p.acao) return { error: 'E o que eu faço quando “' + p.app + '” abrir? Exemplo: “quando eu abrir o ' + p.app + ', liga o modo desenho”.' };
    if (/^(?:quando|sempre que) /.test(norm(p.acao))) return { error: 'Um gatilho de cada vez, por favor.' };
    if (l.length >= 30) return { error: 'Já são 30 gatilhos. Apague algum antes (“gatilhos” mostra a lista).' };
    const igual = l.find((g) => compacto(g.app) === compacto(p.app) && norm(g.acao) === norm(p.acao));
    if (igual) return { msg: 'Esse gatilho já existe: ao abrir “' + igual.app + '”, ' + igual.acao + '.', humor: 'ok' };
    l.push({ id: 'g' + Date.now().toString(36), app: p.app.slice(0, 60), acao: p.acao.slice(0, 200), criado: Date.now() });
    _grava(l);
    console.log('[gatilhos] criado: “' + p.app + '” → ' + p.acao + ' (agora são ' + _lista().length + ')');
    const aberto = !_primeira && _bate(p.app, _ultJanelas);
    return { msg: 'Combinado: quando “' + p.app + '” abrir, eu rodo “' + p.acao + '”.' + (aberto ? ' (Ele já está aberto agora, então começa a valer da próxima vez que abrir.)' : ''), humor: 'feliz' };
  }
  return null;
}

/* ---------------- vigia ---------------- */
function _alvos(app) {
  const n = norm(app), c = compacto(app);
  const extras = APELIDOS[n] || APELIDOS[c] || [];
  return [c, ...extras.map(compacto)].filter((x) => x.length >= 2);
}
function _bate(app, janelas) {
  const alvos = _alvos(app);
  return (janelas || []).some((j) => {
    const p = compacto(j.processName), ti = compacto(j.title);
    return alvos.some((a) => (a.length >= 3 && (p.includes(a) || ti.includes(a))) || p === a);
  });
}

let _timer = null, _primeira = true, _ultJanelas = [], _rodando = false;
const _vistos = new Map();   // id do gatilho -> { aberto, ultimo }
let _janelas = async () => (await require('../capture/window-detect').janelasVisiveis({ timeoutMs: 6000 })) || null;
let _roda = async (cmd) => require('../utils/v1-command-executor').execLocal(cmd, false);
const _emJogo = () => { try { return require('../game/game-overlay').isGameMode(); } catch (_) { return false; } };
let _avisa = (msg, humor) => {
  if (!_emJogo()) {
    try {
      const windows = require('../windows');
      windows.showCommand();
      const c = windows.getCommand && windows.getCommand();
      if (c && !c.isDestroyed()) {
        const manda = () => { try { if (!c.isDestroyed()) c.webContents.send('cmd:greet', msg, humor || 'feliz'); } catch (_e) { _avisaErro('gatilhos:148', _e); } };
        if (c.webContents.isLoading()) c.webContents.once('did-finish-load', () => setTimeout(manda, 800)); else manda();
      }
    } catch (_e) { _avisaErro('gatilhos:151', _e); }
  }
  try { require('./companion').say(msg, humor || 'feliz', false, 10000); } catch (_e) { _avisaErro('gatilhos:153', _e); }
};
let _agora = () => Date.now();

const _ativo = (g) => g && g.on !== false && String(g.app || '').trim().length >= 2 && String(g.acao || '').trim();
async function tique() {
  if (_rodando) return 0;
  const l = _lista().filter(_ativo);
  if (!l.length) return 0;
  _rodando = true;
  try {
    const js = await _janelas();
    if (!js) { console.warn('[gatilhos] não deu para ler as janelas abertas agora'); return 0; }   // não deu para ler as janelas agora: não muda nada (senão contaria como "fechou e abriu")
    _ultJanelas = js;
    const disparar = [];
    for (const g of l) {
      const v = _vistos.get(g.id);   // sem registro = 1ª olhada (Du-Du abrindo ou gatilho novo): só anota o estado
      const aberto = _bate(g.app, js);
      let ultimo = v ? v.ultimo : 0;
      if (v && aberto && !v.aberto && _agora() - ultimo > DE_NOVO_MS) { ultimo = _agora(); disparar.push(g); }
      if (!v) console.log('[gatilhos] “' + g.app + '” começa ' + (aberto ? 'aberto (só dispara quando abrir de novo)' : 'fechado'));
      _vistos.set(g.id, { aberto, ultimo });
    }
    for (const id of [..._vistos.keys()]) if (!l.some((g) => g.id === id)) _vistos.delete(id);
    _primeira = false;
    for (const g of disparar) {
      let r = null;
      console.log('[gatilhos] abriu “' + g.app + '” → ' + g.acao);
      try { r = await _roda(g.acao); } catch (e) { r = { error: (e && e.message) || String(e) }; }
      const txt = r && (r.msg || r.error) ? String(r.msg || r.error) : '';
      if (!r || r.error) console.warn('[gatilhos] falhou: ' + txt);
      if (!r || r.error) _avisa('Abriu “' + g.app + '”, mas não consegui rodar “' + g.acao + '”' + (txt ? ': ' + txt : '.') + ' (Só comandos da barra funcionam aqui.)', 'ok');
      else _avisa('Abriu “' + g.app + '”: ' + (txt || 'rodei “' + g.acao + '”.'), 'feliz');
    }
    return disparar.length;
  } finally { _rodando = false; }
}
function _ajustaVigia() {
  if (_lista().some(_ativo)) iniciar(); else parar();
}
function iniciar() {
  if (_timer || !_lista().some(_ativo)) return;
  console.log('[gatilhos] vigiando ' + _lista().filter(_ativo).length + ' gatilho(s)');
  _timer = setInterval(() => { tique().catch(() => {}); }, VIGIA_MS);
  if (_timer.unref) _timer.unref();
  setTimeout(() => { tique().catch(() => {}); }, 3000).unref?.();
}
function parar() { if (_timer) { clearInterval(_timer); _timer = null; } _primeira = true; _vistos.clear(); }

/* ---------------- janela Gatilhos ---------------- */
async function painel() {
  let js = null;
  try { js = await _janelas(); } catch (_e) { _avisaErro('gatilhos:205', _e); }
  if (js) _ultJanelas = js;
  const visto = new Set(), abertos = [];
  for (const j of (js || _ultJanelas || [])) {
    const n = String(j.processName || '').replace(/\.exe$/i, '').trim();
    if (n && n.length >= 2 && !visto.has(n.toLowerCase()) && !/^(?:explorer|applicationframehost|textinputhost|systemsettings|electron|du-du|dudu)$/i.test(n)) { visto.add(n.toLowerCase()); abertos.push(n); }
  }
  let sugestoes = [];
  try { sugestoes = require('./modos').sugestoes(); } catch (_e) { _avisaErro('gatilhos:213', _e); }
  const estado = {};
  for (const g of _lista()) {
    const v = _vistos.get(g.id);
    estado[g.id] = { aberto: js ? _bate(g.app, js) : (v ? v.aberto : null), ultimo: v ? v.ultimo : 0, vigiando: !!_timer && _ativo(g) };
  }
  return { lista: _lista(), estado, abertos: abertos.sort((a, b) => a.localeCompare(b)), sugestoes };
}
function salvarLista(L) {
  if (!Array.isArray(L)) return { error: 'Lista inválida.' };
  const antes = new Map(_lista().map((g) => [g.id, g]));
  const out = [], ids = new Set();
  for (const g of L.slice(0, 30)) {
    if (!g || typeof g !== 'object') continue;
    let id = String(g.id || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || ('g' + Date.now().toString(36) + out.length);
    if (ids.has(id)) id += out.length;
    ids.add(id);
    const app = String(g.app || '').replace(/\s+/g, ' ').trim().slice(0, 60), acao = String(g.acao || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (/^(?:quando|sempre que) /.test(norm(acao))) return { error: 'O comando de um gatilho não pode ser outro gatilho.' };
    const velho = antes.get(id);
    if (velho && compacto(velho.app) !== compacto(app)) _vistos.delete(id);   // trocou o programa: olha de novo antes de disparar
    out.push({ id, app, acao, on: g.on !== false, criado: +g.criado || (velho && velho.criado) || Date.now() });
  }
  _grava(out);
  return { ok: true, lista: out };
}
async function testar(id) {
  const g = _lista().find((x) => x.id === String(id));
  if (!g || !String(g.acao || '').trim()) return { error: 'Escreva o que fazer primeiro.' };
  console.log('[gatilhos] teste: ' + g.acao);
  try { return (await _roda(g.acao)) || { error: 'Esse comando não fez nada (só comandos da barra funcionam aqui).' }; }
  catch (e) { return { error: (e && e.message) || String(e) }; }
}

module.exports = { parse, pareceGatilho, executar, painel, salvarLista, testar, tique, iniciar, parar, _bate,
  _teste: { setJanelas: (f) => { _janelas = f; }, setRoda: (f) => { _roda = f; }, setAvisa: (f) => { _avisa = f; }, setAgora: (f) => { _agora = f; }, reset: () => { parar(); } } };
