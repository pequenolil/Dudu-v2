/* onboarding/renderer.js — tela de boas-vindas para cadastro de chaves via safeStorage */
(function () {
  'use strict';

  var api = window.api;

  /* ---- helpers ---- */
  function $(id) { return document.getElementById(id); }

  var PASSOS = ['step-welcome', 'step-ai', 'step-tts', 'step-done'];
  function progresso(id) {
    var k = PASSOS.indexOf(id), is = document.querySelectorAll('#prog i');
    for (var i = 0; i < is.length; i++) { is[i].className = i < k ? 'feito' : i === k ? 'agora' : ''; }
  }
  function goTo(id) {
    document.querySelectorAll('.step').forEach(function (s) { s.classList.remove('active'); });
    var el = $(id);
    if (el) {
      el.classList.add('active');
      progresso(id);
      /* foco no primeiro campo (ou no botão principal): dá para ir só no teclado */
      setTimeout(function () { var f = el.querySelector('input:not([type=hidden]), .btn-primary'); if (f && f.offsetParent) { try { f.focus(); } catch (_) {} } }, 60);
    }
  }
  progresso('step-welcome');
  /* Enter num campo = botão principal do passo */
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !e.target || e.target.tagName !== 'INPUT') return;
    var passo = e.target.closest('.step'), b = passo && passo.querySelector('.btn-primary');
    if (b && !b.disabled) { e.preventDefault(); b.click(); }
  });

  /* ---- mostrar/ocultar campo de chave por provedor ---- */
  var aiProv  = $('ai-provider');
  var ttsProv = $('tts-provider');

  /* site para pegar a chave de cada provedor (o main só abre páginas conhecidas) */
  var LINK_CHAVE = { claude: 'Pegar a chave do Claude (Anthropic) ↗', gemini: 'Pegar a chave do Gemini (Google AI Studio) ↗', openrouter: 'Pegar a chave do OpenRouter ↗' };
  function onAiChange() {
    var noKey = aiProv.value === 'ollama';
    $('ai-key-wrap').style.display = noKey ? 'none' : '';
    if (LINK_CHAVE[aiProv.value]) $('ai-abrir-chave').textContent = LINK_CHAVE[aiProv.value];
  }
  $('ai-abrir-chave').addEventListener('click', function () { api.invoke('link:abrir', aiProv.value).catch(function () {}); });
  function onTtsChange() {
    var noKey = ttsProv.value === 'xtts';
    $('tts-key-wrap').style.display = noKey ? 'none' : '';
    $('fish-ajuda').classList.toggle('hidden', ttsProv.value !== 'fish');   // tutorial só para o Fish
  }
  aiProv.addEventListener('change', onAiChange);
  ttsProv.addEventListener('change', onTtsChange);
  onAiChange();
  onTtsChange();

  /* ---- tutorial da voz: abre a página de chaves do Fish no navegador ---- */
  $('fish-abrir').addEventListener('click', function () {
    api.invoke('link:abrir', 'fish-chave').catch(function () {});
  });

  /* ---- vídeo de apresentação: clique pausa/continua; para quando sai das boas-vindas ---- */
  var video = $('apresentacao');
  if (video) {
    video.addEventListener('click', function () { if (video.paused) { video.play().catch(function () {}); } else { video.pause(); } });
    video.addEventListener('error', function () { video.style.display = 'none'; });   // sem o arquivo: só some
  }

  /* ---- estado guardado durante a sessão ---- */
  var saved = { ai: false, tts: false };

  /* ---- Passo 1: Welcome → IA ---- */
  $('btn-start').addEventListener('click', function () { if (video) { video.pause(); } goTo('step-ai'); });

  /* ---- Passo 2: IA ---- */
  $('ai-next').addEventListener('click', function () {
    var key  = $('ai-key').value.trim();
    var prov = aiProv.value;
    if (prov !== 'ollama' && !key) {
      $('ai-key').focus();
      $('ai-key').style.borderColor = 'var(--salmon)';
      setTimeout(function () { $('ai-key').style.borderColor = ''; }, 1500);
      return;
    }
    /* grava também QUAL provedor foi escolhido (antes só a chave: com Ollama, nada era gravado) */
    if (!key) { api.invoke('cfg:toggle', 'ai.provider', prov).catch(function () {}); }
    if (key) {
      var pay = { 'ai.provider': prov }; pay['ai.' + prov + '.key'] = key.replace(/[\s\u200B-\u200D\uFEFF]+/g, '');
      api.invoke('cfg:toggle', pay).then(function () {
        saved.ai = true;
        $('ai-key').value = '';
        goTo('step-tts');
      }).catch(function () {
        // mesmo com erro, avança (pode não ter backend ainda)
        goTo('step-tts');
      });
    } else {
      goTo('step-tts');
    }
  });

  $('ai-skip').addEventListener('click', function () { goTo('step-tts'); });

  /* ---- Passo 3: TTS ---- */
  $('tts-back').addEventListener('click', function () { goTo('step-ai'); });
  $('tts-skip').addEventListener('click', function () { goTo('step-done'); });

  /* Fish: testa a chave na hora (sintetiza "oi"). Se falhar, mostra o motivo e deixa seguir no 2º clique. */
  var testeFalhou = false;
  function mostraTeste(msg, ok) {
    var el = $('tts-teste');
    el.textContent = msg || '';
    el.style.color = ok ? 'var(--neon)' : 'var(--salmon)';
    el.style.opacity = '1';
  }

  $('tts-next').addEventListener('click', function () {
    var key  = $('tts-key').value.replace(/[\s\u200B-\u200D\uFEFF]+/g, '');   // espaço colado junto quebrava a chave
    var prov = ttsProv.value;
    function finish() { goTo('step-done'); }
    if (!key && testeFalhou) { finish(); return; }   // já mostrou o erro: segue mesmo assim (dá pra corrigir em Configurações)
    if (prov !== 'xtts' && !key) {
      $('tts-key').focus();
      $('tts-key').style.borderColor = 'var(--salmon)';
      setTimeout(function () { $('tts-key').style.borderColor = ''; }, 1500);
      return;
    }
    if (!key) { api.invoke('cfg:toggle', 'ttsProvider', prov).catch(function () {}); finish(); return; }
    var chan = prov === 'elevenlabs' ? 'eleven:chave' : 'fish:chave';
    api.invoke('cfg:toggle', 'ttsProvider', prov).catch(function () {});   // grava o provedor escolhido (ElevenLabs ficava ignorado)
    api.invoke(chan, key).then(function () {
      saved.tts = true;
      $('tts-key').value = '';
      if (prov !== 'fish') { finish(); return; }
      $('tts-next').disabled = true;
      mostraTeste('Testando a voz…', true);
      return api.invoke('cfg:testarChave', 'fish').then(function (r) {
        r = (r && typeof r === 'object' && 'data' in r) ? r.data : r;
        $('tts-next').disabled = false;
        if (r && r.ok) { mostraTeste('✓ A voz funcionou!', true); setTimeout(finish, 700); return; }
        testeFalhou = true;
        try { document.querySelector('#fish-ajuda > .field-hint').style.display = 'none'; } catch (_) {}   // abre espaço para a mensagem
        mostraTeste('✗ ' + ((r && r.msg) || 'Não funcionou.') + ' Cole a chave de novo, ou clique em Próximo para seguir assim.', false);
      });
    }).catch(function () { $('tts-next').disabled = false; finish(); });
  });

  /* ---- Passo 4: Concluído ---- */
  $('btn-finish').addEventListener('click', function () {
    // salva _onboarded, fecha onboarding e abre command + companion
    api.invoke('onboarding:done').catch(function () {});
  });

})();
