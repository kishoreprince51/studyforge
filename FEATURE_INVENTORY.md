# FEATURE_INVENTORY.md

Complete inventory of observable CourseIt functionality. Each entry uses the required analysis template:

> **How it works · User input · Processing · Output · Error handling · Dependencies · Implementation requirements**

Status key:
**V** = verified in this investigation (observed in DOM/RSC/HTTP/CSS) · **D** = documented by the product's public copy · **I** = inferred · **U** = unknown (needs an account)

---

## A. YouTube input and source resolution

### A1. Accept an individual YouTube video URL — **D, V(route)**
* **How:** the builder (`/new`, gated) takes a pasted YouTube link and starts a build. The homepage's "Paste a link" CTA and the feature demo both point at this single input.
* **Input:** `https://www.youtube.com/watch?v=<11 chars>`, also `youtu.be/<id>`, `youtube.com/shorts/<id>`, `/embed/<id>`, `/live/<id>`, and links with `&list=` (start of a playlist → case A2).
* **Processing:** extract the 11-character video id; resolve the source; create/lookup a course keyed to it; queue a build.
* **Output:** a course record in `building` state; lesson 1 becomes `ready` first (documented progressive availability).
* **Errors:** invalid/foreign URL; private/deleted/age-restricted video; no captions; over-length for the tier (refused *before* work, documented).
* **Dependencies:** YouTube metadata source; transcript source; AI provider.
* **Local requirements:** a robust URL parser (unit-testable, no network), oEmbed metadata fetch with timeout+offline fallback, duplicate detection by `youtubeId`, and a build queue with per-lesson state. Slug = kebab(title) + 4 random chars (mirrors observed `…-vfdj`).

### A2. Accept a playlist URL — **D, V (up to 30 h)**
* **How:** a playlist link (e.g. the demo string `youtube.com/watch?v=7AMjmCTumuo&list=PL-osiE80TeTs…`) is treated as one multi-video course.
* **Input:** `playlist?list=<PL…>`, or a watch URL carrying `list=`.
* **Processing:** expand the playlist to ordered video entries, then build a lesson stream **across** videos; each lesson still carries `videoId` + `startSeconds`/`endSeconds`, so one course can span many videos.
* **Output:** a course whose lessons reference different `videoId`s; total duration = sum of source video durations.
* **Errors:** playlist contains deleted/unavailable items (skip + report), playlist too long (`> 30 h` documented cap), empty playlist.
* **Dependencies:** as A1 per item.
* **Local requirements:** playlist expansion (public page parse with a manual-paste fallback list of video ids), per-item failure isolation, progress reporting "3 of 24 videos", and a hard cap that is *configurable* locally instead of a payment gate.

### A3. Duplicate detection — **D**
* **How:** "If the course already exists, it opens instantly and uses nothing." Keyed on the source video/playlist.
* **Local requirement:** `videos.youtube_id` unique; `courses.source_id` indexed; re-pasting an existing source opens the existing course rather than rebuilding. Transcripts are cached per video id so a playlist course and a single-video course share them (the local analogue of "only the video's own captions are reused").

### A4. Transcript acquisition — **I / U** (the critical unknown)
* **How:** server-side during the build; the browser never requests transcript data.
* **Local requirement:** a layered strategy with explicit, honest failure:
  1. YouTube timed-text (`/api/timedtext`) where publicly available, with language fallback;
  2. user-imported `.srt` / `.vtt` / `.txt` (drag-drop or paste) — always available;
  3. manual paste of transcript text into a textarea;
  4. build from metadata + title + description only, marked **"notes from description only"** so generated content is never presented as transcript-derived when it is not.
* No circumvention: no cookies, no signature solving, no third-party extraction services.

### A5. Unavailable / private / deleted video handling — **D (partial), I**
* **Local requirement:** every job records a `transcript_status` (`ok` / `missing` / `imported` / `error`) and a human message; the course still builds with degraded content if the user supplies a transcript or accepts description-only mode; a failed lesson never blocks the rest of the playlist.

---

## B. Course generation

### B1. Course-level output — **V (public course page), D**
Produced per course: title, one-line description, teacher/channel, total duration, lesson count, difficulty framing, plan (`N days at M min a day`), category, and per-lesson objective summaries.

**Verified lesson shape** (from the RSC payload):
`position, title, summary, videoId, startSeconds, endSeconds, ready, thumbnail, day, skipped, watched, watchedSeconds, quizDone, done`.

**Verified copy shape** of `summary` — a single sentence stating what the learner can *do* after the lesson:
> "Initialize a Python project with UV, install dependencies, configure Pydantic settings, create a minimal FastAPI app with a health endpoint, and verify the server runs locally."

* **Implementation requirements:** a "course architect" AI task returning strictly validated JSON: modules → lessons with `startSeconds`/`endSeconds` monotonically increasing and within the source duration, a one-sentence objective per lesson, plus course-level objectives/prerequisites/difficulty. Timestamps must be validated against real transcript segment boundaries, not trusted blindly.

### B2. Modules — **V (adjacent), I**
* Course pages list lessons as one flat day-ordered sequence, and JSON-LD exposes `syllabusSections`. The local model keeps **modules** as a grouping layer (required by the brief) while the learning UI renders the day-ordered flat list by default, matching the observed plan-first presentation.

### B3. Progressive build — **D**
* "Lesson 1 is ready to watch while the rest is written."
* **Local requirement:** build jobs commit each lesson as soon as it validates; the UI polls/receives progress events; a partially built course is fully usable.

### B4. Retry / resume — **D**
* "Retry picks up where it stopped and keeps every lesson already written."
* **Local requirement:** idempotent per-lesson generation (`status: pending|ready|failed`), retry only failed/pending lessons, never regenerate `ready` ones unless asked.

### B5. Edit and regenerate a section — **I** (implied by "Course options" menu and standard product expectations)
* **Local requirement:** per-lesson "Regenerate notes / quiz", per-course "Regenerate outline", with the previous version kept in the undo path.

---

## C. Lesson experience

### C1. Lesson player + time slicing — **V**
* YouTube IFrame player loaded with the lesson's `videoId` and start time; the lesson ends at `endSeconds`.
* **Local requirement:** IFrame API with `start`/`end` bounds, autoplay-off default, and a "watch this segment" affordance.

### C2. Playback controls — **D (implied), I**
* Speed, mute, quality come from the YouTube player; CourseIt adds the segment frame around it.
* **Local requirement:** expose player speed (0.5–2×), and persist `playback_rate` per lesson.

### C3. Resume where you left off — **V** (`watchedSeconds`), **D** (login copy "Pick up where you left off")
* **Local requirement:** write `position_seconds` on a throttled timer; on open, if `position_seconds > 30` and not complete, offer resume; show a progress bar per lesson and per course.

### C4. Completion + progress — **V** (`watched`, `done`, `quizDone`)
* Three independent signals: watched to the end, quiz passed, manually marked done.
* **Local requirement:** `progress(status, position_seconds, playback_rate)`; course completion = all non-skipped lessons `done`.

### C5. Lesson sidebar / module navigation / prev-next — **I** (auth-gated UI)
* **Local requirement:** sidebar grouped by day (matching the observed plan-first model) with a module toggle, keyboard `[` `]` prev/next, and sticky "next lesson" CTA.

### C6. Notes pinned to a moment — **V** (homepage demo: `0:42`, `2:08`, `5:01`), **D**
* "Write while you watch. Each note keeps its time; click it and the video plays from there."
* **Local requirement:** note composer captures `player.getCurrentTime()`; clicking a note seeks the player; notes are searchable and exportable.

### C7. Bookmarks — **I** (extension of C6; included in the brief)
* **Local requirement:** bookmark = labelled timestamp; distinct from free-text notes but rendered in the same list.

### C8. Search within notes — **I**
* **Local requirement:** SQLite FTS5 (or `LIKE` with indexed tokens) over lesson notes + user notes, scoped to course.

---

## D. Study notes

### D1. Comprehensive notes per lesson — **D** ("study notes Nemotron writes from what was said"), **V** (Article tab of the lesson format control)
* A lesson can be read instead of watched ("Lesson format: Video | Article").
* **Local requirement:** Markdown notes rendered in a reading column, generated from the lesson's transcript slice, with headings, definitions, and examples.

### D2. Revision notes, bullets, definitions, formulas, examples, FAQ — **I** (derived from brief + product positioning)
* **Local requirement:** one structured AI call per lesson returning: `notesMd`, `revisionMd` (short), `concepts[]`, `takeaways[]`, `examples[]`, `formulas[]`, `faq[]` — all validated; anything empty is simply absent in the UI rather than showing an empty heading.

### D3. Timestamped notes from transcript data — **V** (quiz replay timestamps prove time alignment exists)
* **Local requirement:** every generated concept carries the transcript segment time so it can be clicked to seek; omit timestamps for imported plain text with no timings.

### D4. Export — **I** (not observed publicly; required by the brief)
* Markdown, PDF (Electron `printToPDF`), DOCX (OOXML zip). Export scope: single lesson, module, or whole course.

---

## E. Quizzes

### E1. One quiz per lesson — **V** (`quizDone` on every lesson), **D** ("Every lesson ends with a quiz")
### E2. Wrong answer → replay the moment — **V** (homepage demo: "Replay 3:12 that explains it"), **D**
* **Local requirement:** each question stores `explanation`, `concept_tag`, and `timestamp_seconds`; on an incorrect answer the UI shows the explanation plus a "Replay 3:12" button that seeks the player.
### E3. Question types — **I** (MCQ observed; others from brief)
* MCQ, true/false, multi-select, short answer. Short answers are graded by normalized token match plus an optional AI grader; the UI never claims certainty it does not have (shows "close, but…" with the model answer).
### E4. Scoring, retry, history, weak topics — **I**
* Score per attempt, attempts append-only, `question_history` per question, and per-concept accuracy aggregated to drive "weak topic" surfacing on the dashboard and the revision assistant.
### E5. Final assessment — **I**
* A synthesized quiz across all modules; same engine, `kind='final'`.

---

## F. Placement test

### F1. "2-minute test" — **V** (course page CTA to `/build/<slug>/test` which 307s to login), **D**
### F2. Known vs to-learn per topic — **V** (homepage demo list with `Known` / `To learn` chips)
### F3. Removes known lessons from the plan — **V** (`skipped` per lesson), **D** ("takes those lessons out of your plan")
### F4. Reduced total duration — **V** (6h 02m → 2h 40m in the demo), computed as the sum of non-skipped lesson durations
### F5. Retake — **I**
* **Local requirement:** `placement_tests` + `placement_results`; per-concept scores with a confidence threshold; `skipped` is reversible ("restore skipped lessons"); recommendation = first lesson in the earliest concept scored below threshold.

---

## G. Daily planner

### G1. Minutes-per-day setting — **V** (30/60/90/120 control on the homepage; "2 days at 90 min a day" on a real course)
### G2. Course splits into days — **V** (Day 1 / Day 2 tabs; "8 lessons · 1h 43m")
* The observed arithmetic: lessons are packed in order until the day's minute budget is reached; durations sum per day; `dayCount = ceil(totalMinutes / minutesPerDay)` in practice.
### G3. Skipped lessons drop out — **D, V** (`skipped`)
### G4. Today + streak — **V** ("Day 1 (today)", login copy "Your streak, your plan and your notes are waiting")
* **Local requirement:** deterministic packing function (pure, unit-tested); plan rows per day; streak computed from distinct completion dates; "today" derived from the local clock, not stored.
### G5. Pending lessons / revision reminders / stats — **I**
* **Local requirement:** dashboard shows today's remaining minutes, pending lessons, streak, weekly minutes studied (from `study_sessions`).

---

## H. Dashboard, library, roadmaps

### H1. Dashboard — **D** (gated `/dashboard`): streak, plan, notes, in-progress courses.
### H2. Community library — **V**: 413 courses, 15 topics with counts, each entry `title · channel · N lessons · duration`, grouped by topic, with per-topic pages (`/library/programming`, `/library/web`, `/library/ai-data`, `/library/cs`, `/library/cloud`, `/library/school`, `/library/entrance`, `/library/business`).
* **Local analogue (not a copy):** a **Course Library** screen listing *your* courses with the same metadata grammar and topic grouping. No sync to CourseIt's library (that would require their private data).
### H3. Roadmaps — **V** (homepage demo: numbered stages Python → Math for ML → Machine learning → Gen AI, "1,240 learners enrolled", Share, Enroll)
* **Local requirement:** `roadmaps` (title, stages → ordered course ids) with per-stage local progress; share = export a JSON/URL of *your* local roadmap, not a hosted enrolment.

---

## I. Settings and data

### I1. Settings → Manage billing — **D** (billing; excluded locally)
### I2. Theme toggle (light/dark/system) — **V** (header button, `next-themes` class strategy)
### I3. Local data management — **required by brief, no web analogue**
* Backup (zip of DB snapshot + media + transcripts), restore, export/import course JSON, integrity check, and a danger-zone purge.

---

## J. Explicit non-goals (must NOT be built)

| Excluded | Evidence it exists upstream |
| --- | --- |
| Subscription tiers / paywall | `/pricing` plan cards |
| Checkout & billing portal | `/api/billing/checkout`, `/api/billing/portal` |
| Hour metering & refunds of hours | `/pricing` FAQ |
| Tier-based visibility (Basic=public, Pro/Max=private) | `/pricing` FAQ |
| Community publishing / enrolment counts / share links to others | library + roadmap demo |
| Account requirement / OAuth / session | Auth.js providers |
| Admin & maintenance surfaces | `robots.txt` |
| PostHog telemetry | `/ingest/*` |

The local build keeps the *learning mechanics* and drops the *commerce and multi-user mechanics*. Nothing in section A–H depends on section J being present.

---

## K. Feature completion checklist (for the local implementation)

| # | Feature | Phase | Verified how |
| --- | --- | --- | --- |
| 1 | URL parsing (video/shorts/live/embed/youtu.be/playlist) | 1 | unit tests |
| 2 | oEmbed metadata + offline fallback | 1 | integration test w/ stub server |
| 3 | Playlist expansion + manual id list fallback | 1 | integration test |
| 4 | Transcript: timed-text → import → paste → description-only | 1 | all four paths exercised |
| 5 | Duplicate detection + transcript cache reuse | 1 | DB test |
| 6 | Build queue with per-item progress and resume | 2 | E2E: kill mid-build, resume |
| 7 | Course architect (modules/lessons/timestamps) | 2 | schema validation + real AI run |
| 8 | Lesson notes generator (6 artifacts) | 2 | real AI run + render check |
| 9 | Quiz generator (4 types, timestamps) | 2 | grading tests |
| 10 | Lesson player with segment bounds, speed, resume | 3 | manual + state test |
| 11 | Completion/progress/bookmarks/pinned notes | 3 | E2E |
| 12 | Search in notes | 3 | FTS test |
| 13 | Placement test + skip + reduced duration | 4 | scoring tests |
| 14 | Daily planner packing + streak | 4 | pure-function tests |
| 15 | Export MD/PDF/DOCX | 5 | byte-level assertions |
| 16 | Backup/restore + integrity check | 5 | round-trip test |
| 17 | Settings: AI provider switch | 2 | connection test + fallback |
| 18 | Installer + first-run + restart persistence | 6 | real launch |
