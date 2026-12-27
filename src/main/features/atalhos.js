'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module atalhos
 * @description Trocar os atalhos do Du-Du pelas Configurações (pedido do Lucas, 27/12). Um lugar só:
 *   barra  — state "atalho" (troca pelo _trocaAtalho do ipc-registry, que já cuidava disso)
 *   notas  — state "atalhoNotas" (abre o Lembretes)
 *   voz    — state "atalhoVoz" (aperta e fala)
 *   roda   — config "roda.atalho" (features/roda.js)
 * Notas, voz e roda podem ficar vazios (desligados). Se o novo atalho já for de outro programa, volta o anterior.
 */
const PADRAO = { barra: 'Control+Alt+L', notas: 'Control+Alt+N', voz: 'F1', roda: 'Alt+Q' };
const NOMES = { barra: 'Abrir a barra', notas: 'Abrir os Lembretes', voz: 'Falar com o Du-Du', roda: 'Roda de programas' };
let _gs = () => require('electron').globalShortcut;   // testes trocam
const _state = () => require('../state-store');

function ler() {
  const st = _state();
  let roda = PADRAO.roda; try { roda = require('./roda').atalho(); } catch (e) { _avisaErro('atalhos:19', e); }
  return { barra: st.get('atalho', PADRAO.barra), notas: st.get('atalhoNotas', PADRAO.notas), voz: st.get('atalhoVoz', PADRAO.voz), roda };
}

/* o que cada atalho faz (o mesmo do index.js) */
function _acao(qual, windows) {
  if (qual === 'notas') return () => windows.openNotes();
  if (qual === 'voz') return () => {
    const cmd = windows.getCommand && windows.getCommand();
    if (!cmd || cmd.isDestroyed()) return;
    let emJogo = false; try { emJogo = require('../game/game-overlay').isGameMode(); } catch (e) { _avisaErro('atalhos:29', e); }
    if (!emJogo && !cmd.isVisible()) windows.showCommand({ manter: true });
    cmd.webContents.send('cmd:ptt');
  };
  return null;
}

/** Valida o formato aceito pelo Electron (Control/Alt/Shift/Super + uma tecla). */
function valido(a) {
  if (!a) return true;
  const p = String(a).split('+');
  const tecla = p.pop(), mods = p;
  if (!/^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|Space|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right|Plus|Minus|`|'|,|\.|\/|;|\[|\]|\\|=|Escape)$/.test(tecla)) return false;
  if (mods.some((m) => !['Control', 'Alt', 'Shift', 'Super'].includes(m))) return false;
  if (new Set(mods).size !== mods.length) return false;
  return mods.length > 0 || /^F\d+$/.test(tecla);   // sem modificador, só as teclas F
}

/**
 * Troca um atalho. o = { windows, trocaBarra }. Devolve { ok, msg, atalhos }.
 */
function trocar(qual, novo, o = {}) {
  novo = String(novo || '').trim();
  if (!PADRAO[qual]) return { ok: false, msg: 'Atalho desconhecido.' };
  if (!valido(novo)) return { ok: false, msg: 'Essa combinação não vale. Use Ctrl, Alt ou Shift mais uma tecla (ou uma tecla F).' };
  if (!novo && qual === 'barra') return { ok: false, msg: 'A barra precisa de um atalho.' };
  const atual = ler();
  const outro = Object.keys(atual).find((k) => k !== qual && novo && atual[k] === novo);
  if (outro) return { ok: false, msg: 'Esse atalho já é o de “' + NOMES[outro] + '”.' };
  if (qual === 'barra') {
    const r = o.trocaBarra ? o.trocaBarra(novo, o.windows) : { error: 'indisponível' };
    return r === true ? { ok: true, msg: 'Pronto: ' + novo + ' abre a barra.', atalhos: ler() } : { ok: false, msg: (r && r.error) || 'Não deu para trocar.' };
  }
  if (qual === 'roda') {
    const cfg = require('../config-store'), antes = atual.roda;
    cfg.set('roda.atalho', novo);
    const r = require('./roda').iniciar();
    if (!r.ok) { cfg.set('roda.atalho', antes); require('./roda').iniciar(); return { ok: false, msg: r.msg }; }
    return { ok: true, msg: novo ? 'Pronto: ' + novo + ' abre a roda.' : 'Atalho da roda desligado.', atalhos: ler() };
  }
  /* notas e voz */
  const gs = _gs(), chave = qual === 'notas' ? 'atalhoNotas' : 'atalhoVoz', antes = atual[qual], acao = _acao(qual, o.windows);
  try { if (antes) gs.unregister(antes); } catch (e) { _avisaErro('atalhos:71', e); }
  if (novo) {
    let ok = false; try { ok = gs.register(novo, acao); } catch (e) { _avisaErro('atalhos:73', e); ok = false; }
    if (!ok) {
      try { if (antes) gs.register(antes, acao); } catch (e) { _avisaErro('atalhos:75', e); }
      return { ok: false, msg: 'Esse atalho já está em uso por outro programa. Escolha outro.' };
    }
  }
  _state().set(chave, novo);
  return { ok: true, msg: novo ? 'Pronto: ' + novo + ' — ' + NOMES[qual].toLowerCase() + '.' : NOMES[qual] + ': atalho desligado.', atalhos: ler() };
}

module.exports = { ler, trocar, valido, PADRAO, NOMES, _teste: { gs: (f) => { _gs = f; } } };
