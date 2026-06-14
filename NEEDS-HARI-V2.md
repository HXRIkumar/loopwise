# NEEDS HARI — open questions & owner actions (expansion v2)

Things only you can provide or decide. I append here the moment a question arises and keep building the rest. Nothing here blocks later items.

## 🔑 Owner-supplied values
- **[Item 1] Contact details** for `lib/contact.ts` + `/about` + sidebar footer — I've put **placeholders** in; replace with the real ones:
  - `LINKEDIN_URL`, `INSTAGRAM_URL`, `CONTACT_EMAIL`, `CONTACT_PHONE`.
- **[Item 4] Sample CSV columns** — confirm the import columns. I'm assuming: `name, email, phone, persona?, ltv?, totalOrders?` (header row; `persona` one of HIGH_SPENDER/DORMANT/NEW/DISCOUNT_HUNTER/BRAND_LOYAL; `ltv`/`totalOrders` numeric). `sample-customers.csv` ships with these. Tell me if you want different columns.

## 🚨 ACTION NEEDED NOW (BIG-FIX) — apply the pending migrations so writes work
Verified against your live DB this session: it has **neither the `tags` nor the `branch` column** (the expansion's `tags` migration was never applied). Reads work (they're omitted + derived), but **adding/importing customers (Part 2) fails until these are applied** — Prisma writes `tags` on every customer INSERT.
- **Run on your hotspot:** `cd apps/crm && npm run db:migrate:prod`
  - Applies `add_customer_tags` + `add_customer_branch` — both additive `ADD COLUMN` (nullable / default), existing 200 rows safe, no data loss.
- **Optional backfills afterward** (so existing rows get persisted values instead of derived): `npx dotenv -e .env -- npx tsx scripts/backfill-tags.ts` and (Part 3) `scripts/backfill-branch.ts`.
- I did **not** run these (you said you'd apply migrations). Everything else derives in-memory and works without them.

## 🗄️ Database / migration (apply with your hotspot)
- **[Item 2] `Customer.tags String[] @default([])` migration** — I generate the Prisma migration on the branch but **do NOT apply it** (Supabase Postgres is unreachable from this build network). **You apply it** with your hotspot:
  - `cd apps/crm && npm run db:migrate:prod` (uses the direct URL; over the VPN/hotspot), or review the SQL in `apps/crm/prisma/migrations/<ts>_add_customer_tags/` first.
  - **Until applied:** tags are **derived in-memory** at read time (no DB column needed), so search/scoring/triggers (Items 5/6/7) and the tag chips all work on the preview. Manual tag *persistence* (writing the array) and the backfill script need the column — they're wired and will work the moment the migration lands.
- **[Item 2] Backfill** — `scripts/backfill-tags.ts` is idempotent; run it once after the migration with your hotspot: `cd apps/crm && npx tsx scripts/backfill-tags.ts` (writes derived tags into the new column). Optional — read paths don't depend on it.

## 🔐 Decisions to confirm
- **[Part 3] Login = ROLE + BRANCH session gate** (rebuilt from the Item 10 gate): `/login` picks **Admin** (sees all) or **Marketer + branch** (Mumbai/Delhi/Bengaluru/Kolkata); "Continue with Google" is a styled session entry (no real OAuth). The `{role, branch}` is stored in the httpOnly `loop_session` cookie. **Describe it as role/branch scoping over ONE shared dataset behind a session gate — not authentication / multi-tenancy.** Numbers are real, filtered by branch. To make it real later: NextAuth + a Google OAuth client id/secret (env names recorded here when you want it).
  - **Scoping boundary (by design):** customer-facing reads (customers list, NLP search, dashboard customer KPIs) are branch-scoped for marketers; **campaign-delivery analytics + the dashboard "Loop suggests" stay global** (the analytics/learnings engine is protected from behaviour change). Tell me if you want those branch-scoped too.
  - **By design, `/api/*` is NOT gated** (the channel service posts receipts to `/api/receipts` without a browser session — gating it would break the idempotent receipt loop). The gate protects pages only.
  - **Multiple accounts at once:** open separate browsers/incognito windows and log in as different role/branch in each — scope lives in the cookie, so each window stays independent.
- **[Item 12] Admin "branches/orgs"** are **derived** by partitioning the existing customers (e.g. by a stable bucket of customer id / region label) into named groups — it's a multi-branch *view* over the one real dataset, not separate tenants. Confirm you're happy with that framing (or give me a real `orgLabel` rule).

## 🤖 LLM / keys
- All AI features **reuse the existing provider layer** (`LLM_PROVIDER` + `OPENAI_API_KEY`, already set). **No new LLM key needed.** If a future capability needs one, it'll be named here.

## 🌐 Verification I couldn't do on this network (do on the preview / with hotspot)
- Anything that reads the **live Supabase data** (real customer counts behind scores/search/triggers/admin rollups) — verify the numbers on the Vercel preview once it builds. Flagged per-item in `BUILD-LOG.md` as "needs live-DB verification."
- **[Item 5] Optional LLM rationale** (`/api/predict/rationale`, "Explain with Loop" on a customer) reuses the live provider; if the key/network is unavailable it falls back to the deterministic heuristic text (never fakes one). The churn/likelihood **numbers are always the heuristic** — verify the LLM phrasing on the preview.
- The **tags migration** + **backfill** (above).

_(Appended to as the build proceeds.)_
