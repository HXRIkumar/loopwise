import Link from "next/link";
import { Brain, Cpu, Gauge, ShieldCheck, Wrench } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ChatPanel } from "@/components/chat-panel";
import { LearningsPanel } from "@/components/learnings-panel";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { PROMPT_VERSION } from "@/lib/agent/prompts";
import { TOOLS } from "@/lib/agent/tools";

export const dynamic = "force-dynamic";

async function loadMemories(userId: string | null) {
  try {
    return await prisma.agentMemory.findMany({
      where: { OR: [{ ownerUserId: userId }, { ownerUserId: null }] },
      orderBy: [{ kind: "asc" }, { createdAt: "desc" }],
      take: 8,
      select: { id: true, kind: true, content: true, ownerUserId: true, source: true },
    });
  } catch {
    return []; // memory table not migrated yet: the page still works
  }
}

const KIND_STYLE: Record<string, string> = {
  preference: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  fact: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  outcome: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
};

export default async function LoopPage({ searchParams }: { searchParams: Promise<{ prompt?: string }> }) {
  const { prompt } = await searchParams;
  const session = await getSession();
  const memories = await loadMemories(session?.userId ?? null);
  const toolCount = Object.keys(TOOLS).length;

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Loop" description="Your AI marketing agent. It proposes campaigns with the evidence shown; you approve." />
      <div className="min-h-0 flex-1">
        <div className="mx-auto grid h-full max-w-6xl grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-h-0 lg:border-r">
            <ChatPanel initialPrompt={prompt} />
          </div>

          {/* context rail: what the agent grounds on and what it remembers */}
          <aside className="hidden min-h-0 space-y-4 overflow-y-auto p-4 lg:block">
            <LearningsPanel />

            <section className="rounded-xl border bg-card p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <Brain className="h-4 w-4 text-violet-500" /> What Loop remembers
                </h3>
                <span className="text-xs text-muted-foreground">{memories.length}</span>
              </div>
              {memories.length === 0 ? (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Nothing yet. Tell Loop a standing rule, like <span className="font-medium text-foreground">“remember: no discounts above 20%”</span>,
                  and it will apply it to every future proposal. Approved campaigns are remembered automatically.
                </p>
              ) : (
                <ul className="space-y-2">
                  {memories.map((m) => (
                    <li key={m.id} className="text-xs leading-snug">
                      <span className={`mr-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${KIND_STYLE[m.kind] ?? ""}`}>
                        {m.kind}
                      </span>
                      <span className="text-foreground/90">{m.content}</span>
                      {m.ownerUserId === null && <span className="ml-1 text-[10px] text-muted-foreground">· team</span>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl border bg-card p-4 shadow-sm">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <Cpu className="h-4 w-4 text-primary" /> Under the hood
              </h3>
              <ul className="space-y-2.5 text-xs text-muted-foreground">
                <li className="flex gap-2">
                  <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    <span className="font-medium text-foreground">{toolCount} tools</span>, validated and traced; read-only except proposing and
                    saving memory. Nothing is ever sent without your approval.
                  </span>
                </li>
                <li className="flex gap-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    <span className="font-medium text-foreground">Self-verified answers</span>: every number is traced to data, estimates are
                    re-derived, contact details are masked.
                  </span>
                </li>
                <li className="flex gap-2">
                  <Gauge className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Prompt <span className="font-mono font-medium text-foreground">{PROMPT_VERSION}</span>, evaluated on a golden set in CI.{" "}
                    <Link href="/ai" className="font-medium text-primary hover:underline">
                      See AI Ops →
                    </Link>
                  </span>
                </li>
              </ul>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
