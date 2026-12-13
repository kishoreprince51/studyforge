# AI prompt modules

The package asked for five TypeScript modules under `main/ai/prompts/`. The app's
main process is CommonJS JavaScript, so the live prompts stay in
`electron/lib/ai.js`; splitting them into TS modules would create code the main
process cannot import without a build step. This note is the design record for
the five prompts, with exact code references.

Shared rule (`JSON_RULES`, `ai.js:284`): one JSON object, no fences, no
commentary, every field required.

## 1. Architect — `architectPrompt` (`ai.js:286`)

- **System:** split one long video into lessons; lessons are time ranges; cover
  the whole video; 8–18 min target, 3–30 min bounds, 10–24 lessons, max 60;
  boundaries on a transcript line; titles name the skill; summaries start with a
  verb; group into 2–6 modules.
- **User:** title, duration, chapter hints, transcript lines as `<seconds>\t<text>`.
- **Schema:** `{"modules":[{"title":string,"lessons":[{"title":string,"summary":string,"startSeconds":number,"endSeconds":number}]}]}`
- **Validator:** `validateArchitect` — non-empty modules, title, 3+ word summary,
  finite `start < end`.
- **Rationale:** the observed product stores each lesson as `videoId +
  startSeconds + endSeconds` (REVERSE_ENGINEERING_REPORT §4). The model never
  invents a separate file; it slices one source. Boundaries are copied from the
  supplied cue seconds, then `validateAndRepair` clamps/snaps/splits them.

**Divergence:** the package says the model must reference a cue index, not clock
time. This prompt still asks for seconds because the storage and repair pipeline
uses seconds. The values are copied from supplied cue lines, not guessed. A
cue-index refactor is an open item in `DEVIATIONS.md`.

## 2. Notes — `lessonPrompt` (`ai.js:321`)

- **System:** write only from the slice; no invented APIs/numbers; article with
  `##` sections; 5–8 revision bullets; 3–8 concepts with a timestamp inside the
  lesson; 2–5 takeaways; 0–3 examples/formulas; 2–4 FAQ pairs. If there is no
  transcript slice, add `NOT TRANSCRIPT-DERIVED — description only. Do not claim
  the speaker said anything.`
- **User:** course, lesson, objective, time range, transcript slice.
- **Schema:** `{"notesMd":string,"revisionMd":string,"concepts":[{"tag":string,"timestampSeconds":number}],"takeaways":[string],"examples":[string],"formulas":[string],"faq":[{"q":string,"a":string}]}`
- **Validator:** `validateLessonNotes` — notes ≥ 40 chars, one concept, arrays,
  FAQ shape.
- **Rationale:** the observed lesson screen has Video/Article tabs, notes pinned
  to moments, and a per-lesson quiz (FEATURE_INVENTORY §B1). The article is the
  generated notes; concepts feed the timestamps.

## 3. Quiz — `quizPrompt` (`ai.js:347`)

- **System:** 3–5 questions from the slice; mix mcq/tf/short, multi only when
  needed; explanation cites the timestamp; `conceptTag` matches a supplied tag;
  correct is an index/array/boolean/text depending on type.
- **User:** lesson, range, concepts, transcript slice.
- **Schema:** `{"questions":[{"type":"mcq"|"tf"|"multi"|"short","prompt":string,"options":string[],"correct":number|number[]|boolean|string[],"explanation":string,"conceptTag":string,"timestampSeconds":number}]}`
- **Validator:** `validateQuiz` — type in set, prompt/explanation length,
  numeric timestamp, concept tag, option/index bounds, TF normalisation.
- **Rationale:** the reference quiz jumps the player to the moment that explains
  a wrong answer (REVERSE_ENGINEERING_REPORT §7); the timestamp is the replay
  target.

**Divergence:** same clock-time issue as the architect. The validator checks the
timestamp is a number, not that it lies inside the lesson; clamping happens when
the quiz is stored/used.

## 4. Placement — `placementPrompt` (`ai.js:372`)

- **System:** 8–12 questions across the supplied concepts; answerable without
  watching; explanation states the fact; quiz schema.
- **User:** course title, concepts, sample material.
- **Schema:** same as quiz.
- **Validator:** `validateQuiz`.
- **Rationale:** the observed placement test is "2 minutes" and reports
  known/to-learn per topic (FEATURE_INVENTORY §B1, REVERSE_ENGINEERING_REPORT
  §7). Per-concept questions allow the skip calculation.

## 5. Revise — `revisePrompt` (`ai.js:391`)

- **System:** answer only from supplied notes; say when the notes do not contain
  the answer; cite lesson titles.
- **User:** course, notes (max 80k), question.
- **Schema:** `{"answerMd":string,"citedLessonTitles":string[]}`
- **Validator:** the caller's shape check (answer string, citations array).
- **Rationale:** this is a local revision assistant, not a chat surface. The
  observed product has no public revision endpoint; the schema is independent.

## Timestamp rule

No prompt asks for a timestamp the model cannot see. The architect and quiz
prompts supply cue seconds in the input and ask the model to copy them. The
stricter cue-index form is **not implemented** and is recorded as an open gate.
