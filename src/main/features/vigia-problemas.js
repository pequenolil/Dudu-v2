'use strict';
/**
 * @module features/vigia-problemas
 * @description O Du-Du percebe quando algo deu errado ou está rodando estranho e sugere mandar o relatório na hora
 * (pedido do Lucas, 23/12). Ele só sugere: deixa "reportar bug <o que viu>" pronto na barra e a pessoa aperta Enter;
 * a tela de confirmação de sempre mostra tudo antes de sair (feedback-webhook + diagnostico-relatorio).
 *
 * O que ele vigia:
 *   - janela que fechou sozinha (render-process-gone) e a placa de vídeo do Du-Du caindo (child-process-gone GPU)
 *   - janela que parou de responder ('unresponsive')
 *   - travando: 3 travadas de 1 s ou mais em 2 min (janela da Galeria ou o Du-Du; as dos 2 primeiros minutos depois
 *     de abrir não contam), ou uma de 4 s
 *   - o mesmo erro do log repetindo 100 vezes (utils/aviso-erro)
 * Limites: cada tipo de problema sugere uma vez por sessão, no máximo uma sugestão a cada 20 min, nada em jogo, e
 * "não sugerir relatórios" na barra desliga (config diagnostico.sugerir). Se ele não pôde falar (mudo, desenhando…),
 * guarda e tenta de novo depois.
 *
 *   iniciar()               liga as vigias (index.js)
 *   problema(tipo, texto)   registra um problema (os módulos chamam; os testes também)
 *   pegaPendente()          texto pronto para a barra quando ela abrir (windows.showCommand)
 *   comando(texto)          "não sugerir relatórios" / "sugerir relatórios"
 */
const { avisa: _avisaErro } = require('../utils/aviso-erro');

const INTERVALO_MS = 20 * 60 * 1000;
const _jaSugeriu = new Set();
let _ultima = 0, _pendente = null, _fila = [], _saindo = false, _iniciado = false;
let _travadas = [];   // ms de cada travada >= 1 s nos últimos 2 min

const _cfg = () => { try { return require('../config-store'); } catch (e) { _avisaErro('vigia:30', e); return null; } };
const ligado = () => { const c = _cfg(); return !c || c.get('diagnostico.sugerir', true) !== false; };
const _emJogo = () => { try { return !!require('../game/game-overlay').isGameMode(); } catch (_) { return false; } };   /* esperado: sem o módulo de jogo = não está em jogo */

function problema(tipo, texto, agora) {
  if (_saindo || !ligado() || _jaSugeriu.has(tipo)) return false;
  if (_fila.some((p) => p.tipo === tipo)) return false;
  _fila.push({ tipo, texto: String(texto || '').slice(0, 140) });
  console.log('[vigia] notei: ' + tipo);
  return _tenta(agora);
}

async function _tenta(agora) {
  const t = agora || Date.now();
  if (!_fila.length || (_ultima && t - _ultima < INTERVALO_MS) || _emJogo()) return false;
  const p = _fila[0];
  const fala = 'Opa, notei que ' + p.texto + '. Deixei um relatório pronto na barra: é só abrir e apertar Enter (você vê tudo antes de enviar).';
  let r = null;
  try { r = await require('../tts/fila-fala').falar(fala, { prioridade: 'alerta', humor: 'preocupado', origem: 'vigia', ms: 9000 }); }
  catch (e) { _avisaErro('vigia:49', e); }
  if (!r || !r.falou) return false;   // mudo, desenhando…: fica na fila
  _fila.shift();
  _jaSugeriu.add(p.tipo);
  _ultima = t;
  _pendente = 'reportar bug ' + p.texto;
  return true;
}

function pegaPendente() { const t = _pendente; _pendente = null; return t; }

/* travadas que o galeria/lentidao vê (ms; onde = 'janela' | 'principal') */
let _inicio = Date.now();
function travou(ms, onde, agora) {
  const t = agora || Date.now();
  if (onde !== 'janela' && t - _inicio < 120000) return false;   // abrir o Du-Du sempre dá umas travadas: não conta
  const quem = onde === 'janela' ? 'a janela da Galeria' : 'o Du-Du';
  if (ms >= 4000) return problema('travou-forte', quem + ' ficou travado ' + (ms / 1000).toFixed(1).replace('.', ',') + ' segundos', t);
  if (ms < 1000) return false;
  _travadas = _travadas.filter((x) => t - x.t < 120000);
  _travadas.push({ t, ms, onde });
  if (_travadas.length >= 3) {
    const maior = Math.max(..._travadas.map((x) => x.ms));
    const daJanela = _travadas.some((x) => x.onde === 'janela');
    return problema('travando', (daJanela ? 'a Galeria' : 'o Du-Du') + ' travou ' + _travadas.length + ' vezes em 2 minutos (até ' + (maior / 1000).toFixed(1).replace('.', ',') + ' s)', t);
  }
  return false;
}

const _nomeJanela = (wc) => {
  try { const w = require('electron').BrowserWindow.fromWebContents(wc); const n = w && w.getTitle(); return n ? '"' + n.slice(0, 40) + '"' : 'uma janela'; }
  catch (_) { return 'uma janela'; }   /* esperado: a janela já pode ter sumido */
};

function iniciar() {
  if (_iniciado) return; _iniciado = true; _inicio = Date.now();
  const { app } = require('electron');
  app.on('before-quit', () => { _saindo = true; });
  app.on('render-process-gone', (_e, wc, d) => {
    if (!d || d.reason === 'clean-exit') return;
    problema('janela-caiu-' + d.reason, 'a janela ' + _nomeJanela(wc) + ' fechou sozinha (' + d.reason + (d.exitCode ? ' ' + d.exitCode : '') + ')');
  });
  app.on('child-process-gone', (_e, d) => {
    if (!d || d.reason === 'clean-exit' || d.reason === 'killed') return;
    if (d.type === 'GPU') problema('placa-caiu', 'a parte de vídeo do Du-Du caiu (' + d.reason + '), o que deixa tudo lento');
  });
  const vigiaJanela = (w) => { try { w.on('unresponsive', () => problema('janela-travada', 'a janela ' + _nomeJanela(w.webContents) + ' parou de responder')); } catch (e) { _avisaErro('vigia:95', e); } };
  for (const w of require('electron').BrowserWindow.getAllWindows()) vigiaJanela(w);
  app.on('browser-window-created', (_e, w) => vigiaJanela(w));
  try { require('./galeria/lentidao').aoTravar(travou); } catch (e) { _avisaErro('vigia:98', e); }
  try { require('../utils/aviso-erro').aoRepetir((r) => { if (r.vezes >= 100) problema('erro-' + r.onde, 'um erro está se repetindo muito (' + r.onde + ', ' + r.vezes + ' vezes)'); }); } catch (e) { _avisaErro('vigia:99', e); }
  const t = setInterval(() => { _tenta().catch((e) => _avisaErro('vigia:100', e)); }, 5 * 60 * 1000);   // o que ficou na fila
  if (t.unref) t.unref();
}

function comando(texto) {
  const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const c = _cfg();
  if (/^(?:nao|pare de|para de|parar de) sugerir (?:os )?relatorios?$/.test(t)) { if (c) c.set('diagnostico.sugerir', false); _fila = []; _pendente = null; return { ok: true, msg: 'Tá bom, não vou mais sugerir relatórios quando algo der errado. Para voltar: "sugerir relatórios".' }; }
  if (/^(?:pode )?sugerir (?:os )?relatorios?$/.test(t)) { if (c) c.set('diagnostico.sugerir', true); return { ok: true, msg: 'Combinado: se eu notar algo errado, deixo o relatório pronto na barra.' }; }
  return null;
}

module.exports = { iniciar, problema, travou, pegaPendente, comando, ligado, _teste: { zera: () => { _jaSugeriu.clear(); _ultima = 0; _pendente = null; _fila = []; _travadas = []; _saindo = false; _inicio = 0; } } };
