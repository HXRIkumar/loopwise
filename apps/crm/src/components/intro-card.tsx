"use client";

import { useState } from "react";
import { Mail, Phone, Hash, ChevronDown, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

// Builder identity — shown as the opening panel of the demo video.
const BUILDER = {
  name: "Hari K",
  tagline: "Loop — AI marketing co-pilot for StyleArc",
  email: "hk0219@srmist.edu.in",
  registerNo: "RA2311003011666",
  phone: "7418692770",
};

const HIGHLIGHTS = ["Predicts churn & intent", "Proposes campaigns", "Human-in-the-loop"];

/**
 * Login intro panel (Part D polish): a prominent framed photo + "Hari K" heading sit beside the
 * sign-in form. Contact details (college email, register no, phone) are tucked behind a collapsible
 * "Details" toggle so the default state stays clean; an X collapses it. h-full + mt-auto keep the
 * card balanced against the form on desktop with no awkward dead space; it stacks on mobile.
 */
export function IntroCard() {
  const [open, setOpen] = useState(false);

  return (
    <Card className="overflow-hidden">
      <CardContent className="flex h-full flex-col p-0">
        {/* Hero — framed photo + name on a soft blue wash */}
        <div className="flex flex-col items-center gap-4 bg-gradient-to-b from-primary/10 to-transparent px-6 pb-6 pt-8 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/Hari.png"
            alt={BUILDER.name}
            className="h-32 w-28 shrink-0 rounded-2xl object-cover object-top shadow-md ring-4 ring-primary/20"
          />
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wide text-primary">Built by</div>
            <h2 className="text-2xl font-semibold tracking-tight">{BUILDER.name}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{BUILDER.tagline}</p>
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-1 flex-col gap-4 px-6 pb-6">
          <p className="text-sm leading-relaxed text-muted-foreground">
            A CRM co-pilot for StyleArc: it understands customers, predicts churn &amp; intent, proposes
            campaigns with its reasoning shown, and learns from results — human-in-the-loop.
          </p>

          <div className="flex flex-wrap gap-2">
            {HIGHLIGHTS.map((h) => (
              <span key={h} className="rounded-full border bg-muted/40 px-2.5 py-1 text-xs text-foreground/70">
                {h}
              </span>
            ))}
          </div>

          {/* Collapsible details — pinned to the bottom so the card stays balanced */}
          <div className="mt-auto pt-2">
            {open ? (
              <div className="relative rounded-xl border bg-muted/30 p-4 duration-200 animate-in fade-in slide-in-from-top-1">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Hide details"
                  className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
                <div className="space-y-2.5 pr-6 text-sm">
                  <a href={`mailto:${BUILDER.email}`} className="flex items-center gap-2.5 text-foreground/90 hover:text-primary">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                      <Mail className="h-3.5 w-3.5" />
                    </span>
                    <span className="truncate">{BUILDER.email}</span>
                  </a>
                  <div className="flex items-center gap-2.5 text-foreground/90">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                      <Hash className="h-3.5 w-3.5" />
                    </span>
                    <span>Reg. no — {BUILDER.registerNo}</span>
                  </div>
                  <a href={`tel:${BUILDER.phone}`} className="flex items-center gap-2.5 text-foreground/90 hover:text-primary">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                      <Phone className="h-3.5 w-3.5" />
                    </span>
                    <span>{BUILDER.phone}</span>
                  </a>
                </div>
              </div>
            ) : (
              <Button type="button" variant="outline" className="w-full" onClick={() => setOpen(true)}>
                <ChevronDown className="h-4 w-4" /> Details
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
