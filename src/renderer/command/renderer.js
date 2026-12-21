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
  
  var placeholders = [
    'Peça ao Du-Du: abrir um mangá',
    'Peça ao Du-Du: criar um lembrete',
    'Peça ao Du-Du: tocar uma música',
    'Peça ao Du-Du: o que é Machine Learning?',
    'Peça ao Du-Du: contar uma piada'
  ];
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

  function fit() {
    posFora();
    if (window.api && window.api.cmdResize) {
      var fx = foraFx();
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
  var ttsBusy = false;
  function cancelarAutoOcultar() { clearTimeout(autoHideT); autoHideT = null; }
  function armarAutoOcultar() {
    cancelarAutoOcultar();
    autoHideT = setTimeout(function() {
      autoHideT = null;
      if (isPinned || ttsBusy || busy || (q && q.value)) return;
      if (wrap && !wrap.classList.contains('hidden')) wrap.classList.add('hidden');
    }, AUTOHIDE_MS);
  }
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
        ttsBusy = true;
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
  var items = [];
  var sel = -1;
  var seq = 0;
  var hist = [];
  var ja = false;
  var themeSet = false;
  // etiquetas em japonês (opcional, ligado em Aparência → "Textos da barra em japonês")
  var JA = {"recente":"最近","mangá":"漫画","lembrete":"リマインダー","jogo":"ゲーム","programa":"アプリ","site":"サイト","modo":"モード","som":"音","demo":"デモ","tocando":"再生中","parar":"停止","volume":"音量","papel de parede":"壁紙","sistema":"システム","pasta":"フォルダ","favorito":"お気に入り","agora":"今","exemplo":"例","conta":"計算","aparência":"外観"};

  function render(list) {
    items = list || [];
    sel = -1;
    if (!sg) return;
    sg.textContent = '';
    items.forEach(function(it) {
      var d = document.createElement('div');
      d.className = 'it';
      d.setAttribute('role', 'option');
      var a = document.createElement('span');
      a.textContent = it.label;
      var b = document.createElement('span');
      b.className = 'tg';
      b.textContent = (ja && JA[it.tag]) || it.tag || '';
      d.appendChild(a);
      d.appendChild(b);
      // clique: preenche e executa (mousedown evita o blur do input)
      d.addEventListener('mousedown', function(e) {
        e.preventDefault();
        executarItem(it);
      });
      sg.appendChild(d);
    });
    sg.classList.toggle('on', !!items.length);
    fit();
  }

  function marcar() {
    if (!sg) return;
    Array.prototype.forEach.call(sg.children, function(c, i) {
      c.classList.toggle('sel', i === sel);
      if (i === sel && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' });
    });
  }

  function executarItem(it) {
    if (!q || !it) return;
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
    Promise.resolve(p).then(function(l) {
      if (n !== seq) return;
      l = Array.isArray(l) ? l : [];
      var out = recentes.slice();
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
      out = out.filter(function(x) { return x.fill !== v; });
      if (!busy) render(out.slice(0, 9)); else render([]);
    }).catch(function() { if (n === seq) render([]); });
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
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function(stream) {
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
  /* F1 aperta uma vez: grava até você parar de falar (~1,3 s de silêncio depois da fala).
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
        else if (falou && agora - ultVoz > 1300) { stopMicRecording(); }     // terminou a frase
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
  function alternaPtt() { if (isMicRecording) stopMicRecording(); else startMicRecording(); }
  if (window.api && window.api.onCmdPtt) window.api.onCmdPtt(alternaPtt);
  document.addEventListener('keydown', function(e) {
    if (e.key === 'F1') {   // só chega aqui se o atalho global não pôde ser registrado
      e.preventDefault();
      if (!e.repeat) alternaPtt();
    } else if (e.key === 'Escape' && isMicRecording) {
      micCancela = true; stopMicRecording();
    }
  }, true);

  /* ---- Escuta contínua (wake word "Dudu"): detecta fala por energia, manda cada trecho ao Whisper local;
        o main descarta tudo que não começa com "dudu". Nada é gravado em disco. ---- */
  function ligarWake() {
    if (wakeCtx || !navigator.mediaDevices) return;
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function(stream) {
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
        if (isMicRecording || ttsBusy || busy || wakePend) { reseta(); return; }
        var s = 0; for (var i = 0; i < c.length; i++) s += c[i] * c[i];
        var rms = Math.sqrt(s / c.length), dt = c.length / sr;
        var lim = Math.max(0.02, noise * 3);
        if (!seg) {
          if (rms < lim) noise = noise * 0.95 + rms * 0.05;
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
      if (e.key === 'Enter') {
        e.preventDefault();
        somGlitch(false);
        if (busy) return;
        var cmd = q.value.trim();
        if (!cmd) return;
        busy = true;
        hist.push(cmd);
        cancelarSug();
        q.value = '';
        say('...', false, true);
        
        // Mostrar estado "pensando" enquanto processa
        pose('pensando', 'idle');
        
        if (window.api && window.api.cmdExec) {
          window.api.cmdExec(cmd).then(function(res) {
            busy = false;
            if (micb) micb.classList.remove('listening');
            var isOk = !!(res && !res.error && res.ok !== false);
            somGlitch(isOk);
            q.value = '';
            
            // Troca sprite conforme resultado
            pose(isOk ? 'ok' : 'erro', 'idle');
            
            // Exibe a resposta usando sistema de personagem (balão) ou linha
            // ✓ TTS agora é disparado dentro de say() automaticamente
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
              if (!isPinned && isOk) {
                setTimeout(function() {
                  if (wrap) wrap.classList.add('hidden');   // o balão #bubble some sozinho após o áudio terminar
                }, 1000);
              }
            }, 2000);
            
          }).catch(function(err) {
            busy = false;
            if (micb) micb.classList.remove('listening');
            somGlitch(false);
            q.value = '';
            pose('erro', 'idle');
            say('Erro ao executar comando: ' + (err && err.message || 'desconhecido'), true);
            setTimeout(function() { pose('idle'); }, 2000);
          });
        } else {
          busy = false;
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
           aplicaFora();
           ja = !!look.ja;
           if (look.gv) GV = look.gv;
           fit();
         }
       });
     }
     
     // visual salvo que veio junto com a abertura (index.html já aplicou antes de desenhar)
     if (!themeSet && window.__lookIni) { themeSet = true; aplicaFora(); }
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

