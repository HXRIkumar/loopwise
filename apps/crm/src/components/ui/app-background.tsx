/**
 * AppBackground (Part D) — a clean, bright light backdrop: a very subtle cool-blue wash fading to
 * near-white. Mounted once in the root layout, FIXED behind all content (fixed inset-0 -z-10,
 * pointer-events-none) so it covers the whole viewport and never seams on scroll. No patterns/grids/
 * glows — surfaces (white cards) lift off it. No purple.
 */
export const AppBackground = () => (
  <div
    aria-hidden
    className="pointer-events-none fixed inset-0 -z-10"
    style={{ background: "linear-gradient(180deg, #EAF1FC 0%, #F6F9FE 55%, #FFFFFF 100%)" }}
  />
);
