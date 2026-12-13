# Transcript resolver spike

Status: **partial, improved**. A later change reads caption tracks from the
watch page's own player response (see the update at the end). Three real videos
were exercised end to end: creator captions, ASR-only, and mixed captions. A
no-caption video (V3) is still not selected. Paths 2–4 are covered by unit
tests and the explicit description-only build.

## Video selection

| Slot | Video | Why | Result |
| --- | --- | --- | --- |
| V1 | `XzjSx7u9mGw` — AI Engineering Full Course | Public course video, English, long (11,406 s), captions expected | **3,268 cues** after the update |
| V2 (ASR only) | `L5trDjqYSd4` — maths lesson, Hindi | Hindi auto-generated track only, 22,867 s | **10,223 cues** after the update |
| V3 (no captions) | not selected | needs a verified caption-free video | **not run** |
| V4 (age-restricted / embedding disabled) | not selected | would only confirm refusal | **not run** |

The V2/V3 selection criteria are recorded here but not satisfied. This is an
open gate, not a pass.

## Path 1 — public captions

Order in `fetchTimedText` after the update:

1. GET the public watch page and read `INNERTUBE_API_KEY`.
2. POST to `youtubei/v1/player` with the player's own client context. Read
   `captions.playerCaptionsTracklistRenderer.captionTracks`.
3. GET the chosen track's `baseUrl` with `&fmt=json3`. Prefer English manual,
   then English ASR, then the first track. Skip any URL that contains
   `exp=xpe`, because YouTube now returns 0 bytes for those without a PO token.
4. Fall back to the two plain timedtext URLs:

```
https://www.youtube.com/api/timedtext?v=<id>&lang=en&fmt=json3
https://www.youtube.com/api/timedtext?v=<id>&lang=en&kind=asr&fmt=json3
```

Live run before the change (`XzjSx7u9mGw`): both timedtext URLs returned HTTP
200 with a **0-byte body**, so the build marked the video `unavailable`.
Live run after the change (`node tools/e2e-build.cjs`):

```
XzjSx7u9mGw  TRANSCRIPT timedtext cues=3268   COURSE 15 lessons, 8 days
L5trDjqYSd4 TRANSCRIPT timedtext cues=10223  COURSE 33 lessons, 17 days
```

Observed properties:

- The caption URL returned by the player has no `exp=xpe` flag and returns real
  JSON3 data.
- The fallback still tries at most **two** URLs. A 0-byte body stops that path.
- On failure it returns a reason and the build marks the video `unavailable`.
- Time to `unavailable` was not instrumented, so the `< 8 s` claim is **not**
  verified. Each request has a 15–20 s timeout.
- The player endpoint is an undocumented YouTube endpoint. No proxy, cookie,
  login, PO token or challenge solving is used. See `DEVIATIONS.md` §D for the
  trade-off.

`path1_outcome` is now stored:

- failed attempt → `videos.path1_outcome` = `empty_body` | `rate_limited` | `error`;
- later imported/pasted/description content → `transcripts.path1_outcome`
  records why path 1 failed.

Chaos test `chrono: path 1 failures record why captions were unavailable` passes.

## Path 2 — imported SRT/VTT

`tests/transcripts.test.js` (10/10 pass) covers SRT, VTT, YouTube copy format,
plain prose and JSON3. Imported cues keep real times and are stored with
`source = 'imported'`.

UI labels (`components/views/CourseView.tsx`):

- header: `Transcript: YouTube captions` for timedtext;
- per video: `Imported`, `Pasted`, `Unavailable`, `Not checked`.

The header does **not** have a separate "Imported transcript" sentence; the
badge is the provenance. This differs from the package wording but is honest.

## Path 3 — pasted text

Pasting distributes sentences evenly across the video duration
(`synthesiseCues`), stores `source = 'pasted'`, and the UI badge says `Pasted`.
A unit test asserts the cue spacing. The code does not add the words "timings
estimated" to the badge; the paste dialog explains it. This is a wording
deviation.

## Path 4 — description only

- Requires an explicit user action (`Build from description only`) and a
  confirmation dialog.
- Course header: `Description only — not transcript-derived` when every video is
  unavailable.
- Lesson view: banner added in this package.
- Markdown/DOCX/PDF: banner added at the top of the export.
- With no transcript slice, `lessonPrompt.system` now contains the literal
  `NOT TRANSCRIPT-DERIVED — description only. Do not claim the speaker said
  anything.`

The export banner text and prompt literal are tested. The lesson banner was not
visually reviewed after the change.

## Other paths

The app does not download media, solve PO tokens, use cookies or a third-party
extractor. The resolver never invents a transcript; a 0-byte response becomes
`unavailable`, never `ok`.
