# Publicar Atualização no GitHub

Sistema integrado para publicar atualizações automaticamente no GitHub (`pequenolil/Dudu-v2`).

## Comandos

Use qualquer um (digitando ou por voz):

- `upar atualização`
- `publicar atualização`
- `subir atualização`

### Com Descrição

```
upar atualização: melhorei a voz
publicar atualização: corrigido bug no Spotify
```

Sem descrição = _"Melhorias e correções gerais."_

## Pré-requisitos

### 1. Ambiente de Desenvolvimento

Só funciona rodando do código-fonte (não instalado).

### 2. Token do GitHub

Configure:
```powershell
setx GH_TOKEN "seu_token_aqui"
```

Depois **reinicie o Du-Du**.

[Como criar token](https://github.com/settings/tokens) com permissão `repo`.

## Pipeline Automático

1. ✓ Verifica ambiente e token
2. ✓ Incrementa versão patch (`2.1.0` → `2.1.1`)
3. ✓ Adiciona entrada em `release-notes.json`
4. ✓ Executa `npm test` (aborta se falhar)
5. ✓ Faz commit e push: `git commit -m "release: vX.Y.Z"`
6. ✓ Executa `electron-builder --win --publish always` (em segundo plano)
7. 🔊 Notifica quando terminar

## Exemplo

**Comando:** `upar atualização: melhorei a voz`

**Notificações:**
- 🔊 _"Preparando publicação…"_
- 🔊 _"Versão incrementada: 2.1.0 → 2.1.1"_
- 🔊 _"Executando testes…"_
- 🔊 _"Testes passaram! Fazendo commit e push…"_
- 🔊 _"Código enviado ao GitHub. Compilando instalador…"_
- 💬 _"Publicando v2.1.1… (em segundo plano)"_
- (minutos depois) 🔊 _"Atualização v2.1.1 publicada!"_

## Troubleshooting

| Erro | Solução |
|------|---------|
| "Só funciona no código-fonte" | Clone o repo e rode `npm start` |
| "GH_TOKEN não configurado" | `setx GH_TOKEN "token"` + reinicie |
| "Testes falharam" | Execute `npm test` e corrija erros |
| "Erro no git" | Verifique `git status` e resolva conflitos |

## Segurança

- ✅ Bloqueado em modo instalado
- ✅ Bloqueia se testes falharem
- ✅ Token nunca exposto no código
- ✅ Validações em cada etapa

---

**Dica:** Teste antes com `npm test` para evitar aborto no meio da publicação.
