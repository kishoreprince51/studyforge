# YouTube IFrame spike

Status: **partial**. A decision was made and the basic embed was observed. The
loopback (A) and `<webview>` (B) variants from the package were not built,
because the app already ships a third shape: a direct cross-origin `<iframe>` in
the renderer.

## Input

- Video: `XzjSx7u9mGw` ("AI Engineering Full Course - Build and Deploy a Real AI App")
- Public, non-age-restricted, metadata resolved earlier by `tools/e2e-build.cjs`.
- Embed URL was requested directly with curl on 2026-12-12:
  `EMBED_HTTP=200 SIZE=140485`.

## Chosen approach

**Direct cross-origin `<iframe>` to `https://www.youtube.com/embed/<id>`**, with
`start`, `end`, `rel=0`, `modestbranding=1`, `playsinline=1`, `enablejsapi=1`
and `origin=<app origin>`.

Rationale:

- It needs no extra local server, port or session partition.
- It works in the packaged `app://` renderer and in the browser preview.
- YouTube keeps the views; the app never touches media streams.
- The alternative loopback page adds a second origin and a listener that must be
  secured, for no playback benefit observed here.

This is closest to the package's Spike B (direct embed), not Spike A (loopback).

## Code path observed

- `components/views/LessonView.tsx` `playerSrc` (around line 57) builds the URL;
  the iframe is rendered around line 256.
- `components/views/LessonView.tsx` around line 115 sends `seekTo` with
  `postMessage(..., 'https://www.youtube.com')`.
- `electron/main.js` CSP allows YouTube frames (`frame-src`), so the embed is not
  blocked by the app's own policy.

## Evidence from the running renderer

Evaluated in the Local browser on `#/lesson/lsn_1`:

```json
{
  "api": false,
  "href": "http://127.0.0.1:3210/#/lesson/lsn_1",
  "iframes": 1,
  "origin": "http://127.0.0.1:3210",
  "src": "https://www.youtube.com/embed/XzjSx7u9mGw?start=0&end=417&rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=http%3A%2F%2F127.0.0.1%3A3210"
}
```

Console after load: only the React DevTools info message. No iframe error was
logged. `api:false` is expected in the browser preview, which has no preload
bridge.

## Four behaviours

| Behaviour | Result | Evidence |
| --- | --- | --- |
| Player loads | **Partially verified** | iframe element and embed URL exist; embed endpoint HTTP 200; the player's own rendering is cross-origin and was not inspected |
| `getCurrentTime()` | **Not verified** | no player API probe possible from the parent page; app time display starts at 0:00 and only changes through messages |
| `seekTo()` | **Code path only** | `postMessage` command exists; no player acknowledgement observed |
| `start` / `end` bound | **Verified in URL** | `start=0&end=417` matched the lesson range 0:00–6:57 |
| Playback rate persists across reopen | **Not verified** | rate is sent to progress storage, but reload behaviour was not exercised |

## Offline

The YouTube embed shows its own offline UI. The app now listens to the browser
`online`/`offline` events and shows a banner above the player while offline. The
banner was not viewed in a real offline session. The article, notes, quiz and
plan still work because they are local.

## Embedding disabled

The lesson view now handles the IFrame API `onError` message. Codes 2, 5, 100,
101 and 150 map to a plain message; the iframe is replaced by that message and an
"Open on YouTube" action that uses the allowlisted `app:openExternal` handler.
The handler type-checks and the production build passes, but no
embedding-disabled video was played here, so it is **not observed working**.

## Decision

Recorded in `DEVIATIONS.md` Section B: keep the direct iframe, do not add the
loopback page or `<webview>`, and treat player error/offline handling as pending.
The decision has not changed since this spike.
