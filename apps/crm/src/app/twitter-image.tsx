import { renderOgCard } from "@/lib/og-card";

// Twitter card reuses the same branded card. Config declared statically here (NOT re-exported —
// re-exporting `runtime`/`size`/etc. fails the build); only the renderer is shared.
export const runtime = "nodejs";
export const alt = "Loopwise — AI marketing co-pilot";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function TwitterImage() {
  return renderOgCard();
}
