# Architecture

StudyForge is an Electron desktop application with a Next.js static export renderer and a local SQLite database.

## High-level components

- `electron/main.js` — main process, window lifecycle, protocol handler.
- `electron/preload.js` — context bridge exposing the IPC API.
- `electron/ipc.js` — IPC handlers for data, AI, YouTube, exports.
- `electron/lib/*` — database, AI, transcripts, segmentation, grading, exports.
- `app/`, `components/`, `lib/` — Next.js renderer (static export).
- `shared/` — TypeScript contracts and event definitions.

## Data

All user data is stored in a local SQLite database in the user data folder. No cloud sync, no telemetry.

## AI

AI features use a configurable provider (Ollama or OpenAI-compatible endpoint). Requests are made only when the user triggers generation.

## Media

No video or audio is downloaded. Lessons are timestamp ranges into the original YouTube video, played by YouTube's own player.

See `DECISIONS.md` and `DEVIATIONS.md` for decision history.
