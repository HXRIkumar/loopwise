import Link from "next/link";
import { ArrowRight, Brain, Sparkles, Send, BarChart3, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export const metadata = {
  title: "Loopwise — Close the marketing loop",
  description:
    "Loopwise is StyleArc's AI marketing co-pilot: understand customers, predict churn & intent, propose campaigns, personalize, and learn from results — human-in-the-loop.",
};

const FEATURES = [
  {
    icon: Brain,
    title: "Understand & predict",
    body: "Live churn-risk and purchase-likelihood scores on every customer, from real RFM signals — plus plain-English search over your base.",
  },
  {
    icon: Sparkles,
    title: "Propose, don't auto-send",
    body: "The agent detects opportunities and drafts a full campaign with its reasoning shown. You approve before anything fires.",
  },
  {
    icon: Send,
    title: "Personalize the send",
    body: "On-brand copy grounded in what the segment actually buys, with the best channel and send-time derived from real engagement.",
  },
  {
    icon: BarChart3,
    title: "Attribute & learn",
    body: "Every send is attributed to revenue and feeds a learning loop, so the next recommendation is sharper than the last.",
  },
];

/** Marketing/landing page (Item 13). Standalone on the shared background (no app shell — it lives at
 *  the root, outside the (app) group). "Launch app" enters the app; once the login gate (Item 10) is
 *  in place, that navigation routes through /login. Reuses existing components; no new infra. */
export default function LandingPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col px-5 py-8 sm:py-14">
      {/* top bar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Loopwise" className="h-8 w-auto object-contain" />
          <span className="text-base font-semibold tracking-tight">Loopwise</span>
        </div>
        <Link href="/about" className="text-sm text-muted-foreground hover:text-foreground">
          About
        </Link>
      </div>

      {/* hero */}
      <section className="flex flex-1 flex-col items-center justify-center py-16 text-center sm:py-24">
        <span className="mb-5 inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs font-medium text-foreground/80 shadow-xs">
          <Sparkles className="h-3.5 w-3.5 text-primary" /> AI marketing co-pilot for StyleArc
        </span>
        <h1 className="max-w-3xl text-balance text-4xl font-semibold tracking-[-0.035em] sm:text-6xl">
          Close the marketing loop
        </h1>
        <p className="mt-5 max-w-2xl text-balance text-lg leading-relaxed text-muted-foreground">
          Understand your customers, predict who&apos;s about to churn or buy, and let Loop propose the
          right campaign — grounded in real data, with you in control of every send.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Button asChild size="lg">
            <Link href="/">
              Launch app <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/loop">
              <Sparkles className="h-4 w-4" /> Meet the agent
            </Link>
          </Button>
        </div>
        <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock className="h-3.5 w-3.5" /> Human-in-the-loop — the agent proposes, you approve, nothing
          fires unsupervised.
        </p>
      </section>

      {/* the loop — the four stages, in order, with outcomes flowing back into the next proposal */}
      <section aria-label="How the loop works" className="relative lg:pb-12">
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f, i) => (
            <li key={f.title}>
              <Card className="h-full p-5 transition-shadow hover:shadow-pop">
                <div className="flex items-center justify-between">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <f.icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="eyebrow">Step {i + 1}</span>
                </div>
                <h2 className="mt-4 text-[15px] font-semibold tracking-[-0.01em]">{f.title}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
              </Card>
            </li>
          ))}
        </ol>
        <div
          aria-hidden
          className="absolute bottom-3 left-[12.5%] right-[12.5%] hidden h-6 rounded-b-2xl border-x border-b border-dashed border-primary/35 lg:block"
        />
        <span className="absolute bottom-0 left-1/2 hidden -translate-x-1/2 whitespace-nowrap bg-background px-3 font-mono text-[10.5px] uppercase tracking-[0.06em] text-primary/80 lg:block">
          learnings feed the next proposal
        </span>
      </section>

      <footer className="mt-12 flex flex-col items-center gap-2 text-center text-xs text-muted-foreground">
        <p>The loop: understand → predict → propose → personalize → approve → send → attribute → learn.</p>
        <Link href="/" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          Enter Loopwise <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </footer>
    </main>
  );
}
