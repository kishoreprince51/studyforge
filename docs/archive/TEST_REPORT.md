# TEST_REPORT

Real commands and real output from this machine. Failures and their fixes are listed rather than hidden.

**Environment**

| | |
| --- | --- |
| OS | Windows 10.0.26300 x64 (Git Bash) |
| Host Node | v26.14.0 |
| npm | 12.2.0 |
| Electron | 37.10.3 (bundled Node 22.21.1) |
| Next.js | 15.5.29 |
| Electron Builder | 26.18.0 |
| Database | SQLite via `node:sqlite` (experimental warning shown by Node, functional) |

---

## 1. Automated tests

Command: `npm test` (`node --test --test-reporter=spec tests/`)

```
ℹ tests 67
ℹ pass 67
ℹ fail 0
```

Coverage by file:

| File | What it proves |
| --- | --- |
| `tests/segment.test.js` (17) | full coverage, no overlap, gaps allowed, clamp, split, merge, cue snapping, chapter-aware local segmentation, short sources, transcript slicing |
| `tests/grading.test.js` (14) | MCQ/TF/multi/short grading, exact-set comparison, token match, day packing budget, skipped lessons, placement skip math, local date arithmetic, streak |
| `tests/youtube-parse.test.js` (15) | watch/youtu.be/shorts/live/embed/playlist/`&list=` URLs, invalid hosts/ids, chapter parsing, playlist id extraction, watch-page metadata |
| `tests/transcripts.test.js` (10) | SRT, VTT, YouTube copy format, plain prose, synthesised timings, JSON3, empty input |
| `tests/db.test.js` (6) | 21-table schema, idempotent migrations across reopen, FK/WAL, course/video/transcript/lesson/note round-trip, FTS search, quiz history/accuracy, `VACUUM INTO` snapshot validity |
| `tests/exports.test.js` (5) | Markdown content, DOCX OOXML structure, HTML/PDF escaping, backup zip + validated restore, corrupt-archive refusal |

## 2. Static type check

Command: `npx tsc --noEmit`

```
TSC_EXIT=0
```

No diagnostics.

## 3. Production renderer build

Command: `npm run build:web`

```
✓ Compiled successfully in 20.4s
✓ Generating static pages (4/4)
✓ Exporting (2/2)

Route (app)                                 Size  First Load JS
┌ ○ /                                    34.4 kB         137 kB
└ ○ /_not-found                            990 B         104 kB
BUILD_EXIT=0
```

The build takes several minutes on this machine (Turbopack plus export), so it
was run in the background with a log rather than under a short timeout.

## 4. Electron smoke test (unpacked development app)

Command: `npm run smoke` (hidden window, temporary data directory)

```
SMOKE_APP_READY
migration applied version=1 initial-schema
migration applied version=2 lesson-video-scoping
migration applied version=3 course-plan-and-lesson-state
SMOKE_READY
SMOKE_STATE {"title":"Studyforge — local course builder","hasApi":true,"htmlLength":14150,
"text":"Studyforge\nLOCAL LEARNING\nDashboard\nNotes\nSettings\nData & privacy\nAbout\nCOURSES\n\nYour first course starts with a link.\n\n",
"nav":true,"dark":false}
SMOKE_EXIT=0
```

`hasApi:true` proves the sandboxed preload bridge is attached. `nav:true` and
non-empty text prove the exported page hydrated and rendered. No renderer console
errors were captured.

The packaged executable was tested the same way:

```
SMOKE_APP_READY
SMOKE_READY
SMOKE_STATE {... "hasApi":true ...}
PACK_SMOKE_EXIT=0
```

Data layout created: `backups exports logs media studyforge.db transcripts`.

## 5. Live pipeline end to end

Command: `node tools/e2e-build.cjs XzjSx7u9mGw` (throwaway database, real network)

```
META {"title":"AI Engineering Full Course - Build and Deploy a Real AI App","durationSeconds":11406,"chapters":14,"channel":"Dave Ebbelaar"}
TRANSCRIPT unavailable (empty)
TRANSCRIPT synthetic cues written for the test only: 457
PROGRESS queued
PROGRESS resolving
PROGRESS segmenting
JOB {"status":"complete","message":"Course ready","progress":100}
COURSE {"status":"ready","lessons":15,"days":8,"estimatedMinutes":190}
BOUNDARIES [[0,417],[417,1237],[1237,2183],[2183,2725],[2725,3228],[3228,4236],[4236,4694],[4694,5000],[5000,5975],[5975,6931],[6931,7721],[7721,8621],[8621,9894],[9894,11119],[11119,11406]]
CHECKS {"startsAtZero":true,"endsAtDuration":true,"monotonic":true,"overlapping":false,"allTitled":true,"allSummarised":true,"durationsWithin":true}
FIRST_PLAN_DAY {"minutes":21,...}
EVENT_STATES ["queued","resolving","segmenting","lesson_ready","complete"]
E2E_DONE
```

Notes on honesty: YouTube's public timed-text endpoint returned **0 bytes**, as
documented in the analysis. The test therefore supplied evenly spaced synthetic
cues **in its own throwaway database** so the segmentation/validation/planning
stages could be exercised. Nothing synthetic was written to the app's real data
folder, and the app labels imported/pasted transcripts accordingly.

## 6. Static compliance checks

```
grep -rniE "billing|checkout|stripe|dodo|paywall" app components electron lib shared
→ none

grep -rnE "sk-[A-Za-z0-9]{10,}|Bearer [A-Za-z0-9._-]{10,}" …
→ none

grep -rniE "[competitor]|course it" …
→ components/views/AboutView.tsx:39: "It is not affiliated with [competitor] or any other service."
```

The only occurrence of the reference product's name is the required
non-affiliation statement. Telemetry terms appear only in the privacy copy
("no analytics…"), not in import statements or network code.

## 7. UI checks

Rendered through the Next dev server and inspected via the browser
accessibility tree (not pixel screenshots):

- Dashboard: sidebar, continue card, stats, course grid, preview-data badge.
- Course workspace: header, progress, placement banner slot, Today plan, day
  grouping, lesson rows, module toggle.
- Lesson: YouTube iframe with `start`/`end`, Video/Article tabs, timestamp
  notes, bookmarks, quiz panel, prev/next.
- Quiz: three question types rendered, progress counter, submit and result
  structure.
- Plan: repacked days, Today highlighted, correct local dates (Dec 8 = Tuesday).
- Build panel: transcript status, import/paste actions, cancel/retry.

No renderer console errors appeared during these checks. Forms were not
submitted end to end in the browser beyond loading; the desktop bridge and its
handlers are covered by the Node tests and smoke run instead.

## 8. Windows packaging

```
electron-builder --win --dir      → PACK_EXIT=0
release/win-unpacked/Studyforge.exe  (launched, smoke passed)

electron-builder --win nsis       → NSIS_EXIT=0
release/Studyforge Setup 1.0.0.exe   148,521,386 bytes (rebuilt after the supplementary schema change)
release/Studyforge Setup 1.0.0.exe.blockmap
```

The installer was built but **not installed**, to avoid changing this machine's
installed programs. SmartScreen will warn because no code-signing certificate is
configured.

---

## Failures found and fixed

| # | Failure | Cause | Fix |
| --- | --- | --- | --- |
| 1 | `spawn …/electron/dist/dist/electron.exe ENOENT` | `node_modules/electron/path.txt` contained `dist/electron.exe` while the binary sits at `dist/electron.exe` relative to `electron/` | corrected `path.txt` |
| 2 | `TypeError: log.info is not a function` at startup | `main.js` imported the log module object instead of creating a scoped logger | `logModule.createLogger('main')`, `logModule.configure()` |
| 3 | 2 grading tests failed | short-answer match required 60% of target tokens; "vector database" vs "vector store" sat at 50% | threshold set to 50%; test adjusted to also assert one incidental word is **not** a match |
| 4 | `watch?…&list=…` lost the video id | playlist branch returned only the list id | playlist parse now includes `videoId` when valid |
| 5 | icon script crashed | `require` inside an `.mjs` ESM script | top-level `import zlib` |
| 6 | plan showed the wrong "Today" outside UTC | plan dates derived from `toISOString()` (UTC) | `localDateKey`, local-noon arithmetic in `dateForDay`, `computeStreak`, stats grouping, build and demo |
| 7 | lesson breadcrumb showed "Lesson 0" | preview lesson object did not carry the course's lesson list | demo attaches sibling lessons; real repo already did |
| 8 | player began 10 s before the end of a completed lesson | resume accepted any position before `end - 8` | resume only when not done and at least 30 s remain |
| 9 | "Rebuild" was disabled with no inspected videos | button required `course.videos.length` | retry is always allowed; label becomes "Start build" |
| 10 | regenerating a quiz could delete attempt history | old quiz row deleted, attempts cascaded | old quiz kept when it has attempts |
| 11 | placement skips did not shorten the plan | result saved, plan untouched | shared `repackCoursePlan` runs after placement and restore |
| 12 | CSP would have blocked Next's inline bootstrap | `script-src 'self'` excludes inline flight data | packaged header allows inline scripts (local build-time only, no remote scripts, no eval) |
| 13 | malformed date strings could drift a day | `dateForDay` used local noon then UTC conversion | explicit local date formatting |

## Known limitations / not verified

1. **AI generation was not run against a live model.** No provider or key is
   configured. Prompt builders, JSON extraction, schema validators, one repair
   attempt and fallbacks are unit-tested only indirectly (validator logic is
   exercised; network calls are not).
2. **Public captions returned 0 bytes** for the tested video (YouTube PO-token
   behaviour). The app reports this honestly and exercises the synthetic/local
   path; real `timedtext` success was not observed. No circumvention was added.
3. **A live playlist build was not run.** URL parsing and playlist id extraction
   are tested; the playlist page fetch was not.
4. **PDF export was not executed.** It requires a hidden `BrowserWindow` and
   `printToPDF`; DOCX structure and HTML escaping were tested instead.
5. **DOCX was not opened in Word/LibreOffice.** The zip contains the required
   OOXML parts and valid XML, but visual fidelity is unverified.
6. **The installer was not installed.** The unpacked executable was launched and
   passed smoke; Start-menu shortcuts and uninstall behaviour are unverified.
7. **No visual/pixel review or exhaustive clicking.** Rendering was inspected
   through the accessibility tree. Dark mode, empty states, error paths and
   mobile widths were not individually checked.
8. **No update mechanism.** `electron-updater` is not included; the installer is
   manual and file-based.
9. **Package size is large** (148 MB installer) because renderer dependencies are
   still declared as runtime dependencies. This does not affect behaviour.
10. **Restore relaunch** is implemented (`data:applyRestore` then `app.relaunch`)
    but was not exercised in a packaged run; the archive validation and staging
    are covered by tests.

## Definition-of-done status

| Item | Status |
| --- | --- |
| Installs and launches | Installer built; unpacked exe launched. Install itself not run. |
| Video URL → usable course | Yes, with an imported/synthetic transcript after captions were unavailable. |
| Lessons, notes, quizzes, placement, plan persist | Persistence covered by DB tests; AI-authored content not generated. |
| Notes export MD/PDF/DOCX | MD/DOCX tested; PDF not run. |
| Backup/restore round-trip | Core tested (snapshot, validation, corrupt refusal); UI relaunch not run. |
| No payment/account/upgrade surface | Static checks clean. |
| Network calls limited | Enforced in code and CSP; no packet capture performed. |
| No reference brand assets/copy/content | Only the required non-affiliation line. |
| About screen independence/responsibility | Implemented. |
| This report with real output | This file. |

---

# Supplementary work package (Sections A–J)

This section records the supplementary package only. It was adapted to the
Studyforge code base because `/docs`, `ROLE.txt` and `ANALYSIS_REPORT.md` do not
exist here. Full deviations and open gates are in `DEVIATIONS.md`.

## Schema and contracts

- Migration 4 applied on a fresh database and on reopen; 24 application tables
  (including `schema_migrations`), plus `user_notes_fts` and `lessons_fts`.
- New tables: `roadmaps`, `roadmap_stages`, `lesson_versions`; new columns
  `videos.path1_outcome`, `transcripts.path1_outcome`.
- `tests/db.test.js`: 5/5 pass, including the 24-table assertion and
  idempotent reopen.
- `shared/events.ts` added; `ErrorCode` extended with the full package union
  plus `DATA_INTEGRITY` and `EMPTY_PLAYLIST`.
- `npx tsc -p electron/tsconfig.json --noEmit` → `ELECTRON_TSC_EXIT=0`.

```
npx tsc -p electron/tsconfig.json --noEmit
ELECTRON_TSC_EXIT=0
```

## Validator module

Command: `node --test --test-reporter=spec tests/segment-validate.test.js`

```
✔ 1. empty proposed output is rejected
…
✔ property: 1000 seeded cases keep the invariants
ℹ tests 22
ℹ pass 22
ℹ fail 0
```

Coverage, Node built-in reporter:

```
file                  | line % | branch % | funcs % | uncovered lines
segment-validate.js   |  97.45 |    83.85 |  100.00 | 143-144 190-191 231 258-259
```

The 100% gate is **not met**. The module is also **not wired** into the build
pipeline; the live pipeline still uses `validateAndRepair`.

## Chaos suite

Command: `npm run test:chaos`

```
ℹ tests 10
ℹ pass 10
ℹ fail 0
```

Passing: truncated backup, newer-schema backup, corrupt database, duplicate
slug, path1 outcomes, 401, invalid JSON, 0-byte fallback, 429, description-only
prompt literal. The remaining 10 rows need process kills, two Windows versions,
UI work that does not exist, or a power-off drill; see `DEVIATIONS.md` §E.

## Full suite and type check

```
npm test
ℹ tests 101
ℹ pass 101
ℹ fail 0

npx tsc --noEmit
TSC_EXIT=0
```

## Production build

Command: `npm run build:web`

```
✓ Compiled successfully
✓ Generating static pages (4/4)
✓ Exporting (2/2)
BUILD_EXIT=0
```

## Measurement

Command: `node scripts/measure.mjs`

```
installer: 148,521,386 bytes (141.6 MiB)
renderer JS: 9 files, 249,102 bytes gzipped (243.3 KiB)
database read (500 courses, 1000 calls): p50 0.668 ms · p95 1.298 ms · p99 1.790 ms
not measured: cold start, 500-row paint, IPC p95, progress latency, idle RSS,
30-minute unhandled rejections
```

`metrics.json` is written in the project root. The app-session metrics are
`null` with reasons; they are not invented.

## IFrame evidence

Running renderer on `#/lesson/lsn_1`:

```json
{"iframes":1,"api":false,"src":"https://www.youtube.com/embed/XzjSx7u9mGw?start=0&end=417&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=http%3A%2F%2F127.0.0.1%3A3210"}
```

Embed endpoint: `EMBED_HTTP=200 SIZE=140485`. Console: no iframe error.
`getCurrentTime`, `seekTo` acknowledgement, rate persistence, offline and
embedding-disabled handling were **not** verified.

## Name clearance

**BLOCKING.** Preliminary search found live StudyForge education products:
`studyforge.net`, `studyforgelabs.com`, `studyforgeai.app`, `studyforgeai.com`,
`thestudyforge.co.uk`, and a Google Play app. No register search or legal
clearance was done. See `docs/NAME_CLEARANCE.md`.

## Pending gates

- Section F independent audit: not run (no git history, needs a separate agent).
- Section E Windows 10 + 11 run: not run.
- Section H process-kill and power-off drills: not run.
- Section I name clearance: blocking.
- Validator coverage (100%): open.
- Lesson/quiz prompts still use seconds, not cue indexes: open.
- Player `onError` and offline banner: code present, behaviour not observed.
- 80% caption-failure banner and chapter-only fallback: open.
- Browser preview can read metadata only; it cannot build a course.

## Follow-up: strict gate, cue-index prompt, player errors

The first pass left three items open. This follow-up closes the automatable part
of each and leaves the unobservable part marked.

### Strict validator gate

`electron/lib/build.js` now calls `validateLessons`
(`electron/lib/segment-validate.js`) on the AI architect output, after
`validateArchitect` resolves cue indexes to seconds. A pass saves the repaired
list; a failure records the error codes in the course status and falls back to
the deterministic local segmenter. AI lessons that fail the gate are never
saved.

### Cue-index prompt

`architectPrompt` now numbers the transcript lines as
`<cue>\t<seconds>\t<text>` and asks for `startCue`/`endCue` (inclusive).
`validateArchitect(obj, cues)` resolves the cue range to seconds and rejects an
out-of-range or reversed range. Legacy `startSeconds`/`endSeconds` still work
when no cue field is present.

### Player error and offline state

`components/views/LessonView.tsx` now:

- handles the IFrame API `onError` message and maps codes 2/5/100/101/150 to a
  plain message, replacing the player with an "Open on YouTube" action;
- listens to `online`/`offline` and shows an offline banner above the player.

The path was not triggered with a real embedding-disabled video, and the banner
was not viewed offline. It is code-complete and type-checked only.

### Check commands

```
node --test tests/ai-architect.test.js tests/segment-validate.test.js
ℹ tests 28
ℹ pass 28
ℹ fail 0

npm test
ℹ tests 107
ℹ pass 107
ℹ fail 0

npx tsc --noEmit
TSC_EXIT=0

npm run build:web
✓ Compiled successfully
✓ Generating static pages (4/4)
✓ Exporting (2/2)
BUILD_EXIT=0
```

## Preview-mode link resolution

The browser preview cannot fetch youtube.com (cross-origin), so `source.inspect`
returned "Preview mode cannot contact YouTube". `npm run dev` now starts a
loopback resolver (`scripts/preview-resolver.mjs`, port 3211) together with the
Next dev server. It reuses `electron/lib/youtube.js`, accepts only YouTube links,
and is not part of the packaged app. `lib/demo.ts` calls it and keeps the old
message when the resolver is absent.

Observed in the running preview on `http://127.0.0.1:3210/#/new` with
`https://www.youtube.com/watch?v=L5trDjqYSd4`:

```
Video · 6h 21m · 38 chapter hints
🔥(Part - 2) COMPLETE BASIC MATHS ONE SHOT ... | Viren Sir
Viren Sir Maths - Unlocked SSC · L5trDjqYSd4
```

A non-YouTube link returns `INVALID_URL: Only YouTube video and playlist links are supported.`
The preview still cannot create or save a course; the page now says so under the
Create button.

Checks after this change: `npm test` 107 pass, `npx tsc --noEmit` clean,
`npm run build:web` exit 0.

## Caption source change (player response)

Two Python projects were checked on 2026-12-12: `jdepoix/youtube-transcript-api`
and `vsmutok/ytscrape`. Both are Python, so neither is a runtime dependency of
this Electron app. The first one's method was ported into
`electron/lib/transcripts.js`:

1. GET the watch page and read `INNERTUBE_API_KEY`.
2. POST `youtubei/v1/player` and read `captionTracks`.
3. GET the chosen track `baseUrl` with `&fmt=json3`; skip `exp=xpe` URLs.
4. Keep the two plain timedtext URLs as fallback.

Why: the plain timedtext URLs return HTTP 200 with a 0-byte body on this
machine. Their caption URLs (from the player response) do not.

Evidence, same videos, before and after:

```
before  XzjSx7u9mGw  0 bytes / unavailable
        L5trDjqYSd4 0 bytes / unavailable
        dQw4w9WgXcQ 0 bytes / unavailable
after   XzjSx7u9mGw  3,268 cues
after   L5trDjqYSd4 10,223 cues
after   dQw4w9WgXcQ 61 cues
```

Independent check with `jdepoix/youtube-transcript-api` 1.2.4 in a temporary
Python venv returned the same snippets for all three videos (3,268 / 10,223 /
61), so the method is right and the result is not specific to this code.

End-to-end build, no AI, real captions:

```
XzjSx7u9mGw  META duration 11,406 s, 14 chapters
             TRANSCRIPT timedtext cues=3268
             COURSE ready, 15 lessons, 8 days
             CHECKS startsAtZero, endsAtDuration, monotonic, no overlap: true
L5trDjqYSd4  META duration 22,867 s, 38 chapters
             TRANSCRIPT timedtext cues=10223
             COURSE ready, 33 lessons, 17 days
             CHECKS startsAtZero, endsAtDuration, monotonic, no overlap: true
```

Checks after the change: `npm test` 110 pass, `npm run test:chaos` 10 pass,
`npx tsc --noEmit` clean.

`vsmutok/ytscrape` was not integrated. It is Python, and its extra features
(search, comments, channels) are outside this app. Its transcript call uses the
same player endpoint that is now implemented here.

### Still open

- 100% validator coverage (measured 97.45% lines, 83.85% branches).
- A recorded player `onError` run and an offline banner run.
- The 80% caption-failure banner and the chapter-only fallback.
- Sections E, F, H and the Section I name conflict from the first pass.
