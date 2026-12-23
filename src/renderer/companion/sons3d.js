/* ============================================================
 * companion/sons3d.js — efeitos sonoros do mascote, feitos na hora (Web Audio, sem arquivo de som).
 * Baixinhos e curtos, no clima "bonequinho": pega, solta, quica, pousa, fica tonto, passinhos, apertão,
 * carinho, bocejo, acorda, suspiro.
 *   Sons.toca(nome[, forca 0..1])   Sons.passos(true|false)   Sons.liga(bool)
 * Quem decide se pode tocar (efeitos ligados, mudo, janela escondida) é o renderer: Sons.liga().
 * ============================================================ */
(function (G) {
  'use strict';
  var ctx = null, saida = null, ligado = true, passoT = 0, passoLado = 0, ult = {};
  var VOL = 0.22;   // geral (cada som ainda tem o seu)

  function ac() {
    if (!ctx) {
      var AC = G.AudioContext || G.webkitAudioContext; if (!AC) return null;
      ctx = new AC(); saida = ctx.createGain(); saida.gain.value = VOL;
      var comp = ctx.createDynamicsCompressor(); saida.connect(comp); comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(function () {});
    return ctx;
  }
  /* tom com envelope: tipo, freq inicial → final, duração, volume, atraso */
  function tom(tipo, f0, f1, dur, vol, atraso) {
    var c = ac(); if (!c) return; var t = c.currentTime + (atraso || 0);
    var o = c.createOscillator(), g = c.createGain();
    o.type = tipo; o.frequency.setValueAtTime(f0, t); if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(saida); o.start(t); o.stop(t + dur + 0.02);
  }
  /* ruído filtrado (baque, sopro) */
  function ruido(dur, freq, q, vol, atraso, freqFim) {
    var c = ac(); if (!c) return; var t = c.currentTime + (atraso || 0);
    var n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    var s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = b; f.type = 'bandpass'; f.frequency.setValueAtTime(freq, t); if (freqFim) f.frequency.exponentialRampToValueAtTime(freqFim, t + dur); f.Q.value = q || 1;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(saida); s.start(t); s.stop(t + dur + 0.02);
  }

  var SONS = {
    pega: function () { tom('sine', 420, 900, 0.12, 0.5); tom('triangle', 900, 1300, 0.06, 0.18, 0.08); },          // "uup!"
    solta: function () { tom('sine', 1100, 380, 0.28, 0.32); },                                                     // assobio caindo
    quique: function (k) { tom('sine', 260 + 120 * k, 520 + 260 * k, 0.16, 0.25 + 0.35 * k); ruido(0.05, 900, 1, 0.2 * k); },   // boing
    pousa: function () { ruido(0.09, 220, 0.8, 0.55); tom('sine', 180, 110, 0.12, 0.45); tom('sine', 520, 760, 0.08, 0.12, 0.1); },   // tum + "squish"
    tonto: function () { [1320, 1760, 1480, 1980].forEach(function (f, i) { tom('triangle', f, f, 0.12, 0.16, i * 0.11); }); },   // estrelinhas
    passo: function () { passoLado = 1 - passoLado; ruido(0.035, passoLado ? 1500 : 1250, 2, 0.16); },             // tec-tec
    aperta: function () { tom('square', 700, 1150, 0.07, 0.07); tom('sine', 1150, 820, 0.08, 0.18, 0.05); },         // fiu-fiu de brinquedo
    carinho: function () { [660, 830, 990].forEach(function (f, i) { tom('sine', f, f * 1.02, 0.16, 0.22, i * 0.09); }); },
    bocejo: function () { tom('sine', 300, 520, 0.35, 0.18); tom('sine', 520, 200, 0.7, 0.16, 0.35); ruido(0.8, 600, 0.6, 0.05, 0.3, 300); },
    acorda: function () { tom('sine', 440, 660, 0.12, 0.2); tom('sine', 660, 990, 0.14, 0.22, 0.12); },
    suspiro: function () { ruido(0.9, 900, 0.7, 0.09, 0, 350); },
    pok: function (k) { ruido(0.04, 1100, 1.2, 0.25 + 0.4 * k); tom('sine', 320 + 90 * k, 170, 0.09, 0.2 + 0.3 * k); },   // bolinha de tênis batendo
    toc: function (k) { ruido(0.025, 2600, 3, 0.3 + 0.3 * k); ruido(0.03, 1700, 2.5, 0.2 + 0.25 * k, 0.05); },   // dado batendo (plástico)
    oi: function () { tom('sine', 700, 980, 0.1, 0.25); tom('sine', 980, 1240, 0.12, 0.22, 0.12); }
  };

  G.Sons = {
    liga: function (on) { ligado = !!on; if (!ligado) G.Sons.passos(false); },
    toca: function (nome, forca) {
      if (!ligado || !SONS[nome]) return;
      var agora = Date.now(); if (nome !== 'passo' && ult[nome] && agora - ult[nome] < 120) return;   // nada de metralhadora (quiques seguidos)
      ult[nome] = agora;
      try { SONS[nome](Math.max(0, Math.min(1, forca == null ? 0.6 : +forca))); } catch (e) {}
    },
    /* passinhos enquanto anda: o andando tem 0,8 s (dois passos) */
    passos: function (on) { clearInterval(passoT); passoT = 0; if (on && ligado) passoT = setInterval(function () { G.Sons.toca('passo'); }, 400); },
    lista: function () { return Object.keys(SONS); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
