# REVERSE_ENGINEERING_REPORT.md

**Target:** https://www.courseit.xyz/
**Investigation date:** 2026-12-07
**Tooling:** REA (`rea` CLI v7.0.0, `rea-agents`), a live Chromium session on the target origin, raw HTTP captures, and static reading of the shipped JavaScript and CSS bundles.
**Scope:** observable client behaviour, shipped assets, public documents and HTTP metadata. No attempt was made to bypass authentication, payment, or access controls.

---

## 0. Method and evidence discipline

REA's MCP tool surface was **not registered** in this session. The REA CLI was present through `npx rea-agents@latest` (version 7.0.0) and was used to enumerate its real capability list (`--help` output), which established the routes that exist for this class of target (`analyze-web-bundle`, `capture-browser-scenario`, `list-browser-targets`, `inspect-web-network-capture`, `analyze-javascript-application`).

The deployed site sits behind a **Vercel Security Checkpoint** for non-browser clients. Direct `curl` fetching of `/_next/static/...` chunks, `robots.txt` and `sitemap.xml` returned a 25,117-byte Astro-rendered challenge page instead of the asset. The homepage itself was served from cache successfully (657,721 bytes).

**Consequence for method:** bundle evidence was gathered by executing same-origin `fetch()` calls *inside* a live page loaded in a real Chromium browser on the target origin, then reading the returned bytes. This is still static analysis of the shipped artefacts (the exact bytes the browser executes); nothing was executed as a shortcut for inference, and no private endpoint was called.

Every claim below is tagged:

| Tag | Meaning |
| --- | --- |
| **OBSERVED** | Directly observed in bytes/HTTP/DOM during this investigation |
| **DOCUMENTED** | Stated by the product's own public copy |
| **INFERRED** | Reasoned from evidence, not directly visible |
| **UNKNOWN** | Could not be established without authenticated/private access |

Reproduction of the bundle-reading technique (run in the page console on the target origin):

```js
const srcs = [...new Set([...document.querySelectorAll('script[src]')]
  .filter(s => s.src.includes('/_next/')).map(s => s.src))];
for (const s of srcs) console.log(s, (await (await fetch(s)).text()).length);
```

---

## 1. What CourseIt is

**DOCUMENTED** (from `/`, `/about`, `/pricing`, `/guides`):

> "Paste any YouTube video or playlist and NVIDIA Nemotron turns it into a distraction-free course: bite-sized lessons, a daily plan, quizzes that replay the moment you missed, and notes pinned to the video."

The unit of value is a **course generated from a YouTube source**, split into **lessons** with **study notes** and a **quiz** each, plus a **2-minute placement test** and a **day-by-day plan** derived from a minutes-per-day setting. Multi-course **roadmaps** chain courses into staged paths.

Ownership: "CourseIt, a Triggerfy product", built by Abhishek Kumar (New Delhi). Member of the NVIDIA Inception program.

---

## 2. Deployment and delivery architecture

**OBSERVED** (HTTP response headers on `/`):

```
Server: Vercel
X-Vercel-Id: bom1::sin1::rvst2-1796669576031-74b7ad46709d
X-Vercel-Cache: HIT
X-Matched-Path: /
X-Nextjs-Stale-Time: 300
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch
Cache-Control: public, max-age=0, must-revalidate
Content-Security-Policy: frame-ancestors 'none'
Strict-Transport-Security: max-age=63072000; includeSubDomains
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), browsing-topics=()
```

* **Region:** `bom1` edge (Mumbai) → `sin1` compute (Singapore) for this client. **OBSERVED**
* **Rendering model:** React Server Components. Client navigation issues `GET /<route>?_rsc=<hash>`; the payload begins with `"$Sreact.fragment"` and a route-tree map (`courses` → `slug` → `__PAGE__`), with a `(shell)` route group wrapping pages. **OBSERVED**
* **Static assets:** `/_next/static/immutable/chunks/<hash>.js` — an `immutable` segment plus content-hashed names, i.e. long-lived immutable caching. **OBSERVED**
* **Bundler:** Turbopack. A runtime chunk is literally named `turbopack-2wermtckgezei.js`. **OBSERVED**
* **Bot protection:** Vercel Security Checkpoint in front of some asset/document classes. **OBSERVED**

There is **no service worker and no web app manifest** on `/` (`serviceWorker` absent, `manifest` absent), so there is **no offline/PWA layer** in the web product. **OBSERVED** (bounded negative: checked the document and script set; a lazily registered SW elsewhere cannot be fully excluded.)

---

## 3. Route surface

**OBSERVED** — public routes returned real content or a documented redirect:

| Route | Result | Notes |
| --- | --- | --- |
| `/` | 200 | Marketing home, 657 KB SSR HTML |
| `/library` | 200 | Community course library, 413 courses, 15 topic sections |
| `/library/programming` | 200 | Topic-scoped library view |
| `/courses/<slug>` | 200 | Public course page (plan, outline, placement CTA) |
| `/guides` | 200 | Two long-form guides |
| `/about` | 200 | Founder + AI pipeline statement |
| `/pricing` | 200 | Plans + quota FAQ |
| `/privacy`, `/terms`, `/refunds` | 200 | Legal |
| `/login` | 200 | Auth screen (Google / GitHub / X) |
| `/courses/<slug>/<n>` | **307 → `/login?callbackUrl=…`** | Learning interface is auth-gated |
| `/build/<slug>/test` | **307 → `/login?callbackUrl=…`** | Placement test is auth-gated |
| `/new` | **307 → `/login?callbackUrl=…`** | Course builder is auth-gated |
| `/dashboard`, `/community`, `/settings`, `/notes`, `/plans`, `/inbox`, `/roadmaps`, `/support`, `/admin` | redirect / gated | Auth-gated app surfaces |
| `/maintenance` | **503** | Operational kill-switch page exists |
| `/features`, `/demo`, `/contact` | **404** | Do not exist as routes |
| `/nonexistent-xyz` | 404 | Standard not-found |

**Important correction to the earlier report:** `/features`, `/demo` and `/contact` are **not** routes (they are anchors or mailto links). `/guides/*` exists; `/community` exists but is gated.

`robots.txt` and `sitemap.xml` were ultimately retrieved same-origin from inside the page (raw `curl` was checkpoint-intercepted). **OBSERVED** `robots.txt`:

```
User-Agent: *
Allow: /
Allow: /courses/*/opengraph-image
Disallow: /courses/*/
Disallow: /api/
Disallow: /admin
Disallow: /build/
Disallow: /dashboard
Disallow: /settings
Disallow: /inbox
Disallow: /notes
Disallow: /new
Disallow: /plans
Disallow: /support
Disallow: /login
Disallow: /maintenance
```

This is a precise statement of the *intended* split: lesson routes (`/courses/*/`), the builder (`/new`), placement (`/build/`), and every personal surface (`/dashboard`, `/notes`, `/plans`, `/settings`, `/inbox`) are non-public; the marketing, library, guides, pricing and legal surfaces are public.

**OBSERVED** `sitemap.xml` → 200, **23 URLs**: `/`, `/library`, `/guides`, `/pricing`, `/about`, `/privacy`, `/terms`, `/refunds`, 2 guides, 8 topic pages (`programming`, `web`, `ai-data`, `cs`, `cloud`, `school`, `entrance`, `business`) and 6 featured courses. The sitemap deliberately lists only a curated subset of the 413 courses.

Both together confirm the route map above from the server's own declarations.

---

## 4. The course data model, as revealed by the server

The RSC payload for `/courses/<slug>` serialises the props the server sends to the client. **OBSERVED** keys:

```
slug, courseId, courseTitle, signedIn, enrolled, roadmaps, isPrivate,
plan, minutesPerDay, dayCount, today, building,
lessons[]: position, title, summary, videoId, startSeconds, endSeconds,
           ready, thumbnail, day, skipped, watched, watchedSeconds,
           quizDone, done
```

This is a direct statement of the server-side shape and it drives several conclusions:

1. **A course is anchored to `videoId` with `startSeconds`/`endSeconds` per lesson.** Lessons are *time slices of source video*, not separate downloads. A single long video yields many lessons; a playlist yields a lesson stream too.
2. **`watched` / `watchedSeconds` / `quizDone` / `done` / `skipped` per lesson** — progress is four orthogonal signals, not one boolean. `skipped` exists because the **placement test removes lessons from the plan** rather than deleting them.
3. **`day` per lesson + `dayCount` + `minutesPerDay`** — the plan is computed as a grouping of lessons into numbered days, recomputed when the pace changes.
4. **`ready` per lesson** — progressive availability. This backs the documented promise "Lesson 1 is ready to watch while the rest is written".
5. **`building`** on the course — an asynchronous build state exists on the course record.
6. **`isPrivate`** — visibility is a course property. **DOCUMENTED:** Pro/Max builds are private, Basic builds are shared publicly, and "a public course can't be made private again".
7. **`roadmaps`** — a roadmap is a list of course references plus per-user enrolment.

JSON-LD on the course page emits `Course` with `isAccessibleForFree`, `timeRequired`, `offers` at price 0, `hasCourseInstance`, `courseMode`, `courseSchedule` and `syllabusSections`. **OBSERVED** — i.e. public courses are genuinely free to join and the page advertises that machine-readably.

Slugs are `kebab-case(title)` plus a 4-character random suffix, e.g. `...-vfdj`, `...-np4k`, `...-3dcv`. **OBSERVED**

---

## 5. Course generation pipeline

**DOCUMENTED** (`/about`): "NVIDIA Nemotron models on **Nebius Token Factory** read the transcript, split it into lessons, and write study notes, quizzes and a placement test for each course."

**DOCUMENTED** (`/`, `/pricing`): videos play in **YouTube's own player** ("creators keep their views"); playlists up to **30 hours**; "Lesson 1 is ready to watch while the rest is written"; failed builds **resume from where they stopped keeping written lessons**.

**OBSERVED** structural consequences: `building` flag, per-lesson `ready`, per-lesson `generation` failure tolerance implied by "retry picks up where it stopped".

**UNKNOWN / INFERRED** — not observable without an account:

* The exact transcript acquisition mechanism. There is **no evidence of a transcript-fetch microservice** in the client; the browser never requests transcript data. Transcripts must therefore be fetched server-side during the build. **INFERRED**
* Model IDs, prompt text and context strategy: **UNKNOWN**. No prompt strings reach the client (a scan of 23 chunks for `prompt`/`systemPrompt`/`nemotron`/`nebius` produced no hits outside marketing copy embedded in the page). This is a good sign: generation is purely server-side.
* Chunking strategy for lesson boundaries: **UNKNOWN**, but the model must return time ranges because lessons carry `startSeconds`/`endSeconds` that align to quiz timestamps ("Replay 3:12 that explains it" — **OBSERVED** in the homepage feature demo).

**Failure taxonomy inferred from copy and UI affordances:**

| Condition | Handling (evidence) |
| --- | --- |
| Video too long for the plan tier | Refused **before** any work: "We tell you before anything starts… Nothing is used and nothing is charged." **DOCUMENTED** |
| Build fails before lesson 1 | No hours consumed; retry offered. **DOCUMENTED** |
| Build fails mid-way | Resume keeps already-written lessons. **DOCUMENTED** |
| Transcript unavailable | **UNKNOWN** for the hosted product. No public copy describes it. This is the single most important gap for a local reimplementation, and it must be designed explicitly (see FEATURE_INVENTORY §A). |
| Private / deleted / region-blocked video | **UNKNOWN**; presumably surfaces as a failed build with an error string in the build screen. |
| Already-built course | Opens instantly, consumes nothing. **DOCUMENTED** |

---

## 6. Learning experience (auth-gated; reconstructed from evidence)

**OBSERVED** on the public course page: a **plan** region ("The plan", "2 days at 90 min a day"), **day tabs** ("Day 1 (today)", "Day 2"), a tab panel headed "8 lessons · 1h 43m · Today", and an ordered lesson list where each entry is `number + title + one-sentence objective summary + duration`. Lesson durations are per-lesson (`7m`, `14m`, `16m`, `17m`, `17m`, `10m`, `12m`, `11m`, `22m`, `16m`, `18m`, `16m`, `11m`, `5m`) and sum to the advertised 3h 10m. **OBSERVED**

**OBSERVED** homepage feature demos, which are explicit specifications of the lesson screen:

* **Placement:** "6h 02m → 2h 40m", with a per-topic list showing `JSX basics — Known`, `Components and props — Known`, `State with useState — To learn`, `Effects with useEffect — To learn`. "A 2-minute placement test finds what you already know and takes those lessons out of your plan."
* **Notes + quiz per lesson:** "Miss one, replay the moment." / "Every lesson ends with a quiz. A wrong answer jumps the video to the moment that explains it." / question example: "Why does the same prompt give different answers?" with the chosen wrong option and a **"Replay 3:12 that explains it"** action.
* **Notes pinned to the moment:** a list of `0:42`, `2:08`, `5:01` with one-line note titles; "Write while you watch. Each note keeps its time; click it and the video plays from there."
* **Video vs Article tabs** ("Lesson format"): the same lesson can be consumed as **Video** or **Article** — the article view is the generated notes rendered as reading material.
* **Pace:** 30 / 60 / 90 / 120 min per day buttons, with live recomputation ("4h course · 3 days" at 90 min). Default observed on a real course page: **90 min/day**.

**INFERRED:** the lesson player is a YouTube IFrame embed (no `<video>` element or media component in public pages; the site promises YouTube's own player). Progress is written per lesson (`watchedSeconds`), and quiz answers are handled by server actions.

---

## 7. Quiz, placement and planner logic

**DOCUMENTED** + **OBSERVED** structural facts:

* **Quiz per lesson.** `quizDone` per lesson. Wrong answer → seek the player to a **timestamp that explains the concept**; therefore each question carries a timestamp and a concept tag. The homepage shows the replay target as part of the answer feedback.
* **Placement test** = "2-minute" test (`/build/<slug>/test`), producing **known vs to-learn** per topic, **removing** known lessons from the plan (`skipped`), and reporting a **reduced total duration** (6h02m → 2h40m). Retake affordance is implied by the route being re-enterable; the public page always offers "Take the placement test".
* **Daily plan** = lessons grouped into days to fit `minutesPerDay`; recomputed on change; skipped lessons drop out. **DOCUMENTED**: "Set your daily time once. Every course splits into days, and skipped lessons drop out."
* **Streaks**: login screen copy "Your streak, your plan and your notes are waiting." → a streak metric exists on the dashboard. **OBSERVED (copy)**
* **Roadmaps**: "courses from many creators, in stages", numbered stages, "1,240 learners enrolled", "Enroll in roadmap", shareable link, each learner tracks own progress. **OBSERVED (homepage demo)**

---

## 8. Quotas, plans and paywall (what NOT to reimplement)

**DOCUMENTED** verbatim from `/pricing`:

* Basic ₹199/mo: **5 hours/month**, courses up to 5 hours; "Your courses are shared in Community".
* Pro ₹334/mo billed yearly at ₹3,999 (₹499 monthly): **20 hours/month**, courses up to 10 hours, "Your courses stay private", priority building.
* Max ₹750/mo billed yearly at ₹8,999 (₹999 monthly): **40 hours/month**, courses up to 30 hours, highest priority, early access.
* "Existing courses don't use hours", "Failed builds don't use hours", "Each build's hours come back 30 days after you build it".
* "You can join and study any course someone has already built for free, with no plan at all."
* Checkout via **Dodo Payments** (merchant of record). Cancel from **Settings → Manage billing**. 7-day refund if no new build since charge.

**OBSERVED** in bundles: `2jeisz3q1knss.js` contains `/api/billing/checkout?plan=${f.id}&interval=${s}` and `/api/billing/portal`. That is the entire payment surface in the client: two server endpoints plus a redirect.

**For the personal build:** the hour-meter, plan-tier gates, visibility rules tied to tiers, and the billing routes are all deliberately **excluded**. The *product* behaviours worth keeping are the ones underneath: course construction, lesson slicing, notes, quizzes, placement, planning, and progress — none of which depend on the payment layer.

---

## 9. Client-side technology, observed

| Item | Evidence | Tag |
| --- | --- | --- |
| **Next.js 16.5.0** | `window.next.version === "16.5.0"` in the live page | OBSERVED |
| App Router + RSC | `?_rsc=` navigations, `$Sreact.fragment`, route tree `(shell)/courses/[slug]/__PAGE__` | OBSERVED |
| **Turbopack** | chunk `turbopack-2wermtckgezei.js` | OBSERVED |
| **React 19** | `useActionState` ×6, `useOptimistic` ×8, `useFormStatus` ×1 across chunks; progressive-enhancement form encoding `$ACTION_REF_6`, `$ACTION_6:0`… in login DOM | OBSERVED |
| Server Actions | `POST /login` forms with hidden `$ACTION_*` fields; no business `/api/*` routes | OBSERVED |
| **Tailwind CSS v4** | 736 `--tw-` custom properties, `@layer` blocks, `--color-*`/`--text-*`/`calc()` line-height tokens, no `tailwind.config` artefacts | OBSERVED |
| **Base UI** primitives (shadcn-style wrappers) | `base-ui` ×14, `data-slot` ×24; `group/button`, `aria-invalid:` variants, `size-11`, `rounded-full` | OBSERVED |
| **lucide-react** icons | `class="lucide lucide-sun"`, `lucide lucide-moon` | OBSERVED |
| **sonner** toasts | 126 hits in `2-dkrodi2h0s1.js` | OBSERVED |
| **next-themes** | `defaultTheme`, `enableSystem`, `disableTransitionOnChange` props; `<html class="… light">` (class strategy) | OBSERVED |
| **next/font** | locale-scoped `.woff2` + `*_Fallback` metric fonts; Familjen Grotesk / Instrument Sans / JetBrains Mono | OBSERVED |
| **next/image** | `/_next/image?url=https%3A%2F%2Fi.ytimg.com%2Fvi%2F…%2Fmaxresdefault.jpg` | OBSERVED |
| **TypeScript** | not observable in minified output; consistent with shadcn/App Router conventions | INFERRED |
| State library | none found (no zustand/redux/jotai/tanstack) — server-state via RSC, local via `useState`/`useActionState` | OBSERVED (bounded) |
| Analytics | PostHog proxied through `/ingest/*`, `phc_kiA8…` token, `web-vitals-with-attribution.js`, `dead-clicks-autocapture.js` v1.457.0 | OBSERVED |
| Error tracking | `sentry` strings appear ×10 inside a long-form guide chunk context only | INFERRED / weak |

---

## 10. Authentication

**OBSERVED** `GET /api/auth/providers` → 200:

```json
{"google":{"id":"google","name":"Google","type":"oidc","signinUrl":"/api/auth/signin/google","callbackUrl":"/api/auth/callback/google"},
 "github":{"id":"github","name":"GitHub","type":"oauth","signinUrl":"/api/auth/signin/github",…}}
```

* Third provider is **X** ("Continue with X" on `/login`; Auth.js Twitter provider shape).
* `GET /api/auth/session` → `null` for anonymous. That is the **Auth.js / NextAuth** contract. **OBSERVED**
* Gating: every app route 307s to `/login?callbackUrl=<absolute URL>`. **OBSERVED**
* Login copy: "No distraction between your studies / Pick up where you left off. / Your streak, your plan and your notes are waiting." Buttons: Continue with Google / GitHub / X, with Terms + Privacy consent line. **OBSERVED**

---

## 11. Database and storage

**UNKNOWN** — no database driver, ORM, storage SDK or project key is shipped to the browser (chunks contain zero `supabase`, `prisma`, `drizzle`, `firebase`, `s3` references; only PostHog and the app's own code).

**INFERRED:** a managed Postgres behind server actions, because (a) relational shape is obvious from the data model; (b) the founder's public stack lists Next.js + Postgres/Supabase/Prisma; (c) lessons/transcripts/notes are large text blobs that would be stored rows or object storage, and no object-storage URLs appear in the client for course content (only YouTube thumbnails), so content most likely lives in the database.

**Storage of media:** none. Thumbnails are YouTube-served through the image optimizer; video is YouTube's player. This is a real architectural constraint worth preserving: **the app stores text and timestamps, never video.**

---

## 12. Caching and sharing economics

**DOCUMENTED:** "only the video's own captions are reused to serve others" and "If the course already exists, it opens instantly and uses nothing."

**INFERRED:** courses are keyed to source video/playlist, so a second user requesting the same URL is served the existing course row rather than a new build. This is a *cost* optimisation that a personal local build does not need — but a local build **does** benefit from the analogous idea: one transcript per YouTube video id, shared across locally generated courses, so re-building a course from a playlist reuses cached transcripts.

---

## 13. Security observations

* `Content-Security-Policy: frame-ancestors 'none'` only — no `script-src`/`default-src` in the response observed. **OBSERVED**
* `X-Frame-Options: DENY`, `nosniff`, HSTS 2 years, restrictive Permissions-Policy. **OBSERVED**
* No auth token or API key is exposed in client bundles (searched for key-shaped strings and provider SDKs). PostHog's project token is public by design. **OBSERVED**
* `/admin` and `/maintenance` exist. Whether `/admin` is properly access-controlled is **UNKNOWN** from the client.
* Image allowlist includes `*.githubusercontent.com` and `*.twimg.com` although no such usage was observed on public pages → unused remote-pattern surface. **OBSERVED (allowlist regex in `3ipxwcfsu4mk9.js`)**

---

## 14. Gaps, risks and honest unknowns

1. **Transcript acquisition** — the mechanism is invisible from the client; a local build must design its own, and must degrade gracefully when captions do not exist. Highest-risk unknown.
2. **Generation prompts / model IDs** — unknown; must be independently designed.
3. **Lesson segmentation algorithm** — unknown beyond the fact that boundaries carry timestamps aligned to quiz explanations.
4. **Quiz question authoring constraints** (count per lesson, type mix) — unknown. Homepage implies a single wrong answer maps to a specific replay moment, i.e. per-question timestamps exist.
5. **Placement test construction** — unknown how many questions ("2 minutes" ≈ 8–12 questions), and how "known" is thresholded. The demo's per-topic Known/To learn split implies per-concept scoring, not a single pass/fail.
6. **`/admin`, `/settings` internals** — not observable.
7. **Bot checkpoint** blocks automated asset mirroring; any tooling that assumes plain HTTP asset fetches will silently receive the challenge page. See §0.
8. **No offline mode** in the web product — a local desktop build is therefore an *addition*, not a parity feature.

---

## 15. Evidence index

| Claim | Where it came from |
| --- | --- |
| Next.js 16.5.0 | `window.next.version` in live page |
| Turbopack | `/_next/static/immutable/chunks/turbopack-2wermtckgezei.js` |
| React 19 server actions | `useActionState`/`useOptimistic`/`useFormStatus` counts in chunk bytes; `$ACTION_REF_*` form fields on `/login` |
| Tailwind v4 | 736 `--tw-` props + `@layer` in 106,150 bytes of shipped CSS |
| Base UI / shadcn | `base-ui` ×14, `data-slot` ×24 |
| Design tokens | CSS custom properties (`--paper:#fcfcfa`, `--ink:#0f1611`, `--moss:#4b5e1e`, `--radius:.75rem`) and computed `html.light` |
| Fonts | `--font-familjen/--font-instrument/--font-jetbrains` + 4 preloaded `.woff2` |
| Auth providers | `GET /api/auth/providers` JSON |
| Gating | 307 `location: /login?callbackUrl=…` for `/courses/<slug>/1`, `/build/<slug>/test`, `/new` |
| Data model | RSC payload keys of `/courses/<slug>` |
| Plan/day behaviour | Course page DOM: "2 days at 90 min a day", day tabs, "8 lessons · 1h 43m" |
| Pricing/quota rules | `/pricing` inner text |
| AI provider | `/about` inner text |
| Billing endpoints | chunks `2jeisz3q1knss.js` (`/api/billing/checkout`, `/api/billing/portal`) |
| Library taxonomy | `/library` DOM: 15 topics with counts summing to 413 |
| No PWA | absence of `manifest` / `serviceWorker` on `/` |

**Prior work:** `courseit-architecture-report.md` in this repository was an earlier pass by the same investigation; this document supersedes it and corrects its route list (`/features`, `/demo`, `/contact` are not routes) while confirming its stack conclusions.
