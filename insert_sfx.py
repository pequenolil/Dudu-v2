#!/usr/bin/env python3
# -*- coding: utf-8 -*-

path = r'c:\Lembretes Postit\dudu-v2\src\renderer\command\renderer.js'
content = open(path, 'r', encoding='utf-8').read()

# Novo código a inserir antes de reset()
new_code = '''  /* Carrega config de sons e inicializa sfxEnabled */
  if(window.api&&window.api.cmdSfxConfig){
    window.api.cmdSfxConfig().then(function(cfg){
      sfxEnabled=!!(cfg&&cfg.sounds&&cfg.sounds.enabled);
    }).catch(function(){sfxEnabled=false;});
  }
  '''

# Encontra o local para inserir (antes de reset())
old = '  reset();'
new = new_code + old

content = content.replace(old, new)
open(path, 'w', encoding='utf-8').write(content)
print('Handler added for sfxConfig')
