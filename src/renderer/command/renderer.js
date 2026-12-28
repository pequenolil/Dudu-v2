'use strict';

(function() {
  var q = document.getElementById('q');
  var wrap = document.getElementById('wrap');
  var micb = document.getElementById('micb');
  var pinb = document.getElementById('pinb');
  var rstb = document.getElementById('rstb');
  var minb = document.getElementById('minb');

  var ch = document.getElementById('ch');
  var stage = document.getElementById('stage');
  var bubble = document.getElementById('bubble');
  var m = document.getElementById('m');
   var pomoBadge = document.getElementById('pomoBadge');
   var pomoTime = document.getElementById('pomoTime');

  var orb = document.getElementById('orb');

   var pomoTicker = null;
   var pomoRemain = 0;

  var sfxEnabled = true;
  var gctx = null;
  var GV = {};
  var isMicRecording = false;
  var mediaRecorder = null;
  var audioChunks = [];
  var isPinned = false;
   /* Sound URLs resolved from main/preload (handles both dev and packaged paths) */
   var _soundBarraUrls = {}; // cache for sons-barra files
   var _soundUrls = {}; // cache for sons files

  var chars = null;
  
  /* os exemplos que passam no campo: curtos (cabem na barra sem cortar). Com "Textos da barra em japonês" ligado, o
   * pedido depois de "Peça ao Du-Du:" vem em japonês, como as etiquetas */
  var PH_PT = [
    'Peça ao Du-Du: abrir um mangá',
    'Peça ao Du-Du: criar um lembrete',
    'Peça ao Du-Du: tocar uma música',
    'Só o nome já abre: reddit',
    'Como faço para mudar o tema?',
    'Peça ao Du-Du: contar uma piada'
  ];
  var PH_JA = [
    'Peça ao Du-Du: 漫画を読む',
    'Peça ao Du-Du: リマインダーを作る',
    'Peça ao Du-Du: 音楽をかけて',
    'Peça ao Du-Du: 侍を描きたい',
    'Peça ao Du-Du: 冗談を言って'
  ];
  var placeholders = PH_PT;
  var placeholderIndex = 0;

  function rotarPlaceholder() {
    if (q && q.placeholder !== placeholders[placeholderIndex]) {
      q.placeholder = placeholders[placeholderIndex];
      placeholderIndex = (placeholderIndex + 1) % placeholders.length;
    }
  }

  setInterval(rotarPlaceholder, 3000);
  rotarPlaceholder();

   /* ===== INICIALIZAÇÃO DE SONS (ASYNC) ===== */
   /* Pre-load sound URLs from main process (handles both dev and packaged paths) */
   (async function initSounds() {
     try {
       // Pre-resolve sound URLs for all supported styles
       var estilosGlitch = ['cyber', 'gameboy', 'vhs'];
       var tipos = ['fraco', 'forte', 'longo'];
       for (var est of estilosGlitch) {
         for (var tipo of tipos) {
           var filename = 'glitch-' + est + '-' + tipo + '.mp3';
           resolveSoundUrl(filename, 'barra').catch(function() {
             // Silently ignore missing sound files
           });
         }
       }
       // Pre-resolve opening sound
       resolveSoundUrl('som-abrir.mp3', 'sons-barra').catch(function() {
         // Silently ignore if not found
       });
     } catch (e) {
       // Silently ignore initialization errors
     }
   })();



  // ===== SISTEMA DE PERSONAGENS DO DU-DU =====
  // Gerencia sprites (idle, ok, erro, pensando, etc.) e troca de personagem
  
  function pose(s, fb) {
    if (!chars) return;
    var u = chars.imgs[s] || (fb && chars.imgs[fb]) || chars.imgs.idle;
    if (ch && ch.getAttribute('src') !== u) ch.src = u;
    // ✓ REMOVIDO: sprite não fica mais dentro do #orb (apenas em #ch)
  }

  /* A janela não passa de JANELA_MAX (o main corta em 560): com o personagem em cima, a lista grande passava do limite e
   * o fim (rodapé, "Ver mais") ficava cortado sem dar para rolar. Aqui a lista encolhe o que sobra e passa a rolar. */
  var JANELA_MAX = 560;
  function cabeLista(fx) {
    var s = document.getElementById('sg');
    if (!s) return;
    s.style.maxHeight = '';   // volta ao tamanho do CSS para medir
    var sobra = wrap.offsetHeight + 28 + 2 * fx - JANELA_MAX;
    if (sobra > 0) {
      var cs = getComputedStyle(s), pad = cs.boxSizing === 'border-box' ? 0 : (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      s.style.maxHeight = Math.max(140, s.clientHeight - pad - sobra) + 'px';   // max-height conta sem o padding
    }
    marcaMaisEmbaixo();
  }
  /* tem mais itens embaixo: o fim da lista some num degradê (a barra de rolagem fica escondida) */
  function marcaMaisEmbaixo() {
    var s = document.getElementById('sg');
    if (s) s.classList.toggle('mais', s.scrollHeight - s.scrollTop - s.clientHeight > 6);
  }
  function fit() {
    posFora();
    if (window.api && window.api.cmdResize) {
      var fx = foraFx();
      cabeLista(fx);
      // fx: sobra de cada lado para os enfeites de fora (o main alarga a janela e mantém a barra no mesmo lugar)
      // pill: onde o painel visível está dentro da janela (a coluna de programas se alinha por ele, não pela janela,
      // que tem sobra em volta e o espaço do personagem em cima)
      var pr = document.getElementById('pill').getBoundingClientRect();
      window.api.cmdResize({ height: wrap.offsetHeight + 28 + 2 * fx, width: 580 + 2 * fx, fx: fx,
        pill: { x: Math.round(pr.left), y: Math.round(pr.top), w: Math.round(pr.width), h: Math.round(pr.height) } });
    }
  }

  /* ===== Enfeites de fora (shared/fora.js): bolhas, folhas, cristais… em volta da barra, sem serem cortados ===== */
  var foraEl = document.getElementById('fora'), foraT = document.getElementById('foraT');   // frente e fundo
  function foraFx() {
    var h = document.documentElement;
    return (window.duduFora && h.classList.contains('fx') && !h.classList.contains('mini')) ? window.duduFora.FX : 0;
  }
  function posFora() {
    var p = document.getElementById('pill');
    if (!foraEl || !p || !window.duduFora) return;
    var F = window.duduFora.FX;
    [foraEl, foraT].forEach(function (el) {
      if (!el) return;
      el.style.left = (p.offsetLeft - F) + 'px';
      el.style.top = (p.offsetTop - F) + 'px';
      el.style.width = (p.offsetWidth + 2 * F) + 'px';
      el.style.height = (p.offsetHeight + 2 * F) + 'px';
    });
  }
  function aplicaFora() {
    var h = document.documentElement, st = h.getAttribute('data-sty') || '';
    var tem = !!(window.duduFora && window.duduFora.tem(st));
    h.classList.toggle('fx', tem);
    if (window.duduFora && foraEl && foraEl.getAttribute('data-fora') !== (tem ? st : '')) window.duduFora.aplicar(foraEl, tem ? st : '', foraT);
  }
  try { new ResizeObserver(function () { posFora(); }).observe(document.getElementById('pill')); } catch (e) {}
  /* clique na barra: uma resposta pequena no ponto clicado (bolha, ondas, flor, estilhaços…), do jeito de cada estilo */
  try {
    document.getElementById('pill').addEventListener('pointerdown', function (e) {
      if (!foraFx() || !foraEl) return;
      var r = foraEl.getBoundingClientRect();
      window.duduFora.clique(foraEl, document.documentElement.getAttribute('data-sty'), e.clientX - r.left, e.clientY - r.top);
    });
  } catch (e) {}

  /* Partes transparentes da janela (sobra em volta, espaço acima da barra): o clique atravessa para a janela de trás.
   * Com { forward: true } o mousemove continua chegando aqui, então dá para voltar a aceitar clique sobre a barra. */
  var passa = false;
  function setPassa(v) {
    if (v === passa) return;
    passa = v;
    if (window.api && window.api.cmdPassa) window.api.cmdPassa(v);
  }
  document.addEventListener('mousemove', function (e) {
    var el = document.elementFromPoint(e.clientX, e.clientY);
    var transp = !el || el === document.documentElement || el === document.body || el === wrap || el.id === 'stage' ||
      !!(el.closest && el.closest('#fora,#foraT,#onom,#gx'));
    setPassa(transp);
  }, { passive: true });
  window.addEventListener('focus', function () { setPassa(false); });
  document.addEventListener('mouseleave', function () { setPassa(false); });

  var scT = 0;
  function rolar(el, len) {
    cancelAnimationFrame(scT);
    el.scrollTop = 0;
    if (el.scrollHeight <= el.clientHeight + 2) return;
    var max = el.scrollHeight - el.clientHeight;
    var dur = Math.max(2500, len * 55);
    var t0 = null;
    var stop = false;
    function st() { stop = true; }
    el.addEventListener('wheel', st, { once: true });
    el.addEventListener('mouseenter', st, { once: true });
    function f(ts) {
      if (stop) return;
      if (t0 == null) t0 = ts + 1300;
      if (ts < t0) { scT = requestAnimationFrame(f); return; }
      var p = Math.min(1, (ts - t0) / dur);
      el.scrollTop = max * p;
      if (p < 1) scT = requestAnimationFrame(f);
    }
    scT = requestAnimationFrame(f);
  }

  // Auto-ocultar: ~5,5s de inatividade (cancela ao digitar, clicar na barra ou enquanto o TTS toca)
  var AUTOHIDE_MS = 5500;
  var autoHideT = null;
  var ttsBusy = false, falandoTexto = '';
  function cancelarAutoOcultar() { clearTimeout(autoHideT); autoHideT = null; }
  function armarAutoOcultar() {
    cancelarAutoOcultar();
    autoHideT = setTimeout(function() {
      autoHideT = null;
      if (isPinned || ttsBusy || busy || (q && q.value)) return;
      /* com resultados na lista (arquivos achados etc.) ou o mouse em cima, não some: dava 5,5 s depois da fala e a
       * lista sumia antes de dar para olhar (Otaene, 27/12). Some no Esc, no atalho ou clicando fora. */
      if (_mouseNaBarra || (typeof items !== 'undefined' && items && items.length && sg && sg.children.length)) return;
      if (wrap && !wrap.classList.contains('hidden')) wrap.classList.add('hidden');
    }, AUTOHIDE_MS);
  }
  var _mouseNaBarra = false;
  // Avisa o main que o Du-Du está falando: enquanto true, a barra não some no blur
  var _talkEnviado = false;
  function talk(on) {
    on = !!on;
    if (on === _talkEnviado) return;
    _talkEnviado = on;
    try { if (window.api && window.api.cmdTalk) window.api.cmdTalk(on); } catch (e) {}
  }
  function ttsFim(id) {
    ttsBusy = false; armarAutoOcultar();
    if (id === undefined || id === sayId) talk(false);   // fala antiga que termina não destrava a nova
  }

  var bubbleT = null;
  var busy = false;
  var sayId = 0;
  // Esconde o balão só depois que a fala terminou (onended) ou 4s sem áudio
  function esconderBalaoEm(ms, id) {
    clearTimeout(bubbleT);
    bubbleT = setTimeout(function() {
      if (id !== sayId) return;
      bubble.className = 'hidden';
      bubble.textContent = '';
      talk(false);
      fit();
    }, ms);
  }
  function say(t, err, mudo) {
    clearTimeout(bubbleT);
    var myId = ++sayId;
    talk(false);   // fala nova começa do zero; só volta a true se houver áudio (abaixo)
    if (chars) {
      m.className = '';
      m.textContent = '';
      if (!t) {
        bubble.className = 'hidden';
        bubble.textContent = '';
      } else {
        bubble.textContent = '';
        var bt = document.createElement('div');
        bt.className = 'bt';
        bt.textContent = t;
        bubble.appendChild(bt);
        bubble.className = err ? 'err pop' : 'pop';
        fit();
        rolar(bt, t.length);
      }
    } else {
      m.textContent = t || '';
      m.className = t ? (err ? 'on err' : 'on') : '';
      if (t) {
        fit();
        rolar(m, t.length);
      }
    }
    
    // ✓ TTS: sempre toca a fala quando há texto (independente de sfxEnabled)
    if (t && mudo) {
      // sem TTS (ex.: "..."): o balão fica até a próxima fala
    } else if (t && window.api && window.api.vozFalar) {
      /* Voz pela fila única do main (tts/fila-fala.js): uma fala por vez, a resposta corta comentário de jogo.
       * O áudio toca no player único abaixo ('tts:play'); a promessa resolve quando a fala terminou. */
      var msg = String(t).trim();
      if (msg) {
        ttsBusy = true; falandoTexto = msg;
        cancelarAutoOcultar();
        talk(true);
        window.api.vozFalar(msg, { prioridade: 'resposta' }).then(function(r) {
          ttsFim(myId);
          if (chars) esconderBalaoEm(r && r.falou ? 1500 : 4000, myId);
        }).catch(function() { ttsFim(myId); if (chars) esconderBalaoEm(4000, myId); });
      }
    } else if (t && chars) {
      esconderBalaoEm(4000, myId);
    }
    
    fit();
  }

  function setChars(p) {
    chars = p && p.imgs && p.imgs.idle ? p : null;
    stage.classList.toggle('hidden', !chars);
    stage.classList.toggle('cab3d', !!(chars && chars.nome === 'dudu3d'));   // cabeça do Du-Du 3D: um pouco mais afastada da barra
    if (chars) {
      document.documentElement.style.setProperty('--cw', (+p.width || 120) + 'px');
      if (document.getElementById('peek')) {
        document.getElementById('peek').style.transform = 'translateX(' + (+p.dx || 0) + 'px)';
      }
      // Pré-carrega todas as imagens do personagem
      Object.keys(chars.imgs).forEach(function(k) {
        var i = new Image();
        i.src = chars.imgs[k];
      });
      pose('idle');
      // ✓ REMOVIDO: sprite não fica mais dentro do #orb (apenas em #ch)
    } else {
      bubble.className = 'hidden';
    }
    fit();
  }

  if (window.api && window.api.onCmdChar) {
    window.api.onCmdChar(setChars);
  }

  if (ch) {
    ch.addEventListener('load', fit);
  }

  // ===== FIM DO SISTEMA DE PERSONAGENS =====

  var SFXDUR = { forte: 4.5, fraco: 4.5, longo: 2.5 };
  var SFXMAP = { cyber: 'cyber', cmin: 'cyber', capri: 'cyber', gameboy: 'gameboy', vhs: 'vhs' };
  var sfxPool = {};

  function gvFator() {
    var st = document.documentElement.getAttribute('data-sty');
    var v = GV[st];
    return (v == null ? (st === 'cmin' ? 15 : 100) : +v) / 100;
  }

   /**
    * Resolve sound file URL from main process (works in both dev and packaged modes).
    * Uses window.api.getSoundBarraUrl or window.api.getSoundUrl depending on folder.
    * @param {string} filename - e.g. 'glitch-cyber-fraco.mp3'
    * @param {string} folder - 'barra' for sons-barra, 'sons' for sons (default: 'barra')
    * @returns {Promise<string>} Data URL (data:audio/...;base64) pronta para o <audio>
    */
   async function resolveSoundUrl(filename, folder) {
     folder = folder || 'barra';
     var cache = folder === 'barra' ? _soundBarraUrls : _soundUrls;
     if (cache[filename]) return cache[filename];
     try {
       var url = folder === 'barra'
         ? await window.api.getSoundBarraUrl(filename)
         : await window.api.getSoundUrl(filename, folder);   // repassa a pasta (antes ia sempre o padrão)
       cache[filename] = url;
       return url;
     } catch (err) {
       console.error('[renderer] Failed to resolve sound URL for ' + filename + ':', err.message);
       return null;
     }
   }


  function sfx(tipo) {
    if (!sfxEnabled) return false;
    var k = SFXMAP[document.documentElement.getAttribute('data-sty')];
    if (!k) return false;
    var filename = 'glitch-' + k + '-' + tipo + '.mp3'; var u = _soundBarraUrls[filename]; if (!u) return false;
    try {
      var a = sfxPool[u];
      if (!a) {
        a = new Audio(u);
        a.preload = 'auto';
        sfxPool[u] = a;
      }
      var c = a.cloneNode();
      c.volume = Math.min(1, (tipo === 'longo' ? 0.22 : tipo === 'fraco' ? 0.1 : 0.16) * gvFator());
      try {
        c.preservesPitch = true;
        c.playbackRate = 1 / Math.max(1, SFXDUR[tipo] || 1);
      } catch (e) {}
      var p = c.play();
      if (p && p.catch) {
        p.catch(function() { if (k === 'cyber') glitchSom(tipo === 'fraco'); });
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function isCyber() {
    var s = document.documentElement.getAttribute('data-sty');
    return s === 'cyber' || s === 'cmin';
  }

  // original: arquivo de som do estilo; se não houver, sintetiza o glitch só nos estilos Cyber
  function somGlitch(fraco) {
    if (!sfxEnabled) return;
    if (!sfx(fraco ? 'fraco' : 'forte') && isCyber()) {
      glitchSom(fraco);
    }
  }

  // som de abertura da barra (som-abrir.mp3) + efeito de "burst" visual/sonoro
  var aud = null;
  var gbT = null, jbT = null, abT = null;
  
  // ✓ Inicializa o áudio de abertura via resolução dinâmica (dev/packaged)
  (async function initAbrirSound() {
    try {
      var url = await resolveSoundUrl('som-abrir.mp3', 'sons-barra');
      if (url) {
        aud = new Audio(url);
        aud.volume = 0.6;
        aud.preload = 'auto';
      }
    } catch (e) {
      console.warn('[renderer] Failed to load som-abrir.mp3:', e.message);
    }
  })();
  
  function burst() {
    var H = document.documentElement;
    if (H.getAttribute('data-sty') === 'jojo') {
      H.classList.remove('jb'); void H.offsetWidth; H.classList.add('jb');
      clearTimeout(jbT); jbT = setTimeout(function() { H.classList.remove('jb'); }, 1500);
      return;
    }
    if (!isCyber()) {
      H.classList.remove('ab'); void H.offsetWidth; H.classList.add('ab');
      clearTimeout(abT); abT = setTimeout(function() { H.classList.remove('ab'); }, 1000);
      sfx('longo');
      return;
    }
    H.classList.remove('gb'); void H.offsetWidth; H.classList.add('gb');
    clearTimeout(gbT); gbT = setTimeout(function() { H.classList.remove('gb'); }, 650);
    if (!sfx('longo')) glitchSom();
  }
  function abrirSom() {
    try {
      if (aud && sfxEnabled) {
        aud.currentTime = 0;
        var p = aud.play();
        if (p && p.catch) p.catch(function() {});
      }
    } catch (e) {}
    burst();
  }

  // glitch sonoro junto com o glitch visual da barra (Cyber, Cyber Mínimo, Capri, Game Boy, VHS)
  (function() {
    var pl = document.getElementById('pill'), last = -1, lastN = '', lastT = 0;
    var PT = { capG: [[.39, 0], [.62, 1], [.89, 0]], cminG: [[.89, 0], [.95, 1]], cybG: [[.86, 0], [.93, 1]], gbG: [[.70, 0], [.88, 1]], vhsG: [[.61, 0], [.88, 1]] };
    setInterval(function() {
      if (document.hidden || !pl) return;
      var st = document.documentElement.getAttribute('data-sty');
      if (!SFXMAP[st]) { last = -1; return; }
      var an = null;
      try {
        var ga = pl.getAnimations();
        for (var i = 0; i < ga.length; i++) if (PT[ga[i].animationName]) { an = ga[i]; break; }
      } catch (e) { return; }
      if (!an || an.currentTime == null) { last = -1; return; }
      var ps = PT[an.animationName], dur = +an.effect.getTiming().duration;
      if (!dur) return;
      var f = (an.currentTime % dur) / dur;
      if (last >= 0 && lastN === an.animationName) {
        for (var k = 0; k < ps.length; k++) {
          var pt = ps[k][0], cruzou = f >= last ? (last < pt && f >= pt) : (pt > last || pt <= f);
          if (cruzou && Date.now() - lastT > 500) { lastT = Date.now(); somGlitch(!!ps[k][1]); }
        }
      }
      last = f; lastN = an.animationName;
    }, 40);
  })();

  function glitchSom(fraco) {
    try {
      var AC2 = window.AudioContext || window.webkitAudioContext;
      if (!AC2) return;
      gctx = gctx || new AC2();
      var c = gctx;
      if (c.state === 'suspended') c.resume();
      
      var t = c.currentTime + 0.03;
      var out = c.createGain();
      out.gain.value = 0.03 * gvFator();
      out.connect(c.destination);
      
      for (var i = 0; i < (fraco ? 2 : 4); i++) {
        var o = c.createOscillator();
        var eg = c.createGain();
        var s2 = t + i * 0.045 + Math.random() * 0.02;
        var d = 0.022 + Math.random() * 0.03;
        
        o.type = i % 2 ? 'square' : 'sawtooth';
        o.frequency.setValueAtTime(300 + Math.random() * 2200, s2);
        o.frequency.exponentialRampToValueAtTime(100 + Math.random() * 3000, s2 + d);
        
        eg.gain.setValueAtTime(0, s2);
        eg.gain.linearRampToValueAtTime(1, s2 + 0.003);
        eg.gain.linearRampToValueAtTime(0, s2 + d);
        
        o.connect(eg);
        eg.connect(out);
        o.start(s2);
        o.stop(s2 + d + 0.01);
      }
      
      if (fraco) return;
      
      var n = c.createBuffer(1, Math.floor(c.sampleRate * 0.12), c.sampleRate);
      var aa = n.getChannelData(0);
      var step = Math.floor(c.sampleRate * 0.012);
      for (var j = 0; j < aa.length; j++) {
        aa[j] = (Math.random() * 2 - 1) * ((Math.floor(j / step) % 2) ? 1 : 0.15);
      }
      
      var src = c.createBufferSource();
      var ng = c.createGain();
      src.buffer = n;
      ng.gain.setValueAtTime(0.45, t);
      ng.gain.linearRampToValueAtTime(0, t + 0.12);
      src.connect(ng);
      ng.connect(out);
      src.start(t);
    } catch (e) {}
  }

  if (window.api && window.api.cmdSfxConfig) {
    window.api.cmdSfxConfig().then(function(cfg) {
      // o IPC devolve config.sounds = { enabled } (ou { sounds: { enabled } }); só desliga se for explicitamente false
      if (cfg && cfg.ok === true && cfg.data) cfg = cfg.data;   // desembrulha { ok, data }
      var sn = cfg && (cfg.sounds || cfg);
      sfxEnabled = !(sn && sn.enabled === false);
    }).catch(function() {
      sfxEnabled = true;
    });
  } else {
    sfxEnabled = true;
  }

  // ===== DROPDOWN DE HISTÓRICO RECENTE (最近) E SUGESTÕES (デモ) — igual ao comando.html original =====
  var sg = document.getElementById('sg');
  if (sg) sg.addEventListener('scroll', marcaMaisEmbaixo, { passive: true });
  var items = [];
  var sel = -1;
  var seq = 0;
  var hist = [];
  var ja = false;
  var themeSet = false;
  // etiquetas em japonês (opcional, ligado em Aparência → "Textos da barra em japonês")
  var JA = {"recente":"最近","mangá":"漫画","lembrete":"リマインダー","jogo":"ゲーム","programa":"アプリ","site":"サイト","modo":"モード","som":"音","demo":"デモ","tocando":"再生中","parar":"停止","volume":"音量","papel de parede":"壁紙","sistema":"システム","pasta":"フォルダ","arquivo":"ファイル","conteúdo":"内容","favorito":"お気に入り","agora":"今","exemplo":"例","conta":"計算","aparência":"外観"};

  /* ícones das ações de arquivo (traço simples, cor do tema) */
  var _svg = function(p) { return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
  var ICONES_ARQ = [
    ['pasta', 'Mostrar na pasta', _svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>')],
    ['copiar', 'Copiar caminho', _svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>')],
    ['previa', 'Ver maior', _svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>')],
    ['mais', 'Mais opções', _svg('<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>')]
  ];

  /* "acha X", "cadê X"… → X (ou null). "procura/busca X" só quando X parece arquivo (senão é a internet). */
  function pedidoArquivo(qq) {
    var ma = /^(?:me )?(?:acha|ache|achar|encontra|encontre|localiza|localize|cad[eê]|onde (?:t[aá]|est[aá]|fica|deixei|salvei)|abr(?:e|ir|a) (?:o |a )?arquivo|procura|procure|busca|busque)\s+(?:(?:o|a|os|as|meu|minha|meus|minhas)\s+)?(.{2,})$/i.exec(String(qq || '').trim());
    if (ma && /^(?:me )?(?:procur|busc)/i.test(qq) && !/\.[a-z0-9]{2,5}(\s|$)|\b(arquivo|pasta|v[ií]deo|psd|pdf|planilha|clip|zip|rar|mp3|mp4|documento|programa)/i.test(ma[1])) ma = null;
    return ma;
  }
  var _textoLista = '', _animarChegada = false, _filtro = 'tudo', _todos = null;

  /* ---- carregando: barrinha correndo embaixo do campo + linhas fantasma (skeleton) ---- */
  var _cargaEl = null;
  function carregando(on) {
    var pill = document.getElementById('pill');
    if (!pill) return;
    if (on && !_cargaEl) {
      _cargaEl = document.createElement('div'); _cargaEl.className = 'carga'; _cargaEl.setAttribute('role', 'progressbar'); _cargaEl.setAttribute('aria-label', 'Procurando');
      _cargaEl.appendChild(document.createElement('i'));
      var row = pill.querySelector('.row');
      if (row && row.parentNode) row.parentNode.insertBefore(_cargaEl, row.nextSibling);
    }
    pill.classList.toggle('carregando', !!on);
  }
  function mostraEsqueleto() {
    if (!sg) return;
    if (items.some(function(x) { return x.caminho; })) { sg.classList.add('esperando'); return; }   // já tem lista: só apaga
    items = []; _linhas = []; sel = -1;
    sg.textContent = '';
    for (var i = 0; i < 3; i++) {
      var d = document.createElement('div'); d.className = 'esq'; d.style.animationDelay = (i * 90) + 'ms';
      d.innerHTML = '<i class="q"></i><span><i class="l1"></i><i class="l2"></i></span>';   // fixo, sem texto de fora
      sg.appendChild(d);
    }
    sg.classList.add('on', 'arqs');
    fit();
  }

  /* ---- "não achei" com saídas (tirar a data, qualquer tipo, Galeria, internet) ---- */
  function itensVazio(v) {
    var l = (v.sugestoes || []).map(function(s) { return { label: s.label, fill: s.fill, tag: s.tag || 'tentar' }; });
    l.vazio = v.texto || '';
    l.vazioDica = v.dica || '';
    return l;
  }
  /* ---- "ver mais": busca de novo pedindo mais resultados ---- */
  function itemVerMais(texto) { return { label: 'Ver mais resultados', fill: '', tag: '', verMais: true, textoBusca: texto }; }
  function carregarMais(it) {
    if (!window.api || !window.api.arquivosBuscar) return;
    carregando(true);
    window.api.arquivosBuscar(it.textoBusca || _textoLista, { lim: 40 }).then(function(r) {
      carregando(false);
      if (!r || !r.itens) return;
      var ja = {};
      items.forEach(function(x) { if (x.caminho && !x.nivel) ja[x.caminho.toLowerCase()] = 1; });
      var velhos = (_todos || items).filter(function(x) { return !x.verMais; });
      var novos = itensArquivo(r.itens.filter(function(x) { return !ja[String(x.caminho).toLowerCase()]; }), true);
      novos.forEach(function(x) { x.novo = true; });
      _todos = null;
      render(velhos.concat(novos), true);
    }).catch(function() { carregando(false); });
  }

  /* ---- botões de tipo em cima da lista ([Tudo] [Pastas] [Imagens] …), com a pílula que desliza ---- */
  var TIPOS_FILTRO = [
    ['tudo', 'Tudo', null],
    ['pastas', 'Pastas', null],
    ['imagens', 'Imagens', /\.(png|jpe?g|gif|webp|bmp|jfif|heic|avif|tiff?)$/i],
    ['desenhos', 'Desenhos', /\.(psd|psb|clip|csp|kra|pur|sai2?|xcf|procreate)$/i],
    ['videos', 'Vídeos', /\.(mp4|mkv|mov|avi|webm|wmv|flv|m4v)$/i],
    ['docs', 'Documentos', /\.(pdf|docx?|odt|rtf|txt|md|xlsx?|csv|ods|pptx?|odp)$/i]
  ];
  function _tipoDe(x) {
    if (x.ehPasta) return 'pastas';
    for (var i = 2; i < TIPOS_FILTRO.length; i++) if (TIPOS_FILTRO[i][2].test(x.nome || x.caminho || '')) return TIPOS_FILTRO[i][0];
    return 'outros';
  }
  function chipsDe(lista) {
    var top = lista.filter(function(x) { return x.caminho && !x.nivel && !x.semAbrir; });
    if (top.length < 4) return null;
    var cont = {}; top.forEach(function(x) { var t = _tipoDe(x); cont[t] = (cont[t] || 0) + 1; });
    var usados = TIPOS_FILTRO.filter(function(t) { return t[0] === 'tudo' || cont[t[0]]; });
    if (usados.length < 3) return null;   // um tipo só: botões não ajudam
    var bar = document.createElement('div'); bar.className = 'chips'; bar.setAttribute('role', 'tablist');
    var ind = document.createElement('span'); ind.className = 'ind'; bar.appendChild(ind);
    usados.forEach(function(t) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.setAttribute('role', 'tab');
      b.dataset.t = t[0];
      b.textContent = t[1] + (t[0] === 'tudo' ? '' : ' ' + cont[t[0]]);
      if (t[0] === _filtro) { b.classList.add('on'); b.setAttribute('aria-selected', 'true'); }
      b.addEventListener('mousedown', function(e) { e.preventDefault(); aplicaFiltro(t[0]); });
      bar.appendChild(b);
    });
    return bar;
  }
  /* a cor do texto de uma linha marcada muda de tema para tema (fundo claro, escuro…): o botão escolhido usa a mesma */
  var _corSel = {};
  function _corDoMarcado() {
    var st = document.documentElement.getAttribute('data-sty') || '';
    if (_corSel[st]) return _corSel[st];
    var pr = document.createElement('div'); pr.className = 'it sel'; pr.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
    pr.textContent = 'x';
    sg.appendChild(pr);
    var c = getComputedStyle(pr).color;
    pr.remove();
    return (_corSel[st] = c);
  }
  /* cores dos ícones: o destaque do visual (fundo da linha marcada) e a cor que contrasta com ele. Alguns visuais usam
   * degradê no destaque (sem cor de fundo): aí vale a cor do texto marcado ou um azul neutro. */
  var _icFeito = {};
  function _coresIcones() {
    var st = document.documentElement.getAttribute('data-sty') || '';
    if (_icFeito[st] || !sg) return;
    var pr = document.createElement('div'); pr.className = 'it sel'; pr.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
    pr.textContent = 'x';
    sg.appendChild(pr);
    var cs = getComputedStyle(pr), fundo = cs.backgroundColor, texto = cs.color;
    pr.remove();
    var m = /rgba?\(([^)]+)\)/.exec(fundo || ''), partes = m ? m[1].split(',').map(function(x) { return parseFloat(x); }) : null;
    var vazio = !partes || (partes.length > 3 && partes[3] < 0.35);
    var r = document.documentElement.style;
    r.setProperty('--ic-acc', vazio ? 'color-mix(in srgb, ' + texto + ' 55%, #6aa0e8)' : fundo);
    r.setProperty('--ic-contra', texto);
    _icFeito = {}; _icFeito[st] = 1;
  }
  function _moveInd(bar, animar) {
    var on = bar && bar.querySelector('.chip.on'), ind = bar && bar.querySelector('.ind');
    if (!on || !ind) return;
    on.style.color = _corDoMarcado();
    if (!animar) ind.style.transition = 'none';
    ind.style.width = on.offsetWidth + 'px';
    ind.style.transform = 'translateX(' + on.offsetLeft + 'px)';
    if (!animar) { void ind.offsetWidth; ind.style.transition = ''; }
  }
  function aplicaFiltro(t) {
    var base = _todos || items;
    var indAntes = sg && sg.querySelector('.chips .ind'), xAntes = indAntes ? indAntes.style.transform : '', wAntes = indAntes ? indAntes.style.width : '';
    _todos = base;
    _filtro = t;
    var vis = t === 'tudo' ? base : base.filter(function(x) { var raiz = x; while (raiz.pai) raiz = raiz.pai; return !x.caminho || x.verMais || _tipoDe(raiz) === t; });
    vis.vazio = base.vazio;
    sel = -1;
    render(vis, false, true);
    /* a pílula sai de onde estava e desliza até o botão novo */
    var ind = sg && sg.querySelector('.chips .ind');
    if (ind && xAntes) { ind.style.transition = 'none'; ind.style.transform = xAntes; ind.style.width = wAntes; void ind.offsetWidth; ind.style.transition = ''; }
    _moveInd(sg && sg.querySelector('.chips'), true);
  }

  var _miniCache = new Map();
  var _linhas = [];             // elemento de cada item (os títulos de grupo ficam de fora da contagem)
  var _digitandoArq = false, _alturaT = null;
  var GRUPO_NOME = { programas: 'Programas', pelapasta: 'Dentro dessas pastas', pastas: 'Pastas', arquivos: 'Arquivos', galeria: 'Galeria', conteudo: 'Pelo conteúdo' };

  /* palavras digitadas (sem o "acha", sem acento) para destacar no nome */
  var _VAZIAS_HL = /^(me|acha|ache|achar|procura|procure|procurar|busca|busque|buscar|encontra|encontre|localiza|localize|cade|onde|ta|esta|fica|o|a|os|as|um|uma|de|do|da|dos|das|no|na|meu|minha|meus|minhas|que|e|pra|para|com|aquele|aquela|arquivo|arquivos|pasta)$/;
  function _dobra(c) { return c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function palavrasDaBusca() {
    var t = _dobra((q && q.value.trim()) || _textoLista || '');
    return t.split(/[^a-z0-9]+/).filter(function(w) { return w.length >= 2 && !_VAZIAS_HL.test(w); });
  }
  /* escreve o texto no elemento com <mark> onde bate (sem innerHTML com texto de fora) */
  function escreveMarcado(el, texto, pal) {
    el.textContent = '';
    if (!pal.length) { el.textContent = texto; return; }
    var dob = '', mapa = [];
    for (var i = 0; i < texto.length; i++) { var f = _dobra(texto[i]); for (var k = 0; k < f.length; k++) { dob += f[k]; mapa.push(i); } }
    var marca = new Array(texto.length).fill(false);
    pal.forEach(function(w) { var p = dob.indexOf(w); while (p !== -1) { for (var j = p; j < p + w.length; j++) marca[mapa[j]] = true; p = dob.indexOf(w, p + w.length); } });
    var buf = '', em = false;
    var solta = function() { if (!buf) return; if (em) { var m = document.createElement('mark'); m.textContent = buf; el.appendChild(m); } else el.appendChild(document.createTextNode(buf)); buf = ''; };
    for (var x = 0; x < texto.length; x++) { if (marca[x] !== em) { solta(); em = marca[x]; } buf += texto[x]; }
    solta();
  }
  /* caminho comprido: corta no MEIO (o fim — a pasta de verdade — é o que importa) */
  function meioCorta(s, max) {
    s = String(s || ''); max = max || 64;
    if (s.length <= max) return s;
    var sep = s.indexOf('\\') >= 0 ? '\\' : '/', partes = s.split(sep);
    var ini = partes[0], fim = [];
    for (var i = partes.length - 1; i > 0; i--) { var c = [partes[i]].concat(fim).join(sep); if (ini.length + c.length + 3 > max && fim.length) break; fim.unshift(partes[i]); }
    var r = ini + sep + '…' + sep + fim.join(sep);
    return r.length < s.length ? r : s.slice(0, max - 1) + '…';
  }
  function _grupoDe(x) { return x.ehPrograma ? 'programas' : x.pelaPasta ? 'pelapasta' : x.trecho ? 'conteudo' : x.galeria ? 'galeria' : x.ehPasta ? 'pastas' : 'arquivos'; }

  function render(list, manter, doFiltro) {
    var selIt = manter ? items[sel] : null, rolagem = manter && sg ? sg.scrollTop : 0;
    if (!doFiltro && !manter) { _todos = null; _filtro = 'tudo'; }   // lista nova: volta para "Tudo"
    items = list || [];
    sel = selIt ? items.indexOf(selIt) : -1;
    if (!sg) return;
    /* (segurar a altura enquanto digita deixava um buraco branco grande quando vinham poucos resultados: tirado) */
    sg.style.minHeight = '';
    _digitandoArq = false;
    sg.textContent = '';
    _linhas = [];
    var pal = palavrasDaBusca();
    var animar = _animarChegada; _animarChegada = false;
    /* não achei: um recado com a lupa, e embaixo as saídas */
    if (list && list.vazio !== undefined && list.vazio !== '') {
      var vz = document.createElement('div'); vz.className = 'vazio';
      vz.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/><path d="M8.5 11h5"/></svg>';
      var vt = document.createElement('div');
      var v1 = document.createElement('b'); v1.textContent = 'Nada com “' + list.vazio + '”';
      var v2 = document.createElement('small'); v2.textContent = list.vazioDica || 'Tenta assim:';
      vt.appendChild(v1); vt.appendChild(v2); vz.appendChild(vt);
      sg.appendChild(vz);
    }
    if (items.some(function(x) { return x.caminho; })) _coresIcones();
    var chips = chipsDe(_todos || items);
    if (chips) sg.appendChild(chips);
    /* títulos de grupo só quando há mistura (pastas + arquivos + …) e a lista é de arquivos */
    var gruposVistos = {};
    items.forEach(function(x) { if (x.caminho && !x.nivel) gruposVistos[_grupoDe(x)] = 1; });
    var comTitulos = Object.keys(gruposVistos).length >= 2 && items.filter(function(x) { return x.caminho && !x.nivel; }).length >= 4;
    var grupoAtual = null;
    /* árvore: quem é o último filho da sua pasta (a linha-guia termina nele, em "└") */
    var ultimo = new Map();
    items.forEach(function(x, i) {
      if (!x.nivel) return;
      var ult = true;
      for (var j = i + 1; j < items.length; j++) { var y = items[j]; if ((y.nivel || 0) < x.nivel) break; if ((y.nivel || 0) === x.nivel) { ult = y.pai !== x.pai; break; } }
      ultimo.set(x, ult);
    });
    items.forEach(function(it) {
      if (comTitulos && it.caminho && !it.nivel && _grupoDe(it) !== grupoAtual) {
        grupoAtual = _grupoDe(it);
        var h = document.createElement('div');
        h.className = 'grp'; h.setAttribute('role', 'presentation');
        h.textContent = GRUPO_NOME[grupoAtual];
        sg.appendChild(h);
      }
      var d = document.createElement('div');
      d.className = 'it';
      d.setAttribute('role', 'option');
      var a = document.createElement('span');
      a.textContent = it.label;
      /* arquivo achado: miniatura do Explorer (foto, vídeo, pdf…) ou o ícone do tipo, carregada depois + 2ª linha */
      if (it.caminho) {
        a.textContent = '';
        a.className = 'arqtx';
        var mi = document.createElement('img');
        mi.className = 'mini'; mi.alt = ''; mi.draggable = false;
        var dv = document.createElement('span'); dv.className = 'linhas';
        var l1 = document.createElement('b'); escreveMarcado(l1, it.label, it.semAbrir ? [] : pal);
        var l2 = document.createElement('small'); l2.textContent = it.subCaminho ? meioCorta(it.sub, 70) : (it.sub || '');
        dv.appendChild(l1); if (it.sub) dv.appendChild(l2);
        a.appendChild(mi); a.appendChild(dv);
        /* miniatura guardada aqui também: ao digitar, a linha que já estava volta com a imagem na hora (sem piscar cinza) */
        var mk = it.caminho.toLowerCase();
        mi.addEventListener('load', function() { mi.classList.add('ok'); });
        /* sem miniatura de verdade (pasta, documento, zip…): o ícone desenhado no estilo do visual */
        var poeIcone = function() { if (!window.duduIcones || !mi.parentNode) { mi.style.visibility = 'hidden'; return; } var ic = window.duduIcones.elemento(it, it.nivel ? 30 : 40); ic.classList.add('mini'); mi.parentNode.replaceChild(ic, mi); };
        if (it.semAbrir) poeIcone();
        else if (_miniCache.has(mk)) { var u0 = _miniCache.get(mk); mi.classList.add('ok'); if (u0) mi.src = u0; else poeIcone(); }
        else if (it.ehPasta) { _miniCache.set(mk, ''); poeIcone(); }   // pasta: sempre o ícone (nem pergunta ao Windows)
        else if (window.api && window.api.arquivosMiniatura) window.api.arquivosMiniatura(it.caminho).then(function(u) { _miniCache.set(mk, u || ''); if (_miniCache.size > 600) _miniCache.delete(_miniCache.keys().next().value); if (u) mi.src = u; else poeIcone(); }).catch(function() { poeIcone(); });
      }
      var b = document.createElement('span');
      b.className = 'tg';
      b.textContent = (ja && JA[it.tag]) || it.tag || '';
      if (it.ehPasta && it.caminho && !it.semAbrir) {
        var chev = document.createElement('span'); chev.className = 'chev'; chev.textContent = '›'; chev.setAttribute('aria-hidden', 'true');
        chev.style.left = it.nivel ? (_xGuia(it.nivel) + 5) + 'px' : '4px';
        if (it.nivel) chev.classList.add('chev-f');
        chev.title = it.aberta ? 'Fechar a pasta' : 'Abrir aqui';
        /* clicar na setinha abre/fecha a pasta aqui na lista (clicar no resto da linha continua abrindo no Explorer) */
        chev.addEventListener('mousedown', function(e) {
          e.preventDefault(); e.stopPropagation();
          if (e.button !== 0) return;
          clearTimeout(_abreT);
          if (it.aberta) { recolher(it); it.fechadaAgora = true; render(items, true); }
          else expandir(it);
        });
        d.appendChild(chev);   // na margem da esquerda: fica visível também com o mouse em cima (a etiqueta some)
        if (it.aberta) d.classList.add('aberta');
      }
      if (it.nivel) {
        d.style.paddingLeft = (26 + it.nivel * RECUO) + 'px'; d.classList.add('filho');
        /* linhas-guia (bracket): uma por nível de cima que ainda continua, e a do próprio nível em ├ ou └ */
        var tr = document.createElement('span'); tr.className = 'trilhos'; tr.setAttribute('aria-hidden', 'true');
        var cadeia = []; for (var p = it; p && p.nivel; p = p.pai) cadeia.unshift(p);   // [nível 1 … nível n]
        cadeia.forEach(function(no, k) {
          var nv = k + 1, ult = ultimo.get(no), proprio = no === it;
          if (!proprio && ult) return;   // a pasta de cima já acabou: sem linha neste nível
          var v = document.createElement('i'); v.className = 'tv' + (proprio && ult ? ' meia' : '');
          v.style.left = _xGuia(nv) + 'px';
          tr.appendChild(v);
          if (proprio) { var h = document.createElement('i'); h.className = 'th'; h.style.left = _xGuia(nv) + 'px'; h.style.width = (it.ehPasta && !it.semAbrir ? 6 : 12) + 'px'; tr.appendChild(h); }
        });
        d.appendChild(tr);
      }
      if (it.novo) { d.classList.add('entra'); it.novo = false; }
      else if (animar && _linhas.length < 10) { d.classList.add('chega'); d.style.animationDelay = (_linhas.length * 22) + 'ms'; }
      if (it.verMais) d.classList.add('mais');
      /* pasta: parar o mouse em cima abre o que tem dentro, ali mesmo (e assim por diante) */
      if (it.ehPasta && it.caminho && !it.semAbrir) {
        /* a setinha gira durante a espera: dá para ver que a pasta vai abrir (e tirar o mouse antes, se não quiser) */
        d.addEventListener('mouseenter', function() { clearTimeout(_abreT); if (it.aberta || it.fechadaAgora) return; d.classList.add('abrindo'); _abreT = setTimeout(function() { expandir(it); }, 550); });
        d.addEventListener('mouseleave', function() { clearTimeout(_abreT); d.classList.remove('abrindo'); it.fechadaAgora = false; });
      }
      /* qualquer linha de arquivo: entrar segura as pastas de cima abertas; sair agenda o fechamento */
      if (it.caminho) {
        d.addEventListener('mouseenter', function() { _naoFecha(it); });
        d.addEventListener('mouseleave', function() { _fechaDepois(it); });
      }
      d.appendChild(a);
      d.appendChild(b);
      /* arquivo: botõezinhos no lugar dos atalhos (aparecem ao passar o mouse e na linha marcada) */
      if (it.caminho) {
        var acts = document.createElement('span');
        acts.className = 'acts';
        ICONES_ARQ.forEach(function(ic) {
          var bt = document.createElement('button');
          bt.type = 'button'; bt.className = 'ic'; bt.title = ic[1]; bt.setAttribute('aria-label', ic[1]);
          bt.innerHTML = ic[2];   // svg fixo, daqui mesmo
          bt.addEventListener('mousedown', function(e) {
            e.preventDefault(); e.stopPropagation();
            if (e.button !== 0) return;
            var idx = items.indexOf(it);
            if (ic[0] === 'previa') { sel = idx; prevOn = !(prevOn && itemAtual() === it && pvEl); if (pvEl) pvEl.dataset.c = ''; marcar(); return; }
            if (ic[0] === 'mais') { sel = idx; marcar(); fechaAcoes(); abreAcoes(); return; }
            if (ic[0] === 'copiar') {   // o ícone vira um ✓ por um instante
              bt.classList.add('feito'); bt.innerHTML = _svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>');
              setTimeout(function() { bt.classList.remove('feito'); bt.innerHTML = ic[2]; }, 1200);
            }
            abreArquivo(it, ic[0]);
          });
          acts.appendChild(bt);
        });
        d.appendChild(acts);
      }
      // clique: preenche e executa (mousedown evita o blur do input); arquivo: abre, botão direito mostra na pasta
      d.addEventListener('mousedown', function(e) {
        e.preventDefault();   // não tira o cursor do campo de texto
        if (it.caminho && e.button === 2) { abreArquivo(it, 'pasta'); return; }
        if (it.caminho && !it.verMais && e.button === 0) { _segura(it, e, d); return; }   // arquivo: clicar abre, segurar e mexer arrasta
        executarItem(it);
      });
      if (it.caminho) { d.classList.add('arq'); d.addEventListener('contextmenu', function(e) { e.preventDefault(); }); }
      sg.appendChild(d);
      _linhas.push(d);
    });
    sg.classList.toggle('on', !!items.length);
    sg.classList.toggle('arqs', items.some(function(x) { return x.caminho; }));   // lista de arquivos: mais alta (miniaturas maiores)
    sg.classList.remove('esperando');
    if (chips) _moveInd(chips, false);
    rodape();
    fechaAcoes();
    if (manter) { sg.scrollTop = rolagem; marcar(); } else prevAtualiza();
    fit();
  }

  /* ---- arrastar da lista para o Discord, o Clip Studio, uma pasta… ----
   * O mousedown da linha usa preventDefault (o cursor fica no campo) e isso impede o arrastar nativo de começar.
   * Então: segurou e mexeu uns pixels → o programa principal começa o arrastar do Windows (startDrag);
   * soltou sem mexer → é um clique (abre). */
  /* mini animações: apertou → o ícone afunda; segurou → treme de leve ("dá pra arrastar"); arrastou → pula;
   * clicou pra abrir → quica */
  function _anima(d, cls) {
    if (!d) return;
    d.classList.remove('abre', 'voa', 'pousa'); void d.offsetWidth;   // reinicia se clicar de novo logo em seguida
    d.classList.add(cls);
    setTimeout(function() { d.classList.remove(cls); }, 420);
  }
  /* enquanto o arquivo está "fora" (sendo levado para outro programa) a linha fica apagadinha; quando o Windows avisa que
   * soltou (arquivos:arrasteFim), ela pousa de volta. Sem o aviso, pousa no próximo mexer do mouse na barra. */
  var _fora = null, _foraT = 0;
  function _pousa() {
    clearTimeout(_foraT); document.removeEventListener('mousemove', _pousa, true);
    var d = _fora; _fora = null;
    if (d) { d.classList.remove('fora'); _anima(d, 'pousa'); }
  }
  function _voa(d) {
    if (!d) return;
    if (_fora) _pousa();
    _fora = d; setTimeout(function() { if (_fora === d) d.classList.add('fora'); }, 300);   // depois do pulo do "voa"
    _foraT = setTimeout(_pousa, 8000);
    setTimeout(function() { if (_fora === d) document.addEventListener('mousemove', _pousa, true); }, 350);
  }
  if (window.api && window.api.onArquivosArrasteFim) window.api.onArquivosArrasteFim(_pousa);
  function _segura(it, e0, d) {
    var x0 = e0.clientX, y0 = e0.clientY, foi = false;
    if (d) d.classList.add('aperta');
    var tremeT = setTimeout(function() { if (d && !foi) d.classList.add('treme'); }, 180);
    function mexe(e) {
      if (foi || (Math.abs(e.clientX - x0) < 6 && Math.abs(e.clientY - y0) < 6)) return;
      foi = true;
      solta();
      _anima(d, 'voa');
      _voa(d);
      if (window.api && window.api.arquivosArrastar) window.api.arquivosArrastar(it.caminho);
    }
    function sobe(e) { solta(); if (!foi && e.button === 0) { _anima(d, 'abre'); setTimeout(function() { executarItem(it); }, 190); } }   // abre depois do quique (abrir limpa a lista)
    function solta() { clearTimeout(tremeT); if (d) d.classList.remove('aperta', 'treme'); document.removeEventListener('mousemove', mexe, true); document.removeEventListener('mouseup', sobe, true); }
    document.addEventListener('mousemove', mexe, true);
    document.addEventListener('mouseup', sobe, true);
  }

  /* ---- pastas que abrem dentro da lista ----
   * Abrir uma pasta fecha as outras abertas no mesmo nível (menos as de cima dela), como num menu: dá para ir descendo
   * pasta por pasta sem a lista virar uma bagunça. → abre, ← fecha (ou volta para a pasta de cima). */
  var _abreT = null;
  var RECUO = 36;   // quanto cada nível da árvore vai para o lado
  /* x da linha-guia do nível n (= centro do ícone da pasta de cima) */
  function _xGuia(n) { return n <= 1 ? 28 : 41 + (n - 1) * RECUO; }
  /* tirou o mouse da pasta (e do que tem dentro): ela fecha sozinha depois de um instante */
  function _fechaDepois(it) {
    for (var p = it.aberta ? it : it.pai; p; p = p.pai) {
      if (!p.aberta) continue;
      (function(x) { clearTimeout(x._fechaT); x._fechaT = setTimeout(function() { if (!x.aberta || items.indexOf(x) < 0) return; recolher(x); render(items, true); }, 450); })(p);
    }
  }
  function _naoFecha(it) { for (var p = it; p; p = p.pai) clearTimeout(p._fechaT); }
  function _dentroDe(y, x) { for (var p = y.pai; p; p = p.pai) if (p === x) return true; return false; }
  function recolher(x) {
    var i = items.indexOf(x);
    if (i < 0) return;
    var j = i + 1;
    while (j < items.length && _dentroDe(items[j], x)) j++;
    items.splice(i + 1, j - i - 1);
    x.aberta = false;
  }
  function expandir(it) {
    if (!it || !it.ehPasta || it.semAbrir || it.aberta || it.carregando || !window.api || !window.api.arquivosListar) return;
    it.carregando = true;
    window.api.arquivosListar(it.caminho).then(function(r) {
      it.carregando = false;
      if (items.indexOf(it) < 0 || !r || !r.ok) return;
      var n = it.nivel || 0;
      for (var k = items.length - 1; k >= 0; k--) { var x = items[k]; if (x && x !== it && x.aberta && (x.nivel || 0) >= n && !_dentroDe(it, x)) recolher(x); }
      var filhos = itensArquivo(r.itens || [], true);
      if (r.mais) filhos.push({ label: '+' + r.mais + ' — abrir a pasta', sub: '', tag: '', caminho: it.caminho, nome: it.nome, pasta: it.pasta, ehPasta: true, semAbrir: true });
      if (!filhos.length) filhos.push({ label: 'pasta vazia', sub: '', tag: '', caminho: it.caminho, nome: it.nome, pasta: it.pasta, ehPasta: true, semAbrir: true });
      filhos.forEach(function(f) {
        f.nivel = n + 1; f.pai = it; f.novo = true;
        /* dentro da pasta aberta, repetir a pasta em cada linha não diz nada: mostra quando e o tamanho */
        if (!f.semAbrir) { f.sub = f.ehPasta ? '' : (f.tamanho ? tamanhoTxt(f.tamanho) : ''); f.subCaminho = false; }
      });
      it.aberta = true;
      var i = items.indexOf(it);
      items.splice.apply(items, [i + 1, 0].concat(filhos));
      render(items, true);
    }).catch(function() { it.carregando = false; });
  }

  function marcar() {
    prevAtualiza();
    if (!sg) return;
    _linhas.forEach(function(c, i) {
      c.classList.toggle('sel', i === sel);
      if (i === sel && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' });
    });
    rodape();
  }

  /* ---- rodapé de ações (como o do Raycast): o que o Enter faz no item marcado, e o menu de ações ----
   * Fica embaixo da lista só quando ela é de arquivos; os botões também funcionam com o mouse. */
  var _rodEl = null, _dicaLista = null, _dicaQual = -1;
  var DICAS = ['pare o mouse numa pasta pra ver o que tem dentro', 'segure e arraste um arquivo pro Discord ou uma pasta', 'os botões em cima filtram por tipo', 'passe o mouse num arquivo pra ver as ações', 'nem precisa do "acha": só o nome já procura'];
  function _dicaDaVez() {
    if (_dicaLista !== items) {   // lista nova: avança a dica (só nas 12 primeiras listas)
      _dicaLista = items;
      var n = 0; try { n = +localStorage.getItem('arq.dicas') || 0; } catch (_) {}
      if (n >= 12) { _dicaQual = -1; return ''; }
      try { localStorage.setItem('arq.dicas', String(n + 1)); } catch (_) {}
      _dicaQual = n % DICAS.length;
    }
    return _dicaQual >= 0 ? DICAS[_dicaQual] : '';
  }
  function rodape() {
    var tem = items.some(function(x) { return x.caminho && !x.semAbrir; });
    if (!tem || !sg || !sg.classList.contains('on')) { if (_rodEl) { _rodEl.remove(); _rodEl = null; } return; }
    if (!_rodEl) {
      _rodEl = document.createElement('div'); _rodEl.className = 'rodape';
      if (sg.parentNode) sg.parentNode.insertBefore(_rodEl, sg.nextSibling);
    }
    var it = items[sel >= 0 ? sel : 0];
    var principal = !it || !it.caminho ? '' : it.verMais ? 'Ver mais' : it.ehPasta ? 'Abrir pasta' : 'Abrir';
    _rodEl.textContent = '';
    var info = document.createElement('span'); info.className = 'rd-info';
    var n = items.filter(function(x) { return x.caminho && !x.nivel && !x.semAbrir && !x.verMais; }).length;
    info.textContent = n === 1 ? '1 resultado' : n + ' resultados';
    /* nas primeiras vezes, uma dica no lugar da contagem (com link para a lição) */
    var dica = _dicaDaVez();
    if (dica) {
      info.textContent = '💡 ' + dica + ' ';
      var lk = document.createElement('a'); lk.href = '#'; lk.className = 'rd-link'; lk.textContent = 'Aprender';
      lk.addEventListener('mousedown', function(e) { e.preventDefault(); e.stopPropagation(); try { window.api.tutorialAbrir('aprender:busca'); } catch (_) {} });
      info.appendChild(lk);
    }
    _rodEl.appendChild(info);
    var bt = function(rotulo, tecla, fn) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'rd-bt';
      var s1 = document.createElement('span'); s1.textContent = rotulo; b.appendChild(s1);
      tecla.split(' ').forEach(function(k) { var kb = document.createElement('kbd'); kb.textContent = k; b.appendChild(kb); });
      b.addEventListener('mousedown', function(e) { e.preventDefault(); fn(); });
      _rodEl.appendChild(b);
    };
    if (principal) bt(principal, '↵', function() { executarItem(items[sel >= 0 ? sel : 0]); });
    if (it && it.caminho && !it.verMais) bt('Ações', 'Ctrl K', function() { if (sel < 0) { sel = 0; marcar(); } abreAcoes(); });
  }

  /* arquivo achado pela busca de arquivos ("acha teste.mp4"): abre (botão direito: mostra na pasta) */
  function abreArquivo(it, modo) {
    if (!it || !it.caminho || !window.api || !window.api.arquivosAbrir) return;
    if (modo !== 'copiar') render([]);
    window.api.arquivosAbrir(it.caminho, modo || 'abrir').then(function(r) {
      if (r && r.msg) {
        say(r.msg, r.ok === false, true);
        /* aviso curto ("Abrindo X.", "Caminho copiado."): some sozinho (sem isso ficava até a próxima fala) */
        var id = sayId;
        if (chars) esconderBalaoEm(r.ok === false ? 5000 : 2500, id);
        else setTimeout(function() { if (id === sayId && m) { m.textContent = ''; m.className = ''; fit(); } }, r.ok === false ? 5000 : 2500);
      }
    }).catch(function() {});
  }
  /* ---- prévia ao lado (Ctrl+Y, como o Quick Look do Raycast / painel do Flow): imagem grande + dados; segue ↑ ↓ ---- */
  var prevOn = false, pvEl = null, pvSeq = 0;
  function itemAtual() { var it = items[sel >= 0 ? sel : 0]; return it && it.caminho ? it : null; }
  function prevAtualiza() {
    var it = prevOn ? itemAtual() : null;
    if (!it) { if (pvEl) { pvEl.remove(); pvEl = null; fit(); } return; }
    if (!pvEl) { pvEl = document.createElement('div'); pvEl.id = 'pv'; pvEl.className = 'pv'; if (sg && sg.parentNode) sg.parentNode.insertBefore(pvEl, sg.nextSibling); }
    if (pvEl.dataset.c === it.caminho) return;
    pvEl.dataset.c = it.caminho;
    var n = ++pvSeq;
    pvEl.textContent = '';
    var im = document.createElement('img'); im.className = 'pvimg'; im.alt = ''; im.draggable = false;
    var tx = document.createElement('div'); tx.className = 'pvtx';
    var t1 = document.createElement('b'); t1.textContent = it.nome || it.label;
    var t2 = document.createElement('div'); t2.className = 'pvcam'; t2.textContent = it.caminho;
    var t3 = document.createElement('div'); t3.className = 'pvmeta';
    t3.textContent = [it.ehPasta ? 'pasta' : (it.tamanho ? tamanhoTxt(it.tamanho) : ''), it.quando ? 'mexido ' + it.quando : ''].filter(Boolean).join('  ·  ');
    tx.appendChild(t1); tx.appendChild(t2); tx.appendChild(t3);
    if (it.trecho) { var t4 = document.createElement('div'); t4.className = 'pvtrecho'; t4.textContent = '“' + it.trecho + '”'; tx.appendChild(t4); }
    pvEl.appendChild(im); pvEl.appendChild(tx);
    var pvIcone = function() { if (n !== pvSeq || !window.duduIcones || !im.parentNode) return; var ic = window.duduIcones.elemento(it, 150); ic.classList.add('pvimg'); im.parentNode.replaceChild(ic, im); fit(); };
    if (it.ehPasta) pvIcone();
    else if (window.api && window.api.arquivosMiniatura) window.api.arquivosMiniatura(it.caminho, 320).then(function(u) { if (n !== pvSeq) return; if (u) { im.src = u; im.onload = fit; } else pvIcone(); }).catch(pvIcone);
    fit();
  }
  function tamanhoTxt(b) { return b < 1024 ? b + ' B' : b < 1048576 ? Math.round(b / 1024) + ' KB' : b < 1073741824 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : (b / 1073741824).toFixed(1).replace('.', ',') + ' GB'; }

  /* ---- Ctrl+K: as ações do arquivo marcado (como o painel de ações do Raycast) ---- */
  var acEl = null;
  function fechaAcoes() { if (acEl) { acEl.remove(); acEl = null; fit(); } }
  function abreAcoes() {
    var it = itemAtual();
    if (!it) return;
    if (acEl) { fechaAcoes(); return; }
    acEl = document.createElement('div'); acEl.className = 'acoes';
    [['Abrir', 'abrir', 'Enter'], ['Mostrar na pasta', 'pasta', 'Ctrl+Enter'], ['Copiar caminho', 'copiar', 'Ctrl+C'], ['Abrir com…', 'abrircom', '']].forEach(function(a) {
      var b = document.createElement('button'); b.type = 'button';
      b.innerHTML = '';
      var s1 = document.createElement('span'); s1.textContent = a[0];
      var s2 = document.createElement('kbd'); s2.textContent = a[2];
      b.appendChild(s1); if (a[2]) b.appendChild(s2);
      b.addEventListener('mousedown', function(e) { e.preventDefault(); fechaAcoes(); abreArquivo(it, a[1]); });
      acEl.appendChild(b);
    });
    if (sg && sg.parentNode) sg.parentNode.insertBefore(acEl, sg.nextSibling);   // fora da lista: não mexe na contagem das linhas
    fit();
  }

  function itensArquivo(l, semAgrupar) {
    var out = (l || []).map(function(x) {
      /* duas linhas, como nos lançadores (Flow, Raycast, Alfred): o nome em cima; a pasta (ou o trecho achado) e a data embaixo */
      var nm = String(x.nome || ''), ext = nm.lastIndexOf('.') > 0 ? nm.slice(nm.lastIndexOf('.')) : '';
      if (nm.length > 46) nm = nm.slice(0, 42 - ext.length).trim() + '…' + ext;
      var sub = x.trecho ? '“' + x.trecho + '”' : x.desc ? x.desc : (x.galeria && x.tags && x.tags.length ? '#' + x.tags.join('  #') : (x.pasta || ''));   // desc: o que a IA disse da pasta/programa
      var tag = x.ehPasta ? '' : x.trecho ? 'conteúdo' : x.galeria ? 'galeria' : (x.quando || '');   // pasta: o ícone já diz
      return { label: nm, sub: sub, subCaminho: !x.trecho && !x.desc && !(x.galeria && x.tags && x.tags.length), ehPrograma: !!x.ehPrograma, pelaPasta: !!x.pelaPasta, fill: q ? q.value : '', tag: x.ehPrograma ? '' : tag, caminho: x.caminho, nome: x.nome, pasta: x.pasta, quando: x.quando, tamanho: x.tamanho, trecho: x.trecho, ehPasta: x.ehPasta };
    });
    if (semAgrupar) return out;
    /* agrupa (Pastas, Arquivos, Galeria, Pelo conteúdo) sem perder a ordem de relevância: o grupo do melhor resultado
     * vem primeiro, e dentro de cada grupo a ordem fica a mesma */
    var ordem = [], porGrupo = {};
    out.forEach(function(x) { var g = _grupoDe(x); if (!porGrupo[g]) { porGrupo[g] = []; ordem.push(g); } porGrupo[g].push(x); });
    return ordem.reduce(function(acc, g) { return acc.concat(porGrupo[g]); }, []);
  }
  /* enquanto digita cabem poucos: os arquivos "de dentro" da pasta marcada (pelaPasta) ganham vagas próprias, senão
   * as 4 imagens da Galeria + a pasta enchiam a lista e eles nunca apareciam */
  function _cortaAchados(l, n, nHerda) {
    var fora = 0, herda = 0;
    return l.filter(function(x) { if (x.pelaPasta) return herda++ < nHerda; return fora++ < n; });
  }
  function executarItem(it) {
    if (!q || !it) return;
    if (it.verMais) { carregarMais(it); return; }
    if (it.caminho) { abreArquivo(it); return; }
    q.value = it.fill;
    render([]);
    q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  }

  function cancelarSug() { seq++; render([]); }

  // filtra recentes (最近) + sugestões (デモ) conforme o usuário digita no #q
  function askSug() {
    var n = ++seq;
    var v = q ? q.value : '';
    var qq = v.trim();
    var recentes = [];
    if (qq) {
      var low = qq.toLowerCase(), vistos = {};
      for (var i = hist.length - 1; i >= 0 && recentes.length < 4; i--) {
        var h = String(hist[i] || '');
        var hl = h.toLowerCase();
        if (!h || vistos[hl] || hl === low || hl.indexOf(low) < 0) continue;
        vistos[hl] = 1;
        recentes.push({ label: h, fill: h, tag: 'recente' });
      }
    }
    var p;
    try { p = window.api.suggest(qq); } catch (e) { p = Promise.resolve([]); }
    /* "acha teste.mp4", "cadê o psd…": os arquivos aparecem enquanto digita */
    var ma = pedidoArquivo(qq);
    var pa = ma && window.api.arquivosBuscar ? new Promise(function(ok) { setTimeout(function() { if (n !== seq) { ok(null); return; } window.api.arquivosBuscar(ma[1], { digitando: true }).then(ok, function() { ok(null); }); }, 160); }) : Promise.resolve(null);
    /* sem "acha": qualquer texto curto também procura arquivos (como o menu Iniciar); eles vêm DEPOIS dos comandos */
    var livre = !ma && window.api.arquivosBuscar && qq.length >= 3 && qq.length <= 40 && qq.split(/\s+/).length <= 4 && !/^[\/#@!]|\?$|^\d{1,3}$/.test(qq);   // número curto é conta/tempo; "2026" (ano, nome de pasta) procura
    if (livre) pa = new Promise(function(ok) { setTimeout(function() { if (n !== seq) { ok(null); return; } window.api.arquivosBuscar(qq, { livre: true }).then(ok, function() { ok(null); }); }, 220); });
    /* a lista de arquivos de antes fica apagadinha enquanto a nova chega (em vez de parecer resposta errada) */
    if (sg && (ma || livre) && items.some(function(x) { return x.caminho; })) sg.classList.add('esperando');
    var marcaDigitando = !!(ma || livre);
    /* demorou: a barrinha de carregando aparece (como a do Raycast); rápido, nem aparece (não pisca) */
    var cargaT = (ma || livre) ? setTimeout(function() { if (n === seq) carregando(true); }, 180) : null;
    Promise.all([p, pa]).then(function(rr) {
      var l = rr[0], arq = rr[1];
      clearTimeout(cargaT);
      if (n !== seq) return;
      carregando(false);
      /* a lista de arquivos ainda está carregando (o Du-Du acabou de abrir): barrinha de carregando e tenta de novo sozinho */
      if (livre && arq && arq.carregando) { carregando(true); setTimeout(function() { if (n === seq) askSug(); }, 2500); }
      if (ma || livre) _textoLista = qq;
      l = Array.isArray(l) ? l : [];
      var achados = (arq && arq.itens && arq.itens.length) ? itensArquivo(arq.itens) : [];
      var out = livre ? [] : achados;
      out = out.concat(recentes);
      l.forEach(function(x) {
        if (!x) return;
        var fill = x.fill || (x.triggers && x.triggers[0]) || x.name || '';
        if (x.triggers && qq) {
          var ql = qq.toLowerCase();
          for (var k = 0; k < x.triggers.length; k++) {
            if (String(x.triggers[k]).toLowerCase().indexOf(ql) === 0) { fill = x.triggers[k]; break; }
          }
        }
        if (!fill) return;
        out.push({ label: x.label || (x.id === '__tour__' ? x.name : fill), fill: fill, tag: x.tag || 'demo' });
      });
      // barra vazia: só favoritos; igual ao texto digitado: não repete
      if (!qq) out = out.filter(function(x) { return x.tag === 'favorito'; });
      out = out.filter(function(x) { return x.caminho || x.fill !== v; });
      if (livre && achados.length) { out = out.slice(0, out.length ? 5 : 0).concat(_cortaAchados(achados, out.length ? 3 : 5, out.length ? 1 : 3)); }
      _digitandoArq = marcaDigitando;
      out = out.slice(0, 9);
      if (arq && arq.mais && achados.length) out.push(itemVerMais(qq));
      if (!busy) render(out); else render([]);
    }).catch(function() { clearTimeout(cargaT); if (n === seq) { carregando(false); render([]); } });
  }

  // ↑ ↓ na barra vazia: lista os comandos recentes
  function mostrarRecentes() {
    var out = [], vistos = {};
    for (var i = hist.length - 1; i >= 0 && out.length < 8; i--) {
      var h = String(hist[i] || ''), hl = h.toLowerCase();
      if (!h || vistos[hl]) continue;
      vistos[hl] = 1;
      out.push({ label: h, fill: h, tag: 'recente' });
    }
    render(out);
  }

  /* Contador de tokens/créditos: mora na janela "Tokens & Créditos" (tokens.html). A barra não tem esses
   * elementos; antes ela consultava o main a cada 5 s (ia à internet no OpenRouter/ElevenLabs) e quebrava com
   * ReferenceError (tkn/tkp/credn não existiam). Fica um no-op para quem ainda chama. */
  function tkRefresh() {}

  // ===== VOZ: push-to-talk (F1 ou clique no mic) + escuta contínua "Dudu" — Whisper local, transcrito no main =====
  var micStream = null, micTimer = null, micOrigPh = null;
  var micStopPend = false, micCancela = false;
  var wakeOn = false, wakeArmadoAte = 0, wakePend = false;
  var wakeCtx = null, wakeStream = null, wakeProc = null;
  var vozMsgT = null;

  /* Linha de estado sob a barra ("Ouvindo…", "Transcrevendo…"): não fala (sem TTS) */
  var vozMsgTxt = '';
  function estadoVoz(txt, ms) {
    clearTimeout(vozMsgT);
    if (!m) return;
    if (txt) {
      vozMsgTxt = txt;
      m.textContent = txt; m.className = 'on';
      if (ms) vozMsgT = setTimeout(function() { estadoVoz(''); }, ms);
    } else if (vozMsgTxt && m.textContent === vozMsgTxt) {   // só apaga o que é nosso (não a resposta de um comando)
      m.textContent = ''; m.className = ''; vozMsgTxt = '';
    } else { vozMsgTxt = ''; }
    fit();
  }
  function micUI(on) {
    if (micb) micb.classList.toggle('listening', !!on);
    if (q) {
      if (on) { if (micOrigPh == null) micOrigPh = q.placeholder; q.placeholder = 'Ouvindo…'; }
      else if (micOrigPh != null) { q.placeholder = micOrigPh; micOrigPh = null; }
    }
  }
  function pararStream() {
    try { if (micStream) micStream.getTracks().forEach(function(t) { t.stop(); }); } catch (e) {}
    micStream = null;
  }

  /* Blob (webm/opus do MediaRecorder) -> PCM mono 16 kHz Float32, o formato que o Whisper do main espera */
  function blobParaPcm(blob) {
    return blob.arrayBuffer().then(function(ab) {
      var AC = window.AudioContext || window.webkitAudioContext;
      var ctx = new AC();
      return ctx.decodeAudioData(ab).then(function(buf) {
        try { ctx.close(); } catch (e) {}
        var oc = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * 16000)), 16000);
        var src = oc.createBufferSource();
        src.buffer = buf; src.connect(oc.destination); src.start();
        return oc.startRendering().then(function(r) { return r.getChannelData(0).slice(); });
      });
    });
  }
  /* Normaliza o volume do trecho (in-place): amplifica áudio baixo até pico ~0,9, ganho máx. 10x, nunca atenua */
  function normalizaPcm(pcm) {
    var mx = 0, i, v;
    for (i = 0; i < pcm.length; i++) { v = pcm[i] < 0 ? -pcm[i] : pcm[i]; if (v > mx) mx = v; }
    if (mx < 0.004) return pcm;
    var g = Math.min(10, 0.9 / mx);
    if (g > 1.05) for (i = 0; i < pcm.length; i++) pcm[i] *= g;
    return pcm;
  }
  function temVoz(pcm) {
    var mx = 0;
    for (var i = 0; i < pcm.length; i += 8) { var v = Math.abs(pcm[i]); if (v > mx) mx = v; }
    var soma = 0; for (var j = 0; j < pcm.length; j += 4) soma += pcm[j] * pcm[j];
    var rms = Math.sqrt(soma / Math.max(1, Math.ceil(pcm.length / 4)));
    return pcm.length >= 4000 && mx > 0.012 && rms > 0.0015;   // silêncio real (RMS baixo) não vai ao Whisper
  }

  /* Texto reconhecido -> vai para a barra e roda como qualquer comando (CMD_RUN; a resposta sai em voz via say/TTS) */
  function rodaTextoVoz(texto) {
    vozPedido = true;
    if (wrap) wrap.classList.remove('hidden');
    if (q) {
      q.value = texto;
      if (!busy) q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    }
  }

  function processaBlob(blob) {
    estadoVoz('Transcrevendo…');
    blobParaPcm(blob).then(function(pcm) {
      if (!temVoz(pcm)) { estadoVoz('Não ouvi nada. Aperte F1 e fale.', 3500); somGlitch(false); return; }
      if (!(window.api && window.api.transcribeAudio)) { estadoVoz(''); return; }
      normalizaPcm(pcm);
      return window.api.transcribeAudio(pcm.buffer, { modo: 'ptt' }).then(function(res) {
        if (res && res.erro) { estadoVoz(res.erro, 6000); somGlitch(false); return; }
        if (res && res.text) { estadoVoz(''); somVoz('ok'); rodaTextoVoz(res.text); return; }
        estadoVoz('Não entendi. Tenta de novo?', 3500); somGlitch(false);
      });
    }).catch(function() { estadoVoz('Não consegui processar o áudio.', 4000); somGlitch(false); });
  }

  function startMicRecording() {
    if (isMicRecording || busy) return;
    isMicRecording = true; micStopPend = false; micCancela = false;
    if (wrap) wrap.classList.remove('hidden');
    cancelarAutoOcultar();
    micUI(true);
    estadoVoz('Ouvindo… pode falar (para sozinho quando você termina; F1 de novo envia já)');
    bipe(true);
    pegaMic(true).then(function(stream) {
      micStream = stream; audioChunks = [];
      vigiaSilencio(stream);
      var rec = new MediaRecorder(stream);
      mediaRecorder = rec;
      rec.ondataavailable = function(e) { if (e.data && e.data.size) audioChunks.push(e.data); };
      rec.onstop = function() {
        var chunks = audioChunks; audioChunks = [];
        clearTimeout(micTimer); paraVigia(); pararStream(); bipe(false);
        isMicRecording = false; mediaRecorder = null; micUI(false);
        if (micCancela) { micCancela = false; estadoVoz(''); return; }
        processaBlob(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
      };
      rec.start();
      micTimer = setTimeout(stopMicRecording, 30000);   // trava de segurança: 30 s
      if (micStopPend) stopMicRecording();               // soltou o F1 antes do microfone abrir
    }).catch(function() {
      isMicRecording = false; micStopPend = false; micUI(false); pararStream();
      estadoVoz('Não consegui acessar o microfone. Confira a permissão do Windows.', 6000);
      somGlitch(false);
    });
  }

  /* Bipe curto (agudo = começou a ouvir, grave = parou): dá para saber pelo som mesmo com a barra escondida no jogo */
  /* Sons da voz do Du-Du antigo (NieR): começou a ouvir / parou / entendeu. Se o arquivo faltar, usa um bipe. */
  var NIER = { inicio: 'nier-inicio.wav', fim: 'nier-fim.wav', ok: 'nier-ok.wav' }, nierUrl = {};
  function somVoz(tipo) {
    var f = NIER[tipo];
    var toca = function(u) {
      if (!u) { if (tipo !== 'ok') bipeSint(tipo === 'inicio'); return; }
      try { var a = new Audio(u); a.volume = 0.7; var p = a.play(); if (p && p.catch) p.catch(function() { if (tipo !== 'ok') bipeSint(tipo === 'inicio'); }); } catch (e) {}
    };
    if (nierUrl[f] !== undefined) return toca(nierUrl[f]);
    if (window.api && window.api.getSoundBarraUrl) {
      window.api.getSoundBarraUrl(f).then(function(u) { nierUrl[f] = u || null; toca(nierUrl[f]); })
        .catch(function() { nierUrl[f] = null; toca(null); });
    } else toca(null);
  }
  ['inicio', 'fim', 'ok'].forEach(function(k) {   // pré-carrega para tocar sem atraso
    if (window.api && window.api.getSoundBarraUrl) window.api.getSoundBarraUrl(NIER[k]).then(function(u) { nierUrl[NIER[k]] = u || null; }).catch(function() { nierUrl[NIER[k]] = null; });
  });
  function bipe(inicio) { somVoz(inicio ? 'inicio' : 'fim'); }
  function bipeSint(inicio) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext, c = new AC(), o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = inicio ? 880 : 520;
      g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(0.12, c.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.14);
      o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.16);
      o.onended = function() { try { c.close(); } catch (e) {} };
    } catch (e) {}
  }
  /* F1 aperta uma vez: grava até você parar de falar (~0,85 s de silêncio depois da fala).
   * Sem fala nenhuma em 7 s, desiste. F1 de novo (ou o mic) envia na hora; Esc cancela. */
  var vigiaCtx = null, vigiaT = null;
  function paraVigia() {
    clearInterval(vigiaT); vigiaT = null;
    try { if (vigiaCtx) vigiaCtx.close(); } catch (e) {}
    vigiaCtx = null;
  }
  function vigiaSilencio(stream) {
    paraVigia();
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      var ctx = new AC(), an = ctx.createAnalyser();
      an.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(an);
      vigiaCtx = ctx;
      var buf = new Float32Array(an.fftSize), t0 = Date.now(), ruido = 0.008, falou = false, ultVoz = 0, amostras = 0;
      vigiaT = setInterval(function() {
        if (!isMicRecording) { paraVigia(); return; }
        an.getFloatTimeDomainData(buf);
        var s = 0; for (var i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        var rms = Math.sqrt(s / buf.length), agora = Date.now();
        if (agora - t0 < 700) return;   // o som de início (NieR) ainda está tocando: não conta como fala
        if (++amostras <= 3 && !falou) ruido = Math.max(0.004, (ruido + rms) / 2);   // ~0,3 s seguintes: mede o ruído do ambiente
        var lim = Math.max(0.018, ruido * 3);
        if (rms >= lim) { falou = true; ultVoz = agora; }
        else if (!falou && agora - t0 > 7000) { stopMicRecording(); }        // não falou nada
        else if (falou && agora - ultVoz > 850) { stopMicRecording(); }      // terminou a frase (era 1,3 s: respondia devagar)
      }, 100);
    } catch (e) {}
  }

  function stopMicRecording() {
    if (!isMicRecording) return;
    if (!mediaRecorder) { micStopPend = true; return; }
    try { if (mediaRecorder.state !== 'inactive') mediaRecorder.stop(); } catch (e) {}
  }

  // F1 = aperta UMA vez e fala: para sozinho quando você termina (F1 de novo envia já; Esc cancela).
  // O F1 é um atalho global (index.js → 'cmd:ptt'): funciona com a barra escondida e dentro do jogo.
  var vozPedido = false, enchT = null, enchLista = null, enchUlt = '';
  function enche() {
    if (!window.api || !window.api.vozFalar) return;
    var vai = function(l) {
      l = (l || []).filter(function(x) { return x && x !== enchUlt; }); if (!l.length) return;
      enchUlt = l[Math.floor(Math.random() * l.length)];
      window.api.vozFalar(enchUlt, { prioridade: 'resposta', origem: 'enchimento' }).catch(function() {});
    };
    if (enchLista) vai(enchLista);
    else if (window.api.vozEnchimentos) window.api.vozEnchimentos().then(function(l) { enchLista = l || []; vai(enchLista); }).catch(function() {});
  }
  /* interromper: F1 (ou "Dudu…") enquanto ele fala corta a voz na hora e já começa a ouvir */
  function interrompeVoz() {
    pararVoz();
    try { if (window.api && window.api.vozParar) window.api.vozParar(); } catch (e) {}
    ttsBusy = false; falandoTexto = '';
  }
  function alternaPtt() {
    if (isMicRecording) { stopMicRecording(); return; }
    if (ttsBusy || vozAtual) interrompeVoz();
    startMicRecording();
  }
  if (window.api && window.api.onCmdPtt) window.api.onCmdPtt(alternaPtt);
  document.addEventListener('keydown', function(e) {
    if (e.key === 'F1') {   // só chega aqui se o atalho global não pôde ser registrado
      e.preventDefault();
      if (!e.repeat) alternaPtt();
    } else if (e.key === 'Escape' && isMicRecording) {
      micCancela = true; stopMicRecording();
    }
  }, true);

  /* ---- microfone escolhido em Configurações → Voz (voz.microfone = { id, nome }); vazio = padrão do Windows.
        Lido a cada vez (trocar não precisa reiniciar). O id pode mudar: acha também pelo nome. Se sumiu ou falhar,
        usa o padrão (pedido do Otaene, 23/12: o padrão dele é o NVIDIA Broadcast). ---- */
  function audioDoMic(base) {
    var api = window.api;
    var ler = (api && api.invoke) ? Promise.resolve(api.invoke('cfg:get', 'voz.microfone')).catch(function() { return null; }) : Promise.resolve(null);
    return ler.then(function(r) {
      var m = (r && typeof r === 'object' && 'ok' in r && 'data' in r) ? r.data : r;
      if (!m || (!m.id && !m.nome) || !navigator.mediaDevices.enumerateDevices) return base;
      return navigator.mediaDevices.enumerateDevices().then(function(ds) {
        var ins = ds.filter(function(d) { return d.kind === 'audioinput'; });
        var d = ins.filter(function(x) { return m.id && x.deviceId === m.id; })[0] || ins.filter(function(x) { return m.nome && x.label === m.nome; })[0];
        if (!d) return base;
        var a = (base && typeof base === 'object') ? Object.assign({}, base) : {};
        a.deviceId = { exact: d.deviceId };
        return a;
      }).catch(function() { return base; });
    });
  }
  function pegaMic(base) {
    return audioDoMic(base).then(function(a) {
      return navigator.mediaDevices.getUserMedia({ audio: a }).catch(function(e) {
        if (a !== base) return navigator.mediaDevices.getUserMedia({ audio: base });   // o escolhido falhou: padrão
        throw e;
      });
    });
  }

  /* ---- Escuta contínua (wake word "Dudu"): detecta fala por energia, manda cada trecho ao Whisper local;
        o main descarta tudo que não começa com "dudu". Nada é gravado em disco. ---- */
  function ligarWake() {
    if (wakeCtx || !navigator.mediaDevices) return;
    pegaMic({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }).then(function(stream) {
      if (!wakeOn) { stream.getTracks().forEach(function(t) { t.stop(); }); return; }
      var AC = window.AudioContext || window.webkitAudioContext;
      var ctx;
      try { ctx = new AC({ sampleRate: 16000 }); } catch (e) { ctx = new AC(); }
      var sr = ctx.sampleRate;
      wakeStream = stream; wakeCtx = ctx;
      var src = ctx.createMediaStreamSource(stream);
      var proc = ctx.createScriptProcessor(4096, 1, 1);
      wakeProc = proc;
      var pre = [], seg = null, sil = 0, dur = 0, noise = 0.006;
      function reseta() { pre = []; seg = null; sil = 0; dur = 0; }
      proc.onaudioprocess = function(ev) {
        var c = new Float32Array(ev.inputBuffer.getChannelData(0));
        if (isMicRecording || busy || wakePend) { reseta(); return; }
        var s = 0; for (var i = 0; i < c.length; i++) s += c[i] * c[i];
        var rms = Math.sqrt(s / c.length), dt = c.length / sr;
        /* falando: continua ouvindo para dar para interromper ("Dudu, para"), mas só voz bem mais alta que o fundo
           (o cancelamento de eco do microfone tira quase toda a voz dele; o resto não passa desse limiar) */
        var lim = Math.max(0.02, noise * 3) * (ttsBusy ? 2.2 : 1);
        if (!seg) {
          if (rms < lim && !ttsBusy) noise = noise * 0.95 + rms * 0.05;
          pre.push(c); if (pre.length > 3) pre.shift();   // ~0,75 s antes da fala, para não cortar o "Du"
          if (rms >= lim) { seg = pre.slice(); sil = 0; dur = seg.length * dt; }
        } else {
          seg.push(c); dur += dt;
          sil = rms < lim * 0.6 ? sil + dt : 0;
          if (sil >= 0.8 || dur >= 8) {
            var blocos = seg, durSeg = dur; reseta();
            if (durSeg < 0.5) return;
            enviaTrechoWake(blocos, sr);
          }
        }
      };
      src.connect(proc); proc.connect(ctx.destination);
    }).catch(function() {
      wakeOn = false; if (micb) micb.classList.remove('wake-on');
      estadoVoz('Não consegui acessar o microfone para a escuta.', 5000);
    });
  }
  function desligarWake() {
    try { if (wakeProc) { wakeProc.onaudioprocess = null; wakeProc.disconnect(); } } catch (e) {}
    try { if (wakeStream) wakeStream.getTracks().forEach(function(t) { t.stop(); }); } catch (e) {}
    try { if (wakeCtx) wakeCtx.close(); } catch (e) {}
    wakeProc = null; wakeStream = null; wakeCtx = null;
  }
  function enviaTrechoWake(blocos, sr) {
    var n = 0; blocos.forEach(function(b) { n += b.length; });
    var pcm = new Float32Array(n), o = 0;
    blocos.forEach(function(b) { pcm.set(b, o); o += b.length; });
    if (sr !== 16000) pcm = pcm16k(pcm, sr);
    if (!temVoz(pcm) || !(window.api && window.api.transcribeAudio)) return;
    normalizaPcm(pcm);
    var armado = Date.now() < wakeArmadoAte;   // acabou de ouvir só "Dudu": o próximo trecho já é o comando
    wakePend = true;
    window.api.transcribeAudio(pcm.buffer, { modo: armado ? 'ptt' : 'wake' }).then(function(res) {
      wakePend = false;
      if (!res || !res.ok) { if (res && res.erro) estadoVoz(res.erro, 6000); return; }
      if ((res.text || res.wake) && (ttsBusy || vozAtual)) {
        /* ouviu "Dudu…" enquanto falava: se não for a própria voz dele vazando no microfone, interrompe e atende */
        var sem = function(x) { return String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); };
        var ouvido = sem(res.text || '').slice(0, 18);
        if (ouvido && sem(falandoTexto).indexOf(ouvido) >= 0) return;
        interrompeVoz();
      }
      if (res.text) {
        wakeArmadoAte = 0;
        somVoz('ok');
        if (micb) { micb.classList.add('listening'); setTimeout(function() { micb.classList.remove('listening'); }, 2500); }
        rodaTextoVoz(res.text);
      } else if (res.wake) {   // só "Dudu": abre a barra e espera o comando
        wakeArmadoAte = Date.now() + 8000;
        somVoz('inicio');
        if (wrap) wrap.classList.remove('hidden');
        estadoVoz('Pois não? Pode falar…', 8000);
      }
    }).catch(function() { wakePend = false; });
  }
  /* reamostragem simples (linear) para 16 kHz, só no caso raro do navegador ignorar o sampleRate pedido */
  function pcm16k(pcm, sr) {
    var k = sr / 16000, n = Math.floor(pcm.length / k), out = new Float32Array(n);
    for (var i = 0; i < n; i++) { var x = i * k, j = Math.floor(x), f = x - j; out[i] = pcm[j] * (1 - f) + (pcm[Math.min(j + 1, pcm.length - 1)] * f); }
    return out;
  }
  function setWake(on) {
    wakeOn = !!on;
    if (micb) {
      micb.classList.toggle('wake-on', wakeOn);
      micb.title = wakeOn
        ? 'Escuta ligada: diga “Dudu” + comando. Aperte F1 e fale (ou clique). Botão direito desliga a escuta.'
        : 'Comando por voz: aperte F1 e fale (ou clique no mic). Botão direito liga a escuta por “Dudu”.';
    }
    if (wakeOn) ligarWake(); else desligarWake();
  }
  if (window.api && window.api.vozWake) { window.api.vozWake().then(setWake).catch(function() {}); }
  if (window.api && window.api.onCmdWake) window.api.onCmdWake(setWake);
  if (window.api && window.api.onCmdVozStatus) window.api.onCmdVozStatus(function(msg) { estadoVoz(msg, 4000); });

  /* Player ÚNICO de voz do Du-Du. Quem decide a ordem é a fila do main (tts/fila-fala.js): ela manda um
   * trecho por vez ('tts:play'), espera o aviso de fim ('tts:fim') e pode cortar ('tts:parar') quando você
   * pede algo no meio de um comentário. Assim nada toca por cima de nada. */
  var vozAtual = null, vozAtualId = null, vozAudioContext = null, vozGainNode = null, vozCompressor = null, vozSourceNode = null;
  
  var vozVigia = null;   // vigia do trecho atual (ver onTtsPlay)
  function pararVoz() {
    clearTimeout(vozVigia); vozVigia = null;
    if (vozAtual) { try { vozAtual.onended = vozAtual.onerror = null; vozAtual.pause(); } catch (e) {} }
    if (vozSourceNode) { try { vozSourceNode.disconnect(); } catch (e) {} vozSourceNode = null; }
    vozAtual = null; vozAtualId = null;
  }
  
  if (window.api && window.api.onTtsPlay) window.api.onTtsPlay(function(p) {
    if (!p || !p.audio) { if (p && p.id != null && window.api.ttsFim) window.api.ttsFim(p.id); return; }
    pararVoz();
    var id = p.id, avisou = false, vigia = null;
    /* erro = true: o áudio não tocou (corrompido, bloqueado, travou). O main então fala o resto com a voz do Windows. */
    var fim = function(erro) {
      if (avisou) return; avisou = true; clearTimeout(vigia);
      if (vozAtualId === id) { vozAtual = null; vozAtualId = null; }
      if (window.api.ttsFim) window.api.ttsFim(id, erro === true);
    };
    var falhou = function() { fim(true); };
    try {
      var a = new Audio('data:audio/' + (p.local ? 'wav' : 'mp3') + ';base64,' + p.audio);
      var baseVolume = Math.min(1, 0.6 * gvFator());
      var tom = +p.tom || 1;
      if (tom !== 1) { a.preservesPitch = false; a.playbackRate = tom; }   // XTTS local: tom mais agudo (igual ao antigo)
      
      vozAtual = a; vozAtualId = id;
      a.onended = function() { fim(false); }; a.onerror = falhou;
      /* Vigia: se em 5 s o áudio nem começou a tocar, considera travado (antes a fila ficava muda até o tempo-limite) */
      a.addEventListener('playing', function() { clearTimeout(vigia); });
      vigia = vozVigia = setTimeout(function() { try { a.pause(); } catch (e) {} falhou(); }, 5000);
      
      // ✓ Web Audio API: amplifica o volume com GainNode (1.6x por padrão) + DynamicsCompressor (evita distorção)
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC && !vozAudioContext) {
          vozAudioContext = new AC();
          vozGainNode = vozAudioContext.createGain();
          vozCompressor = vozAudioContext.createDynamicsCompressor();
          // Compressor suave: evita que o ganho 1.6x estoure/distorça
          vozCompressor.threshold.value = -24;  // dB: começa a comprimir acima desse nível
          vozCompressor.knee.value = 30;        // suave transição
          vozCompressor.ratio.value = 3;        // 3:1 (compressão moderada)
          vozCompressor.attack.value = 0.003;   // rápido (3ms)
          vozCompressor.release.value = 0.25;   // 250ms
          vozGainNode.connect(vozCompressor);
          vozCompressor.connect(vozAudioContext.destination);
        }
        
        if (vozAudioContext && vozGainNode) {
          // Volume configurado (p.volume de 0-1, padrão 1.0) * ganho boost 1.6x
          // ✓ Volume da voz TTS é independente do mixer de glitch (baseVolume NÃO é multiplicado aqui)
          var configVolume = (typeof p.volume === 'number' && p.volume >= 0) ? p.volume : 1.0;
          var gainBoost = 1.6;  // amplificação padrão para compensar volume baixo geral
          var totalGain = Math.min(2.0, configVolume * gainBoost);  // limite seguro: 2.0x
          vozGainNode.gain.value = totalGain;
          
          if (vozAudioContext.state === 'suspended') vozAudioContext.resume().catch(function(){});
          // createMediaElementSource só funciona uma vez por <audio>: cria nova source a cada reprodução
          try {
            vozSourceNode = vozAudioContext.createMediaElementSource(a);
            vozSourceNode.connect(vozGainNode);
            // Nota: depois de conectar ao AudioContext, o <audio> não toca direto no destino do navegador
            a.volume = 1.0;  // deixa o controle de volume todo com o GainNode
          } catch (e) {
            // Já foi conectado antes (erro "not allowed"): recicla conexão e ajusta apenas o ganho
            a.volume = Math.min(1.0, configVolume * gainBoost);  // fallback sem Web Audio neste elemento
          }
        } else {
          // Fallback: sem Web Audio API (navegador antigo), usa volume direto do <audio> com boost
          a.volume = Math.min(1.0, (typeof p.volume === 'number' ? p.volume : 1.0) * 1.6);
        }
      } catch (e) {
        // Erro ao inicializar Web Audio: fallback para volume direto com boost
        a.volume = Math.min(1.0, (typeof p.volume === 'number' ? p.volume : 1.0) * 1.6);
      }
      
      var pr = a.play(); if (pr && pr.catch) pr.catch(falhou);
    } catch (e) { falhou(); }
  });
  if (window.api && window.api.onTtsParar) window.api.onTtsParar(function() { pararVoz(); });

  if (q) {
    q.addEventListener('keydown', function(e) {
      // ↑ ↓ na barra vazia: mostra os comandos recentes
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !q.value.trim() && !items.length) {
        e.preventDefault();
        mostrarRecentes();
        return;
      }
      // ↑ ↓ navegam pela lista (preenche o campo com o item marcado)
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) {
        e.preventDefault();
        sel = e.key === 'ArrowDown' ? (sel + 1) % items.length : (sel <= 0 ? items.length - 1 : sel - 1);
        q.value = items[sel].fill;
        marcar();
        return;
      }
      // Tab aceita o item marcado (ou o primeiro) sem executar
      if (e.key === 'Tab' && items.length) {
        e.preventDefault();
        q.value = items[sel >= 0 ? sel : 0].fill;
        askSug();
        return;
      }
      /* lista de arquivos: atalhos dos lançadores (Enter, Ctrl+Enter, Ctrl+C, Ctrl+K, Ctrl+Y) */
      var arqSel = (sel >= 0 && items[sel] && items[sel].caminho) ? items[sel] : null;
      if (arqSel && e.key === 'ArrowRight' && arqSel.ehPasta && !arqSel.semAbrir && !arqSel.aberta) { e.preventDefault(); expandir(arqSel); return; }
      if (arqSel && e.key === 'ArrowLeft' && (arqSel.aberta || arqSel.pai)) {
        e.preventDefault();
        if (arqSel.aberta) recolher(arqSel); else { sel = items.indexOf(arqSel.pai); recolher(arqSel.pai); }
        render(items, true);
        return;
      }
      var temArqs = items.some(function(x) { return x.caminho; });
      if (temArqs && e.ctrlKey && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); prevOn = !prevOn; if (prevOn && sel < 0) { sel = 0; marcar(); } else prevAtualiza(); return; }
      if (temArqs && e.ctrlKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); if (sel < 0) { sel = 0; marcar(); } abreAcoes(); return; }
      if (arqSel && e.ctrlKey && (e.key === 'c' || e.key === 'C') && q.selectionStart === q.selectionEnd) { e.preventDefault(); abreArquivo(arqSel, 'copiar'); return; }
      if (e.key === 'Escape' && (acEl || prevOn)) { e.preventDefault(); if (acEl) fechaAcoes(); else { prevOn = false; prevAtualiza(); } return; }
      if (e.key === 'Enter' && arqSel) { e.preventDefault(); abreArquivo(arqSel, (e.shiftKey || e.ctrlKey) ? 'pasta' : 'abrir'); return; }
      if (e.key === 'Enter') {
        e.preventDefault();
        somGlitch(false);
        if (busy) return;
        var cmd = q.value.trim();
        if (!cmd) return;
        busy = true;
        document.documentElement.setAttribute('aria-busy', 'true');   // cursor "trabalhando em segundo plano" do estilo enquanto pensa
        hist.push(cmd);
        var ehBuscaArq = !!pedidoArquivo(cmd) || (_textoLista === cmd && items.some(function(x) { return x.caminho; }));   // sem "acha", com arquivos já na lista
        cancelarSug();
        if (ehBuscaArq) { _textoLista = cmd; carregando(true); mostraEsqueleto(); }   // busca de arquivo: barrinha + linhas "fantasma"
        q.value = '';
        say('...', false, true);
        
 // Mostrar estado "pensando" enquanto processa
        pose('pensando', 'idle');
        /* pedido por voz que demora: fala um "Hmm, deixa eu ver…" (já gerado no cache) em vez de ficar mudo */
        clearTimeout(enchT); enchT = null;
        if (vozPedido) { vozPedido = false; enchT = setTimeout(function() { enchT = null; if (busy) enche(); }, 900); }
        
        if (window.api && window.api.cmdExec) {
          window.api.cmdExec(cmd).then(function(res) {
            busy = false; clearTimeout(enchT); enchT = null;
            document.documentElement.removeAttribute('aria-busy');
            if (micb) micb.classList.remove('listening');
            var isOk = !!(res && !res.error && res.ok !== false);
            somGlitch(isOk);
            q.value = '';
            
            // Troca sprite conforme resultado
            pose(isOk ? 'ok' : 'erro', 'idle');
            
            // Exibe a resposta usando sistema de personagem (balão) ou linha
            // ✓ TTS agora é disparado dentro de say() automaticamente
            var temArquivos = !!(res && res.arquivos && res.arquivos.length);
            if (ehBuscaArq) carregando(false);
            if (temArquivos) {
              var lst = itensArquivo(res.arquivos);
              if (res.talvezMais) lst.push(itemVerMais(cmd));
              _animarChegada = true;
              render(lst);   // a lista fica embaixo para escolher
            } else if (res && res.vazio) { _animarChegada = true; render(itensVazio(res.vazio)); temArquivos = true; }   // "não achei" com saídas
            else if (ehBuscaArq) render([]);
            if (res && (res.msg || res.error)) {
              var texto = res.msg || res.error;
              // Vermelho só quando res.ok === false; ações/status normais ficam na cor normal
              say(texto, !!(res && res.ok === false), !!(res && res.semFala));   // semFala: só mostra (ex.: "uso de memória")
            } else {
              say('');
            }
            
            // Volta para idle após 2s
            setTimeout(function() {
              pose('idle');
              if (!isPinned && isOk && !temArquivos) {
                setTimeout(function() {
                  if (wrap) wrap.classList.add('hidden');   // o balão #bubble some sozinho após o áudio terminar
                }, 1000);
              }
            }, 2000);
            
          }).catch(function(err) {
            busy = false; clearTimeout(enchT); enchT = null;
            document.documentElement.removeAttribute('aria-busy');
            if (micb) micb.classList.remove('listening');
            somGlitch(false);
            q.value = '';
            pose('erro', 'idle');
            say('Erro ao executar comando: ' + (err && err.message || 'desconhecido'), true);
            setTimeout(function() { pose('idle'); }, 2000);
          });
        } else {
          busy = false;
          document.documentElement.removeAttribute('aria-busy');
        }
      }
    });
  }

  // Saudação da primeira abertura do dia (enviada pelo main): balão + TTS
  if (window.api && window.api.onCmdGreet) {
    window.api.onCmdGreet(function(t, humor) {
      if (!t) return;
      if (q) q.value = '';
      pose(humor || 'ok', 'idle');
      say(String(t), false);
      setTimeout(function() { pose('idle'); }, 2500);
    });
  }

  // Voz ("Dudu"/atalho): mostra a barra, acende o mic verde e executa o comando
  if (window.api && window.api.onCmdVoice) {
    window.api.onCmdVoice(function(texto) {
      texto = String(texto || '').trim();
      if (!texto) {   // só a wake word: abre a barra e avisa que está ouvindo
        if (wrap) wrap.classList.remove('hidden');
        if (micb) { micb.classList.add('listening'); setTimeout(function() { micb.classList.remove('listening'); }, 6000); }
        somGlitch(false);
        estadoVoz('Pois não? Pode falar…', 6000);
        return;
      }
      if (wrap) wrap.classList.remove('hidden');
      if (micb) micb.classList.add('listening');
      vozPedido = true;
      if (q) {
        q.value = texto;
        if (!busy) q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      }
      setTimeout(function() { if (micb) micb.classList.remove('listening'); }, 8000);
    });
  }

  if (micb) {
    micb.addEventListener('click', function(e) {
      e.stopPropagation();
      isMicRecording ? stopMicRecording() : startMicRecording();
    });
    // botão direito liga/desliga a escuta contínua pela wake word "Dudu"
    micb.addEventListener('contextmenu', function(e) {
      e.preventDefault(); e.stopPropagation();
      if (window.api && window.api.cmdExec) {
        window.api.cmdExec(wakeOn ? 'desativar wake word' : 'ativar wake word').then(function(r) {
          if (r && (r.msg || r.error)) say(r.msg || r.error, !!(r && r.ok === false));
        }).catch(function() {});
      }
    });
  }

  /* "Tentar" de uma lição (aprender.html): o comando aparece escrito na barra; a pessoa aperta Enter */
  if (window.api && window.api.onCmdPreencher) window.api.onCmdPreencher(function(t) {
    if (!q) return;
    q.value = String(t || '');
    try { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } catch (_) {}
    askSug();
  });

  /* botão de mudo: sem voz e sem comentários automáticos (features/mudo.js); acompanha "cala a boca"/"pode falar" */
  var mudob = document.getElementById('mudob');
  if (mudob && window.api && window.api.mudoGet) {
    var poeMudo = function(on) {
      mudob.setAttribute('aria-pressed', on ? 'true' : 'false');
      mudob.title = on ? 'Du-Du quieto — clique para ele voltar a falar' : 'Deixar o Du-Du quieto (sem voz e sem comentários sozinho)';
    };
    window.api.mudoGet().then(poeMudo).catch(function() {});
    if (window.api.onMudo) window.api.onMudo(poeMudo);
    mudob.addEventListener('click', function(e) {
      e.stopPropagation();
      window.api.mudoAlterna().then(function(r) {
        if (!r) return;
        poeMudo(r.mudo);
        say(r.mudo ? 'Quieto.' : 'Voltei a falar.', false, true);
        var id = sayId; setTimeout(function() { if (id === sayId) say(''); }, 1500);
      }).catch(function() {});
      somGlitch(false);
    });
  }

  if (pinb) {
    pinb.addEventListener('click', function(e) {
      e.stopPropagation();
      isPinned = !isPinned;
      pinb.setAttribute('aria-pressed', isPinned ? 'true' : 'false');
      if (window.api && window.api.setCmdPinned) window.api.setCmdPinned(isPinned);
      somGlitch(false);
    });
  }

  if (rstb) {
    rstb.addEventListener('click', function(e) {
      e.stopPropagation();
      if (window.api && window.api.cmdRestart) window.api.cmdRestart();
      somGlitch(false);
    });
  }

  if (minb) {
    minb.addEventListener('click', function(e) {
      e.stopPropagation();
      if (wrap) wrap.classList.add('hidden');
      somGlitch(true);
    });
  }
   // Aplicar tema ao inicializar DOMContentLoaded
   document.addEventListener('DOMContentLoaded', function() {
     // Listener para atualizações de tema em tempo real (cmd:theme broadcast)
     if (window.api && window.api.onCmdTheme) {
       window.api.onCmdTheme(function(look) {
         if (look && window.estiloApply) {
           themeSet = true;
           window.estiloApply(document.documentElement, look);
           try { if (window.IconesKit) window.IconesKit.aplicaBarra(document.documentElement.getAttribute('data-sty')); } catch (e) { /* esperado: sem os botões ainda */ }
           aplicaFora();
           ja = !!look.ja;
           if ((ja ? PH_JA : PH_PT) !== placeholders) { placeholders = ja ? PH_JA : PH_PT; placeholderIndex = 0; rotarPlaceholder(); }
           if (look.gv) GV = look.gv;
           fit();
         }
       });
     }
     
     // visual salvo que veio junto com a abertura (index.html já aplicou antes de desenhar)
     if (!themeSet && window.__lookIni) { themeSet = true; aplicaFora(); }
     try { if (window.IconesKit) window.IconesKit.aplicaBarra(document.documentElement.getAttribute('data-sty')); } catch (e) { /* esperado: sem os botões ainda */ }
     // Tema padrão só se nenhum tema (ex.: "castelo") já tiver sido recebido do main
     if (!themeSet && window.estiloApply && document.documentElement) {
       var defaultLook = {
         estilo: 'cmin',      // Cyber Mínimo: preto, contorno coral, alto contraste
         dark: false,
         alpha: 0.65
       };
       window.estiloApply(document.documentElement, defaultLook);
       aplicaFora();
     }
     
   });




  window.abrirCmd = function() {
    if (wrap) wrap.classList.remove('hidden');
    if (q) q.focus();
    somGlitch(false);
  };

  /* a coluna de programas some e volta junto com a barra (ela some antes da janela fechar) */
  if (wrap && window.api && window.api.dockVer && window.MutationObserver) {
    var _dockVis = !wrap.classList.contains('hidden');
    new MutationObserver(function() {
      var v = !wrap.classList.contains('hidden');
      if (v !== _dockVis) { _dockVis = v; window.api.dockVer(v).catch(function() {}); }
    }).observe(wrap, { attributes: true, attributeFilter: ['class'] });
  }
  window.cmdShow = window.abrirCmd;
  window.cmdHide = function() { if (wrap) wrap.classList.add('hidden'); };
  window.cmdToggle = function() {
    if (wrap && wrap.classList.contains('hidden')) window.abrirCmd();
    else window.cmdHide();
  };
  
  // ✓ cmd:reset: sempre exibe a barra e fokusa o input (chamado por toggleCommand no main)
  if (window.api && window.api.onCmdReset) {
    window.api.onCmdReset(function() {
      if (wrap) wrap.classList.remove('hidden');
      if (q) { q.focus(); q.select(); }
      armarAutoOcultar();   // some sozinha após ~5,5s sem interação (se não estiver fixada)
      // ✓ Manter sprite #ch visível (stage + #peek + #ch) e tocar bip ao reabrir a barra
      if (chars) {
        if (stage) stage.classList.remove('hidden');
        var pk = document.getElementById('peek');
        if (pk) pk.classList.remove('hidden');
        if (ch) ch.classList.remove('hidden');
        pose('idle');
        // ✓ Erguer o Du-Du (#peek): mesma lógica do say() — reajusta a janela p/ a cabeça não ficar cortada atrás da barra
        fit();
        setTimeout(fit, 60);
      }
      // ✓ Garantir que o AudioContext esteja ativo antes de tocar bip
      if (gctx && gctx.state === 'suspended') gctx.resume().catch(function(){});
      abrirSom();
      cancelarSug();
      if (q) { q.value = ''; askSug(); }
      try { window.api.cmdHist().then(function(h) { hist = h || []; }); } catch (e) {}
    });
  }

  // Interação do usuário cancela o auto-ocultar (digitar no #q ou clicar na barra)
  if (q) q.addEventListener('input', function() { cancelarAutoOcultar(); askSug(); });
  if (wrap) { wrap.addEventListener('mouseenter', function() { _mouseNaBarra = true; }); wrap.addEventListener('mouseleave', function() { _mouseNaBarra = false; }); }
  try { window.api.cmdHist().then(function(h) { hist = h || []; }); } catch (e) {}
  if (wrap) wrap.addEventListener('mousedown', cancelarAutoOcultar);

  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && wrap && !wrap.classList.contains('hidden') && !isPinned) {
      wrap.classList.add('hidden');
      talk(false);   // Esc encerra a trava de fala
      somGlitch(true);
    }
  });

  /* ===== POMODORO BADGE (Timer Regressivo na Barra) ===== */
  function formatPomoTime(seconds) {
    var h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
    var p = function(n) { return String(n).padStart(2, '0'); };
    return h > 0 ? p(h) + ':' + p(m) + ':' + p(s) : p(m) + ':' + p(s);
  }
  
  function updatePomoBadge() {
    if (pomoRemain > 0 && pomoBadge && pomoTime) {
      pomoBadge.classList.remove('hidden');
      pomoTime.textContent = formatPomoTime(pomoRemain);
    } else if (pomoBadge) {
      pomoBadge.classList.add('hidden');
    }
  }
  
  function startPomoTicker(remain) {
    if (pomoTicker) clearInterval(pomoTicker);
    pomoRemain = Math.max(0, remain);
    updatePomoBadge();
    if (pomoRemain > 0) {
      pomoTicker = setInterval(function() {
        pomoRemain = Math.max(0, pomoRemain - 1);
        updatePomoBadge();
        if (pomoRemain <= 0) {
          if (pomoTicker) { clearInterval(pomoTicker); pomoTicker = null; }
        }
      }, 1000);
    }
  }
  
  /* Escuta timer:state do pomodoro */
  if (window.api && window.api.onTimerState) {
    window.api.onTimerState(function(timerState) {
      if (timerState && timerState.id === 'foco' && timerState.remain != null) {
        startPomoTicker(timerState.remain);
        /* pausado ou terminado: mostra o tempo parado (antes o relógio da barra continuava descendo) */
        if (timerState.running === false && pomoTicker) { clearInterval(pomoTicker); pomoTicker = null; }
        if (timerState.end) { pomoRemain = 0; updatePomoBadge(); }
      }
    });
  }

})();

