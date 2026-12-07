# Exemplo: Testando o Sistema de Publicação

Este arquivo demonstra como testar o comando de publicação sem realmente publicar.

## Teste Local (Mock)

Para testar o reconhecimento de comandos sem fazer publicação real:

```javascript
// Carregar o módulo em ambiente de teste
const publisher = require('./src/main/features/release-publisher');

// Testar reconhecimento
console.log(publisher.parseComando('upar atualização'));
// Output: { tipo: 'publicar', descricao: '' }

console.log(publisher.parseComando('upar atualização: melhorei a voz'));
// Output: { tipo: 'publicar', descricao: 'melhorei a voz' }

// Verificar ambiente
console.log('Dev environment:', publisher.isDevEnvironment());
console.log('Has GitHub token:', publisher.hasGithubToken());
```

## Suite de Testes

Execute a suite completa de testes:

```bash
# Todos os testes incluindo release-publisher
npm test

# Apenas testes do release-publisher
node tests/test-release-publisher.js
```

## Fluxo Completo (Dry Run)

Se você quiser testar todo o fluxo **sem** fazer commit real:

1. **Configure uma branch de teste:**
   ```bash
   git checkout -b test-release
   ```

2. **Execute o comando:**
   ```
   upar atualização: teste de publicação
   ```

3. **Observe as notificações:**
   - ✓ "Preparando publicação…"
   - ✓ "Versão incrementada: X.Y.Z → X.Y.(Z+1)"
   - ✓ "Executando testes…"
   - (Se falhar aqui, os arquivos são revertidos automaticamente)

4. **Reverta manualmente se precisar:**
   ```bash
   git checkout package.json src/release-notes.json
   git checkout main
   git branch -D test-release
   ```

## Checklist Pré-Publicação

Antes de publicar para produção:

- [ ] Todos os testes passam (`npm test`)
- [ ] Sem alterações não commitadas (`git status`)
- [ ] Branch `main` atualizada
- [ ] `GH_TOKEN` configurado
- [ ] Descrição clara e significativa
- [ ] Código revisado e funcional

## Validação Manual

Após publicar, valide:

1. **GitHub Release criado:**
   - Acesse: https://github.com/pequenolil/Dudu-v2/releases
   - ✓ Release `vX.Y.Z` presente
   - ✓ Instalador `.exe` anexado

2. **Auto-update funcionando:**
   - Em outra máquina, rode versão antiga
   - Digite: `atualize-se`
   - ✓ Detecta nova versão
   - ✓ Baixa e instala

3. **Release notes:**
   - ✓ Descrição aparece corretamente
   - ✓ Novidades listadas

## Rollback (Se Necessário)

Se algo der errado:

```bash
# 1. Deletar release no GitHub
# (interface web: https://github.com/pequenolil/Dudu-v2/releases)

# 2. Reverter commit
git revert HEAD
git push origin main

# 3. Corrigir versão no package.json
# (editar manualmente para versão anterior)
```

---

**Nota:** O teste completo só funciona em ambiente de desenvolvimento com Git configurado.
