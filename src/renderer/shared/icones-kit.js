/* Jogos de ícones por estilo (27/12, aprovados pelo Lucas): os botões da barra (mic, mudo, fixar, reiniciar, minimizar)
 * desenhados de novo para Prata (botões cromados), Oásis (bolhas) e Game Boy/XP (pixel). Desenho próprio do Du-Du. */
(function(){
  var G={mic:'<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v3M9 20h6"/>',
    mudo:'<path d="M4.5 9.5h3l4.5-3.5v12l-4.5-3.5h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    mudoX:'<path d="M4.5 9.5h3l4.5-3.5v12l-4.5-3.5h-3z"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/>',
    pin:'<path d="M9 3.5h6l-1 5.5 3.5 3H6.5l3.5-3z"/><path d="M12 12v8.5"/>',
    rst:'<path d="M19 12a7 7 0 1 1-2.05-4.95"/><path d="M19 4.5V8h-3.5"/>',
    min:'<path d="M6.5 12h11"/>'};
  var P={mic:["....####....","...#....#...","...#....#...","...#....#...","...#....#...",".#.#....#.#.",".#..####..#.","..#......#..","...######...",".....##.....",".....##.....","...######..."],
    mudo:["............",".....#......","....##...#..","..####....#.","..####.#..#.","..####.#..#.","..####.#..#.","..####....#.","....##...#..",".....#......","............","............"],
    mudoX:["............",".....#......","....##......","..####.#...#","..####..#.#.","..####...#..","..####..#.#.","..####.#...#","....##......",".....#......","............","............"],
    pin:["...######...","....####....",".....##.....","....####....","...######...","..########..",".....##.....",".....##.....",".....##.....",".....##.....","......#.....","............"],
    rst:["....#####...","...#.....#.#","..#.......##","..#......###","..#.........","..#.........","..#.......#.","...#.....#..","....#####...","............","............","............"],
    min:["............","............","............","............","............","............","............","............","..########..","..########..","............","............"]};
  var n=0;
  function prata(g){var id='pg'+(++n);return '<svg viewBox="0 0 24 24"><defs><linearGradient id="'+id+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".48" stop-color="#d9dee6"/><stop offset=".52" stop-color="#bcc4cf"/><stop offset="1" stop-color="#eef1f5"/></linearGradient></defs><circle cx="12" cy="12" r="10.5" fill="url(#'+id+')" stroke="#6b7685" stroke-width="1"/><circle cx="12" cy="12" r="9.3" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width=".8"/><g transform="translate(12 12) scale(.6) translate(-12 -12)" fill="none" stroke="#1b2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">'+G[g]+'</g></svg>';}
  function oasis(g){var id='og'+(++n);return '<svg viewBox="0 0 24 24"><defs><radialGradient id="'+id+'" cx=".5" cy=".35" r=".7"><stop offset="0" stop-color="#9fe8ff"/><stop offset=".6" stop-color="#1e8fd6"/><stop offset="1" stop-color="#0b64a8"/></radialGradient></defs><circle cx="12" cy="12" r="10.5" fill="url(#'+id+')" stroke="#fff" stroke-opacity=".85" stroke-width="1"/><ellipse cx="12" cy="7" rx="7" ry="3.4" fill="#fff" opacity=".35"/><g transform="translate(12 12) scale(.58) translate(-12 -12)" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" style="filter:drop-shadow(0 0 1px rgba(0,60,110,.8))">'+G[g]+'</g></svg>';}
  function pixel(g){var s='<svg viewBox="0 0 24 24" shape-rendering="crispEdges">';P[g].forEach(function(l,y){for(var x=0;x<12;x++)if(l[x]==='#'){s+='<rect x="'+(x*2+1)+'" y="'+(y*2+1)+'" width="2" height="2" fill="#00000033"/><rect x="'+(x*2)+'" y="'+(y*2)+'" width="2" height="2" fill="currentColor"/>';}});return s+'</svg>';}
    /* qual jogo de ícones cada estilo usa (os outros ficam com os ícones de sempre) */
  var DO_ESTILO = { prata: 'prata', oasis: 'oasis', gameboy: 'pixel', xp: 'pixel' };
  var BOTOES = { micb: 'mic', pinb: 'pin', rstb: 'rst', minb: 'min' };
  /* 28/12: jogos de botões de outros arquivos (icones-kit-2000.js) e os ícones que a pessoa trocou (tela Ícones) */
  var EXTRA = {}, TROCA = {};
  function registraBotoes(nome, fn, estilos) { EXTRA[nome] = fn; (estilos || []).forEach(function (e) { DO_ESTILO[e] = nome; }); }
  function aplicaBarra(estilo) {
    var kit = DO_ESTILO[estilo] || '';
    Object.keys(BOTOES).concat(['mudob']).forEach(function (id) {
      var b = document.getElementById(id); if (!b) return;
      if (b.dataset.orig == null) b.dataset.orig = b.innerHTML;
      var tr = TROCA['barra.' + id] || '', chave = kit + '|' + tr.length + tr.slice(-24);
      if (b.dataset.kit === chave) return;
      b.dataset.kit = chave; b.classList.toggle('kit', !!(kit || tr));
      if (tr && id !== 'mudob') { b.innerHTML = '<img src="' + tr + '" alt="" style="width:100%;height:100%;object-fit:contain;pointer-events:none">'; return; }
      if (!kit) { b.innerHTML = b.dataset.orig; return; }
      b.innerHTML = id === 'mudob' ? '<span class="som">' + svg(kit, 'mudo') + '</span><span class="mudo">' + svg(kit, 'mudoX') + '</span>' : svg(kit, BOTOES[id]);
    });
  }
  function svg(kit, g) { return EXTRA[kit] ? EXTRA[kit](g) : kit === 'prata' ? prata(g) : kit === 'oasis' ? oasis(g) : pixel(g); }
  window.IconesKit = { svg: svg, aplicaBarra: aplicaBarra, DO_ESTILO: DO_ESTILO, BAR_G: G, registraBotoes: registraBotoes, TROCA: TROCA };
  /* ícones trocados pela pessoa: chegam do Du-Du e valem na hora (barra, roda e dock) */
  function poeTrocas(m) { Object.keys(TROCA).forEach(function (k) { delete TROCA[k]; }); Object.assign(TROCA, m || {}); try { aplicaBarra(document.documentElement.getAttribute('data-sty')); } catch (e) { /* esperado: página sem os botões da barra */ } }
  try { var I = window.api && window.api.icones; if (I && I.trocas) { I.trocas().then(poeTrocas).catch(function () { /* esperado: Du-Du antigo, sem a tela Ícones */ }); if (I.aoMudar) I.aoMudar(poeTrocas); } } catch (e) { /* esperado: sem a ponte do Du-Du */ }
})();

/* ---- ícones dos PROGRAMAS por estilo (roda e dock; 27/12, pedido do Lucas): Prata = placas cromadas, Oásis = bolhas,
 * XP = quadradinhos coloridos, Game Boy = pixel. Os que a pessoa trocou à mão (clique direito) continuam valendo. ---- */
(function(){
  var G={
    galeria:'<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M6.5 16.5l3.5-4.5 3 3 2-2 3 3.5"/><circle cx="15.5" cy="9" r="1.6"/>',
    mural:'<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M6.5 8h4v4h-4zM13 8h4.5v3H13zM8 14.5h5v2.5H8z"/>',
    diario:'<path d="M7 4h10.5a1 1 0 0 1 1 1v15H8a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1z"/><path d="M10 4v6.5l2-1.5 2 1.5V4M6 17.5a2 2 0 0 1 2-1.5h10.5"/>',
    leitor:'<path d="M3 6.5c3-1.2 6-1 9 1 3-2 6-2.2 9-1v11.5c-3-1.2-6-1-9 1-3-2-6-2.2-9-1z"/><path d="M12 7.5v11"/>',
    lembrete:'<path d="M6.5 16v-5a5.5 5.5 0 0 1 11 0v5l1.5 2h-14z"/><path d="M10 20.2a2 2 0 0 0 4 0M12 3.5v2"/>',
    spotify:'<path d="M9.5 17.5V6.5l9-2v11"/><circle cx="7.5" cy="17.5" r="2.2"/><circle cx="16.5" cy="15.5" r="2.2"/>',
    bancada:'<rect x="3.5" y="5" width="13" height="14" rx="1.5"/><path d="M3.5 8.5h13M3.5 15.5h13M6 5v3.5M9.5 5v3.5M13 5v3.5M6 15.5V19M9.5 15.5V19M13 15.5V19"/><path d="M14.5 17.5l5-9 1.8 1-5 9-2.3 1z"/>',
    guardaroupa:'<path d="M8.5 4L4 7l2.2 3.2L8 9.2V20h8V9.2l1.8 1L20 7l-4.5-3c-.8 1.4-2 2.1-3.5 2.1S9.3 5.4 8.5 4z"/>',
    /* 28/12: os outros programas da roda também ganham desenho (antes ficavam no emoji) */
    aparencia:'<path d="M12 4a8 8 0 1 0 0 16c1.3 0 1.8-1 1.3-2-.6-1.1.2-2.3 1.4-2.3H17a3.5 3.5 0 0 0 3.5-3.5C20.5 7.6 16.7 4 12 4z"/><circle cx="8" cy="11.5" r="1.1"/><circle cx="10.5" cy="7.8" r="1.1"/><circle cx="14.8" cy="8.2" r="1.1"/>',
    ytmusic:'<circle cx="12" cy="12" r="8"/><path d="M10.2 8.8v6.4l5-3.2z"/>',
    animatrix:'<rect x="4" y="5" width="16" height="14" rx="1.5"/><path d="M8 5v14M16 5v14M4 9.5h4M4 14.5h4M16 9.5h4M16 14.5h4"/>',
    reguas:'<path d="M4.5 19.5V4.5l15 15z"/><path d="M8 16h3.5L8 12.5zM4.5 8.5h2M4.5 12h1.5M4.5 15.5h2"/>',
    tarefas:'<rect x="4.5" y="4.5" width="15" height="15" rx="2"/><path d="M8 12.3l2.6 2.6 5.4-5.8"/>',
    config:'<circle cx="12" cy="12" r="2.6"/><circle cx="12" cy="12" r="6"/><path d="M12 3.5V6M12 18v2.5M3.5 12H6M18 12h2.5M6 6l1.8 1.8M16.2 16.2L18 18M6 18l1.8-1.8M16.2 7.8L18 6"/>',
    editor:'<path d="M6.5 4.5v15M12 4.5v15M17.5 4.5v15"/><path d="M4.5 9h4M10 15h4M15.5 7.5h4"/>',
    modos:'<rect x="4" y="5.5" width="16" height="5.5" rx="2.75"/><circle cx="16.7" cy="8.25" r="1.3"/><rect x="4" y="13" width="16" height="5.5" rx="2.75"/><circle cx="7.3" cy="15.75" r="1.3"/>'};
  var COR={galeria:['#ffb547','#e0711d'],mural:['#b388ff','#6f42c1'],diario:['#ff7a8a','#d63a55'],leitor:['#5ec2ff','#1f7fd1'],lembrete:['#ffd84a','#e0a800'],spotify:['#4fd67a','#1e9e4a'],bancada:['#ff8f5a','#d2552a'],guardaroupa:['#7ad0c8','#2c9b91'],aparencia:['#ff9ad5','#c2479a'],ytmusic:['#ff6b6b','#c92a2a'],animatrix:['#9aa5b8','#4a5568'],reguas:['#6ad1a6','#2a8a62'],tarefas:['#7fd36b','#3e9a2c'],config:['#a8b4c4','#5b6778'],editor:['#ffb86b','#d57a1f'],modos:['#8fb3ff','#3c62c9']};
  var n=0, w='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">';
  function glifo(g,cor,larg,esc){return '<g transform="translate(24 24) scale('+esc+') translate(-12 -12)" fill="none" stroke="'+cor+'" stroke-width="'+larg+'" stroke-linecap="round" stroke-linejoin="round">'+G[g]+'</g>';}
  var K={
    prata:function(g){var i='p'+(++n);return w+'<defs><linearGradient id="'+i+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fdfdfe"/><stop offset=".47" stop-color="#d7dce4"/><stop offset=".53" stop-color="#b9c1cc"/><stop offset="1" stop-color="#e9edf2"/></linearGradient><linearGradient id="'+i+'b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8994a3"/><stop offset="1" stop-color="#4b5564"/></linearGradient></defs><rect x="3" y="3" width="42" height="42" rx="10" fill="url(#'+i+'b)"/><rect x="4.5" y="4.5" width="39" height="39" rx="8.5" fill="url(#'+i+')"/><rect x="6" y="6" width="36" height="17" rx="7" fill="#fff" opacity=".35"/>'+glifo(g,'#1b2430',2,1.45)+'<path d="M'+0+' 0"/></svg>';},
    oasis:function(g){var i='o'+(++n);return w+'<defs><radialGradient id="'+i+'" cx=".5" cy=".3" r=".75"><stop offset="0" stop-color="#b8f0ff"/><stop offset=".55" stop-color="#3fb2ee"/><stop offset="1" stop-color="#0e6cb4"/></radialGradient></defs><circle cx="24" cy="24" r="21" fill="url(#'+i+')" stroke="#fff" stroke-opacity=".9" stroke-width="1.5"/><path d="M8 34c6 6 26 6 32 0" stroke="#7fe08a" stroke-width="5" fill="none" opacity=".55"/>'+glifo(g,'#fff',2.1,1.3)+'<ellipse cx="24" cy="13" rx="14" ry="7" fill="#fff" opacity=".42"/></svg>';},
    xp:function(g){var i='x'+(++n),c=COR[g];return w+'<defs><linearGradient id="'+i+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+c[0]+'"/><stop offset="1" stop-color="'+c[1]+'"/></linearGradient></defs><rect x="4" y="4" width="40" height="40" rx="8" fill="url(#'+i+')" stroke="rgba(0,0,0,.35)" stroke-width="1"/><path d="M6 6h36v14c-12 4-24 4-36 0z" fill="#fff" opacity=".3"/><g style="filter:drop-shadow(1px 1px 0 rgba(0,0,0,.35))">'+glifo(g,'#fff',2.3,1.4)+'</g></svg>';}
  };
  var ProgKit={G:G,svg:function(kit,g){return K[kit](g);},nomes:Object.keys(G),
    pixel:function(g,cor,fundo){   // o desenho em 16×16, ligado/desligado por limiar — vira pixel art
      var c=document.createElement('canvas');c.width=16;c.height=16;var x=c.getContext('2d');var im=new Image();
      return new Promise(function(ok){im.onload=function(){x.drawImage(im,0,0,16,16);var d=x.getImageData(0,0,16,16).data,s='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" shape-rendering="crispEdges"><rect x="4" y="4" width="40" height="40" fill="'+fundo+'" stroke="'+cor+'" stroke-width="2"/>';
        for(var yy=0;yy<16;yy++)for(var xx=0;xx<16;xx++){if(d[(yy*16+xx)*4+3]>70)s+='<rect x="'+(8+xx*2)+'" y="'+(8+yy*2)+'" width="2" height="2" fill="'+cor+'"/>';}ok(s+'</svg>');};
        im.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'+G[g]+'</g></svg>');});}
  };

  var DE_ESTILO = { prata: 'prata', oasis: 'oasis', xp: 'xp', gameboy: 'pixel' }, CACHE = {};
  /* devolve a imagem (data URL) do programa no estilo, ou '' se o estilo não tem jogo próprio; pixel é feito uma vez
   * (desenho → 16×16) e chama pronto() quando terminar */
  function programa(estilo, id, pronto) {
    var kit = DE_ESTILO[estilo]; if (!kit || !ProgKit.G[id]) return '';
    var k = kit + ':' + id; if (CACHE[k]) return CACHE[k] === 'fazendo' ? '' : CACHE[k];
    if (kit === 'pixel') { CACHE[k] = 'fazendo'; ProgKit.pixel(id, '#1f3d0c', '#9bbc0f').then(function (s) { CACHE[k] = 'data:image/svg+xml,' + encodeURIComponent(s); if (pronto) pronto(); }); return ''; }
    return (CACHE[k] = 'data:image/svg+xml,' + encodeURIComponent(ProgKit.svg(kit, id)));
  }
  /* outros arquivos registram jogos novos (28/12: icones-kit-2000.js, os das barras Autômato e Anos 2000) */
  function registraKit(nome, fn, estilos) { K[nome] = fn; (estilos || []).forEach(function (e) { DE_ESTILO[e] = nome; }); Object.keys(CACHE).forEach(function (k) { if (k.indexOf(nome + ':') === 0) delete CACHE[k]; }); }
  if (window.IconesKit) { window.IconesKit.programa = programa; window.IconesKit.PROG_ESTILO = DE_ESTILO; window.IconesKit.PROG_G = G; window.IconesKit.registraKit = registraKit; }
})();
