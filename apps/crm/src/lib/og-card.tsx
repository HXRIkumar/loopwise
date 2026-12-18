import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Shared Open Graph / Twitter card generator (1200×630). Lives OUTSIDE the route files so both
 * opengraph-image.tsx and twitter-image.tsx can declare their own static route-segment config
 * (runtime/alt/size/contentType) — Next forbids re-exporting those fields, which broke the build.
 *
 * The logo is read from public/logo.png at BUILD time (the image route is statically generated),
 * where the file is guaranteed present — so the real logo is baked into the static PNG, with a
 * tasteful ∞ fallback if the read ever fails (never breaks the build/route).
 */
export const OG_SIZE = { width: 1200, height: 630 } as const;

async function logoDataUrl(): Promise<string | null> {
  try {
    const buf = await readFile(join(process.cwd(), "public", "logo.png"));
    return `data:image/png;base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function renderOgCard() {
  const logo = await logoDataUrl();
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "radial-gradient(125% 125% at 50% -20%, #CDDFF9 38%, #ffffff 100%)",
          fontFamily: "sans-serif",
        }}
      >
        {logo ? (
          // ImageResponse/Satori renders to a static PNG and only understands <img> (next/image doesn't apply).
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} width={148} height={148} alt="" style={{ borderRadius: 30 }} />
        ) : (
          <div
            style={{
              width: 148,
              height: 148,
              borderRadius: 30,
              background: "#1C59A9",
              color: "#ffffff",
              fontSize: 88,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            ∞
          </div>
        )}
        <div style={{ marginTop: 40, fontSize: 66, fontWeight: 700, color: "#001141" }}>Loopwise</div>
        <div style={{ marginTop: 10, fontSize: 30, fontWeight: 600, color: "#1C59A9" }}>
          AI marketing co-pilot for StyleArc
        </div>
        <div style={{ marginTop: 22, fontSize: 24, color: "#555555", maxWidth: 860, textAlign: "center" }}>
          Proposes, executes, attributes, and learns from campaigns.
        </div>
      </div>
    ),
    { width: OG_SIZE.width, height: OG_SIZE.height }
  );
}
