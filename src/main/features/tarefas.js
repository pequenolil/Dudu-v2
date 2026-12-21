'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module tarefas
 * @description Listas de tarefas (janela Tarefas, Lembretes e comandos da barra).
 * Cada lista tem nome, cor e ícone. Tarefas podem ser diárias (voltam a ficar pendentes todo dia), virar lembrete e
 * ter horário: na hora o Du-Du liga um modo (ex.: modo desenho às 14h) e, no fim, pergunta se terminou.
 * (A guarda de foco, que segurava jogos com tarefas "obrigatórias", foi removida.)
 *
 * Guardado no state (as chaves "guarda.*" ficaram do formato antigo, que os comandos já liam):
 *   guarda.listas  — [{ id, nome, cor, ico }]
 *   guarda.tarefas — [{ id, texto, feita, lista, rep, feitaDia, lemb, ag, agIni, agFim, agAviso }]
 *     feitaDia = dia em que foi concluída (diárias).
 *     ag = horário { dias:[0-6], ini:'HH:MM', fim:'HH:MM', modo } — no início liga o modo e avisa; no fim, se não
 *     estiver feita, pergunta "Marco como feita?" (sim na barra). agIni/agFim = dia em que cada aviso já saiu.
 * A janela recebe { listas, tarefas:[{ id, t, feito, lista, rep, lemb, ag }], modos, paleta, icones }.
 */
const state = require('../state-store');

const PALETA = ['#e5484d', '#f0883e', '#f2c94c', '#3fb950', '#2bb6c4', '#4d8dff', '#a371f7', '#ec6cb9', '#8b949e'];
const ICONES = ['📋', '📚', '🏠', '💼', '🎨', '💪', '🎮', '🧹', '🛒', '💡', '🎵', '✍️', '🧘', '💻', '📝', '⭐'];
const PADRAO = () => [
  { id: 'obrig', nome: 'Tarefas', cor: '#e5484d', ico: '📋' },
  { id: 'pessoal', nome: 'Pessoal', cor: '#4d8dff', ico: '🏠' }
];

let _agora = () => new Date();   // testes trocam
const hoje = () => { const d = _agora(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const nrm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const limpa = (s, n) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
let _seq = 0;
const novoId = (p) => p + Date.now().toString(36) + (_seq++).toString(36);

/* Lê, conserta o que estiver faltando (dados antigos) e grava de volta só se mudou. */
function _carrega() {
  let L = state.get('guarda.listas', null), T = state.get('guarda.tarefas', []), mudou = false;
  if (!Array.isArray(L) || !L.length) { L = PADRAO(); mudou = true; }
  L = L.filter((l) => l && typeof l.id === 'string');
  if (!L.length) { L = PADRAO(); mudou = true; }
  if (!Array.isArray(T)) { T = []; mudou = true; }
  const porId = new Map(L.map((l) => [l.id, l]));
  const doPessoal = L.find((l) => l.id === 'pessoal') || L[0];
  for (const t of T) {
    if (!t || typeof t !== 'object') continue;
    if (!t.id) { t.id = novoId('t'); mudou = true; }
    if (typeof t.texto !== 'string') { t.texto = limpa(t.texto || t.t, 120); mudou = true; }
    if (!porId.has(t.lista)) {
      /* lista pelo nome (comandos antigos guardavam o nome); sem lista: as que eram "opcionais" vão para Pessoal */
      const pelo = typeof t.lista === 'string' && t.lista ? L.find((l) => nrm(l.nome) === nrm(t.lista)) : null;
      t.lista = (pelo || (t.obrigatoria === false ? doPessoal : L[0])).id;
      mudou = true;
    }
    if (typeof t.feita !== 'boolean') { t.feita = !!t.feita; mudou = true; }
    if (t.rep && t.feita && !t.feitaDia) { t.feitaDia = hoje(); mudou = true; }
    if (t.rep && t.feita && t.feitaDia !== hoje()) { t.feita = false; t.feitaDia = null; mudou = true; }   // diária: novo dia, pendente de novo
  }
  T = T.filter((t) => t && typeof t === 'object');
  if (mudou) _grava(L, T);
  return { L, T };
}
function _grava(L, T) { state.set('guarda.listas', L); state.set('guarda.tarefas', T); _sincroniza(); }

/* Lembretes e a janela Tarefas mostram as mesmas tarefas: depois de gravar, as duas recarregam (antes o Lembretes
 * esperava até 20 s e a janela Tarefas até 30 s para ver o que mudou na outra). */
let _sinc = null;
let _sincroniza = () => {
  if (_sinc) return;
  _sinc = setTimeout(() => {
    _sinc = null;
    try {
      const { BrowserWindow } = require('electron');
      for (const w of BrowserWindow.getAllWindows()) {
        if (w.isDestroyed()) continue;
        const u = String(w.webContents.getURL() || '');
        if (/notes\.html/.test(u)) w.webContents.executeJavaScript('window.tarPull && window.tarPull()', true).catch(() => {});
        else if (/tarefas\.html/.test(u)) w.webContents.executeJavaScript('window.tarRecarrega && window.tarRecarrega()', true).catch(() => {});
      }
    } catch (_e) { _avisaErro('tarefas:78', _e); }
  }, 60);
};

function _nomesModos() { try { return Object.keys(require('./modos').ler() || {}); } catch (_) { return []; } }

/** O que a janela de Tarefas e os Lembretes mostram. */
function dados() {
  const { L, T } = _carrega();
  return {
    listas: L.map((l) => ({ id: l.id, nome: l.nome, cor: l.cor || '#888', ico: l.ico || '📋' })),
    tarefas: T.map((t) => ({ id: t.id, t: t.texto, feito: !!t.feita, lista: t.lista, rep: !!t.rep, lemb: t.lemb || '', ag: t.ag || null })),
    modos: _nomesModos(),
    paleta: PALETA.slice(),
    icones: ICONES.slice()
  };
}

/** Uma mudança vinda da janela (o = { op, ... }). Devolve os dados atualizados. */
function op(o) {
  o = o && typeof o === 'object' ? o : {};
  const { L, T } = _carrega();
  const lst = (id) => L.find((l) => l.id === id);
  const tar = (id) => T.find((t) => t.id === id);
  switch (o.op) {
    case 'lnova': {
      const nome = limpa(o.nome, 30);
      if (!nome || L.some((l) => nrm(l.nome) === nrm(nome))) break;
      L.push({ id: novoId('l'), nome, cor: PALETA[L.length % PALETA.length], ico: '📋' });
      break;
    }
    case 'lnome': { const l = lst(o.id), nome = limpa(o.nome, 30); if (l && nome) l.nome = nome; break; }
    case 'lcor': { const l = lst(o.id); if (l && /^#[0-9a-f]{6}$/i.test(String(o.cor || ''))) l.cor = String(o.cor); break; }
    case 'lico': { const l = lst(o.id), i = String(o.ico || ''); if (l && i && [...i].length <= 3) l.ico = i; break; }
    case 'ldel': {
      if (L.length < 2) break;
      const k = L.findIndex((l) => l.id === o.id);
      if (k < 0) break;
      L.splice(k, 1);
      for (const t of T) if (t.lista === o.id) t.lista = L[0].id;   // as tarefas vão para a primeira lista
      break;
    }
    case 'add': {
      const texto = limpa(o.texto, 120);
      if (!texto) break;
      const l = lst(o.lista) || L[0];
      T.push({ id: novoId('t'), texto, feita: false, lista: l.id, rep: !!o.rep, feitaDia: null });
      break;
    }
    case 'feito': { const t = tar(o.id); if (t) { t.feita = !!o.v; t.feitaDia = t.feita ? hoje() : null; } break; }
    case 'renomeia': { const t = tar(o.id), texto = limpa(o.texto, 120); if (t && texto) t.texto = texto; break; }
    case 'rep': { const t = tar(o.id); if (t) { t.rep = !!o.v; if (t.rep && t.feita) t.feitaDia = hoje(); } break; }
    case 'mover': { const t = tar(o.id), l = lst(o.lista); if (t && l) t.lista = l.id; break; }
    case 'del': { const k = T.findIndex((t) => t.id === o.id); if (k >= 0) T.splice(k, 1); break; }
    case 'agenda': {   // horário da tarefa: dias da semana, início, fim e (opcional) um modo para ligar no início
      const t = tar(o.id);
      if (!t) break;
      const hm = (x) => /^\d{2}:\d{2}$/.test(String(x || '')) && +String(x).slice(0, 2) <= 23 && +String(x).slice(3) <= 59;
      const dias = [...new Set((Array.isArray(o.dias) ? o.dias : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
      if (!dias.length || !hm(o.ini) || !hm(o.fim) || o.fim <= o.ini) break;
      const modo = limpa(o.modo, 40);
      t.ag = { dias, ini: o.ini, fim: o.fim, modo };
      t.agIni = t.agFim = t.agAviso = null;
      break;
    }
    case 'semAgenda': { const t = tar(o.id); if (t) { delete t.ag; t.agIni = t.agFim = t.agAviso = null; } break; }
    case 'limpa': { for (let k = T.length - 1; k >= 0; k--) if (T[k].feita && !T[k].rep) T.splice(k, 1); break; }   // diárias ficam (voltam amanhã)
    default: return dados();
  }
  _grava(L, T);
  return dados();
}

/* ---------- virar lembrete (botão ⏰ da janela e "tarefa X pro lembretes" na barra) ---------- */
let _criaNoQuadro = (r) => new Promise((resolve) => {
  const windows = require('../windows');
  let feito = false;
  const fim = (v) => { if (!feito) { feito = true; resolve(v); } };
  try { windows.openNotes(); } catch (_) { return fim(null); }
  const n = windows.getNotes && windows.getNotes();
  if (!n || n.isDestroyed()) return fim(null);
  const roda = () => {
    if (n.isDestroyed()) return fim(null);
    n.webContents.executeJavaScript('window.lembAdd ? window.lembAdd(' + JSON.stringify(r) + ') : null', true).then(fim, () => fim(null));
  };
  if (n.webContents.isLoading()) n.webContents.once('did-finish-load', roda); else roda();
  setTimeout(() => fim(null), 8000);
});
/** o = { id, kind:'dur', target } ou { id, kind:'sch', start, end, every } */
async function lemb(o) {
  o = o && typeof o === 'object' ? o : {};
  const { L, T } = _carrega();
  const t = T.find((x) => x.id === o.id);
  if (!t) return { ok: false, msg: 'Não achei essa tarefa.', dados: dados() };
  const hm = (s) => /^\d{2}:\d{2}$/.test(String(s || '')) && +String(s).slice(0, 2) <= 23 && +String(s).slice(3) <= 59;
  let r, rot;
  if (o.kind === 'sch') {
    const every = Math.round(+o.every);
    if (!hm(o.start) || !hm(o.end) || !(every >= 1 && every <= 720)) return { ok: false, msg: 'Confira os horários e o intervalo.', dados: dados() };
    r = { kind: 'sch', name: t.texto.slice(0, 60), start: o.start, end: o.end, every, tid: t.id };
    rot = o.start + '–' + o.end;
  } else {
    const target = Math.round(+o.target);
    if (!(target >= 1 && target <= 1439)) return { ok: false, msg: 'A meta tem que ser entre 1 e 1439 minutos.', dados: dados() };
    r = { kind: 'dur', name: t.texto.slice(0, 60), target, tid: t.id };
    rot = target + ' min/dia';
  }
  const res = await _criaNoQuadro(r);
  if (!res || !res.ok) return { ok: false, msg: 'Não consegui criar no Lembretes agora. Abra o Lembretes e tente de novo.', dados: dados() };
  t.lemb = rot;
  _grava(L, T);
  return { ok: true, msg: 'Criei “' + t.texto + '” no Lembretes (' + (r.kind === 'dur' ? 'meta de ' + r.target + ' min por dia' : 'das ' + r.start + ' às ' + r.end + ', a cada ' + r.every + ' min') + ').', dados: dados() };
}

/* ---------- horário das tarefas: liga o modo no início, pergunta no fim ---------- */
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
function descreveDias(d) {
  const k = (d || []).join();
  if (k === '0,1,2,3,4,5,6') return 'todo dia';
  if (k === '1,2,3,4,5') return 'seg a sex';
  if (k === '0,6') return 'fim de semana';
  const l = d || [];
  if (l.length >= 3 && l.every((x, i) => i === 0 || x === l[i - 1] + 1)) return DIAS[l[0]] + ' a ' + DIAS[l[l.length - 1]];   // seguidos: "seg a sáb"
  return l.map((x) => DIAS[x]).join(', ');
}
/* O aviso aparece na barra do Du-Du (e é falado por lá, se a voz estiver ligada), como a saudação do dia: antes
 * ia só para o companheiro (que fica calado se o modo companheiro está desligado) e para a notificação do Windows
 * (que o Windows pode esconder), e o aviso das tarefas com horário passava sem ninguém ver. Em jogo não abre a
 * barra (tomaria o foco do jogo): fica no companheiro e na notificação. */
const _emJogo = () => { try { return require('../game/game-overlay').isGameMode(); } catch (_) { return false; } };
let _avisa = (msg, humor) => {
  if (!_emJogo()) {
    try {
      const windows = require('../windows');
      windows.showCommand();
      const c = windows.getCommand && windows.getCommand();
      if (c && !c.isDestroyed()) {
        const manda = () => { try { if (!c.isDestroyed()) c.webContents.send('cmd:greet', msg, humor || 'feliz'); } catch (_e) { _avisaErro('tarefas:215', _e); } };
        if (c.webContents.isLoading()) c.webContents.once('did-finish-load', () => setTimeout(manda, 800)); else manda();
      }
    } catch (_e) { _avisaErro('tarefas:218', _e); }
  }
  try { require('./companion').say(msg, humor || 'feliz', false, 12000); } catch (_e) { _avisaErro('tarefas:220', _e); }
  try {
    const { Notification } = require('electron');
    if (Notification && Notification.isSupported()) {
      const n = new Notification({ title: 'Du-Du · Tarefas', body: msg, silent: false });
      n.on('click', () => { try { require('../windows').openTarefas(); } catch (_e) { _avisaErro('tarefas:225', _e); } });
      n.show();
    }
  } catch (_e) { _avisaErro('tarefas:228', _e); }
};
let _rodaModo = (nome) => require('./modos').rodar(nome);
let _pergunta = (o) => { try { require('../ipc-registry').perguntar(o); } catch (_e) { _avisaErro('tarefas:231', _e); } };
async function tique() {
  const { L, T } = _carrega();
  const agora = _agora(), dia = hoje(), d = agora.getDay();
  const min = agora.getHours() * 60 + agora.getMinutes();
  const mm = (x) => +String(x).slice(0, 2) * 60 + +String(x).slice(3);
  let mudou = false;
  const acoes = [];
  for (const t of T) {
    if (!t.ag || !t.ag.dias.includes(d)) continue;
    const ini = mm(t.ag.ini), fim = mm(t.ag.fim);
    /* com modo: avisa 5 min antes, para dar tempo de salvar o que está fazendo (o modo pode abrir e fechar programas) */
    if (t.ag.modo && !t.feita && min >= ini - AVISO_ANTES && min < ini && t.agAviso !== dia && t.agIni !== dia) {
      t.agAviso = dia; mudou = true;
      acoes.push({ tipo: 'antes', t, falta: ini - min });
    } else if (min >= ini && min < fim && t.agIni !== dia) {
      t.agIni = dia; mudou = true;
      if (!t.feita) acoes.push({ tipo: 'ini', t });
    } else if (min >= fim && t.agFim !== dia && t.agIni === dia) {
      t.agFim = dia; mudou = true;
      if (!t.feita) acoes.push({ tipo: 'fim', t });
    }
  }
  if (mudou) _grava(L, T);
  for (const a of acoes) {
    const t = a.t;
    if (a.tipo === 'antes') {
      _avisa('Daqui a ' + (a.falta <= 1 ? '1 minuto' : a.falta + ' minutos') + ' (' + t.ag.ini + ') é hora de “' + t.texto + '”: vou ligar o modo ' + t.ag.modo + '.', 'animado');
    } else if (a.tipo === 'ini') {
      let extra = '';
      if (t.ag.modo) {
        try { const r = await _rodaModo(t.ag.modo); extra = r && !r.error ? ' Liguei o modo ' + t.ag.modo + '.' : ' (Não consegui ligar o modo ' + t.ag.modo + ': ' + ((r && r.error) || 'não achei') + '.)'; }
        catch (e) { extra = ' (Não consegui ligar o modo ' + t.ag.modo + '.)'; }
      }
      _avisa('Hora de “' + t.texto + '” (até ' + t.ag.fim + ').' + extra, 'feliz');   // extra diz qual modo ligou (ou por que não)
    } else {
      _pergunta({ cmd: 'feito ' + t.texto, nao: 'Beleza, “' + t.texto + '” continua pendente.' });
      _avisa('Acabou o horário de “' + t.texto + '”. Marco como feita? Responda “sim” na barra.', 'ok');
    }
  }
  return acoes.length;
}
const AVISO_ANTES = 5;   // minutos
let _timer = null;
function iniciar() {
  if (_timer) return;
  _timer = setInterval(() => { tique().catch(() => {}); }, 30000);
  if (_timer.unref) _timer.unref();
  setTimeout(() => { tique().catch(() => {}); }, 5000).unref?.();
}
function parar() { if (_timer) { clearInterval(_timer); _timer = null; } }

/* ---------- comandos da barra ---------- */
/** acha uma lista pelo nome (exato, depois começo); null se não achar */
function listaPeloNome(nome) {
  const { L } = _carrega(), k = nrm(nome);
  if (!k) return null;
  return L.find((l) => nrm(l.nome) === k) || L.find((l) => nrm(l.nome).startsWith(k)) || null;
}
/** "tarefa @casa lavar louça" / "tarefa pessoal: ler": lista pelo nome (cria se não existir) */
function adicionar(texto, { lista = null, rep = false } = {}) {
  let l = lista ? listaPeloNome(lista) : null;
  if (lista && !l) {
    const d = op({ op: 'lnova', nome: lista.charAt(0).toUpperCase() + lista.slice(1) });
    l = d.listas.find((x) => nrm(x.nome) === nrm(lista)) || null;
  }
  const { L } = _carrega();
  const alvo = l || L[0];
  op({ op: 'add', lista: alvo.id, texto, rep });
  return { lista: alvo };
}
/** acha uma tarefa pelo número (da lista falada) ou por um pedaço do texto */
function acharTarefa(ref, soPendentes) {
  const { T } = _carrega(), k = nrm(ref);
  const n = /^\d{1,3}$/.test(String(ref).trim()) ? T[+ref - 1] : null;
  if (n) return n;
  const cands = soPendentes ? T.filter((t) => !t.feita) : T;
  return cands.find((t) => nrm(t.texto) === k) || cands.find((t) => nrm(t.texto).includes(k)) || null;
}

module.exports = { dados, op, lemb, adicionar, acharTarefa, listaPeloNome, tique, iniciar, parar, descreveDias, PALETA, ICONES,
  _teste: { setAgora: (f) => { _agora = f; }, setQuadro: (f) => { _criaNoQuadro = f; }, setAvisa: (f) => { _avisa = f; }, setModo: (f) => { _rodaModo = f; }, setPergunta: (f) => { _pergunta = f; }, setSincroniza: (f) => { _sincroniza = f; } } };
