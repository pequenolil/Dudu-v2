'use strict';
const { avisa: _avisaErro } = require('../utils/aviso-erro');   // erros que antes sumiam em silêncio vão para o log
/**
 * @module ipc/compat-v1
 * @description Handlers diretos (sem { ok, data }) que as janelas flutuantes da v1 esperam: Lembretes, Spotify, YouTube Music, leitor, botões da barra (tokens, reiniciar, voz).
 * Separado do ipc-registry.js em 21/12/2026 (mesmo código, só mudou de arquivo).
 */
const { ipcMain, BrowserWindow } = require('electron');
const config = require('../config-store');
const state = require('../state-store');
const aiRouter = require('../ai/ai-router');
const cloud = require('../tts/cloud-provider');
const companion = require('../features/companion');
const spotify = require('../features/spotify-bridge');
const { _avisaVoz, vozEntradaStatus, _guardaTranscricao } = require('./diagnostico-voz');

let _orKeyCache = null;   // cache do saldo OpenRouter (cmd:tk)

/**
 * Handlers diretos (sem wrapper {ok,data}) que os HTMLs flutuantes esperam:
 * Lembretes (notes.html), Spotify (spotify.html), YouTube Music (ytmusic.html) e botões da barra (tokens, reiniciar, voz).
 * Registrados DEPOIS de _registerSend/h() para prevalecer sobre versões antigas dos mesmos canais.
 */
function _registerWindowsCompat(windows, { marcaVoz }) {
  const direct = (ch, fn) => {
    try { ipcMain.removeHandler(ch); } catch (_) {}
    ipcMain.handle(ch, async (_e, ...a) => { try { return await fn(...a); } catch (e) { return { ok: false, msg: String((e && e.message) || e) }; } });
  };
  const onEv = (ch, fn) => {
    ipcMain.removeAllListeners(ch);
    ipcMain.on(ch, (e, ...a) => { try { fn(e, ...a); } catch (err) { console.error(`[ipc] ${ch}:`, err.message); } });
  };
  const winOf = (e) => { try { return BrowserWindow.fromWebContents(e.sender); } catch (_) { return null; } };
  const alive = (w) => w && !w.isDestroyed();

  /* ---- Lembretes (notes.html): abrir / minimizar / fechar ---- */
  onEv('notes:open',  () => windows.openNotes());
  onEv('notes:min',   (e) => { const w = alive(windows.getNotes()) ? windows.getNotes() : winOf(e); if (alive(w)) w.minimize(); });
  onEv('notes:close', (e) => { const w = alive(windows.getNotes()) ? windows.getNotes() : winOf(e); if (alive(w)) w.close(); });
  onEv('comandos:open', (_e, q) => windows.openComandos(q || ''));
  onEv('leitor:open',   (_e, serie) => windows.openLeitor(serie));
  /* Canais da biblioteca do leitor (lib:pick, lib:scan, lib:read...): sem isto o "Escolher pasta" não tinha
   * quem respondesse e sempre dava "Não consegui abrir essa pasta". */
  try { require('../features/leitor-pdf').init(); } catch (e) { console.error('[ipc] leitor-pdf:', e.message); }
  onEv('cmd:typing',    (_e, v) => windows.setCmdTyping(!!v));

  /* ---- Spotify flutuante (spotify.html): retorno direto ---- */
  direct('sp:state', () => spotify.safeState());
  direct('sp:cmd',   (a, v) => spotify.safeCommand(a, v));
  direct('sp:setid', (id) => spotify.setClientId(id));
  direct('sp:login', () => spotify.safeLogin());
  direct('sp:reset', () => spotify.reset());
  direct('sp:art',   (u) => spotify.getArtBase64(u));
  direct('sp:bloom', (on) => {
    /* ✦ vidro borrado (acrylic): transparent/backgroundMaterial só valem na criação → recria a janela */
    const antes = spotify.setBloom(undefined), v = spotify.setBloom(on);
    if (on !== undefined && v !== antes && alive(windows.getSpotify())) windows.reopenSpotify();
    return v;
  });
  direct('sp:pin',   (on) => {
    const v = spotify.setPin(on), w = windows.getSpotify();
    if (on !== undefined && alive(w)) w.setAlwaysOnTop(true, v ? 'screen-saver' : 'floating');
    return v;
  });
  /* ---- Tamanhos do player (iguais à v1): expandido 280x340 (mín. 200x200, máx. 900), minimizado 30 px de altura ---- */
  const SPOT_MINI_H = 56;   // nome da música + ⏮ ⏯ ⏭ embaixo (antes 30: só o nome)
  const spotSz = () => { const s = state.get('spotSize', null); return (s && isFinite(s.w) && isFinite(s.h)) ? s : { w: 280, h: 340 }; };
  direct('sp:mini',  (on) => {
    const v = spotify.setMini(on), w = windows.getSpotify();
    if (on !== undefined && alive(w)) {
      const sz = spotSz();
      try {
        w.setResizable(true);   // o Windows ignora tamanho/mínimo de janela travada: libera, muda e só então trava
        const b = w.getBounds();
        if (v) {
          const mini = { x: b.x, y: b.y, width: Math.max(160, sz.w), height: SPOT_MINI_H };
          w.setMinimumSize(100, 20); w.setBounds(mini);
          setTimeout(() => { try { if (alive(w) && state.get('spotMini', false)) { w.setBounds(mini); w.setResizable(false); } } catch (_e) { _avisaErro('ipc-compat:78', _e); } }, 120);
        } else {
          w.setMinimumSize(200, 200); w.setBounds({ x: b.x, y: b.y, width: sz.w, height: sz.h });
        }
      } catch (_e) { _avisaErro('ipc-compat:82', _e); }
      windows.broadcast('sp:mini', v);
    }
    return v;
  });
  /* ↗ do mini player: abre o APLICATIVO do Spotify (antes reabria o próprio mini player, que já estava aberto,
   * e parecia não fazer nada). Sem o app instalado, abre o Spotify Web. */
  onEv('sp:open',    () => {
    const { shell } = require('electron');
    shell.openExternal('spotify:').catch(() => shell.openExternal('https://open.spotify.com').catch(() => {}));
  });
  onEv('sp:close',   () => windows.closeSpotify());
  onEv('sp:min',     () => { const w = windows.getSpotify(); if (alive(w)) w.minimize(); });
  onEv('sp:resize',  (e, h) => {   // h>0: telas de configuração precisam de altura; h=0: volta ao tamanho do usuário
    const w = winOf(e); if (!alive(w) || state.get('spotMini', false)) return;
    const [W] = w.getSize(), sz = spotSz();
    w.setSize(W, +h > 0 ? Math.max(sz.h, Math.min(460, Math.round(+h) + 12)) : sz.h);
  });
  onEv('sp:setsize', (e, w0, h0, save) => {   // arrastar o canto: 200..900; minimizado ignora (a faixa tem tamanho fixo)
    const w = winOf(e); if (!alive(w) || state.get('spotMini', false)) return;
    const nw = Math.max(200, Math.min(900, Math.round(+w0) || 280)), nh = Math.max(200, Math.min(900, Math.round(+h0) || 340));
    w.setSize(nw, nh);
    if (save) state.set('spotSize', { w: nw, h: nh });
  });

  /* ---- YouTube Music mini-player (ytmusic.html) ---- */
  const ytm = require('../features/ytmusic-bridge');
  direct('ytm:state', () => ytm.getState());
  direct('ytm:cmd',   (a, o) => Promise.race([ytm.command(a, o), new Promise((r) => setTimeout(() => r({ ok: true, msg: '' }), 120))]));   // responde na hora; só mostra erro se falhar rápido
  direct('ytm:login', () => ytm.login());
  /* Mini player no modo "no navegador": mostra o que as teclas de mídia vão controlar (o Windows escolhe o player,
   * e no navegador pode ser outra aba com vídeo) */
  direct('ytm:agora', async () => {
    const s = await require('../features/windows-media').ler();
    return { ok: s.st === 'conectado', titulo: String(s.title || ''), artista: String(s.artist || ''), tocando: !!s.playing, fonte: String(s.source || ''), erro: s.st === 'erro' ? String(s.erro || 'sem detalhes') : '' };
  });
  /* volume do navegador no mixer do Windows (gadget do YouTube Music): sem arg lê, com número muda */
  direct('dock:abrir', (n) => windows.dockAbrir(n));   // coluna de programas ao lado da barra
  direct('dock:fixar', (v) => windows.dockFixar(v));
  direct('dock:altura', (h) => windows.dockAltura(h));
  direct('dock:ver', (v) => windows.dockVer(v));
  // janela Texto: texto da tela (OCR do Windows), traduzir e corrigir inglês
  direct('texto:pendente', () => require('../features/texto').pegarPendente());
  direct('texto:traduzir', (t, para) => require('../features/texto').traduzir(String(t || ''), String(para || '')));
  direct('texto:corrigir', (t) => require('../features/texto').corrigir(String(t || '')));
  direct('texto:copiar', (t) => require('../features/texto').copiar(String(t || '')));
  direct('texto:tela', () => require('../features/texto').textoDaTela());
  direct('ingles:hist', () => require('../features/texto').historico());
  direct('ingles:limpar', () => require('../features/texto').limparHistorico());
  direct('ytm:volume', (v) => (v == null ? require('../features/app-volume').get() : require('../features/app-volume').set(null, v)));
  direct('novidades:get', () => windows.getNovidades());   // janela "O que mudou no Du-Du"
  direct('ytm:navegador',   (on) => windows.ytmModoNavegador(!!on));   // 🌐: troca o gadget completo pelo mini player (e volta)
  direct('ytm:mini-fechar', () => { windows.closeYtmMini(); return true; });
  direct('ytm:busca', (q) => ytm.busca(q));
  onEv('ytm:open',  () => windows.openYtMusic());
  onEv('ytm:close', () => windows.closeYtMusic());
  onEv('ytm:min',   (e) => { const w = winOf(e); if (alive(w)) w.minimize(); });
  onEv('ytm:pin',      (_e, on) => windows.ytmPin(on));
  onEv('ytm:compacto', (_e, on) => windows.ytmCompacto(on));

  /* ---- Barra: reiniciar, tokens/créditos, voz ---- */
  onEv('cmd:restart', () => windows.openReiniciar('RESTART???'));
  direct('cmd:tk', async () => {
    const out = { tk: { used: 0, total: 0 }, cred: { used: 0, total: 0 } };
    // ✓ Prints enviados à IA de visão (C7): hoje, última hora no jogo, sessão de jogo atual
    try { out.visao = require('../utils/visao-contador').resumo(); } catch (_e) { _avisaErro('ipc-compat:147', _e); }
    // ✓ F8: uso por provedor + estado do disjuntor de cada um
    try {
      const est = aiRouter.estadoProvedores();
      const prov = {};
      const cu = require('../ai/claude-client').usageInfo();
      prov.claude = { configurado: est.claude.configurado,
        linha: cu.n ? (cu.total.toLocaleString('pt-BR') + ' tokens no mês' + (cu.cost != null ? ' · US$ ' + cu.cost.toFixed(2) + ' de ' + (+cu.budget).toFixed(2) : '') + (cu.cacheLidos ? ' · cache economizou ' + cu.cacheLidos.toLocaleString('pt-BR') + ' tokens' : '')) : 'sem uso este mês' };
      const gm = require('../ai/gemini-client').usageCmd();
      prov.gemini = { configurado: est.gemini.configurado, linha: String((gm && gm.msg) || '').replace(/^Gemini grátis hoje:\n/, '').replace(/\n/g, ' · ') };
      const ou = require('../ai/openrouter-client').usageInfo();
      prov.openrouter = { configurado: est.openrouter.configurado, linha: est.openrouter.configurado && ou ? (ou.real ? 'saldo ' : '') + ou.displayText : '' };
      prov.ollama = { configurado: est.ollama.configurado, linha: est.ollama.configurado ? 'local (sem custo)' : 'desligado' };
      for (const p of Object.keys(prov)) if (est[p] && est[p].abertoAte) prov[p].pausado = 'pausado por erro: ' + est[p].ultimoErro;
      out.provedores = prov;
    } catch (_e) { _avisaErro('ipc-compat:162', _e); }
    // ✓ Tokens REAIS acumulados das chamadas de IA (input + output tokens salvos no state)
    try {
      const tokensUsados = state.get('ai.tokensUsados', 0) || 0;
      const tokensTotais = config.get('ai.tokensMax', 1000000) || 1000000;
      out.tk = { used: tokensUsados, total: tokensTotais };
    } catch (_e) { _avisaErro('ipc-compat:168', _e); }
    // ✓ Saldo REAL do OpenRouter: total_credits - total_usage (GET /api/v1/credits)
    let orOk = false;
    try {
      let k = String(config.get('ai.openrouter.key', '') || '').trim();
      if (!k) { const ak = String(config.get('ai.key', '') || '').trim(); if (ak.startsWith('sk-or-')) k = ak; }
      if (k) {
        const now = Date.now();
        if (!_orKeyCache || _orKeyCache.k !== k || now - _orKeyCache.at > 30000) {
          const r = await fetch('https://openrouter.ai/api/v1/credits', { headers: { Authorization: 'Bearer ' + k }, signal: AbortSignal.timeout(8000) });
          if (r.ok) {
            const j = await r.json();
            if (j && j.data) {
              const totalCredits = Number(j.data.total_credits) || 0;
              const totalUsage = Number(j.data.total_usage) || 0;
              const saldoRestante = Math.max(0, totalCredits - totalUsage);
              _orKeyCache = { k, at: now, used: totalUsage, total: totalCredits, saldo: saldoRestante };
            }
          }
        }
        if (_orKeyCache && _orKeyCache.k === k) {
          out.cred = { used: +(_orKeyCache.total - _orKeyCache.saldo).toFixed(2), total: +_orKeyCache.total.toFixed(2) };
          orOk = true;
        }
      }
    } catch (_e) { _avisaErro('ipc-compat:193', _e); }
    if (!orOk) {
      try {   // Créditos de voz (ElevenLabs): caracteres usados / limite
        const c = await cloud.elevenCredits();
        out.cred = { used: +c.usado || 0, total: +c.limite || 0 };
      } catch (_e) { _avisaErro('ipc-compat:198', _e); }
    }
    return out;
  });
  direct('cmd:stt',        () => ({ text: '' }));   // sem reconhecimento nativo: o renderer cai no MediaRecorder
  /* Voz (Whisper local): o renderer grava, converte para PCM 16 kHz Float32 e manda os bytes.
   * opts.modo: 'ptt' (F1 / clique no mic: o texto vira comando mesmo sem a wake word)
   *            'wake' (escuta contínua: só vale se a frase começar com "dudu"; senão é descartada). */
  direct('cmd:transcribe', async (bytes, opts) => {
    opts = opts || {};
    const modo = opts.modo === 'wake' ? 'wake' : 'ptt';
    let bruto = '';
    try {
      bruto = await require('../features/whisper-stt').transcrever(bytes, {
        onProgress: (pct) => _avisaVoz('Baixando o modelo de voz… ' + pct + '% (só na primeira vez)')
      });
    } catch (e) {
      console.error('[voz] whisper:', e && e.message);
      const offline = /fetch|network|ENOTFOUND|ECONN|ETIMEDOUT|getaddrinfo/i.test(String(e && e.message));
      return { ok: false, text: '', erro: offline ? 'Sem internet para baixar o modelo de voz (~510 MB, só na primeira vez).' : 'Não consegui transcrever o áudio.' };
    }
    const w = require('../features/voz-entrada').semWake(bruto);
    if (modo === 'wake' && !w.wake) return { ok: true, text: '', wake: false };   // conversa qualquer: descarta
    if (w.wake) { try { require('../features/whisper-stt').liberarLogo(); } catch (_e) { _avisaErro('ipc-compat:221', _e); } }   // ouviu "Dudu": fecha o processo de voz 10 s depois
    if (modo === 'wake') {   // ouviu "Dudu": mostra a barra (em jogo, o balão do companheiro: a barra tomaria o foco do jogo)
      let emJogo = false; try { emJogo = require('../game/game-overlay').isGameMode(); } catch (_e) { _avisaErro('ipc-compat:223', _e); }
      if (emJogo) { if (!w.resto) { try { companion.say('Pois não? Pode falar…', 'ok', false, 6000); } catch (_e) { _avisaErro('ipc-compat:224', _e); } } }
      else { try { require('../windows').showCommand({ manter: true }); } catch (_e) { _avisaErro('ipc-compat:225', _e); } }
    }
    const cmd = String(w.resto || '').slice(0, 200);
    if (cmd) marcaVoz(cmd);   // D3: a barra vai rodar este texto como comando de voz
    _guardaTranscricao({ bruto: String(bruto || ''), texto: cmd, modo, wake: !!w.wake, t: Date.now() });   // "status voz"
    return { ok: true, text: cmd, wake: w.wake, bruto };
  });
  direct('voz:wake', () => config.get('voz.wakeWord', false) === true);   // desligada na instalação nova: ouvir "Dudu" carrega o Whisper (~1 GB de RAM)
  direct('voz:status',     () => { try { return vozEntradaStatus(); } catch (_) { return { ouvindo: false }; } });
}

module.exports = { _registerWindowsCompat };
