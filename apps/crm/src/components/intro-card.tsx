"use client";

import { useState } from "react";
import { Mail, Phone, Hash, ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Builder identity — shown as a tasteful aside beside the sign-in card (opening shot of the demo video).
const BUILDER = {
  name: "Hari K",
  tagline: "AI marketing co-pilot for StyleArc",
  email: "hk0219@srmist.edu.in",
  registerNo: "RA2311003011666",
  phone: "7418692770",
};

/**
 * "Built by Hari K" — a compact, notification-style aside (NOT equal-weight with the sign-in card,
 * which is the page's hero). Default shows photo + name + tagline + a "Details" toggle; expanding
 * reveals contact details, and an X collapses it. Positioning/width are controlled by the parent via
 * `className` (in-flow + full-width on mobile; floated to a corner on desktop).
 */
export function IntroCard({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);

  return (
    <aside className={cn("rounded-2xl border bg-card p-4 shadow-lg", className)}>
      {/* Header — small framed photo + name, like a notification card */}
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/Hari.png"
          alt={BUILDER.name}
          className="h-14 w-14 shrink-0 rounded-xl object-cover object-top shadow-sm ring-2 ring-primary/25"
        />
        <div className="min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-wide text-primary">Built by</div>
          <div className="truncate text-base font-semibold leading-tight tracking-tight">{BUILDER.name}</div>
          <div className="truncate text-xs text-muted-foreground">{BUILDER.tagline}</div>
        </div>
      </div>

      {/* Collapsible details */}
      {open ? (
        <div className="relative mt-3 rounded-xl border bg-muted/30 p-3 duration-200 animate-in fade-in slide-in-from-top-1">
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Hide details"
            className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <div className="space-y-2 pr-5 text-sm">
            <a href={`mailto:${BUILDER.email}`} className="flex items-center gap-2.5 text-foreground/90 hover:text-primary">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                <Mail className="h-3 w-3" />
              </span>
              <span className="truncate">{BUILDER.email}</span>
            </a>
            <div className="flex items-center gap-2.5 text-foreground/90">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                <Hash className="h-3 w-3" />
              </span>
              <span>Reg. no — {BUILDER.registerNo}</span>
            </div>
            <a href={`tel:${BUILDER.phone}`} className="flex items-center gap-2.5 text-foreground/90 hover:text-primary">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                <Phone className="h-3 w-3" />
              </span>
              <span>{BUILDER.phone}</span>
            </a>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          onClick={() => setOpen(true)}
          className="mt-3 h-8 w-full text-xs"
        >
          <ChevronDown className="h-3.5 w-3.5" /> Details
        </Button>
      )}
    </aside>
  );
}
