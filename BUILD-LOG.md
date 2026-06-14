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

---

## Remaining items — status for review
Built so far on `feat/expansion`: **Item 0 ✅ · 1 ✅ · 2 ✅ · 5 ✅ · 6 ✅ · 7 ✅**. Not yet built: **8** (generative personalization + timing — next) · **9** (page-aware assistant) · **11** (frontend uplift) · **12** (org/admin) · **13** (landing) · **10** (login gate — last). **Items 3 (add customer) & 4 (CSV import) deferred** per owner's revised order (AI intelligence layer 5→6→7 done first); they remain queued. Tag pipeline (Item 2) + scores (Item 5) are the backbone; all derive in-memory so none block on the migration. **The full AI intelligence layer (5→6→7) is complete** — predict → search → propose, all human-in-the-loop.
