/* Mural › vídeo e áudio (28/12): arquivo de vídeo ou som solto no mural vira um player (em vez do ícone de arquivo).
 * Um cartão de arquivo antigo de vídeo/som ganha "Tocar aqui" no botão direito; um link do YouTube ganha
 * "Mostrar o vídeo aqui". Arrasta-se pela alça (⠿) — clicar no player só mexe no player. */
(function () {
  'use strict';
  if (!window.MuralExtras) return;
  var VID = /\.(mp4|webm|mov|m4v|ogv)$/i, AUD = /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus)$/i;
  function ytId(u) { var m = String(u || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/i); return m ? m[1] : ''; }
  window.MuralTipos.midia = {
    w: 360,
    novo: function (c) { if (!c.kind && !c.yt) c.kind = AUD.test(c.nome || '') ? 'audio' : 'video'; },
    desenha: function (c, d, api) {
      d.style.padding = '0';
      var m;
      if (c.yt) { m = document.createElement('iframe'); m.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(c.yt); m.allow = 'autoplay; encrypted-media; picture-in-picture'; m.setAttribute('allowfullscreen', ''); m.style.cssText = 'display:block;width:100%;aspect-ratio:16/9;border:0'; }
      else if (c.kind === 'audio') { m = document.createElement('audio'); m.controls = true; m.preload = 'metadata'; m.src = c.src || ''; m.style.cssText = 'display:block;width:calc(100% - 16px);margin:8px'; }
      else { m = document.createElement('video'); m.controls = true; m.preload = 'metadata'; m.src = c.src || ''; m.style.cssText = 'display:block;width:100%;max-height:70vh;background:#000;border-radius:inherit'; if (c.loop) m.loop = true; m.addEventListener('loadedmetadata', function () { api.desenhaFios(); }); }
      /* clicar no player não arrasta o cartão (só a alça e a legenda arrastam) */
      m.addEventListener('mousedown', function (e) { if (c.kind === 'audio' || c.yt || e.offsetY > m.clientHeight - 48) e.stopPropagation(); });
      d.appendChild(m);
      var lg = api.el('div', 'leg'); lg.style.padding = '4px 10px 8px'; lg.appendChild(document.createTextNode((c.kind === 'audio' ? '🎵 ' : '🎬 ') + (c.texto || c.nome || (c.yt ? 'vídeo do YouTube' : 'vídeo'))));
      d.appendChild(lg);
    }
  };
  MuralExtras.registra({
    id: 'midia', nome: 'Vídeo e áudio',
    tipoDoArquivo: function (r) { var n = (r && r.nome) || ''; return VID.test(n) || AUD.test(n) ? 'midia' : ''; },
    decora: function (c) { if (c.tipo === 'midia' && !c.kind && !c.yt) c.kind = AUD.test(c.nome || '') ? 'audio' : 'video'; },
    menu: function (c, api) {
      var L = [];
      if (c.tipo === 'arquivo' && (VID.test(c.nome || '') || AUD.test(c.nome || ''))) L.push({ nome: '▶ Tocar aqui', desc: 'vira um player no mural', fn: function () { api.marcaDesfazer(); c.tipo = 'midia'; c.kind = AUD.test(c.nome) ? 'audio' : 'video'; c.w = Math.max(c.w || 0, 360); api.mudou(); } });
      if (c.tipo === 'link' && ytId(c.url)) L.push({ nome: '▶ Mostrar o vídeo aqui', desc: 'o vídeo do YouTube toca dentro do mural', fn: function () { api.marcaDesfazer(); c.tipo = 'midia'; c.yt = ytId(c.url); c.texto = c.titulo; c.w = Math.max(c.w || 0, 420); api.mudou(); } });
      if (c.tipo === 'midia' && c.kind === 'video') L.push({ nome: c.loop ? '🔁 Parar de repetir' : '🔁 Repetir sempre', fn: function () { c.loop = !c.loop; api.mudou(); } });
      if (c.tipo === 'midia' && c.yt) L.push({ nome: '↩ Voltar a ser link', fn: function () { api.marcaDesfazer(); c.tipo = 'link'; c.titulo = c.texto || c.titulo; delete c.yt; api.mudou(); } });
      return L;
    }
  });
  window.__muralMidia = { ytId: ytId };
})();
