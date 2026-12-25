import { PINK } from "./assets";

/** The wordmark's "p." on black, for the app icons. */
export function Mark({ px, square = false }: { px: number; square?: boolean }) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#000",
        borderRadius: square ? 0 : px * 0.22,
        fontFamily: "Bricolage",
        fontSize: px * (square ? 0.78 : 0.92),
        letterSpacing: "-0.06em",
        color: "#fff",
        lineHeight: 1,
        paddingBottom: px * 0.16,
      }}
    >
      p<span style={{ color: PINK }}>.</span>
    </div>
  );
}
