# Lista do Du-Du

Montada em 22/12/2026 a partir do resumo do projeto. Para guardar algo, escreva na conversa: "anota: …".

## Agora

- [ ] (teste) Conferir no PC: Animatrix, quique do mascote e baixador minimizado
- [ ] (bug) Aviso no log: `cerebro:197 nomesBiblioteca is not a function` (29 vezes desde 21/12). Causa: `leitor-pdf.js` tem a função mas não exporta, então o cérebro nunca recebe os nomes da biblioteca
- [ ] (teste) Mandar para a めいか a 2.3.9 e perguntar se Duplicadas abre (antes travava o Du-Du com muitas fotos; consertado em 23/12)
- [ ] (teste) Voz da nuvem estourando os 8 s da primeira frase (4 vezes em 23/12, caiu na voz do Windows): observar; se continuar, subir o limite ou tentar de novo

## Depois

- [ ] (ajuste) Levar o padrão de editar, apagar e desfazer (`docs/padrao-acoes.md`) para Tarefas, Lembretes e predefinições das réguas; depois o resto da tabela
- [ ] (ajuste) Fase 0, parte 2b: passar para `dados.js` os módulos que ainda gravam JSON por conta própria (diário, lembretes, busca, Galeria, perfis de jogo…; 15 gravações, limite no `npm test`)
- [ ] (função) Fase 0, parte 3: registro de operações com desfazer (decidido em 23/12: registro + desfazer; as janelas ficam para depois)
- [ ] (ajuste) Fase 0: dados que só existem dentro das janelas (Galeria, Diário, Configurações, Leitor) para arquivo, como os lembretes
- [ ] (ajuste) Registrar os erros escondidos em catch vazio: restam 935 (limite no `npm test`). Bloco 1 feito em 23/12 (voz, cérebro, atualização). Próximo: `windows.js`
- [ ] (ajuste) Baixar o uso de memória, hoje cerca de 1,8 GB. Primeiro passo: criar as janelas de arrastar e a coluna de programas só quando forem usadas
- [ ] (ajuste) Deixar desligados por padrão os recursos muito pessoais
- [ ] (teste) Um amigo confirmar a busca por imagem e o "Quero desenhar"
- [ ] (ajuste) Padronizar as quebras de linha dos arquivos (CRLF e LF)
- [ ] (ajuste) Apagar o `Animatrix.exe` quebrado, confirmando antes qual é
- [ ] (decisão) Escolher se entram os "enfeites sutis"

## Ideias

- [ ] (função) Controle do PC e "Oficina do Stark" com a mão pela webcam, com tecla, pedal ou voz para clicar. Só quando houver webcam
- [ ] (função) "Mais ativo", partes 2 a 5: iniciativa própria, humor, memória e o controle "quanto ele se mete"
- [ ] (função) Tela "O que o Du-Du lembra"
