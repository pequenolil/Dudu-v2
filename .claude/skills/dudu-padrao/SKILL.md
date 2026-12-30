---
name: dudu-padrao
description: Regras obrigatórias de backup, testes, CRLF e padrão de ações do Du-Du v2. Ativar antes de editar qualquer arquivo do projeto.
---

# Regras Críticas do Du-Du v2

1. **Backup antes e depois (sem sobrescrever):**
   - Antes de alterar qualquer arquivo, crie `backups-codigo\codigo-AAAA-MM-DD-antes-<sessao>.zip` com os arquivos originais que serão tocados. Use sufixos numerados (`tracking-3`, `mural-2`, etc.) para nunca regravar um ZIP anterior.
   - Depois de concluir, crie `backups-codigo\codigo-AAAA-MM-DD-depois-<sessao>.zip` e gere `backups-codigo\resumo-<sessao>.md`.

2. **Padrão de ações (tudo que o usuário cria):**
   - Botão `⋯` visível + menu no botão direito.
   - Ordem: Editar -> outras ações -> Copiar -> Apagar (em vermelho).
   - Editar no próprio lugar (Enter salva, Esc cancela, clicar fora salva).
   - Apagar imediato com barra de **Desfazer por 7 segundos** (`DuAcoes.apagou`).

3. **Integridade do código Electron/Windows:**
   - Todo `catch` usa `_avisaErro('arquivo:linha', e)` ou `/* esperado: motivo */`. Se alterar linhas, rode `node tests/renumera-avisos.js`.
   - Preserve **CRLF** em `command/index.html`, `command/styles.css`, `aparencia.html` (com BOM), `settings/index.html` e `.gitignore`.
   - Nunca use `prompt()` (use `window.perguntaTexto` de `shared/pergunta.js`).
   - Sempre rode `npm test` antes de finalizar.
