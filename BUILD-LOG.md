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
