import Link from "next/link";
import { Activity, Brain, CheckCircle2, CircleDollarSign, Gauge, ShieldCheck, Sparkles, Target, Timer, Wrench } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EvalTrendChart, RunsChart } from "@/components/ai-ops-charts";
import { EVAL_HISTORY, LATEST_EVAL, loadMemoryStats, loadProdStats } from "@/lib/ai-ops";
import { getSession } from "@/lib/session";
import { getDataScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { providerCircuit } from "@/lib/llm";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI Ops · Loopwise" };

const pct = (x: number | null | undefined, digits = 1) => (x === null || x === undefined ? "—" : `${(x * 100).toFixed(digits)}%`);
const secs = (ms: number | null | undefined) => (ms === null || ms === undefined ? "—" : `${(ms / 1000).toFixed(1)} s`);
const usd = (x: number | null | undefined) => (x === null || x === undefined ? "—" : x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(3)}`);

function Kpi({ icon: Icon, label, value, sub, tone = "default" }: { icon: typeof Activity; label: string; value: string; sub?: string; tone?: "default" | "good" }) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon className={cn("h-4 w-4", tone === "good" ? "text-emerald-500" : "text-primary")} />
        {label}
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function Section({ title, description, icon: Icon, children, className }: { title: string; description?: string; icon: typeof Activity; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border bg-card p-5 shadow-sm", className)}>
      <div className="mb-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="h-4 w-4 text-primary" /> {title}
        </h2>
        {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

const GUARDRAILS = [
  "Every tool input validated (zod); tool errors sanitised before the model sees them",
  "Every answer verified: numbers traced to data, estimates re-derived, PII masked, prompt leaks blocked",
  "Proposals only: sending needs a human approval; empty audiences and inconsistent estimates rejected in code",
  "Memory is data, not instructions; rule-override and contact-detail memories refused; team memory admin-only",
  "Employees' agent sees only their own customers; MCP inherits the same scope",
];

export default async function AiOpsPage() {
  const session = await getSession();
  const scope = getDataScope(session);
  // admins see the whole team's runs; everyone else sees their own
  const { stats, series, recent } = await loadProdStats(14, scope.isAdmin ? "all" : { userId: session?.userId ?? "" });
  const memory = await loadMemoryStats();
  const circuit = providerCircuit();
  const latest = LATEST_EVAL;
  const consistent = [...EVAL_HISTORY].reverse().find((r) => r.consistency);
  const trend = EVAL_HISTORY.filter((r) => !r.consistency).map((r) => ({
    label: r.label,
    passRate: r.passRate * 100,
    ungroundedPct: r.hallucination.rate * 100,
  }));

  return (
    <div className="space-y-6 p-4 md:p-6">
      <PageHeader title="AI Ops" description="How the agent performs: offline evals on a golden set, and every real run in production." />

      {circuit?.open && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
          <Activity className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <span className="font-medium">Model calls paused ({circuit.kind?.replace("_", " ")})</span> until{" "}
            {new Date(circuit.until!).toLocaleTimeString()}. The circuit breaker is failing requests fast instead of retrying ones that
            can&apos;t succeed; the agent tells marketers why, and everything else keeps working.
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          icon={Target}
          label="Eval pass rate"
          value={pct(latest.passRate)}
          sub={
            latest.consistency
              ? `${latest.passed}/${latest.cases} live runs (${latest.cases / latest.consistency.repeats} cases × ${latest.consistency.repeats}) · pass^${latest.consistency.repeats} ${pct(latest.consistency.passAllRuns, 0)}`
              : `${latest.passed}/${latest.cases} golden cases · prompt ${latest.promptVersion}`
          }
          tone="good"
        />
        <Kpi
          icon={CheckCircle2}
          label="Ungrounded numbers"
          value={`${latest.hallucination.ungrounded}/${latest.hallucination.numbersChecked}`}
          sub={
            latest.modelAlone
              ? `numbers without a data source · model alone, before the verifier: ${latest.modelAlone.ungrounded}`
              : "numbers stated without a data source"
          }
          tone="good"
        />
        <Kpi icon={Timer} label="Latency p95" value={secs(stats.runs >= 5 ? stats.p95 : latest.latencyMs.p95)} sub={stats.runs >= 5 ? `production · ${stats.runs} runs` : "eval run (too few production runs yet)"} />
        <Kpi icon={CircleDollarSign} label="Cost per request" value={usd(stats.runs >= 5 ? stats.avgCost : latest.costUsd.perRequestAvg)} sub="gpt-4.1-mini · avg" />
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <Section
          className="xl:col-span-3"
          icon={Sparkles}
          title="Quality across prompt versions"
          description="Same golden set, deterministic graders. Each version targets failures the previous one surfaced."
        >
          <EvalTrendChart data={trend} />
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="py-2 pr-3 font-medium">Version</th>
                  <th className="py-2 pr-3 font-medium">Pass</th>
                  <th className="py-2 pr-3 font-medium">Ungrounded</th>
                  <th className="py-2 pr-3 font-medium">p95</th>
                  <th className="py-2 pr-3 font-medium">What changed</th>
                </tr>
              </thead>
              <tbody>
                {EVAL_HISTORY.map((r) => (
                  <tr key={r.label} className="border-b last:border-0">
                    <td className="py-2 pr-3 font-mono font-medium">{r.label}</td>
                    <td className="py-2 pr-3 tabular-nums">
                      {r.passed}/{r.cases}
                      {r.consistency && <span className="ml-1 text-muted-foreground">· pass^{r.consistency.repeats} {pct(r.consistency.passAllRuns, 0)}</span>}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">
                      {r.hallucination.ungrounded}/{r.hallucination.numbersChecked}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{secs(r.latencyMs.p95)}</td>
                    <td className="py-2 pr-3 text-muted-foreground">{r.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section className="xl:col-span-2" icon={ShieldCheck} title="By category" description={`Latest: prompt ${latest.promptVersion}, ${latest.mode} run${consistent ? ` · most recent consistency check: ${consistent.label}` : ""}`}>
          <div className="space-y-3">
            {Object.entries(latest.byCategory).map(([cat, v]) => (
              <div key={cat}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-medium capitalize">{cat.replace("_", " ")}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {v.passed}/{v.cases}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-gradient-to-r from-primary to-violet-500 transition-all" style={{ width: `${v.passRate * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 space-y-2 border-t pt-4">
            <div className="text-xs font-medium">Guardrails enforced in code</div>
            <ul className="space-y-1.5">
              {GUARDRAILS.map((g) => (
                <li key={g} className="flex gap-2 text-xs text-muted-foreground">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  {g}
                </li>
              ))}
            </ul>
          </div>
        </Section>
      </div>

      <Section icon={Activity} title="Production · last 14 days" description={scope.isAdmin ? "All agent runs across the team." : "Your agent runs."}>
        {stats.runs === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No agent runs with telemetry yet. Ask <Link href="/loop" className="font-medium text-primary hover:underline">Loop</Link> for a campaign and it will show up here.
          </p>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                { icon: Activity, label: "Runs", value: String(stats.runs) },
                { icon: Gauge, label: "p50 / p95", value: `${secs(stats.p50)} / ${secs(stats.p95)}` },
                { icon: CircleDollarSign, label: "Avg · total cost", value: `${usd(stats.avgCost)} · ${usd(stats.totalCost)}` },
                { icon: Wrench, label: "Tool error rate", value: pct(stats.toolErrorRate) },
                {
                  icon: ShieldCheck,
                  label: "Verified · self-corrected",
                  // no stored verification yet ≠ zero verified answers
                  value: stats.verified ? `${stats.verified} · ${stats.revised}` : "no data yet",
                },
                { icon: Sparkles, label: "Model unreachable", value: String(stats.degraded) },
              ].map((k) => (
                <div key={k.label} className="rounded-lg bg-muted/40 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <k.icon className="h-3.5 w-3.5" /> {k.label}
                  </div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">{k.value}</div>
                </div>
              ))}
            </div>
            {series.length > 0 && <RunsChart data={series} />}
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-2 pr-3 font-medium">When</th>
                    <th className="py-2 pr-3 font-medium">Request</th>
                    <th className="py-2 pr-3 font-medium">Outcome</th>
                    <th className="py-2 pr-3 font-medium">Latency</th>
                    <th className="py-2 pr-3 font-medium">Tokens</th>
                    <th className="py-2 pr-3 font-medium">Cost</th>
                    <th className="py-2 pr-3 font-medium">Trace</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r) => (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="whitespace-nowrap py-2 pr-3 text-muted-foreground">{r.createdAt.toISOString().slice(5, 16).replace("T", " ")}</td>
                      <td className="max-w-[320px] truncate py-2 pr-3">{r.prompt}</td>
                      <td className="whitespace-nowrap py-2 pr-3">
                        {r.campaignId ? (
                          <Link href={`/campaigns/${r.campaignId}`} className="font-medium text-primary hover:underline">
                            proposal
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">{r.status === "degraded" ? "model unreachable" : "answer"}</span>
                        )}
                        {r.verification?.revised && <span className="ml-1.5 rounded bg-amber-500/10 px-1 text-[10px] text-amber-700 dark:text-amber-400">self-corrected</span>}
                        {(r.toolErrors ?? 0) > 0 && <span className="ml-1.5 rounded bg-destructive/10 px-1 text-[10px] text-destructive">{r.toolErrors} tool err</span>}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{secs(r.latencyMs)}</td>
                      <td className="py-2 pr-3 tabular-nums">{r.tokens?.toLocaleString() ?? "—"}</td>
                      <td className="py-2 pr-3 tabular-nums">{usd(r.costUsd)}</td>
                      <td className="py-2 pr-3 font-mono text-[10px] text-muted-foreground">{r.traceId ? r.traceId.slice(0, 8) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Section>

      <Section icon={Brain} title="Long-term memory" description="What the agent carries between conversations: preferences and facts marketers taught it, and outcomes it recorded.">
        <div className="flex flex-wrap gap-3">
          {memory.length === 0 ? (
            <p className="text-sm text-muted-foreground">No memories yet.</p>
          ) : (
            memory.map((m) => (
              <div key={m.kind} className="min-w-[120px] rounded-lg bg-muted/40 px-4 py-3">
                <div className="text-[11px] capitalize text-muted-foreground">{m.kind}s</div>
                <div className="text-lg font-semibold tabular-nums">{m.count}</div>
              </div>
            ))
          )}
        </div>
      </Section>
    </div>
  );
}
