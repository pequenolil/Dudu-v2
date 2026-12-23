'use strict';
/**
 * @module features/calendario
 * @description Calendário do Du-Du: em datas especiais ele fala uma vez no dia (balão + voz), tipo "Feliz Natal!" na
 * véspera. Confere a data ao abrir e a cada 10 min (o Du-Du costuma ficar aberto de um dia para o outro), só a partir
 * das 8h. Respeita o mudo, o jogo aberto e o "desenhando concentrado": se não deu para falar, tenta de novo depois.
 * Fala no máximo uma vez por data (state "calendario.falou").
 *
 *   iniciar()           liga a conferência (index.js)
 *   deHoje(d)           a data especial de d (ou null)
 *   proximas(n, d)      as próximas n datas, para o comando "calendário" da barra
 *   comando(texto)      "calendário", "próximas datas", "datas especiais" → { ok, msg } (ou null)
 */
const { avisa: _avisaErro } = require('../utils/aviso-erro');

const _nick = () => {
  let n = '';
  try { n = String(require('../config-store').get('user.nickname', '') || require('../state-store').get('nomeUsuario', '') || '').trim(); }
  catch (e) { _avisaErro('calendario:19', e); }
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : '';
};
const _oi = (n) => (n ? ', ' + n : '');

/* dia-mês → { nome, fala(nick), humor }. Falas curtas (o Lucas não gosta do Du-Du falando demais). */
const FIXAS = {
  '1-1':   { nome: 'Ano Novo', humor: 'feliz', fala: (n) => 'Feliz Ano Novo' + _oi(n) + '! Que esse ano venha cheio de desenhos e vitórias.' },
  '30-1':  { nome: 'Dia do Quadrinho Nacional', humor: 'animado', fala: (n) => 'Hoje é Dia do Quadrinho Nacional' + _oi(n) + '! Bora ler ou desenhar uma página?' },
  '15-4':  { nome: 'Dia Mundial da Arte', humor: 'animado', fala: (n) => 'Feliz Dia Mundial da Arte' + _oi(n) + '! Seus desenhos fazem o mundo mais bonito.' },
  '25-5':  { nome: 'Dia do Orgulho Nerd', humor: 'animado', fala: (n) => 'Feliz Dia do Orgulho Nerd' + _oi(n) + '! Hoje vale maratonar sem culpa.' },
  '12-6':  { nome: 'Dia dos Namorados', humor: 'feliz', fala: (n) => 'Feliz Dia dos Namorados' + _oi(n) + '! Hoje eu sou só amor.' },
  '20-7':  { nome: 'Dia do Amigo', humor: 'feliz', fala: (n) => 'Feliz Dia do Amigo' + _oi(n) + '! Valeu por me deixar ficar aqui com você.' },
  '29-8':  { nome: 'Dia do Gamer', humor: 'animado', fala: (n) => 'Feliz Dia do Gamer' + _oi(n) + '! Hoje a partida é por minha conta.' },
  '12-10': { nome: 'Dia das Crianças', humor: 'animado', fala: (n) => 'Feliz Dia das Crianças' + _oi(n) + '! Toda criança interior merece um doce hoje.' },
  '31-10': { nome: 'Halloween', humor: 'animado', fala: (n) => 'Feliz Halloween' + _oi(n) + '! Doces ou travessuras?' },
  '24-12': { nome: 'Véspera de Natal', humor: 'feliz', fala: (n) => 'Feliz véspera de Natal' + _oi(n) + '! Um Feliz Natal pra você e pra todo mundo aí, com muita comida boa e presentes!' },
  '25-12': { nome: 'Natal', humor: 'feliz', fala: (n) => 'Feliz Natal' + _oi(n) + '! Espero que o Papai Noel tenha caprichado.' },
  '31-12': { nome: 'Véspera de Ano Novo', humor: 'feliz', fala: (n) => 'Último dia do ano' + _oi(n) + '! Obrigado por esse ano juntos. Feliz Ano Novo!' }
};
/* Domingo de Páscoa (Meeus/Jones/Butcher, calendário gregoriano). */
function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const dd = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - dd - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
}
const MOVEIS = [
  [-47, { nome: 'Carnaval', humor: 'animado', fala: (n) => 'Hoje é Carnaval' + _oi(n) + '! Vai pular ou vai desenhar?' }],
  [0, { nome: 'Páscoa', humor: 'feliz', fala: (n) => 'Feliz Páscoa' + _oi(n) + '! Guarda um chocolate pra mim?' }]
];

function deHoje(d) {
  d = d || new Date();
  const f = FIXAS[d.getDate() + '-' + (d.getMonth() + 1)];
  if (f) return f;
  const p = pascoa(d.getFullYear()), alvo = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  for (const [off, e] of MOVEIS) if (new Date(p.getFullYear(), p.getMonth(), p.getDate() + off).getTime() === alvo) return e;
  return null;
}

function proximas(n, d) {
  d = d || new Date();
  const out = [], ini = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  for (let i = 0; i < 400 && out.length < (n || 5); i++) {
    const dia = new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() + i);
    const e = deHoje(dia);
    if (e) out.push({ data: dia, nome: e.nome, em: i });
  }
  return out;
}

const _chave = (d) => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
let _falando = false;
async function verifica(agora) {
  const d = agora || new Date();
  if (d.getHours() < 8 || _falando) return false;
  const e = deHoje(d); if (!e) return false;
  let state; try { state = require('../state-store'); } catch (err) { _avisaErro('calendario:79', err); return false; }
  if (state.get('calendario.falou', '') === _chave(d)) return false;
  _falando = true;
  try {
    const r = await require('../tts/fila-fala').falar(e.fala(_nick()), { prioridade: 'alerta', humor: e.humor, origem: 'calendario', ms: 7000 });
    if (r && r.falou) { state.set('calendario.falou', _chave(d)); console.log('[calendario] ' + e.nome); return true; }
    return false;   // mudo, jogo, desenhando…: tenta de novo na próxima conferência
  } catch (err) { _avisaErro('calendario:86', err); return false; }
  finally { _falando = false; }
}

let _timer = null;
function iniciar() {
  if (_timer) return;
  const t0 = setTimeout(() => { verifica().catch((e) => _avisaErro('calendario:93', e)); }, 90 * 1000);   // depois da saudação
  if (t0.unref) t0.unref();
  _timer = setInterval(() => { verifica().catch((e) => _avisaErro('calendario:95', e)); }, 10 * 60 * 1000);
  if (_timer.unref) _timer.unref();
}

const _MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
function comando(texto) {
  const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  if (!/^(?:(?:abre|abrir|mostra|mostrar|ver|meu|o) )?(?:calendario|proximas datas|datas especiais|datas comemorativas|proximos feriados)\??$/.test(t)) return null;
  const l = proximas(5);
  const linhas = l.map((x) => '• ' + x.data.getDate() + ' ' + _MES[x.data.getMonth()] + ' — ' + x.nome + (x.em === 0 ? ' (hoje!)' : x.em === 1 ? ' (amanhã)' : ' (em ' + x.em + ' dias)'));
  return { ok: true, msg: 'Próximas datas do meu calendário:\n' + linhas.join('\n') };
}

module.exports = { iniciar, verifica, deHoje, proximas, comando, pascoa, FIXAS };
