'use strict';
/**
 * @module ytmusic-bridge
 * @description Controle remoto ultra-leve do YouTube Music.
 *
 * Não há janela de login nem polling: o YouTube Music roda no navegador padrão do
 * usuário (já logado). Os botões do mini player (ytmusic.html) enviam as teclas de
 * mídia nativas do Windows (MediaPreviousTrack / MediaPlayPause / MediaNextTrack),
 * que controlam qualquer player ativo.
 *
 * Canais (ver preload/channels.js): ytm:state, ytm:cmd, ytm:login, ytm:busca.
 */
const { shell } = require('electron');
const { execFile } = require('child_process');
const pool = require('../utils/powershell-pool');

const URL_YTM = 'https://music.youtube.com';

/* Códigos de tecla virtual (VK) das teclas de mídia do Windows. */
const VK_MEDIA_PLAY_PAUSE  = 0xB3;
const VK_MEDIA_NEXT_TRACK  = 0xB0;
const VK_MEDIA_PREV_TRACK  = 0xB1;
const TECLAS = {
  prev:   { vk: VK_MEDIA_PREV_TRACK, nome: 'MediaPreviousTrack' },
  toggle: { vk: VK_MEDIA_PLAY_PAUSE, nome: 'MediaPlayPause' },
  next:   { vk: VK_MEDIA_NEXT_TRACK, nome: 'MediaNextTrack' },
  mute:   { vk: 0xAD, nome: 'VolumeMute' }
};
/* apelidos aceitos por ytm:cmd (botões da UI, barra de comando e voz) */
const ALIAS = {
  prev: 'prev', previous: 'prev', anterior: 'prev', voltar: 'prev',
  toggle: 'toggle', play: 'toggle', pause: 'toggle', playpause: 'toggle', tocar: 'toggle', pausar: 'toggle', continuar: 'toggle',
  next: 'next', proxima: 'next', proximo: 'next', pular: 'next',
  mute: 'mute', mudo: 'mute', volume: 'mute'
};

/* Envia uma tecla de mídia global via user32 keybd_event (key down + key up). */
function _psTecla(vk) {
  return [
    "Add-Type -MemberDefinition '[DllImport(\"user32.dll\")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);' -Name K -Namespace W -ErrorAction SilentlyContinue",
    '[W.K]::keybd_event(' + vk + ',0,0x0001,[UIntPtr]::Zero)',
    '[W.K]::keybd_event(' + vk + ',0,0x0003,[UIntPtr]::Zero)',
    'Write-Output "ok"'
  ].join(';');
}

/* Sem consulta de estado em segundo plano: o mini player só mostra que é um controle remoto. */
async function getState() {
  return { titulo: '', artista: '', tocando: false, logado: true, msg: '' };
}

/* Plano B: powershell.exe avulso (se o pool estiver ocupado/morto). */
function _psAvulso(vk) {
  return new Promise((resolve) => {
    try {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', _psTecla(vk)],
        { windowsHide: true, timeout: 12000 }, (err, out) => resolve(!err && String(out || '').trim().endsWith('ok')));
    } catch (_) { resolve(false); }
  });
}

/* Envia a tecla de mídia global (VK_MEDIA_*) ao Windows: controla o player ativo (YouTube Music no navegador). */
async function _enviaTecla(vk) {
  try {
    const r = String(await pool.exec(_psTecla(vk), { timeoutMs: 6000, aquece: 'W.K' })).trim();
    if (r.endsWith('ok')) return true;
  } catch (_) {}
  return _psAvulso(vk);
}

/* Botões ⏮ ⏯ ⏭: clica DIRETO nos botões do player YT Music (executeJavaScript) */
async function command(acao, opts) {
  const a = ALIAS[String(acao || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()] || '';
  if (!a) return { ok: false, msg: 'Comando desconhecido.' };
  /* mini player no modo "tocando no navegador": só a tecla de mídia do Windows (controla o YT Music do navegador) */
  if (opts && opts.tecla) {
    const t = TECLAS[a];
    if (!t) return { ok: false, msg: 'Ação não suportada.' };
    return (await _enviaTecla(t.vk)) ? { ok: true, msg: '' } : { ok: false, msg: 'A tecla de mídia falhou.' };
  }
  
  // Mapeia ações para seletores do YouTube Music web player
  const SEL = {
    toggle: '#play-pause-button',
    prev:   '.previous-button',
    next:   '.next-button',
    mute:   '#volume-panel .volume-slider-button'
  };
  const sel = SEL[a];
  if (!sel) return { ok: false, msg: 'Ação não suportada.' };
  
  // O YT Music roda num <webview> do mini player: o webContents dele não é uma BrowserWindow
  // (procurar só nas janelas nunca achava e sempre caía na tecla de mídia).
  const { webContents } = require('electron');
  const ytmWin = { webContents: webContents.getAllWebContents().find((wc) => {
    try { return wc && !wc.isDestroyed() && wc.getType() === 'webview' && wc.getURL().includes('music.youtube.com'); }
    catch (_) { return false; }
  }) };
  
  if (!ytmWin.webContents) {
    // Fallback: tecla de mídia DO WINDOWS (aciona o player ativo, que pode ser o Spotify)
    const t = TECLAS[a];
    if (t) {
      const ok = await _enviaTecla(t.vk);
      if (!ok) return { ok: false, msg: 'YT Music não está aberto e a tecla de mídia falhou.' };
    }
    return { ok: true, msg: '' };
  }
  
  // Executa o clique DIRETO no botão do player web
  try {
    const jsCode = `(function(){
      var btn = document.querySelector('${sel}');
      if (btn) { btn.click(); return true; }
      return false;
    })()`;
    const clicked = await ytmWin.webContents.executeJavaScript(jsCode);
    if (!clicked) {   // página sem player (ex.: tela de login): usa a tecla de mídia
      const t = TECLAS[a];
      if (t && await _enviaTecla(t.vk)) return { ok: true, msg: '' };
      return { ok: false, msg: 'Botão não encontrado no YT Music.' };
    }
    return { ok: true, msg: '' };
  } catch (e) {
    return { ok: false, msg: 'Erro ao executar comando: ' + (e.message || 'desconhecido') };
  }
}

/* Campo 🔍: abre a busca do YouTube Music no navegador padrão. */
async function busca(termo) {
  /* Corrige [object Object]: converte para string limpa */
  let q = typeof termo === 'object' ? (termo.q || termo.query || termo.toString() || '') : String(termo || '');
  q = String(q).trim().slice(0, 120);
  if (!q) return { ok: false, msg: 'Digite o que buscar.' };
  /* busca no navegador (onde está a conta) e mostra o mini player; se falhar, abre direto no navegador */
  try { if (require('../windows').ytmIr(URL_YTM + '/search?q=' + encodeURIComponent(q))) return { ok: true, msg: 'Buscando no YouTube Music.' }; } catch (_) {}
  try {
    await shell.openExternal(URL_YTM + '/search?q=' + encodeURIComponent(q));
    return { ok: true, msg: 'Busca aberta no navegador.' };
  } catch (_) {
    return { ok: false, msg: 'Não consegui abrir o navegador.' };
  }
}

/* Botão "Abrir YT Music": abre no navegador já logado do usuário. */
async function login() {
  try {
    await shell.openExternal(URL_YTM);
    return { ok: true, msg: 'Abri o YouTube Music no seu navegador.' };
  } catch (_) {
    return { ok: false, msg: 'Não consegui abrir o YouTube Music.' };
  }
}

/* Sem conta interna: o login fica no navegador do usuário. */
async function isLogado() { return true; }

/* Nada a fechar: não há janela oculta nem timer. */
function close() { return true; }

module.exports = { getState, command, busca, login, isLogado, close, VK_MEDIA_PLAY_PAUSE, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PREV_TRACK };

