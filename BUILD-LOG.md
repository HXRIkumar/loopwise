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

---

## Remaining items — status for review
Built so far on `feat/expansion`: **Item 0 ✅ · Item 1 ✅ · Item 2 ✅**. Not yet built (in order, login last): **3** (add customer) · **4** (CSV import) · **5** (predictive scoring) · **6** (NLP search) · **7** (trigger proposals) · **8** (generative personalization + timing) · **9** (page-aware assistant) · **11** (frontend uplift) · **12** (org/admin) · **13** (landing) · **10** (login gate — last). The Item 2 tag pipeline + (forthcoming) scores are the backbone 5/6/7 read from; all derive in-memory so none block on the migration.
