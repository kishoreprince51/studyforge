# IMPLEMENTATION_ROADMAP.md

How the investigation becomes a Windows desktop application, in the order it must be built, with the verification gate for each phase.

**Architecture decision (fixed):** Electron 37 (Node 22.21) shell + Next.js App Router frontend (static export) + React 19 + TypeScript + Tailwind v4 + SQLite via the built-in `node:sqlite` driver. No native modules anywhere in the dependency tree.

---

## Phase 0 — Investigation (complete)

| Deliverable | Status |
| --- | --- |
| `REVERSE_ENGINEERING_REPORT.md` | done |
| `TECHNOLOGY_STACK_REPORT.md` | done |
| `FEATURE_INVENTORY.md` | done |
| `USER_WORKFLOW_REPORT.md` | done |
| `UI_UX_ANALYSIS.md` | done |
| `API_AND_INTEGRATION_REPORT.md` | done |
| `IMPLEMENTATION_ROADMAP.md` | this file |

**Gate:** no implementation code may assume a behaviour that is not tagged in these documents.

---

## Phase 1 — Shell, storage and the smallest vertical slice

**Goal:** the app launches, creates its database, renders the shell in the reference visual language, and can store and read a course.

1. Electron main process: single-instance lock, window with `contextIsolation`, `sandbox`, `nodeIntegration:false`; custom `app://` protocol serving `out/`; dev mode loads `http://127.0.0.1:3210`.
2. Preload: a narrow, typed `window.api` (one method per contract in API report §3).
3. `node:sqlite` database with the ordered migration list; `PRAGMA foreign_keys`, WAL, `busy_timeout`.
4. Tables (21): `settings, courses, modules, videos, transcripts, lessons, user_notes, quizzes, questions, quiz_attempts, question_history, placement_tests, placement_results, learning_plans, plan_days, study_sessions, progress, bookmarks, jobs, backups, schema_migrations`.
5. Design system: exact tokens from the reference (both themes), Familjen Grotesk / Instrument Sans / JetBrains Mono, `rounded-full` buttons, `--radius .75rem` cards.
6. Shell: sidebar (or top bar at narrow widths), theme toggle, route views.

**Gate:** `tsc --noEmit` clean · migrations apply to an empty file and re-apply idempotently · app window renders and a course row round-trips through IPC · **restart persists** it.

---

## Phase 2 — Source resolution and the build pipeline

**Goal:** paste a URL → get a real course, progressively, with honest failures.

1. `youtube.parseUrl()` — video / shorts / live / embed / youtu.be / playlist, plus `&list=` on a watch URL. Pure function, no network.
2. Metadata via oEmbed with a 8 s timeout; degrade to URL-derived title.
3. Playlist expansion from the public playlist page (`ytInitialData` walk) with a **manual id list fallback** in the UI.
4. Transcript resolver, layered: timed-text → imported file → pasted text → description-only. Each path writes `transcripts.source` so the UI can be honest about provenance.
5. Job queue with per-lesson state, cancellation, retry-of-failed, resume-after-crash (jobs left `running` at boot are reconciled to `queued`).
6. AI layer:
   * `provider: 'none' | 'ollama' | 'openai-compatible'`
   * streaming not required; JSON-mode + schema validation + one repair attempt
   * modules: `analyzeTranscript`, `architectCourse`, `generateLesson`, `generateNotes`, `generateQuiz`, `evaluatePlacement`, `revise`
7. Validation rules that must be enforced in code, not prompts: monotonic non-overlapping lesson ranges within source duration; every lesson has a non-empty objective; every quiz question has an explanation; timestamps inside their lesson range.

**Gate:** a real single-video course and a real playlist course both build end to end against a live model; a course with no captions produces the import/paste path and never a silent empty lesson; killing the app mid-build and restarting resumes.

---

## Phase 3 — Learning interface

1. Lesson view: YouTube IFrame with `start`/`end`; **Video | Article** tabs (mirrors the reference); notes column; sticky quiz entry.
2. Progress: throttled `watchedSeconds` writes; resume prompt; per-lesson and per-course progress bars.
3. Sidebar grouped by day (the reference is plan-first) with a module toggle; prev/next; keyboard shortcuts.
4. Notes pinned to timestamps (`player.getCurrentTime()` on save; click → seek); bookmarks; FTS5 search across a course.
5. Completion semantics matching `watched` / `quizDone` / `done` / `skipped` as four separate signals.

**Gate:** mark complete → restart → still complete; position resumes within ~5 s of where it was left; a note's timestamp seeks the player correctly.

---

## Phase 4 — Assessment

1. Quiz per lesson + final assessment; types MCQ / true-false / multi-select / short answer.
2. Grading in main: exact-set comparison for selection types; normalized token match for short answer. No fake "AI grading" claims.
3. Wrong answer → explanation + **Replay m:ss** that seeks the player (the signature interaction of the reference).
4. Attempt history, per-concept accuracy, weak-topic aggregation.
5. Placement test: sampled questions across concepts → per-concept Known/To learn → `skipped` lessons → recomputed duration → recommendation → **Restore skipped**.
6. Planner: deterministic day packing (pure function), recompute on pace change, streak from completion dates, today from local clock.

**Gate:** grading unit tests for all four types · placement math test (skipping N lessons reduces total minutes by exactly their sum) · packing test (day totals never exceed the budget unless a single lesson is longer) · retake produces a new result row while keeping the old one.

---

## Phase 5 — Delivery of work product

1. Export: Markdown (direct), DOCX (OOXML zip via `fflate`), PDF (hidden `BrowserWindow` + `printToPDF`).
2. Backup: `VACUUM INTO` snapshot + media + transcripts → zip; restore validates integrity and refuses a corrupt archive instead of half-applying it.
3. Import/export course JSON; integrity check surfaced in the Data screen with the actual `PRAGMA integrity_check` output.
4. Settings: AI provider with **Test connection**, theme, default minutes/day, data location, log viewer.

**Gate:** DOCX opens in Word/LibreOffice; PDF has selectable text; backup → wipe → restore → identical row counts and lesson content; export of a 20-lesson course completes without truncation.

---

## Phase 6 — Windows packaging

1. `electron-builder` NSIS target: per-user install, changeable install dir, desktop + start-menu shortcuts, app icon (`.ico`, multi-size).
2. First-run: create data dir, apply migrations, **welcome screen** (paste-a-link) rather than an empty dashboard.
3. Uninstall keeps user data by default (documented), with an explicit opt-in delete.
4. Update mechanism that needs no paid service: `electron-updater` pointed at a local/static `latest.yml` (manual, file-based), documented as "drop a new installer next to the old one" with the data dir untouched.

**Gate:** built installer installs on a clean Windows profile, launches, builds/seeds data, is restarted from the Start menu, and still has the data.

---

## Phase 7 — QA (real, not simulated)

| # | Test | Kind |
| --- | --- | --- |
| 1 | Single video → course | E2E |
| 2 | Playlist → course | E2E |
| 3 | Missing transcript → import/paste path | integration |
| 4 | Modules/lessons generated and ordered | unit (validator) |
| 5 | Notes + quiz generated and persisted | integration |
| 6 | Placement completes, skips lessons, shortens plan | unit + integration |
| 7 | Daily plan packing + streak | unit |
| 8 | Progress save/reload | E2E |
| 9 | Restart app → data intact | E2E |
| 10 | Local persistence after reinstall | manual |
| 11 | Export MD/PDF/DOCX | integration |
| 12 | Backup/restore round-trip | integration |
| 13 | No payment surface exists (grep + UI inventory) | static |
| 14 | Installer verified | manual |

Rules: no hardcoded success paths, no fixture standing in for a generated course in the E2E runs (fixtures only for unit tests of pure functions), and every test result recorded verbatim in `TEST_REPORT.md`.

---

## Risks and mitigations

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| YouTube caption endpoint unavailable/changed | **high** | four-layer transcript strategy; the app is useful with imports alone |
| Playlist page structure changes | medium | manual id list fallback always visible |
| AI provider returns malformed JSON | medium | schema validation + one repair + per-lesson retry; partial course stays usable |
| Windows Defender blocks unsigned installer | medium | document SmartScreen "More info → Run anyway"; signing is out of scope |
| `node:sqlite` API changes across Electron majors | low | pinned Electron 37; DB layer isolated behind one module |
| User pastes an age-restricted/private video | common | specific error + transcript import path |
| Long playlists (30 h+) overwhelm a small local model | medium | configurable per-run cap; batch with resume; warn before starting |

---

## Definition of done

The build is done when, on a clean Windows machine with only the installer:

1. It installs and launches from the Start menu.
2. A YouTube video URL and a playlist URL each produce a usable course.
3. Lessons, notes, quizzes, placement and the daily plan all work and persist across a restart.
4. Notes export to MD, PDF and DOCX.
5. Backup and restore round-trip losslessly.
6. Nothing asks for payment, an account, or an upgrade — at any point, for any feature.
7. `TEST_REPORT.md` contains real command output, including the checks that failed and were fixed.
