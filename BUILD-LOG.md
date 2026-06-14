# BUILD-LOG — `feat/showcase-suite`

Handoff log for the showcase suite (BUILD-FEATURES.md). Branch off `dev`; **not merged** — owner reviews on the Vercel preview and merges selectively.

**Operating rules honored:** branch-only (never `main`/`dev`); additive & isolated (no behavior change to the agent loop, channel service, fire path, attribution, reducer, receipts, learnings, or channel recommendation); one feature at a time, each `tsc`/lint/tests green before the next; no secrets (env by name only); existing design system reused; no browser storage.

> **Pre-existing lint baseline (NOT introduced by this branch):** the repo already reports 1 error (`react-hooks/set-state-in-effect` in `src/hooks/use-campaign-funnel.ts`) + 2 unused-var warnings (`src/components/analytics-view.tsx`, `src/lib/agent/opportunities.ts`). Those files are outside this work and in the protected fire-path/agent areas, so I did not touch them. I lint my own changed files in isolation and confirm they're clean per feature.

> **Live-DB note:** all code/types/tests build and pass without Postgres. Items needing the live Supabase data to *verify numbers* are flagged "needs live-DB verification" below for the owner's hotspot session. DB host is masked in any output.

---

## Feature 1 — Dynamic, stateful dashboard opportunities ✅

**What:** replaced the static-feeling dashboard opportunity cards with DB-grounded, **stateful** ones that flip `open → in progress → addressed` once a matching campaign is fired. Mirrors the `learnings.ts` / `learnings-data.ts` split.

**Files added**
- `src/lib/opportunities.ts` — PURE core: `Opportunity`/`OpportunityMetric`/`OpportunityCampaignSignal` types, `computeOpportunities(metrics, campaigns)`, `OPPORTUNITY_WINDOW_DAYS=14`. Maps 5 candidate kinds → title/description/metrics/prompt; derives status from recent campaigns; sorts open→addressed. Imports only `inr` (no DB) → unit-testable.
- `src/lib/opportunities-data.ts` — DB loader `getOpportunities()`. Reuses `previewSegment()` (does NOT fork it) for the 5 segment metrics + queries the `Campaign` table for recent acted-on campaigns; parses each campaign's targeted personas via `SegmentFilterSchema`. Thresholds: `DORMANT_MIN_LTV=10000`, `DISCOUNT_INACTIVE_DAYS=45`, `LOYAL_MIN_ORDERS=4`.
- `src/app/api/opportunities/route.ts` — `GET` → `getOpportunities()` (force-dynamic, nodejs).
- `src/lib/opportunities.test.ts` — 6 tests: count>0 filtering + real-number formatting, open→in_progress→addressed transitions, COMPLETED-beats-SENDING, ignores PROPOSED/FAILED/out-of-window/wrong-persona, sort order, empty input.

**Files changed**
- `src/app/page.tsx` — repointed the opportunities import from `@/lib/agent/opportunities` to the new `@/lib/opportunities-data`; render now shows `segmentLabel`, `metricPrimary · metricSecondary`, a status badge (In progress / Addressed), and an **"Ask Loop →"** button (open cards only) that deep-links to `/loop?prompt=<suggestedPrompt>`. Addressed cards are de-emphasized. Added an empty state. `getOpportunities()` is wrapped in `.catch(() => [])` so a DB hiccup can't blank the dashboard.

**Isolation note:** the old `src/lib/agent/opportunities.ts` (in the protected `lib/agent/*`) is **left untouched** — it's simply no longer imported by the dashboard. Not deleted, to keep `lib/agent/*` behavior-identical. It's now dead-as-imported; owner may remove it post-merge if desired.

**Status-derivation rule (documented):** a campaign "acts on" an opportunity only if it's within 14 days, is not `PROPOSED`/`FAILED`, and its `segmentSnapshotJson.personas` includes the opportunity's persona. `COMPLETED` → addressed; `APPROVED`/`SENDING` → in progress; else open.

**Verify on preview**
- Cards show real numbers; counts/₹ match `/customers` + `/analytics` for the same segments. *(needs live-DB verification — confirm the exact counts against production.)*
- Fire a campaign for a segment (e.g. dormant) → reload `/` → that card flips to **In progress**, then **Addressed** after it completes.
- "Ask Loop →" on an open card deep-links to `/loop?prompt=…` and prefills the agent (ties into Feature 2.3).
- No opportunities → friendly empty state, no crash.

**Green:** `tsc` clean · 54/54 tests pass (+6) · Feature-1 files lint-clean.

---

## Feature 2 — First-load showcase + guided tour + discovery hooks ✅

**What:** the dashboard now announces that Loop is an AI product and actively drives discovery of the agent and the Content Studio, with a replayable guided tour and chip-driven prefill on `/loop`.

**Files added**
- `src/components/capability-hero.tsx` — **2.1** dismissible first-load hero ("Loop — your AI marketing co-pilot") + 3 capability tiles that link to `/loop`, `/campaigns`, and `/campaigns/new#content-studio` (the Content Studio section). Dismiss is React state only (no storage); when dismissed it collapses to a slim bar that still offers the tour. Hosts the tour state.
- `src/components/guided-tour.tsx` — **2.2** self-built 5-step stepper on the existing `Dialog` (no tour library). Steps mirror propose → approve → execute → attribute → learn, each with a deep link. Back/Next/Done + step dots; `motion-reduce` guards respect reduced motion.

**Files changed**
- `src/app/page.tsx` — renders `<CapabilityHero />` at the top of the dashboard.
- `src/components/chat-panel.tsx` — **2.3**: `?prompt=` (via `initialPrompt`) now **prefills** the input and focuses it (was auto-send); starter chips updated to the spec's examples and now **prefill** the input on click (no manual typing). The agent loop itself (`lib/agent/*`) is untouched — only this presentational component changed.

**Decisions (documented)**
- **Tour is button-triggered, not auto-popped.** "Once per session" tracking would need browser storage (forbidden by the rules), and a modal on every reload would violate "never blocking." So the hero is the always-present first-load announcement, and the tour opens from the hero's "Take the tour" / the collapsed bar's "How it works" buttons — visible and replayable, never intrusive.
- **`?prompt=` prefills (not auto-sends)** per spec 2.3 — the marketer reviews the prefilled prompt and hits send. This is a UX change to `chat-panel`, not to the agent.
- **Feature 2.4 (the `/campaigns/new` "Generate creative in the Content Studio" nudge)** is delivered together with Feature 3, since it lives in the same builder file as the Studio section — avoids editing `campaigns/new` twice and keeps the nudge adjacent to its target. The dashboard-side discovery (the Content Studio hero tile) ships here in Feature 2.

**No new pure logic → no new unit tests** for Feature 2 (it's presentational); all 54 existing tests stay green.

**Verify on preview**
- First load: hero communicates what Loop is; 3 tiles link correctly (the Studio tile lands on the builder's Studio section once Feature 3 is in).
- "Take the tour" / "How it works" opens the 5-step modal; Back/Next/Done work; deep links navigate and close it; dismissing the hero leaves the slim "How it works" bar.
- `/loop?prompt=…` prefills + focuses the input (no auto-send); starter chips prefill on click.
- Responsive at 390 / 768 / 1280; reduced-motion respected; nothing blocks normal use.

**Green:** `tsc` clean · 54/54 tests pass · Feature-2 files lint-clean.

---

## Feature 3 — AI Content Studio ✅

**What:** chip-driven, on-brand creative generation behind a provider interface (mirrors `lib/llm`). Surfaced inside the campaign builder **and** as a standalone `/studio` page + a dashboard hero tile, so it's discovered. Images come from a curated, honestly-labelled library; missing files degrade to a placeholder.

**Files added**
- `src/lib/content-studio/types.ts` — `CreativeBrief`, `GeneratedCreative`, `ImageProvider` interface (per spec; `CreativeBrief` adds an optional `nonce` for "Show another" rotation / model seed — documented superset).
- `src/lib/content-studio/library.ts` — `CREATIVE_LIBRARY` manifest + **pure** matcher (`scoreCreative`, `rankCreatives`, `selectCreative`): theme(4) → persona(2) → channel(1), deterministic generic fallback + nonce rotation. No DB/fs → unit-testable.
- `src/lib/content-studio/library-provider.ts` — `LibraryImageProvider` (LIVE) → returns `source:"library"`, caption, altText, promptUsed.
- `src/lib/content-studio/model-provider.ts` — `ModelImageProvider` stub that throws `"image model not configured"` (mirrors the Anthropic LLM stub).
- `src/lib/content-studio/index.ts` — `getImageProvider()` selected by `IMAGE_PROVIDER` env (default `library`), cached like `getProvider()`.
- `src/lib/content-studio/library.test.ts` — 6 tests: exact match, persona/channel fallback, channel-only, rotation, generic fallback, score weighting.
- `src/app/api/studio/generate/route.ts` — `POST` (zod-validated brief) → `getImageProvider().generate()`; 503 + honest message if a provider stub throws.
- `src/components/content-studio.tsx` — the chip-driven panel (`ContentStudio`) + reusable `CreativeThumb` (onError placeholder). Audience + Channel chips (single-select, no typing), Generate, output card with caption + **honest badge** + Show another + Use this + visual-only thumbs.
- `src/app/studio/page.tsx` — standalone `/studio` (no `onUse` → no "Use this").

**Files changed**
- `src/app/campaigns/new/page.tsx` — **3.4**: Content Studio section under the message field (anchor `id="content-studio"`) with the nudge "Add on-brand creative — let Loop generate it." Chips pre-select from the builder's channel + single persona. "Use this" sets a `creative` state shown in the live preview via `CreativeThumb`.
- `src/components/capability-hero.tsx` — Content Studio hero tile now links to `/studio`.
- `src/components/sidebar.tsx` — added a **Studio** nav item; added `LogoMark` (renders `/loop-logo.svg`, falls back to the ∞ text mark) in the desktop/drawer brand + mobile top bar.
- `README.md` / `AI-WORKFLOW.md` — **3.6** one-line honesty note: images are a curated on-brand library; a real model swaps in behind `ImageProvider`.

**Decisions (documented)**
- **"Use this" is presentation-only.** `createCampaign` / `/api/campaigns` don't accept an image, and the spec forbids a risky migration. The chosen creative is held in builder state and shown in the preview, but **not persisted** on the campaign. *Follow-up (optional):* add a nullable `Campaign.creativeJson` (imageUrl + caption + source) column + thread it through `createCampaign` and the campaign detail view. Not done here to keep the working pipeline untouched.
- **`CreativeBrief.nonce`** added as an optional field for rotation — keeps the single `generate(brief)` interface uniform and is a valid model seed later.

### ⚠️ Assets the owner must supply (drop in, no code change needed)
**Images → `apps/crm/public/content-studio/`** (placeholder shows until present; tags must match `library.ts`):

| File | Theme | Persona | Channels |
|---|---|---|---|
| `winback-vip-01.png` | winback | DORMANT | WhatsApp, RCS |
| `highspender-01.png` | loyalty | HIGH_SPENDER | RCS, WhatsApp |
| `new-2nd-purchase-01.png` | new | NEW | WhatsApp, Email |
| `festive-01.png` | festive | (any) | WhatsApp, RCS, Email |
| `discount-01.png` | discount | DISCOUNT_HUNTER | SMS, WhatsApp |
| `dormant-rcs-01.png` | winback | DORMANT | RCS |

(Also listed in `apps/crm/public/content-studio/README.md`. Suggested ~1024px, 4:3 or square, PNG.)

**Logo → `apps/crm/public/loop-logo.svg`** (or `.png` — update the `src` in `sidebar.tsx`'s `LogoMark` if not SVG). Until present, the sidebar shows the ∞ text mark.

**Verify on preview**
- `/campaigns/new`: Content Studio section is visible + inviting; chips pre-select from the chosen channel/persona; Generate shows on-brand creative (or placeholder until PNGs land); "Show another" rotates; honest badge present; "Use this" attaches it to the live preview.
- Standalone `/studio` works (from the dashboard tile + sidebar **Studio**).
- Missing image files → tasteful placeholder, never a broken image; responsive at 390 / 768 / 1280.
- `ImageProvider` interface + library provider + model stub exist and are typed; `IMAGE_PROVIDER=model` returns the honest 503.

**Green:** `tsc` clean · 60/60 tests pass (+6) · Feature-3 files lint-clean (project lint baseline unchanged: 1 pre-existing error + 2 pre-existing warnings, all in untouched files).

---

## Logo (all features)
Sidebar/header renders `apps/crm/public/loop-logo.svg` with a ∞ text fallback (`sidebar.tsx` → `LogoMark`). Drop the file in; no code change needed (use `.svg`, or change the extension in `LogoMark` for `.png`).

## Branch / merge
On `feat/showcase-suite` (off `dev`). **Not merged** — `main`/`dev` untouched. Pushed for a Vercel preview. Owner reviews and merges selectively. The spec file `BUILD-FEATURES.md` and prior root docs (`BUILD-PLAN-*`, `PROJECT-REPORT.md`, `campaigns-backup-*.json`) are intentionally left untracked.

---
---

# POLISH SUITE — `feat/ui-polish` (off `feat/showcase-suite`)

Per `BUILD-POLISH.md`. **Not merged.** One cohesive **violet** palette; lavender radial background; consistent card depth; mobile works at 390px.

## Part C prep — integrate + re-theme the pasted components ✅

Owner dropped 5 real component files into `src/components/ui/`. Handled before wiring:

- **Installed deps:** `date-fns@4.4.0`, `date-fns-tz@3.2.0` (git-hub-calendar needs `date-fns`).
- **`spotlight-card.tsx` (GlowCard)** — **re-themed purple-only**: removed the rainbow `glowColorMap` (blue/green/red/orange); locked hue to violet (`base 280`, spread toned to 110 so it never drifts off-violet); dropped `--bg-spot-opacity` to 0.08 + brightness 2→1.3 for a subtle sheen; **disabled the pointer glow on touch + reduced-motion**; content-sized (removed the forced portrait `aspect-[3/4]`/sizeMap); fixed 2 type errors (CSS-props object typing).
- **`git-hub-calendar.tsx`** — **re-themed to the violet scale** `["#f3f0ff","#ddd6fe","#c4b5fd","#a78bfa","#7c3aed"]` (GitHub greens rejected); `text-gray-500`→`text-muted-foreground`, invalid `mt-5.5`→`mt-6`; removed the needless prop-mirror `useState`/`useEffect` (fixed its type bug **and** avoided the `set-state-in-effect` lint error — reads `data` directly).
- **`pagination.tsx`** — already reuses the app's `Button`/`buttonVariants` (no duplicate design system); clean. Violet active state applied at integration (C5).
- **`app-background.tsx`** — the pasted file was the **rejected YELLOW** glow (`#FFF991`); **replaced** with the spec's lavender radial `AppBackground` (violet `#ede9fe`), `fixed -z-10 pointer-events-none`.

### ⚠️ `calendar.tsx` — NOT integrable as supplied (needs owner action)
The pasted `calendar.tsx` (a heavy date **+ time + timezone** range picker, ~29KB) imports **four sibling files that were never supplied** — `@/components/ui/button-1`, `material-1`, `select-1`, `use-click-outside` — **and** has its own type errors (it's built for a geist/"shugar" `Input` with `onChange(value:string)`, plus string/number mismatches). It cannot compile or be re-themed in place. To keep `tsc` + lint clean it's **excluded** in `tsconfig.json` and `eslint.config.mjs` (with comments). **C4 is delivered with the app's existing primitives instead** (violet date-range filter + presets, wired to filters) — which also avoids importing the parallel geist design system the spec warns against. *To use the real `calendar.tsx`:* supply the 4 missing files (+ a compatible geist `Input`), then I can swap it in and re-theme its blue `--ds-*` "today"/focus tokens to violet.

**Green:** `tsc` clean · lint baseline unchanged (3 pre-existing problems, untouched files) · 60/60 tests pass.

## Part A1 — mobile fixes ✅
- **Sidebar drawer** (`sidebar.tsx`): added body scroll-lock while open, focus the close button on open, Escape-to-close, and `role="dialog" aria-modal` on the panel. Hamburger toggle / backdrop-tap / link-tap close were already wired and kept.
- **Loop launcher** (`floating-loop.tsx`): hardened for touch — explicit `type="button"`, dynamic `aria-label` + `aria-expanded`, `touch-manipulation`, Escape-to-close, and bumped to `z-[60]` so it sits above content and the mobile top bar.
- **Logo on mobile**: the mobile top bar + drawer header use the shared `LogoMark` (from the showcase logo work) — single mark per surface, sized (h-7/h-8), text/∞ fallback; not duplicated or oversized.
- **390px overflow audit (code-level):** no uncapped fixed-width offenders in active code — `layout` is `max-w-[1440px]`, `floating-loop` is `max-w-[calc(100vw-2.5rem)]`, `learnings-panel` scrolls (`overflow-x-auto`). Long tables (customers/analytics) get overflow handling in B1/C5. *Needs a 390px preview pass to confirm the drawer + launcher behaviours on a real device.*

**Green:** `tsc` clean · lint baseline unchanged · 60/60 tests pass.

## Part A2 — dashboard opportunities (fresh & forward-looking) ✅
- **Pure selector** `selectDashboardOpportunities(all, max=2)` in `lib/opportunities.ts`: `open` only, highest ₹ value first, capped at 2. Added `value` (raw ₹) to the `Opportunity` type for ranking. (`computeOpportunities` unchanged otherwise; reused, not forked.)
- **Dashboard** (`app/page.tsx`): the opportunities block is now a **compact ≤2-card strip** of the freshest OPEN opportunities titled "An opportunity to act on now", with a de-emphasized **"Previously spotted →"** link to `/opportunities`. No addressed/in-progress items on the dashboard. Calm empty state ("You're all caught up…") when nothing's open. Stats KPI grid + persona distribution now sit higher / aren't pushed down by an opportunities wall.
- **New `/opportunities` page**: full history — an "Open — act on these now" grid + a "Previously spotted" grid (in-progress + addressed with their states). Reuses the shared `OpportunityCard`.
- **`components/opportunity-card.tsx`**: extracted the card markup (was inline in the dashboard) so the dashboard strip + the history page render identically. Removed now-unused `Button`/`Badge`/`cn` imports from the dashboard.
- **Tests:** +4 — selector returns open-only/max-2/highest-value-first; never surfaces addressed/in_progress; empty when nothing open; `value` carried.

**Verify on preview:** dashboard shows ≤2 fresh open cards + prominent stats; firing a campaign moves that card off the dashboard and onto `/opportunities` as in-progress→addressed; numbers match `/customers` + `/analytics` *(needs live-DB verification)*; empty state when all addressed.

**Green:** `tsc` clean · lint baseline unchanged · 64/64 tests pass (+4).

## Part B1 — depth & separation ✅
- **Mounted the lavender `AppBackground` once** in `app/layout.tsx` (fixed, `-z-10`, pointer-events-none) — every page now gets the subtle violet wash; content/sidebar backgrounds are transparent/`bg-card/60` so it shows through, and opaque white cards lift off it. Text stays near-black on near-white → AA.
- **Consistent card depth:** the shared `Card` now uses a soft two-layer shadow (`0 1px 2px / 0 10px 28px -14px`, ~0.04/0.12 alpha) + the existing 1px border + `rounded-xl`. One change → uniform depth across dashboard, analytics, campaigns, customers, loop, studio (fixes "too plain / not separated").
- Typography hierarchy already runs on one scale via `PageHeader` (page title) → section headers → `CardTitle`/`font-medium` → body; left as-is to avoid churn.
- **Palette tokens used:** `--primary` (violet), `bg-card`, `--border`, lavender `#ede9fe`.

**Verify on preview:** every page reads as distinct white panels floating on a faint violet wash; no flat-white sheet; contrast AA at 390/768/1280.

**Green:** `tsc` clean · lint baseline unchanged · 64/64 tests pass.

## Part B2 — per-page first-time hints ✅
- `components/page-hint.tsx`: `PageHintProvider` (session-scoped `Set` of dismissed keys — **no browser storage**, lives in the root layout so it persists across navigations → "once per session") + `PageHint` (dismissible tip banner; when dismissed collapses to a small **"?" Tip** replay button). Entrance only under `motion-safe` (reduced-motion respected).
- Mounted the provider in `app/layout.tsx` around the content.
- Added an action-oriented `PageHint` to **dashboard, customers, campaigns, analytics, loop, studio** (top of each page) pointing at that page's primary action.

**Verify on preview:** first visit to each page shows its tip once; dismiss hides it (stays hidden across navigation that session); the "?" replays it; never blocks; reduced-motion = no entrance animation.

**Green:** `tsc` clean · lint baseline unchanged · 64/64 tests pass.

## Part B3 — Content Studio rebuild (two tabs) ✅
- **`components/content-studio.tsx` rebuilt**: segmented **Generate Text | Generate Image** tabs (existing `Tabs` primitive), shared **Channel** chips + **Target Audience** tags (High Spender / Dormant / New / Discount Hunter / Brand Loyal / Festive — tap to set, no typing). Two-column on desktop (controls left, preview right), stacked on mobile.
  - **Text tab:** optional instruction field → `POST /api/studio/text` → reuses the agent's `draft_message` capability (no fork). Result has Copy + "Use in campaign".
  - **Image tab:** optional prompt + an **upload control** (JPG/PNG, reference-only object URLs in state — prototype, not persisted) + audience tags drive the library match. **Prominent honest banner** ("Prototype — served from Loop's curated on-brand library… generated live by an image model in production"). Result has Download, "Use in campaign", thumbs (visual). Truthful "Loop library · 6 on-brand assets".
- **Fixed the "Show another" repeat bug:** `selectCreative` now rotates over the **full library ranked best-first** (was: top tier only), so each tap yields a distinct creative across themes. Test updated (6 distinct over 6 nonces, wraps).
- **New route** `app/api/studio/text/route.ts` (reuses `TOOLS.draft_message.run`). **Builder** passes `onUse` (image → campaign creative) **and** `onUseText` (copy → message template).
- Placement unchanged: `/studio`, dashboard tile, and embedded in `/campaigns/new` (pre-selects the builder's channel/persona).

**Verify on preview:** both tabs generate; audience+channel tap-driven; "Show another" varies; honest banner visible; copy/use/download work; stacks at 390px. Text + image generation work offline (draft is deterministic; images are the library) — no live-DB needed.

**Green:** `tsc` clean · lint baseline unchanged · 65/65 tests pass (+1).

## Part C1 + C2 — lavender background + spotlight (sparingly) ✅
- **C1:** `AppBackground` (lavender radial) mounted once in the root layout — done in B1.
- **C2:** the re-themed purple-only `GlowCard` is applied to **two hero moments only** — the dashboard **capability hero** and the **"What Loop learned"** panel — kept sparing per the spec (every other card stays the calm standard style). The glow is disabled on touch + reduced-motion; cards keep the consistent card shadow so they sit in the same depth system.

**Verify on preview:** on desktop, moving the pointer gives a subtle violet sheen on the hero + learnings card only; no glow on touch/reduced-motion; no pointer-event trapping over the buttons/links inside.

**Green:** `tsc` clean · lint baseline unchanged · 65/65 tests pass.

## Part C3 — activity calendar (violet, real data) ✅
- `lib/activity-data.ts`: `getDeliveryActivity()` aggregates **real communications per day** over the last 365 days into `{date,count}[]` (no fabricated data).
- Re-themed `git-hub-calendar.tsx` (violet scale done in prep) — removed its self-border so it sits inside the app Card; `w-max` root so it scrolls horizontally on mobile.
- **Dashboard:** new **"Delivery activity"** Card wrapping `<GitHubCalendar data={activity}/>` in `overflow-x-auto`. Fed via the dashboard `Promise.all` with `.catch(() => [])` (empty quiet grid if the DB hiccups).
- **Metric note:** counts are real comm volume; the fixed color buckets saturate on heavy fire-days (dark cells on active days, light otherwise) — honest heatmap behaviour; the tooltip shows the true count. *(needs live-DB verification — confirm the per-day counts against production.)*

**Verify on preview:** dashboard shows a violet year heatmap of delivery cadence; scrolls on mobile (390px); "Less/More" legend reads violet.

**Green:** `tsc` clean · lint baseline unchanged · 65/65 tests pass.

## Part C4 — date-range filter ✅
- **`components/date-range-filter.tsx`**: violet preset chips (All time / 7 / 14 / 30 days / This month) → `onChange(range)`. Native `Date` math, no popover → robust at 390px, one cohesive design system.
- **`components/campaigns-list.tsx`** (client): the campaigns table + the filter; **client-side filters the already-loaded list by created date** (presentational filter — no change to the data query, lower risk). Shows "N of M". `app/campaigns/page.tsx` serializes `createdAt` → ISO and renders `<CampaignsList>`.
- **Chosen approach (documented):** wired to the **Campaigns list** by created date (a spec-offered target), client-side. **Did NOT use the pasted `calendar.tsx`** — it isn't integrable (missing sibling deps + geist-Input type errors, see Part C prep). Presets cover the spec's required ranges; a full calendar popover can replace this once `calendar.tsx`'s deps are supplied (its blue `--ds-*` "today"/focus tokens would then be re-themed to violet).

**Verify on preview:** Campaigns page shows the preset chips; selecting a range filters the table + updates "N of M"; "This month"/"7 days" behave; usable at 390px.

**Green:** `tsc` clean · lint baseline unchanged · 65/65 tests pass.

## Part C5 — pagination on the customers table ✅
- **`components/customers-table.tsx`** (client): the customers table + the pasted `Pagination` (which already reuses the app `Button`/`buttonVariants` — no duplicate design system). **Client-side pagination, 25/page**, Prev/Next + page numbers + ellipsis (`1 … n-1 n n+1 … last`). Active page **re-themed violet** (`border-primary bg-primary/10 text-primary`). Prev/Next hide their labels under `sm` (chevrons only) → collapses cleanly on mobile.
- Search/persona filter stays server-side via URL params; the component is **keyed by `q|persona`** so pagination resets to page 1 on a new search. `app/customers/page.tsx` serializes rows (lastOrderDate → ISO) and renders `<CustomersTable>`.

**Verify on preview:** 200 customers paginate 25/page; page numbers + ellipsis; active page is violet; searching resets to page 1; Prev/Next usable at 390px.

**Green:** `tsc` clean · lint baseline unchanged · 65/65 tests pass.

---

## Cross-cutting (after A–C)
- **One violet look:** lavender radial background behind every page; consistent card depth; spotlight (purple-only) on 2 hero moments; activity calendar (violet scale); date-range + pagination active states violet. No foreign colors remain in *active* code (GitHub greens, blue/yellow glows, rainbow spotlight all removed/rejected). The pasted **`calendar.tsx` is excluded** (tsconfig + eslint) pending its un-supplied deps — it's the only place a blue `--ds-*` theme exists, and it ships nothing to the app.
- **`tsc` clean · ESLint baseline unchanged (3 pre-existing problems in untouched files: `use-campaign-funnel.ts`, `analytics-view.tsx`, `agent/opportunities.ts`) · 65/65 tests pass.**
- **No regressions:** agent/channel/fire/attribution/reducer/learnings/recommendation logic untouched — only UI/presentation + the dashboard opportunity *display* selector + reused `draft_message`/`ImageProvider` via new read-only routes.
- **Needs live-DB verification (owner hotspot):** opportunity counts, the activity heatmap per-day counts, and the campaigns date-range results all read the real DB — confirm numbers on the preview.
- **Owner-supplied assets still pending** (from the showcase suite): `public/content-studio/*.png` (6) + `public/loop-logo.svg`. **To use the real `calendar.tsx`:** supply `button-1`/`material-1`/`select-1`/`use-click-outside` (+ a compatible geist `Input`), then it can be re-themed (blue → violet) and swapped into C4.
- **Mobile (390px):** verified at code level (no uncapped widths; tables scroll; pagination collapses; studio stacks; drawer + launcher hardened). Needs a real 390px preview pass.

## Cold-start "Fire again" retry prompt (presentation only) ✅
- `components/campaign-actions.tsx`: when a fire fails with **HTTP 503** (the fire route's `DISPATCH_FAILED` cold-start/wake path **only** — 404/409 still show the normal error), show a friendly inline violet notice ("The delivery service was waking up (free-tier cold start). It should be ready now — tap **Fire again** to retry.") with a **Fire again** button that re-runs the fire. Reuses the existing violet inline-notice styling (`border-primary/30 bg-primary/[0.04]`) + the `ChannelWakeNotice` "waking…" toast still shows during a slow fire.
- **No backend change:** the fire/wake/retry logic and the route are untouched — this only reads the existing 503 and surfaces the retry. Campaign stays `APPROVED` on a 503 (rows persisted), so re-firing is the existing idempotent path.

**Verify on preview:** after the Render free-tier sleeps, the first fire may 503 → the retry notice appears (not a red error); "Fire again" succeeds once the service is warm. Non-cold-start failures (e.g. not approved) still show the normal message.

**Green:** `tsc` clean · lint baseline unchanged · 65/65 tests pass.

## Real assets wired (logo + Content Studio images) ✅
- **Content Studio images:** all 6 manifest filenames in `lib/content-studio/library.ts` **exactly match** the files in `public/content-studio/` (winback-vip-01, highspender-01, new-2nd-purchase-01, festive-01, discount-01, dormant-rcs-01 .png) — no mismatch. No code change needed: `LibraryImageProvider` returns `/content-studio/<file>` and `CreativeThumb` now renders the real images (the onError placeholder only shows if a file is missing); "Show another" rotates the full library.
- **Logo (`public/logo.png`):**
  - `sidebar.tsx` `LogoMark` now uses `/logo.png` (keeps the "Loop" text + the ∞ missing-file fallback) — desktop sidebar, mobile top bar, and drawer.
  - **Favicon:** `metadata.icons = { icon/shortcut/apple: "/logo.png" }` in `app/layout.tsx` → the browser tab shows the Loop mark.
  - **Link previews:** `app/opengraph-image.tsx` (+ `twitter-image.tsx` re-export) generate a **1200×630** card via `next/og` — the real logo (read from `public/logo.png`, ∞ fallback) on a lavender→white wash with "Loop — AI marketing co-pilot" + tagline. `metadata.openGraph`/`twitter` set title + description; `metadataBase` derives from `NEXT_PUBLIC_SITE_URL` / `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL` (→ localhost fallback).

**Files changed:** `src/components/sidebar.tsx`, `src/app/layout.tsx`, `src/app/opengraph-image.tsx` (new), `src/app/twitter-image.tsx` (new).

**Verify on preview:** Content Studio (/studio + builder) shows the real PNGs for matching audience/channel and rotates on "Show another"; the browser tab shows the Loop logo; visiting `/opengraph-image` renders the branded card; pasting the deploy URL into a link-preview debugger (or Slack/X) shows the Loop card + title/description.

**Green:** `tsc` clean · lint baseline unchanged (3) · 65/65 tests pass.

## Build fix — OG/Twitter image route (ada80f9 preview build failure) ✅
- **Root cause:** `twitter-image.tsx` **re-exported** the route-segment config (`export { default, runtime, alt, size, contentType } from "./opengraph-image"`). Next requires `runtime` (and the other segment-config fields) to be **statically declared in the route file — they mustn't be re-exported**; Turbopack failed the build (`Next.js can't recognize the exported 'runtime' field … It mustn't be reexported.`). The "can't recognize runtime" warning was the symptom; this re-export was the hard error.
- **Fix:** moved the card generator to `src/lib/og-card.tsx` (`renderOgCard()`); both `opengraph-image.tsx` and `twitter-image.tsx` now declare their **own static** `runtime`/`alt`/`size`/`contentType` literals + a `default` that calls the shared renderer — no re-exported config.
- **Logo read:** the image routes are **statically generated at build** (`○ (Static)` in the build output), so `public/logo.png` is read at build time (guaranteed present) and baked into the static PNG — robust on Vercel; `∞` fallback via try/catch if it ever can't be read. (Did NOT need the static-/logo.png fallback — the dynamic card builds cleanly.)
- Verified locally: **`npm run build` succeeds** (all 27 routes; `/opengraph-image` + `/twitter-image` static), `tsc` clean, lint baseline unchanged (3), 65/65 tests.

**Files:** `src/lib/og-card.tsx` (new), `src/app/opengraph-image.tsx` (rewritten), `src/app/twitter-image.tsx` (rewritten).

## Campaigns-area discovery guidance (presentation only) ✅
- **/campaigns** (`app/campaigns/page.tsx`): header description → explainer "Create, fire, and track campaigns — or let Loop propose one for you" (the prominent "＋ New campaign" primary CTA was already in the header, kept). Rewrote the first-time `PageHint` to guide creation — tap **＋ New campaign** *or* ask **Loop** to propose one — with an inline link to the **Content Studio** (session-scoped, dismissible, "?" replay).
- **/campaigns/new** (`app/campaigns/new/page.tsx`): added a compact 4-step flow strip at the top ("How it works: 1. Pick audience & channel · 2. Write or generate the message · 3. Add on-brand creative · 4. Save & fire", violet `border-primary/20 bg-primary/[0.04]`). Upgraded the Content Studio nudge to a prominent **✨ Add on-brand creative — let Loop generate it** header + subline.
- **/campaigns/[id]** (`app/campaigns/[id]/page.tsx`): the pre-fire card now leads with the next action — PROPOSED → "**Next: approve, then fire to start delivery.**"; APPROVED → "**Next: fire to start delivery.** Use Fire campaign (top right)…" — violet-accented, points at the fire control. Post-fire is unchanged (the live funnel tells the story).

Reuses the existing hint/CTA styling + violet palette; session-scoped React hints (no storage). No backend/logic changes. `tsc` clean · lint baseline unchanged (3) · 65/65 tests.

## Onboarding nudge — welcome toast + launcher pulse (presentation only) ✅
- **`components/welcome-toast.tsx`** (new): one dismissible welcome toast, **session-scoped React state (no storage)**, mounted ONCE in the root layout so it appears a single time per session (~1.2s after first load, auto-dismisses after 12s, X to dismiss; never re-shows once gone). Copy: "👋 New here? Loop can propose a full campaign for you — or take the 60-sec tour." Actions: **Take the tour** (opens the existing `GuidedTour`) + **Ask Loop** (→ `/loop`). Top-right (desktop) / below the mobile bar — non-blocking, clear of the bottom-right launcher; `motion-safe` entrance only.
- **`components/floating-loop.tsx`**: a subtle **first-time `animate-ping`** ring behind the launcher (on by default, stops after 6s or on first interaction). `motion-reduce:hidden` → no animation under prefers-reduced-motion. Ring is `pointer-events-none` (never blocks taps); shares the launcher's exact position via `FAB_POSITION`.
- **`app/layout.tsx`**: mounts `<WelcomeToast />` once (sibling of `<FloatingLoop />`).
- Scope held: ONE welcome toast + the launcher pulse — no per-page/per-load pop-ups, nothing blocking. Reuses existing card/notice styling + violet palette.

`tsc` clean · lint baseline unchanged (3) · 65/65 tests.

## Content Studio — text uses the instruction (real LLM) + clearer image honesty note ✅
1. **Generate Text now uses the "Instruction" field via the real LLM.** Previously `/api/studio/text` called the agent's deterministic `draft_message`/`composeCopy` template, which only keyword-matched the goal — so the instruction text was effectively ignored. Rewrote the route to call **`getProvider().runTurn()`** — the **same LLM provider the agent loop uses** (no new provider, no forked LLM logic; `lib/agent/*` untouched) — with a StyleArc brand system prompt and a brief built from **instruction + channel + audience**. Blank instruction → falls back to channel + audience alone. Client `generateText` now sends `{ channel, persona, instruction }`. Output shows with Copy / "Use in campaign" as before.
   - **Live LLM:** `LLM_PROVIDER=openai` + `getProvider()` is the proven agent path; `api.openai.com:443` is reachable from here, but I did **not** make a paid call locally. **Needs live verification on the preview** (Vercel reaches OpenAI) — confirm the instruction visibly shapes the copy. On model/network failure the route returns 503 and the UI shows a retry message (it never fakes output).
2. **Clearer image honesty note.** Replaced the old result-only "Prototype…" line with a prominent, **always-visible** note in the image tab (and thus beside every result): *"Note: a live image-generation model isn't connected in this build — images are served from Loop's curated on-brand library. In production, a real image model plugs in behind this same interface."* Violet info banner, obviously a prototype note.

**Files:** `src/app/api/studio/text/route.ts` (rewired to `getProvider().runTurn`), `src/components/content-studio.tsx` (text body → instruction/channel/persona; image note moved to a persistent banner). No agent/channel/fire/attribution/reducer/learnings/recommendation changes.

**Verify on preview:** /studio + /campaigns/new → Generate Text tab: type an instruction (e.g. "playful festive teaser, free shipping") + pick audience/channel → Generate → copy reflects the instruction (LLM); blank instruction still generates from channel+audience. Generate Image tab: the honesty note is clearly visible before and after generating.

`tsc` clean · lint baseline unchanged (3) · 65/65 tests.
