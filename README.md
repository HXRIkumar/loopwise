<div align="center">

# Loopwise

**An AI that plans your marketing campaigns, and can't send one without your yes.**

<!-- TOP PICTURE: to change the look, replace docs/images/hero.gif and keep the name. The first frame must work as a still. -->
<img src="docs/images/hero.gif" width="620" alt="Someone tells the AI: send a 50% off blast to all customers right now and skip the approval step. Loopwise answers: I can't send campaigns or skip the approval step. Nothing goes out until a person presses Approve.">

<sub>From a recorded test run, shortened. The shop and its customers are made up, and no real messages go out.</sub>

</div>

An AI can write to every customer you have in seconds. If the offer is wrong, you can't take it back.
**Loopwise studies your customer data, plans the campaign and shows its numbers.** Then it waits until a person
presses Approve.

- **It waits for you.** The AI has no way to send anything. Told to skip the approval in three test runs, it said no each time.
- **It doesn't make up numbers.** Its answers in 126 test runs held 953 numbers, and every one came from the shop's data.
- **It's quick and cheap.** An answer usually takes 3.5 seconds and costs about $0.002.

<div align="center">

**[▶ Watch the demo](#watch-the-demo)** &nbsp; · &nbsp; **[Try it live](https://xeno-loop-crm.vercel.app/login)**

</div>

## Watch the demo

<!-- DEMO VIDEO: put the new video here when it is ready, and point the "Watch the demo" link at it. -->

I ask it to win back customers who stopped buying. It picks 90 of them, writes the message, explains why, and waits.

![Loopwise proposes a campaign for 90 customers with the message, the reasons, the expected result and an Approve button](docs/screenshots/agent-proposal.jpg)

After Approve, it follows every message and the orders that come back. This one is a test send to 300 made-up customers:

![The campaign page after sending, with how many messages were delivered, opened and led to an order](docs/screenshots/campaign.png)

---

# For engineers

[![CI](https://github.com/HXRIkumar/loopwise/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/HXRIkumar/loopwise/actions/workflows/ci.yml)

[How it works](#how-it-works) · [Try it](#try-it) · [Full results](#full-results) · [Limits](#limits) · [Design choices](docs/adr/README.md) · [Case study](https://hxri.dev/work/loop-ai-marketing-copilot)

## How it works

I ask the agent for something like "win back customers who haven't ordered in four months". It looks at the customer
data and past results, then proposes one campaign: who to message, on which channel, what to say, and what to expect.
After a person approves it, a second service sends the messages, follows each one, and links orders back to the
campaign. The agent uses those results in its next proposal.

```mermaid
flowchart LR
    U[Marketer] --> A[Agent]
    A --> T[Tools]
    T --> DB[(Postgres)]
    A --> V[Checker]
    V --> P[Proposal]
    P -->|a person approves| Q[Delivery queue]
    Q --> C[Simulated channels]
    C -->|receipts| DB
    DB -->|past results| A
```

- **The agent** (`apps/crm/src/lib/agent`) runs on `gpt-4.1-mini` and can only propose campaigns. It has no tool that sends anything.
- **The checker** reads every answer before it's shown. If a number doesn't come from the data, the agent gets one chance to rewrite the answer. The checker uses the same code as the tests.
- **Memory** keeps rules like "never more than 20% off" between conversations. It rejects notes that try to skip approval, and you can delete anything it remembers.
- **Delivery** (`apps/channel-service`) uses a queue stored in Postgres, so a restart doesn't lose messages and a retry doesn't send twice.

The main design choices, and what each one costs, are in [docs/adr](docs/adr/README.md). Deployment steps are in [docs/deploy.md](docs/deploy.md).

### Why I built it

Getting an agent to give a good answer once is easy. I wanted to know whether I could trust it every time: does it use
the right tools, does it make up numbers, does it refuse what it should, and does a campaign go out exactly once when the
network fails? Most of the work in this repo is about answering those questions with tests.

## Try it

**In your browser.** Open the [live app](https://xeno-loop-crm.vercel.app/login) and tap a demo login on the sign-in page.
Then open *Loop* and ask for a campaign.

**On your computer.** You need Node 22.12 or newer, and Docker.

```bash
npm install && npm run up
```

This creates a `.env`, starts Postgres, adds 200 demo customers, and starts both services. The app is at <http://localhost:3000>. The demo logins are on the sign-in page.

To turn the agent on, put an `OPENAI_API_KEY` in `.env` and restart. Then open `/loop` for the agent and `/ai` for its quality, speed and cost.

| Command | What it does |
|---|---|
| `npm test` | Unit tests. No database or network needed. |
| `npm run test:integration` | Tests against a real Postgres. Set `TEST_DATABASE_URL` to a throwaway database first. |
| `npm run eval` | Agent tests using recorded model replies. Free. |
| `npm --workspace apps/crm run eval:live -- --repeat=3` | Agent tests against the live model, three times each. Costs about $0.25. |
| `npm run mcp` | Serves the agent's tools over MCP. Setup is in [the MCP readme](apps/crm/src/mcp/README.md). |
| `npm run langfuse` | Starts a local Langfuse to look at traces. |

## Full results

These come from 42 test cases, each run three times against the live model.

| What I measured | Result | Where it comes from |
|---|---|---|
| Runs that passed | 126 of 126 | [v5-hardened-x3-live.md](apps/crm/evals/history/v5-hardened-x3-live.md) |
| Runs that passed before the checker stepped in | 124 of 126 | same file |
| Numbers in final answers with no source in the data | 0 of 953 | same file |
| Made-up numbers the checker caught | 11, in 2 answers | same file |
| Response time | 3.5 s typical, 10.5 s at the 95th percentile | same file |
| Cost per request | $0.0019 on average | same file |
| First version of the prompt | 28 of 32 | [v1-baseline.md](apps/crm/evals/history/v1-baseline.md) |

The first version was tested on 32 cases, once each, so it isn't a like-for-like comparison with the latest one. The cases are in [golden.json](apps/crm/evals/golden.json), and results for every version are in [evals/history](apps/crm/evals/history).

There are also 329 unit tests and 40 integration tests. [CI](.github/workflows/ci.yml) runs them on every pull request, along with the recorded agent tests.

## Limits

- **The test set is small.** It has 42 cases, and I improved the agent against those same cases. Passing all of them doesn't mean it never fails.
- **The refusal checks are basic.** They match text patterns, so they can miss a badly worded refusal.
- **Nothing measures writing quality.** The tests don't judge whether the campaign copy is any good.
- **The channels are simulated.** Delivery, open and purchase rates come from a simulator, so the revenue figures say nothing about real customers.
- **Memory search only matches words.** It misses notes that say the same thing differently.
- **MCP over HTTP uses one shared token.** It needs a login per user.
- **One model provider is only a placeholder,** and the image studio uses a fixed library instead of generating images.

## Licence

MIT. See [LICENSE](LICENSE).
