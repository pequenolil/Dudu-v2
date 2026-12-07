#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Restaura os efeitos sonoros da barra de comando de forma limpa.
"""

path = r'c:\Lembretes Postit\dudu-v2\src\renderer\command\renderer.js'

# Lê o arquivo original do HTML
html_path = r'c:\Lembretes Postit\lembretes-postit\lembretes-postit\comando.html'

try:
    html_content = open(html_path, 'r', encoding='utf-8').read()
    
    # Extrai o script do HTML (procura por <script type="module">...</script>)
    # Para simplificar, vou procurar pela função sfx e copiar o trecho
    
    # Mas como é complexo, vou apenas criar um novo arquivo bem estruturado
    
    # Lê o arquivo atual (corrompido)
    current = open(path, 'r', encoding='utf-8', errors='ignore').read()
    
    # Encontra os marcos estruturais que podemos aproveitar
    # e reescreve apenas a seção de SFX
    
    # Procura pelo início da seção de SFX (linha onde tem "var aud")
    start_marker = 'var aud=null;'
    end_marker = '(function(){var pl=document.getElementById("pill")'
    
    if start_marker in current and end_marker in current:
        before = current[:current.find(start_marker)]
        after = current[current.find(end_marker):]
        
        # Reconstrói a seção de SFX
        sfx_section = '''var aud=null;   // som ao abrir a barra: será carregado na inicialização
   var sfxEnabled=false;   // efeitos sonoros da barra: lido da config
   var gctx=null;
   var GV={};function gvFator(){var st=document.documentElement.getAttribute("data-sty"),v=GV[st];return (v==null?(st==="cmin"?15:100):+v)/100}
   var SFXDUR={forte:4.5,fraco:4.5,longo:2.5};
   var SFXMAP={cyber:"cyber",cmin:"cyber",capri:"cyber",gameboy:"gameboy",vhs:"vhs"},sfxPool={};
   function sfx(tipo){if(!sfxEnabled)return false;var k=SFXMAP[document.documentElement.getAttribute("data-sty")];if(!k)return false;var u="../../../assets/sons-barra/glitch-"+k+"-"+tipo+".mp3";try{var a=sfxPool[u];if(!a){a=new Audio(u);a.preload="auto";sfxPool[u]=a}var c=a.cloneNode();c.volume=Math.min(1,(tipo==="longo"?.22:tipo==="fraco"?.1:.16)*gvFator());try{c.preservesPitch=true;c.playbackRate=1/Math.max(1,SFXDUR[tipo]||1)}catch(e){}var p=c.play();if(p&&p.catch)p.catch(function(){if(k==="cyber")glitchSom(tipo==="fraco")});return true}catch(e){return false}}
   function somGlitch(fraco){if(!sfxEnabled)return;try{var AC2=window.AudioContext||window.webkitAudioContext;if(!AC2)return;gctx=gctx||new AC2();var c=gctx;if(c.state==="suspended")c.resume();var t=c.currentTime+.03,out=c.createGain();out.gain.value=.03*gvFator();out.connect(c.destination);for(var i=0;i<(fraco?2:4);i++){var o=c.createOscillator(),eg=c.createGain(),s2=t+i*.045+Math.random()*.02,d=.022+Math.random()*.03;o.type=i%2?"square":"sawtooth";o.frequency.setValueAtTime(300+Math.random()*2200,s2);o.frequency.exponentialRampToValueAtTime(100+Math.random()*3000,s2+d);eg.gain.setValueAtTime(0,s2);eg.gain.linearRampToValueAtTime(1,s2+.003);eg.gain.linearRampToValueAtTime(0,s2+d);o.connect(eg);eg.connect(out);o.start(s2);o.stop(s2+d+.01);}if(fraco)return;var n=c.createBuffer(1,Math.floor(c.sampleRate*.12),c.sampleRate),aa=n.getChannelData(0),step=Math.floor(c.sampleRate*.012);for(var j=0;j<aa.length;j++)aa[j]=(Math.random()*2-1)*((Math.floor(j/step)%2)?1:.15);var src=c.createBufferSource(),ng=c.createGain();src.buffer=n;ng.gain.setValueAtTime(.45,t);ng.gain.linearRampToValueAtTime(0,t+.12);src.connect(ng);ng.connect(out);src.start(t);}catch(e){}}
   function glitchSom(fraco){try{var AC2=window.AudioContext||window.webkitAudioContext;if(!AC2)return;gctx=gctx||new AC2();var c=gctx;if(c.state==="suspended")c.resume();var t=c.currentTime+.03,out=c.createGain();out.gain.value=.03*gvFator();out.connect(c.destination);for(var i=0;i<(fraco?2:4);i++){var o=c.createOscillator(),eg=c.createGain(),s2=t+i*.045+Math.random()*.02,d=.022+Math.random()*.03;o.type=i%2?"square":"sawtooth";o.frequency.setValueAtTime(300+Math.random()*2200,s2);o.frequency.exponentialRampToValueAtTime(100+Math.random()*3000,s2+d);eg.gain.setValueAtTime(0,s2);eg.gain.linearRampToValueAtTime(1,s2+.003);eg.gain.linearRampToValueAtTime(0,s2+d);o.connect(eg);eg.connect(out);o.start(s2);o.stop(s2+d+.01);}if(fraco)return;var n=c.createBuffer(1,Math.floor(c.sampleRate*.12),c.sampleRate),aa=n.getChannelData(0),step=Math.floor(c.sampleRate*.012);for(var j=0;j<aa.length;j++)aa[j]=(Math.random()*2-1)*((Math.floor(j/step)%2)?1:.15);var src=c.createBufferSource(),ng=c.createGain();src.buffer=n;ng.gain.setValueAtTime(.45,t);ng.gain.linearRampToValueAtTime(0,t+.12);src.connect(ng);ng.connect(out);src.start(t);}catch(e){}}\n   '''
        
        new_content = before + sfx_section + after
        open(path, 'w', encoding='utf-8').write(new_content)
        print('Successfully restored SFX section')
    else:
        print('Could not find markers in file')
except Exception as e:
    print(f'Error: {e}')
