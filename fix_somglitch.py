#!/usr/bin/env python3
# -*- coding: utf-8 -*-

path = r'c:\Lembretes Postit\dudu-v2\src\renderer\command\renderer.js'
content = open(path, 'r', encoding='utf-8').read()

# Encontra e remove o lixo da linha somGlitch
# A linha deveria ser: function somGlitch(fraco){if(!sfxEnabled)return;try{...
# Mas ficou: function somGlitch(fraco){if(!sfxEnabled)return; (sÃ³ o visual)

# Vou procurar e substituir o trecho errado por uma versão limpa
old_bad = 'function somGlitch(fraco){if(!sfxEnabled)return; ('
new_good = 'function somGlitch(fraco){if(!sfxEnabled)return;try{var AC2'

# Mas como tem encoding problem, vou fazer diferente
# Vou encontrar o ponto certo e reconstruir
import re

# Remove a parte problemática - tudo que tem "return;" seguido de lixo antes de "try"
pattern = r'function somGlitch\(fraco\)\{if\(!sfxEnabled\)return;[^t]*try'
replacement = 'function somGlitch(fraco){if(!sfxEnabled)return;try'

content = re.sub(pattern, replacement, content)

open(path, 'w', encoding='utf-8').write(content)
print('Fixed somGlitch')
