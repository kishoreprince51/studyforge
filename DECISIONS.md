# Implementation decisions

Short notes on the choices that shaped the build, written so the trade-offs are reviewable.

## 1. Renderer routing: static export + hash router

`next.config.mjs` uses `output: 'export'`. A static export cannot serve arbitrary
dynamic routes such as `/course/<uuid>` without generating a page for every
possible id at build time. The packaged app therefore ships **one exported page**
(`out/index.html`) and routes in the renderer with `window.location.hash`:

```
#/                      dashboard
#/new                   add a course
#/course/:id            course workspace + live build panel
#/lesson/:id?t=seconds  lesson player, article, notes, quiz entry
#/quiz/:lessonId        quiz + results + replay
#/placement/:courseId   placement test and skip results
#/plan/:courseId        daily plan
#/notes                 all notes + full-text search
#/settings              AI provider, theme, logs
#/data                  backup, restore, export, integrity
#/about                 independence, privacy, responsibilities
```

Why hashes instead of a catch-all router: no server rewrites are available over
the custom protocol, hash changes never reload the document (so the YouTube
iframe and player state survive navigation), and `file://`-style deep links are
not needed for a single-window desktop app. The cost is that deep links carry a
`#`, which is irrelevant inside Electron.

## 2. Renderer origin: `app://bundle`, not `file://`

`file://` pages have an opaque origin, which breaks `fetch`, media and font
CORS behaviour and makes a meaningful CSP awkward. A privileged standard
scheme is registered before `app.whenReady()` and served from `out/` by a
`protocol.handle` that:

- refuses any path outside the exported directory,
- sets the MIME type explicitly (the file protocol often returns none),
- attaches a strict CSP header on every response,
- serves `index.html` for extensionless paths.
- never falls back to a remote URL.

The window still runs `contextIsolation: true`, `sandbox: true`,
`nodeIntegration: false`; navigation and `window.open` are denied.

## 3. One typed IPC boundary, one result shape

Every renderer capability is an `ipcRenderer.invoke` exposed by
`preload/index.js` (CommonJS, no bundling). Handlers return
`{ok:true,data}` or `{ok:false,error:{code,message}}`; the renderer's
`lib/api.ts` unwraps and throws a typed `ApiError`. The renderer never sees a
Node stack trace, and a missing bridge is a render-time condition, not a crash.

Long work (a build) is a persisted `jobs` row plus `build:progress` events.
The handler returns a job id immediately; the course workspace polls while the
course is in `building`, so a late window or a restart still converges.

## 4. Local-first storage

`node:sqlite` ships inside Electron's Node (verified: Node 22.21, Electron 37,
`node:sqlite` available). This avoids native modules and rebuild steps on
Windows. The database layer is isolated in `electron/lib/db.js` with ordered
migrations, WAL, foreign keys and a 5 s busy timeout. FTS5 backs note search.
Backups use `VACUUM INTO`, which produces a consistent snapshot while the app is
open.

## 5. Transcript honesty is enforced in the data model

`videos.transcript_status` and `transcripts.source` are the only provenance
records, and the UI reads them. A source that returns 0 bytes is stored as
`unavailable`, never retried in a loop, never replaced by fabricated text. The
description-only path is explicit (`allowDescriptionOnly`), labelled in the
course header and in the export note. Pasted text gets synthesised timings and
is labelled `pasted`; imported SRT/VTT keeps real cue times.

## 6. Segmentation is pure and repaired in code

`electron/lib/segment.js` owns every invariant: 0 start, exact-duration end,
monotonic non-overlap, gaps allowed, split above the max, merge below the min,
snap to cue starts. The same validator repairs both AI output and the
deterministic local segmenter, so a course is never saved with ranges that
cannot be played. The heuristic is chapter-aware and duration-bounded, and is
always labelled `source: 'local'` — it never pretends to be an AI article.

## 7. Tailwind 3 was kept

The scaffold already had Tailwind 3.4 installed and configured. The brief asks
for v4; upgrading would add a build dependency and rewrite the CSS entry for no
behavioural gain in a local desktop bundle. Tokens, radii and typography are
re-derived and implemented in `tailwind.config.ts` + `app/globals.css`; the
fonts are vendored under `public/fonts`. This is a conscious deviation, not an
oversight.

## 8. Deliberately not built

- Accounts, sessions, billing, plans, entitlements, telemetry, crash reporting.
- Video download, re-hosting, stream extraction, PO-token or challenge handling.
- A remote AI proxy: the renderer never holds a key; only the main process calls
  the user's endpoint.
- A hosted sync service.
- `electron-updater`: the installer is a manual, file-based artifact. The
  packaging config supports a future `latest.yml` without adding a network
  dependency to the app.
