# Du-Du v2 — Plano de Fases

## Fase 0 — Fundação
- [x] 0.1 `package.json`, `electron-builder.yml`, `src/main/utils/paths.js`
- [x] 0.2 `src/main/config-store.js`, `src/main/state-store.js`, `src/main/utils/env-importer.js`
- [x] 0.3 `src/preload/channels.js`, `src/preload/preload.js`

## Fase 1 — Motor de Performance
- [x] 1.1 `src/main/capture/screen-capture.js`, `src/main/capture/capture-worker.js`
- [x] 1.2 `src/main/capture/window-detect.js`, `src/main/utils/powershell-pool.js`
- [x] 1.3 `src/main/scheduler/task-queue.js`, `src/main/scheduler/game-throttle.js`
- [x] 1.4 `src/main/utils/vram-monitor.js`

## Fase 2 — Provedores de IA
- [x] 2.1 `src/main/ai/claude-client.js`, `src/main/ai/prompt-builder.js`
- [x] 2.2 `src/main/ai/gemini-client.js`, `src/main/ai/openrouter-client.js`, `src/main/ai/ollama-client.js`
- [x] 2.3 `src/main/ai/ai-router.js`

## Fase 3 — TTS Modular
- [x] 3.1 `src/main/tts/tts-manager.js`, `src/main/tts/tts-cache.js`, `src/main/tts/audio-validator.js`
- [x] 3.2 `src/main/tts/xtts-provider.js`, `src/main/tts/cloud-provider.js`

## Fase 4 — Jogos + Knowledge
- [x] 4.1 `src/main/game/game-detector.js`, `src/main/game/game-overlay.js`
- [x] 4.2 `src/main/game/game-knowledge.js`
- [x] 4.3 `src/main/game/lol-module.js`, `src/main/game/generic-game-module.js`

## Fase 5 — Features Core
- [x] 5.1 `src/main/features/companion.js`, `src/main/features/screen-comments.js`
- [x] 5.2 `src/main/features/watch-together.js`, `src/main/features/spotify-bridge.js`
- [x] 5.3 `src/main/features/pomodoro.js`, `src/main/features/sound-mixer.js`, `src/main/features/diary.js`
- [x] 5.4 `src/main/features/guard.js`, `src/main/features/reader.js`, `src/main/features/english-corrector.js`, `src/main/features/reddit-checker.js`, `src/main/features/vpn-watcher.js`

## Fase 6 — Skills Dinâmicas
- [x] 6.1 `src/main/skills/skill-engine.js`, `src/main/skills/skill-generator.js`
- [x] 6.2 `src/main/skills/builtin/sleep-skill.json` + integração no `ipc-registry.js`

## Fase 7 — UI / Renderer (extração fiel sem redesign)
- [x] 7.1 `src/renderer/command/` (HTML+JS+CSS)
- [x] 7.2 `src/renderer/companion/` (HTML+JS+CSS)
- [x] 7.3 `src/renderer/settings/` (HTML+JS+CSS)
- [x] 7.4 `src/renderer/onboarding/` (HTML+JS+CSS)

## Fase 8 — Bootstrap + Entry Point
- [x] 8.1 `src/main/index.js`, `src/main/windows.js`
- [x] 8.2 `src/main/ipc-registry.js`

## Fase 9 — Finalização
- [ ] 9.1 `tests/capture.test.js`, `tests/extras.test.js`
- [x] 9.2 `ARCHITECTURE.md`
