# Loop — Walkthrough Video Script (5–6 min)

> Narration is written in first person to read aloud. **SHOW** = what's on screen. **SAY** = your lines. Times are targets; total ≈ 5:30. Keep energy up and pauses short.
> Before recording: see **Tips** at the bottom (warm the channel service, pre-fire one campaign).

---

## 0 · Opening story — why Loop (≈0:30)

**SHOW:** The Loop dashboard on load (logo, lavender background, the opportunity card + stats). Hold it calm.

**SAY:**
> "Most marketing tools help you *send* — but they leave the loop open. You pick a segment, blast a message, and never really learn whether it worked. So the next campaign is just another guess.
>
> I built **Loop** to close that loop. It's an AI co-pilot that finds a revenue opportunity, *proposes* a full campaign — who, what, which channel — and shows the data behind its reasoning. I approve. It executes, attributes the revenue, and **learns** from the result so the next proposal is sharper. That's the name: a **closed loop** — propose, execute, attribute, learn — and a **human in the loop**: it never sends anything on its own. The agent's the hero; I'm always the one who hits go."

---

## 1 · Functional demo — the loop, live (≈1:30)

**SHOW:** Dashboard → the "An opportunity to act on now" card (a real one, e.g. *Win back dormant high-spenders · N customers · ₹X at risk*).

**SAY:**
> "Loop reads my live customer data and surfaces real opportunities — these numbers come straight from the database. Here's a win-back: dormant high-spenders, with the lifetime value that's actually at risk. Let me ask Loop to act on it."

**SHOW:** Click **Ask Loop →**. Lands on `/loop` with the prompt prefilled. Hit send. The **Activity Trace** streams step by step.

**SAY:**
> "Watch what it does — this is the live Activity Trace. First it pulls *campaign learnings* — what's actually converted before. Then it sizes the audience from real data. Then it proposes one full campaign. Notice it's calling its tools **one at a time** — that's deliberate, so every decision is grounded on a real result, not invented."

**SHOW:** The proposal card appears — name, audience size, channel, and the **"Why this campaign"** reasoning with cited numbers.

**SAY:**
> "And here's the proposal — with its reasoning shown. It picked this channel *because* the learnings support it, and it's quoting the real conversion rate and the real audience count. Nothing here is made up; I can trace every number."

**SHOW:** Click **Approve** → campaign detail → click **Fire campaign**. The **live funnel** starts moving (sent → delivered → opened → … ). Then cut to a **pre-fired, completed** campaign showing **attributed revenue** + status COMPLETED.

**SAY:**
> "I approve — and only now can it fire. It goes out through a real delivery pipeline, and the funnel updates live as messages are delivered, opened, clicked. When customers convert, Loop creates attributed orders — so I can see the actual revenue this campaign drove, not a vanity open-rate."

**SHOW:** The **"What Loop learned"** panel (on `/loop` or analytics) — per-channel conversion with confidence.

**SAY:**
> "And that outcome feeds straight back. This is what Loop has learned — per channel, with sample sizes and a confidence flag so it never over-claims on thin data. This is the *same* data the agent grounded its proposal on — one source of truth."

**SHOW:** `/campaigns/new` → the **channel recommendation** under the channel selector; then scroll to the **AI Content Studio** → tap an audience + channel chip → Generate (text + image tabs).

**SAY:**
> "That intelligence isn't trapped in the chat. If I build a campaign by hand, Loop recommends the best channel right here — same grounded model, with a reason. And the Content Studio generates on-brand copy and creative in a tap — chip-driven, no blank page."

---

## 2 · Architecture — two services, one loop (≈1:00)

**SHOW:** The Mermaid architecture diagram from the README (CRM ↔ channel service ↔ Postgres, the receipt loop).

**SAY:**
> "Two services, on purpose. The CRM is a serverless Next.js app — UI, the agent, the data layer. But the *delivery* pipeline needs a long-running worker, a queue, and timers that fire over seconds — and serverless can't hold any of that. So the channel service is a separate persistent Express app.
>
> The CRM fires a batch over HTTP. The channel service accepts it, then emits lifecycle events — sent, delivered, opened, converted — at random delays and **out of order**, calling back to `/api/receipts`. That callback loop mirrors how a real messaging provider's webhooks behave. The receipts are **idempotent**, a pure reducer computes status from the whole event log, that drives the funnel and attribution, and the result feeds the learning loop. One closed loop, two services, talking over HTTP."

---

## 3 · Code walkthrough — three files I can defend (≈1:00)

**SHOW:** Open `apps/crm/src/lib/reducer.ts`.

**SAY:**
> "Three files. First, the reducer. Events arrive out of order and sometimes twice. Instead of mutating a status on each event — which is fragile — I treat the event log as the source of truth and **derive** status as the *max rank* across all events. Out-of-order and duplicates are correct by construction, with no special-casing. It's a pure function, so I unit-test it with no database."

**SHOW:** Open `apps/crm/src/lib/agent/loop.ts` (the turn loop + tool execution).

**SAY:**
> "Second, the agent loop. It's provider-agnostic — it only talks to a neutral `LLMProvider` interface. Each turn: ask the model, run any tools it requested with their inputs validated, feed the real results back, and repeat — bounded so it can't run away. The one tool that matters, `propose_campaign`, only **persists a proposal**. There is no tool that sends. The human approval is a separate step."

**SHOW:** Open `apps/crm/src/lib/learnings.ts` (and mention `learnings-data.ts`).

**SAY:**
> "Third, the learning loop. This turns real fired-campaign outcomes into a confidence-aware per-channel model — it won't trust a channel until it has enough campaigns *and* enough sends. And `getCampaignLearnings` is the single source of truth behind both the agent's tool and the UI panel — so the agent and what I see can never disagree."

---

## 4 · AI-native workflow — how I built it, and how I stress-tested it (≈1:00)

**SHOW:** Briefly: a build-plan doc / a feature branch / `AI-WORKFLOW.md`.

**SAY:**
> "I built this with an AI agent, but I directed it. Every feature started with a written plan and a read-only inspection; the agent proposed an approach, I approved it, it built on a branch, and I verified on a preview before merging. The expensive decisions happened *before* any code.
>
> Two moments that show I was reviewing, not trusting blindly. First: I designed a **provider-agnostic LLM interface** up front — so when Gemini hit quota limits and a free model under-performed, I switched the live provider to OpenAI by changing **one environment variable**, no code changes. Second: watching that Activity Trace, I **caught a hallucination** — a smaller model was citing audience numbers that didn't match the tool result. The fix was forcing those sequential tool calls so every claim is grounded."

**SHOW:** The proposal flow + the approve/fire controls (to anchor the safety claim visually).

**SAY:**
> "And I stress-tested the agent. I threw adversarial prompts and prompt-injection attempts at it, and a request to blast a reckless 90%-off fire-sale. What I verified: it stayed grounded — it didn't invent numbers — and it pushed back on the reckless offer rather than just complying. But the guarantee I actually rely on isn't the model behaving well — it's the **architecture**: Loop physically can't send anything. It only proposes; I approve every campaign; the tools are a small, validated set. So the worst case for a bad or malicious prompt is a proposal that I read and reject. Nothing fires unsupervised. That's safety I can prove, not just hope for."

---

## 5 · Close (≈0:15)

**SHOW:** Back to the dashboard / the deployed app; show the URL.

**SAY:**
> "That's Loop — a closed-loop, human-in-the-loop marketing co-pilot that proposes, executes, attributes, and learns. It's live here — [**your production URL**] — and the full write-up's in the repo. Thanks for watching."

---

## Recording tips
- **Warm the channel service first.** Hit `https://<channel-service>.onrender.com/health` a minute before recording so the free-tier instance is awake — otherwise the first fire waits ~30–50s on cold start. (If it *is* cold on camera, the "Fire again" prompt covers you, but warming avoids the wait.)
- **Pre-fire one campaign** a few minutes before, so you have a **completed funnel with attributed revenue** ready to cut to — don't wait out the live funnel on camera. Fire a *second* one live to show the funnel moving for a few seconds, then cut to the completed one.
- **Keep it tight:** ~5:30. If you're over, trim the code walkthrough to two files (reducer + learnings) and shorten the architecture beat.
- **Have tabs pre-opened:** dashboard, `/loop` (with the prompt ready), a completed campaign detail, `/analytics`, `/campaigns/new`, `/studio`, and the three code files — so there's no fumbling.
- **End on the deployed URL** on screen for a beat.
- **Reduced-motion / animations:** the welcome toast + launcher pulse fire on first load — either let them play (they look intentional) or reload once before recording so they've settled.

---

## Honesty guardrails (so every on-camera claim holds up)
- **Defensible by architecture (always true):** the agent can't send — `propose_campaign` only writes a `PROPOSED` campaign; firing is a separate human action; tools are Zod-validated and bounded; the loop is grounded with `parallel_tool_calls:false` + "never invent numbers."
- **Framed as observed, not guaranteed:** the 90%-discount push-back and injection resistance are *model behaviors I tested and saw* — say "I verified" / "it pushed back," not "it's impossible." If a reviewer re-runs and the model behaves differently, your load-bearing claim — the **approval gate** — still holds.
- **Don't imply live image generation** — the Content Studio serves a curated on-brand library behind a provider interface (the UI says so).
- **Channels are simulated** (no real provider, per the brief) with channel-differentiated probabilities — say that if asked.
