"use client";

import React, { useEffect, useRef, ReactNode } from "react";

/**
 * GlowCard — a subtle pointer-tracking spotlight card. RE-THEMED to the Loop palette: the original
 * shipped a rainbow glowColorMap (blue/green/red/orange) — that's removed. The glow is locked to a
 * single tasteful brand BLUE (base 215) with the hue-travel + opacity toned down so it reads as a premium
 * sheen, not a neon glow. The pointer effect is disabled on touch devices and for reduced-motion.
 * Use it SPARINGLY (a few hero moments) — most cards stay the calm standard style.
 */
interface GlowCardProps {
  children: ReactNode;
  className?: string;
  width?: string | number;
  height?: string | number;
}

// Single on-brand BLUE (Part D). base = HSL hue (~215 = the brand blue), spread = how far the hue
// travels with the pointer (kept low so it never drifts off-blue). Opacities low for a subtle sheen.
const GLOW = { base: 215, spread: 25 };

const GlowCard: React.FC<GlowCardProps> = ({ children, className = "", width, height }) => {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Disable the dynamic glow on touch / reduced-motion — it's a desktop pointer flourish only.
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (coarse || reduced) return;

    const syncPointer = (e: PointerEvent) => {
      const el = cardRef.current;
      if (!el) return;
      el.style.setProperty("--x", e.clientX.toFixed(2));
      el.style.setProperty("--xp", (e.clientX / window.innerWidth).toFixed(2));
      el.style.setProperty("--y", e.clientY.toFixed(2));
      el.style.setProperty("--yp", (e.clientY / window.innerHeight).toFixed(2));
    };
    document.addEventListener("pointermove", syncPointer);
    return () => document.removeEventListener("pointermove", syncPointer);
  }, []);

  const getInlineStyles = (): React.CSSProperties => {
    const styles: Record<string, string | number> = {
      "--base": GLOW.base,
      "--spread": GLOW.spread,
      "--radius": "16",
      "--border": "1",
      "--backdrop": "hsl(0 0% 100% / 0.7)",
      "--backup-border": "var(--border)",
      "--size": "180",
      "--outer": "1",
      "--border-size": "calc(var(--border, 1) * 1px)",
      "--spotlight-size": "calc(var(--size, 150) * 1px)",
      "--hue": "calc(var(--base) + (var(--xp, 0) * var(--spread, 0)))",
      "--saturation": "75",
      "--lightness": "70",
      "--bg-spot-opacity": "0.08",
      "--border-spot-opacity": "0.5",
      "--border-light-opacity": "0.6",
      backgroundImage: `radial-gradient(
        var(--spotlight-size) var(--spotlight-size) at
        calc(var(--x, 0) * 1px) calc(var(--y, 0) * 1px),
        hsl(var(--hue, 215) calc(var(--saturation, 75) * 1%) calc(var(--lightness, 70) * 1%) / var(--bg-spot-opacity, 0.08)), transparent
      )`,
      backgroundColor: "var(--backdrop)",
      backgroundSize: "calc(100% + (2 * var(--border-size))) calc(100% + (2 * var(--border-size)))",
      backgroundPosition: "50% 50%",
      backgroundAttachment: "fixed",
      border: "var(--border-size) solid hsl(0 0% 92%)",
      position: "relative",
      touchAction: "none",
    };
    if (width !== undefined) styles.width = typeof width === "number" ? `${width}px` : width;
    if (height !== undefined) styles.height = typeof height === "number" ? `${height}px` : height;
    return styles as React.CSSProperties;
  };

  // Violet glow on the border via ::before/::after, brightness toned down from the original (was 2).
  const glowStyles = `
    [data-glow]::before,
    [data-glow]::after {
      pointer-events: none;
      content: "";
      position: absolute;
      inset: calc(var(--border-size) * -1);
      border: var(--border-size) solid transparent;
      border-radius: calc(var(--radius) * 1px);
      background-attachment: fixed;
      background-size: calc(100% + (2 * var(--border-size))) calc(100% + (2 * var(--border-size)));
      background-repeat: no-repeat;
      background-position: 50% 50%;
      mask: linear-gradient(transparent, transparent), linear-gradient(white, white);
      mask-clip: padding-box, border-box;
      mask-composite: intersect;
    }
    [data-glow]::before {
      background-image: radial-gradient(
        calc(var(--spotlight-size) * 0.75) calc(var(--spotlight-size) * 0.75) at
        calc(var(--x, 0) * 1px) calc(var(--y, 0) * 1px),
        hsl(var(--hue, 215) calc(var(--saturation, 75) * 1%) calc(var(--lightness, 50) * 1%) / var(--border-spot-opacity, 0.5)), transparent 100%
      );
      filter: brightness(1.3);
    }
    [data-glow]::after {
      background-image: radial-gradient(
        calc(var(--spotlight-size) * 0.5) calc(var(--spotlight-size) * 0.5) at
        calc(var(--x, 0) * 1px) calc(var(--y, 0) * 1px),
        hsl(0 100% 100% / var(--border-light-opacity, 0.6)), transparent 100%
      );
    }
  `;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: glowStyles }} />
      <div ref={cardRef} data-glow style={getInlineStyles()} className={className}>
        {children}
      </div>
    </>
  );
};

export { GlowCard };
