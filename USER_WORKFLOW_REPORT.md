# USER_WORKFLOW_REPORT.md

Every workflow below is reconstructed from observed routes, the observed RSC data model, the product's own copy, and homepage feature demonstrations that act as explicit UI specifications.

Each step is tagged **[V]** verified · **[D]** documented copy · **[I]** inferred · **[U]** unobservable.

---

## W0. Orientation — the marketing entry

1. **Land at `/`** [V]. Server-rendered hero: "Turn any YouTube video into a course you actually finish." Sub: "Paste a link. Get lessons, quizzes and a plan that fits your day." Two CTAs: **Start learning**, **Paste a link**. A theme toggle sits in the header.
2. **Social proof band** [V]: 7,100+ learners, 420 courses built (413 free), 1,600+ hours of YouTube, 8,800+ lessons, 41,000+ quiz questions, 245 channels — "Counted live from CourseIt, updated every hour."
3. **Feature demos as spec** [V]: six product cards, each a real mini-interaction:
   * placement (`6h 02m → 2h 40m`, Known/To learn chips),
   * lesson format tabs (`Video` / `Article`),
   * quiz replay (`Replay 3:12 that explains it`),
   * paste → course (playlist, 30 h cap, notes+quiz per lesson, day plan, placement),
   * pace (30/60/90/120 buttons, `4h course · 3 days`),
   * roadmaps (numbered stages, share, enroll),
   * notes pinned to moments (`0:42`, `2:08`, `5:01`).
4. **Popular courses** [V]: six cards, each `duration · title · channel · added by <user> · N learning`.
5. **How it works** [V]: three steps — *Paste a video or playlist* → *Learn at your pace* → *Prove it, keep it*.
6. **Exit paths**: `/library`, `/guides`, `/pricing`, `/about`, `/login`.

**Design note:** the marketing page doubles as the spec for the app. A local build should reuse that same information architecture on its own welcome screen (see UI_UX_ANALYSIS §9).

---

## W1. Authentication (web) → replaced by local profile

1. Any gated route 307s to `/login?callbackUrl=<absolute target>` [V].
2. Login screen [V]: eyebrow "No distraction between your studies", heading "Pick up where you left off.", sub "Your streak, your plan and your notes are waiting.", then **Continue with Google / GitHub / X**, and a consent line linking Terms + Privacy.
3. On success the app returns to `callbackUrl` [I].
4. **Local equivalent:** there is no auth step. The app opens directly to the dashboard; a display name (optional, for exports) lives in Settings. This removes a step without removing any capability.

---

## W2. Build a course (the core workflow)

**Observed skeleton**

```
/new  (gated)  ── paste link ──►  validate ──►  [course exists?] ──yes──► open course
                                                     │no
                                                     ▼
                                            [length within cap?] ──no──► refuse before work
                                                     │yes
                                                     ▼
                                     create course (building) ──► lesson 1 ready ──► open learner
                                                     │
                                       … remaining lessons generated …
                                                     ▼
                                     build complete ──► plan + placement available
```

**Step by step**

1. **Paste** [V/D]: a single text input accepting a video or playlist URL. Helper text mirrors the demo string `youtube.com/watch?v=…&list=…`.
2. **Validate client-side** [I]: parse to `{kind: video|playlist, id}`. Invalid input is rejected inline with the specific reason (not a generic toast).
3. **Server accepts** [I]: create job; the course is visible immediately in `building` state.
4. **Progressive availability** [D]: "Lesson 1 is ready to watch while the rest is written."
5. **Watch it** [I]: during the build, the learner can open lesson 1; the rest show a generating placeholder.
6. **Failure & retry** [D]: "Retry picks up where it stopped and keeps every lesson already written."
7. **Completion** [V]: course page now shows `N lessons`, total duration, the plan (`2 days at 90 min a day`), day tabs, and the placement CTA.

**Error states to design explicitly (the web product's copy for these is [U])**

| Failure | Where it must surface | Message posture |
| --- | --- | --- |
| Invalid URL | inline under input | name the accepted forms |
| Video private/deleted/age-restricted | course banner | "This video can't be read. Paste a transcript or try another video." |
| No captions available | transcript panel | offer import/paste; explain description-only mode |
| Playlist item unavailable | per-item row | skip and continue, list what was skipped |
| AI provider unreachable | build banner | keep partial course, offer Retry; link Settings |
| AI returned invalid JSON | job step | automatic one-shot repair, then per-lesson failure with Retry |
| Source too long | pre-flight | show hours vs limit, allow raising the local limit |
| Disk/db error | global toast + log | actionable path to Settings → Data |

---

## W3. Placement test

1. **Entry** [V]: course page banner — "Already know some of this? A 2-minute test skips the lessons you know." → button **Take the placement test** → `/build/<slug>/test`.
2. **Questioning** [I]: quiz-style questions sampled across concepts, with a visible progress/count; roughly 2 minutes of effort.
3. **Result** [V]: a per-topic list with `Known` / `To learn` chips, and a recomputed total (`6h 02m → 2h 40m`).
4. **Effect** [V]: known lessons become `skipped`; the plan and day count shrink; the course remains complete in the outline view.
5. **Recommendation** [I]: "start at lesson X" — the first lesson of the earliest not-known concept.
6. **Retake** [I]: always available; previous result kept in history.

**Local design:** the result screen must state what changed ("6 lessons skipped, plan shortened from 4 days to 2") and offer **Restore skipped lessons** — the web product's reversibility is [U], so being explicit is the safer behaviour.

---

## W4. Daily learning loop (primary long-term workflow)

1. **Open app** → dashboard [I]: today's plan, streak, in-progress courses, minutes remaining today.
2. **Start today's lesson** [I]: from the dashboard or the course's current day tab.
3. **In the lesson** [V spec]:
   * video plays the lesson segment in YouTube's player;
   * the **Article** tab shows the generated notes for the same segment;
   * a note composer records the current timestamp (`0:42`);
   * finishing the segment marks `watched`.
4. **Quiz** [V]: every lesson ends with a quiz. Wrong answer → explanation + **Replay 3:12** that seeks the player; correct → next question. `quizDone` on completion.
5. **Next lesson** [I]: continue within the day; when the day is exhausted, "you're done for today" with tomorrow's preview.
6. **Streak** [V copy]: increments on a day with a completed lesson or quiz.
7. **Return** [V]: "Pick up where you left off" — resume at the last unfinished lesson and its `watchedSeconds`.

---

## W5. Revision and weak topics

1. **Weak-topic detection** [I]: per-concept accuracy from `question_history` aggregates the lowest-scoring concepts.
2. **Revision assistant** [I]: scoped Q&A over the course's own notes/transcripts, with answers citing lesson titles.
3. **Revision notes** [I]: a short per-lesson recap and a course-level "one page" summary, exportable.

---

## W6. Roadmap (multi-course path)

1. **Create** [V, I]: pick ordered courses as numbered stages.
2. **View** [V]: numbered list with per-stage state, total duration, and progress.
3. **Share** [V]: a share action exists on the web product (hosted enrolment). **Locally:** export a roadmap file/link that another *local* install can import — no hosted enrolment, no other users' progress.
4. **Progress** [I]: stage advances when its course completes.

---

## W7. Settings and data hygiene

| Action | Web | Local build |
| --- | --- | --- |
| Theme | header toggle (light/dark/system) [V] | same |
| Minutes/day default | implied 90 [V] | Settings + inline control on course page |
| AI provider | none exposed (fixed Nemotron) | **required**: provider, base URL, model, key, "Test connection" |
| Export notes | [U] | MD / PDF / DOCX |
| Backup / restore | [U] | zip snapshot with integrity check |
| Delete course | "Course options" menu [V] | same menu, typed confirmation |
| Billing | Settings → Manage billing [D] | **absent by design** |

---

## W8. Cross-cutting states checklist (must exist in the local UI)

For **every** screen: loading (skeleton, not spinner-only), empty (explains the next action), error (what failed + what to do), partial (build in progress), success (transient toast via sonner), and **offline** (local data still usable; network actions degrade with a clear notice).

Concrete empty states to write:

* No courses yet → "Paste a YouTube link to build your first course." + input.
* Course with no transcript yet → "No captions found. Import a transcript file, or paste one." with both affordances.
* Lesson notes missing (generation failed) → "Notes for this lesson weren't generated." + Retry.
* Quiz not generated → "No quiz yet for this lesson." + Generate.
* No placement taken → the CTA banner.
* No plan yet → "Set your daily minutes to build a plan."
* Search with no matches → "Nothing matched "…" in this course."

---

## W9. Journey map (end to end)

```
first run ─► welcome (paste a link) ─► validate ─► build (progressive) ─► course page
                                                     │
                            ┌────────────────────────┘
                            ▼
                  placement test ─► plan shortened ─► dashboard (today)
                                                     │
                            ┌────────────────────────┘
                            ▼
              lesson ─► video/article toggle ─► notes ─► quiz ─► replay moment ─► done
                                                     │
                                                     ▼
                                        streak + progress + weak topics
                                                     │
                                                     ▼
                                     next course / roadmap / revision
```

Every arrow in this map corresponds to an implemented screen and a persisted state change; nothing in the path requires an account, a payment, or a network call beyond the public YouTube player and (optionally) an AI model.
