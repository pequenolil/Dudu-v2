/* settings/renderer.js — painel de configurações em tempo real */
(function () {
  'use strict';

  var api = window.api;

  /* ---- helpers ---- */
  function $(id) { return document.getElementById(id); }

  function status(msg, type) {
    var el = $('status-msg');
    el.textContent = msg;
    el.className = type || '';
    clearTimeout(status._t);
    if (msg) status._t = setTimeout(function () { el.textContent = ''; el.className = ''; }, 3500);
  }

  /* ---- ranges: atualizar output em tempo real ---- */
  function bindRange(rangeId, outputId, suffix) {
    var r = $(rangeId), o = $(outputId);
    function upd() { o.value = r.value + suffix; }
    r.addEventListener('input', upd);
    upd();
  }
  bindRange('screen-freq', 'screen-freq-val', 's');
  bindRange('screen-pct',  'screen-pct-val',  '%');
  bindRange('cooldown',    'cooldown-val',     's');
  bindRange('volume',      'volume-val',       '%');

  /* ---- mostrar/ocultar campo de chave por provedor TTS ---- */
  var ttsSel = $('tts-provider');
  function onTtsChange() {
    var v = ttsSel.value;
    $('fish-key-field').classList.toggle('hidden', v !== 'fish');
    $('fish-voice-field').classList.toggle('hidden', v !== 'fish');
    $('eleven-key-field').classList.toggle('hidden', v !== 'elevenlabs');
    $('eleven-voice-field').classList.toggle('hidden', v !== 'elevenlabs');
  }
  ttsSel.addEventListener('change', onTtsChange);
  onTtsChange();

  /* ---- carregar config atual ---- */
  function loadConfig() {
    if (!api || !api.invoke) return;
    api.invoke('cfg:get').then(function (cfg) {
      if (!cfg) return;
      if (cfg.screenFreq)  $('screen-freq').value = cfg.screenFreq;
      if (cfg.screenPct)   $('screen-pct').value  = cfg.screenPct;
      if (cfg.talkCooldown) $('cooldown').value   = cfg.talkCooldown;
      if (cfg.ttsVolume)   $('volume').value       = cfg.ttsVolume;
      if (cfg.ttsProvider) { ttsSel.value = cfg.ttsProvider; onTtsChange(); }
      if (cfg.aiProvider)  $('ai-provider').value  = cfg.aiProvider;
      if (cfg.aiModel)     $('ai-model').value     = cfg.aiModel;
      // Voice IDs — carrega direto via cfg:get para não expor chaves secretas
      api.invoke('cfg:get', 'tts.fish.voiceId').then(function (v) {
        if (v && typeof v === 'string') $('fish-voice-id').value = v;
      }).catch(function () {});
      api.invoke('cfg:get', 'tts.eleven.voiceId').then(function (v) {
        if (v && typeof v === 'string') $('eleven-voice-id').value = v;
      }).catch(function () {});
      // atualiza outputs
      ['screen-freq', 'screen-pct', 'cooldown', 'volume'].forEach(function (id) {
        var r = $(id), o = $(id + '-val');
        if (o) { var sfx = id === 'screen-pct' ? '%' : 's'; if (id === 'volume') sfx = '%'; o.value = r.value + sfx; }
      });
      $('volume-val').value = $('volume').value + '%';
    }).catch(function () {});
  }
  loadConfig();

  /* ---- F4: botões "Testar" (usam a chave JÁ SALVA; salve antes de testar) ---- */
  function testar(prov, btn) {
    if (!api || !api.invoke) return;
    if (btn) btn.disabled = true;
    status('Testando ' + prov + '…', '');
    api.invoke('cfg:testarChave', prov).then(function (r) {
      r = (r && typeof r === 'object' && 'data' in r) ? r.data : r;
      if (r && r.ok) status('✓ ' + r.msg, 'ok');
      else status('✗ ' + ((r && r.msg) || 'Não funcionou.'), 'err');
    }).catch(function (e) { status('✗ ' + e.message, 'err'); })
      .then(function () { if (btn) btn.disabled = false; });
  }
  $('fish-test').addEventListener('click', function () { testar('fish', this); });
  $('eleven-test').addEventListener('click', function () { testar('eleven', this); });
  $('ai-test').addEventListener('click', function () { testar($('ai-provider').value || 'auto', this); });

  /* ---- salvar chave Fish Audio ---- */
  $('fish-save').addEventListener('click', function () {
    var key = $('fish-key').value.trim();
    if (!key) { status('Cole a chave antes de salvar.', 'err'); return; }
    api.invoke('fish:chave', key).then(function () {
      status('Chave Fish Audio salva ✓', 'ok');
      $('fish-key').value = '';
    }).catch(function (e) { status('Erro: ' + e.message, 'err'); });
  });

  /* ---- salvar chave ElevenLabs ---- */
  $('eleven-save').addEventListener('click', function () {
    var key = $('eleven-key').value.trim();
    if (!key) { status('Cole a chave antes de salvar.', 'err'); return; }
    api.invoke('eleven:chave', key).then(function () {
      status('Chave ElevenLabs salva ✓', 'ok');
      $('eleven-key').value = '';
    }).catch(function (e) { status('Erro: ' + e.message, 'err'); });
  });

  /* ---- tutorial da voz: páginas do Fish no navegador ---- */
  $('fish-abrir-chave').addEventListener('click', function () { api.invoke('link:abrir', 'fish-chave').catch(function () {}); });
  $('fish-abrir-vozes').addEventListener('click', function () { api.invoke('link:abrir', 'fish-vozes').catch(function () {}); });

  /* ---- salvar Fish Audio Voice ID ---- */
  $('fish-voice-save').addEventListener('click', function () {
    var vid = $('fish-voice-id').value.trim();
    if (!vid) { status('Cole o Voice ID antes de salvar.', 'err'); return; }
    // aceita o endereço inteiro da voz (fish.audio/m/<id>): fica só o ID de 32 caracteres
    var m = vid.match(/[0-9a-f]{32}/i);
    if (m) { vid = m[0].toLowerCase(); $('fish-voice-id').value = vid; }
    else { status('Isso não parece um Voice ID do Fish (32 letras e números).', 'err'); return; }
    api.invoke('cfg:toggle', { 'tts.fish.voiceId': vid }).then(function () {
      status('Fish Audio Voice ID salvo ✓', 'ok');
    }).catch(function (e) { status('Erro: ' + e.message, 'err'); });
  });

  /* ---- salvar ElevenLabs Voice ID ---- */
  $('eleven-voice-save').addEventListener('click', function () {
    var vid = $('eleven-voice-id').value.trim();
    if (!vid) { status('Cole o Voice ID antes de salvar.', 'err'); return; }
    api.invoke('cfg:toggle', { 'tts.eleven.voiceId': vid }).then(function () {
      status('ElevenLabs Voice ID salvo ✓', 'ok');
    }).catch(function (e) { status('Erro: ' + e.message, 'err'); });
  });

  /* ---- salvar chave IA ---- */
  $('ai-save').addEventListener('click', function () {
    var key   = $('ai-key').value.trim();
    var prov  = $('ai-provider').value;
    if (!key) { status('Cole a chave antes de salvar.', 'err'); return; }
    // reutiliza canais existentes; ai:parse não persiste chave — usamos cfg:toggle
    var payload = {};
     // Also set the provider when saving a key
     payload['ai.provider'] = prov;

    payload['ai.' + prov + '.key'] = key;
    api.invoke('cfg:toggle', payload).then(function () {
      status('Chave ' + prov + ' salva ✓', 'ok');
      $('ai-key').value = '';
    }).catch(function (e) { status('Erro: ' + e.message, 'err'); });
  });


  /* ---- salvar Discord Webhook ---- */
  $('webhook-save').addEventListener('click', function () {
    var webhook = $('discord-webhook').value.trim();
    if (!webhook) { status('Cole o URL do Webhook antes de salvar.', 'err'); return; }
    if (!webhook.startsWith('https://discord.com/api/webhooks/')) { status('URL de webhook inválida.', 'err'); return; }
    api.invoke('cfg:toggle', { 'feedback.discordWebhook': webhook }).then(function () {
      status('Discord Webhook salvo ✓', 'ok');
      $('discord-webhook').value = '';
    }).catch(function (e) { status('Erro: ' + e.message, 'err'); });
  });
  /* ---- salvar tudo ---- */
  $('btn-save-all').addEventListener('click', function () {
    var cfg = {
      screenFreq:   parseInt($('screen-freq').value, 10),
      screenPct:    parseInt($('screen-pct').value,  10),
      talkCooldown: parseInt($('cooldown').value,    10),
      ttsVolume:    parseInt($('volume').value,       10),
      ttsProvider:  $('tts-provider').value,
      aiProvider:   $('ai-provider').value,
      aiModel:      $('ai-model').value.trim()
    };
    api.invoke('cfg:toggle', cfg).then(function () {
      status('Configurações salvas ✓', 'ok');
    }).catch(function (e) { status('Erro ao salvar: ' + e.message, 'err'); });
  });

  /* ---- importar .env ---- */
  $('btn-import-env').addEventListener('click', function () {
    // abre diálogo nativo via canal dedicado (implementado no ipc-registry)
    api.invoke('cfg:importEnv').then(function (r) {
      if (r && r.ok) status('Arquivo .env importado ✓', 'ok');
      else if (r && r.cancelled) status('Cancelado.', '');
      else status('Falha ao importar.', 'err');
    }).catch(function () { status('cfg:importEnv não disponível ainda.', 'err'); });
  });

  /* ---- verificar atualizações ---- */
  $('btn-check-update').addEventListener('click', function () {
    status('Verificando…', '');
    api.invoke('cfg:checkUpdate').then(function (r) {
      if (r && r.upToDate) status('Du-Du está atualizado ✓', 'ok');
      else if (r && r.version) status('Nova versão disponível: ' + r.version, 'ok');
      else status('cfg:checkUpdate não disponível ainda.', 'err');
    }).catch(function () { status('cfg:checkUpdate não disponível ainda.', 'err'); });
  });

  /* ---- fechar janela ---- */
  $('btn-close').addEventListener('click', function () {
    api.send('win:hide');
  });

})();
