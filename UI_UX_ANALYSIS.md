# UI_UX_ANALYSIS.md

Visual language, layout system, components and state design of CourseIt, measured from the live DOM and the shipped CSS. This is the specification the local desktop app follows so it reads like the same product without copying its brand assets.

---

## 1. Design character

The product is **editorial and quiet**, not "SaaS dashboard". Three decisions carry that impression:

1. **A near-paper background** (`#fcfcfa`) with **near-black green ink** (`#0f1611`) — warm, low-chroma, almost print-like.
2. **Display type at body weight.** The h1 is 35.8 px with `font-weight: 400` and `letter-spacing: -0.716px`. There is no bold hero screaming; authority comes from size and tightness, not weight.
3. **A single olive/lime accent** used sparingly (primary buttons, active tab underlines, "known" chips, small numerals). Charts and secondary accents are muted (`#445eb2`, `#e6a26c`, `#caa2a4`).

Emphasis inside headings is achieved with an `<em>` that renders in the accent/italic treatment, not with a coloured span — observed in the hero ("…a course you *actually finish.*") and section headings ("Everything you need to *finish that 6-hour playlist.*").

---

## 2. Colour system

Three tiers: palette → semantic → utilities. All values measured from computed styles and the CSS custom properties.

### Light (default on this client)

| Semantic | Palette var | Value |
| --- | --- | --- |
| `--background` | `--paper` | `#fcfcfa` |
| `--card` | `--surface` | `#ffffff` |
| `--foreground` | `--ink` | `#0f1611` |
| `--muted-foreground` | `--ink-soft` | `#4c4c3d` |
| `--muted` | `--muted` | `#f1f2ea` |
| `--border` | `--line` | `#0f161117` |
| `--primary` | `--moss` | `#4b5e1e` |
| `--primary-foreground` | `--on-moss` | `#f6f8ec` |
| `--accent` | `--lime-soft` | `#e4e9c6` |
| `--accent-foreground` | `--pill-ink` | `#0f1611` |
| `--ring` | `--dusk` | `#445eb2` |

### Dark (`html.dark`)

| Semantic | Value |
| --- | --- |
| `--paper` | `#0e1311` |
| `--surface` | `#161d18` |
| `--ink` | `#f1f3ea` |
| `--ink-soft` | `#b3b7a3` |
| `--muted` | `#1c231e` |
| `--line` | `#f1f3ea1c` |
| `--moss` | `#b8c460` |
| `--lime-soft` | `#283117` |
| `--on-moss` | `#0f1611` |
| `--pill-ink` | `#e4e9c6` |
| `--dusk` | `#7d93e0` |

Charts: `--chart-1 --moss`, `--chart-2 --dusk`, `--chart-3 --peach`, `--chart-4 --lime`, `--chart-5 --rose`.

**Semantic inversion note.** In light mode primary is the *dark* olive and the accent is the pale lime; in dark mode they swap roles. A naive "dark = invert" implementation gets this wrong; the local build uses the exact pairs above.

---

## 3. Typography

| Role | Family | Observed usage |
| --- | --- | --- |
| Display | **Familjen Grotesk** | h1/h2/h3, section headings, stat numerals, logo wordmark |
| UI / body | **Instrument Sans** | paragraphs, buttons (weight 500), labels, nav, lesson titles |
| Mono / meta | **JetBrains Mono** | timecodes (`3:12`, `0:42`), eyebrows (`PRODUCT`, `PLAYLISTS UP TO 30 HOURS`), small caps-ish labels |

Sizes come from v4 `--text-*` token pairs:

```
--text-xs:   .75rem   line-height calc(1 / .75)      = 16px
--text-sm:   .875rem  line-height calc(1.25 / .875)  = 20px
--text-base: 1rem     line-height calc(1.5 / 1)      = 24px
```

Measured headline: `font-size: 35.8px; line-height: 38.66px; letter-spacing: -0.716px; weight 400` at desktop; `35.2px / 36.96px / -0.704px` at 390 px width — i.e. a fluid size (`clamp`) between roughly 35 and 36 px for h1 in this hero, not a dramatic scale-down.

Letter-spacing ≈ `-0.02em` on display text is load-bearing for the look; without it Familjen Grotesk reads generic.

Root font size is `16px`; `html` carries `h-full antialiased` plus next/font CSS-variable classes and the theme class (`… light`).

---

## 4. Shape, spacing, elevation

| Property | Observed |
| --- | --- |
| Card radius | **22px** |
| Input / panel radius | `--radius: .75rem` (12px), `--radius-md: calc(var(--radius) * .8)` |
| Button radius | **fully rounded** (computed ≈ 2.68e7 px → `rounded-full`) |
| Small chips/pills | 6–10px (from the radius histogram: `3px, 6px, 8px, 10px, 14px, 22px`) |
| Card padding | **26px** |
| Card border | `1px solid rgba(15,22,17,0.09)` (= `--line`) |
| Card shadow | **none observed** — depth comes from the 1px translucent border on white, not shadow |
| Header height | **60px**, sticky |
| Page top padding | **80px** (clears the sticky header), 24px sides |
| Content width | fluid with a central max-width; cards measured 327px at a 375px body → single column with ~24px gutters |

**Rule for the local build:** `border`, not `box-shadow`, for cards. Hover states use `hover:bg-muted` (a 1-step tonal shift), not elevation.

---

## 5. Component inventory (all observed)

| Component | Evidence / behaviour |
| --- | --- |
| Sticky header | 60px; wordmark "Course It" (two-tone), nav links (Features / Courses / How it works / Pricing), theme toggle, primary CTA "Start learning" |
| Theme toggle | icon-only round button, `lucide-sun` hidden in dark + `lucide-moon` hidden in light (swap, not morph) |
| Primary button (pill) | `bg-primary text-primary-foreground rounded-full font-medium` with `active:not-aria-[haspopup]:translate-y-px` press feedback |
| Secondary/ghost button | `bg-transparent text-foreground shadow-[inset_0_0_0_1px_var(--line)] hover:bg-muted` — a hairline inset ring instead of a border |
| Icon button | `size-11 rounded-full`, same inset ring |
| Tabs (segmented) | `role="tablist"` + `role="tab"` + `aria-selected`; used for **Lesson format: Video / Article** and for **Day 1 / Day 2** plan tabs |
| Segmented control (pace) | four pill buttons 30/60/90/120 with `aria-pressed`; selected = filled primary |
| Card (feature demo) | white surface, 22px radius, 26px padding, hairline border; contains a mini live demo, not an illustration |
| Course tile | thumbnail (YouTube, via image optimiser) + duration badge + title + channel + "added by" + "N learning" |
| Lesson row | number + title + one-sentence objective + duration; entire row is a link; hover raises contrast |
| Disclosure | native `DisclosureTriangle` for "Full course outline (14 lessons)" — progressive detail, not a separate page |
| Breadcrumb | Course library → Programming → This course |
| Toast | **sonner**, mounted once in the shell (`Toaster`), `alt+T` to focus the notification region |
| Badge/chip | `Known` / `To learn` state chips; duration badges (`3h 10m`, `8 lessons`) |
| Callout banner | placement CTA: sentence + inline link-button |
| Stat block | big numeral (display) + label + sub-line; six of them on the homepage |
| Empty/placeholder | course cards in build state (`ready:false`) render generating affordances rather than disappearing |

---

## 6. Page-level composition

### Marketing home
1. Hero: eyebrow ("NVIDIA Inception program member"), h1 with italic emphasis, one-line sub, two CTAs.
2. Numbers band (6 stats + "counted live…" footnote).
3. Feature grid: 6 cards, each a **working micro-demo**. This is the most distinctive UX idea on the site: the marketing page *is* the product tour, with real clicks (tabs, pace buttons, notes list).
4. Popular courses (6 tiles + "All courses").
5. How it works (3 numbered steps).
6. Testimonials (figure/blockquote/figcaption with "FINISHED: <course> · N DAYS").
7. Final CTA + footer with product/company/legal columns, "Videos play in YouTube's own player. Creators keep their views."

### Course page (public)
1. `sectionheader`: channel · duration · N lessons, then h1 (the video title, in italic emphasis), and a "Course options" icon button.
2. Placement callout + **Take the placement test**.
3. **The plan**: "2 days at 90 min a day", day tabs, day panel header "8 lessons · 1h 43m · Today", then the ordered lesson list with objective summaries and per-lesson durations.
4. **About this course**: generated description ("A free 14-lesson course built from Dave Ebbelaar's 3h 10m of YouTube video…"), "Taught by … on YouTube", outline disclosure.
5. Breadcrumb above the about block.
6. JSON-LD (`Course`, price 0, `syllabusSections`) for search engines.

Strikingly, the **plan comes before the syllabus**. The product's bet is that "what you do today" beats "everything in the course". The local app preserves that ordering.

### Login
Eyebrow → heading ("Pick up where you left off.") → sub ("Your streak, your plan and your notes are waiting.") → three OAuth buttons → consent line. No email field, no password.

---

## 7. Motion

* 7 `@keyframes` in 106 KB of CSS — motion is sparse and purposeful.
* Buttons: `transition-all` + `active:translate-y-px` (1px press), `focus-visible:ring-3 ring-ring/50` (3px focus ring in `--dusk`).
* Theme changes use `disableTransitionOnChange` so the palette swap is instant rather than animated through intermediate colours.
* Tabs switch content without sliding panels.
* Respect `prefers-reduced-motion` in the local build (the reference does not appear to special-case it — an improvement, not a deviation).

---

## 8. Accessibility observations

Good: real landmarks (`banner`, `main`, `contentinfo`, `nav[aria-label="Main"]`, `nav[aria-label="Topics"]`), `role=tablist/tab/tabpanel` with `aria-selected`, `aria-pressed` on the pace control, `figure/figcaption` for testimonials, `sectionheader` on the course header, disclosure via a native `<details>` control, focus-visible rings on every interactive element, `alt` text on the badge images, `Permissions-Policy` disabling camera/mic/geo.

Gaps worth fixing locally: icon-only theme toggle relies on its `aria-label` ("Toggle light and dark theme") — fine, but the swap between sun/moon should also expose `aria-pressed`; decorative stat numerals are plain `StaticText` with `InlineTextBox` splitting that screen readers may read awkwardly; long lesson objective sentences are truncated with ellipsis and no `title`/full-text affordance on the tile.

---

## 9. Responsive behaviour (measured)

At **390 × 844**:
* Header stays 60px; **primary nav is `display:none`** (collapsed pattern).
* Body width 375 (scrollbar-less measurement), `scrollWidth 375`, **no horizontal overflow**.
* Cards go single-column, 327px wide, 26px padding, 22px radius.
* h1 35.2px / 36.96px — headline scale barely changes from desktop (the fluid range is narrow).
* Stats and feature cards stack; the pace segmented control stays on one row.

**Honest limitation:** only two widths were measured (≈390 and ≈430 CSS px). Intermediate breakpoints, the collapsed-nav interaction, and tablet layout were **not** exercised. The local build defines its own explicit breakpoints (`< 720px` single column, `720–1024` two column, `> 1024` sidebar + content) rather than guessing at the reference's exact values.

---

## 10. Translation to the desktop app

| Reference | Local implementation |
| --- | --- |
| Tokens above | `@theme` block in Tailwind v4 with the same variable names |
| 60px sticky header | Electron title-bar-safe header, `-webkit-app-region: drag`, custom window controls |
| Next.js `<Link>` | hash router view switch (no server), same visual affordances |
| `hover:bg-muted` | identical utility |
| sonner `Toaster` | same, mounted once in the shell |
| lucide icons | same set (`sun`, `moon`, `play`, `check`, `clock`, `book-open`, `list-checks`, `chart`, `settings`) |
| YouTube IFrame | same, with `start`/`end` per lesson |
| `<Image>` optimiser | plain `<img>` with `loading="lazy"` + a thumbnail placeholder |
| Marketing hero | **Welcome screen**: same headline grammar ("Turn any YouTube video into a course you actually finish."), same eyebrow, same two CTAs ("Paste a link" → input focus), one feature row rather than six animated demos |
| Feature cards as demos | Dashboard cards that show **real** data (today's plan, streak, weak topic), because faking demos in a personal app would be dishonest |

**Screens to build (16) mapped to reference surfaces:** Welcome (hero), Dashboard (`/dashboard`), Create course (`/new`), Video import + Playlist import (one screen, two modes), Processing (build state, `building:true`), Library (`/library`), Course detail (`/courses/<slug>`), Learning (`/courses/<slug>/<n>`), Lesson notes (Article tab), Quiz (end-of-lesson), Placement test (`/build/<slug>/test`), Planner (The plan + day tabs), Progress analytics, Settings, Local data management, plus Roadmaps.

---

## 11. Do-not-copy list

* CourseIt wordmark, "Course It" two-tone logo, NVIDIA Inception badge, testimonial text/names, and all marketing copy.
* The exact course catalogue and community content (it belongs to its authors).
* PostHog, the hour-meter, plan tiers, "Get Pro", checkout, billing portal.
* Any hosted enrolment/share mechanics.

What is reused is the **design language** (tokens, type scale, spacing, interaction patterns) and the **product mechanics** (plan-first course page, Video/Article lesson format, replay-the-moment quiz, pinned notes) — both reimplemented from observation, not from source.
