/* ============================================================
 * companion/renderer.js — extraído de companion.html
 * Adaptador window.api no topo; lógica original inalterada.
 * ============================================================ */
(function(){
  /* --- Adaptador: todos os métodos já estão no preload (contextBridge é selado) --- */
  var api = window.api;

  /* --- Lógica original (inalterada) --- */
  var $=function(i){return document.getElementById(i)},root=$("root"),ch=$("ch"),bub=$("bub"),bt=$("bt"),q=$("q");
  var S=window.Sons||null,sfxOn=true,mudoOn=false,d3=null,d3url="",c3=$("c3"),ultMove=0,chatT=0,chars=null,hitNow=false,ctrlNow=false,hover=false,chat=false,busy=false,drag=null,moved=false,peekT=0,hideT=0,sonoT=0,poseT=0,hist=[],hi=-1,sleeping=false,poseU=null,boca=false,bocaT=0,piscaT=0;
  function pose(s,fb){if(!chars)return;if(d3){poseU=s;d3.estado(s,fb);return}var u=chars.imgs[s]||(fb&&chars.imgs[fb])||chars.imgs.idle;poseU=u;if(!boca&&ch.getAttribute("src")!==u){ch.src=u}}
  function tem(s){return !!(chars&&chars.imgs[s])}
  /* efeitos sonoros (sons3d.js): só com os efeitos da barra ligados, fora do mudo e com a janela à vista */
  function som(n,k){if(S&&sfxOn&&!mudoOn&&!document.hidden)S.toca(n,k)}
  function passos(on){if(S)S.passos(!!on&&sfxOn&&!mudoOn&&!document.hidden)}
  /* pensando: cursor "trabalhando em segundo plano" do estilo em cima do mascote e do balão */
  function ocupado(on){if(on)document.documentElement.setAttribute("aria-busy","true");else document.documentElement.removeAttribute("aria-busy")}
  /* rostos extras (personagem com _pisca, _falando, _sonolento…): piscar de vez em quando e mexer a boca enquanto fala */
  function piscaAgenda(){clearTimeout(piscaT);piscaT=setTimeout(function(){if(tem("pisca")&&!sleeping&&!drag&&!boca&&!document.hidden&&poseU===chars.imgs.idle){var p=chars.imgs.pisca;ch.src=p;setTimeout(function(){if(!boca&&ch.getAttribute("src")===p)ch.src=poseU},130)}piscaAgenda()},2500+Math.random()*3500)}
  function falaBoca(ms){if(d3){d3.falando(ms);return}if(!tem("falando"))return;clearInterval(bocaT);var fim=Date.now()+ms,ab=false;boca=true;bocaT=setInterval(function(){if(Date.now()>fim||!chars){clearInterval(bocaT);boca=false;if(chars&&poseU)ch.src=poseU;return}ab=!ab;ch.src=ab?chars.imgs.falando:poseU},150)}
  function medeAltura(){var h=ch.offsetHeight||150;root.style.setProperty("--chh",h+"px")}
  ch.addEventListener("load",medeAltura);
  function setChars(p){chars=p&&p.imgs&&p.imgs.idle?p:null;liga3d(chars);if(!chars){ch.style.display="none";return}ch.style.display="";Object.keys(chars.imgs).forEach(function(k){var i=new Image();i.src=chars.imgs[k]});if(d3)ch.src=chars.imgs.idle;pose("idle");piscaAgenda();}
  /* Du-Du 3D (p.modelo = .glb da roupa): desenha no canvas com animações de verdade (dudu3d.js). As figurinhas
   * continuam carregando: são a reserva se o WebGL falhar, e o <img> invisível é a área do mouse. */
  function ladoEspia(){return root.getAttribute("data-side")==="left"?"espiando_esquerda":"espiando"}
  function estado3d(){return sleeping?"sono":(root.classList.contains("peek")&&!root.hasAttribute("data-free"))?ladoEspia():"idle"}
  /* Du-Du tenista (roupa com raquete): à toa, brinca com a bola; às vezes saca, e a bola dele vira a bolinha
   * solta pela tela (features/bola.js), saindo da raquete no quadro certo (LEIA-ME-TENISTA: saque em 1,02 s). */
  var tenis=null;
  function tenista(){return !!(d3&&chars&&chars.roupa==="tenista")}
  function paraTela(x,y){var r=c3.getBoundingClientRect();return{x:window.screenX+r.left+(x+.75)/1.5*r.width,y:window.screenY+r.bottom-(y+.1)/1.7*r.height}}
  function ganchoTenis(dt,h){
    if(!tenis||!d3)return;
    var a=d3.atual();
    if(tenis.saque&&!tenis.lancou&&a==="tenis_saque"&&d3.tempo()>=1.02){
      tenis.lancou=true;var p=paraTela(-.16,1.15);
      if(api.compLancaBola)api.compLancaBola({x:Math.round(p.x),y:Math.round(p.y),vx:1450,vy:120});   // saque para a direita (~6 unidades/s da bola, px/s)
      som("pok",.8);
    }
    if(tenis.lancou&&/^tenis_(saque|espera|comemora)$/.test(a)){var b=h.no("bola");if(b){b.s[0]=b.s[1]=b.s[2]=0}}   // a bola agora é a solta
  }
  function brincaTenis(){
    var sobra=((window.screen.availLeft||0)+window.screen.availWidth)-(window.screenX+c3.getBoundingClientRect().right);
    clearTimeout(poseT);
    if(Math.random()<.4&&sobra>260&&api.compLancaBola){
      tenis={saque:true,lancou:false};if(api.compPreparaBola)api.compPreparaBola();
      d3.toca("tenis_parado");
      setTimeout(function(){if(tenis&&d3&&d3.atual()==="tenis_parado")d3.toca("tenis_saque","tenis_espera")},1200);
      setTimeout(function(){if(tenis&&d3&&d3.atual()==="tenis_espera")d3.toca("tenis_comemora")},1200+1750+1400);
      poseT=setTimeout(fimTenis,1200+1750+1400+1700);
    }else{
      var o=["tenis_joga","tenis_quicando","tenis_embaixadinha"][Math.floor(Math.random()*3)];
      tenis={saque:false};d3.toca("tenis_parado");
      setTimeout(function(){if(tenis&&d3&&d3.atual()==="tenis_parado")d3.toca(o)},900);
      poseT=setTimeout(fimTenis,7000);
    }
  }
  function fimTenis(){tenis=null;if(d3&&/^tenis_/.test(d3.atual()))d3.estado("idle")}
  function liga3d(p){
    var url=p&&p.modelo;
    if(!url||!window.Dudu3D||!c3){if(d3){d3.destroi();d3=null}d3url="";root.removeAttribute("data-3d");return}
    if(d3){if(url!==d3url){d3url=url;d3.trocaModelo(url).catch(function(e){console.warn("[dudu3d] roupa",e&&e.message)})}return}
    if(d3url===url)return;   // já está carregando
    d3url=url;
    window.Dudu3D.criar(c3,url,{fps:root.hasAttribute("data-lite")?15:30}).then(function(pl){
      if(d3url!==url){pl.destroi();return}
      d3=pl;d3.gancho(ganchoTenis);root.setAttribute("data-3d","1");if(chars)ch.src=chars.imgs.idle;d3.estado(estado3d());medeAltura();
    }).catch(function(e){if(d3url===url)d3url="";root.removeAttribute("data-3d");console.warn("[dudu3d]",e&&e.message);if(chars)pose("idle")});
  }
  function setCfg(c){c=c||{};if(c.lite)root.setAttribute("data-lite","1");else root.removeAttribute("data-lite");if(d3)d3.fps(c.lite?15:30);root.setAttribute("data-side",c.side==="left"?"left":"right");if(c.free)root.setAttribute("data-free","1");else root.removeAttribute("data-free");if(c.cw)root.style.setProperty("--cw",c.cw+"px");setTimeout(medeAltura,60)}
  /* Em jogo a janela recebe o mouse "repassado" e o mouseleave às vezes não chega (o mascote fica em
   * cima do minimapa do LoL): o hover só vale se houve movimento há pouco. */
  var DICA="Clique aqui e digite (Esc fecha).";
  function hoverVivo(){return hover&&Date.now()-ultMove<2500}
  function out(){clearTimeout(peekT);root.classList.remove("peek");if(d3&&/^espiando/.test(d3.atual()))d3.estado("idle");acorda()}
  function agendaPeek(){clearTimeout(peekT);peekT=setTimeout(function(){if(!hoverVivo()&&!chat&&!bub.classList.contains("on")&&!drag){root.classList.add("peek");if(d3&&!sleeping&&!root.hasAttribute("data-free"))d3.estado(ladoEspia())}},2200)}
  function acorda(){if(sleeping){sleeping=false;root.classList.remove("sono");som("acorda");if(d3){d3.toca("acorda",estado3d())}else if(tem("sonolento")){pose("sonolento");setTimeout(function(){if(chars&&poseU===chars.imgs.sonolento)pose("idle")},900)}else pose("idle")}clearTimeout(sonoT);sonoT=setTimeout(dorme,120000)}
  function dorme(){if(chat||busy||drag){sonoT=setTimeout(dorme,30000);return}sleeping=true;root.classList.add("sono");som("bocejo");if(d3){d3.toca("sonolento");setTimeout(function(){if(sleeping&&d3&&d3.atual()==="sonolento")d3.estado("sono")},4000)}else pose("sono","idle")}
  var scT=0;
  function rolar(el,len){cancelAnimationFrame(scT);el.scrollTop=0;if(el.scrollHeight<=el.clientHeight+2)return;var max=el.scrollHeight-el.clientHeight,dur=Math.max(2500,len*55),t0=null,stop=false;function st(){stop=true}el.addEventListener("wheel",st,{once:true});function f(ts){if(stop)return;if(t0==null)t0=ts+1200;if(ts<t0){scT=requestAnimationFrame(f);return}var p=Math.min(1,(ts-t0)/dur);el.scrollTop=max*p;if(p<1)scT=requestAnimationFrame(f)}scT=requestAnimationFrame(f)}
  function fala(t,err,humor,ms,sticky){
    if(!t)return;out();bub.classList.toggle("sticky",!!sticky);bt.textContent=t;bt.className="bt"+(err?" err":"");bub.classList.add("on");medeAltura();rolar(bt,t.length);
    if(humor)pose(humor,err?"erro":"ok");falaBoca(Math.min(3500,Math.max(700,t.length*45)));clearTimeout(poseT);poseT=setTimeout(function(){if(!busy)pose("idle")},6000);
    clearTimeout(hideT);ch.classList.remove("hi");void ch.offsetWidth;ch.classList.add("hi");
    if(!chat&&!sticky)hideT=setTimeout(function(){if(!chat&&!hoverVivo()){hover=false;bub.classList.remove("on");agendaPeek()}else hideT=setTimeout(arguments.callee,2500)},ms||Math.max(6000,t.length*65));
  }
  document.getElementById("bx").addEventListener("click",function(e){e.stopPropagation();bub.classList.remove("on","sticky");clearTimeout(hideT);agendaPeek();if(api.compSolta)api.compSolta()});
  /* Chat parado fecha sozinho: vazio em 25 s, com texto esquecido em 90 s. */
  function armaChat(){clearTimeout(chatT);chatT=setTimeout(function(){if(!chat)return;if(busy){armaChat();return}fechaChat()},q.value.trim()?90000:25000)}
  function abreChat(){var fechado=!bub.classList.contains("on");chat=true;out();bub.classList.add("on","chat");if(fechado||!bt.textContent||bt.textContent==="…"){bt.className="bt";bt.textContent=DICA}medeAltura();clearTimeout(hideT);if(api.compFoco)api.compFoco(true);setTimeout(function(){q.focus()},60);armaChat();}
  function fechaChat(){
    chat=false;clearTimeout(chatT);bub.classList.remove("chat");if(bt.textContent===DICA)bt.textContent="";if(!bt.textContent||busy===false&&!bt.textContent)bub.classList.remove("on");
    clearTimeout(hideT);if(!bub.classList.contains("sticky"))hideT=setTimeout(function(){if(!chat){bub.classList.remove("on");agendaPeek()}},bt.textContent?4500:50);
    q.blur();if(api.compFoco)api.compFoco(false);
  }
  /* Resposta do chat também sai em voz, pela fila única do main (uma fala por vez; corta comentário de jogo).
   * O áudio toca no player único da barra. */
  function falaResposta(txt){
    if(!txt||!api.vozFalar)return;
    api.vozFalar(String(txt),{prioridade:"resposta"}).catch(function(){});
  }
  function enviar(){
    var t=q.value.trim();if(!t||busy)return;hist.unshift(t);hist=hist.slice(0,30);hi=-1;q.value="";busy=true;ocupado(true);
    pose("pensando","idle");bt.className="bt";bt.textContent="…";medeAltura();
    api.runCmd(t,{}).then(function(r){busy=false;ocupado(false);r=r||{};var txt=r.error||r.msg||"Pronto.";falaResposta(txt);armaChat();pose(r.humor||(r.error?"erro":"ok"),r.error?"erro":"ok");bt.className="bt"+(r.error?" err":"");bt.textContent=txt;medeAltura();rolar(bt,txt.length);falaBoca(Math.min(3500,Math.max(700,txt.length*45)));clearTimeout(poseT);poseT=setTimeout(function(){pose("idle")},6000);}).catch(function(){busy=false;ocupado(false);pose("erro","idle");bt.className="bt err";bt.textContent="Algo deu errado. Tente de novo.";medeAltura()});
  }
  q.addEventListener("mousedown",function(){armaChat();if(api.compFoco)api.compFoco(true)});
  q.addEventListener("keydown",function(e){
    armaChat();
    if(e.key==="Enter"){e.preventDefault();enviar()}
    else if(e.key==="Escape"){e.preventDefault();fechaChat()}
    else if(e.key==="ArrowUp"&&hist.length){e.preventDefault();hi=Math.min(hist.length-1,hi+1);q.value=hist[hi]}
    else if(e.key==="ArrowDown"){e.preventDefault();hi=Math.max(-1,hi-1);q.value=hi>=0?hist[hi]:""}
  });
  function sobre(x,y){var e=document.elementFromPoint(x,y);return !!(e&&e.closest("#ch,#bub"))}
  document.addEventListener("mousemove",function(e){
    ultMove=Date.now();var h=drag?true:sobre(e.clientX,e.clientY),c=!!e.ctrlKey;
    if(h!==hitNow||c!==ctrlNow){hitNow=h;ctrlNow=c;if(api.compHit)api.compHit(h,c)}   // Ctrl: em jogo, só com Ctrl o clique é do companheiro
    var r=ch.getBoundingClientRect(),inCh=e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;
    if(inCh&&!hover){hover=true;out()}else if(!inCh&&hover){hover=false;agendaPeek()}
    if(inCh&&!drag)cafune(e);
    if(!drag)return;
    var dx=e.screenX-drag.x,dy=e.screenY-drag.y;if(!moved&&Math.abs(dx)+Math.abs(dy)<5)return;
    if(!moved){moved=true;root.classList.add("drag");vivoFim();clearTimeout(poseT);som("pega");passos(false);if(d3)d3.toca("arrastado");else pose("assustado","surpresa");if(api.compPega)api.compPega();clearInterval(inclT);inclT=setInterval(inclina,40)}
    amostra(e);if(!api.compPega)api.compMove(dx,dy);drag={x:e.screenX,y:e.screenY};
  });
  document.addEventListener("mouseleave",function(){hover=false;if(hitNow){hitNow=false;if(api.compHit)api.compHit(false)}agendaPeek()});
  ch.addEventListener("mousedown",function(e){if(e.button!==0)return;drag={x:e.screenX,y:e.screenY};moved=false;rastro=[];ch.classList.add("aperta");som("aperta",.5);if(d3&&!sleeping)d3.toca("aperta");e.preventDefault()});
  window.addEventListener("mouseup",function(){ch.classList.remove("aperta");if(!drag)return;var m=moved;drag=null;moved=false;root.classList.remove("drag");root.style.removeProperty("--incl");if(m){var v=velocidade();som("solta");if(d3)d3.toca("cai");else pose("surpresa","idle");clearTimeout(poseT);poseT=setTimeout(function(){if(!busy)pose("idle")},4500);api.compDrop(v[0],v[1])}else{if(chat)fechaChat();else if(api.compAbreBarra)Promise.resolve(api.compAbreBarra()).then(function(r){if(!r)abreChat()}).catch(abreChat);else abreChat()}});

  /* ---- Du-Du vivo (etapa 1: o PNG de sempre animado por código; quem cai, quica e anda é o main: companion-vivo) ---- */
  var rastro=[],fx=$("fx"),carT=0,carD=0,carIni=0,animT=0,carX=null,carY=0;
  /* inclinação de "pendurado": pela velocidade do mouse nos últimos 140 ms (volta a 0 sozinha quando para) */
  var inclT=0;
  function inclina(){if(!drag||!moved){clearInterval(inclT);inclT=0;return}var t=Date.now(),r=rastro.filter(function(s){return t-s[0]<=140}),vx=0;if(r.length>=2&&r[r.length-1][0]>r[0][0])vx=(r[r.length-1][1]-r[0][1])/(r[r.length-1][0]-r[0][0]);root.style.setProperty("--incl",Math.max(-18,Math.min(18,-vx*16)).toFixed(1)+"deg")}
  function amostra(e){var t=Date.now();rastro.push([t,e.screenX,e.screenY]);while(rastro.length>2&&t-rastro[0][0]>110)rastro.shift()}
  /* velocidade do mouse no fim do arraste (px/ms); parado antes de soltar = solta e só cai */
  function velocidade(){if(rastro.length<2)return[0,0];var a=rastro[0],b=rastro[rastro.length-1],dt=b[0]-a[0];if(dt<=0||Date.now()-b[0]>90)return[0,0];return[(b[1]-a[1])/dt,(b[2]-a[2])/dt]}
  function classe(c,ms){ch.classList.remove(c);void ch.offsetWidth;ch.classList.add(c);clearTimeout(animT);if(ms)animT=setTimeout(function(){ch.classList.remove(c)},ms)}
  function vivoFim(){["andando","tonto","achata"].forEach(function(c){ch.classList.remove(c)});fx.textContent="";fx.className=""}
  function efeito(txt,cls,ms){fx.className="";void fx.offsetWidth;fx.textContent=txt;fx.className=cls;setTimeout(function(){if(fx.className===cls){fx.className="";fx.textContent=""}},ms)}
  /* carinho: passar o mouse de um lado para o outro em cima dele */
  function cafune(e){var t=Date.now();if(t-carIni>1600){carIni=t;carD=0;carX=null}if(carX!=null)carD+=Math.abs(e.clientX-carX)+Math.abs(e.clientY-carY);carX=e.clientX;carY=e.clientY;   // (movementX não vem no mouse repassado)
    if(carD>520&&t-carT>6000&&!chat){carT=t;carD=0;acorda();som("carinho");pose("carinho","feliz");classe("carinho",1600);efeito("♥ ♥ ♥","coracoes",1800);clearTimeout(poseT);poseT=setTimeout(function(){if(!busy)pose("idle")},2500)}}
  if(api.onCompAnim)api.onCompAnim(function(a){a=a||{};
    if(a.tipo==="quique"){classe("achata",320);som("quique",a.forca==null?.6:a.forca)}
    else if(a.tipo==="parede"){classe("hi",700);som("quique",.3)}
    else if(a.tipo==="pousou"){som(a.tonto?"tonto":"pousa");if(a.tonto){acorda();pose("tonto","erro");classe("tonto",2600);efeito("✦ ✧ ✦","estrelas",2600);clearTimeout(poseT);poseT=setTimeout(function(){if(!busy)pose("idle")},2800)}else{clearTimeout(poseT);if(d3)d3.toca("pousa");else if(!busy)pose("idle")}}
    else if(a.tipo==="anda"){ch.classList.add("andando");passos(true);if(d3)d3.estado(a.dir<0?"andando_esquerda":"andando")}
    else if(a.tipo==="parou"){ch.classList.remove("andando");passos(false);if(d3)d3.estado("idle")}
  });
  /* à toa (sem balão, sem conversa, acordado, sem o mouse em cima): de vez em quando anda um pouco pela barra de tarefas */
  setInterval(function(){if(chat||busy||drag||sleeping||hoverVivo()||bub.classList.contains("on")||document.hidden)return;var r=Math.random();if(r<.3&&api.compAndar)api.compAndar(Math.random()<.5?-1:1,80+Math.round(Math.random()*220));
    else if(tenista()&&r<.75&&!root.classList.contains("peek"))brincaTenis();
    else if(d3&&r<.55&&!root.classList.contains("peek")){var o=["olhando","olhando_esquerda","entediado"][Math.floor(Math.random()*3)];d3.estado(o);if(o==="entediado")setTimeout(function(){if(d3&&d3.atual()==="entediado")som("suspiro")},1200);clearTimeout(poseT);poseT=setTimeout(function(){if(d3&&d3.atual()===o)d3.estado("idle")},o==="entediado"?7200:6000)}   // 3D à toa: olha em volta, se entedia
  },45000);
  ch.addEventListener("contextmenu",function(e){e.preventDefault();api.compMenu()});
  /* arrastou uma imagem de qualquer programa por cima do mascote: abre o painel de pastas da Galeria ao lado dele */
  var arrUlt=0;
  function arrTemImg(e){var t=e.dataTransfer?Array.prototype.slice.call(e.dataTransfer.types):[];return t.indexOf("Files")>=0||t.indexOf("text/uri-list")>=0||t.indexOf("text/html")>=0}
  function arrNoMascote(e){var r=ch.getBoundingClientRect();return e.clientX>=r.left-20&&e.clientX<=r.right+20&&e.clientY>=r.top-20&&e.clientY<=r.bottom+20}
  document.addEventListener("dragover",function(e){
    if(!api.arrastar||!arrTemImg(e))return;
    e.preventDefault();e.dataTransfer.dropEffect="none";
    if(arrNoMascote(e)&&Date.now()-arrUlt>400){arrUlt=Date.now();api.arrastar.entrou("mascote")}
  });
  document.addEventListener("drop",function(e){if(arrTemImg(e))e.preventDefault()});
  /* Du-Du 3D: olha para o mouse (o main manda a posição em relação à janela). Cabeça ≈ 70% da altura do boneco. */
  if(api.onCompMouse)api.onCompMouse(function(m){if(!d3||!m||sleeping||drag)return;var r=c3.getBoundingClientRect();if(!r.width)return;d3.olhar(m.x-(r.left+r.width/2),m.y-(r.bottom-r.height*.7))});
  if(api.cmdSfxConfig)Promise.resolve(api.cmdSfxConfig()).then(function(c){sfxOn=!(c&&c.enabled===false)}).catch(function(){});
  if(api.mudoGet)Promise.resolve(api.mudoGet()).then(function(v){mudoOn=!!v}).catch(function(){});
  if(api.onMudo)api.onMudo(function(v){mudoOn=!!v;if(v)passos(false)});
  if(api.onCompChar)api.onCompChar(setChars);
  if(api.onCompCfg)api.onCompCfg(setCfg);
  if(api.onCompSay)api.onCompSay(function(p){p=p||{};fala(p.text,!!p.err,p.humor,p.ms,!!p.sticky)});
  if(api.onCompChat)api.onCompChat(function(){chat?fechaChat():abreChat()});
  if(api.onCompTheme)api.onCompTheme(function(p){if(!p)return;try{p.alpha=Math.max(+p.alpha||.93,.9);window.estiloApply(document.documentElement,p)}catch(e){}});
  /* ✓ Mascote aparece completamente visível na borda direita (sem peek inicial) */
  setTimeout(function(){acorda();agendaPeek()},400);
  medeAltura();
})();
