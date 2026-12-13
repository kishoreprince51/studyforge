# TECHNOLOGY_STACK_REPORT.md

Detected technology for **https://www.courseit.xyz/**, with the evidence for each entry and a verdict on whether a local Windows desktop implementation can and should preserve it.

Legend: **OBSERVED** = read from shipped bytes / HTTP / live runtime · **DOCUMENTED** = stated by the product · **INFERRED** = reasoned, not directly visible · **UNKNOWN** = not determinable without private access.

---

## 1. Summary table

| Layer | Technology | Version | Tag | Preserve locally? |
| --- | --- | --- | --- | --- |
| Framework | **Next.js**, App Router, RSC | **16.5.0** | OBSERVED | **Yes** |
| UI runtime | **React** (server actions, `useActionState`) | 19.x line | OBSERVED | **Yes** |
| Language | **TypeScript** | not observable | INFERRED | **Yes** (recommended) |
| Bundler | **Turbopack** | bundled with Next 16 | OBSERVED | Yes for dev; Next build for packaging |
| Styling | **Tailwind CSS v4** | 4.x (CSS-first) | OBSERVED | **Yes** |
| Components | **Base UI** primitives + shadcn-style wrappers | not exposed | OBSERVED | Partially (see §6) |
| Icons | **lucide-react** | not exposed | OBSERVED | Yes |
| Toasts | **sonner** | not exposed | OBSERVED | Yes |
| Theming | **next-themes**, `attribute="class"` | not exposed | OBSERVED | Yes |
| Fonts | **next/font**: Familjen Grotesk, Instrument Sans, JetBrains Mono | Google Fonts | OBSERVED | Yes |
| Images | **next/image** + remotePatterns (ytimg, ggpht, googleusercontent…) | — | OBSERVED | Adapt (local only) |
| Analytics | **PostHog** proxied at `/ingest/*` | JS 1.457.0 | OBSERVED | **No** (personal app) |
| Auth | **Auth.js / NextAuth** — Google(OIDC), GitHub, X | v5 shape | OBSERVED | **No** (local-first) |
| Payments | **Dodo Payments** (MoR), via `/api/billing/*` | — | OBSERVED | **No** (excluded by requirement) |
| AI | **NVIDIA Nemotron** on **Nebius Token Factory** | model ids UNKNOWN | DOCUMENTED | Replace with modular local providers |
| Database | managed Postgres | UNKNOWN | INFERRED | Replace: **SQLite** |
| ORM | Prisma or Drizzle | UNKNOWN | INFERRED | Replace: thin SQL layer |
| Hosting | **Vercel** (edge bom1 → sin1) | — | OBSERVED | Replace: **Electron** |
| Video | YouTube IFrame player + YouTube thumbnails | — | DOCUMENTED/OBSERVED | Yes |
| Offline | none (no SW, no manifest) | — | OBSERVED | **Add** locally |

---

## 2. Frontend framework — Next.js 16.5.0 (App Router)

**Evidence**
* `window.next.version === "16.5.0"` (live runtime object).
* RSC navigations: `GET /courses/<slug>?_rsc=4AwEdr8VI5Z5k2yI`.
* Flight payload opening `"$Sreact.fragment"` with the route tree: `(shell)` → `courses` → `[slug]` → `__PAGE__`.
* `Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch`.
* `X-Nextjs-Stale-Time: 300` (App Router client-router cache).
* Route group directory naming `(shell)` (App Router convention).
* `turbopack-*.js` chunk (Next 16 defaults to Turbopack in dev/build).

**Architecture implications that must be preserved**
1. **Server Components by default.** The course page is server-rendered with the course + plan + lessons serialised into the RSC payload. There is no `/api/courses/:id` fetch from the browser.
2. **Server Actions for mutation.** Login uses `POST /login` with hidden `$ACTION_REF_n` / `$ACTION_n:0` fields — the React 19 progressive-enhancement action encoding. No business REST endpoints exist in the client.
3. **Route-group shell.** A `(shell)` group provides the persistent frame (header, theme provider, toaster) around pages.

**Desktop consequence (documented deviation, required by the prompt's own rule):**
A packaged Electron app has no Node server to run RSC or server actions. Preservation strategy, in order of fidelity:

* **V1 (chosen):** keep **Next.js App Router + React 19 + TypeScript + Tailwind v4**, build with `output: 'export'`, serve the static export inside Electron over a custom `app://` protocol, and replace the server boundary with a typed **IPC bridge** exposed by a preload script. The component architecture (route-shell layout, server-shaped props, one screen per former RSC page) is preserved; only the transport changes from "RSC over HTTP" to "IPC calls returning the same shapes".
* **V2 (alternative):** run `next start` (standalone) as a child process inside Electron. This keeps RSC and server actions *literally*, at the cost of a Node server on a loopback port, a larger installer, and slower cold start. It is a legitimate upgrade path and is documented here rather than silently chosen.

The iOS/Android/Flutter/Python alternative is explicitly rejected: it would discard React, Tailwind, the component library and the design system, all of which are directly reusable.

---

## 3. React 19 + Server Actions

**Evidence:** `useActionState` ×6, `useOptimistic` ×8, `useFormStatus` ×1 in shipped chunks; `$ACTION_REF_6` / `$ACTION_6:0` / `$ACTION_6:1` hidden inputs in the `/login` DOM; `javascript:throw new Error('A React form was unexpectedly submitted…')` as the form `action` fallback — a React 19 form-action artefact.

**Local mapping:** `useActionState` → a small `useAsyncAction` hook over IPC (identical pending/error/result shape); `useOptimistic` → same hook with local echo for optimistic UI (e.g. marking a lesson complete); `useFormStatus` → the hook's `pending` flag. Behaviour and ergonomics are preserved; the transport is not.

---

## 4. Styling — Tailwind CSS v4 (CSS-first)

**Evidence** (from the 106,150 bytes of shipped CSS):
* **736** `--tw-*` custom properties.
* `@layer` blocks (5 occurrences) — `theme`, `base`, `components`, `utilities` composition.
* Theme tokens declared as CSS variables, not a JS config: `--color-black`, `--text-sm`, `--text-sm--line-height: calc(1.25 / .875)` — the Tailwind v4 `--text-*` pair convention.
* `containerQueries: 0`, `@supports` ×59, `@keyframes` ×7.
* Utility usage in markup includes v4-only syntax (`bg-clip-padding`, `not-aria-[haspopup]:`, `dark:block`).

**Local mapping:** Tailwind v4 with `@import "tailwindcss"` and a `@theme` block carrying the same token names. This preserves both the utility vocabulary and the semantic layer (`bg-paper`, `text-ink`, `border-line`) that the original markup uses.

---

## 5. Design tokens (exact, from CSS custom properties)

The site uses a three-tier system: **palette** (`--paper`, `--ink`, `--moss`, `--lime`, `--dusk`, `--peach`, `--rose`) → **semantic** (`--background`, `--foreground`, `--card`, `--border`, `--primary`, `--accent`, `--ring`, `--muted-foreground`, `--chart-1..5`) → **utilities**.

| Token | Light | Dark |
| --- | --- | --- |
| `--paper` (background) | `#fcfcfa` | `#0e1311` |
| `--surface` (card) | `#ffffff` | `#161d18` |
| `--ink` (foreground) | `#0f1611` | `#f1f3ea` |
| `--ink-soft` (muted-foreground) | `#4c4c3d` | `#b3b7a3` |
| `--muted` | `#f1f2ea` | `#1c231e` |
| `--line` (border) | `#0f161117` | `#f1f3ea1c` |
| `--moss` (primary) | `#4b5e1e` | `#b8c460` |
| `--lime` | `#b8c460` | `#b8c460` |
| `--lime-soft` (accent) | `#e4e9c6` | `#283117` |
| `--on-moss` | `#f6f8ec` | `#0f1611` |
| `--pill-ink` (accent-foreground) | `#0f1611` | `#e4e9c6` |
| `--dusk` (ring/chart-2) | `#445eb2` | `#7d93e0` |
| `--peach` (chart-3) | `#e6a26c` | `#e6a26c` |
| `--rose` (chart-5) | `#caa2a4` | `#caa2a4` |
| `--radius` | `.75rem` | `.75rem` |

Computed on the live page: `body { background: rgb(252,252,250); color: rgb(15,22,17) }`, `html { color-scheme: light }`.

**Note for the local build:** light-mode `--primary` is a *dark olive* (`#4b5e1e`) with pale `--on-moss` text; dark-mode `--primary` is *bright lime* (`#b8c460`) with near-black text. Buttons are **fully rounded** (computed `border-radius` ≈ 2.68e7 px, i.e. `rounded-full`, not the `--radius` value — `--radius` governs cards/inputs).

---

## 6. Component library

**Evidence:** `base-ui` ×14 and `data-slot` ×24 across chunks. Markup shows shadcn-v3-style class recipes:

```
group/button inline-flex shrink-0 items-center justify-center rounded-full border border-transparent
bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none
focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50
active:not-aria-[haspopup]:translate-y-px … aria-invalid:border-destructive aria-invalid:ring-3
```

That recipe set (`data-slot`, `aria-invalid:ring-destructive/20`, `has-[>svg]:px-*`, `size-11` for icon buttons) is the shadcn/ui distribution over **Base UI** primitives (its newer headless base, replacing Radix). No `@radix-ui` strings were found — a decisive negative for Radix in the current build.

**Local mapping:** because the *components* are local source files in the shadcn model rather than a runtime dependency, they can be reproduced directly with the same recipes. The local build implements the primitives it actually needs (button, card, tabs, dialog, disclosure, select, slider, textarea, progress) as small local components using the same Tailwind recipes and `data-slot` convention, so markup and spacing match without pulling a headless library.

---

## 7. Typography

**Evidence:** `next/font` self-hosted `.woff2` (4 preloads + 1 lazily loaded), `*_Fallback` metric fonts, and CSS variables:

```
--font-display:    "Familjen Grotesk", "Familjen Grotesk Fallback", "Helvetica Neue", Arial, sans-serif
--font-instrument: "Instrument Sans", "Instrument Sans Fallback"
--font-jetbrains:  "JetBrains Mono", "JetBrains Mono Fallback"
```

Usage split, observed in the DOM/CSS: **Familjen Grotesk** = display/headings (h1 computed `35.8px / 38.66px`, weight 400, letter-spacing `-0.716px` ≈ `-0.02em`); **Instrument Sans** = all body and UI text (`body` computed family, buttons at weight 500); **JetBrains Mono** = numerals/meta/eyebrows (timecodes, "PRODUCT", stat labels).

**Local mapping:** vendor the same three families as local `.woff2` files (they are open-source Google Fonts) and wire them through `next/font/local`, so the desktop app needs no network for fonts.

---

## 8. Backend (not directly observable)

* **No business API surface in the client.** A scan of 23 chunks produced exactly six `/api/*` strings: four PostHog-internal (`/api/surveys/`, `/api/early_access_features/`, `/api/product_tours/`, `/api/web_experiments/`) and two app billing routes (`/api/billing/checkout?plan=…&interval=…`, `/api/billing/portal`). **OBSERVED**
* All mutations therefore run as **Server Actions** on Vercel serverless functions. **INFERRED** (strong: form encoding + zero REST surface).
* **AI:** NVIDIA Nemotron via Nebius Token Factory. **DOCUMENTED.** No model id, prompt or sampling parameter is observable.
* **Database:** not observable. **INFERRED** Postgres (Supabase/Neon) + Prisma/Drizzle.
* **Payments:** Dodo Payments merchant-of-record, redirect checkout, portal for management. **OBSERVED/DOCUMENTED.**

**Local mapping:** Server Actions → Electron IPC handlers in the main process; serverless functions → main-process modules; Postgres+ORM → **SQLite (`node:sqlite`) with explicit migrations**; Dodo → **nothing** (excluded); Nemotron/Nebius → **pluggable provider layer** (Ollama, any OpenAI-compatible endpoint, or off).

---

## 9. Video and transcripts

* **Playback:** YouTube's own embedded player, inside the app, with the source video and `startSeconds` per lesson. Thumbnails served through `next/image` from `i.ytimg.com`. **OBSERVED**
* **Transcripts:** never fetched by the browser → server-side at build time. **INFERRED**
* **No media is stored or re-hosted** by CourseIt: the data model contains `videoId` + time ranges, not files. **OBSERVED**

**Local mapping:** embed the YouTube IFrame player with `start`/`endSeconds` from the lesson row (preserves "creators keep their views" and avoids any download/re-host step); fetch metadata through the public **oEmbed** endpoint; obtain transcripts through permitted paths only — YouTube's timed-text endpoint where available, otherwise user-supplied `.srt`/`.vtt`/`.txt` import or paste. No circumventive extraction.

---

## 10. What to keep, what to replace, and why

| Keep (same technology) | Why it is safe and faithful |
| --- | --- |
| Next.js App Router, React 19, TypeScript | Directly reusable; component architecture and prop shapes match |
| Tailwind CSS v4 + the exact token set | Pixel-level visual parity is achievable; tokens are already variables |
| Base UI/shadcn-style local components, lucide, sonner, next-themes | Same markup vocabulary, same interaction states |
| next/font with the same three families | Offline-capable once vendored |
| YouTube IFrame player + time-ranged lessons | Guarantees legality and the "views stay with creators" property |
| RSC-shaped data model (`lessons[]` with `startSeconds`, `watched`, `quizDone`, `skipped`, `day`) | Preserves backend logic and UI contracts |

| Replace | Why |
| --- | --- |
| Vercel serverless + server actions | No server in a packaged desktop app → IPC in Electron main |
| Postgres + ORM | Single-user local app → SQLite with migrations; simpler, faster, portable |
| Auth.js OAuth | Personal, offline-first; no accounts required (optional local profile only) |
| Nemotron/Nebius | Requires a paid third-party key; replaced by a **provider-agnostic** AI layer with a local Ollama default |
| Dodo billing + hour quotas + tier gates | Explicitly out of scope for a personal build |
| PostHog | Personal app; no telemetry |

---

## 11. Version pinning recommendations for the local build

| Package | Pin | Rationale |
| --- | --- | --- |
| `next` | `16.x` (match target) | Keeps App Router + Turbopack behaviour identical |
| `react`, `react-dom` | `19.x` | Matches action-hook API |
| `tailwindcss` | `4.x` | v4 token syntax used by the reference CSS |
| `electron` | `37.x` (Node 22.21) | `node:sqlite` available with **zero native modules**; verified on this machine |
| `typescript` | `5.8+` | Adequate for Next 16 types |
| `fflate` | `0.8.x` | Pure-JS zip for DOCX + backup archives (no native addon) |

Deliberately **not** included: any native SQLite binding (`better-sqlite3`, `sqlite3`). Using Node's built-in `node:sqlite` removes the entire class of ABI/rebuild/installer failures that destroys Electron+SQLite projects on user machines. This was verified concretely in this session:

```
$ ELECTRON_RUN_AS_NODE=1 electron -e "const s=require('node:sqlite'); ..."
node 22.21.1 electron 37.10.3
sqlite ok { a: 42 }
```

---

## 12. Confidence statement

* **High confidence:** Next.js 16.5.0, React 19, Turbopack, Tailwind v4, Base UI/shadcn, lucide, sonner, next-themes, next/font families, Auth.js providers, Dodo billing endpoints, PostHog proxy, Vercel hosting, YouTube player + time-ranged lesson model, the exact colour tokens in both themes, the course/lesson/plan data shape.
* **Medium confidence (inferred):** Postgres + Prisma/Drizzle; TypeScript; server-action-only mutation surface; transcript fetching at build time.
* **Unknown:** model ids/prompts, transcript acquisition internals, DB schema/table names, `/admin` behaviour, quiz/placement authoring constraints, exact generation chunking strategy.
