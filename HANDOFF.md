# Dossiê Técnico de Handoff — Du-Du Desktop Assistant

---

## 1. Arquitetura e Estrutura de Pastas

### Raiz do projeto
```
c:\Lembretes Postit\lembretes-postit\lembretes-postit\
├── main.js           Processo Principal. Monólito ~4000 linhas gerado por node montar.js
│                     a partir das 24 partes em src/main/. Toda lógica de negócio + IPC.
├── preload.js        Único preload. Expõe window.api via contextBridge (~100 canais).
├── extras.js         Lógica pura testável (sem Electron): parsers, calculadora, sugestões.
├── guarda.js         Módulo isolado: guarda de foco (tarefas vs. horário de folga).
├── diario.js         Módulo isolado: diário manual + log automático. Factory function.
├── leitor.js         Módulo isolado: leitor de PDF/mangás embutido. Factory function.
├── spotify.js        Módulo isolado: OAuth PKCE, Web API, reprodução. Factory function.
├── package.json      Electron ^33.2.0, electron-builder ^25.1.8. asar=false.
├── config.json       Configuração do usuário (merge de 3 paths). Contém chaves de API.
├── estilos.js        Lógica de temas para o renderer.
├── estilos.css       CSS base dos overlays.
│
├── index.html        Janela principal: post-its/lembretes (win).
├── comando.html      Overlay barra de comando (cmdWin). transparent=true, frame=false.
├── spotify.html      Overlay player Spotify (spotWin). transparent/acrylic.
├── modos.html        Editor de modos (modosWin).
├── atalho.html       Capturador de atalho global (shortcutWin).
├── folga.html        Configuração de horário de folga (folgaWin).
├── tarefas.html      Janela de tarefas/obrigações (tarefasWin).
├── timer.html        Overlay do timer/pomodoro (timerWin).
├── companheiro.html  Overlay mascote lateral (compWin). transparent=true, frame=false.
├── aparencia.html    Editor de aparência (aparenciaWin).
├── comandos.html     Lista de comandos (comandosWin).
│
├── universo-dudu.txt Contexto do Du-Du. Injetado no system prompt antes da MARCA_DIN.
├── voz.py            Python: reconhecimento de voz por microfone. Escreve em voz-entrada.txt.
├── voz-entrada.txt   IPC filesystem entre voz.py e main.js.
├── voz-amigos.py     Versão simplificada de voz.py para a edição Amigos.
│
├── voz-qwen/
│   ├── servidor_qwen.py    Servidor HTTP alternativo ao XTTS. Endpoints iguais ao
│   │                       xtts-api-server: GET /speakers_list, POST /set_tts_settings,
│   │                       POST /tts_to_audio/. Usa Qwen3-TTS.
│   └── speakers/           Arquivos .wav de referência de voz (gohan_animada, gohan_calma).
│
├── sons/             Sons de fundo (mp3/wav/ogg). Subpastas = playlists.
├── sons-barra/       Sons de UI (bipes de feedback, nier-inicio.wav).
├── personagens/      Sprites PNG: nome.png, nome_ok.png, nome_erro.png, nome_pensando.png,
│                     nome_feliz.png, nome_sono.png, nome_animado.png, etc.
├── cursores/         Cursores .cur por estilo. Script: aplicar-cursores.ps1.
│   └── <estilo>/Arrow.cur, Hand.cur, ...
├── build/            icon.png, tray.png.
├── leitor/           Assets do leitor.
├── biblioteca/       JSONs de leitura por livro/mangá.
├── assistidos/       JSONs de programas abertos.
│
├── src/main/         24 partes do main.js (montadas por node montar.js):
│   ├── 01-base-erros-estado.js
│   ├── 02-tokens-ia-local.js
│   ├── 03-diario-fechar-abrir.js
│   ├── 04-programas-stremio.js
│   ├── 05-personagens-jogos-menu-iniciar.js
│   ├── 06-aparencia-da-barra.js
│   ├── 07-atalho-extras-sons.js
│   ├── 08-configuracoes.js
│   ├── 09-foco-companheiro-modos.js
│   ├── 10-execucao-bom-dia-avisos.js
│   ├── 11-comentarios-tela-saldo.js
│   ├── 12-league-of-legends.js
│   ├── 13-rocket-league-modo-jogo.js
│   ├── 14-musica-conversa-inicializacao.js
│   └── (partes 15 a 24 para funções mais recentes)
│
├── tests/parsers.test.js
├── tests/extras.test.js
├── montar.js         Concatena src/main/*.js em main.js.
├── verificar.js      Verifica partes == main.js + sintaxe + testes.
└── [auxiliares]  ativar-no-inicio.bat/.ps1, remover-do-inicio.ps1, testar-ia.bat/js,
                  testar-voz.bat, ver-gpu.bat/ps1, zip-amigos.bat,
                  electron-builder.amigos.json, sites-frequentes.bat/py/txt
```

### Responsabilidade de cada módulo

| Módulo | Responsabilidade |
|---|---|
| `main.js` | Ponto de entrada. Cria/gerencia BrowserWindows. Registra handlers ipcMain. IA, voz, Spotify, timers, VRAM, captura de tela. Lê/grava `state.json` e `config.json`. |
| `preload.js` | Única bridge Main↔Renderers. `contextBridge.exposeInMainWorld('api', {...})`. ~100 métodos mapeados para canais ipcRenderer. |
| `extras.js` | Lógica pura testável. `parseSystem`, `parseSom`, `parseModo`, `parseTarefa`, `localRoute`, `rankSuggestions`, `evalExpr`, `lerDocumento`, `traduzFala`, `MARCA_DIN`. Sem import do Electron. |
| `guarda.js` | Restrição de acesso a jogos/Discord quando há tarefas obrigatórias pendentes fora do horário de folga. Isolado. |
| `diario.js` | Lê/grava `diario.json` em userData. Gera resumo local do dia. Gerencia `diario.html`. Isolado. |
| `leitor.js` | Janela do leitor de mangás/PDFs. Isolado. |
| `spotify.js` | OAuth PKCE, Spotify Web API, controle de reprodução. `state.spotify` para persistência. Isolado. |
| `voz.py` | Processo externo Python. `speech_recognition`/`vosk`. Escreve em `voz-entrada.txt`. Lê `apps-conhecidos.txt` para hot words. |
| `voz-qwen/servidor_qwen.py` | Servidor HTTP alternativo ao XTTS-API-Server. Mesma interface REST. Qwen3-TTS. |

---

## 2. Stack e Dependências Críticas

### Runtime e Framework
- **Electron**: `^33.2.0` (devDependency)
- **electron-builder**: `^25.1.8` (devDependency)
- **Node.js**: embutido no Electron 33 (Node 20.x)
- **Sem dependências de produção no package.json** — todo código usa apenas APIs nativas do Node.js e do Electron.

### APIs nativas do Node.js usadas diretamente
`fs`, `fs.promises`, `path`, `os`, `child_process` (`spawn`, `execFile`, `execFileSync`), `crypto`, `url` (`pathToFileURL`), `fetch` global (Node 18+)

### APIs do Electron usadas
`app`, `BrowserWindow`, `Tray`, `Menu`, `ipcMain`, `nativeImage`, `Notification`, `screen`, `globalShortcut`, `shell`, `clipboard`, `desktopCapturer`, `dialog`, `powerMonitor`, `safeStorage`

### APIs externas (HTTP, sem npm)

| Serviço | Endpoint | Autenticação |
|---|---|---|
| Anthropic Claude | `https://api.anthropic.com/v1/messages` | `x-api-key: anthropicKey` |
| Gemini (Google) | `https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent` | `key=geminiKey` |
| OpenRouter | `https://openrouter.ai/api/v1/chat/completions` | `Authorization: Bearer openrouterKey` |
| ElevenLabs TTS | `https://api.elevenlabs.io/v1/text-to-speech/{id}` | `xi-api-key: elevenKey` |
| Fish Audio TTS | `https://api.fish.audio/v1/tts` | `Authorization: Bearer fishKey` |
| Spotify Web API | `https://api.spotify.com/v1/*` | OAuth PKCE Bearer |
| Ollama (local) | `http://localhost:11434/api/chat`, `/api/generate`, `/api/ps`, `/api/tags` | Sem autenticação |

### Requisitos externos (não instalados pelo npm)

| Requisito | Propósito | Localização padrão |
|---|---|---|
| **Servidor XTTS-API-Server** | Voz local (clonagem). Python + modelo TTS em VRAM. | `C:\XTTS\venv\Scripts\python.exe -m xtts_api_server -sf speakers` |
| **Servidor Qwen3-TTS** (alternativo) | Voz local alternativa. | `C:\QwenTTS\venv\Scripts\python.exe voz-qwen\servidor_qwen.py` |
| **Ollama** | IA local. Modelos padrão: `gemma3:12b` (grande) e `gemma3:4b` (leve). | `http://localhost:11434` |
| **voz.py** | Reconhecimento de voz por microfone. Python + `speech_recognition` ou `vosk`. | Executado manualmente ou via `testar-voz.bat` |
| **nvidia-smi** | Leitura de VRAM para troca automática de modelo. | Vem com driver NVIDIA |
| **PowerShell** | Leitura de janelas abertas, VRAM por processo, volume do sistema, cursores, registro. | Nativo do Windows |
| **tasklist / taskkill / shutdown** | Fechar processos, desligar PC. | Nativo do Windows |

### Configuração persistida
- **`config.json`**: lido de até 3 paths em cascade: `__dirname/config.json` → `path.dirname(process.execPath)/config.json` → `app.getPath('userData')/config.json`. O último vence. Chaves `""` ou `null` são ignoradas. Chave `programas` é merged (não substituída).
- **`state.json`**: gerado em `app.getPath('userData')`. Toda memória de sessão: bounds, estilo da barra, estado da voz, contagem de tokens, histórico de uso, estado da IA, etc.

### Modelos de IA configurados (config.json atual)
```json
"provedor": "gemini",
"geminiModelo": "gemini-4-hydrogen",
"geminiModeloReserva": "gemini-3.5-flash-lite",
"openrouterModelo": "anthropic/claude-haiku-5.5",
"anthropicModelo": "claude-haiku-5-5",
"modeloOllama": "gemma3:12b",
"modeloOllamaLeve": "gemma3:4b",
"xttsAjustes": { "speed": 1.15 }
```

---

## 3. Fluxo de Execução (Pipeline Completo)

### 3.1 Abertura da barra

1. `globalShortcut.register(currentAccel(), () => toggleCmd())` registra o atalho (padrão `Control+Alt+L`, configurável via `state.atalho` ou `config.json.atalho`).
2. `toggleCmd()` chama `showCmd()` se a barra estiver oculta.
3. `showCmd()`: define `setAlwaysOnTop(true, 'screen-saver')` + `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen:true })`. Dispara `iaAquece()` em background (pré-carrega Ollama). Dispara `claudePreconecta()` (HTTP HEAD em `api.anthropic.com`). Se estilo aleatório, chama `sorteio()`. Chama `pushTheme(disp, 1500)` com `Promise.race(..., 140ms)`: captura a tela antes da barra aparecer.
4. `pushTheme()` → `screenThemeCached()` → `screenTheme()` → `desktopCapturer.getSources()`: captura em 1/4 da resolução real, recorta a área onde a barra vai abrir, calcula tema claro/escuro + matiz + imagem "vidro". Payload `{dark, shot, sw, sh, estilo, cor, ...}` enviado via `cmd:theme`.
5. `cmdWin.setPosition(wa.x + (wa.width-580)/2, wa.y + wa.height*0.22)`. `cmdWin.show(); cmdWin.focus()`. Envia `cmd:reset` e `cmd:char` com `charPayload()`.

### 3.2 Entrada do comando

1. A cada keystroke: `window.api.suggest(q)` → `ipcRenderer.invoke('cmd:suggest', q)` → `sugestoes(q)`.
2. Enter: `window.api.runCmd(texto, opts)` → `ipcRenderer.invoke('cmd:run', texto, opts)`.

### 3.3 Roteamento (localRoute + IA)

**`ipcMain.handle('cmd:run', async (_e, text, opts) => {...})`**

1. `normalizeCmd(text)`: remove filler words e corrige typos via Levenshtein (`lev()`).
2. **Rota local (sem IA)** — tenta em sequência: `localProgramCmd` → `localAppCmd` → `localLeitorCmd` → `X.parseSom` → `X.parseSystem` → `X.parseModo` → `X.parseTarefa` → `X.parseVoz` → `X.parseSpotify` → `X.parseModeloIA` → `X.parseFolga` → `X.parseFechar`.
3. **Se nenhuma rota local achou**: `callAI(ROUTER_SYS, text)` → provedor (Gemini→Claude→OpenRouter→Ollama) → JSON `{app:"leitor"|"lembretes"|"nenhum",...}`.
4. Resultado `{msg, humor, error, leitura, forcaVoz, semUso}` retornado ao renderer.

### 3.4 Captura de tela para comentários

**`espiaTela(manual, modo)`** (`src/main/11-comentarios-tela-saldo.js`):

1. `espJanela()` via PowerShell (`GetForegroundWindow`+`GetWindowText`), testa contra `ESP_SENSIVEL` (regex de banco/senha/login). Se positivo, retorna sem capturar.
2. `cmdWin.setOpacity(0)` + `compWin.setOpacity(0)` por ~250ms.
3. `espImagem(1280)` → `desktopCapturer.getSources({ types:['screen'], thumbnailSize:{width:1280} })` → `src.thumbnail.toJPEG(70).toString('base64')`.
4. `callClaudeVisao0(system, texto, b64, maxTok)` → POST `https://api.anthropic.com/v1/messages` com `content:[{type:'image', source:{type:'base64', media_type:'image/jpeg', data:b64}}, {type:'text', text}]`. Timeout 40s.
5. Resultado → `avisaComp(txt)` → balão no overlay + síntese de voz.

**Timer automático**: `setInterval(espTick, cfg().vejaComigoSeg * 60000)` (padrão 20min). Chama `espiaTela(false)` se `state.espiar.on === true` e Du-Du não estiver ocupado.

### 3.5 Geração de áudio (XTTS/ElevenLabs/Fish Audio)

`falarSo(texto)` → `cmdWin.webContents.send('cmd:speak', texto)` → renderer → `window.api.cmdEleven(texto, lang)` → `ipcMain.handle('cmd:eleven')`:

1. `elevenFala(texto, lang)`: determina motor por `vozCfg().provedor`.
2. **Cache**: hash SHA1 de `[modelo, id, lang, texto]` → `userData/voz-cache/*.mp3`.
3. **XTTS (provedor 'local')**: verifica `_xtts.st === 'pronto'`. `xttsAjusta(c)` a cada 10min (POST `/set_tts_settings`). POST `http://127.0.0.1:8020/tts_to_audio/` com `{text: xttsTexto(texto), speaker_wav:ref, language}`. Timeout 30s. `xttsConfere(buf)`: corta "falsa largada" e detecta alucinação/sussurro. Regenera até 2 vezes se ruim. `xttsTom`: ajuste de pitch via `playbackRate` no renderer.
4. **ElevenLabs (provedor 'eleven')**: POST `https://api.elevenlabs.io/v1/text-to-speech/{id}?output_format=mp3_44100_64`. Respeita `elevenCreditos()`.
5. **Fish Audio (provedor 'fish')**: POST `https://api.fish.audio/v1/tts`.
6. Retorna `{audio:base64, local:bool, tom:float}`. Renderer toca via Web Audio API com `playbackRate = tom`.

### 3.6 Servidor XTTS automático

`xttsLiga()`: verifica `C:\XTTS\venv\Scripts\python.exe`. `spawn(py, ['-m', 'xtts_api_server', '-sf', 'speakers'], { cwd:'C:\XTTS', windowsHide:true })`. Polling a cada 2s em `GET /speakers_list` por até 4 minutos. Auto-reinício: 2 vezes por hora. `xttsVramTick()`: se algum programa usar mais de `xttsVramLimiteMB` (padrão 10240 MB), fecha o XTTS e troca para Fish/ElevenLabs. Volta quando a VRAM libera.

### 3.7 Entrada por voz

`voz.py` detecta palavra-chave (dudu, zoe) ou tecla, escreve em `voz-entrada.txt`. `watchVoz()`: `fs.watch(VOZ)` + `setInterval(ler, 2500)`. `ler()` → `falarCmd(texto)`. Se LoL ativo e companheiro aberto: processa pelo companheiro sem abrir a barra. Caso contrário, se `vozSoBalao !== false`: executa o comando e responde só no balão.

### 3.8 Overlay do companheiro

`openComp()`: `BrowserWindow({ width:220, height:360, transparent:true, frame:false, hasShadow:false, skipTaskbar:true, alwaysOnTop:true })`, carrega `companheiro.html`. Posição: `state.compPos`.

`compSay(msg, humor, err, ms)`: `compWin.webContents.send('comp:say', {msg, humor, err, ms})`. Renderer exibe balão e anima sprite para a expressão `humor`.

**Durante LoL (`lolComp = true`)**: janela com `setOpacity(0)`. Aparece via `compMostra()` só ao falar.

---

## 4. Comunicação IPC e Gerenciamento de Estado

### Canais ipcMain.handle (invoke — retornam Promise)

| Canal | Dados de entrada → saída |
|---|---|
| `pin:get` | → `boolean` |
| `pin:toggle` | → `boolean` |
| `ai:parse` | `string` → `{kind, name, start, end, every, target}` |
| `cmd:run` | `(text: string, opts: object)` → `{msg, humor, error, leitura, forcaVoz, semUso, ...}` |
| `cmd:suggest` | `string` → `[{label, cmd, fill, tag}]` |
| `cmd:hist` | → `{uso: object}` |
| `cmd:fala` | `(text, lang)` → void (voz do Windows) |
| `cmd:eleven` | `(text, lang)` → `{audio: base64, tom: float, cache: bool, local: bool}` |
| `sp:state` | → `{st, playing, title, artist, album, art, pos, dur, ...}` |
| `sp:cmd` | `(action: string, value?)` → `{ok, msg, nodev?}` |
| `sp:setid` | `string` → `boolean` |
| `sp:login` | → URL de autenticação OAuth |
| `sp:reset` | → `true` |
| `sp:bloom` | `boolean` → `boolean` |
| `sp:pin` | `boolean` → `boolean` |
| `sp:art` | `url: string` → `data:image/jpeg;base64,...` |
| `sp:mini` | `boolean` → `boolean` |
| `cfg:get` | → `object` (sem chaves de API) |
| `cfg:toggle` | `(key, value)` → `boolean` |
| `mix:get` | → `{sons, ativos, volumes}` |
| `mix:vol` | `(nome, volume)` → void |
| `mix:glitch-get` | → `object` |
| `mix:glitch-set` | `(key, value)` → void |
| `mix:toggle` | `nome: string` → void |
| `mix:stop` | → void |
| `modos:get` | → `{modos: object}` |
| `modos:save` | `object` → void |
| `modos:run` | `nome: string` → `{msg}` |
| `aparencia:get` | → `{estilo, cor, voz, ...}` |
| `aparencia:set` | `{estilo?, cor?, voz?, ...}` → void |
| `tarefas:get` | → `{listas, tarefas}` |
| `tarefas:lemb` | `{id, texto}` → void |
| `tarefas:op` | `{op, id, ...}` → void |
| `folga:get` | → `{horarios, ...}` |
| `folga:set` | `array` → void |
| `shortcut:get` | → `string` |
| `shortcut:set` | `string` → `{ok, msg}` |
| `shortcut:reset` | → void |
| `eleven:vozes` | → `{vozes: [{id, nome}]}` |
| `eleven:chave` | `string` → `{ok}` ou `{erro}` |
| `fish:chave` | `string` → `{ok}` ou `{erro}` |
| `eleven:creditos` | `force: boolean` → `{usado, limite, resta, reset, fonte}` |
| `claude:uso` | → `{ent, sai, n, custo, orc, resta, pct, modelo, fonte}` |
| `dia:estado` | → `{desbloqueado, ...}` |
| `dia:look` | → `{estilo, ...}` |
| `dia:lookSet` | `object` → void |
| `dia:unlock` | `string` → `{ok}` |
| `dia:lock` | → void |
| `dia:salvar` | `{id?, texto, data?}` → `{id}` |
| `dia:apagar` | `id: string` → void |
| `dia:auto` | `data: string` → `[{t, k, x}]` |
| `dia:autoSet` | `boolean` → void |
| `dia:pin` | `(nome, acao)` → void |
| `dia:resumo` | `data: string` → `string` |
| `dia:exportar` | `boolean` → `{path}` |

### Canais ipcMain.on (send — sem retorno)

| Canal | Função |
|---|---|
| `win:hide` | Esconde janela principal |
| `alert` | Mostra notificação nativa |
| `timer:open` | Abre overlay do timer |
| `timer:state` | Atualiza estado do timer |
| `timer:cmd` | Envia comando ao timer |
| `tour:state` | Liga/desliga modo tour |
| `cmd:hide` | Esconde a barra de comando |
| `cmd:mini` | Minimiza a barra (modo pílula) |
| `cmd:talk` | Liga/desliga modo conversa na barra |
| `cmd:pin` | Fixa/defixa a barra |
| `cmd:resize` | Redimensiona altura da barra |
| `look:set` | Aplica configuração de aparência |
| `cfg:open` | Abre janela de configurações |
| `rs:sim` | Confirma reinício do Du-Du |
| `rs:nao` | Cancela reinício do Du-Du |
| `sp:open` | Abre o Spotify no sistema |
| `sp:close` | Fecha o player do Spotify |
| `sp:capa` | Informa cor dominante da capa ao main |
| `sp:resize` | Ajusta altura do player |
| `sp:setsize` | Define tamanho do player |
| `shortcut:close` | Fecha janela de atalho |
| `fab:click` | Clique no ícone flutuante |
| `fab:move` | Arrasta ícone flutuante |
| `fab:drop` | Solta ícone flutuante |
| `fab:menu` | Abre menu do ícone flutuante |
| `comp:hit` | Clique no companheiro |
| `comp:foco` | Foco/desfoco no companheiro |
| `comp:move` | Arrasta companheiro |
| `comp:drop` | Solta companheiro |
| `comp:menu` | Abre menu do companheiro |
| `comp:solta` | Libera companheiro do modo tour |

### Canais ipcRenderer.on (enviados do main para o renderer)

| Canal | Payload | Destino |
|---|---|---|
| `pin:changed` | `boolean` | `index.html` |
| `timer:state` | `object` | `timer.html` |
| `timer:cmd` | `string` | `timer.html` |
| `timer:closed` | `id: string` | `timer.html` |
| `cmd:char` | `{nome, imgs:{idle,ok,erro,...}, width, dx}` | `comando.html` |
| `cmd:theme` | `{estilo, cor, cor2, dark, shot, sw, sh, voz, gv, wh, ws, ja, alpha}` | `comando.html` |
| `cmd:reset` | — | `comando.html` |
| `cmd:fill` | `string` | `comando.html` |
| `cmd:greet` | `(text: string, hm: string)` | `comando.html` |
| `cmd:voice` | `string` | `comando.html` |
| `cmd:speak` | `string` | `comando.html` |
| `note:theme` | `{estilo, cor, cor2, on, menus, wh, ws}` | Todas as janelas de menu |
| `rs:theme` | `{estilo, cor, ...}` | Overlay de reinício |
| `sp:theme` | `{estilo, cor, cor2, wh, ws, alpha}` | `spotify.html` |
| `sp:mini` | `boolean` | `spotify.html` |
| `fab:theme` | `{estilo, cor, ...}` | Ícone flutuante |
| `comp:char` | `{nome, imgs, width, dx}` | `companheiro.html` |
| `comp:cfg` | `object` | `companheiro.html` |
| `comp:say` | `{msg, humor, err, ms}` | `companheiro.html` |
| `comp:chat` | — | `companheiro.html` |
| `comp:theme` | `{estilo, cor, ...}` | `companheiro.html` |
| `dia:look` | `{estilo, ...}` | `diario.html` |

### Campos relevantes do `state.json`

```
state.pinned           boolean — janela principal sempre por cima
state.bounds           {x,y,width,height}
state.barMode          'tela'|'wallpaper'|'lembretes'|'claude'
state.barEstilo        string — estilo atual (p.ex. 'cmin')
state.barCor           string? — cor hex personalizada
state.barAleat         boolean — tema aleatório a cada abertura
state.personagem       string — personagem ativo ('lily*'|'aleatorio'|nome)
state.atalho           string — atalho global em uso
state.voz              {on, lang, motor, provedor, elevenId, rate, pitch, ...}
state.vozAlea          {on, chance, auto:{min,max}, dia}
state.vozHits          {[hash]: n} — frases frequentes no cache de voz
state.elevenUso        {mes, n} — caracteres usados no mês (ElevenLabs)
state.elevenDia        {dia, n} — caracteres usados no dia
state.claudeUso        {mes, ent, sai, n}
state.claudeSaldo      {orc, custo, desde}
state.spotify          {clientId, accessToken, refreshToken, ...}
state.spotPos          {x,y}
state.spotSize         {w,h}
state.spotPin          boolean
state.spotMini         boolean
state.espiar           {on, min, max, next, ult:[...últimos 4 comentários]}
state.uso              {[comando]: {n, last, h:[4 buckets por hora do dia]}}
state.favs             [string] — favoritos da barra
state.guarda           {on, modo, lista, listas, tarefas, dia, ...}
state.iaManual         'grande'|'leve'|null
state.iaOffManual      boolean
state.iaAuto           boolean
state.provedorIa       'claude'|'gemini'|'ollama'|'openrouter'
state.conversaModo     boolean
state.xttsAuto         boolean
state.xttsVramPausa    {app, mb, desde, para}?
state.horario          {on, noite}
state.compPos          {x,y}
state.compOn           boolean
state.calado           boolean — Du-Du em silêncio nas tarefas fixas
state.nomeUsuario      string — apelido definido por "me chama de X"
state.resumoDia        {on, h, min, ult}
```



---

## 5. Gerenciamento de Janelas, UI e Assets

### Janelas criadas (BrowserWindow)

| Variável | HTML | transparent | frame | alwaysOnTop level | Dimensões |
|---|---|---|---|---|---|
| `win` | `index.html` | false | false | `'floating'` (se pinned) | 300×360 (redimensionável) |
| `cmdWin` | `comando.html` | **true** | **false** | **`'screen-saver'`** | 580×86 (fixo) |
| `compWin` | `companheiro.html` | **true** | **false** | true | 220×360 |
| `spotWin` | `spotify.html` | **true** ou `backgroundMaterial:'acrylic'` | **false** | true | 280×340 (redimensionável) |
| `modosWin` | `modos.html` | false | default | false | 580×500 |
| `shortcutWin` | `atalho.html` | false | default | true | 440×310 |
| `folgaWin` | `folga.html` | false | default | false | 640×640 |
| `tarefasWin` | `tarefas.html` | false | default | false | variável |
| `timerWin` | `timer.html` | **true** | **false** | true | variável |
| `aparenciaWin` | `aparencia.html` | false | default | false | variável |
| `comandosWin` | `comandos.html` | false | default | false | 760×700 |
| `Diario.janela()` | `diario.html` | false | default | false | variável |
| `mixerWin` | `mixer.html` | false | default | false | variável |

**Obs. crítica:** `cmdWin` usa `skipTaskbar:true`, `hasShadow:false`, `resizable:false`. O `setAlwaysOnTop(true, 'screen-saver')` + `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen:true })` é necessário para aparecer por cima de jogos em tela cheia borderless — e é também a fonte principal dos engasgos relatados.

### Overlay de "vidro" (efeito de transparência real)

Com `barMode = 'tela'`: `screenThemeCached()` chama `desktopCapturer.getSources()` antes da barra aparecer. A imagem é redimensionada para ~72×40px para extrair paleta de cores, e para `580/8 × altura/8` como "shot" (blur). Payload `{dark, shot, sw, sh}` enviado via `cmd:theme`. O renderer em `comando.html` aplica o `shot` como background com `filter: blur(Xpx)` para simular vidro fosco.

### Estilos disponíveis (array `ESTILOS`, 46 total)

```
w7, aero, aqua, eco, dark, technozen, metro, dorfic, aurora, cyber, cmin, cmin3,
papel, bocchi, bocchil, tatami, mosaico, quadra, dudu, dmc, xp, jojo, pop, vidro,
w7t, garden, metal, mononoke, miami, capri, cmin2, gameboy, vhs, w11, retrowave,
p5, p5skull, p5mona, p5panther, p5fox, p5queen, p5oracle, p5noir, p5crow, p5violet
```
(a edição Amigos remove 24 deles via `ESTILOS_SEM_LITE`)

### Sprites e personagens

- Pasta: `personagens/` (em `__dirname` no dev; em `userData/personagens/` quando empacotado).
- Nomenclatura: `nome.png` (idle), `nome_ok.png`, `nome_erro.png`, `nome_pensando.png`, `nome_feliz.png`, `nome_sono.png`, `nome_dormindo.png` (alias de sono), `nome_surpresa.png`, `nome_confuso.png`, `nome_animado.png`, `nome_triste.png`, `nome_bravo.png`, `nome_timido.png`, `nome_orgulhoso.png`.
- Formatos aceitos: `.png`, `.gif`, `.webp`, `.jpg`, `.apng`, `.avif`.
- Caminhos convertidos para `file://` URLs com `pathToFileURL`. Personagem ativo escolhido por `pickChar()` conforme `state.personagem`.

### Sons e playlists

- Pasta: `sons/` (ou `config.json.sonsPasta`). Arquivos soltos = sons individuais; subpastas = playlists.
- Extensões: `.mp3`, `.wav`, `.ogg`, `.m4a`, `.flac`, `.opus`.
- Sons de UI: pasta `sons-barra/`. Som de início: `nier-inicio.wav`.

### Variáveis de ambiente / configuração sensível

Não existe arquivo `.env`. Toda configuração sensível está em `config.json`. As chaves `anthropicKey`, `geminiKey`, `elevenKey`, `fishKey`, `openrouterKey` são lidas diretamente via `cfg()`. O arquivo `config.json` na raiz do projeto contém as chaves reais do usuário.

### Cursores personalizados

Pasta: `cursores/<estilo>/Arrow.cur, Hand.cur, ...`. Script: `cursores/aplicar-cursores.ps1 -Estilo <nome>` / `-Restaurar`. `cursorSegue()` detecta troca de estilo e roda PowerShell escondido com `execFile('powershell', ['-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ps1, '-Estilo', e])`.

### Tema compartilhado com o Leitor

`gravaTemaCompartilhado()` escreve `{estilo, cor, wh, ws}` em `%APPDATA%\DuDu\tema.json`. O Leitor lê esse arquivo para seguir o estilo da barra.


---

## 6. Histórico de Reclamações e Gargalos em Jogos

### Lentidão da IA

- **"Tá carregando infinito"** / **"só demorou pra caralho"**: primeira resposta do Ollama extremamente lenta porque o modelo não estava carregado em memória (linha ~124 do histórico).
- **"a IA parece meio lenta, cheque o que está acontecendo"**: lentidão sem jogo aberto, com Clip Studio consumindo VRAM em background (linha ~1609).
- **"As vezes quando digito uma ação [...] a barra fica parada até eu apertar o atalho pra chamar denovo"**: a barra travava aguardando resposta da IA sem feedback visual de processamento (linha ~1606).
- **"IA desligando/desligada mesmo sem nenhum jogo aberto"**: o mecanismo automático de VRAM estava desligando a IA mesmo sem jogo, porque a soma dos contadores de GPU (`_procMB`) inflava o valor. O nvidia-smi às vezes subconta; os contadores do Windows inflam. O código usa `Math.max(outrosReal, _procMB)` como proteção, mas isso causava falsos positivos (linha ~1830).
- **"a Ia tá desligada na real, por causa do Rocket, isso gera algum problema? Estava tentando usar o comando de voz"**: confirmação de conflito VRAM ao jogar Rocket League (linha ~1830).

### Performance com jogos

- **"estou com um jogo aberto agora, dá pra testar aquele negócio da VRAM"** / **"12b, mas é rocket league, não exige muito"**: preocupação com conflito entre modelo 12b (~8GB VRAM) e jogo (linha ~1329).
- **"como desligar a olhada de tela durante jogos?"**: o sistema de comentários automáticos (`espiaTela`) continuava tentando capturar prints durante jogos, gerando overhead (linhas finais do histórico).
- **"jogo borderless geralmente"**: jogos em borderless têm o problema mais grave de engasgo quando qualquer janela aparece por cima. O companheiro ficava com `setOpacity(0)` exatamente para evitar isso, mas o mecanismo não está generalizado para jogos além do LoL.
- **"Acho que vou optar pela opção de Descarregar a IA em jogos mais pesados como Monster Hunter Wilds"**: solução manual adotada pelo usuário (linha ~1353).
- **"A minha CPU sofre muito com todas essas coisas rodando?"**: preocupação com multitask geral (linha ~1335). Ryzen 5600g + RTX 3060 Ti 12GB é a configuração real.

### Engasgos de overlay

- O par `setAlwaysOnTop(true, 'screen-saver')` + `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen:true })` é necessário para aparecer por cima do jogo mas causa "soluço" (drop de FPS) em jogos borderless que assumem acesso exclusivo à swap chain do DirectX.
- A troca `compWin.setOpacity(0)` → `compWin.setOpacity(1)` em tempo real causa micro-engasgo em DirectX.
- `lolComp = true` é a flag específica para League of Legends: a janela do companheiro mantém `opacity=0` durante a partida e só "acende" via `compMostra()` para falar. Não está generalizado para outros jogos.

### Player Spotify durante jogos

- **"o player do spotify tá meio bugadinho"**: ao jogar, a barra de progresso da música não acompanhava o Spotify (linha ~1830).
- **"A barra da música do spotify não está acompanhando o spotify"**: a Spotify Web API tem delay de ~1s na resposta de estado, causando desincronismo na barra de progresso (linha ~1870).

### Outros gargalos identificados

- **PowerShell síncrono**: `janelasAbertas()` chama `execFile('powershell', ...)` com timeout de 15s. Embora assíncrono, spawnar PowerShell a cada 25s tem latência alta.
- **`vramProcessos()`**: chama PowerShell com `Get-Counter '\\GPU Process Memory(*)\\Dedicated Usage'`. Timeout de 20s. Em jogos pesados, `Get-Counter` pode bloquear mais tempo que o esperado.
- **`desktopCapturer` em background**: `screenThemeCached()` dispara `desktopCapturer.getSources()` ao esconder a barra (pre-fetch). Em jogos borderless, qualquer chamada de captura de tela pode causar micro-engasgo.
- **`voz.py` e Kaspersky**: o usuário reportou que o Kaspersky bloqueava e pedia confirmação para o `voz.py` a cada reinício, e que o F9/F1 às vezes não fazia bip após intervenção do antivírus (linhas ~331–444).


---

## 7. Pontos Frágeis e Código Espaguete

### 7.1 Lógica acoplada à UI

- **`main.js` como monólito de ~4000 linhas**: toda a lógica de negócio (IA, voz, Spotify, cursores, diário, guarda, timers) está no mesmo arquivo que gerencia janelas e IPC. O sistema de montagem por partes (`src/main/01-24`) é um paliativo que gera um único arquivo concatenado — não são módulos ES/CommonJS independentes; variáveis declaradas em `01-` são usadas em `14-` sem nenhuma interface explícita.

- **`iaTick()` chamado em `showCmd()`**: a troca automática de modelo de IA (grande↔leve) está acoplada ao evento de abertura da barra. `iaTick()` chama `vramSmi()` + `ollamaVram()` + `iaNecessarioMB()`, todos assíncronos, mas se qualquer um demorar, a barra demora a abrir.

- **`pushTheme()` chama `cursorSegue()`**: a aplicação de cursores do Windows (que roda um PowerShell externo) está dentro do pipeline de renderização de tema da barra. Lentidão no PowerShell dos cursores atrasa o `cmd:theme` para o renderer.

- **`compSay()` + `falarSo()` + `avisaComp()` acoplados**: a lógica de exibição do balão do companheiro (incluindo temporização de visibilidade via `_tmpAte`), síntese de voz e gerenciamento da janela estão todos misturados em `avisaComp()`.

- **`state` como objeto global mutable**: `state` é um objeto JavaScript lido de `state.json` e modificado diretamente por qualquer função. Sem store centralizado, sem imutabilidade, sem diff. `saveState()` serializa o objeto inteiro a cada mudança.

- **`cfg()` com cache de 1,5s**: chamada em hot paths (IPC handlers, timers). Se um `config.json` estiver malformado, a função silencia o erro e usa um objeto vazio parcial. A função `semMarca()` e `sysBlocos()` chamam `cfg()` internamente.

### 7.2 Operações síncronas/bloqueantes no Main Process

- **`scanSteam()`, `scanEpic()`, `scanStart()`**: chamam `fs.readdirSync()` e `fs.readFileSync()` síncronos dentro de `appsIndex()`. Essa função é chamada a cada keystroke na barra (via `sugestoes()`). Cache de 2 minutos mitiga, mas a primeira chamada bloqueia o Main Process.

- **`require('child_process').execFileSync('reg', ...)`** dentro de `steamLibs()`: chamada síncrona ao registro do Windows (~2,5s de timeout). Bloqueia o Main Process completamente.

- **`fs.readFileSync(VOZ, 'utf8')`** dentro do callback de `fs.watch()`: leitura síncrona de arquivo no handler do watcher de voz. Risco de bloqueio se o disco estiver ocupado.

- **`universoDudu()`**: `fs.statSync()` + `fs.readFileSync()` síncronos a cada chamada que constrói system prompt. Acessa disco no hot path de cada chamada de IA.

- **`listChars()`**: `fs.statSync()` síncrono a cada chamada (cache de 3s). Chamado em `showCmd()` e em `buildMenu()`.

- **`wavLe(buf)` + `xttsConfere(buf, texto)`**: processamento síncrono de áudio WAV (Float32Array, correlação periódica para detectar voz). Pode bloquear o Main Process por dezenas de ms em respostas longas do XTTS.

### 7.3 O que quebrou na tentativa de empacotar para .exe

Logs de erros reais do histórico (`reclamacoes-dudu.txt`, linhas finais):

```
03/12/2026, 18:36:54  [atalho-ingles] Error: o atalho Control+Alt+E já está em uso
    at registraInglesAtalho (...resources\app\main.js:3388:186)
    at ...\main.js:3692:3

03/12/2026, 18:37:29  [carga] ERR_FILE_NOT_FOUND
    file:///C:/Users/SABRIN~1/AppData/Local/Temp/.../resources/app/comandos.html?lite=1

03/12/2026, 18:37:29  [janela] Unable to load preload script: ...preload.js
    Error: ENOENT: no such file or directory, open '...preload.js'

03/12/2026, 18:38:05  [carga] ERR_FILE_NOT_FOUND
    file:///C:/Users/SABRIN~1/AppData/Local/Temp/.../resources/app/modos.html
```

**Causas identificadas:**

1. **`preload.js`, `comandos.html` e `modos.html` ausentes no pacote da edição Amigos**: o executável rodado em `AppData\Local\Temp\...` era um instalador NSIS da edição Amigos (`.zip` incompleto). O `electron-builder.amigos.json` omitia arquivos existentes na versão completa.

2. **Atalho `Control+Alt+E` em conflito**: `registraInglesAtalho()` tenta registrar o atalho do corretor de inglês e falha porque outro programa (ou instância anterior) já o registrou. O erro é capturado mas `erroLog()` cria entrada repetida no log a cada inicialização.

3. **Caminhos com espaço em `C:\Lembretes Postit\`**: documentado no próprio código: `// com espaço (C:\Lembretes Postit\...) o Windows cortava em "C:\Lembretes"`. A solução (wrapping manual em `loginOpts()`) não cobre todos os caminhos passados para `spawn`/`execFile`.

4. **`voz.py` não acompanha o instalável**: Python e `voz.py` são processos externos que precisam ser instalados separadamente. No executável `.exe`, o `voz-entrada.txt` fica em `userData`, mas a documentação de setup para distribuição não existe.

5. **`config.json` com chaves de API em texto puro**: `anthropicKey`, `geminiKey`, `openrouterKey` e `elevenKey` em texto puro. Quando empacotado como `.zip` para distribuição, as chaves pessoais vão junto em `resources/app/config.json`.

6. **`asar: false`** deixa o código-fonte exposto no pacote instalado (`resources/app/`). Decisão foi tomada para evitar problemas com `require()` relativos, mas aumenta o tamanho do instalador.

7. **`state.json` em `userData` não migrado entre versões**: no dev, `userData = C:\Users\Lucas\AppData\Roaming\lembretes-postit`. No instalador, passa a ser `C:\Users\Lucas\AppData\Roaming\Du-Du`. Migrações de estado entre versões não são tratadas.

8. **Módulos externos (`guarda.js`, `diario.js`, `leitor.js`, `spotify.js`) com caminhos relativos `require('./')` hardcoded**: funcionam com `asar:false` mas qualquer tentativa de usar `asar:true` quebraria os imports.

9. **`o aplicativo não abre`** (edição Amigos): reportado diretamente pelo usuário ao tentar rodar o `.zip` sem os arquivos de dependência externa (Python, `voz.py`).

---

*Dossiê gerado em 04/12/2026. Versão analisada: `c:\Lembretes Postit\lembretes-postit\lembretes-postit\`, package.json v1.0.0, Electron 33.2.0.*

