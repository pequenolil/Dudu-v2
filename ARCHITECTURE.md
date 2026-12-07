# Du-Du v2 — Architecture Map

## Process Model

```
Main Process (Node.js)
  index.js ──► windows.js ──► 4 BrowserWindows
       ├──► ipc-registry.js   (all IPC handlers)
       ├──► config-store.js   (electron-store + safeStorage)
       ├──► state-store.js    (in-mem + debounced JSON)
       ├──► ai/ai-router.js   → claude/gemini/openrouter/ollama
       ├──► tts/tts-manager.js → xtts / cloud (fish/eleven)
       ├──► features/companion, spotify, screen-comments, guard, mixer, diary
       ├──► skills/skill-engine.js
       └──► utils/auto-updater.js

Renderer (contextBridge isolation)
  command/command.html     — command bar + spotify widget
  companion/companion.html — mascot overlay
  settings/settings.html  — config panel
  onboarding/onboarding.html — first-run wizard
```

## Windows

| Window     | Transparent | alwaysOnTop   | Purpose              |
|------------|-------------|---------------|----------------------|
| command    | ✓           | screen-saver  | Main command bar     |
| companion  | ✓           | screen-saver  | Mascot overlay       |
| settings   | ✗           | normal        | Config & preferences |
| onboarding | ✗           | normal        | First-run wizard     |

## IPC Channels (src/preload/channels.js — single source of truth)

### INVOKE (renderer → main, returns value)

| Channel           | Module             | Purpose                      |
|-------------------|--------------------|------------------------------|
| cfg:get/toggle    | config-store       | Config read/write            |
| cfg:importEnv     | utils/env-importer | Import .env keys             |
| cfg:checkUpdate   | utils/auto-updater | Manual update check          |
| ai:parse          | ai/ai-router       | AI call (provider chain)     |
| cmd:fala/eleven   | tts/tts-manager    | TTS synthesis                |
| cmd:run/suggest   | skills/skill-engine| Execute & autocomplete       |
| cmd:hist          | state-store        | History                      |
| pin:get/toggle    | state-store        | Pin state                    |
| sp:*              | features/spotify   | Spotify PKCE controls        |
| mix:*             | features/mixer     | Ambient sound mixer          |
| modos:*, aparencia:* | config/state    | Modes & appearance           |
| tarefas:*, folga:*| state-store/guard  | Tasks & leisure schedule     |
| shortcut:*        | globalShortcut     | Keyboard shortcut mgmt       |
| eleven:*, fish:*  | tts/cloud-provider | TTS keys & voice list        |
| dia:*             | features/diary     | Personal diary               |

### SEND (fire-and-forget)

| Channel           | Effect                            |
|-------------------|-----------------------------------|
| win:hide/cmd:hide | Hide command window               |
| cfg:open          | Open settings window              |
| comp:hit          | companion.say() balloon           |
| comp:move/drop    | Move companion BrowserWindow      |
| sp:open/close     | Show/hide Spotify widget          |
| rs:sim            | Trigger manual screen comment     |
| alert             | companion.say() shorthand         |
| timer:state/cmd   | Broadcast pomodoro events         |
| look:set          | Update bar theme                  |

### PUSH (main → renderer)

| Channel       | Sent by            | Purpose                   |
|---------------|--------------------|---------------------------|
| pin:changed   | ipc-registry       | Pin toggle broadcast      |
| cmd:char      | companion          | Sprite update             |
| cmd:theme     | ipc-registry       | Theme change              |
| comp:say      | companion.say()    | Speech balloon            |
| timer:state   | pomodoro           | Tick broadcast            |
| updater:*     | utils/auto-updater | Update progress/available |

## Concurrency Points

| Point                    | Mechanism                                   |
|--------------------------|---------------------------------------------|
| Screen capture + AI call | task-queue (serial async, priority levels)  |
| TTS generation           | task-queue + Worker (audio-validator)       |
| Window detection         | powershell-pool (pooled child processes)    |
| Config writes            | electron-store (atomic JSON + safeStorage)  |
| State writes             | Debounced 500ms + sync flush on quit        |
| Auto-update check        | setTimeout(10s) background — non-blocking   |
| Skill hot-reload         | fs.watch on userData/skills/                |

## Key Files

```
src/main/index.js            Entry point — 10-step boot sequence
src/main/windows.js          BrowserWindow factory
src/main/ipc-registry.js     All ~60 IPC channels registered
src/main/config-store.js     Persistent config
src/main/state-store.js      Session state
src/main/utils/auto-updater.js  electron-updater + GitHub Releases
src/main/utils/env-importer.js  .env → config-store
src/preload/channels.js      IPC channel name constants
assets/personagens/          Character sprites
assets/sons/ sons-barra/     Audio files
assets/cursores/             Cursor themes
assets/build/icon.png        App icon
assets/build/tray.png        Tray icon
assets/universo-dudu.txt     AI personality context
```
