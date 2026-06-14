/**
 * AppBackground (Part 6) — a premium, seamless dark gradient: slight navy at the top fading to deep
 * black. Mounted once in the root layout, FIXED behind all content (fixed inset-0 -z-10,
 * pointer-events-none), so it covers the whole viewport and never reveals a seam on scroll. No grids,
 * patterns, glows, or radials — it disappears into the UI; the violet lives only in the accents.
 */
export const AppBackground = () => (
  <div
    aria-hidden
    className="pointer-events-none fixed inset-0 -z-10"
    style={{ background: "linear-gradient(180deg, #18182E 0%, #111120 45%, #0B0B0B 100%)" }}
  />
);
