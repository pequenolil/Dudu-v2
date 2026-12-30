# Instruções para a IA: Du-Du v2

Companheiro de desktop para Windows, em Electron e Node, com HTML, CSS e JS. Amigos do dono já usam.
Responda em português, com frases curtas e sem supor que a pessoa lê código.

## Como organizar o trabalho

A pessoa trabalha no impulso e mistura assuntos. Organize por ela, sem cobrar.

1. **Lista única:** `LISTA.md`, nesta pasta, com *Agora*, *Depois* e *Ideias*. Uma linha por item, marcada como bug, ajuste ou função.
2. **"Anota: …"** quer dizer só guardar na `LISTA.md`. Responda "anotado" e continue o que estava fazendo. Não implemente.
3. **Pedido pequeno:** faça direto. **Pedido grande** (vários arquivos ou mais de um dia): avise que merece conversa própria e escreva a primeira mensagem para colar lá.
4. **Ao terminar algo:** tire da `LISTA.md` e registre decisões ou testes pendentes que uma conversa nova precise saber.
5. **"Fecha a semana"** quer dizer: atualize a `LISTA.md`, diga o que ficou só nesta conversa e escreva a primeira mensagem da próxima.
6. **"O que faço agora?"** quer dizer: sugira até três itens da `LISTA.md`, com pelo menos um conserto.
7. Se não der para saber se algo é bug ou escolha, ou onde vai ser usado, pergunte em uma linha antes de fazer.

## Regras fixas

- Faça backup em `backups-codigo` antes de mudança grande.
- Não use o PC da pessoa (mouse, teclado, programas) sem pedir.
- Nunca escreva chaves, senhas ou dados pessoais em código, log, `LISTA.md` ou neste arquivo. A pasta vai para o GitHub.
- Tudo que a pessoa cria tem que dar para editar, apagar e desfazer, do mesmo jeito em todas as janelas: siga `docs/padrao-acoes.md` e use `src/renderer/shared/acoes.js`. Confira a lista do fim daquele arquivo antes de entregar função nova.
- Só publique uma versão quando a pessoa pedir.
- Não renomeie o `Animatrix.exe`: o Godot exige o mesmo nome do arquivo `.pck`.
- Depois de mudar código, rode `npm test`. Se não der para rodar ou testar no PC real, diga isso.
- Se duas correções do mesmo problema falharem, pare e diga que informação falta.
- Dados do usuário (.json em %AppData%\dudu-v2) são lidos e gravados pela camada única `src/main/dados.js` (`ler`, `gravar`, `gravarDepois`, `apagar`): gravação atômica com `.bak`, e arquivo estragado nunca é sobrescrito sem guardar uma cópia. Não grave JSON direto com `fs.writeFileSync`: o `npm test` conta essas gravações (`tests/dados.js`) e falha se subirem.
- Erro nunca some em silêncio. Todo `catch` registra com a função única `_avisaErro('arquivo:linha', e)` (`src/main/utils/aviso-erro.js`), ou, se falhar for normal e não mudar nada, fica marcado assim: `catch (_) { /* esperado: motivo curto */ }`. O `npm test` conta os catches vazios e falha se o total passar do limite em `tests/catches-silenciosos.js`. Ao limpar um bloco, baixe o limite. Depois de mexer em linhas com `_avisaErro`, rode `node tests/renumera-avisos.js`.

## Onde procurar

- `ARCHITECTURE.md`: mapa geral. É do começo da v2, então confirme no código o que for importante.
- `docs/publicar-atualizacao.md`: como a publicação funciona.
- `HANDOFF.md`: descreve o Du-Du **antigo**, de antes da v2. Não use como guia do código atual.
- `PLANO.md`: fases iniciais, quase todas concluídas. O que vale agora está na `LISTA.md`.
- Não leia `node_modules`, `dist`, `dist-galeria`, `backups-codigo` nem `package-lock.json` sem necessidade.
