/* onboarding/renderer.js — tela de boas-vindas para cadastro de chaves via safeStorage */
(function () {
  'use strict';

  var api = window.api;

  /* ---- helpers ---- */
  function $(id) { return document.getElementById(id); }

  function goTo(id) {
    document.querySelectorAll('.step').forEach(function (s) { s.classList.remove('active'); });
    var el = $(id);
    if (el) { el.classList.add('active'); }
  }

  /* ---- mostrar/ocultar campo de chave por provedor ---- */
  var aiProv  = $('ai-provider');
  var ttsProv = $('tts-provider');

  function onAiChange() {
    var noKey = aiProv.value === 'ollama';
    $('ai-key-wrap').style.display = noKey ? 'none' : '';
  }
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

  /* ---- estado guardado durante a sessão ---- */
  var saved = { ai: false, tts: false };

  /* ---- Passo 1: Welcome → IA ---- */
  $('btn-start').addEventListener('click', function () { goTo('step-ai'); });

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
    if (key) {
      api.invoke('cfg:toggle', 'ai.' + prov + '.key', key).then(function () {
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

  $('tts-next').addEventListener('click', function () {
    var key  = $('tts-key').value.trim();
    var prov = ttsProv.value;
    if (prov !== 'xtts' && !key) {
      $('tts-key').focus();
      $('tts-key').style.borderColor = 'var(--salmon)';
      setTimeout(function () { $('tts-key').style.borderColor = ''; }, 1500);
      return;
    }
    function finish() { goTo('step-done'); }
    if (key) {
      var chan = prov === 'elevenlabs' ? 'eleven:chave' : 'fish:chave';
      api.invoke(chan, key).then(function () {
        saved.tts = true;
        $('tts-key').value = '';
        finish();
      }).catch(finish);
    } else {
      finish();
    }
  });

  /* ---- Passo 4: Concluído ---- */
  $('btn-finish').addEventListener('click', function () {
    // salva _onboarded, fecha onboarding e abre command + companion
    api.invoke('onboarding:done').catch(function () {});
  });

})();
