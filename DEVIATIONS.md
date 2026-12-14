# Deviations and open gates

This file covers the supplementary work package (Sections A–J). It is written
against the repository as it exists: **Studyforge**, `electron/` main process,
`app/` + `components/` renderer, 24-table schema after migration 4.

The package's stated canon (`/docs/ROLE.txt`, `ANALYSIS_REPORT.md` §10) does not
exist in this workspace. Per the owner's decision, the existing code and the
reports in the repository root are the base. Exact-path artifacts that would
duplicate or contradict the working app were adapted instead of created as dead
files. Every adaptation is listed here.

## Status summary

| Section | Status |
| --- | --- |
| A.1 DDL / 24 tables | **Adapted and done** as migration 4, not `main/db/migrations/001_init.sql` |
| A.2 contracts | **Extended**; main process stays CommonJS JavaScript |
| A.3 events | **Done** as `shared/events.ts`; only `build:progress` is wired today |
| A.4 Electron tsconfig | **Done**, but it type-checks `shared/**` only (main is JS) |
| A.5 prompt modules | **Partial**: design note only; live prompts remain in `electron/lib/ai.js` |
| A.6 this file | **Done** |
| B IFrame spike | **Partial, decision recorded**: direct `<iframe>`; loopback/webview spike not run |
| C validator | **Wired into the build** as the strict AI gate; coverage is 97.45% lines / 83.85% branches, not 100% |
| D transcript spike | **Partial**: paths 1–4 evidenced; 80% banner not implemented |
| E chaos suite | **Partial**: 7 automatable cases pass; 13 require hardware, process kills or unimplemented UI |
| F Auditor | **Not run**; requires an independent agent and a commit history |
| G measurement | **Partial**: installer, renderer JS, DB latency measured; app-session metrics are null with reasons |
| H kill/resume drill | **Pending**: needs a packaged build, lesson 4 in flight, and a hard power-off |
| I name clearance | **BLOCKING**: preliminary search finds several live StudyForge products; no legal clearance |
| J contingency | **Document + partial implementation**: path1 outcome stored; 80% banner and chapter fallback are pending |

## A. Spec-completion artifacts

### A.1 24-table DDL

`main/db/migrations/001_init.sql` was **not** created. The app already has an
ordered migration system (`electron/lib/db.js`) with 21 tables, and a second
initial schema would be a second source of truth. Migration 4 adds:

- `roadmaps`, `roadmap_stages`, `lesson_versions` (21 + 3 = 24 application tables,
  including `schema_migrations`);
- `transcripts.path1_outcome` and `videos.path1_outcome`;
- indexes on `courses(source_id)`, `user_notes(course_id, lesson_id)`,
  `bookmarks(course_id, lesson_id)`, `lesson_versions(lesson_id, kind)`;
- `lessons_fts` FTS5 with insert/delete/update triggers and a backfill.

`quiz_kind` is **not** a second column. `quizzes.kind` already holds the quiz
kind and is indexed. Adding `quiz_kind` would create two writable sources for
one value.

Index deviations from the requested list:

- `videos.youtube_id` is already `UNIQUE` (the index is implicit).
- `jobs(state)` is `jobs(status, created_at)`; the column is `status`.
- `plan_days(plan_id, index)` is `plan_days(plan_id, day_index)`.
- `quizzes(quiz_kind)` is `quizzes(course_id, kind)` plus `quizzes(lesson_id)`.

### A.2 Contracts

`shared/contracts.ts` now carries the full `ErrorCode` union from the package,
plus `DATA_INTEGRITY` and `EMPTY_PLAYLIST` because the chaos rows need them.
`Transcript` and `Video` expose `path1Outcome`.

Deviation: JSDoc is at the `Api` group level, not on every one of ~50 methods.
The main process is JavaScript, so these types are documentation and renderer
typing, not a compiled main-process interface.

### A.3 Events

`shared/events.ts` defines `BuildProgress` (re-exported), `TranscriptProgress`,
`AIProgress`, `PlayerEvent` and `AppEvent`. **Only `build:progress` is emitted
today.** Transcript/AI/player events are declared but not wired; the app still
reads those states from returned results. The file is the contract for the next
step, not a claim that all channels exist.

### A.4 Electron tsconfig

`electron/tsconfig.json` exists with the requested compiler settings. Because
`main/` and `preload/` are CommonJS JavaScript and there are no `.ts` files
there, `include` is `../shared/**/*.ts`. `types` is `["node"]`; there is no
`@types/electron` package and `electron` does not resolve through `types`.
The gate command is clean, but it proves the shared contract, not the JS main.

### A.5 Prompts

The five prompts already exist in `electron/lib/ai.js` and are used by the build.
They were **not** split into `main/ai/prompts/*.ts`; doing that would create
TypeScript modules the CommonJS main process cannot import without a new build
step. `electron/ai/prompts/README.md` documents the system prompt, user message,
schema and rationale for each, with exact line references.

**Known divergence from the package rule:** this was closed after the first pass.
`architectPrompt` now numbers the transcript lines (`<cue>\t<seconds>\t<text>`) and asks for
`startCue`/`endCue`, so the model copies a line number instead of writing a clock time.
`validateArchitect(obj, cues)` resolves the inclusive cue range to seconds after the call;
legacy `startSeconds`/`endSeconds` are still accepted when no cue field is present.
`lessonPrompt` and `quizPrompt` still ask for `timestampSeconds`, because they work on one
already-bounded slice and their timestamps are clamped to that range. The open item is now
limited to those two prompts.

The description-only literal was added: with no transcript slice,
`lessonPrompt.system` includes `NOT TRANSCRIPT-DERIVED — description only. Do not
claim the speaker said anything.`

### A.6 This file

Created. No `ANALYSIS_REPORT.md` §10 exists, so its resolved items cannot be
copied; the resolved items from the repository reports and this package are
summarised above.

## B. YouTube IFrame spike

The app uses a direct cross-origin `<iframe>` to
`https://www.youtube.com/embed/<id>` with `start` and `end` parameters. It does
not use a loopback HTTP page and does not use `<webview>`. The loopback and
webview variants were **not** built.

Evidence: one iframe, `src` observed in the running renderer (see
`docs/research/SPIKE_YOUTUBE_IFRAME.md`). The embed URL returned HTTP 200. Console showed
no errors. `getCurrentTime()`, `seekTo()` and playback-rate persistence were
**not** verified: the iframe is cross-origin, and the preview has no desktop
bridge. `seekTo` is sent by `postMessage`, but the player's response is not
observed in this environment.

`onError` is now wired: the lesson view listens for the player's `onError`
message, maps codes 2/5/100/101/150 to a plain message, hides the iframe and
offers an "Open on YouTube" action through the allowlisted `app:openExternal`.
A local online/offline listener shows a banner while the app is offline. The
renderer type-checks and builds, but no real embedding-disabled video was
played in this environment, so the handler is **not observed working**.

## C. Validator module

`electron/lib/segment-validate.js` implements the requested pure
`validateLessons` signature with these error codes: `EMPTY_OUTPUT`,
`INVALID_DURATION`, `MISSING_TITLE`, `SUMMARY_NOT_CAPABILITY`, `ZERO_LENGTH`,
`UNSPLITTABLE_LESSON`, `BELOW_MIN_DURATION`.

- The summary heuristic (first word in a small capability set, or ending in
  `ing`/`ed`/`s`) is documented in the module.
- It sorts cues and proposals internally and is deterministic.
- 22 tests cover the 20 rows, the single-short-lesson case, and 1000 seeded
  property cases (22/22 pass).
- **It is called by `build.js`.** After `validateArchitect` resolves cue indexes,
  the strict validator runs over the AI lessons. If it passes, its repaired list is
  saved. If it fails, the note is recorded in the course status and the build falls
  back to the deterministic local segmenter. It never saves AI output that fails
  the gate. `validateAndRepair` is still used inside `heuristicSegment` for the
  local path.
- Coverage measured with Node's built-in reporter: **97.45% lines, 83.85%
  branches, 100% functions**. The 100% gate is **not met**. The uncovered paths
  are defensive branches that the current tests cannot reach.
- The package asked for `c8`; the project does not depend on `c8`, so the
  built-in `node --test --experimental-test-coverage` reporter was used.

## D. Transcript resolver

`docs/research/SPIKE_TRANSCRIPT.md` records the four paths. Path 1 originally used the
two plain timed-text URLs, which now return HTTP 200 with a 0-byte body. It now
reads the caption tracks from the watch page's own player response
(`youtubei/v1/player`), picks a track whose URL has no `exp=xpe` flag, and
fetches that URL as JSON3. Plain timedtext remains the fallback. Imported VTT/SRT
and pasted prose have unit tests and the UI provenance labels exist
("Captions", "Imported", "Pasted", "Unavailable").

**Trade-off, recorded:** the player endpoint is undocumented, like the timedtext
URL. The request uses the public watch page and no proxy, cookie, login, PO token
or challenge solving. The Android client name in the request is the same one the
widely used `jdepoix/youtube-transcript-api` sends. YouTube may change or block
it, so the fallback and the honest `unavailable` state stay. This is a deviation
from the earlier "timedtext only" note, not from the no-circumvention rule for
paid, private or DRM content.

Measured on 2026-12-12 (local machine): `XzjSx7u9mGw` 3,268 cues,
`L5trDjqYSd4` 10,223 cues, `dQw4w9WgXcQ` 61 cues. Before the change all three
returned 0 bytes. The same three videos return the same counts through
`jdepoix/youtube-transcript-api` 1.2.4 in a test venv, which confirms the method
and not just this app's code.

Implemented in this package:

- `path1_outcome` is stored on `videos` when the caption attempt fails and on
  `transcripts` when a later path supplies content.
- Description-only builds are labelled in the course header, now also in the
  lesson view and at the top of Markdown/DOCX/PDF exports.
- The description-only system prompt literal is present.

Not implemented: the 80%-over-24-hours banner. There is no local
outcome-rate query or dismissible banner. Contingency fallback to
description-only **only when the description contains chapters** is not
implemented; description-only still requires an explicit user action.

## E. Chaos tests

`npm run test:chaos` runs `tests/chaos/`. Passing (10):

- truncated backup → `BACKUP_CORRUPT`, live data intact;
- newer-schema backup → `MIGRATION_REQUIRED`, live data intact;
- corrupt database header → refused, not silently recreated;
- duplicate imported title → two courses, two slugs, both present;
- failed timed-text path records `empty_body` / `rate_limited`;
- 401 → `AI_UNREACHABLE` with HTTP status, key not in the message;
- invalid JSON ×2 calls (initial + one repair) → `AI_SCHEMA_VIOLATION`;
- 0-byte timed-text body → one ASR retry, then `empty`, no loop;
- HTTP 429 → `rate-limited`, no retry;
- description-only prompt contains the required literal.

Pending, with reasons:

| # | Reason |
| --- | --- |
| 1 | kill main mid-build: needs the packaged app and a build in flight; local segmentation completes too fast to stop at lesson 4 |
| 2 | kill mid-export: same process-kill limitation; partial-file cleanup at launch is not implemented |
| 4 | transcript file deletion: transcripts live in SQLite, not in files under the course |
| 5 | 30 h cap pre-flight: no playlist-duration cap exists in the app |
| 10 | midnight focus refresh: not implemented/tested |
| 14 | missing `lessonId` in imported notes: import format does not link notes to lessons |
| 15 | retry completed build: no no-op guard; `build:start` always creates a job |
| 16 | two windows: the app is single-window; no broadcast channel |
| 17 | ended livestream: no livestream classifier |
| 18 | empty playlist: `youtube.inspectPlaylist` throws `SOURCE_UNAVAILABLE`; no `EMPTY_PLAYLIST` code is raised |
| 19 | watch+list mode choice: parser keeps both ids; the UI offers one mode, not a switch |
| 20 | clock 10 years in the past: not exercised on a packaged app |

The package's "all 20 pass on Windows 10 and Windows 11" gate is **not met**.

## F. Auditor

Not run. An independent auditor needs the repository at a commit, `ROLE.txt`,
`/docs`, and a commit history. This workspace is not a git repository, so F.7
(compare report claims to commits) cannot be satisfied. No `AUDIT_REPORT.md` was
written, because writing one from the builder would violate the independence
requirement.

## G. Measurement

`scripts/measure.mjs` produced `metrics.json`:

- installer: 148,521,386 bytes (141.6 MiB);
- renderer JS: 9 chunk files, 249,102 bytes gzipped (243.3 KiB);
- 500 seeded courses, 1000 `getCourse` reads: p50 0.668 ms, p95 1.298 ms,
  p99 1.790 ms (the max is reported in `metrics.json`).

Not measured (null in the file): cold start to interactive, 500-row render
paint, IPC round-trip, build-progress latency, 10-minute idle RSS, 30-minute
unhandled-rejection count. These need a scripted packaged session. The CI and
release-machine gate is **not met**.

## H. Kill/resume drill

Pending. `build.reconcile()` turns `running` jobs into `queued` at boot, and the
course workspace polls while `building`, so the design is resumable. But the
drill itself — kill at lesson 4, restart, verify lessons 1–4 ready and lesson 5
queued, then hard power-off — was not run. Do not claim the Phase 2 gate from
code inspection alone.

## I. Name and icon

**BLOCKING.** A preliminary web search on 2026-12-12 finds multiple live
StudyForge education/software products: `studyforge.net` (K-12 math,
1EdTech-certified), `studyforgelabs.com` (UK app studio), `studyforgeai.app`,
`studyforgeai.com`, `thestudyforge.co.uk`, and a Google Play app. The current
product name and installer are therefore not clear.

No trademark register search (USPTO/EUIPO/IPO/DPMA), no legal opinion, and no
rename were performed. The icon in `build/` was generated for this project but
its similarity to any existing mark was not cleared. See
`docs/research/NAME_CLEARANCE.md`. Do not publish the installer under this name until the
owner resolves this.

## J. YouTube contingency

`docs/troubleshooting/CONTINGENCY_YOUTUBE.md` exists. It states detection, fallback order, the
prohibited workarounds, escalation and test status. Path 1 outcomes are now
recorded, but the 80% banner and the chapter-only automatic fallback are not
implemented. The required mocked 0-byte unit test is partially covered by the
chaos outcome test; a full resolver fall-through test is still pending because
the resolver order lives in the build pipeline.

## Release blockers

1. **Name conflict** (Section I) — blocking publication.
2. **Section F audit not run** — cannot tag release-ready.
3. **Section E on Windows 10 + 11 not run** — chaos gate open.
4. **Section H drills not run** — resume gate open.
5. **Validator coverage below 100%** — gate open.
6. **Lesson/quiz prompts still use seconds, not cue indexes** — gate open.
7. **No recorded run of the player `onError` path or the offline banner** — gate open.
