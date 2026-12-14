# Studyforge

![Studyforge hero banner](docs/assets/banners/hero.png)

<p align="center">
  <img src="docs/assets/branding/logo.png" alt="Studyforge logo" width="96" />
</p>

<p align="center">
  <strong>Your AI-powered desktop learning workspace.</strong>
</p>

<p align="center">
  <a href="https://github.com/kishoreprince51/studyforge/releases"><img alt="Release" src="https://img.shields.io/github/v/release/kishoreprince51/studyforge?label=release" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green.svg" /></a>
  <a href="https://github.com/kishoreprince51/studyforge/actions"><img alt="Build" src="https://img.shields.io/github/actions/workflow/status/kishoreprince51/studyforge/ci.yml?label=build" /></a>
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows-blue.svg" />
</p>

Studyforge turns long educational videos into structured, chapter-based study material on your own computer. It segments a video into lessons, keeps every note, question, summary, flashcard, and bookmark tied to its chapter time range, and uses a local AI model so your study data stays with you.

## Product screenshots

| Dashboard | Course details |
|---|---|
| ![Dashboard](docs/assets/screenshots/dashboard.png) | ![Course details](docs/assets/screenshots/course-details.png) |

| Chapter navigation | Chapter notes |
|---|---|
| ![Chapter navigation](docs/assets/screenshots/chapter-navigation.png) | ![Chapter notes](docs/assets/screenshots/chapter-notes.png) |

| Chapter summary | Chapter flashcards |
|---|---|
| ![Chapter summary](docs/assets/screenshots/chapter-summary.png) | ![Chapter flashcards](docs/assets/screenshots/flashcards.png) |

| Bookmarks | Settings |
|---|---|
| ![Bookmarks](docs/assets/screenshots/bookmarks.png) | ![Settings](docs/assets/screenshots/settings.png) |

## What Studyforge does

- **Video-based learning.** Import a YouTube video and work through it chapter by chapter.
- **Automatic lesson organization.** The transcript is segmented into lessons with start and end times.
- **AI-generated learning materials.** Generate notes, quizzes, summaries, and flashcards from a chapter's transcript slice.
- **Chapter-specific study tools.** Every artifact is scoped to `[start, end)` of its chapter. No whole-transcript fallback.
- **Progress tracking.** Mark lessons watched and complete; track course progress.
- **Local data storage.** All data lives in a local SQLite database in your user data directory.
- **Desktop experience.** Native Electron desktop app for Windows.

## Key features

- Chapter-scoped notes, questions, summaries, and flashcards.
- Bookmarks with timestamps and notes.
- Chapter editing (title, start, end) with dependent-data cleanup.
- Local AI via Ollama (no cloud account required).
- Quiz generation with deduplication.
- Course deletion with dependent-data cleanup.
- Offline-capable study of already generated material.

## Download and installation

### A. Download and install for normal Windows users

Download the latest installer from:

https://github.com/kishoreprince51/studyforge/releases/latest

1. Download `Studyforge Setup 1.0.1-x64.exe`.
2. Double-click the installer.
3. Follow the wizard. You may choose the installation directory.
4. Start Studyforge from the Start Menu or the optional Desktop shortcut.

No Node.js, npm, Python, PowerShell, Git, or developer tools are required.

### B. Portable application option

Download `Studyforge Portable 1.0.1-x64.exe` from the same release page. Run it directly; no installation is required. User data is still stored in your user data directory.

### C. Build from source for developers

Prerequisites: Node.js 20+, npm, Ollama (for AI features).

```bash
git clone https://github.com/kishoreprince51/studyforge.git
cd studyforge
npm ci
npm run build:installer
```

The installer is created at `release/StudyForge-Setup-{version}-x64.exe`.

### D. Data storage and backup

All data (SQLite database, courses, notes, quizzes, bookmarks, settings, progress) is stored under your user data directory (`app.getPath('userData')/data`). It is never overwritten or deleted during upgrades or uninstallation. Use Settings -> Data & privacy to create or restore backups.

### E. Upgrade and uninstall

- Upgrades: run the new installer over the existing installation. User data is preserved.
- Uninstall: use Windows Settings -> Apps. User data is kept (`deleteAppDataOnUninstall` is false). Remove it manually if desired.

### F. Troubleshooting

- App does not start: check `logs/app.log` in your user data directory.
- AI features unavailable: install and start Ollama, then configure the base URL and model in Settings.
- YouTube captions fail: retry later or import/paste a transcript manually.

### Configure local AI (Ollama)

1. Install [Ollama](https://ollama.com).
2. Pull a model, for example: `ollama pull qwen2.5-coder:1.5b`.
3. Start Ollama (it listens on `http://127.0.0.1:11434`).
4. In Studyforge, open **Settings**, choose provider **Ollama**, set the base URL and model name, then test the connection.

## How it works

```mermaid
flowchart LR
  U[User] --> E[Electron shell]
  E --> R[React renderer]
  R -->|IPC| M[Electron main process]
  M --> S[Services]
  S --> D[(SQLite)]
  S --> O[Ollama local AI]
  S --> Y[YouTube / captions]
```

## Technical architecture

```mermaid
sequenceDiagram
  participant U as User
  participant R as Renderer
  participant M as Main process
  participant DB as SQLite
  participant AI as Ollama
  U->>R: Create course from URL
  R->>M: IPC: courses:create
  M->>DB: store course + video
  M->>Y: fetch captions
  M->>DB: store transcript + lessons
  U->>R: Generate notes for a chapter
  R->>M: IPC: lessons:generateNotes
  M->>DB: read chapter slice
  M->>AI: prompt with slice only
  AI-->>M: JSON
  M->>DB: store notes
  M-->>R: progress + result
```

## Technology stack

| Layer | Technology |
|---|---|
| Desktop shell | Electron 37 |
| Renderer | Next.js 15, React 19 |
| Language | TypeScript |
| Storage | SQLite (node:sqlite) |
| Local AI | Ollama |
| Testing | Node test runner |
| Packaging | electron-builder |

## Project structure

```
studyforge/
  app/                Next.js app router pages
  components/         React components
  electron/           Main process, IPC, DB, repo, AI
  lib/                Shared client helpers
  shared/             Shared contracts
  tests/              Unit and integration tests
  docs/               Documentation and assets
  build/              App icons
```

## Privacy and local-first architecture

- All course, lesson, transcript, and study data is stored locally in SQLite under your user data directory.
- AI requests go only to the local Ollama instance you configure.
- YouTube and caption retrieval require network access.
- No Studyforge cloud service or account is used.

## Development setup

### Prerequisites

- Node.js 20+
- npm
- Ollama (for AI features)

### Install

```bash
npm install
```

### Development

```bash
npm run dev
```

### Build web

```bash
npm run build:web
```

### Run tests

```bash
npm test
npm run test:chaos
npm run typecheck
```

### Build installer

```bash
npm run build:installer
```

## Roadmap

### Completed
- Course creation and management.
- Lesson and chapter segmentation.
- Chapter-scoped notes, questions, summaries, flashcards.
- Bookmarks.
- Quiz generation and deduplication.
- Local AI integration.
- Database persistence.

### In progress
- Real-world AI generation performance tuning.
- Broader GUI click-test coverage.

### Planned
- macOS and Linux installers.
- Cloud sync (optional).
- Spaced repetition for flashcards.

## Contributing

1. Fork the repository.
2. Create a feature branch.
3. Run `npm test` and `npm run typecheck`.
4. Open a pull request with a clear description.

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License and acknowledgments

This project is licensed under the MIT License. See [LICENSE](LICENSE).

Third-party dependencies retain their own licenses. See [package.json](package.json) for the full list.

## Acknowledgments

- [Ollama](https://ollama.com) for local AI inference.
- [Electron](https://www.electronjs.org), [Next.js](https://nextjs.org), and [React](https://react.dev) for the application stack.
