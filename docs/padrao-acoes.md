# Padrão de ações básicas do Du-Du

Criado em 29/12/2026, a pedido do Lucas: "você programou os comentários, mas eu não consigo nem apagar e nem editar eles".

**A regra em uma frase:** tudo que a pessoa cria, ela consegue editar, apagar e voltar atrás, sempre do mesmo jeito.

Peças prontas em `src/renderer/shared/acoes.js` (`window.DuAcoes`). Primeiro uso: `renderer/mural/comentarios.js`.

## As 10 regras

1. **Criou, tem que dar para editar e apagar.** Vale para comentário, tarefa, régua, predefinição, coluna, etiqueta, tudo.
2. **Um lugar só para as ações.** O item tem um `⋯` sempre visível, e o botão direito abre o mesmo menu. Nada pode existir só no botão direito, só no clique duplo ou só num atalho.
3. **Mesma ordem no menu:** Editar, ações do item, Copiar, e Apagar por último, em vermelho.
4. **Editar é ali mesmo**, sem janela nova. Enter salva, Esc volta como estava, clicar fora salva. Em texto longo, Shift+Enter quebra a linha. Clique duplo no texto é atalho para Editar.
5. **Vazio não apaga.** Salvar um campo vazio volta ao texto de antes.
6. **Apagar é na hora, com "Desfazer"** no aviso por 7 segundos. Sem "tem certeza?".
7. **Perguntar antes só quando não tem volta** ou quando atinge muita coisa (excluir arquivo do PC, mudar tags no Eagle, gastar dinheiro). A pergunta diz o que vai sumir, e o botão diz a ação ("Excluir 12 imagens"), não "OK".
8. **O nome diz o que acontece.** "Resolver" guarda, "Apagar" apaga, "Tirar da lista" não mexe no arquivo.
9. **Nada escrito se perde.** Fechar sem enviar guarda o rascunho. Salvou, copiou ou falhou: a tela avisa.
10. **Teclado.** Esc fecha o que está por cima, setas andam no menu, e uma tecla num menu ou campo nunca mexe na janela de baixo.

## Como usar

```js
DuAcoes.liga(linha, function () { return [
  { nome: 'Editar', fn: function () { DuAcoes.edita(elTexto, item.txt, { varias: true, salva: grava }); } },
  { nome: 'Copiar texto', fn: copia },
  { nome: 'Apagar', perigo: true, fn: function () { tira(item); DuAcoes.apagou('Comentário apagado.', function () { devolve(item, posicao); }); } }
]; });
```

- A janela precisa carregar `shared/base.css` e `shared/acoes.js`.
- Janelinha que fecha com clique fora: ignore o clique se `DuAcoes.dentro(ev.target)`.
- Desfazer devolve no mesmo lugar e não duplica se for clicado duas vezes.

## Lista para conferir antes de entregar qualquer função nova

- [ ] Dá para criar, ver, editar e apagar?
- [ ] Dá para desfazer o apagar?
- [ ] As ações aparecem sem adivinhar (o `⋯` está lá)?
- [ ] Enter, Esc e clicar fora fazem o esperado?
- [ ] Lista vazia explica o que fazer?
- [ ] Erro ao salvar aparece na tela?
- [ ] Fecha e abre de novo: continua tudo lá?
- [ ] Nome comprido e lista grande não quebram a tela?

## Onde o Du-Du ainda foge do padrão (lido no código em 29/12)

| Onde | O que falta | Prioridade |
|---|---|---|
| Tarefas | ✕ e "🗑 apagar" apagam na hora, sem Desfazer | Alta |
| Lembretes | ✕ apaga na hora, sem Desfazer; não achei como editar o nome | Alta |
| Réguas: predefinições | Apagar só no botão direito, duas vezes; não dá para renomear nem atualizar | Alta |
| Réguas: "Limpar" | Tira tudo de uma vez, sem Desfazer | Alta |
| Perspectiva, réguas e objetos 3D | Tirar um ponto ou objeto sem Desfazer | Média |
| Correções de inglês | Só "apagar todas"; não dá para apagar uma | Média |
| Programas | Remover pergunta e não tem Desfazer; não tem Editar (só digitando o apelido de novo) | Média |
| Diário | 🗑 pede dois cliques; sem Desfazer | Média |
| Mural: itens, linhas e colunas | Ctrl+Z desfaz, mas nada na tela avisa | Média |
| Gatilhos e Modos | Editam bem; trocar a pergunta por Desfazer | Baixa |
| Quadros de vídeo: "Abertos antes" | Não achei como tirar um da lista | Baixa |
| Galeria: estilo, pasta, grupo | Várias perguntas; algumas podem virar Desfazer | Baixa |

Já no padrão: **comentários do Mural**.

## De onde vieram as regras

- Nielsen Norman Group, 10 heurísticas (desfazer, saída clara, consistência): https://www.nngroup.com/articles/ten-usability-heuristics/
- Nielsen Norman Group, quando perguntar antes: https://www.nngroup.com/articles/confirmation-dialog/
- Menu do botão direito não pode ser o único caminho: https://www.sap.com/design-system/btp/components/extensions/contextual-menus/usage
- Chrome, botão de menu visível junto do botão direito: https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/context-menu
- Apple, ação que apaga no fim do menu: https://developer-rno.apple.com/design/human-interface-guidelines/components/menus-and-actions/context-menus
