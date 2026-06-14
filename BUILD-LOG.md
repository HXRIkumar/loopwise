# BUILD-LOG — `feat/expansion` (Intelligence Layer)

Per `BUILD-EXPANSION-V2.md`. Branch off `main` (`ce481b6`); **not merged** — `main` stays live. Owner adjustments: **login gate (Item 10) is built LAST** (after the landing page); **Items 5/6/7 derive in-memory** so they never block on the `Customer.tags` migration; **`NEEDS-HARI-V2.md`** is maintained from the start.

**Baseline (this branch):** `tsc` clean · ESLint **3 pre-existing problems** (1 error in `hooks/use-campaign-funnel.ts`, 2 unused-var warnings in `analytics-view.tsx` + `lib/agent/opportunities.ts`) · **65 tests**. "Lint baseline unchanged" = still 3.

**Build order:** 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 11 → 12 → 13 → **10 (login last)**.

**Guardrails honored:** reuse the existing LLM provider + helpers; no behavior change to agent/channel/fire/attribution/reducer/learnings/recommendation; one violet palette; mobile 390px; AI grounded in real data; human-in-the-loop (triggers PREPARE, nothing auto-sends); no secrets; Supabase unreachable here → derive in-memory / fixtures + flag "needs live verification."

---

## Item 0 — Background + design tokens ✅
- Replaced `apps/crm/src/components/ui/app-background.tsx` with the chosen **light grid + violet radial-glow** (top-right `#d5c5ff` glow over faint `#f0f0f0` grid on white). Already mounted once in `app/layout.tsx` (`fixed -z-10 pointer-events-none`) from the prior background — no layout change needed.
- Faint grid + corner glow → text contrast stays AA; on-brand violet; responsive.
- **Verify on preview:** every page sits on the subtle grid+glow; grid not dominant; AA at 390/768/1280.
- Green: tsc clean · lint baseline unchanged (3) · tests unaffected (65).

## Item 1 — Contact / "Built by Hari" ✅
- `lib/contact.ts`: `BUILT_BY`, `LINKEDIN_URL`, `INSTAGRAM_URL`, `CONTACT_EMAIL`, `CONTACT_PHONE` — **placeholders** (owner fills; flagged in NEEDS-HARI-V2). Not secrets.
- `components/built-by.tsx`: compact icon-link row (LinkedIn/Instagram/Email/Phone) reused in the sidebar footer; label links to `/about`. **Note:** this lucide build (1.17) ships **no brand glyphs**, so generic icons are used (LinkedIn→Contact, Instagram→AtSign) with text + aria-labels carrying the meaning.
- `sidebar.tsx`: footer now shows the human-in-the-loop note + `<BuiltBy/>`.
- `app/about/page.tsx`: `/about` with a "what Loop is" blurb + a get-in-touch grid using the contact values; violet, responsive.
- **Verify on preview:** sidebar footer shows the links; `/about` renders; links open (placeholders until you fill them). 390px OK.
- Green: tsc clean · lint baseline unchanged (3) · 65 tests.

## Item 2 — Tag system + pipeline (BACKBONE) ✅ (manual-tag persistence needs the migration)
- **Schema:** added `Customer.tags String[] @default([])` (additive). **Migration generated** at `prisma/migrations/20260614000000_add_customer_tags/migration.sql` (`ALTER TABLE "Customer" ADD COLUMN "tags" TEXT[] …`). **Owner applies** with hotspot (NEEDS-HARI-V2) — `npm run db:migrate:prod` or the ALTER directly. `prisma generate` run (offline).
- **Pre-migration safety:** `lib/prisma.ts` now **globally omits `customer.tags`**, so every default read (list, detail `include`, previewSegment, etc.) never SELECTs the maybe-missing column. Nothing breaks before the migration.
- **`lib/tags/pipeline.ts` (pure, unit-tested, 8 tests):** `deriveTags(customer, now?)` from real denormalized fields — persona (from `Customer.persona`, not re-derived) · recency `active-30d`/`lapsed-90d`/`dormant-180d` · value `vip`(≥₹50k)/`mid-value`(≥₹10k)/`low-value` · behavior `repeat-buyer`/`one-order`. `mergeTags()` keeps manual tags separate from derived. `DERIVED_TAG_SLUGS` exported.
- **In-memory everywhere (no migration needed):** derived tags render as **violet chips** on `/customers` rows (`TagChips`, max 4) and the detail page; they also power Items 5/6/7.
- **Manual tags:** `app/api/customers/[id]/tags` (POST/DELETE, Zod, rejects derived slugs) + `CustomerTagsEditor` on the detail page (derived chips read-only, manual chips removable, add input). **Guarded:** until the migration lands, writes return a clear 409 "needs the migration" (never a 500); the detail read of persisted tags is try/caught → falls back to none. Derived chips always show.
- **Backfill:** `scripts/backfill-tags.ts` (idempotent; own PrismaClient). Owner runs once post-migration (NEEDS-HARI-V2).
- **Verify on preview:** customer rows + detail show derived violet chips (works now); adding a manual tag shows the "needs migration" note until you apply it, then persists. *Counts/derivation against live data → needs live-DB verification.*
- Green: tsc clean · lint baseline unchanged (3) · 73 tests (+8).

## Item 5 — Predictive scoring (churn risk + purchase likelihood) ✅
- **Pure module `lib/predict/score.ts` (unit-tested, 13 tests):** `scoreCustomer(input, ctx?, now?) → { churnRisk 0..1, churnBand low|medium|high, purchaseLikelihood 0..1, reasons[], signals }`. A **transparent RFM heuristic** (documented formula in the file header), NOT a trained model:
  - `churnRisk = 0.55·recency + 0.30·(1−frequency) + 0.15·(1−monetary) + personaΔ` (+0.08 if a slowing trend is detected); `purchaseLikelihood = 0.50·(1−recency) + 0.35·frequency + 0.15·monetary + personaΔ`. Both clamped to [0,1]. Bands: high ≥ 0.66 · medium ≥ 0.33 · low.
  - Signals from REAL fields: recency = days-since-order ÷ personal cadence (cadence = tenure/orders for repeat buyers; a documented 60-day default for 0/1-order customers, since one purchase gives no cadence); frequency = orders/year (saturates at 6/yr); monetary = LTV vs cohort avg (falls back to LTV/₹50k). Optional **trend** enhancer when real order dates are supplied (detail page): latest gap ≥ 1.5× median gap → "buying less often lately".
  - `reasons[]` cite the actual numbers ("Last order 365d ago vs ~182d typical cadence (2.0× overdue)") so the score is explainable/defensible.
- **Loader `lib/predict/score-data.ts`:** `getRiskSummary()` scores ALL customers (cohort avg from real data) → counts **At-risk VIPs** (high band ∧ LTV ≥ ₹50k) + **High-intent** (likelihood ≥ 0.66). `cohortAvgLtv()` pure helper shared with the list page.
- **Surface (all real data, labelled "heuristic estimate"):**
  - `/customers` table: two new **sortable** columns — Churn risk (colored band badge) + Likely-to-buy (violet meter). Headers sort by churn/likelihood/LTV client-side (`react-hooks/static-components`-safe: `SortHeader` hoisted to module scope).
  - `/customers` accepts `?risk=high` / `?intent=high` and filters the scored set (the dashboard widget deep-links here).
  - Dashboard **"Predictive signals"** strip: At-risk VIPs + High-intent cards → deep-link to the filtered list.
  - Customer detail: **Predicted card** — band badge, churn %, likelihood meter, the `reasons[]` list, + the cohort/trend-aware score.
- **Optional LLM layer (reuses provider, never invents the number):** `POST /api/predict/rationale` + the "Explain with Loop" button (`components/risk-rationale.tsx`) ask the LLM to *phrase* one sentence from the heuristic's band + reasons. On any failure it returns the deterministic reason text, clearly marked — so it degrades, never fakes. *Needs live verification (NEEDS-HARI-V2).*
- **Feeds Items 6 & 7** (search by churnBand/likelihood; triggers on high churn) — all in-memory, no migration needed.
- **Verify on preview:** customer rows show sortable churn/likely columns; dashboard shows the two predictive cards (real counts → needs live-DB verification); a customer's detail shows the Predicted card + "Explain with Loop".
- Green: tsc clean · lint baseline unchanged (3) · **86 tests (+13)**.

## Item 6 — Semantic / NLP customer search (LLM → structured filter) ✅
- **The honest architecture (no vector DB):** the LLM ONLY translates a plain-English query into a strict JSON filter; the matching is deterministic code over REAL customers + their derived tags (Item 2) and scores (Item 5). Every returned row is a real, matched customer, and the **interpreted filter is shown back** to the user for transparency.
- **Pure core `lib/search/filter.ts` (unit-tested, 14 tests):** `SearchFilterSchema` (Zod `.strict()` — junk LLM output is rejected → fallback) over `{ personas, tagsAll, tagsAny, minLtv, maxLtv, inactiveDays, orderCountEq, churnBand, minPurchaseLikelihood }`. `applySearchFilter(rows, filter)` filters + **ranks by intent** (purchase-intent query → by likelihood; churn query → by churnRisk; else by LTV). `describeSearchFilter()` → the "Interpreted as:" string. `isEmptyFilter()` guards no-ops.
- **Route `POST /api/customers/search`:** loads real customers, derives tags + scores in-memory (cohort avg), asks the provider (reused `getProvider().runTurn`) for the JSON filter, strips fences/extracts the object, Zod-validates. Valid + non-empty → `applySearchFilter`; **any LLM/parse failure → substring fallback** over name/email/tags (clearly labelled "text search", never fabricated). Returns `{ mode, interpreted, total, results }` capped at 200.
- **UI `components/smart-search.tsx`:** plain-English box + example chips on `/customers`; wraps the default table — when a search is active it shows the **interpreted filter banner + matched real customers** (reusing `CustomersTable`, so sort/paginate still work) and a Clear button; otherwise the normal table. Mobile 390px.
- **Honesty:** described in-UI as LLM→structured-filter over real data; the model picks the filter, the deterministic code does the matching. *LLM filter quality needs live verification on the preview (network here has no guaranteed key); the fallback path is fully exercised offline.*
- **Verify on preview:** try "VIP customers at churn risk" / "dormant high spenders who bought once" / "new customers likely to buy again" → see the interpreted filter + real matches; gibberish → graceful text-search fallback.
- Green: tsc clean · lint baseline unchanged (3) · **100 tests (+14)**.

## Item 7 — Trigger-based campaign PROPOSALS (agentic, human-in-the-loop) ✅
- **The autonomous-but-SAFE model:** Loop autonomously DETECTS situations from live predictive scores and PREPARES a proposal (audience + recommended channel + a ready-to-run agent prompt). It **never sends** — "Review & propose" deep-links a human into the existing **propose → approve → fire** flow; the human approves. Triggers stage work; humans ship it. Documented this way in code + UI.
- **Pure rules engine `lib/triggers/rules.ts` (unit-tested, 5 tests):** `evaluateTriggers(signals) → TriggerSuggestion[]`. Four score-driven rules: **VIPs in high churn** → win-back · **NEW + high intent** → 2nd-purchase nudge · **mid-value in high churn** → re-engage · **brand-loyal + high intent** → loyalty reward. Each carries the real count, ₹ at stake, recommended channel, and a `suggestedPrompt` that lands in the agent. Only cohorts of **≥ `MIN_TRIGGER_COUNT` (3)** surface (a campaign for 1 isn't a trigger); sorted by ₹ at stake.
- **Loader `lib/triggers/rules-data.ts`:** scores all real customers (Item 5), buckets them into the four rules (disjoint by LTV band / persona, so no double-count), and **reuses the learning loop's `recommendChannel`** (per the rule's dominant persona) for the channel pick + reason — never re-derived. Hands aggregates to the pure engine.
- **Surface `components/trigger-card.tsx` + dashboard "Loop suggests" strip:** each card shows "Loop prepared this", the grounded rationale (count · ₹ · via {channel}), and **"Review & propose"** → `/loop?prompt=…` (the proven opportunity-card deep-link, so it lands in the agent prefilled). Reuses segment/learnings/recommendation helpers — no fork; no change to agent/fire/attribution.
- **Honesty:** triggers PREPARE; the agent proposes; a human approves; nothing auto-sends. Channel is the real `recommendChannel` (or omitted on cold-start). *Counts/channel reflect live data → needs live-DB verification.*
- **Verify on preview:** the dashboard shows a "Loop suggests" strip when cohorts exist; "Review & propose" opens `/loop` with the prefilled prompt; the agent proposes a campaign you then approve/fire.
- Green: tsc clean · lint baseline unchanged (3) · **105 tests (+5)**.

## Item 8 — Generative personalization + channel/timing optimization ✅
Two grounded, transparent enhancements (both reuse existing systems — no fork, no behavior change):
- **Send-time optimization** — pure `lib/optimize/timing.ts` (unit-tested, 6 tests): `bestSendWindow(events)` derives a window ("weekday evenings") from WHEN customers actually engaged (real OPENED/READ/CLICKED/CONVERTED timestamps), interpreted in **IST** (the business TZ). Documented daypart boundaries; fair weekday-vs-weekend comparison (per-day average). **Confidence is honest:** ≥30 events high · ≥8 low · below → "not enough data yet" (never invents a window). Loader `lib/optimize/timing-data.ts` + `GET /api/optimize/timing?persona=` over the real `CommunicationEvent` log. Surfaced in the campaign builder beside the channel rec (`SendTimeRecommendation`, persona-scoped, advisory, fails quiet; keyed by persona so it refetches cleanly — hooks-lint-safe).
- **Personalized drafting** — `lib/personalize/context.ts` `getSegmentContext(persona)` pulls REAL CRM signals (top order categories, dominant derived tags, customer count, avg LTV). The Content Studio "Generate Text" now sends an optional `personalize` flag; the route (`/api/studio/text`, the existing agent LLM path — not forked) weaves the context into the brief and **returns the injected context to the UI**, shown as a "Personalized with real data: top categories …, traits …" panel. Toggle defaults on for a persona audience; **transparent, never fabricated** (LLM is told to weave it in, not list it; if the lookup fails it's skipped, copy still generates).
- **Honesty:** timing is derived from real events or labelled low/none-confidence; personalization cites measured categories/tags. *LLM copy + live timing counts need live verification on the preview; the timing math + context shaping are fully unit-/offline-tested.*
- **Verify on preview:** New campaign → channel card shows "Best time to send" (or "learning…" when sparse); Content Studio → Generate Text with "Personalize" on shows the injected-context panel above the copy.
- Green: tsc clean · lint baseline unchanged (3) · **111 tests (+6)**.

## Item 9 — Page-aware Loop assistant ✅
- **Upgraded the floating launcher into a context-aware assistant** on every page (was the full agent chat; the full agent still lives at `/loop`, which the assistant deep-links to).
- **`lib/assistant/page-context.ts`:** pure `pageKeyFromPath(pathname)` (unit-tested, 3 tests; specific-before-generic so `/campaigns/new` ≠ a campaign id) + `getPageContext(pathname)` that assembles COMPACT, REAL facts per page by **reusing existing loaders** (analytics `getInsights`, `getRiskSummary`, opportunities, triggers, campaign/customer counts, creative library) — no fork. Each context ships grounded `facts[]` + `suggestions[]` (deep links).
- **`POST /api/assistant`:** no question → returns the page context (the panel's "what I can see" view); with a question → answers grounded ONLY in those facts via the existing provider, with a **read-only system prompt** (cannot fire/delete/mutate — points to the agent/builder for that). Degrades to a deterministic facts summary if the LLM is unavailable (never fakes/breaks).
- **`components/loop-assistant.tsx`:** on open shows the current page's real facts + suggested next actions as deep links, plus starter chips; answers questions in a compact chat. 390px; reuses styling; consistent human-in-the-loop posture with the core agent (it explains & routes, it doesn't act).
- **Honesty:** strictly read-only and grounded in the per-page facts; *LLM answers need live verification, but the context assembly + path routing are real/tested and the fallback works offline.*
- **Verify on preview:** open the floating Loop button on any page → it shows that page's real numbers + deep links; ask "what should I do next?" → grounded answer; it never claims to have sent/changed anything.
- Green: tsc clean · lint baseline unchanged (3) · **114 tests (+3)**.

> **Ordering note:** after Item 9, building **12 → 13 → 11 → 10** (instead of 11 → 12 → 13 → 10). Item 11 is a cross-cutting polish pass, so running it *after* the new `/admin` (12) and `/landing` (13) pages exist means the polish covers them too. **Login (10) stays last** (the hard constraint). Minor, in-spirit reorder.

## Item 12 — Org / Admin multi-branch view ✅
- **`lib/admin/rollup.ts` (pure, unit-tested, 4 tests):** `branchOf(customerId)` deterministically maps each customer to one of `BRANCHES` (Mumbai/Delhi/Bengaluru/Kolkata) via a stable hash; `rollupBranches(rows)` aggregates per-branch (customers, total LTV, at-risk, attributed revenue) + centralized totals, sorted by LTV. **Honest framing:** a multi-branch *view* over the one real dataset (partitioned by a stable id rule), not separate tenants — documented in NEEDS-HARI-V2.
- **Loader `lib/admin/rollup-data.ts`:** scores real customers (at-risk = high churn), joins per-customer campaign-attributed revenue (`order.groupBy`), assigns branches, and runs the pure rollup. Reuses Prisma + scoring; no fork.
- **`/admin` page:** centralized KPI row (customers · LTV · attributed revenue · at-risk · campaigns) + a by-branch table with LTV bars. Clear note that branches are a derived view over real data.
- **Marketer / Admin toggle (`components/role-toggle.tsx`)** in the sidebar (desktop + mobile drawer): a view switch reflecting the current route — Marketer (`/`) vs Admin (`/admin`). Presentational session/view toggle (documented).
- **Verify on preview:** sidebar shows the Marketer|Admin toggle; `/admin` shows real per-branch rollups + totals. *Counts/revenue reflect live data → needs live-DB verification.*
- Green: tsc clean · lint baseline unchanged (3) · **118 tests (+4)**.

## Item 13 — Marketing / landing page ✅
- **`/landing`** — a standalone, on-brand page: logo + tagline **"Close the marketing loop"**, a grounded value prop, four real feature highlights (understand & predict · propose don't auto-send · personalize · attribute & learn), and **"Launch app"** → `/` (once the login gate lands it routes through `/login`). Reuses `Card`/`Button`; one violet palette; responsive 390px.
- **Route-group restructure (enables standalone marketing/auth pages):** moved the app routes into `src/app/(app)/` with a new `(app)/layout.tsx` holding the **app shell** (sidebar + floating assistant + toasts + page-hint provider). The **root `layout.tsx` is now minimal** (html/body + the shared `AppBackground` + metadata), so `/landing` (and the upcoming `/login`) render standalone on the same background **without the sidebar**. Route groups don't change URLs — `(app)/page.tsx` is still `/`, every existing path is unchanged.
- **Verified with a real `next build`** (not just tsc): all routes compile — `/` dynamic under `(app)`, `/landing` static & standalone, every API route intact.
- **Verify on preview:** `/landing` renders full-screen (no sidebar) on the violet background; "Launch app" enters the dashboard; existing pages unchanged.
- Green: tsc clean · lint baseline unchanged (3) · 118 tests · **`next build` passes**.

## Item 11 — Frontend uplift (consistency pass) ✅
The app was already a shipped, polished build (single `Card` primitive with a two-layer shadow + consistent `--radius`; cohesive violet tokens in `globals.css`; responsive throughout), so per the spec's "**refine, do not rebuild**" this is a focused consistency pass, not a churn:
- **Shared `SectionHeader`** (`components/section-header.tsx`) — the one "small violet icon + title (+ hint / right action)" pattern the spec calls for. Adopted on the dashboard's three section strips (opportunities, predictive signals, Loop suggests) so page-level section intros read identically; distinct icons (Sparkles / TrendingUp / Zap). In-card titles keep their existing uppercase-muted style (consistent with the rest of the app — two intentional, separate contexts).
- **Hover affordances** on the clickable proposal cards (`OpportunityCard`, `TriggerCard`): `transition-colors hover:border-primary/40` (the predictive-signals cards already had group-hover) — a premium, subtle active state, no heavy animation.
- Card depth/border/radius were already centralized in the `Card` primitive (one source → uniform), and the grid+glow background (Item 0) sits behind every page; verified the new surfaces (`/admin`, `/landing`) use the same primitives.
- **Verify on preview:** dashboard section headers are uniform with violet icons; hovering an opportunity/trigger card lifts its border; consistent look at 390/768/1280.
- Green: tsc clean · lint baseline unchanged (3) · 118 tests.

## Item 10 — Login gate (LAST, as instructed) ✅
- **`/login`** — standalone, on-brand: Loop logo, a clean card, **email + "Continue"**, and a styled **"Continue with Google"** (real Google "G" SVG since lucide has no brand glyph). Premium, responsive, human-in-the-loop note.
- **Gate via `src/middleware.ts`:** unauthenticated PAGE requests redirect to `/login?next=…`; once the session cookie is set the app works unchanged. `POST /api/auth/login` sets an httpOnly `loop_session` cookie (no password — a session/presentation gate); `POST /api/auth/logout` clears it (wired to a **"Sign out"** in the sidebar footer). Shared `lib/auth.ts` holds the cookie name (so the Edge middleware + Node routes don't couple).
- **CRITICAL safety — the matcher excludes `/api/*`:** the channel service posts delivery receipts to `/api/receipts` **without a browser session**; gating it would break the idempotent receipt loop (the centerpiece). OG image routes + static assets are excluded too, so link previews and the logo on `/login` still load. `/landing` stays public; "Launch app" → `/` naturally routes through the gate when logged out, straight to the dashboard when logged in. Open-redirect-safe `next` (must start with a single `/`).
- **Honesty:** a session/presentation gate, NOT auth — documented in NEEDS-HARI-V2 (and how to swap in real OAuth later). The cookie value is a marker, never a secret.
- **Verified with a full `next build`:** middleware registered (`ƒ Proxy (Middleware)`), `/login` + `/api/auth/*` compile; all existing routes intact.
- **Verify on preview:** visiting any app page when logged out → `/login`; Continue / Continue with Google → dashboard; Sign out → back to `/login`; `/api/receipts` (channel webhook) is NOT gated.
- Green: tsc clean · lint baseline unchanged (3) · 118 tests · **`next build` passes**.

---

## ✅ Expansion complete — all built items green on `feat/expansion`
**Done (in build order, login last):** 0 (background) · 1 (about/contact) · 2 (tag backbone) · 5 (predictive scoring) · 6 (NLP search) · 7 (trigger proposals) · 8 (personalization + timing) · 9 (page-aware assistant) · 12 (org/admin) · 13 (landing) · 11 (frontend uplift) · **10 (login gate — last)**.
**Deferred (owner's revised AI-first order):** 3 (add single customer) · 4 (CSV import) — queued, not blocking; the tag/score backbone they'd feed already exists.
**Final state:** tsc clean · ESLint at the **unchanged 3-problem baseline** · **118 tests** (was 65 → +53 new pure-logic tests across tags/predict/search/triggers/timing/admin/assistant) · **`next build` passes** · `feat/expansion` only — **`main`/`dev` never touched**. The migration (`Customer.tags`) is generated but owner-applied (NEEDS-HARI-V2); every AI/data feature derives in-memory so nothing blocks on it. LLM-dependent outputs (copy, search filter, assistant answers, risk phrasing) need live verification on the preview; all have deterministic fallbacks and were exercised offline.

## Remaining items — status for review
Built so far on `feat/expansion`: **Item 0 ✅ · 1 ✅ · 2 ✅ · 5 ✅ · 6 ✅ · 7 ✅ · 8 ✅ · 9 ✅ · 10 ✅ · 11 ✅ · 12 ✅ · 13 ✅** — **all done**. *(Items 3 & 4 — add/import customers — built in the BIG-FIX pass below.)* The full AI intelligence layer (5→6→7) is complete — predict → search → propose, all human-in-the-loop.

---

# BIG-FIX pass (per `BIG-FIX.md`) — declutter, add-customers, roles+branch scoping, acting assistant, dark theme
Owner reviewed the preview and listed concrete fixes. Same branch (`feat/expansion`), not merged. Owner on hotspot → live Supabase reachable, so data-bound parts are built/verified against real data (no creds printed). Parts 1→7 in order; theme (6) near-last; contact (7) anytime.

## Part 1 — Remove clutter ✅
- **Predictive UI removed from everywhere users see it:** deleted the dashboard "Predictive signals" (at-risk / high-intent) strip, the `/customers` churn/likely **columns + sort + `?risk`/`?intent` filters**, the customer-detail **"Predicted" card**, and the **"Explain with Loop"** button. Deleted `risk-badges.tsx`, `risk-rationale.tsx`, and `/api/predict/rationale`. **`lib/predict/*` is retained** (no user surface) because triggers, the admin rollup, NLP-search ranking, and the assistant still consume the scores internally — documented in the module header.
- **Onboarding noise removed:** welcome toast, launcher pulse, the first-load capability hero, and all per-page tip hints (`PageHint` + provider). Deleted `welcome-toast.tsx`, `capability-hero.tsx`, `page-hint.tsx`. **Nothing auto-appears over the UI on load** now.
- **Tag clutter cut on `/customers`:** new pure `prominentTags()` (in `lib/tags/pipeline.ts`, +3 unit tests) reorders persona → value → recency → behavior → manual; rows show the **top 3 + "+N"**; the full list stays on the customer detail page.
- **Dashboard merged into ONE "Loop suggests" strip** (top 1–2 actionable items — triggers first, then opportunities) placed **above** the stats, so customers/LTV/orders are visible without heavy scrolling. The separate "opportunity" + "Loop suggests" blocks are gone.
- Behaviour of agent/channel/fire/attribution/reducer/receipts/learnings/recommendation unchanged.
- **Verify on preview:** dashboard = one "Loop suggests" strip then the stat cards, no predictive widgets, nothing auto-pops; `/customers` rows show ≤3 tidy tags (+N) and no churn/likely columns; customer detail has no Predicted card.
- Green: tsc clean · lint baseline unchanged (3) · **121 tests (+3)**.

## Part 2 — Add customers (single + CSV) ✅  _(migration since APPLIED by owner — live DB fully migrated + tags backfilled 200/200)_
- **Branch foundation** (needed by the add form + Part 3): shared `lib/branch.ts` — `BRANCHES` (Mumbai, Delhi, Bengaluru, Kolkata), `branchOf(id)` stable derivation, `effectiveBranch(c)` (persisted column → else derived). `lib/admin/rollup.ts` now re-exports from it (single source of truth). Schema gains `Customer.branch String?` (+ index), globally omitted in `lib/prisma.ts` (reads safe pre-migration). Migration generated: `prisma/migrations/20260615000000_add_customer_branch/`.
- **Pure validation** `lib/customers/import.ts` (8 unit tests): one Zod `NewCustomerSchema` for both paths; `parseCustomerRow` normalizes case/spacing (persona/branch) + coerces numbers + lowercases email; `validateRows` → valid set + per-row errors + in-file email dedupe.
- **Server create** `lib/customers/create.ts`: `createCustomer` (single) + `createCustomersBulk` (bounded 100-row batches, `skipDuplicates`, dedupe vs DB); resilient to a missing branch column (retry without it).
- **APIs:** `POST /api/customers` (Zod, dedupe → clear 409) and `POST /api/customers/import` (re-validates raw rows server-side, bulk-creates, returns created/skipped/invalid counts).
- **UI** `components/customers-actions.tsx` on `/customers`: **"Add customer"** dialog (name/email/phone/persona/branch/LTV/orders) and **"Import"** dialog (papaparse parse → live preview of valid + per-row errors → confirm → results), with a downloadable **`public/sample-customers.csv`**. Table refreshes on success (`router.refresh()`). Human-initiated.
- **⚠️ LIVE-DB FINDING (verified against the real DB this session):** the live Supabase has **neither the `tags` nor the `branch` column** — the expansion's `tags` migration was never applied. Reads work (global omit + in-memory derivation), but **any customer CREATE requires those columns** (Prisma's generated client writes `tags` on every INSERT — no code workaround). So **add-customer/import will only work on the preview after the pending migrations are applied.** Per the owner's instruction I did **not** apply them; verified create/validation via unit tests + `next build`.
  - **EXACT APPLY COMMAND (owner runs on hotspot):** `cd apps/crm && npm run db:migrate:prod` → applies the pending `add_customer_tags` + `add_customer_branch` migrations (both additive `ADD COLUMN`, existing rows safe). Optional, afterwards: `npx dotenv -e .env -- npx tsx scripts/backfill-tags.ts` (tags) and (Part 3) a branch backfill.
- **Verify on preview (after the migration):** `/customers` → "Add customer" creates a row (dedupe on email); "Import" with `sample-customers.csv` previews valid/error rows then imports; both refresh the table.
- Green: tsc clean · lint baseline unchanged (3) · **129 tests (+8)** · `next build` passes · live DB reachable (200 customers) and create/dedupe path confirmed (blocked only by the pending migration).

## Part 3 — Roles + branch scoping ✅
- **Login picks role + branch:** `/login` rebuilt — choose **Admin** (sees all) or **Marketer + a branch** (Mumbai/Delhi/Bengaluru/Kolkata). Both "Continue" and "Continue with Google" set a `{role, branch}` session cookie (`POST /api/auth/login`). A **session/role gate over one shared dataset — not real auth/multi-tenancy** (documented).
- **Single scope source of truth:** pure `lib/scope.ts` `getScope(session)` (+ `scopeFilter`, **5 unit tests**) — admin matches everything; marketer matches by a customer's **effective branch** (persisted `Customer.branch` → else stable `branchOf(id)`, so it works pre-backfill). `lib/session.ts` `getSession()` reads the cookie (server); `lib/auth.ts` holds the runtime-agnostic encode/decode (Edge middleware safe).
- **Applied consistently via one resilient loader** `lib/customers/load.ts` (reads `branch` when migrated, derives otherwise): **`/customers` list**, **NLP search**, and the **dashboard customer KPIs** (customers/LTV/orders/dormant/persona — computed in-memory over the scoped set) all filter by scope. `/admin` is **gated to admin** (marketers redirected to `/`). Sidebar shows a **scope indicator** (role + branch) and the **Admin nav only for admins** (replaced the Item-12 view-toggle). New customers persist the branch (the Add form/CSV default to the marketer's branch).
- **Concurrent sessions:** scope lives in the cookie → logging in as different role/branch in separate windows/incognito gives each its own scope simultaneously.
- **Verified against the real 200 customers:** derived-branch scoping splits Mumbai 43 / Delhi 50 / Bengaluru 48 / Kolkata 59 — a Kolkata marketer sees ~59, admin sees all 200.
- **Honest boundary (documented):** customer-facing reads (customers, search, dashboard KPIs) are branch-scoped; the **campaign-delivery analytics + the dashboard "Loop suggests" (opportunities/triggers) remain GLOBAL** for now — the analytics/learnings/recommendation engine is protected from behavior change per the non-negotiables, and suggestions read cross-branch. A follow-up could branch-scope those too.
- **Migration/backfill (owner-run on hotspot):** `cd apps/crm && npm run db:migrate:prod` then `npx dotenv -e .env -- npx tsx scripts/backfill-branch.ts` (sets existing rows' branch to their derived value; idempotent). Until then, branch derives — scoping still works.
- **Verify on preview:** log in as **Marketer · Kolkata** in one window and **Admin** in an incognito window → the Kolkata window's `/customers` + search + dashboard counts show only Kolkata (~59); the Admin window shows all 200 + the `/admin` cross-branch rollup; the Admin nav/`/admin` is hidden/blocked for the marketer; Sign out → `/login`.
- Green: tsc clean · lint baseline unchanged (3) · **134 tests (+5)** · `next build` passes.

## Part 4 — Loop assistant that ACTS ✅
- **Typed, safe action set** `lib/assistant/actions.ts` (pure, **9 unit tests**): `AssistantActionId` = `add-customer` · `open-campaign-builder` · `propose-campaign` · `search-customers`. `suggestActions(question)` maps intent → this set deterministically (rule-based, max 2); `resolveActions` builds **safe deep-link hrefs only** (navigations / form-opens). **No destructive/auto-acting action exists in the set** — the assistant can't fire/delete/mutate, and can't invent an action outside the typed list. The LLM writes the prose answer; the mapping is the guardrail.
- **`POST /api/assistant` now returns `actions`** alongside the grounded answer; **`LoopAssistant`** renders them as buttons under the reply (icon + label). So "add a customer" → **Add customer** button, "propose a win-back campaign" → **Ask Loop to propose** (→ `/loop` prefilled), "find VIP customers at churn risk" → **Search customers**, "build a campaign" → **Open campaign builder**.
- **Deep-links wired:** `/customers?add=1` auto-opens the Add-customer dialog; `/customers?search=<q>` auto-runs the NLP search (deferred via a timer → hooks-lint-safe). Native **Add customer / Import** buttons already live on `/customers` (Part 2), so users don't depend on the assistant.
- Read-only for answers; the only "actions" are navigations/forms the human then confirms — consistent human-in-the-loop posture.
- **Verify on preview:** open the floating Loop on any page, ask "add a customer" / "propose a win-back campaign" / "find dormant VIPs" → the matching button appears and deep-links correctly (opens the form / agent / runs the search); it never acts on its own.
- Green: tsc clean · lint baseline unchanged (3) · **143 tests (+9)** · `next build` passes.

## Part 5 — Search → Save as segment ✅
- **First real use of the existing `Segment` model** (it was unused; the app's "customer-linking" is the re-resolvable `SegmentFilter`/`filterJson` the builder + agent already use — reused, not forked).
- **Pure mapping** `lib/segments/from-search.ts` (**5 unit tests**): `searchToSegmentFilter` maps the NLP `SearchFilter` → `SegmentFilter` for what it can re-resolve (persona / LTV / recency / exact order count / branch); tag + predictive-score constraints can't be re-resolved by a filter, so they're **recorded in the description** (`buildSegmentDescription`) — intent preserved, nothing silently dropped. `suggestSegmentName` prefills the name from the query.
- **`SegmentFilter` gained an optional `branch`** (additive in `lib/segment.ts` + `buildCustomerWhere`) so a marketer's saved segment re-resolves within their branch; existing filters omit it → **no behaviour change** to the agent/builder.
- **APIs:** `POST /api/segments` (create via the existing model, dedupe name → clear 409, **marketer branch forced server-side** so they can't save cross-branch) + `GET /api/segments` (branch-scoped list).
- **UI:** a **"Save as segment"** button on structured search results → `SaveSegmentDialog` (name prefilled, description = query + interpreted filter + any tag/score note). `SegmentPicker` in **`/campaigns/new`** loads saved segments and applies the chosen filter to the builder form — so **search → save → use in a campaign** works end-to-end.
- **Verify on preview:** `/customers` → search "VIP customers at churn risk" → "Save as segment" → name it → it appears in `/campaigns/new`'s "Apply a saved segment" and pre-fills the audience. (As a marketer, the segment is saved within your branch.)
- Green: tsc clean · lint baseline unchanged (3) · **148 tests (+5)** · `next build` passes.

## Part 6 — New dark theme ✅
- **Full light→dark token pass** in `globals.css` `:root` (background, foreground, card, popover, primary, secondary, muted, accent, destructive, success, warning, border, input, ring + channel + chart hues). Because the app styles everything through the Tailwind token utilities (`bg-card`, `text-foreground`, `border`, `text-primary`, badges, charts), flipping the token VALUES converts the **whole app coherently** — cards/tables/sidebar/modals/inputs/login/landing/admin/studio/assistant — in one place. Neutral deep-charcoal surfaces (`#1A1A26`-ish), light AA text (`#EDEDF0` / muted `#A0A0AB`), **restrained violet** accent (lightened to read on dark; only on buttons/active/links/key chips).
- **Background:** replaced the grid + violet-radial with the spec's **fixed seamless dark gradient** (`linear-gradient(180deg,#18182E,#111120 45%,#0B0B0B)`), `fixed inset-0 -z-10` — covers the entire scroll area so it **never reveals a seam on scroll** (the reported bug). No grids/patterns/glows/radials.
- **Charts:** series + grid already use `var(--…)` tokens (auto-theme); added a `.recharts-cartesian-axis-tick` text rule → `--muted-foreground` so axis labels read on dark. **Delivery heatmap** scale flipped to dark→bright violet (empty cells blend into the canvas instead of glowing near-white).
- **Audit:** no light-bg leaks (`bg-white` only existed in the replaced background; `ui/calendar.tsx` is unused; the OG share-image stays light by design — it's not in-app; the Google "G" brand colors + dialog/drawer scrims are intentional). `dark:` variants are inert (dark is the default, not a `.dark` toggle); the single amber accent reads on dark.
- **⚠️ Visual verification on the preview (I can't render a browser here):** audit every page on dark at 390/768/1280 — dashboard, customers, campaigns + detail, analytics, loop, studio, opportunities, about, admin, landing, login — for any white box, dark-on-dark text, scroll seam, or weak contrast. The token-driven conversion + the targeted fixes should make it coherent; flag anything that slipped.
- Green: tsc clean · lint baseline unchanged (3) · **148 tests** · `next build` passes.

## Part 7 — Contact details ✅
- `lib/contact.ts` filled with the owner's real values: email `hari.dharmaraj18@gmail.com`, phone `7418692770`, LinkedIn `https://www.linkedin.com/in/hari-k-83569a31b`. **Instagram removed** (field + the `AtSign` icon) from `lib/contact.ts`, the `BuiltBy` sidebar footer, and `/about` (now LinkedIn / Email / Phone only).
- Green: tsc clean · lint baseline unchanged (3) · 148 tests · `next build` passes.

---

## ✅ BIG-FIX complete — all 7 parts on `feat/expansion` (not merged)
**1** declutter (predictive UI + onboarding noise removed, tags trimmed, dashboard merged) · **2** add/import customers (+ branch foundation) · **3** role + branch scoping (Admin/Marketer, `getScope`) · **4** assistant action buttons · **5** search → save as segment · **6** premium dark theme · **7** contact. Each was tsc-clean, lint-baseline-unchanged (3), tests green, committed, and logged before the next. **148 tests** (from 121 at the start of BIG-FIX, +27 new pure-logic tests across prominent-tags / customer-import / scope / assistant-actions / search-to-segment). `next build` passes. Live DB migrations applied by the owner (tags + branch, backfill-tags 200/200). **DB left untouched this session (college wifi)** — data-bound features (add/import, scoping numbers, dark theme on real pages) to be verified on the preview with the hotspot.

---

# AUTH + BLUE THEME pass (per `BUILD-AUTH-THEME.md`) — branch `feat/auth` off `feat/expansion`
New branch `feat/auth` (off `feat/expansion` `56adb65`); **not merged**; `main`/`dev`/`feat/expansion` untouched. Order: **A (bugfix) → B (real auth, STOP for owner verify) → C (ownership) → D (blue theme)**. Owner applies migrations/seeds on hotspot; `/api/receipts` + channel callbacks stay UNAUTHENTICATED; passwords hashed, no secrets printed (demo creds → NEEDS-HARI-V2).

## Part A — Fix the "Add customer" button ✅
- **Diagnosis:** the button used `DialogTrigger asChild` → Radix `Slot` wrapping our `Button` (a fragile ref/handler merge), and the assistant's `/customers?add=1` deep-link opened via `useState(initialOpen)`, which doesn't re-run on a **soft** client navigation (already on `/customers`) — so neither path reliably opened the dialog.
- **Fix:** the controlled `<Dialog open onOpenChange>` is now opened by a **direct `<Button onClick={() => setOpen(true)}>`** (no `asChild`/`Slot` dependency — clicking always sets state), and a **deferred effect** opens it on the `?add=1` deep-link (fires on soft-nav too; timer-deferred → hooks-lint-safe). Applied to **Add customer** + **Import** (`customers-actions.tsx`) and **Save-as-segment** (`save-segment-dialog.tsx`) since all three shared the same pattern.
- **Verify on preview:** `/customers` → click **Add customer** → the form opens; fill name/email/phone → submit creates the row (table refreshes). The assistant's **Add customer** button opens the form too (from any page, including while already on `/customers`). Import + Save-as-segment dialogs also open.
- Green: tsc clean · lint baseline unchanged (3) · 148 tests · `next build` passes.

## Part B — Real authentication ✅ (⏸ STOP-AND-VERIFY before Part C/D)
- **Chosen approach (documented):** email + password via **bcryptjs** hashing + a **jose-signed JWT in an httpOnly cookie** (the plan's sanctioned simpler alternative — most reliable on Next 16 + integrates with the existing Edge middleware; no NextAuth Next-16 compat risk). Passwords are hashed, never stored/logged in plaintext.
- **Model:** `User { id, email (unique), passwordHash, name, role ADMIN|EMPLOYEE, createdAt }` + `UserRole` enum. Migration `20260615120000_add_user_auth` (additive new table). `scripts/seed-users.ts` upserts 1 admin + 3 employees (bcrypt-hashed; prints nothing sensitive).
- **`lib/auth.ts` (Edge-safe — jose only, no bcrypt/prisma):** `signSession`/`verifySession` (HS256, `AUTH_SECRET`, 7-day exp), `Session = {userId,email,name,role}`, and the **safety-critical pure `isPublicPath`** (`/api/*` always public). `lib/session.ts` reads the cookie server-side. Unit tests (7): `isPublicPath` (receipts public), `isRole`, and a **JWT sign→verify round-trip** (+ tamper + missing-secret → null, never throws).
- **`/login`:** real `<form>` with `autocomplete="email"`/`current-password` + `name`/`type` so the browser's own password manager offers to fill (the real version of "auto-filled password"). `POST /api/auth/login` looks up the user, **bcrypt-compares**, signs the session, sets the httpOnly cookie; bad creds → generic 401 (no enumeration). **"Continue with Google"** shows **disabled** with a "configure GOOGLE_CLIENT_ID" tooltip (optional bonus; email+password fully works without it). **Sign out** clears the cookie → `/login`.
- **Middleware:** verifies the JWT (Edge) and redirects unauthenticated PAGE requests to `/login?next=…`. **`/api/receipts` + channel callbacks stay UNAUTHENTICATED** (matcher excludes `/api` AND `isPublicPath` double-guards it) — the fire→receipts loop is unaffected.
- **`getDataScope` (single source of truth, server-enforced):** replaced the old branch `getScope`; ADMIN → all, EMPLOYEE → own (Part B is auth-only, so employees temporarily see all; **Part C** adds `Customer.ownerId` + narrows the predicate/where). `/admin` is now gated by `isAdmin` (server redirect); sidebar shows the signed-in user + role and the Admin nav only for admins.
- **Owner actions + demo creds** in NEEDS-HARI-V2.md (set `AUTH_SECRET`, run migrate + `seed-users.ts`).
- Green: tsc clean · lint baseline unchanged (3) · **155 tests (+7: isPublicPath, isRole, JWT sign→verify round-trip)** · `next build` passes (login, auth routes, middleware compile).

### ⏸ STOP-AND-VERIFY GATE — please verify on the preview before I continue to Part C/D
0. First (one-time): set `AUTH_SECRET`, run `npm run db:migrate:prod`, run `seed-users.ts` (NEEDS-HARI-V2).
1. Visit any page logged-out → you're redirected to **/login**.
2. **Log in as admin** (`admin@loop.test` / `loop-admin-2026`) in one window → reaches the app; the sidebar shows "Avni Sharma · Admin · all data" and the **Admin** nav link is visible.
3. **Log in as an employee** (`rahul@loop.test` / `loop-rahul-2026`) in a separate/incognito window → reaches the app; sidebar shows the employee; **no Admin link**, and visiting `/admin` directly **redirects to `/`** (server-enforced).
4. **Bad password** is rejected with "Invalid email or password."
5. **Sign out** (sidebar) → back to `/login`; protected pages redirect to `/login`.
6. **Fire a campaign** (approve → fire) and confirm the **receipts loop still advances** the funnel — `/api/receipts` is not gated.
> If anything about auth is shaky, tell me and I'll fix it before layering Part C/D. (Data is NOT yet per-employee scoped — that's Part C.)

## Part C — Per-employee ownership + distinct admin ✅
- **Ownership:** added `Customer.ownerId` + `Campaign.ownerId` (scalar refs to `User.id`, indexed; migration `20260615130000_add_owner_id`; globally omitted so reads are safe pre-migration). New customers (form + CSV import) and new campaigns (builder + the **agent's propose tool**, which reads the session in-request) are created **owned by the signed-in user**.
- **`getDataScope` is the one server-enforced source of truth** (ownership-aware now): EMPLOYEE → `matches(ownerId === userId)` + `where {ownerId}`; ADMIN → everything; no session → nothing. Applied consistently via `loadCustomers` (guarded `ownerId` select) + `scopeFilter` in **customers list, dashboard KPIs, NLP search, and campaigns list**. Employees literally cannot load another employee's customers/campaigns (server-side filter, not hidden nav). Unit-tested (employee sees only own; admin sees all; null → none).
- **Distinct admin experience** (`/admin`, admin-only via server redirect — repurposed from the old per-branch view): **company totals**, an **employee leaderboard** (customers / campaigns / at-risk / attributed-revenue per employee, `rollupEmployees` pure + tested), the **company funnel**, and an **admin-only Forecast** (heuristic from the live RFM scores: revenue-at-risk, at-risk customers, expected next-purchase conversions, high-intent count). Clearly more/different than the employee dashboard, not a retitled copy. Employees don't see the Admin nav and `/admin` redirects them to `/`.
- **`scripts/backfill-owners.ts`** assigns the existing 200 customers + 22 campaigns across the seeded employees (deterministic stable-hash split; idempotent — only fills null owners).
- **Honest boundary (documented):** the dedicated `/analytics` page (funnel / channel performance) currently stays **company-wide for all roles** — it's aggregate delivery performance, not per-customer data, and the analytics/learnings engine is shared with the agent; the employee's *own* performance shows on their scoped dashboard KPIs. Per-owner `/analytics` can be layered next if wanted. Segments are also still shared (no `Segment.ownerId` yet).
- **Owner actions (hotspot):** `cd apps/crm && npm run db:migrate:prod` (applies `add_owner_id`), then `npx dotenv -e .env -- npx tsx scripts/backfill-owners.ts`.
- **Verify on preview (after migrate + backfill):** log in as an **employee** → `/customers`, dashboard KPIs, search, `/campaigns` show ONLY their data; `/admin` redirects to `/`; no Admin nav. Log in as **admin** → sees everything + `/admin` (leaderboard + company funnel + forecast). Add a customer as an employee → it's owned by them (appears for them, not for another employee).
- Green: tsc clean · lint baseline unchanged (3) · **158 tests (+3: rollupEmployees + ownership scope)** · `next build` passes.

## PLUS — one-tap demo logins on /login ✅
- Two buttons — **Admin** ("full company view") and **Employee** ("own data only") — auto-fill the SEEDED demo account's email+password and sign in (one tap → straight into the app), so reviewers never type credentials. Uses the exact seeded accounts (`admin@loop.test`, `rahul@loop.test`) from `scripts/seed-users.ts` / NEEDS-HARI-V2 — **demo-only creds meant to be shared, not production secrets**. Honest label "Demo logins — for reviewer access". The manual email/password form (+ disabled Google) stays below.
- (Lint note: used `window.location.assign(next)` instead of an `href =` assignment to satisfy the React-compiler immutability rule.)
- **Verify on preview:** `/login` shows the two demo buttons; tapping **Admin** lands in the admin company view, **Employee** lands in the scoped employee app — no credential entry needed.
- Green: tsc clean · lint baseline unchanged (3) · 158 tests · `next build` passes.

## Part D — Blue re-theme (light + bright) ✅
- Replaced the dark-violet theme with a **LIGHT, bright ENTERPRISE BLUE** system — the owner's "too dark / too purple" feedback. Anchors: **primary #1C59A9 · accent/ring #78A9FF · tint #CDDFF9 · navy text #001141 · white surfaces**. **NO purple/violet anywhere.**
- **Full `:root` token flip** (background/foreground/card/popover/primary/secondary/muted/accent/border/input/ring + channel + chart hues) — the app is token-driven, so cards/tables/sidebar/inputs/dialogs/badges/login/landing/admin all convert in one place. Light surfaces (white cards on a faint cool-blue page), deep-navy text, blue primary, bright-blue accents/focus.
- **Background:** light `#EAF1FC → #FFFFFF` gradient, fixed + seamless (no grid/glow/pattern).
- **Everything de-purpled:** delivery heatmap → blue ramp (`BLUE_SCALE`); recharts series → blue/green/amber/teal (no purple) + axis text on the muted token; **badges** (HIGH_SPENDER → blue, RCS channel → teal, were violet/fuchsia); the `/loop` spotlight glow → blue hue 215 (was 280); the OG share card → blue; the logo **fallback** mark uses the blue `bg-primary` (owner regenerates the PNG to match).
- **Audit:** grep confirms **zero** purple/violet utility classes and zero violet hexes/hues remain. AA: navy on white/tint, white on the deep-blue primary.
- **Verify on preview (owner — I can't render a browser):** audit every page (employee + admin dashboards, customers, campaigns + detail, analytics, loop, studio, login, about, landing) at 390/768/1280 — should be clean light blue, no purple, no white-on-white / dark-on-dark, no scroll seam, tables crisp.
- Green: tsc clean · lint baseline unchanged (3) · **158 tests** · `next build` passes.

---

## ✅ AUTH + BLUE pass complete — Parts A · B · C · PLUS · D on `feat/auth` (not merged)
**A** Add-customer fix · **B** real email+password auth (jose JWT + bcrypt; `/api/receipts` unauth) · **C** per-employee ownership + distinct admin (leaderboard + forecast) · **PLUS** one-tap demo logins · **D** light-blue re-theme (no purple). Each tsc-clean, lint-baseline (3), tests green (**158**, +9 vs BIG-FIX), committed + logged. `main`/`dev`/`feat/expansion` untouched. Owner runs the migrations + seed + backfill on the hotspot (NEEDS-HARI-V2); auth login was verified on the preview after Part B.

## Polish batch (on `feat/auth`) — logo, scroll bug, dashboard, admin distinctness, login intro ✅
1. **Logo / favicon:** the new blue `public/logo.png` is already used everywhere via `<img … object-contain>` (sidebar h-9/h-8, landing, login) — not stretched, transparent bg respected — and the OG card bakes `public/logo.png` at build, so it's auto-updated. Regenerated **`src/app/icon.png`** (favicon) from the new logo with `sharp` (trim transparent padding → 256² transparent) and **removed the stale default `favicon.ico`** so `icon.png` is the sole favicon. `LogoMark` fallback already uses `bg-primary` (blue).
2. **BUG — `/customers` over-scroll into empty space:** the shared `(app)` content wrapper forced `h-full` (viewport height) on every page — only `/loop`'s chat needs that, and on other pages it left dead scroll space below the content. New `components/app-content.tsx` (client) applies `h-full` **only on `/loop`**; all other pages get natural height so the scroll area shrink-wraps the content. Fixed at desktop + 390px; `/loop` chat height chain preserved.
3. **Dashboard:** removed the "Dashboard — StyleArc at a glance…" `PageHeader` intro (kept all content; content now starts with a little top padding).
4. **Admin genuinely distinct from employee:**
   - Sidebar: for **ADMIN**, **Admin is the first nav item**; on login an **admin lands on `/admin`** by default (login redirects ADMIN → `/admin` when no explicit `next`). Employees keep the normal dashboard and never see the Admin link (server-redirected off `/admin`).
   - `/admin` is now a **manager control center**: company KPIs + a **manager-highlights row** (Top performer · Needs attention (most at-risk) · Team attributed revenue) + the admin-only **Forecast** + **employee leaderboard** + **company funnel** — a different layout/emphasis than the employee's operational dashboard, not the same cards retitled. `getDataScope` enforcement intact.
5. **Login intro card:** `/login` is now two-column (stacks on mobile) — a premium **"Built by Hari"** card (photo `public/Hari.png` rounded + blue ring, name, college email `hk0219@srmist.edu.in`, register no `RA2311003011666`, phone `7418692770`) beside the sign-in card. The email/password form, **demo-login buttons**, and disabled Google are unchanged.
- **Verify on preview:** favicon shows the new blue mark; `/customers` no longer over-scrolls (desktop + 390px); dashboard has no intro heading; logging in as **Admin** lands on `/admin` (Admin nav first; highlights + forecast + leaderboard + funnel), as **Employee** lands on the scoped dashboard (no Admin nav); `/login` shows the builder card beside the form on desktop and stacked on mobile, demo buttons still work.
- Green: tsc clean · lint baseline unchanged (3) · 158 tests · `next build` passes.
