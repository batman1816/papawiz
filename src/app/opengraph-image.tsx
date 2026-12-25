import { ImageResponse } from "next/og";
import { CHAPTER_COLOURS, PINK, display, mono, sticker } from "./_og/assets";

export const alt = "PapaWiz: paper wizardry. Exam papers from real past-paper questions, free and unlimited.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const CHROME = "linear-gradient(90deg, #6a6a6a 0%, #d8d8d8 14%, #fff 26%, #fff 74%, #d8d8d8 86%, #6a6a6a 100%)";

/** The share card: the hero in miniature (grid, chrome mega type, die-cut stickers, chapter numbers). */
export default async function Image() {
  const [displayFont, monoFont, wand, hundred, memo, sparkles] = await Promise.all([
    display(),
    mono(),
    sticker("wand"),
    sticker("hundred"),
    sticker("memo"),
    sticker("sparkles"),
  ]);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          position: "relative",
          backgroundColor: "#000",
          backgroundImage:
            "linear-gradient(to right, rgba(255,255,255,0.09) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.09) 1px, transparent 1px)",
          backgroundSize: "120px 120px",
          color: "#fff",
          fontFamily: "Bricolage",
        }}
      >
        {/* top bar */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "40px 56px 0" }}>
          <div style={{ display: "flex", fontSize: 48, letterSpacing: "-0.06em" }}>
            papawiz<span style={{ color: PINK }}>.</span>
          </div>
          <div style={{ display: "flex", fontFamily: "Mono", fontSize: 20, letterSpacing: "0.08em", color: "rgba(255,255,255,0.7)" }}>
            PAPAWIZ.VERCEL.APP
          </div>
        </div>

        {/* mega type */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 6 }}>
          {["paper", "wizardry"].map((w) => (
            <div
              key={w}
              style={{
                display: "flex",
                fontSize: 214,
                lineHeight: 0.86,
                letterSpacing: "-0.065em",
                backgroundImage: CHROME,
                backgroundClip: "text",
                color: "transparent",
                paddingBottom: 18,
              }}
            >
              {w}
            </div>
          ))}
        </div>

        {/* stickers */}
        <img src={wand} width={170} height={170} style={{ position: "absolute", left: 70, top: 120, transform: "rotate(-14deg)" }} />
        <img src={hundred} width={150} height={150} style={{ position: "absolute", right: 70, top: 300, transform: "rotate(12deg)" }} />
        <img src={memo} width={120} height={120} style={{ position: "absolute", left: 120, top: 380, transform: "rotate(-8deg)" }} />
        <img src={sparkles} width={96} height={96} style={{ position: "absolute", right: 230, top: 110, transform: "rotate(8deg)" }} />

        {/* bottom: tagline + chapter numbers */}
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 56px 36px",
          }}
        >
          <div style={{ display: "flex", fontFamily: "Mono", fontSize: 22, letterSpacing: "0.06em", color: "rgba(255,255,255,0.85)" }}>
            REAL PAST-PAPER QUESTIONS · FREE · UNLIMITED
          </div>
          <div style={{ display: "flex", gap: 18 }}>
            {CHAPTER_COLOURS.map((c, i) => (
              <div key={c} style={{ display: "flex", fontSize: 40, lineHeight: 1, color: c }}>
                {i + 1}
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Bricolage", data: displayFont, weight: 800, style: "normal" },
        { name: "Mono", data: monoFont, weight: 600, style: "normal" },
      ],
    },
  );
}
