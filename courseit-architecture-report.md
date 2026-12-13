# CourseIt (https://www.courseit.xyz/) — Technical Architecture Report

> **Method & scope.** Reverse-engineered from the deployed application: browser DOM/accessibility tree, network requests, JavaScript bundles, HTTP headers, `sitemap.xml`, `robots.txt`, and public founder/product pages. The workspace contains no source code, so server-side internals are inferred only where supported by observable evidence; inferences are labelled **(inferred)**.

---

## 1. Overall Application Architecture

- **Pattern:** Full-stack Next.js application using the **App Router** with **React Server Components (RSC)** for server-side data fetching and **Server Actions** for mutations. No separate REST API layer is exposed to the browser; business logic runs in serverless functions on Vercel.
- **Deployment:** Hosted on **Vercel** (`server: Vercel`, `x-vercel-id`, deployment id `dpl_DAzyRm7i91QhgjH2fAnpKo2fEhc4`). Static assets served from `/_next/static/immutable/...`.
- **Rendering:** SSR/SSG for marketing and library pages; authenticated app routes behind login. RSC payloads delivered via `?_rsc=` requests.
- **Routing (public, from sitemap):** `/`, `/library[/*]`, `/guides[/*]`, `/pricing`, `/about`, `/privacy`, `/terms`, `/refunds`, `/courses/[slug]`.
- **Routing (auth-gated, from robots.txt):** `/courses/[slug]/[lesson]`, `/build/[slug]/test`, `/dashboard`, `/settings`, `/inbox`, `/notes`, `/new`, `/plans`, `/support`, `/admin`, `/maintenance`.
- **Analytics:** **PostHog** proxied through the app origin at `/ingest/*` (config `phc_kiA8w8nPCszdYyfCtErHcoZu8K7uDjgjFm6f5PS3wDfn`), including `/ingest/e/`, `/ingest/i/v0/e/`, and autocapture scripts.
- **Media:** YouTube is the video source; thumbnails via `i.ytimg.com` through Next.js Image optimization (`/_next/image?url=...i.ytimg.com...`).

## 2. Frontend and Backend Technologies

**Frontend**
- **Next.js** (App Router) + React, TypeScript (inferred from founder stack and bundle style).
- **Tailwind CSS** (utility classes observed: `bg-paper`, `text-ink`, `font-display`, etc.).
- **next/image** with remotePatterns allowing `img.youtube.com`, `*.ytimg.com`, `*.ggpht.com`, `*.googleusercontent.com`, `*.githubusercontent.com`, `*.twimg.com`.
- **next/font** woff2 assets.
- **PostHog** client (autocapture, web-vitals, dead-clicks).
- **next-themes**-style theme toggle (light/dark) observed.

**Backend (serverless on Vercel)**
- **NextAuth (Auth.js)** — OAuth providers Google (OIDC), GitHub, Twitter (verified via `/api/auth/providers`).
- **AI generation:** **NVIDIA Nemotron** models served via **Nebius Token Factory** (stated on `/about`: "NVIDIA Nemotron models on Nebius Token Factory read the transcript...").
- **Payments:** **Dodo Payments** (merchant of record) — verified via pricing page and TrustMRR.
- **Analytics backend:** PostHog ingestion proxy.
- **Database driver:** not observable client-side; see §5.

## 3. Internal Modules and Dependencies

Inferred module set from public copy, routes, and pricing FAQ:

- **Course Builder (`/new`)** — accepts a YouTube URL or playlist; triggers async generation.
- **Generation Pipeline** — transcript ingestion → lesson segmentation → study notes, quizzes, placement test (Nemotron on Nebius).
- **Lesson/Quiz Engine** — per-lesson video + notes + quiz; wrong answer jumps video to the explaining timestamp.
- **Placement Test (`/build/[slug]/test`)** — 2-minute test that skips already-known lessons and reduces effective course length.
- **Daily Plan / Scheduler** — splits course into days based on 30/60/90/120 min/day setting.
- **Roadmaps** — multi-course staged paths, shareable enrollment links, per-user progress.
- **Notes** (`/notes`) — timestamp-pinned notes per lesson.
- **Community Library** (`/library`) — public browsable courses by category; free to join.
- **User Dashboard** (`/dashboard`), **Settings** (`/settings`) — billing management (Dodo), plan status.
- **Inbox** (`/inbox`) — notifications.
- **Admin** (`/admin`), **Maintenance** (`/maintenance`) — internal/ops surfaces.
- **Quota/Billing module** — hours-based monthly allowance, 30-day return of hours, retry-with-resume.

Dependencies observed in browser bundles: Next.js framework chunks, PostHog, next/image, next/font, next-themes. No Supabase/Firebase/Prisma client shipped to browser.

## 4. API Endpoints and Network Communication

- **Auth (NextAuth):**
  - `GET /api/auth/providers` → lists google, github, twitter.
  - `GET/POST /api/auth/signin/{google,github,twitter}`
  - `GET /api/auth/callback/{google,github,twitter}`
  - `GET /api/auth/session` (returns `null` when anonymous)
  - `POST /api/auth/signout` (implied by NextAuth)
- **Analytics (PostHog proxy):** `GET /ingest/array/phc_.../config`, `POST /ingest/e/`, `POST /ingest/i/v0/e/`, `GET /ingest/static/1.457.0/*`.
- **Business logic:** delivered via **Server Actions** — `POST` to the page route itself (e.g. `POST /courses/[slug]`) with a `next-action` header; no `/api/*` business endpoints observed. (Client bundle search for `/api/` returned only `/api/surveys/` from PostHog.)
- **Images:** `GET /_next/image?url=...&w=...&q=...` (e.g. YouTube thumbnails).
- **RSC:** `GET /<route>?_rsc=<hash>` for client-side navigation.
- **External:** YouTube player/thumbnails (`i.ytimg.com`, `img.youtube.com`), Google OAuth (`accounts.google.com`), GitHub/X OAuth, PostHog, Dodo Payments checkout (redirect).

## 5. Database and Storage Mechanisms

- **Database:** Not directly observable from the client. **(inferred)** PostgreSQL, likely **Supabase** or **Neon**, based on the founder's documented stack (Next.js + Supabase/PostgreSQL/Neon) and Vercel serverless deployment. No Supabase client or DB driver is shipped to the browser, so all DB access is server-side.
- **ORM:** Not evidenced; **(inferred)** Prisma or Drizzle given founder's stated use of Prisma.
- **Storage:** No object-storage SDK (Cloudinary/Supabase Storage) observed in client bundles. Course artifacts (transcripts, lessons, quizzes, progress, notes, billing state) are persisted server-side in the database. Images are not stored by the app; thumbnails come from YouTube/Google.
- **Caching/sharing:** "Only the video's own captions are reused to serve others" implies generated course content is cached and reused across users keyed by source video.

## 6. Authentication and Authorization

- **Auth:** NextAuth (Auth.js) with OAuth providers **Google (OIDC)**, **GitHub (OAuth)**, **Twitter (OAuth)**. Verified by `/api/auth/providers`.
- **Session:** Server-side session cookie (HttpOnly, not readable via `document.cookie`); `/api/auth/session` returns `null` for anonymous users.
- **Access control:** Auth-gated routes redirect unauthenticated users to `/login?callbackUrl=...`. Feature gating by plan: Basic courses are public/community; Pro/Max courses are private by default; "a public course can't be made private again."
- **Admin:** `/admin` route exists (robots-disallowed) — **(inferred)** internal/admin surface; enforcement not verifiable from client.
- **Security headers observed:** `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Content-Security-Policy: frame-ancestors 'none'`. No `script-src` CSP observed.

## 7. Important Business Logic

- **Course generation:** Paste a YouTube video/playlist → Nemotron (Nebius) reads transcript → splits into lessons → writes study notes, quizzes, placement test. "Lesson 1 is ready to watch while the rest is written."
- **Placement test:** 2-minute test identifies known topics and removes them from the plan (example: 6h02m course → 2h40m for that learner).
- **Daily plan:** User sets 30/60/90/120 min/day; course splits into days; skipped lessons drop out.
- **Quota (hours):** Basic 5h/mo, Pro 20h/mo, Max 40h/mo of source video. Existing (shared) courses use no hours; failed builds use no hours; retry resumes from where it stopped keeping written lessons; hours return 30 days after a build.
- **Visibility rules:** Basic builds are shared in Community; Pro/Max builds are private; public→private is irreversible.
- **Quiz behavior:** Wrong answer jumps the video to the moment that explains the concept (timestamp-linked).
- **Notes:** Pinned to a video timestamp; click replays from that moment.
- **Roadmaps:** Chain courses into staged paths; shareable link; anyone can enroll and track own progress.
- **Payments:** Dodo Payments as MoR; monthly/yearly billing; GST (India) / VAT (UK) included; 7-day refund if no new course built since charge; cancel anytime from Settings → Manage billing.

## 8. Missing Features and Potential Bugs (observed/risks)

- **No source code available in workspace** — all backend claims are inferred; DB provider, ORM, and exact schema unverified.
- **Admin route exposure:** `/admin` is listed in robots.txt; whether it is properly access-controlled could not be verified from the client.
- **No client-side offline/PWA support observed** (no service worker references in bundles).
- **Async build state:** Course generation is asynchronous with retry/resume; no polling/status endpoint was observable beyond Server Actions — failure/recovery paths could not be verified.
- **CSP gaps:** only `frame-ancestors` is set; no `script-src`/`default-src` observed, which may leave the app reliant on framework defaults.
- **Image allowlist breadth:** remotePatterns permit `githubusercontent` and `twimg` domains even though no usage was observed; unused allowlist entries widen the SSRF/image-proxy surface.
- **Irreversible visibility:** public courses cannot be made private again (documented behavior; a potential UX/data-exposure footgun).
- **Quota edge cases:** hours "return 30 days after you build it" (rolling per-build) — refund/chargeback interaction with hour clawback not documented.
- **No automated tests observable** (no test artifacts in the deployed client).

---

### Evidence index (selected)

| Claim | Evidence |
|---|---|
| Next.js App Router on Vercel | HTTP headers `server: Vercel`, `x-matched-path`, `/_next/static/immutable/...`, RSC `?_rsc=` requests |
| Auth providers | `GET /api/auth/providers` response |
| AI provider | `/about`: "NVIDIA Nemotron models on Nebius Token Factory" |
| Payments provider | `/pricing`: "Secure checkout via Dodo Payments"; TrustMRR |
| Analytics | `/ingest/*` requests, PostHog config token |
| Plan tiers & quota | `/pricing` FAQ and plan cards |
| Route map | `sitemap.xml`, `robots.txt` |
| Image domains | Client bundle `3ipxwcfsu4mk9.js` remotePatterns regex |
| Founder/stack | `/about`: Abhishek Kumar; portfolio lists Supabase/PostgreSQL/Neon/Prisma |

```

```
