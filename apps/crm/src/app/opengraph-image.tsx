import { renderOgCard } from "@/lib/og-card";

// Branded link-preview card (1200×630). Config is declared statically here (Next forbids
// re-exporting these fields); the card itself is built by the shared renderOgCard().
export const runtime = "nodejs";
export const alt = "Loopwise — AI marketing co-pilot";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return renderOgCard();
}
