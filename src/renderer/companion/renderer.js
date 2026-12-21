/* ============================================================
 * companion/renderer.js — extraído de companion.html
 * Adaptador window.api no topo; lógica original inalterada.
 * ============================================================ */
(function(){
  /* --- Adaptador: todos os métodos já estão no preload (contextBridge é selado) --- */
  var api = window.api;

  /* --- Lógica original (inalterada) --- */
  var $=function(i){return document.getElementById(i)},root=$("root"),ch=$("ch"),bub=$("bub"),bt=$("bt"),q=$("q");
  var ultMove=0,chatT=0,chars=null,hitNow=false,ctrlNow=false,hover=false,chat=false,busy=false,drag=null,moved=false,peekT=0,hideT=0,sonoT=0,poseT=0,hist=[],hi=-1,sleeping=false;
  function pose(s,fb){if(!chars)return;var u=chars.imgs[s]||(fb&&chars.imgs[fb])||chars.imgs.idle;if(ch.getAttribute("src")!==u){ch.src=u}}
  function medeAltura(){var h=ch.offsetHeight||150;root.style.setProperty("--chh",h+"px")}
  ch.addEventListener("load",medeAltura);
  function setChars(p){chars=p&&p.imgs&&p.imgs.idle?p:null;if(!chars){ch.style.display="none";return}ch.style.display="";Object.keys(chars.imgs).forEach(function(k){var i=new Image();i.src=chars.imgs[k]});pose("idle");}
  function setCfg(c){c=c||{};if(c.lite)root.setAttribute("data-lite","1");else root.removeAttribute("data-lite");root.setAttribute("data-side",c.side==="left"?"left":"right");if(c.free)root.setAttribute("data-free","1");else root.removeAttribute("data-free");if(c.cw)root.style.setProperty("--cw",c.cw+"px");setTimeout(medeAltura,60)}
  /* Em jogo a janela recebe o mouse "repassado" e o mouseleave às vezes não chega (o mascote fica em
   * cima do minimapa do LoL): o hover só vale se houve movimento há pouco. */
  var DICA="Clique aqui e digite (Esc fecha).";
  function hoverVivo(){return hover&&Date.now()-ultMove<2500}
  function out(){clearTimeout(peekT);root.classList.remove("peek");acorda()}
  function agendaPeek(){clearTimeout(peekT);peekT=setTimeout(function(){if(!hoverVivo()&&!chat&&!bub.classList.contains("on")&&!drag)root.classList.add("peek")},2200)}
  function acorda(){if(sleeping){sleeping=false;root.classList.remove("sono");pose("idle")}clearTimeout(sonoT);sonoT=setTimeout(dorme,120000)}
  function dorme(){if(chat||busy||drag){sonoT=setTimeout(dorme,30000);return}sleeping=true;root.classList.add("sono");pose("sono","idle")}
  var scT=0;
  function rolar(el,len){cancelAnimationFrame(scT);el.scrollTop=0;if(el.scrollHeight<=el.clientHeight+2)return;var max=el.scrollHeight-el.clientHeight,dur=Math.max(2500,len*55),t0=null,stop=false;function st(){stop=true}el.addEventListener("wheel",st,{once:true});function f(ts){if(stop)return;if(t0==null)t0=ts+1200;if(ts<t0){scT=requestAnimationFrame(f);return}var p=Math.min(1,(ts-t0)/dur);el.scrollTop=max*p;if(p<1)scT=requestAnimationFrame(f)}scT=requestAnimationFrame(f)}
  function fala(t,err,humor,ms,sticky){
    if(!t)return;out();bub.classList.toggle("sticky",!!sticky);bt.textContent=t;bt.className="bt"+(err?" err":"");bub.classList.add("on");medeAltura();rolar(bt,t.length);
    if(humor)pose(humor,err?"erro":"ok");clearTimeout(poseT);poseT=setTimeout(function(){if(!busy)pose("idle")},6000);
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
    var t=q.value.trim();if(!t||busy)return;hist.unshift(t);hist=hist.slice(0,30);hi=-1;q.value="";busy=true;
    pose("pensando","idle");bt.className="bt";bt.textContent="…";medeAltura();
    api.runCmd(t,{}).then(function(r){busy=false;r=r||{};var txt=r.error||r.msg||"Pronto.";falaResposta(txt);armaChat();pose(r.humor||(r.error?"erro":"ok"),r.error?"erro":"ok");bt.className="bt"+(r.error?" err":"");bt.textContent=txt;medeAltura();rolar(bt,txt.length);clearTimeout(poseT);poseT=setTimeout(function(){pose("idle")},6000);}).catch(function(){busy=false;pose("erro","idle");bt.className="bt err";bt.textContent="Algo deu errado. Tente de novo.";medeAltura()});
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
    if(!drag)return;
    var dx=e.screenX-drag.x,dy=e.screenY-drag.y;if(!moved&&Math.abs(dx)+Math.abs(dy)<5)return;
    if(!moved){moved=true;root.classList.add("drag")}
    api.compMove(dx,dy);drag={x:e.screenX,y:e.screenY};
  });
  document.addEventListener("mouseleave",function(){hover=false;if(hitNow){hitNow=false;if(api.compHit)api.compHit(false)}agendaPeek()});
  ch.addEventListener("mousedown",function(e){if(e.button!==0)return;drag={x:e.screenX,y:e.screenY};moved=false;e.preventDefault()});
  window.addEventListener("mouseup",function(){if(!drag)return;var m=moved;drag=null;moved=false;root.classList.remove("drag");if(m)api.compDrop();else{chat?fechaChat():abreChat()}});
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
  if(api.onCompChar)api.onCompChar(setChars);
  if(api.onCompCfg)api.onCompCfg(setCfg);
  if(api.onCompSay)api.onCompSay(function(p){p=p||{};fala(p.text,!!p.err,p.humor,p.ms,!!p.sticky)});
  if(api.onCompChat)api.onCompChat(function(){chat?fechaChat():abreChat()});
  if(api.onCompTheme)api.onCompTheme(function(p){if(!p)return;try{p.alpha=Math.max(+p.alpha||.93,.9);window.estiloApply(document.documentElement,p)}catch(e){}});
  /* ✓ Mascote aparece completamente visível na borda direita (sem peek inicial) */
  setTimeout(function(){acorda();agendaPeek()},400);
  medeAltura();
})();
