import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const alt = "papawiz: past papers, and your own exam paper from real questions";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The picture shown when a link is shared. Text only: no exam board logos. */
export default async function Image() {
  const font = await readFile(join(process.cwd(), "src/app/_og/bricolage-800.ttf"));
  const line = (colour: string, text: string) => <div style={{ display: "flex", color: colour }}>{text}</div>;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "60px 72px", background: "#000", color: "#fff", fontFamily: "Bricolage" }}>
        <div style={{ display: "flex", alignItems: "flex-end", fontSize: 48, letterSpacing: -2 }}>
          papawiz
          <div style={{ width: 16, height: 16, borderRadius: 16, background: "#ff5cc8", marginLeft: 6, marginBottom: 12 }} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 152, lineHeight: 0.95, letterSpacing: -8 }}>
          {line("#fff", "past papers.")}
          {line("#ff5cc8", "your paper.")}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 32, color: "#cfcfd4" }}>
          <div style={{ display: "flex" }}>real cambridge + edexcel questions</div>
          <div style={{ display: "flex", color: "#ffd93d" }}>free to start</div>
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Bricolage", data: font, weight: 800, style: "normal" }] },
  );
}
