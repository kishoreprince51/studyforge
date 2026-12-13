# Contingency: YouTube timed-text failures

The public timed-text endpoint can return an empty body with HTTP 200. It did so
for the test video on 2026-12-12. This is the written response. It does not add
a workaround that circumvents YouTube.

## 1. Detection

**Implemented**

- Every failed caption attempt stores `path1_outcome`:
  `empty_body`, `rate_limited` or `error`.
- A later path (import, paste, explicit description-only) stores the same
  outcome on the transcript row, so the cause survives.
- The build blocks with `TRANSCRIPT_MISSING` when no transcript exists and the
  user has not explicitly allowed description-only.

**Not implemented**

- No local 24-hour rolling query, no 80% threshold, and no dismissible banner.
- No UI reads `path1_outcome` yet; it is for diagnostics and a future banner.

Planned rule: count outcomes in the last 24 hours locally (no network), and if
`empty_body / attempts > 0.80`, show:
"YouTube's caption endpoint appears to be unavailable right now. Import a
transcript to continue." The banner dismisses for 24 h.

## 2. Fallback order

Current code:

1. timedtext (default track, then ASR, at most two requests);
2. if missing, the build stops with `TRANSCRIPT_MISSING` and offers import or
   paste;
3. description-only builds only when the user explicitly confirms, and is
   labelled everywhere.

The package asks for automatic description-only fallback **only when the
description contains chapter timestamps**. That check is **not implemented**.
There is no silent description-only build: the user must ask for it. This is
stricter than the package, and it avoids producing a mislabelled course.

## 3. No workarounds

The app will **not**:

- send cookies or PO tokens;
- solve signatures, challenges or bot checks;
- call a third-party transcript or extraction service;
- use `youtube-transcript-api` or another package built on undocumented
  endpoints;
- proxy caption requests through a server;
- relabel description-only or pasted text as transcript-derived.

## 4. Escalation

If both captions and description chapters are unusable for more than 7 days, the
owner must choose:

(a) accept degraded study mode (article/notes without video timings);
(b) add a clearly labelled "bring your own transcript" onboarding flow;
(c) pause the project.

Record the choice in `DEVIATIONS.md` before changing the build behaviour.

## 5. Test status

- `tests/transcripts.test.js` mocks 0-byte/empty responses and asserts
  `fetchTimedText` returns `{ ok:false, reason:'empty' }`; it also asserts the
  two-URL limit indirectly.
- `tests/chaos/backup-and-db.test.js` asserts `path1_outcome` is persisted.
- The full "resolver falls through to the next path" test is **not** written,
  because fallback ordering lives in `build.js`, which needs a database, job and
  network mocks. This gate is open.
