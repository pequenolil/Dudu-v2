'use strict';
/**
 * @module features/avisar
 * @description Aviso que precisa ser visto (os lembretes do quadro: "Hora de: beber água"). Antes o quadro só mandava
 * para o mascote: com o modo companheiro desligado (o padrão dos amigos) tocava só um bipe e ninguém via nada.
 * Agora, como as tarefas com horário: a barra abre com o balão e a voz (fora de jogo: em jogo ela tomaria o foco),
 * o mascote fala se estiver ligado, e sai uma notificação do Windows (clicar abre o quadro de lembretes).
 */
const _emJogo = () => { try { return require('../game/game-overlay').isGameMode(); } catch (_) { return false; } };

/**
 * @param {{ titulo: string, corpo?: string, humor?: string, abrir?: Function }} o
 * @returns {{ barra: boolean, notificacao: boolean }} o que foi mostrado (para os testes)
 */
function avisar(o = {}) {
  const titulo = String(o.titulo || '').trim().slice(0, 200), corpo = String(o.corpo || '').trim().slice(0, 300);
  const feito = { barra: false, notificacao: false };
  if (!titulo) return feito;
  if (!_emJogo()) {
    try {
      const windows = require('../windows');
      windows.showCommand();
      const c = windows.getCommand && windows.getCommand();
      if (c && !c.isDestroyed()) {
        const manda = () => { try { if (!c.isDestroyed()) c.webContents.send('cmd:greet', titulo, o.humor || 'animado'); } catch (_) {} };
        if (c.webContents.isLoading()) c.webContents.once('did-finish-load', () => setTimeout(manda, 800)); else manda();
        feito.barra = true;
      }
    } catch (e) { console.error('[avisar] barra:', e && e.message); }
  }
  try { require('./companion').say(titulo, o.humor || 'animado', false, 8000); } catch (_) {}
  try {
    const { Notification } = require('electron');
    if (Notification && Notification.isSupported()) {
      const n = new Notification({ title: 'Du-Du · ' + titulo, body: corpo, silent: true });   // o quadro já tocou o bipe
      if (typeof o.abrir === 'function') n.on('click', () => { try { o.abrir(); } catch (_) {} });
      n.show(); feito.notificacao = true;
    }
  } catch (e) { console.error('[avisar] notificação:', e && e.message); }
  return feito;
}

module.exports = { avisar };
