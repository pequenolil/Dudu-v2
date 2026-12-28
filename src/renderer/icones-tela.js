/* Tela Ícones (28/12): mostra os ícones dos programas e dos botões da barra no estilo escolhido, troca e volta. */
(function () {
  'use strict';
  if (window.estiloJanela) window.estiloJanela();
  var I = window.api && window.api.icones, IK = window.IconesKit, $ = function (i) { return document.getElementById(i); };
  /* o que aparece quando o estilo não tem desenho próprio (o mesmo da roda) */
  var PADRAO = { galeria: 'dock/galeria.svg', mural: 'dock/mural.svg', diario: 'dock/diario.svg', leitor: 'dock/leitor.svg', lembrete: 'dock/lembrete.svg', spotify: 'dock/spotify.svg', ytmusic: 'dock/ytmusic.svg', bancada: 'dock/bancada.svg', animatrix: 'dock/animatrix.svg',
    guardaroupa: '👕', aparencia: '🎨', reguas: '📐', tarefas: '✅', config: '⚙️', editor: '🎛️', modos: '🎛️' };
  var BAR_G = { micb: 'mic', pinb: 'pin', rstb: 'rst', minb: 'min' };
  var ESTILOS = [['', 'o atual'], ['prata', 'Prata'], ['oasis', 'Oásis'], ['xp', 'XP'], ['gameboy', 'Game Boy'], ['autom', 'Autômato'], ['xprosa', 'Rosa Pôster'], ['estrela', 'Noite de Estrelas'], ['riacho', 'Riacho'], ['sigilo', 'Sigilo Azul'], ['penas', 'Penas'], ['nanquim', 'Nanquim e Rosa'], ['indigo', 'Lua Índigo'], ['galax', 'Galáxia Pastel'], ['lilas', 'Splash Lilás'], ['sepia', 'Sépia Nevando']];
  var E = null, atual = '';
  function msg(t) { $('msg').textContent = t || ''; }
  function vis(it, estilo) {
    var v = document.createElement('div'); v.className = 'v';
    if (it.troca) { var im = document.createElement('img'); im.src = it.troca; v.appendChild(im); return v; }
    if (it.lugar === 'programa') {
      var u = IK && IK.programa ? IK.programa(estilo, it.id, function () { desenha(); }) : '';
      var p = u || PADRAO[it.id] || '•';
      if (/\.svg$|^data:/.test(p)) { var im2 = document.createElement('img'); im2.src = p; v.appendChild(im2); } else v.textContent = p;
      return v;
    }
    var kit = IK && IK.DO_ESTILO ? IK.DO_ESTILO[estilo] : '';
    var g = BAR_G[it.id];
    if (kit && IK.svg) v.innerHTML = IK.svg(kit, g);
    else v.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ((IK && IK.BAR_G && IK.BAR_G[g]) || '') + '</svg>';
    return v;
  }
  function cartao(it, estilo) {
    var c = document.createElement('div'); c.className = 'icn' + (it.troca ? ' troca' : ''); c.title = 'Trocar o ícone de ' + it.nome;
    c.appendChild(vis(it, estilo));
    var b = document.createElement('b'); b.textContent = it.nome; c.appendChild(b);
    var s = document.createElement('small'); s.textContent = it.troca ? 'seu' : 'do estilo'; c.appendChild(s);
    if (it.troca) { var x = document.createElement('button'); x.className = 'x'; x.textContent = '↺'; x.title = 'Voltar ao do estilo'; x.onclick = function (e) { e.stopPropagation(); I.voltar(it.lugar, it.id).then(carrega); }; c.appendChild(x); }
    c.onclick = function () { I.trocar(it.lugar, it.id).then(function (r) { if (r && r.msg) msg(r.msg); carrega(); }); };
    return c;
  }
  function desenha() {
    if (!E) return;
    var estilo = $('est').value || atual;
    $('gProg').replaceChildren.apply($('gProg'), E.programas.map(function (it) { return cartao(it, estilo); }));
    $('gBar').replaceChildren.apply($('gBar'), E.barra.map(function (it) { return cartao(it, estilo); }));
  }
  function carrega() { if (!I) { msg('Reinicie o Du-Du (F6) para usar esta tela.'); return; } I.estado().then(function (e) { E = e; atual = e.estilo || document.documentElement.getAttribute('data-sty') || ''; desenha(); }); }
  ESTILOS.forEach(function (x) { var o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; $('est').appendChild(o); });
  $('est').onchange = desenha;
  $('bRest').onclick = function () { if (!confirm('Todos os ícones trocados voltam aos do estilo. Continuar?')) return; Promise.all([I.voltar('programa', ''), I.voltar('barra', '')]).then(function () { msg('Tudo de volta aos ícones do estilo.'); carrega(); }); };
  $('bExp').onclick = function () { I.exportar().then(function (r) { if (r && !r.cancelado) msg(r.msg || ''); }); };
  $('bImp').onclick = function () { I.importar().then(function (r) { if (r && !r.cancelado) msg(r.msg || ''); carrega(); }); };
  if (I && I.aoMudar) I.aoMudar(function () { carrega(); });
  carrega();
})();
