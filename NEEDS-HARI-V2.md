# NEEDS HARI — open questions & owner actions (expansion v2)

Things only you can provide or decide. I append here the moment a question arises and keep building the rest. Nothing here blocks later items.

## 🔐 AUTH (Part B, branch `feat/auth`) — run these on your hotspot to test login on the preview
Real email+password auth is built (jose-signed JWT httpOnly cookie + bcrypt). To make it work on the preview:
1. **Set `AUTH_SECRET`** (Vercel env for the `feat/auth` preview, AND your local `apps/crm/.env`). Generate a value with `openssl rand -base64 32` — **do not paste it here / anywhere public**. Without it, login returns a clear "Auth is not fully configured" error.
2. **Apply the migration:** `cd apps/crm && npm run db:migrate:prod` → creates the `User` table (additive, safe).
3. **Seed demo users:** `cd apps/crm && npx dotenv -e .env -- npx tsx scripts/seed-users.ts` (idempotent; bcrypt-hashes the passwords; prints nothing sensitive).
4. **DEMO login credentials** (demo-only, fine for you to type at login):
   - **Admin** — `admin@loop.test` / `loop-admin-2026`
   - Employee — `rahul@loop.test` / `loop-rahul-2026`
   - Employee — `meera@loop.test` / `loop-meera-2026`
   - Employee — `sana@loop.test` / `loop-sana-2026`
5. **Google sign-in (OPTIONAL bonus, NOT implemented yet):** the button shows disabled until `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` exist. Email+password works fully without it. (If you later want real Google, create an OAuth client in Google Cloud Console and I'll wire it.)
6. `/api/receipts` + channel callbacks stay **UNAUTHENTICATED** (verified) — the fire→receipts loop is unaffected.

## 👥 PART C (ownership) — run after seeding users
7. **Apply the ownership migration:** `cd apps/crm && npm run db:migrate:prod` (adds `Customer.ownerId` + `Campaign.ownerId`).
8. **Backfill owners:** `cd apps/crm && npx dotenv -e .env -- npx tsx scripts/backfill-owners.ts` — assigns the 200 customers + 22 campaigns across the seeded employees (deterministic, idempotent), so each employee has data.
9. Then: log in as an **employee** → you see ONLY your own customers/campaigns/dashboard/search; `/admin` redirects you to `/`. Log in as **admin** → everything + `/admin` (employee leaderboard, company funnel, forecast). New customers/campaigns you create are owned by you.

## 🔑 Owner-supplied values
- **[Item 1] Contact details** for `lib/contact.ts` + `/about` + sidebar footer — I've put **placeholders** in; replace with the real ones:
  - `LINKEDIN_URL`, `INSTAGRAM_URL`, `CONTACT_EMAIL`, `CONTACT_PHONE`.
- **[Item 4] Sample CSV columns** — confirm the import columns. I'm assuming: `name, email, phone, persona?, ltv?, totalOrders?` (header row; `persona` one of HIGH_SPENDER/DORMANT/NEW/DISCOUNT_HUNTER/BRAND_LOYAL; `ltv`/`totalOrders` numeric). `sample-customers.csv` ships with these. Tell me if you want different columns.

## ✅ DONE — live DB migrations applied (owner, on hotspot)
Owner applied **both** `add_customer_tags` + `add_customer_branch` and ran **backfill-tags (200/200 tagged)**; `prisma migrate status` = up to date. The live Supabase now has both columns and is fully migrated, so add/import customers + persisted branch work on the preview.
- **Remaining optional:** run the branch backfill so existing rows get a persisted branch (else they use the stable derived one — already correct/consistent): `cd apps/crm && npx dotenv -e .env -- npx tsx scripts/backfill-branch.ts`.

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
