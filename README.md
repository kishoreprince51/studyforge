# Studyforge

Studyforge is a local-first Windows desktop app. It turns YouTube videos and playlists into structured courses with lessons, notes, quizzes, a placement test and a daily plan. It uses a local LLM (Ollama) for AI features. There are no accounts, no payments and no telemetry.

## Features

- Import a YouTube video or playlist and build a course from it.
- AI segmentation into lessons with strict chapter isolation: each lesson is generated only from its own time range `[start, end)`.
- Per-lesson notes, revision notes, concepts, takeaways, FAQ and quizzes.
- Bookmarks with labels and notes, validated against the owning lesson's chapter.
- Placement test and daily study plan.
- Course management: open, rename, regenerate, delete (with confirmation).
- Export/import courses and notes.
- Local SQLite database with full-text search.
- Rotating application log.

## Technology stack

- Electron 37 (main process + sandboxed renderer)
- Next.js 15 (static export, App Router)
- React 19, TypeScript 5
- Tailwind CSS 3
- Node.js built-in `node:sqlite` (via better-sqlite3-free? local SQLite)
- Ollama (local LLM, default `http://127.0.0.1:11434`)

## Architecture overview

```
electron/
  main.js        Electron main process, custom app:// protocol, CSP
  preload.js     contextBridge API surface
  ipc.js         IPC handlers
  lib/           db, repo, build, ai, segment, transcripts, youtube, ...
  ai/prompts/    LLM prompt templates
app/             Next.js App Router entry
components/      React UI
lib/             frontend helpers
shared/          TypeScript contracts and events
tests/           Node test runner suites
```

The renderer is a static export served through a custom `app://` scheme with a strict CSP. The main process owns the database and all AI/IO work; the renderer only calls the typed preload bridge.

## System requirements

- Windows 10/11 (x64). macOS/Linux are not officially supported.
- Node.js 22+ and npm.
- Ollama installed and running locally for AI features (optional; the app still imports and plays videos without it).

## Installation

```bash
npm install
```

## Environment configuration

All environment variables are optional. See `.env.example`.

| Variable | Purpose |
|---|---|
| `STUDYFORGE_DATA_DIR` | Override the application data directory. |
| `STUDYFORGE_DEBUG` | Enable verbose debug logging. |
| `STUDYFORGE_SMOKE` | Internal smoke-test mode. |
| `STUDYFORGE_DEV_URL` | Load the renderer from a dev server URL. |

## Local LLM setup (Ollama)

1. Install Ollama from https://ollama.com
2. Pull a model, for example `ollama pull qwen2.5-coder:1.5b`
3. Start Ollama (it runs on `http://127.0.0.1:11434` by default).
4. In the app, open Settings and set the base URL and model name.

See `docs/OLLAMA_SETUP.md` for more detail.

## Database setup

The SQLite database is created automatically on first run under the application data directory (`<dataRoot>/studyforge.db`). No manual setup is required. Migrations run automatically.

## Development commands

```bash
npm run dev          # Next.js dev server + preview resolver
npm run dev:app      # Electron app against the dev server
npm run typecheck    # TypeScript type check
npm run build:web    # Static export to out/
npm test             # Unit/integration tests
npm run test:chaos   # Chaos / resilience tests
```

## Testing

```bash
npm test
npm run test:chaos
```

The suite uses the Node.js test runner. Tests cover segmentation, chapter isolation, question quality, transcripts, grading, database migrations, course naming and deletion, and more.

## Build and packaging (Electron)

```bash
npm run build:web          # build the renderer first
npm run build:dir          # unpacked app in release/
npm run build:installer    # NSIS installer in release/
```

The packaged app loads the UI from `out/` through the `app://` protocol.

## Troubleshooting

- `EADDRINUSE` on port 3210: another dev server is running; stop it or use a different port.
- AI features fail: confirm Ollama is running and the configured model is pulled.
- Blank window: rebuild with `npm run build:web` and check the log under the data directory.

## Project structure

See the architecture overview above. Source of truth for IPC contracts is `shared/contracts.ts` and `shared/events.ts`.

## Security

- Context isolation enabled, node integration disabled, sandbox enabled.
- Strict CSP on all `app://` responses.
- Navigation and `window.open` are denied; external links use a YouTube-only allowlist.
- No secrets are committed; runtime data lives under the user data directory.
- See `SECURITY.md` if present.

## Contributing

1. Fork and create a feature branch.
2. Run `npm test` and `npm run typecheck` before submitting.
3. Keep changes focused and add tests for new behavior.

## License

No license file is currently included. The repository owner must choose and add a license before public distribution.
