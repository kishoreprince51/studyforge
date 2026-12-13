# API_AND_INTEGRATION_REPORT.md

What the client actually talks to, what it does not, and how each integration maps onto a local desktop build.

Method note: every endpoint below was observed from the browser's own runtime (`performance.getEntriesByType('resource')`, `fetch` probes, form `action` attributes, and a string scan of 23 shipped chunks). Nothing private was called.

---

## 1. Endpoint inventory

### 1.1 Authentication — Auth.js / NextAuth (app origin)

| Endpoint | Observed | Notes |
| --- | --- | --- |
| `GET /api/auth/providers` | **200**, JSON | `google` (oidc), `github` (oauth), + X |
| `GET /api/auth/signin/{provider}` | signin URL in providers payload | redirect to IdP |
| `GET /api/auth/callback/{provider}` | callback URL in payload | |
| `GET /api/auth/session` | **200**, body `null` when anonymous | session contract |
| `POST /api/auth/signout` | implied by Auth.js | not exercised |

Response shape observed:

```json
{ "google": { "id":"google","name":"Google","type":"oidc",
   "signinUrl":"https://www.courseit.xyz/api/auth/signin/google",
   "callbackUrl":"https://www.courseit.xyz/api/auth/callback/google" },
  "github": { "id":"github","name":"GitHub","type":"oauth", … } }
```

### 1.2 Billing — only two endpoints exist in the client

From chunk `2jeisz3q1knss.js`:

```js
fetch(`/api/billing/checkout?plan=${f.id}&interval=${s}`)   // → Dodo checkout redirect
fetch(`/api/billing/portal`)                                // → Dodo customer portal
```

That is the complete payment surface: a plan id, an interval, and a redirect. **Excluded from the local build** (see FEATURE_INVENTORY §J).

### 1.3 Analytics — PostHog reverse proxy

| Endpoint | Observed |
| --- | --- |
| `GET /ingest/array/phc_kiA8w8nPCszdYyfCtErHcoZu8K7uDjgjFm6f5PS3wDfn/config` | yes |
| `POST /ingest/i/v0/e/` | yes (315 bytes on first page view) |
| `GET /ingest/static/1.457.0/web-vitals-with-attribution.js` | yes |
| `GET /ingest/static/1.457.0/dead-clicks-autocapture.js` | yes |

Proxied through the app origin so the ingestion domain is first-party. **Excluded locally.**

### 1.4 Business logic — Server Actions, not REST

There is **no** `/api/courses`, `/api/build`, `/api/quiz`, `/api/placement` or `/api/plan` route in the client. Mutations use React 19 server actions posted to the page route with the action encoding:

```html
<form method="post" action="/login?callbackUrl=…">
  <input type="hidden" name="$ACTION_REF_6">
  <input type="hidden" name="$ACTION_6:0">
  <input type="hidden" name="$ACTION_6:1">
</form>
```

Consequence: every workflow call is a *page-level* POST with an opaque action id. The functional boundaries must be inferred from the UI, which is why the RSC payload is the primary sources of truth for the data model:

```
courseId, courseTitle, slug, isPrivate, building, plan, minutesPerDay, dayCount, today,
lessons[{ position, title, summary, videoId, startSeconds, endSeconds, ready,
          thumbnail, day, skipped, watched, watchedSeconds, quizDone, done }]
```

### 1.5 Rendering / navigation

* `GET /<route>?_rsc=<hash>` — RSC payload for client navigation (~55 KB for a course page).
* `GET /_next/image?url=<encoded>&w=&q=` — image optimiser; observed for `i.ytimg.com/vi/<id>/maxresdefault.jpg`.
* `GET /courses/<slug>/opengraph-image` — allowlisted in `robots.txt`.

---

## 2. Third-party integrations

| Integration | Purpose | Evidence | Local decision |
| --- | --- | --- | --- |
| **YouTube IFrame Player API** | lesson playback, seek, rate | product copy + no `<video>` element + `yt` strings in chunk `3ipxwcfsu4mk9.js` | **Keep** — embed with `start`/`end`, preserve creator views |
| **YouTube thumbnails** (`i.ytimg.com`, `img.youtube.com`) | course/lesson art | `/_next/image?url=…ytimg…` | **Keep** — load directly; no re-hosting |
| **YouTube caption/timed-text** | transcripts | *not in client* → server-side | **Keep, best-effort**, plus import/paste fallbacks. No circumvention |
| **NVIDIA Nemotron via Nebius Token Factory** | course/notes/quiz/placement generation | `/about` verbatim | **Replace** with provider-agnostic AI layer (Ollama / OpenAI-compatible) |
| **Dodo Payments** | MoR checkout + portal | pricing copy + `/api/billing/*` | **Drop** |
| **PostHog** | product analytics | `/ingest/*` | **Drop** |
| **Vercel** | hosting/edge | headers | **Replace** with Electron packaging |
| **Google/GitHub/X OAuth** | identity | `/api/auth/providers` | **Drop** (local profile) |
| **Next.js Image optimiser** | thumbnail resizing | `/_next/image` | Replace with plain `<img>` (desktop has no server) |
| Nothing else | — | no Supabase/Firebase/S3/Stripe/Sentry SDK in bundles | — |

**Notable absence:** no email, no push, no websockets, no realtime channel, no CDN SDK for course content. The product is request/response only. A local app therefore does **not** need a websocket layer; a simple in-process event emitter for build progress is sufficient and faithful.

---

## 3. Data contracts to reproduce locally (IPC)

The transport changes from RSC/server-actions to IPC, but the **shapes should stay the same**, because every UI component was written against them.

```ts
// Courses
courses.list(): CourseCard[]                       // title, channel, lessons, minutes, thumbnail, progress
courses.get(id): CourseDetail                      // + plan, dayCount, minutesPerDay, lessons[]
courses.createFromSource({ url, minutesPerDay }): { courseId }
courses.updateMeta(id, patch)
courses.delete(id)

// Source resolution
source.inspect(url): { kind: 'video'|'playlist', id, title?, durationSeconds?, items? }
source.resolvePlaylist(url): { items: { videoId, title, durationSeconds }[] }

// Transcripts
transcripts.forVideo(videoId): Transcript | null
transcripts.importFile(videoId, path)              // .srt/.vtt/.txt
transcripts.paste(videoId, text)
transcripts.fetchRemote(videoId): { status: 'ok'|'unavailable', error? }

// Build
build.start({ courseId }): { jobId }
build.status(jobId): { state, progress, message, lessonId? }
build.cancel(jobId)
build.retryFailed(courseId)
build.onProgress(cb)                                // emitted from main → renderer

// Learning
lessons.get(id)                                     // notes, revision, concepts, takeaways, faq, video, bounds
progress.set({ courseId, lessonId, positionSeconds?, rate?, status? })
progress.course(courseId): { done, total, percent, minutesLeft, today }

// Notes & bookmarks
notes.list(courseId, lessonId?)
notes.create({ courseId, lessonId, body, timestampSeconds })
notes.update / notes.delete
bookmarks.*

// Quizzes
quizzes.forLesson(lessonId): Quiz | null
quizzes.generate(lessonId)
quizzes.attempt(quizId): { attemptId, questions }   // questions without correct answers
quizzes.submit(attemptId, answers): { score, max, results: [{ questionId, correct, explanation, timestampSeconds }] }
quizzes.history(quizId)

// Placement
placement.create(courseId)
placement.submit(testId, answers): { concepts: [{ tag, score, known }], skippedLessonIds, reducedMinutes, recommendedLessonId }
placement.restoreSkipped(courseId)

// Planner
plans.create({ courseId, minutesPerDay, startDate })
plans.get(courseId): { days: [{ index, date, lessonIds, minutes, done }], streak, todayIndex }
plans.repack(courseId, minutesPerDay)

// AI
ai.getConfig() / ai.setConfig(config)                // provider, baseUrl, model, key (stored locally)
ai.testConnection(): { ok, models?: string[], error? }
ai.generateLesson(lessonId)                          // regenerate one lesson
ai.revise(courseId, question, scopeLessonIds?)       // revision assistant

// Data
data.stats()                                         // db size, counts, last backup
data.backup(targetPath) / data.restore(zipPath)
data.integrityCheck()
data.exportNotes({ courseId, lessonId?, format: 'md'|'pdf'|'docx', targetPath })
data.exportCourse(courseId) / data.importCourse(json)
```

Rules that keep this faithful:

1. **Local-only mutations are still validated in main**, not in the renderer (mirrors server actions never trusting the client).
2. **Every call returns a discriminated result** (`{ ok: true, data }` / `{ ok: false, error: { code, message, detail? } }`) so the UI can render a specific error state instead of a toast.
3. **Streaming** is modelled as an event channel (`build.onProgress`), not polling — closer to the observed progressive build than a spinner.

---

## 4. Network policy of the local build

| Destination | When | Failure mode |
| --- | --- | --- |
| `www.youtube.com` (page, for playlist expansion) | playlist import only | fall back to manual id list |
| `www.youtube.com/oembed` | metadata | fall back to title from URL/id, mark "metadata unavailable" |
| `www.youtube.com/api/timedtext` | transcript attempt | fall back to import/paste/description-only |
| `www.youtube.com` (iframe) | lesson playback | show "open in browser" + notes-only mode |
| `i.ytimg.com` | thumbnails | placeholder tile |
| user-configured AI base URL | generation/revision | keep partial course, surface Retry + Settings link |

Everything else (courses, lessons, notes, quizzes, plans, progress, settings) works **fully offline** once generated, because all of it is local SQLite.

---

## 5. Security and privacy requirements for the local build

1. **No hardcoded keys.** The AI key is written by the user in Settings, stored in the local DB, never rendered back in full (masked), never logged (`log.redact` strips `sk-…` and `Bearer …`).
2. **`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`** in every BrowserWindow; the renderer only sees the explicit `preload` bridge.
3. **No `shell.openExternal` on arbitrary user strings** — validate `https:` and an allowlist of hosts (YouTube for "open in browser").
4. **No remote code.** The packaged renderer loads only `app://` local files; a CSP meta tag restricts `script-src 'self'`.
5. **No telemetry, no analytics, no phone-home.**
6. **Path handling** for imports/exports uses `dialog`-returned paths only; never interpolate user strings into shell commands.
7. **SQL** is always parameterized (`prepare(...).run(...)`), never string-concatenated.
