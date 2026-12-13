# Course dashboard improvements — implementation plan

Date: 2026-12-13. Skills used: brainstorming, gravitas, systematic-debugging,
writing-plans, frontend-design, nodejs-backend-patterns, executing-plans,
test-driven-development, agent-browser, webapp-testing,
verification-before-completion, security-review, requesting-code-review.

## Root causes (confirmed by inspection)

1. **Player** (`components/views/LessonView.tsx`): iframe opened with
   `start`/`end` embed params. YouTube `end` only stops at a player-ready
   checkpoint and the native timeline stays full-length, so playback runs past
   the lesson and users can seek anywhere. No app-side end monitoring, no
   clamping, clock shows `currentTime / endSeconds` (full-video scale), and
   `seek()` posts only to `https://www.youtube.com` — through the nocookie
   wrapper it may not reach the player.
2. **Course name** (`electron/lib/build.js`, `repo.createCourse`): title is the
   YouTube video/playlist title verbatim. No semantic naming step exists.
3. **Delete** (`CourseView.tsx`): exists only on the course page. No dashboard
   action. `repo.deleteCourse` is a bare DELETE (FK cascades do the work, but
   no transaction, no existence check, no running-build guard). Cancel button
   reads "Keep it".

## Design choices

- **Feature A**: pure TS helper `lib/chapter.ts` (clamp, progress, validity,
  next-state after a time sample) unit-tested with compiled output via
  `node --test` (tsc-emit trick already used? No — safer: plain JS in
  `electron/lib/chapter.js`? Renderer is TS. Decision: put pure logic in
  `lib/chapter.ts` and test it by compiling that one file in the test setup
  with `typescript` API? Overkill. Simplest reliable: `lib/chapter.ts` +
  tests import the compiled output from a temp dir via `npx tsc` in a pretest
  step is fragile. Instead mirror the repo's existing pattern: pure logic in
  CommonJS `electron/lib/chapter.js`, and LessonView imports it via
  `@/electron/lib/chapter`? TS config includes `**/*.ts(x)` only; a `.js`
  import from TSX works with allowJs. Tests require it directly. This matches
  `quiz-dedup.js` style. Player enforcement: on each `infoDelivery`, if
  `t >= endSeconds` → post `pauseVideo`; app-controlled progress bar (range
  input) clamped to chapter; native timeline is NOT restricted — copy must say
  so honestly. iframe stays keyed by src only when lesson/video changes;
  chapter switch = new lesson route → component remounts with new src (correct
  start). Rapid-switch guard: generation counter ref.
- **Feature B**: `ai.courseNamingPrompt` + `ai.validateCourseNaming` in
  `ai.js` (structured output, one repair call via existing `completeJson`).
  Called once per build after segmentation, only when AI is configured and
  the course title is not manually edited. New migration v6 adds
  `courses.source_title`, `courses.main_subject`, `courses.course_category`,
  `courses.difficulty`, `courses.learning_outcome`, `courses.title_manual`.
  Manual rename sets `title_manual = 1` and is never overwritten. Original
  YouTube title preserved in `source_title` (set at create/inspect time).
  Failure falls back to the existing title with an honest build note; never
  blocks the build. Prompt seeded with video title, description, chapter
  titles, lesson titles/concepts, sampled transcript — explicitly told the
  title may be misleading (Hinglish/Hindi supported).
- **Feature C**: `repo.deleteCourse` becomes transactional: verify exists
  (else throw `DB_ERROR` "Course not found"), cancel active build in IPC
  layer, DELETE course (FK cascades remove lessons/notes/quizzes/progress/
  plans), then explicitly delete now-orphaned `videos`/`transcripts` rows not
  referenced by any remaining lesson. Duplicate call → "not found" error, no
  crash. Dashboard card gets a delete button opening a confirmation modal
  (Cancel left, "Delete Course" right, course name + lesson count shown);
  after success the local list state updates immediately (App owns the list;
  DashboardView receives an `onRemoved` callback) and stats reload. Cancel
  path performs no API call.

## Tasks

1. Tests first (RED): `tests/chapter.test.js`, `tests/course-naming.test.js`,
   `tests/course-delete.test.js`.
2. `electron/lib/chapter.js` pure helpers + LessonView wiring (progress bar,
   pause-at-end, clamped seek, elapsed/duration, completed overlay + next).
3. Migration v6 + repo fields + `updateCourse` manual-title flag + rename UI
   in CourseView (inline editable title, Save button).
4. `ai.js` naming prompt/validator + build.js hook (once, after lessons saved,
   before notes; skip when manual or AI off; honest note on failure).
5. `repo.deleteCourse` transaction + orphan video cleanup + IPC errors +
   dashboard delete action/modal + immediate list update.
6. CourseView: show subject/category/difficulty/outcome badges when present;
   original YouTube title shown small under the course title.
7. Verify: `node --test tests/`, `npx tsc --noEmit`, `npm run build:web`,
   installer rebuild, reinstall, agent-browser journeys 1–7 with screenshots,
   security + code review pass, final report.

## Acceptance criteria

- Chapter end pauses playback; progress bar reflects chapter elapsed/duration;
  out-of-chapter seeks clamp to bounds; switching chapters resets state.
- Misleading-title video gets a subject-based AI name; manual rename survives
  a rebuild; original YouTube title still stored.
- Delete requires confirmation; Cancel changes nothing; Confirm removes the
  course from the dashboard immediately; shared videos survive.
- Full test suite + typecheck pass; journeys 1–7 evidenced or honestly marked.
