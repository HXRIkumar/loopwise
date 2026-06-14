"use client";

import { useRef, useState } from "react";
import {
  Sparkles,
  Image as ImageIcon,
  RefreshCw,
  Check,
  ThumbsUp,
  ThumbsDown,
  Loader2,
  Copy,
  Download,
  Upload,
  Info,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { CHANNELS, CHANNEL_LABEL } from "@/lib/display";
import { cn } from "@/lib/utils";
import { CREATIVE_LIBRARY } from "@/lib/content-studio/library";
import type { GeneratedCreative } from "@/lib/content-studio";
import type { SegmentContext } from "@/lib/personalize/context";
import type { Channel, Persona } from "@prisma/client";

/**
 * AI Content Studio (rebuilt, Part B3) — two tabs: Generate Text | Generate Image, with shared
 * Channel + tappable Audience tags (no typing required to start). Text reuses the agent's
 * draft_message capability (/api/studio/text); Image uses the ImageProvider library (/api/studio/
 * generate) with full-library rotation on "Show another". Images are honestly labelled as a curated
 * library prototype. Two-column on desktop, stacked on mobile.
 */
type Audience = { key: string; label: string; persona?: string; theme: string };

const AUDIENCE: Audience[] = [
  { key: "high", label: "High Spender", persona: "HIGH_SPENDER", theme: "loyalty" },
  { key: "dormant", label: "Dormant", persona: "DORMANT", theme: "winback" },
  { key: "new", label: "New", persona: "NEW", theme: "new" },
  { key: "discount", label: "Discount Hunter", persona: "DISCOUNT_HUNTER", theme: "discount" },
  { key: "loyal", label: "Brand Loyal", persona: "BRAND_LOYAL", theme: "loyalty" },
  { key: "festive", label: "Festive", theme: "festive" },
];
const PERSONA_TO_AUD: Record<string, string> = {
  HIGH_SPENDER: "high",
  DORMANT: "dormant",
  NEW: "new",
  DISCOUNT_HUNTER: "discount",
  BRAND_LOYAL: "loyal",
};

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        active ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}

/** The creative image with a graceful on-brand placeholder when the file is missing (onError).
 *  Key it by imageUrl so a new creative resets the failed state. Reused in the builder preview. */
export function CreativeThumb({ creative, className }: { creative: GeneratedCreative; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        className={cn(
          "flex aspect-[4/3] w-full items-center justify-center rounded-lg border bg-gradient-to-br from-primary/20 via-primary/10 to-primary/[0.04]",
          className
        )}
      >
        <div className="px-3 text-center">
          <ImageIcon className="mx-auto h-7 w-7 text-primary/70" />
          <p className="mt-1.5 text-sm font-medium text-primary/80">On-brand creative</p>
          <p className="text-[11px] text-muted-foreground">image pending</p>
        </div>
      </div>
    );
  }
  return (
    // Dynamic library asset; onError swaps to a placeholder (real PNGs dropped in later) — next/image can't fall back on a missing file.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={creative.imageUrl}
      alt={creative.altText}
      onError={() => setFailed(true)}
      className={cn("aspect-[4/3] w-full rounded-lg border object-cover", className)}
    />
  );
}

export function ContentStudio({
  defaultChannel,
  defaultPersona,
  onUse,
  onUseText,
  className,
}: {
  defaultChannel?: Channel;
  defaultPersona?: Persona;
  onUse?: (creative: GeneratedCreative) => void;
  onUseText?: (copy: string) => void;
  className?: string;
}) {
  const [tab, setTab] = useState<"text" | "image">("image");
  const [channel, setChannel] = useState<Channel>(defaultChannel ?? "WHATSAPP");
  const [audienceKey, setAudienceKey] = useState<string>(
    (defaultPersona && PERSONA_TO_AUD[defaultPersona]) || "dormant"
  );
  const audience = AUDIENCE.find((a) => a.key === audienceKey);

  // ---- text ----
  const [instruction, setInstruction] = useState("");
  const [copy, setCopy] = useState<string | null>(null);
  const [copyLoading, setCopyLoading] = useState(false);
  const [copyErr, setCopyErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [textUsed, setTextUsed] = useState(false);
  const [personalize, setPersonalize] = useState(true); // Item 8: weave in real CRM context
  const [injected, setInjected] = useState<SegmentContext | null>(null);

  // ---- image ----
  const [imgPrompt, setImgPrompt] = useState("");
  const [uploads, setUploads] = useState<string[]>([]); // object URLs — reference-only prototype
  const [creative, setCreative] = useState<GeneratedCreative | null>(null);
  const [imgLoading, setImgLoading] = useState(false);
  const [imgErr, setImgErr] = useState<string | null>(null);
  const [imgUsed, setImgUsed] = useState(false);
  const [vote, setVote] = useState<"up" | "down" | null>(null);
  const nonceRef = useRef(0);

  async function generateText() {
    setCopyLoading(true);
    setCopyErr(null);
    setCopied(false);
    setTextUsed(false);
    setInjected(null);
    try {
      const res = await fetch("/api/studio/text", {
        method: "POST",
        headers: { "content-type": "application/json" },
        // The instruction is the creative brief (or blank → channel + audience alone); the route
        // generates on-brand copy via the agent's LLM provider, optionally with real CRM context.
        body: JSON.stringify({
          channel,
          persona: audience?.persona,
          instruction: instruction.trim() || undefined,
          personalize: personalize && !!audience?.persona,
        }),
      });
      if (!res.ok) {
        setCopyErr("Couldn't generate copy. Try again.");
        return;
      }
      const d = (await res.json()) as { messageTemplate: string; injectedContext: SegmentContext | null };
      setCopy(d.messageTemplate);
      setInjected(d.injectedContext ?? null);
    } catch {
      setCopyErr("Network error reaching the studio.");
    } finally {
      setCopyLoading(false);
    }
  }

  async function generateImage(nonce: number) {
    setImgLoading(true);
    setImgErr(null);
    setImgUsed(false);
    setVote(null);
    try {
      const res = await fetch("/api/studio/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel, theme: audience?.theme, persona: audience?.persona, nonce }),
      });
      if (!res.ok) {
        setImgErr("Couldn't generate creative. Try again.");
        return;
      }
      setCreative((await res.json()) as GeneratedCreative);
    } catch {
      setImgErr("Network error reaching the studio.");
    } finally {
      setImgLoading(false);
    }
  }

  function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []).slice(0, 4);
    setUploads(files.map((f) => URL.createObjectURL(f)));
  }
  async function copyToClipboard() {
    if (!copy) return;
    try {
      await navigator.clipboard.writeText(copy);
      setCopied(true);
    } catch {
      /* clipboard blocked — no-op */
    }
  }

  return (
    <Card className={cn("border-primary/20", className)}>
      <CardContent className="space-y-4 p-5 sm:p-6">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-primary">
            <Sparkles className="h-4 w-4" /> AI Content Studio
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Generate on-brand campaign copy and creative. Tap an audience and a channel to start — no
            typing required.
          </p>
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(v as "text" | "image")}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="text">Generate Text</TabsTrigger>
            <TabsTrigger value="image">Generate Image</TabsTrigger>
          </TabsList>

          {/* shared controls */}
          <div className="mt-4 space-y-3">
            <div className="space-y-2">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">Target audience</div>
              <div className="flex flex-wrap gap-2">
                {AUDIENCE.map((a) => (
                  <Chip key={a.key} active={audienceKey === a.key} onClick={() => setAudienceKey(a.key)}>
                    {a.label}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">Channel</div>
              <div className="flex flex-wrap gap-2">
                {CHANNELS.map((c) => (
                  <Chip key={c} active={channel === c} onClick={() => setChannel(c)}>
                    {CHANNEL_LABEL[c]}
                  </Chip>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            {/* ---- left: per-tab controls ---- */}
            <div>
              <TabsContent value="text" className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-xs uppercase tracking-wide text-muted-foreground">
                    Instruction (optional)
                  </label>
                  <Textarea
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    rows={3}
                    placeholder="e.g. Warm win-back with a 20% off nudge"
                  />
                </div>
                {audience?.persona && (
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={personalize}
                      onChange={(e) => setPersonalize(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--primary)]"
                    />
                    Personalize with real CRM data (top categories &amp; traits for {audience.label})
                  </label>
                )}
                <Button onClick={generateText} disabled={copyLoading} className="w-fit">
                  {copyLoading ? <Loader2 className="animate-spin" /> : <Sparkles />} Generate copy
                </Button>
                {copyErr && <p className="text-sm text-destructive">{copyErr}</p>}
              </TabsContent>

              <TabsContent value="image" className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-xs uppercase tracking-wide text-muted-foreground">
                    Image prompt (optional)
                  </label>
                  <Input
                    value={imgPrompt}
                    onChange={(e) => setImgPrompt(e.target.value)}
                    placeholder="e.g. Festive flat-lay, warm tones"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground hover:bg-muted">
                    <Upload className="h-3.5 w-3.5" /> Upload from drive or device — JPG/PNG up to 10MB
                    <input type="file" accept="image/png,image/jpeg" multiple className="hidden" onChange={onUpload} />
                  </label>
                  {uploads.length > 0 && (
                    <div className="flex gap-2">
                      {uploads.map((u) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={u} src={u} alt="reference" className="h-12 w-12 rounded border object-cover" />
                      ))}
                      <span className="self-center text-[11px] text-muted-foreground">reference only (prototype)</span>
                    </div>
                  )}
                </div>
                <Button onClick={() => { nonceRef.current = 0; generateImage(0); }} disabled={imgLoading} className="w-fit">
                  {imgLoading ? <Loader2 className="animate-spin" /> : <Sparkles />} Generate creative
                </Button>
                {imgErr && <p className="text-sm text-destructive">{imgErr}</p>}
                <p className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/[0.04] px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span>
                    <span className="font-medium text-foreground">Note:</span> a live image-generation
                    model isn&apos;t connected in this build — images are served from Loop&apos;s curated
                    on-brand library. In production, a real image model plugs in behind this same interface.
                  </span>
                </p>
                <p className="text-[11px] text-muted-foreground">Loop library · {CREATIVE_LIBRARY.length} on-brand assets</p>
              </TabsContent>
            </div>

            {/* ---- right: preview ---- */}
            <div className="min-w-0">
              {tab === "text" ? (
                copy ? (
                  <div className="space-y-3 rounded-lg border bg-card p-3">
                    {injected && (injected.topCategories.length > 0 || injected.topTags.length > 0) && (
                      <div className="rounded-md border border-primary/20 bg-primary/[0.04] px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
                        <span className="font-medium text-primary">Personalized with real data:</span>{" "}
                        {injected.topCategories.length > 0 && (
                          <>top categories {injected.topCategories.map((c) => c.category).join(", ")}</>
                        )}
                        {injected.topTags.length > 0 && <> · traits {injected.topTags.join(", ")}</>}
                        {injected.customerCount > 0 && <> · across {injected.customerCount} customers</>}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{copy}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="outline" size="sm" onClick={copyToClipboard}>
                        <Copy className="h-3.5 w-3.5" /> {copied ? "Copied" : "Copy"}
                      </Button>
                      {onUseText &&
                        (textUsed ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                            <Check className="h-3.5 w-3.5" /> Added to campaign
                          </span>
                        ) : (
                          <Button size="sm" onClick={() => { onUseText(copy); setTextUsed(true); }}>
                            <Check className="h-3.5 w-3.5" /> Use in campaign
                          </Button>
                        ))}
                    </div>
                  </div>
                ) : (
                  <PreviewEmpty label="Your on-brand copy appears here." />
                )
              ) : creative ? (
                <div className="space-y-3 rounded-lg border bg-card p-3">
                  <CreativeThumb key={creative.imageUrl} creative={creative} />
                  <p className="text-sm font-medium">{creative.caption}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => { nonceRef.current += 1; generateImage(nonceRef.current); }} disabled={imgLoading}>
                      <RefreshCw className="h-3.5 w-3.5" /> Show another
                    </Button>
                    <Button asChild variant="outline" size="sm">
                      <a href={creative.imageUrl} download>
                        <Download className="h-3.5 w-3.5" /> Download
                      </a>
                    </Button>
                    {onUse &&
                      (imgUsed ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                          <Check className="h-3.5 w-3.5" /> Added to campaign
                        </span>
                      ) : (
                        <Button size="sm" onClick={() => { onUse(creative); setImgUsed(true); }}>
                          <Check className="h-3.5 w-3.5" /> Use in campaign
                        </Button>
                      ))}
                    <div className="ml-auto flex items-center gap-1">
                      <button type="button" aria-label="Good creative" onClick={() => setVote("up")} className={cn("rounded-md p-1.5 hover:bg-muted", vote === "up" ? "text-primary" : "text-muted-foreground")}>
                        <ThumbsUp className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" aria-label="Poor creative" onClick={() => setVote("down")} className={cn("rounded-md p-1.5 hover:bg-muted", vote === "down" ? "text-destructive" : "text-muted-foreground")}>
                        <ThumbsDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <PreviewEmpty label="Your on-brand creative appears here." />
              )}
            </div>
          </div>
        </Tabs>
      </CardContent>
    </Card>
  );
}

function PreviewEmpty({ label }: { label: string }) {
  return (
    <div className="flex aspect-[4/3] w-full items-center justify-center rounded-lg border border-dashed bg-muted/30 text-center">
      <div className="px-4">
        <ImageIcon className="mx-auto h-7 w-7 text-muted-foreground/60" />
        <p className="mt-2 text-xs text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}
