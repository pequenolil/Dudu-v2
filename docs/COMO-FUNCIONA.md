# Como Funciona: Sistema de Publicação Automática

## Fluxo Geral

```
Usuário: "upar atualização: melhorei a voz"
    ↓
v1-command-executor.js (linha 826)
    ↓
release-publisher.handleCommand()
    ↓
Pipeline Automático (7 etapas)
    ↓
GitHub Release Publicado! 🎉
```

## Pipeline Detalhado

### 1. Validação de Ambiente
```javascript
isDevEnvironment() → .git existe + não empacotado
hasGithubToken() → GH_TOKEN configurado
```

### 2. Incremento de Versão
```javascript
"2.1.0" → "2.1.1" (patch++)
Salva package.json
```

### 3. Release Notes
```javascript
Adiciona em src/release-notes.json:
{
  "2.1.1": {
    "titulo": "Du-Du 2.1.1",
    "resumo": "melhorei a voz",
    "novidades": ["melhorei a voz"]
  }
}
```

### 4. Testes
```javascript
npm test → Se falhar: rollback + aborta
          Se passar: continua
```

### 5. Git
```javascript
git add .
git commit -m "release: v2.1.1"
git push origin main
```

### 6. Build (Background)
```javascript
npx electron-builder --win --publish always
(Não trava interface, roda em segundo plano)
```

### 7. Notificação Final
```javascript
Quando terminar: 🔊 "Atualização v2.1.1 publicada!"
```

## Notificações ao Usuário

1. 🔊 _"Preparando publicação…"_ (animado)
2. 🔊 _"Versão incrementada: 2.1.0 → 2.1.1"_ (ok)
3. 🔊 _"Executando testes…"_ (pensando)
4. 🔊 _"Testes passaram! Fazendo commit e push…"_ (feliz)
5. 🔊 _"Código enviado. Compilando instalador…"_ (animado)
6. 💬 _"Publicando v2.1.1… (em segundo plano)"_
7. 🔊 _"Atualização v2.1.1 publicada no GitHub!"_ (feliz)

## Tratamento de Erros

- ❌ Sem .git ou empacotado → Bloqueia
- ❌ Sem GH_TOKEN → Instrui configuração
- ❌ Testes falharam → Rollback automático
- ❌ Git com erro → Descreve problema

## Performance

| Etapa | Tempo |
|-------|-------|
| Validações + versão + notes | < 200 ms |
| Testes | 2-5 s |
| Git | 1-3 s |
| **Total até push** | **~5 s** |
| Build (background) | 5-15 min |

**Usuário percebe:** ~5 segundos, depois trabalha normalmente enquanto o build roda.

## Segurança

✅ Só funciona em dev mode  
✅ Token nunca exposto  
✅ Testes obrigatórios  
✅ Rollback se falhar  
✅ Build em background seguro  

Tudo orquestrado automaticamente! 🚀
