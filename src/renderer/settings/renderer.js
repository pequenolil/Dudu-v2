/* settings/renderer.js — painel de configurações em tempo real */
(function () {
  'use strict';

  var api = window.api;
  /* no estilo da barra (cores, fundo e enfeites do visual escolhido), como as outras janelas de menu */
  try { if (window.estiloJanela) window.estiloJanela(); } catch (_) {}

  /* ---- helpers ---- */
  function $(id) { return document.getElementById(id); }

  /* cfg:get / cfg:toggle / cfg:checkUpdate / cfg:importEnv passam pelo wrapper h() do main e chegam como
   * { ok, data } (ou { ok: false, error }). Antes a tela lia o envelope como se fosse o valor: nada carregava
   * e "Salvar tudo" gravava os valores padrão por cima das suas configurações. */
  function unwrap(r) { return (r && typeof r === 'object' && 'ok' in r && ('data' in r || 'error' in r)) ? (r.ok ? r.data : null) : r; }
  function erroDe(r) { return (r && typeof r === 'object' && r.ok === false) ? (r.error || 'Não funcionou.') : ''; }
  /* modelo de IA por provedor (antes ia sempre para o Gemini, mesmo com Claude/OpenRouter escolhido) */
  var MODELO_KEY = { gemini: 'ai.gemini.model', claude: 'ai.claude.model', openrouter: 'ai.openrouter.model', ollama: 'ai.ollama.modelLarge' };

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
  bindRange('screen-freq', 'screen-freq-val', ' min');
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

  /* ---- microfone: lista os microfones do PC; o escolhido vai para voz.microfone = { id, nome } (vazio = padrão) ---- */
  var micSel = $('mic');
  function listaMics(pedirPermissao) {
    if (!micSel || !navigator.mediaDevices) return;
    var lista = function () { return navigator.mediaDevices.enumerateDevices().then(function (ds) { return ds.filter(function (d) { return d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications'; }); }); };
    lista().then(function (mics) {
      /* sem permissão o Windows/Chromium esconde os nomes: abre o microfone um instante só para ler os nomes */
      if (pedirPermissao && mics.length && !mics[0].label) {
        return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) { s.getTracks().forEach(function (t) { t.stop(); }); return lista(); }).catch(function () { return mics; });
      }
      return mics;
    }).then(function (mics) {
      return Promise.resolve(api && api.invoke ? api.invoke('cfg:get', 'voz.microfone') : null).catch(function () { return null; }).then(function (r) {
        var atual = unwrap(r) || null;
        while (micSel.options.length > 1) micSel.remove(1);
        var achou = false;
        mics.forEach(function (d, i) {
          var o = document.createElement('option');
          o.value = d.deviceId; o.textContent = d.label || ('Microfone ' + (i + 1));
          if (atual && (atual.id === d.deviceId || (atual.nome && atual.nome === d.label))) { o.selected = true; achou = true; }
          micSel.appendChild(o);
        });
        if (atual && !achou && atual.nome) {   // escolhido, mas desconectado agora
          var o = document.createElement('option'); o.value = atual.id || ''; o.textContent = atual.nome + ' (desconectado: usando o padrão)'; o.selected = true; o.dataset.fora = '1';
          micSel.appendChild(o);
        }
      });
    }).catch(function () { /* esperado: sem acesso ao microfone a lista fica só com "Padrão do Windows" */ });
  }
  if (micSel) {
    micSel.addEventListener('change', function () {
      var o = micSel.options[micSel.selectedIndex];
      var v = micSel.value ? { id: micSel.value, nome: o.dataset.fora ? o.textContent.replace(/ \(desconectado.*$/, '') : o.textContent } : null;
      salva({ 'voz.microfone': v }, v ? 'Microfone: ' + v.nome + ' ✓' : 'Microfone: padrão do Windows ✓');
    });
    $('mic-atualiza').addEventListener('click', function () { listaMics(true); });
    listaMics(true);
  }

  /* ---- carregar config atual ---- */
  function loadConfig() {
    if (!api || !api.invoke) return;
    api.invoke('cfg:get').then(function (r) {
      var cfg = unwrap(r);
      if (!cfg) return;
      if (cfg.screenFreq)   $('screen-freq').value = cfg.screenFreq;
      if (cfg.talkCooldown) $('cooldown').value    = cfg.talkCooldown;
      if (cfg.ttsVolume != null) $('volume').value = cfg.ttsVolume;
      if (cfg.ttsProvider) { ttsSel.value = cfg.ttsProvider === 'eleven' ? 'elevenlabs' : cfg.ttsProvider; onTtsChange(); }
      if (cfg.aiProvider)   $('ai-provider').value = cfg.aiProvider;
      mostraModelo();
      // Voice IDs — carrega direto via cfg:get para não expor chaves secretas
      api.invoke('cfg:get', 'tts.fish.voiceId').then(function (v) {
        v = unwrap(v);
        if (v && typeof v === 'string') $('fish-voice-id').value = v;
      }).catch(function () {});
      api.invoke('cfg:get', 'tts.eleven.voiceId').then(function (v) {
        v = unwrap(v);
        if (v && typeof v === 'string') $('eleven-voice-id').value = v;
      }).catch(function () {});
      // atualiza outputs
      $('screen-freq-val').value = $('screen-freq').value + ' min';
      $('cooldown-val').value = $('cooldown').value + 's';
      $('volume-val').value = $('volume').value + '%';
    }).catch(function () {});
  }
  /* campo "Modelo" mostra o modelo salvo do provedor escolhido (vazio = padrão) */
  /* "Pegar a chave no site": cada provedor tem a sua página (Automático não precisa de chave própria) */
  var LINK_CHAVE = { gemini: ['gemini', 'Pegar a chave do Gemini (Google AI Studio) ↗'], claude: ['claude', 'Pegar a chave do Claude (Anthropic) ↗'], openrouter: ['openrouter', 'Pegar a chave do OpenRouter ↗'], ollama: ['ollama', 'Baixar o Ollama (roda no PC, sem chave) ↗'] };
  function mostraLinkChave() {
    var l = LINK_CHAVE[$('ai-provider').value], b = $('ai-abrir-chave');
    b.classList.toggle('hidden', !l);
    if (l) { b.setAttribute('data-link', l[0]); b.textContent = l[1]; }
  }
  function mostraModelo() {
    mostraLinkChave();
    var k = MODELO_KEY[$('ai-provider').value];
    if (!k) { $('ai-model').value = ''; $('ai-model').disabled = true; return; }
    $('ai-model').disabled = false;
    api.invoke('cfg:get', k).then(function (v) { v = unwrap(v); $('ai-model').value = typeof v === 'string' ? v : ''; }).catch(function () {});
  }
  $('ai-provider').addEventListener('change', mostraModelo);
  mostraLinkChave();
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

  /* salva e mostra o resultado de verdade (antes "salvo ✓" aparecia mesmo quando o main recusava) */
  function salva(payload, okMsg, depois) {
    return api.invoke('cfg:toggle', payload).then(function (r) {
      var e = erroDe(r);
      if (e) { status('✗ ' + e, 'err'); return false; }
      status(okMsg, 'ok');
      if (depois) depois();
      return true;
    }).catch(function (e) { status('Erro: ' + e.message, 'err'); return false; });
  }

  /* ---- salvar chave Fish Audio ---- */
  $('fish-save').addEventListener('click', function () {
    var key = $('fish-key').value.trim();
    if (!key) { status('Cole a chave antes de salvar.', 'err'); return; }
    api.invoke('fish:chave', key).then(function () {
      status('Chave Fish Audio salva ✓ Testando…', 'ok');
      $('fish-key').value = '';
      testar('fish', $('fish-test'));   // já confere na hora: se der errado, a mensagem diz o porquê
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

  /* voz local (28/12): exportar / importar as amostras do XTTS e criar a mesma voz no Fish */
  function vozLocal(canal, btn, depois) {
    if (!btn) return;
    btn.addEventListener('click', function () {
      btn.disabled = true; if (canal === 'voz:fishCriar') status('Mandando as amostras para o Fish… (pode levar um minuto)', 'ok');
      api.invoke(canal).then(function (r) { r = unwrap(r); btn.disabled = false; if (r && r.cancelado) return; status((r && r.ok ? '✓ ' : '✗ ') + ((r && r.msg) || 'Não deu certo.'), r && r.ok ? 'ok' : 'err'); if (r && r.ok && depois) depois(r); })
        .catch(function (e) { btn.disabled = false; status('Erro: ' + e.message, 'err'); });
    });
  }
  vozLocal('voz:exportar', $('voz-exportar'));
  vozLocal('voz:importar', $('voz-importar'));
  vozLocal('voz:fishCriar', $('voz-fish-criar'), function (r) { if (r.id) $('fish-voice-id').value = r.id; });
  if ($('voz-local-info') && api && api.invoke) api.invoke('voz:localInfo').then(function (r) { r = unwrap(r); if (r && r.ok) $('voz-local-info').textContent = (r.xtts ? r.n + ' amostra(s) em ' + r.pasta : 'XTTS não instalado neste PC (' + r.pasta + ')') + '. O pacote não leva chaves.'; }).catch(function () { /* esperado: Du-Du sem o módulo da voz local (antes do F6) */ });
  /* vozes prontas (28/12): escolher uma preenche o ID e já salva */
  if ($('fish-voice-pronta')) $('fish-voice-pronta').addEventListener('change', function () {
    if (!this.value) return; $('fish-voice-id').value = this.value; this.value = ''; $('fish-voice-save').click();
  });
  /* ---- salvar Fish Audio Voice ID ---- */
  $('fish-voice-save').addEventListener('click', function () {
    var vid = $('fish-voice-id').value.replace(/[\s​-‍﻿]+/g, '');
    // vazio = volta para a voz padrão; aceita o endereço inteiro da voz (fish.audio/m/<id>): fica só o ID de 32 caracteres
    if (vid) {
      var m = vid.match(/[0-9a-f]{32}/i);
      if (m) { vid = m[0].toLowerCase(); $('fish-voice-id').value = vid; }
      else { status('Isso não parece um Voice ID do Fish. Cole o endereço da voz (fish.audio/m/…) ou o ID de 32 letras e números.', 'err'); return; }
    }
    salva({ 'tts.fish.voiceId': vid }, vid ? 'Voice ID salvo ✓ Testando…' : 'Voltei para a voz padrão ✓ Testando…', function () {
      if (!vid) api.invoke('cfg:get', 'tts.fish.voiceId').then(function (x) {
        x = unwrap(x);
        if (typeof x === 'string') $('fish-voice-id').value = x;
      }).catch(function () {});
      testar('fish', $('fish-test'));
    });
  });

  /* ---- salvar ElevenLabs Voice ID ---- */
  $('eleven-voice-save').addEventListener('click', function () {
    var vid = $('eleven-voice-id').value.trim();
    if (!vid) { status('Cole o Voice ID antes de salvar.', 'err'); return; }
    salva({ 'tts.eleven.voiceId': vid }, 'ElevenLabs Voice ID salvo ✓');
  });


  /* ---- IAs grátis (Groq, Cerebras, NVIDIA): vão na frente da cadeia ---- */
  ['groq', 'cerebras', 'nvidia'].forEach(function (p) {
    function mostra() {
      api.invoke('cfg:get', 'ai.' + p + '.key').then(function (v) { v = unwrap(v); $('livre-' + p + '-st').textContent = v ? '✓ chave salva' : 'sem chave'; }).catch(function () {});
    }
    $('livre-' + p + '-save').addEventListener('click', function () {
      var k = $('livre-' + p + '-key').value.trim();
      if (!k) { status('Cole a chave antes de salvar.', 'err'); return; }
      var payload = {}; payload['ai.' + p + '.key'] = k;
      salva(payload, 'Chave salva ✓ Testando…', function () { $('livre-' + p + '-key').value = ''; mostra(); testar(p, $('livre-' + p + '-test')); });
    });
    $('livre-' + p + '-test').addEventListener('click', function () { testar(p, this); });
    if (api && api.invoke) mostra();
  });
  if (api && api.invoke) api.invoke('cfg:get', 'ai.livres').then(function (v) { v = unwrap(v); $('livres-on').checked = v !== false; }).catch(function () {});
  if (api && api.invoke) api.invoke('cfg:get', 'voz.nuvem').then(function (v) { v = unwrap(v); $('voz-nuvem').checked = v !== false; }).catch(function () {});
  if (api && api.invoke) api.invoke('cfg:get', 'arrastar.borda').then(function (v) { v = unwrap(v); $('arr-borda').value = ['direita', 'esquerda', 'desligado'].indexOf(v) >= 0 ? v : 'direita'; }).catch(function () {});
  if (api && api.invoke) api.invoke('cfg:get', 'arrastar.mascote').then(function (v) { v = unwrap(v); $('arr-mascote').checked = v !== false; }).catch(function () {});
  $('arr-borda').addEventListener('change', function () {
    var v = this.value;
    salva({ 'arrastar.borda': v }, v === 'desligado' ? 'Borda de arrastar desligada ✓' : 'Borda de arrastar: ' + (v === 'direita' ? 'direita' : 'esquerda') + ' ✓');
  });
  if (api && api.invoke) api.invoke('cfg:get', 'arrastar.noNavegador').then(function (v) { v = unwrap(v); $('arr-nav').value = v === 'extensao' ? 'extensao' : 'dudu'; }).catch(function () {});
  $('arr-nav').addEventListener('change', function () {
    salva({ 'arrastar.noNavegador': this.value }, this.value === 'extensao' ? 'No navegador: painel da extensão ✓' : 'No navegador: painel do Du-Du ✓');
  });
  if (api && api.invoke) api.invoke('cfg:get', 'arrastar.sons').then(function (v) { v = unwrap(v); $('arr-sons').checked = v !== false; }).catch(function () {});
  $('arr-sons').addEventListener('change', function () { salva({ 'arrastar.sons': this.checked }, this.checked ? 'Sons do arrastar ✓' : 'Arrastar sem som ✓'); });
  $('arr-mascote').addEventListener('change', function () {
    salva({ 'arrastar.mascote': this.checked }, this.checked ? 'Arrastar para o mascote ✓' : 'Mascote não abre mais as pastas ✓');
  });
  $('voz-nuvem').addEventListener('change', function () {
    salva({ 'voz.nuvem': this.checked }, this.checked ? 'Voz pela Groq ✓ (precisa da chave da Groq)' : 'Voz só no PC ✓');
  });
  $('livres-on').addEventListener('change', function () {
    salva({ 'ai.livres': this.checked }, this.checked ? 'IAs grátis primeiro ✓' : 'IAs grátis desligadas ✓');
  });

  /* ---- salvar chave IA ---- */
  $('ai-save').addEventListener('click', function () {
    var key   = $('ai-key').value.trim();
    var prov  = $('ai-provider').value;
    if (prov === 'auto' || prov === 'ollama') { status('Escolha Claude, Gemini ou OpenRouter para salvar uma chave.', 'err'); return; }
    if (!key) { status('Cole a chave antes de salvar.', 'err'); return; }
    var payload = { 'ai.provider': prov };   // salvar a chave também escolhe o provedor
    payload['ai.' + prov + '.key'] = key;
    salva(payload, 'Chave ' + prov + ' salva ✓ Testando…', function () {
      $('ai-key').value = '';
      testar(prov, $('ai-test'));
    });
  });


  /* ---- salvar Discord Webhook ---- */
  $('webhook-save').addEventListener('click', function () {
    var webhook = $('discord-webhook').value.trim();
    if (!webhook) { status('Cole o URL do Webhook antes de salvar.', 'err'); return; }
    if (!/^https:\/\/(?:discord\.com\/api\/webhooks\/|[\w.-]+\.workers\.dev\/?)/.test(webhook)) { status('URL de webhook inválida.', 'err'); return; }
    salva({ 'feedback.discordWebhook': webhook }, 'Webhook salvo ✓', function () { $('discord-webhook').value = ''; });
  });
  /* ---- salvar tudo ---- */
  $('btn-save-all').addEventListener('click', function () {
    var prov = $('ai-provider').value;
    var cfg = {
      screenFreq:   parseInt($('screen-freq').value, 10),
      talkCooldown: parseInt($('cooldown').value,    10),
      ttsVolume:    parseInt($('volume').value,       10),
      ttsProvider:  $('tts-provider').value,
      aiProvider:   prov
    };
    /* modelo: só grava se você escreveu algo, e no provedor escolhido (vazio = modelo padrão; antes gravava ''
     * no Gemini e ele parava de responder) */
    var modelo = $('ai-model').value.trim();
    if (modelo && MODELO_KEY[prov]) cfg[MODELO_KEY[prov]] = modelo;
    salva(cfg, 'Configurações salvas ✓');
  });

  /* ---- importar chaves das variáveis de ambiente (DUDU_GEMINI_KEY, DUDU_FISH_KEY…) ---- */
  $('btn-import-env').addEventListener('click', function () {
    api.invoke('cfg:importEnv').then(function (r) {
      var e = erroDe(r);
      if (e) { status('✗ ' + e, 'err'); return; }
      var lista = unwrap(r) || [];
      if (lista.length) status('Importei ' + lista.length + ' chave(s) das variáveis de ambiente ✓', 'ok');
      else status('Nenhuma variável DUDU_* nova encontrada (ex.: DUDU_GEMINI_KEY, DUDU_FISH_KEY).', '');
    }).catch(function (e) { status('Erro: ' + e.message, 'err'); });
  });

  /* ---- sites para pegar as chaves: o main só abre páginas conhecidas (manda o apelido, nunca a URL) ---- */
  Array.prototype.forEach.call(document.querySelectorAll('[data-link]'), function (b) {
    b.addEventListener('click', function () {
      var id = b.getAttribute('data-link');
      if (id) api.invoke('link:abrir', id).catch(function () { status('Não consegui abrir o site.', 'err'); });
    });
  });

  /* ---- verificar atualizações ---- */
  $('btn-check-update').addEventListener('click', function () {
    status('Verificando…', '');
    api.invoke('cfg:checkUpdate').then(function (r) {
      var e = erroDe(r);
      r = unwrap(r) || {};
      if (e || r.error) status('Não consegui verificar agora' + (/not available/i.test(String(r.error || e)) ? ' (só funciona no Du-Du instalado).' : ': ' + String(r.error || e).slice(0, 80)), 'err');
      else if (r.hasUpdate) status('Nova versão disponível: ' + r.version + '. Ela baixa sozinha e eu aviso quando estiver pronta.', 'ok');
      else status('Du-Du está atualizado ✓', 'ok');
    }).catch(function (e) { status('Erro: ' + e.message, 'err'); });
  });

  /* ---- fechar janela ---- */
  /* fecha ESTA janela (o main só esconde, para abrir rápido depois). Antes mandava 'win:hide', que escondia a barra de comando. */
  $('btn-close').addEventListener('click', function () {
    window.close();
  });

})();
