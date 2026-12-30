---
name: dudu-ui
description: Diretrizes de UI, temas variados, ícones e acabamento visual do Du-Du v2. Ativar sempre que criar ou editar telas, barras, CSS ou componentes visuais.
---

# Diretrizes de Interface (UI) do Du-Du v2

1. **Respeito à identidade de cada janela e tema:**
   - O Du-Du v2 possui **estilos visuais variados** conforme a janela e o tema ativo em `aparencia.html` (ex.: barra de comandos em Liquid Glass, Eizou em tema escuro de estúdio, Mural estilo canvas visual, overlay transparente).
   - Antes de estilizar, **leia a janela alvo e `aparencia.html`** para seguir a linguagem visual daquela superfície específica — nunca sobrescreva a identidade de uma tela com o estilo de outra sem o Lucas pedir.

2. **Princípios que valem em qualquer estilo:**
   - **Zero emojis:** nunca use emojis em botões, títulos, avisos ou menus.
   - **Iconografia coerente:** ícones de linha (SVG) do mesmo tamanho e espessura dentro do mesmo componente.
   - **Clareza e controle:** botões visíveis em vez de atalhos escondidos; rótulos curtos e diretos em português do Brasil.
   - **Boa legibilidade:** contraste adequado tanto em fundos escuros quanto em superfícies translúcidas/vidro.

3. **Stack e Arquitetura Visual:**
   - **HTML, CSS e JavaScript puros** (sem React, sem Tailwind, sem etapas de build).
   - Reutilize componentes comuns de `src/renderer/shared/base.css` e `src/renderer/shared/acoes.js` sem engessar o visual específico da janela.
   - Preserve sempre as quebras de linha **CRLF** e **BOM** nos arquivos HTML/CSS que já os utilizam.
