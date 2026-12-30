/* Sons dos programas do Du-Du (27/12, pedido do Lucas: "tipos diferentes de som, tipo máquina de escrever e afins,
 * nos programas, com a opção de mutar"). Tudo sintetizado na hora (Web Audio), sem arquivo de som.
 *
 * Pacotes: auto (segue o estilo da barra), suave, maquina (máquina de escrever: tec seco, "ding" e o carro voltando no
 * Enter), mecanico (teclado mecânico), madeira, bolha, chip (8-bit), papel, mudo.
 * Tipos: passa (passar por cima), clique, abre, fecha, tecla, enter, apaga, erro.
 *
 * Num programa: <script src="../shared/sons-ui.js" data-prog="galeria" data-auto="1"></script>
 *   data-auto="1": cliques em botões e digitação em campos tocam sozinhos.
 * Configurações → Sons dos programas: pacote, volume, mudo geral e mudo por programa (config sons.ui).
 * Na roda: window.SonsUI.toca('passa', i). */
(function () {
  'use strict';
  var eu = document.currentScript, PROG = (eu && eu.dataset.prog) || '', AUTO = !!(eu && eu.dataset.auto);
  var CFG = { pacote: 'auto', volume: 0.6, mudo: false, programas: {} }, AC = null, ultimo = 0;
  function ler() {
    try {
      if (!window.api || !window.api.sonsUI) return;
      window.api.sonsUI.ler().then(function (c) { if (c && typeof c === 'object') CFG = Object.assign(CFG, c); }).catch(function () { /* esperado: versão sem a config */ });
    } catch (e) { /* esperado: fora do Du-Du */ }
  }
  ler(); window.addEventListener('focus', ler);
  function ligado() { return !CFG.mudo && CFG.pacote !== 'mudo' && !(PROG && CFG.programas && CFG.programas[PROG] === false); }
  var FAM = { aero: 'bolha', oasis: 'bolha', prata: 'mecanico', w7: 'bolha', vidro: 'bolha', liquido: 'bolha', frutiger: 'bolha', cyber: 'chip', gameboy: 'chip', pixel: 'chip', vhs: 'chip', metro: 'madeira', asfalto: 'madeira', papel: 'papel', jojo: 'papel', p5: 'maquina', bocchi: 'mecanico' };
  function pacote() {
    if (CFG.pacote && CFG.pacote !== 'auto') return CFG.pacote;
    var s = document.documentElement.getAttribute('data-sty') || ''; return FAM[s] || 'suave';
  }
  function ctx() { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); return AC; }
  function vol(v) { return v * Math.max(0, Math.min(1, +CFG.volume || 0)); }
  function nota(f, ini, dur, tipo, v, desliza) {
    var a = ctx(), t = a.currentTime + ini, o = a.createOscillator(), g = a.createGain();
    o.type = tipo; o.frequency.setValueAtTime(f, t); if (desliza) o.frequency.exponentialRampToValueAtTime(f * desliza, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol(v)), t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function ruido(ini, dur, v, f, q, tipoF) {
    var a = ctx(), t = a.currentTime + ini, n = Math.max(1, Math.floor(a.sampleRate * dur)), b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
    var s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain();
    s.buffer = b; fl.type = tipoF || 'bandpass'; fl.frequency.value = f; fl.Q.value = q || 1; g.gain.value = vol(v);
    s.connect(fl); fl.connect(g); g.connect(a.destination); s.start(t);
  }
  var PENTA = [0, 2, 4, 7, 9, 12, 14, 16];
  var PAC = {
    suave: function (t, i) {
      var f = 620 * Math.pow(2, PENTA[(i || 0) % 8] / 12);
      if (t === 'passa') nota(f, 0, 0.05, 'sine', 0.035);
      else if (t === 'tecla') nota(900 + Math.random() * 120, 0, 0.025, 'sine', 0.02);
      else if (t === 'abre' || t === 'enter') { nota(523, 0, 0.09, 'sine', 0.06); nota(784, 0.07, 0.14, 'sine', 0.06); }
      else if (t === 'fecha') { nota(660, 0, 0.08, 'sine', 0.05); nota(440, 0.06, 0.12, 'sine', 0.05); }
      else if (t === 'erro') nota(220, 0, 0.18, 'triangle', 0.06, 0.8);
      else nota(760, 0, 0.04, 'sine', 0.04);
    },
    /* máquina de escrever: o tec é um estalo de metal (ruído agudo curtíssimo) + a batida da barra no rolo (grave);
     * Enter = o carro voltando (ruído que sobe) + "ding" */
    maquina: function (t) {
      if (t === 'tecla' || t === 'clique' || t === 'passa') { var k = t === 'passa' ? 0.5 : 1; ruido(0, 0.018, 0.22 * k, 3200 + Math.random() * 900, 2.5); nota(140 + Math.random() * 30, 0.004, 0.05, 'triangle', 0.09 * k); ruido(0.01, 0.03, 0.06 * k, 900, 1); }
      else if (t === 'apaga') { ruido(0, 0.02, 0.18, 2200, 2); nota(110, 0.005, 0.06, 'triangle', 0.08); }
      else if (t === 'enter' || t === 'abre') { ruido(0, 0.25, 0.09, 1200, 0.7, 'lowpass'); nota(2093, 0.2, 0.6, 'sine', 0.07); nota(4186, 0.2, 0.3, 'sine', 0.015); }
      else if (t === 'fecha') { ruido(0, 0.03, 0.2, 2600, 2); nota(98, 0.01, 0.12, 'triangle', 0.1); }
      else if (t === 'erro') { ruido(0, 0.02, 0.2, 2600, 2); ruido(0.08, 0.02, 0.2, 2600, 2); }
    },
    /* teclado mecânico: clique da mola + "clack" da tecla batendo no fundo */
    mecanico: function (t) {
      var k = t === 'passa' ? 0.45 : 1;
      if (t === 'tecla' || t === 'clique' || t === 'passa' || t === 'apaga') { ruido(0, 0.012, 0.16 * k, 4500 + Math.random() * 1200, 3); ruido(0.018, 0.035, 0.12 * k, 1500 + Math.random() * 300, 1.4); nota(260, 0.018, 0.03, 'square', 0.012 * k); }
      else if (t === 'enter' || t === 'abre') { ruido(0, 0.014, 0.2, 4000, 3); ruido(0.02, 0.05, 0.16, 900, 1.2); nota(196, 0.02, 0.06, 'square', 0.02); }
      else if (t === 'fecha') { ruido(0, 0.04, 0.14, 1100, 1.2); }
      else if (t === 'erro') { ruido(0, 0.05, 0.16, 600, 1); }
    },
    madeira: function (t, i) {
      var f = 780 * Math.pow(2, PENTA[(i || 0) % 8] / 12);
      if (t === 'tecla') { ruido(0, 0.02, 0.1, 1800, 6); nota(1300, 0, 0.03, 'sine', 0.03); }
      else if (t === 'abre' || t === 'enter') { ruido(0, 0.03, 0.16, 1000, 8); nota(660, 0, 0.08, 'sine', 0.06); nota(990, 0.06, 0.1, 'sine', 0.05); }
      else if (t === 'erro') { ruido(0, 0.04, 0.16, 400, 5); }
      else { ruido(0, 0.025, t === 'passa' ? 0.07 : 0.12, f * 1.6, 9); nota(f, 0, 0.04, 'sine', t === 'passa' ? 0.025 : 0.045); }
    },
    bolha: function (t, i) {
      var f = 520 * Math.pow(2, PENTA[(i || 0) % 8] / 12);
      if (t === 'tecla') nota(700 + Math.random() * 300, 0, 0.04, 'sine', 0.03, 1.6);
      else if (t === 'abre' || t === 'enter') { nota(400, 0, 0.12, 'sine', 0.06, 2.2); nota(700, 0.08, 0.14, 'sine', 0.05, 1.6); }
      else if (t === 'fecha') nota(700, 0, 0.14, 'sine', 0.05, 0.45);
      else if (t === 'erro') nota(300, 0, 0.2, 'sine', 0.06, 0.5);
      else nota(f, 0, 0.07, 'sine', t === 'passa' ? 0.04 : 0.055, 1.4);
    },
    chip: function (t, i) {
      var f = 660 * Math.pow(2, PENTA[(i || 0) % 8] / 12);
      if (t === 'tecla') nota(1200 + Math.random() * 200, 0, 0.02, 'square', 0.012);
      else if (t === 'abre' || t === 'enter') { nota(523, 0, 0.06, 'square', 0.025); nota(659, 0.06, 0.06, 'square', 0.025); nota(1047, 0.12, 0.1, 'square', 0.025); }
      else if (t === 'fecha') { nota(784, 0, 0.06, 'square', 0.025); nota(392, 0.06, 0.1, 'square', 0.025); }
      else if (t === 'erro') { nota(196, 0, 0.08, 'square', 0.03); nota(147, 0.08, 0.14, 'square', 0.03); }
      else nota(f, 0, 0.035, 'square', t === 'passa' ? 0.012 : 0.02);
    },
    papel: function (t) {
      if (t === 'tecla') ruido(0, 0.03, 0.07, 5000, 0.8, 'highpass');
      else if (t === 'abre' || t === 'enter' || t === 'fecha') { ruido(0, 0.14, 0.12, 3000, 0.6, 'highpass'); ruido(0.06, 0.1, 0.06, 1500, 0.8); }
      else if (t === 'erro') ruido(0, 0.2, 0.1, 500, 0.8);
      else ruido(0, t === 'passa' ? 0.03 : 0.05, t === 'passa' ? 0.05 : 0.09, 4000, 0.7, 'highpass');
    }
  };
  function toca(tipo, i, pac) {
    if (!pac && !ligado()) return;
    var agora = performance.now();
    if (tipo === 'passa' && agora - ultimo < 35) return;   // passar rápido por muitos itens não vira metralhadora
    ultimo = agora;
    try { var p = PAC[pac || pacote()]; if (p) p(tipo, i || 0); } catch (e) { /* esperado: sem saída de áudio */ }
  }
  window.SonsUI = { toca: toca, escolhido: function () { return CFG.pacote || 'auto'; }, ligado: ligado, pacote: pacote, PACOTES: Object.keys(PAC), recarrega: ler };
  if (!AUTO) return;
  /* automático: clique em botão e digitação em campo de texto */
  document.addEventListener('pointerdown', function (e) {
    var b = e.target && e.target.closest && e.target.closest('button,[role=button],.nav,a[href],summary,input[type=checkbox],input[type=radio],select');
    if (b && !b.disabled) toca('clique');
  }, true);
  document.addEventListener('keydown', function (e) {
    var t = e.target; if (!t || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    var texto = t.isContentEditable || /^(TEXTAREA)$/.test(t.tagName) || (t.tagName === 'INPUT' && /^(text|search|url|email|password|number|)$/i.test(t.type || ''));
    if (!texto) return;
    if (e.key === 'Enter') toca('enter'); else if (e.key === 'Backspace' || e.key === 'Delete') toca('apaga'); else if (e.key.length === 1) toca('tecla');
  }, true);
})();
