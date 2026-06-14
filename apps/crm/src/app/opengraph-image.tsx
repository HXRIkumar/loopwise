import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Branded link-preview card (1200×630): the Loop logo on a clean lavender→white wash, generated at
// request time so sharing the URL shows a Loop preview, not the framework default.
export const runtime = "nodejs"; // needs the filesystem to embed the logo
export const alt = "Loop — AI marketing co-pilot";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

async function logoDataUrl(): Promise<string | null> {
  try {
    const buf = await readFile(join(process.cwd(), "public", "logo.png"));
    return `data:image/png;base64,${buf.toString("base64")}`;
  } catch {
    return null; // fall back to the ∞ mark if the file can't be read at runtime
  }
}

export default async function OpengraphImage() {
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
          background: "radial-gradient(125% 125% at 50% -20%, #ede9fe 38%, #ffffff 100%)",
          fontFamily: "sans-serif",
        }}
      >
        {logo ? (
          <img src={logo} width={148} height={148} alt="" style={{ borderRadius: 30 }} />
        ) : (
          <div
            style={{
              width: 148,
              height: 148,
              borderRadius: 30,
              background: "#6d28d9",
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
        <div style={{ marginTop: 40, fontSize: 66, fontWeight: 700, color: "#1e1b2e" }}>Loop</div>
        <div style={{ marginTop: 10, fontSize: 30, fontWeight: 600, color: "#6d28d9" }}>
          AI marketing co-pilot for StyleArc
        </div>
        <div style={{ marginTop: 22, fontSize: 24, color: "#555555", maxWidth: 860, textAlign: "center" }}>
          Proposes, executes, attributes, and learns from campaigns.
        </div>
      </div>
    ),
    size
  );
}
