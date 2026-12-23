# Lista do Du-Du

Montada em 22/12/2026 a partir do resumo do projeto. Para guardar algo, escreva na conversa: "anota: …".

## Agora

- [ ] (teste) Ouvir a voz nova da 2.3.8 no PC e publicar a versão
- [ ] (teste) Conferir no PC: Animatrix, quique do mascote e baixador minimizado
- [ ] (bug) Aviso no log: `cerebro:197 nomesBiblioteca is not a function` (29 vezes desde 21/12). Causa: `leitor-pdf.js` tem a função mas não exporta, então o cérebro nunca recebe os nomes da biblioteca
- [ ] (teste) Mandar para a めいか a 2.3.8 e perguntar se Duplicadas abre (antes travava o Du-Du com muitas fotos; consertado em 23/12)
- [ ] (teste) Reiniciar o Du-Du e olhar o log: os 61 pontos novos do bloco 1 (voz, cérebro, atualização) só aparecem com o código novo rodando

## Depois

- [ ] (ajuste) Registrar os erros escondidos em catch vazio: restam 935 (limite no `npm test`). Bloco 1 feito em 23/12 (voz, cérebro, atualização). Próximo: `windows.js`
- [ ] (ajuste) Baixar o uso de memória, hoje cerca de 1,8 GB. Primeiro passo: criar as janelas de arrastar e a coluna de programas só quando forem usadas
- [ ] (ajuste) Deixar desligados por padrão os recursos muito pessoais
- [ ] (teste) Um amigo confirmar a busca por imagem e o "Quero desenhar"
- [ ] (ajuste) Padronizar as quebras de linha dos arquivos (CRLF e LF)
- [ ] (ajuste) Apagar o `Animatrix.exe` quebrado, confirmando antes qual é
- [ ] (decisão) Escolher se entram os "enfeites sutis"

## Ideias

- [ ] (função) "Mais ativo", partes 2 a 5: iniciativa própria, humor, memória e o controle "quanto ele se mete"
- [ ] (função) Tela "O que o Du-Du lembra"
