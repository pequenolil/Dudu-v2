/* Voz das respostas da barra (motor, voz do Windows, velocidade, tom, estilo, Fish/ElevenLabs/local).
 * Veio da janela Aparência para cá em 27/12 (pedido do Lucas: "não faz sentido em aparência"). Lê e grava pelo
 * mesmo caminho de antes (aparenciaGet / aparenciaSet {voz}), então nada muda no que fica salvo. */
(function () {
  var sec = document.getElementById("vozRespostas");
  if (!sec || !window.api || !window.api.aparenciaGet) return;
  var S = null;
  function render() { if (!S) return; vozRender(); elvRender(); isLoadingVoz = false; }
  async function set(p) { S = await window.api.aparenciaSet(p); render(); }
  var VRE={pt:/^pt/i,en:/^en/i,ja:/^ja/i},VNOME={pt:"português",en:"inglês",ja:"japonês"},VAMOSTRA={pt:"Oi! Eu sou o Du-Du.",en:"Hi! I'm Du-Du.",ja:"こんにちは！ドゥドゥです。"};
  function vozes(l){try{return speechSynthesis.getVoices().filter(function(v){return VRE[l].test(v.lang)})}catch(e){return[]}}
  function vozRender(){isLoadingVoz=true;
    var v=S.voz||{},l=v.lang||"pt";
    document.getElementById("vozon").checked=!!v.on;document.getElementById("vozlang").value=l;
    var sel=document.getElementById("vozsel");sel.textContent="";
    var o=document.createElement("option");o.value="";o.textContent="Automática";sel.appendChild(o);
    vozes(l).forEach(function(x){var e=document.createElement("option");e.value=x.name;e.textContent=x.name;sel.appendChild(e)});
    sel.value=(v.nomes&&v.nomes[l])||"";
    [["rate",1.08],["pitch",1.7],["vol",.9]].forEach(function(k){var val=v[k[0]]||k[1];document.getElementById("voz"+k[0]).value=Math.round(val*100);document.getElementById("voz"+k[0]+"v").textContent=Math.round(val*100)+"%"});
    var all=[];try{all=speechSynthesis.getVoices()}catch(e){}
    document.getElementById("vozresumo").textContent="Vozes instaladas ("+all.length+")";
    document.getElementById("vozlista").textContent=all.length?all.map(function(x){return x.name+" — "+x.lang}).join("\n"):"Nenhuma voz encontrada (o Windows ainda pode estar carregando: reabra a janela).";
    document.getElementById("vozlista").style.whiteSpace="pre-line";
    document.getElementById("vozaviso").textContent=vozes(l).length?(l==="pt"?"":"As respostas são traduzidas para falar em "+VNOME[l]+" (as mais comuns direto; as outras pela IA, se estiver configurada)."):"Nenhuma voz de "+VNOME[l]+" instalada no Windows. Instale em Configurações > Hora e idioma > Fala. Sem ela, a Du-Du fala em inglês (traduzido) se houver voz de inglês, ou fica quieta.";
  }
  var ELVERR={"sem-chave":"Falta a chave: ponha \"elevenKey\" no config.json.","chave":"O ElevenLabs recusou a chave (confira o elevenKey).","creditos":"Acabaram os créditos ou o limite do plano.","limite":"Limite mensal do Du-Du atingido (elevenLimite).","rede":"Sem conexão com o ElevenLabs.","longo":"Frase longa demais (elevenMax).","vazio":"Nada para falar."};
  function elvErro(c){return ELVERR[c]||("Erro do ElevenLabs ("+c+").")}
  function elvCred(c){
    var box=document.getElementById("elvcred"),g=document.getElementById("elvcg");
    if(!c||!(c.limite>0)||!S){box.style.display="none";return}
    box.style.display="";window.estiloApply(box,{estilo:S.estilo,cor:S.cor,cor2:S.cor2});
    var pc=Math.max(0,Math.min(100,Math.round(c.resta/c.limite*100))),f=function(n){return n.toLocaleString("pt-BR")};
    document.getElementById("elvcn").textContent="Restam "+f(c.resta)+" de "+f(c.limite)+" créditos"+(c.fonte==="local"?" (estimado)":"");
    document.getElementById("elvcp").textContent=pc+"%";g.style.setProperty("--cgp",pc+"%");g.classList.toggle("low",pc<=20);
  }
  var elvCarregado=false;
  function elvRender(){
    var v=S.voz||{},box=document.getElementById("elvbox"),fb=document.getElementById("fishbox"),fish=v.motor==="eleven"&&v.provedor==="fish",loc=v.motor==="eleven"&&v.provedor==="local",lb=document.getElementById("localbox");
    document.getElementById("vozmotor").value=v.motor==="eleven"?(loc?"local":fish?"fish":"eleven"):"windows";
    fb.style.display=fish?"block":"none";lb.style.display=loc?"block":"none";box.style.display=(v.motor==="eleven"&&!fish&&!loc)?"block":"none";
    if(loc){document.getElementById("loctipo").value=v.localTipo==="gsv"?"gsv":"xtts";document.getElementById("locurl").value=v.localUrl||"";document.getElementById("locref").value=v.localRef||"";document.getElementById("locreft").value=v.localRefTexto||"";var lt=v.elevenOk?"Pronto. Ligue o servidor no PC antes. Se ele estiver desligado, o Du-Du usa o Fish ou o ElevenLabs (se configurados). Teste com o comando teste voz.":"Falta a voz de referência.";if(v.elevenErro)lt+=" Última falha: "+(({"local-off":"servidor local desligado ou endereço errado","http-vazio":"o servidor devolveu áudio vazio"})[v.elevenErro]||v.elevenErro)+".";document.getElementById("locinfo").textContent=lt;return}
    if(fish){document.getElementById("fishid").value=v.fishId||"";var ft=v.elevenOk?"Pronto. Para ouvir, use o botão Ouvir ou o comando teste voz.":"Falta a chave do Fish Audio e o ID da voz (campos acima).";if(v.elevenErro)ft+=" Última falha: "+(({"chave":"o Fish Audio recusou a chave","creditos":"limite ou saldo do Fish Audio","rede":"sem conexão","sem-chave":"falta chave ou ID"})[v.elevenErro]||v.elevenErro)+".";document.getElementById("fishinfo").textContent=ft;return}
    if(v.motor!=="eleven")return;
    document.getElementById("elvid").value=v.elevenId||"";
    var t=v.elevenOk?"Pronto. Gasto neste mês pela Du-Du: "+(v.elevenUsoMes||0)+" caracteres. Tom não vale aqui; velocidade e volume sim.":"Falta a chave (\"elevenKey\" no config.json) e a voz (escolha acima ou cole o ID, ou use \"elevenVoz\" no config.json).";
    if(v.elevenErro)t+=" Última falha: "+elvErro(v.elevenErro);
    document.getElementById("elvinfo").textContent=t;
    elvCred(v.cred);window.api.elevenCreditos(false).then(function(c){if(c&&!c.erro)elvCred(c)}).catch(function(){});
    if(!elvCarregado){elvCarregado=true;
      window.api.elevenVozes().then(function(r){
        var sel=document.getElementById("elvsel");sel.textContent="";var o=document.createElement("option");o.value="";o.textContent=(r&&r.vozes)?"Escolha uma voz":"(não consegui listar: cole o ID)";sel.appendChild(o);
        ((r&&r.vozes)||[]).forEach(function(x){var e=document.createElement("option");e.value=x.id;e.textContent=x.nome;sel.appendChild(e)});
        sel.value=(S.voz&&S.voz.elevenId)||"";
      });
    }
  }
  var isLoadingVoz=false;function vozSet(p){if(isLoadingVoz)return;set({voz:p})}
  document.getElementById("vozmotor").onchange=function(){var m=this.value;vozSet(m==="windows"?{motor:"windows"}:{motor:"eleven",provedor:m==="fish"?"fish":m==="local"?"local":"eleven"})};
  document.getElementById("loctipo").onchange=function(){vozSet({localTipo:this.value})};
  document.getElementById("locurl").onchange=function(){vozSet({localUrl:this.value})};
  document.getElementById("locref").onchange=function(){vozSet({localRef:this.value})};
  document.getElementById("locreft").onchange=function(){vozSet({localRefTexto:this.value})};
  document.getElementById("fishid").onchange=function(){vozSet({fishId:this.value})};
  var fp=document.getElementById("fishpronta");if(fp)fp.onchange=function(){if(!this.value)return;var f=document.getElementById("fishid");f.value=this.value;this.value="";vozSet({fishId:f.value})};   /* vozes prontas (28/12) */
  document.getElementById("fishkeysave").onclick=function(){
    var inp=document.getElementById("fishkey"),info=document.getElementById("fishinfo");
    window.api.fishChave(inp.value).then(function(r){
      if(r&&r.ok){inp.value="";window.api.aparenciaGet().then(function(x){S=x;elvRender();document.getElementById("fishinfo").textContent="Chave salva. "+document.getElementById("fishinfo").textContent})}
      else info.textContent=({formato:"Essa chave não parece válida (sem espaços, ao menos 20 caracteres).",arquivo:"O config.json da pasta de dados tem erro de sintaxe; não mexi nele.",gravar:"Não consegui gravar o arquivo."})[r&&r.erro]||"Não consegui salvar a chave."
    })
  };
  document.getElementById("elvsel").onchange=function(){document.getElementById("elvid").value=this.value;vozSet({elevenId:this.value})};
  document.getElementById("elvkeysave").onclick=function(){
    var inp=document.getElementById("elvkey"),info=document.getElementById("elvinfo");
    window.api.elevenChave(inp.value).then(function(r){
      if(r&&r.ok){inp.value="";window.api.aparenciaGet().then(function(x){S=x;elvRender();document.getElementById("elvinfo").textContent="Chave salva. "+document.getElementById("elvinfo").textContent})}
      else info.textContent=({formato:"Essa chave não parece válida (sem espaços, ao menos 20 caracteres).",arquivo:"O config.json da pasta de dados tem erro de sintaxe; não mexi nele.",gravar:"Não consegui gravar o arquivo."})[r&&r.erro]||"Não consegui salvar a chave."
    })
  };
  document.getElementById("elvid").onchange=function(){vozSet({elevenId:this.value})};
  /* os botões [data-link] (sites das chaves) já são ligados pelo renderer.js desta janela */
  try{speechSynthesis.onvoiceschanged=function(){if(S)vozRender()}}catch(e){}
  document.getElementById("vozon").onchange=function(){vozSet({on:this.checked})};
  document.getElementById("vozlang").onchange=function(){vozSet({lang:this.value})};
  document.getElementById("vozsel").onchange=function(){var n={};n[(S.voz&&S.voz.lang)||"pt"]=this.value;vozSet({nomes:n})};
  ["rate","pitch","vol"].forEach(function(k){document.getElementById("voz"+k).onchange=function(){var p={};p[k]=this.value/100;vozSet(p)}});
  Array.prototype.forEach.call(document.querySelectorAll("[data-vp]"),function(b){b.onclick=function(){var x=b.getAttribute("data-vp").split(",");vozSet({pitch:x[0]/100,rate:x[1]/100});setTimeout(function(){document.getElementById("voztest").click()},300)}});
  document.getElementById("voztest").onclick=function(){
    var v0=S.voz||{},l0=v0.lang||"pt";
    if(v0.motor==="eleven"){
      window.api.cmdEleven(VAMOSTRA[l0],l0).then(function(r){
        if(!r||!r.audio){document.getElementById("elvinfo").textContent="Falhou: "+elvErro(r&&r.erro);return}
        var au=new Audio("data:audio/mpeg;base64,"+r.audio);au.volume=Math.min(1,v0.vol||.9);au.playbackRate=Math.max(.7,Math.min(1.25,v0.rate||1));au.play();
        window.api.aparenciaGet().then(function(x){S=x;elvRender()});
      });
      return;
    }
    try{var v=S.voz||{},l=v.lang||"pt",u=new SpeechSynthesisUtterance(VAMOSTRA[l]),x=vozes(l),nm=v.nomes&&v.nomes[l];
      u.voice=x.find(function(y){return y.name===nm})||x[0]||null;u.lang=l==="en"?"en-US":l==="ja"?"ja-JP":"pt-BR";u.rate=v.rate||1;u.pitch=v.pitch||1.7;u.volume=v.vol||.9;
      speechSynthesis.cancel();speechSynthesis.speak(u)}catch(e){}
  };
  window.api.aparenciaGet().then(function (x) { S = x; render(); });
})();
