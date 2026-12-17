/**
 * AppBackground — the neutral canvas behind every page: a flat cool off-white with one very faint
 * brand-blue bloom at the top so the app reads as "Loopwise blue" without tinting every surface.
 * Mounted once in the root layout, FIXED behind all content (fixed inset-0 -z-10, pointer-events-none)
 * so it never seams on scroll. No patterns, no purple.
 */
export const AppBackground = () => (
  <div
    aria-hidden
    className="pointer-events-none fixed inset-0 -z-10 bg-background"
    style={{
      backgroundImage:
        "radial-gradient(1200px 420px at 60% -180px, oklch(0.47 0.135 257 / 0.07), transparent 70%)",
    }}
  />
);
