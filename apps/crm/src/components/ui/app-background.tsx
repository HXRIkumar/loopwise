/**
 * AppBackground — the CHOSEN lavender radial-glow wash (violet, matching the Loop brand). The pasted
 * starter shipped a rejected YELLOW glow; per BUILD-POLISH that (and the sky-blue variant) are dropped
 * because they fight the accent. Mount ONCE in the root layout behind everything: fixed, -z-10,
 * pointer-events-none, so every page gets a subtle premium violet hint at the top fading to clean.
 */
export const AppBackground = () => (
  <div
    aria-hidden
    className="pointer-events-none fixed inset-0 -z-10 bg-background
               [background:radial-gradient(125%_125%_at_50%_-20%,#ede9fe_38%,transparent_100%)]
               dark:[background:radial-gradient(125%_125%_at_50%_-20%,#6d28d922_38%,transparent_100%)]"
  />
);
