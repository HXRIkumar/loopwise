/**
 * AppBackground — a subtle light grid with an on-brand violet radial glow (top-right). Mounted once
 * in the root layout behind all content (fixed, -z-10, pointer-events-none) so every page sits on the
 * same premium canvas. The grid is faint (#f0f0f0 lines) so text stays AA; the glow keeps the brand
 * violet present without flooding it.
 */
export const AppBackground = () => (
  <div
    aria-hidden
    className="pointer-events-none fixed inset-0 -z-10 h-full w-full bg-white
               bg-[linear-gradient(to_right,#f0f0f0_1px,transparent_1px),linear-gradient(to_bottom,#f0f0f0_1px,transparent_1px)]
               bg-[size:6rem_4rem]"
  >
    <div className="absolute inset-0 bg-[radial-gradient(circle_800px_at_100%_200px,#d5c5ff,transparent)]" />
  </div>
);
