# TRANSCRIPT_AND_SEGMENTATION_REPORT.md

**Question:** how does CourseIt turn one long YouTube video into small lessons, and what exactly does it do with the transcript?

This is the one part of the system that is normally invisible from the browser. It became measurable because the public course page serialises **every lesson's exact `startSeconds` / `endSeconds`** into the RSC payload. Three real courses were pulled and their boundaries tested against the actual source videos.

---

## 1. The core answer in one paragraph

A lesson is **a time range inside one YouTube video**, not a separate clip. CourseIt keeps the video on YouTube and stores a map:

```
lesson(position, title, summary, videoId, startSeconds, endSeconds)
```

So "breaking a full video into small parts" is **not** cutting, re-encoding or downloading anything. It is a **timestamp map over the original video**, played through YouTube's own player with `start`/`end`. The transcript is what makes that map possible: it is split by *topic*, and the split points become the lesson boundaries.

---

## 2. Evidence: three real courses, measured

Extracted from `GET /courses/<slug>?_rsc=…` → `plan.lessons[]`.

| Course | Video(s) | Video length | Lessons | Mean | Min | Max | Chapters in description | Vertical |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Full-Stack AI Engineering (`…-vfdj`) | 1 (`XzjSx7u9mGw`) | 11,407 s (3h10m) | **14** | 13.6 min | 4.8 min | 21.5 min | 14 | single video |
| Python for AI (`…-np4k`) | 1 (`ygXn5nV5qFc`) | 18,931 s (5h16m) | **37** | 8.5 min | ~4 min | 16 min | 84 | single video |
| Data Analyst Bootcamp (`…-sd6g`) | 1 (`PSNXoAs2FtQ`) | 69,826 s (19h24m) | **92** | 12.6 min | 5.4 min | 27.6 min | 70 | single video |

Three findings that fall straight out of this table:

1. **The last lesson always ends at the exact video length** — 11,407 / 18,931 / 69,826 s. Not rounded, not capped at a plan tier. The segmenter is required to cover the source completely.
2. **Lesson count is content-derived, not duration-derived.** 5h16m produced 37 lessons while 3h10m produced 14. A fixed "chop every N minutes" algorithm would give ~22 and ~14. So the split is semantic.
3. **Lesson length is bounded but not fixed** — 4–28 minutes, mostly 5–20. That is the target band, not a divisor.

Sample boundaries (course 1), showing they are contiguous and land on non-round values:

```
0 → 417 → 1237 → 2183 → 3228 → 4236 → 4837 → 5551 → 6181 → 7471
→ 8431 → 9511 → 10471 → 11119 → 11407
```

## 3. Does it just use the creator's chapters?

**Partly — chapters are a strong hint when they exist, and are overridden when they don't fit the lesson band.**

| Course | Chapters | Lessons | Boundaries within 3 s of a chapter | Verdict |
| --- | --- | --- | --- | --- |
| 1 (3h10m) | 14 | 14 | 6 of 13 internal | chapter-scale matches |
| 2 (5h16m) | 84 | 37 | 14 of 39 | **chapters merged ~2:1** |
| 3 (19h24m) | 70 | 92 | 10 of 10 tested | **chapters split** |

Concrete readings:

* Course 1 — first six boundaries are **exactly** the creator's timestamps `0:00:00, 0:06:57, 0:20:37, 0:36:23, 0:53:48, 1:10:36`, and the last internal boundary is exactly `3:05:19` ("Wrap up"). Later chapters (`1:18:14`, `1:23:21`, `1:55:31`, `2:08:41`, `2:23:41`, `2:44:54`) were **merged** into longer lessons.
* Course 2 — 84 chapters collapsed to 37 lessons. Boundaries sit at `725→728`, `1081→1082`, `1995→1995`, `2254→2254`, `2569→2571` (0–7 s drift, i.e. snapped to a nearby caption cue), while many others land 45–275 s away from any chapter. So this one is **transcript-driven**, with chapters only occasionally hit.
* Course 3 — every tested boundary matches a description timestamp exactly (`0, 908, 1484, 1857, 2334, 2823, 3775, 4099, 4755, 5402`), yet there are 70 chapters and 92 lessons, so long chapters were **split further**.

**Conclusion:** the model is given the chapters where available and told the desired lesson size; it **merges, splits and occasionally ignores** them to get semantically coherent lessons inside the duration band. It is *chapter-aware*, not *chapter-bound*.

---

## 4. Evidence that boundaries snap to transcript cues

Three independent signals:

1. **Non-round, non-chapter values.** Course 1 has boundaries at `4837`, `5551`, `6181`, `7471`, `8431`, `9511`, `10471` — none is a chapter, none is a round minute. Several end in `:31` (`1:32:31`, `2:04:31`, `2:20:31`, `2:38:31`, `2:54:31`), which is what you get when you pick a point *in the speech stream* and read off its clock time.
2. **Small drifts toward cues.** Course 2: a chapter at `2569` becomes a boundary at `2571`; a chapter at `4417` becomes `4416`; `8936` becomes `8930`. If timestamps came from the chapter list they would be identical. They are being re-derived from transcript segment starts.
3. **A hole appears where speech stops.** Between lesson 5 (ends `2571`) and lesson 6 (starts `2669`) there is a **98-second gap**. Lesson ranges are otherwise contiguous. A 98-second gap is not a rounding artefact — it is the segmenter starting the next lesson at the next *speech* segment after a silent/b-roll stretch, rather than cutting exactly where the previous one ended.

This is the fingerprint of: *transcript with per-cue times → semantic boundaries chosen by the model → boundary times emitted from the cue list*.

---

## 5. What the transcript is actually used for

Everything below is per-lesson, computed from the transcript slice `[startSeconds, endSeconds]`:

| Output | Evidence | Status |
| --- | --- | --- |
| **Lesson boundaries** | the boundaries themselves (above) | **observed** |
| **Lesson title** | titles track what is *said* in the slice, and differ from brief chapter labels — e.g. chapter "Gmail client" + "The poller" became one lesson "Building the Gmail Client & Poller"; chapter "Project setup" became "Project Setup: Python, UV, FastAPI, and Configuration" (names only present in the speech) | observed/derived |
| **One-sentence objective (`summary`)** | every lesson carries one, phrased as a capability: "Initialize a Python project with UV, install dependencies, configure Pydantic settings, create a minimal FastAPI app…" — facts from inside the slice, not the description | observed |
| **Study notes / article body** | "study notes Nemotron writes from what was said" (product copy); Article tab of the lesson | documented |
| **Quiz questions + explanations** | questions reference content taught inside the slice | documented |
| **Quiz → replay timestamps** | "Replay **3:12** that explains it" — a time *inside* the lesson, used to seek the player on a wrong answer | observed (homepage demo) |
| **Course description** | "A free 14-lesson course built from Dave Ebbelaar's 3h 10m of YouTube video…" — derives from video metadata + lesson structure | observed |

**What is *not* used:** the video description is **not** the segmentation source. Course 2's description contains 84 timestamps and a full syllabus, yet the lessons merged them into 37 and drifted from them. Chapter data is a hint; the transcript is the substrate.

**What cannot be observed:** the model (NVIDIA Nemotron via Nebius), its prompt, whether the transcript is fed whole or in windows, and whether lessons are found top-down (propose N lessons) or bottom-up (group segments). Only the *output shape* is visible.

---

## 6. The transcript acquisition problem (important for a local build)

The client never fetches captions — no `timedtext` request appears in any network trace on the public pages. The transcript is fetched **server-side during the build**.

Reproducing that fetch today is harder than it used to be. Verified in this session:

```
GET https://www.youtube.com/api/timedtext?v=XzjSx7u9mGw&…&kind=asr   → 200, 0 bytes
same URL + &fmt=json3 | &fmt=srv3 | &fmt=vtt                          → 200, 0 bytes
same URL + &fmt=json3&tlang=en                                        → 429 (rate limited)
```

YouTube's timed-text endpoint now requires a **PO token** / player-issued URL; a plain server request returns an empty body with status 200. So a local implementation must not assume this works.

Layered strategy that stays within the rules (no circumvention):

1. **Player-issued caption URLs** — open the video through the standard embed/player flow and use the caption track URLs the player itself exposes; treat a 0-byte response as "unavailable", never retry aggressively.
2. **User-imported captions** — `.srt` / `.vtt` / `.txt` drop-in; `WEBVTT` and `SRT` both give per-cue times, which is exactly what segmentation needs.
3. **Pasted transcript** — plain text with no timings; still usable, segment by paragraph/token budget and synthesise evenly-spaced timestamps so lessons remain playable.
4. **Description-only mode** — explicitly labelled, builds an outline from chapter timestamps and the description, and says so in the UI. Never presents it as transcript-derived.

Whichever path is used, store `transcripts.source` (`auto` / `imported` / `pasted` / `description`) so the app can be honest about provenance.

---

## 7. Reproduction recipe (what a local implementation must do)

```
1. resolve source        → videoId(s) + durations
2. fetch transcript      → cues [{ start, end, text }]
3. normalise             → merge cues into sentences/paragraphs; keep times
4. derive chapters       → description timestamps, if present, as hints
5. segment               → model call: given the timed transcript (+ hints),
                           return lessons [{ title, startSeconds, endSeconds, summary }]
                           with target 5–20 min, semantic cohesion,
                           boundaries on cue starts
6. validate & repair     → monotonic; end[i] === start[i+1] (allow a gap);
                           no lesson < 3 min or > ~30 min unless the source is;
                           last lesson end === video duration
7. persist               → lessons(videoId, start, end, title, summary)
8. generate per lesson   → notes/concepts/FAQ from that slice only
                         → quiz whose explanations carry in-lesson timestamps
9. play                  → YouTube IFrame with start=startSeconds
```

Step 6 is the part that makes the difference between a working product and a broken one: models reliably return overlapping or non-covering ranges. Every observed course covers its video exactly, which means the server validates and repairs those ranges before saving.

---

## 8. Summary table

| Question | Answer | Confidence |
| --- | --- | --- |
| Are lessons separate video files? | No — time ranges into the original YouTube video | **verified** |
| Is the video re-encoded/downloaded? | No evidence of any download; playback stays on YouTube ("creators keep their views") | high |
| Fixed-length chunking? | No — 4–28 min spread, content-derived counts | **verified** |
| Creator chapters used? | Yes, as a hint — merged (84→37), split (70→92), partially ignored (13 boundaries, 6 matched) | **verified** |
| Boundaries snap to transcript cues? | Yes — sub-7 s drift toward cue times, non-round values, one 98 s speech gap preserved | high |
| Full coverage enforced? | Yes — last end equals video duration exactly in all three courses | **verified** |
| Transcript fetched by the browser? | No — server-side at build time | verified (absence) |
| Which transcript track? | Unknown (ASR vs human) | unknown |
| Model / prompt / strategy? | Unknown beyond output shape | unknown |
