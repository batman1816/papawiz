"use client";

import { useEffect, useMemo, useState } from "react";
import { safeWatermarkOpacity } from "./colour";
import { originForCentre, watermarkPlacements } from "./geometry";
import { fillPlaceholders, formatPrintDate, printableText } from "./placeholders";
import type { BrandingSettings } from "./types";

/** An A4 mock of the printed page, drawn from the same settings and maths as the real PDF. */

const W = 595.28;
const H = 841.89;
const LEFT = 42;
const RIGHT = W - 36;
const GREY = "#616166";
const LOGO_H = { small: 26, medium: 40, large: 54 } as const;

type View = "cover" | "page";
export type PreviewUrls = { logo?: string | null; watermark?: string | null };

let measureCanvas: HTMLCanvasElement | null = null;
function measure(text: string, bold: boolean, serif: boolean): number {
  try {
    measureCanvas ??= document.createElement("canvas");
    const ctx = measureCanvas.getContext("2d")!;
    ctx.font = `${bold ? "bold " : ""}100px ${serif ? "Times New Roman, serif" : "Helvetica, Arial, sans-serif"}`;
    return ctx.measureText(text).width;
  } catch {
    return text.length * 58;
  }
}

function useNaturalSize(url: string | null | undefined): { w: number; h: number } {
  const [size, setSize] = useState<{ url: string; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    const img = new Image();
    img.onload = () => alive && setSize({ url, w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
    img.src = url;
    return () => {
      alive = false;
    };
  }, [url]);
  return size && size.url === url ? size : { w: 1, h: 1 };
}

export function PagePreview({
  settings,
  view,
  urls,
  institutionFallback = "",
  demo = false,
  kind = "exam",
}: {
  settings: BrandingSettings;
  view: View;
  urls: PreviewUrls;
  institutionFallback?: string;
  /** Free example: show a dashed "your logo" box when there is no picture. */
  demo?: boolean;
  kind?: "exam" | "worksheet";
}) {
  const s = settings;
  const serif = s.font === "serif";
  const fontFamily = serif ? "Times New Roman, Times, serif" : "Helvetica, Arial, sans-serif";
  const total = 3;
  const page = view === "cover" && kind === "exam" && s.cover.show ? 1 : 2;
  const institution = s.institution || institutionFallback;
  const ctx = { title: "Algebra practice paper", subject: "Mathematics", code: "0580", date: formatPrintDate(new Date()), page, pages: total, institution };
  // Text widths come from the browser's canvas, so the watermark is drawn after mount (keeps server and client markup equal).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const wmSize = useNaturalSize(s.watermark.kind === "image" ? urls.watermark : null);

  const isCover = view === "cover" && kind === "exam" && s.cover.show;

  const placements = useMemo(() => {
    const wm = s.watermark;
    if (!mounted) return null;
    if (wm.kind === "text") {
      const t = printableText(wm.text);
      if (!t) return null;
      const w = measure(t, true, serif);
      const cap = 100 * 0.72 * 0.72;
      return { kind: "text" as const, text: t, w, cap, list: watermarkPlacements({ page: { w: W, h: H }, box: { w, h: cap }, rotation: wm.rotation, size: wm.size, position: wm.position, repeat: wm.repeat }) };
    }
    if (wm.kind === "image" && urls.watermark) {
      const w = wmSize.w;
      const h = wmSize.h;
      return { kind: "image" as const, w, cap: h, list: watermarkPlacements({ page: { w: W, h: H }, box: { w, h }, rotation: wm.rotation, size: wm.size, position: wm.position, repeat: wm.repeat }) };
    }
    return null;
  }, [s.watermark, serif, urls.watermark, wmSize, mounted]);

  const opacity = safeWatermarkOpacity(s.watermark.opacity, s.watermark.kind === "text" ? s.watermark.colour : "#808080");
  const logoUrl = urls.logo ?? null;
  const logoBoxH = LOGO_H[s.logo.size] * (isCover ? 1 : 0.4);
  const logoBoxW = (RIGHT - LEFT) * 0.45;
  const logoAnchor = s.logo.position === "right" ? "xMaxYMin meet" : s.logo.position === "centre" ? "xMidYMin meet" : "xMinYMin meet";
  const logoX = s.logo.position === "right" ? RIGHT - logoBoxW : s.logo.position === "centre" ? (W - logoBoxW) / 2 : LEFT;

  const t = (str: string, x: number, y: number, size: number, opts: { anchor?: "start" | "middle" | "end"; bold?: boolean; fill?: string; family?: string } = {}) => (
    <text x={x} y={y} fontSize={size} textAnchor={opts.anchor ?? "start"} fontWeight={opts.bold ? 700 : 400} fill={opts.fill ?? "#000"} fontFamily={opts.family ?? "Helvetica, Arial, sans-serif"}>
      {str}
    </text>
  );

  const slots = (row: { left: string; centre: string; right: string }, y: number, left = LEFT) => (
    <>
      {row.left ? t(fillPlaceholders(row.left, ctx), left, y, 8, { fill: GREY }) : null}
      {row.centre ? t(fillPlaceholders(row.centre, ctx), W / 2, y, 8, { anchor: "middle", fill: GREY }) : null}
      {row.right ? t(fillPlaceholders(row.right, ctx), RIGHT, y, 8, { anchor: "end", fill: GREY }) : null}
    </>
  );

  const logoEl =
    logoUrl ? (
      <image href={logoUrl} x={logoX} y={isCover ? 42 : 29} width={logoBoxW} height={logoBoxH} preserveAspectRatio={logoAnchor} />
    ) : demo ? (
      <g>
        <rect x={logoX} y={isCover ? 42 : 29} width={isCover ? 120 : 50} height={logoBoxH} rx={4} fill="none" stroke="#9a9aa2" strokeDasharray="4 3" />
        <text x={logoX + (isCover ? 60 : 25)} y={(isCover ? 42 : 29) + logoBoxH / 2 + 3} fontSize={isCover ? 11 : 5} textAnchor="middle" fill="#9a9aa2" fontFamily="Helvetica, Arial, sans-serif">
          your logo
        </text>
      </g>
    ) : null;

  const wm = placements ? (
    <g style={{ mixBlendMode: "multiply" }} opacity={opacity}>
      {placements.list.map((p, i) => {
        const rot = -s.watermark.rotation;
        if (placements.kind === "text") {
          return (
            <text
              key={i}
              x={p.cx}
              y={H - p.cy}
              fontSize={100 * p.scale}
              fontWeight={700}
              fontFamily={fontFamily}
              fill={s.watermark.colour}
              textAnchor="middle"
              dominantBaseline="central"
              transform={`rotate(${rot} ${p.cx} ${H - p.cy})`}
            >
              {placements.text}
            </text>
          );
        }
        const w = placements.w * p.scale;
        const h = placements.cap * p.scale;
        return <image key={i} href={urls.watermark ?? ""} x={p.cx - w / 2} y={H - p.cy - h / 2} width={w} height={h} transform={`rotate(${rot} ${p.cx} ${H - p.cy})`} preserveAspectRatio="none" />;
      })}
    </g>
  ) : null;

  const f = s.cover.fields;
  const facts = [f.duration ? "Time" : null, f.totalMarks ? "Total marks" : null, "Questions"].filter((x): x is string => x !== null);
  const factW = (RIGHT - LEFT) / facts.length;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full rounded-md bg-white shadow-[0_10px_40px_rgba(0,0,0,0.45)]" role="img" aria-label={`preview of your ${isCover ? "cover page" : "question page"}`}>
      <rect width={W} height={H} fill="#fff" />
      {isCover ? (
        <g>
          {logoEl}
          {(() => {
            const dy = logoUrl || demo ? logoBoxH + 14 : 0;
            const y0 = 64 + dy;
            return (
              <g>
                {institution ? t(institution, LEFT, y0, 13, { bold: true, family: fontFamily }) : t("papawiz", LEFT, y0, 12, { bold: true })}
                {t("0580", RIGHT, y0, 12, { anchor: "end", bold: true })}
                <line x1={LEFT} x2={RIGHT} y1={y0 + 14} y2={y0 + 14} stroke={s.accent} strokeWidth={2} />
                {t("Algebra practice paper", LEFT, y0 + 58, 26, { bold: true, family: fontFamily })}
                {t("Cambridge IGCSE \u00b7 Mathematics (0580)", LEFT, y0 + 78, 12, { fill: GREY })}
                {facts.map((label, i) => (
                  <g key={label}>
                    <rect x={LEFT + i * factW} y={y0 + 100} width={factW} height={52} fill="none" stroke="#000" />
                    {t(label.toUpperCase(), LEFT + i * factW + 10, y0 + 114, 7.5, { bold: true, fill: GREY })}
                    {t(label === "Time" ? "45 minutes" : label === "Questions" ? "4" : "12", LEFT + i * factW + 10, y0 + 140, 15, { bold: true, family: fontFamily })}
                  </g>
                ))}
                {(() => {
                  let y = y0 + 186;
                  const els: React.ReactNode[] = [];
                  if (f.candidateName) {
                    els.push(
                      <g key="n">
                        {t("CANDIDATE NAME", LEFT, y, 7.5, { bold: true, fill: GREY })}
                        <rect x={LEFT} y={y + 6} width={RIGHT - LEFT} height={28} fill="none" stroke="#000" />
                      </g>,
                    );
                    y += 54;
                  }
                  const pair: Array<[string, boolean]> = [["CANDIDATE NUMBER", f.candidateNumber], ["CLASS / DATE", f.date]];
                  const shown = pair.filter(([, on]) => on);
                  const bw = shown.length === 2 ? (RIGHT - LEFT) * 0.48 : RIGHT - LEFT;
                  shown.forEach(([label], i) => {
                    const x = LEFT + (i === 0 ? 0 : (RIGHT - LEFT) * 0.52);
                    els.push(
                      <g key={label}>
                        {t(label, x, y, 7.5, { bold: true, fill: GREY })}
                        <rect x={x} y={y + 6} width={bw} height={28} fill="none" stroke="#000" />
                      </g>,
                    );
                  });
                  y += shown.length > 0 ? 64 : 10;
                  els.push(
                    <g key="i">
                      {t("INSTRUCTIONS", LEFT, y, 9, { bold: true, fill: s.accent })}
                      {["Answer all questions.", "Write your answers in the spaces provided.", ...(s.cover.extraInstructions.trim() ? [s.cover.extraInstructions.trim()] : [])].map((l, i) => (
                        <text key={i} x={LEFT + 16} y={y + 18 + i * 15} fontSize={11} fontFamily="Helvetica, Arial, sans-serif">
                          {`\u2022 ${l.length > 80 ? `${l.slice(0, 79)}\u2026` : l}`}
                        </text>
                      ))}
                    </g>,
                  );
                  return els;
                })()}
              </g>
            );
          })()}
        </g>
      ) : (
        <g>
          {kind === "worksheet" || (view === "cover" && !s.cover.show) ? (
            <g>
              {logoEl}
              {(() => {
                const dy = logoUrl || demo ? logoBoxH + 6 : 0;
                const y0 = 52 + dy;
                return (
                  <g>
                    {t("Algebra practice paper", LEFT, y0 + 18, 17, { bold: true, family: fontFamily })}
                    {t("Name", LEFT, y0 + 62, 10.5, { bold: true })}
                    <line x1={LEFT + 32} x2={LEFT + 230} y1={y0 + 64} y2={y0 + 64} stroke="#000" />
                    {t("Date", LEFT + 260, y0 + 62, 10.5, { bold: true })}
                    <line x1={LEFT + 290} x2={LEFT + 390} y1={y0 + 64} y2={y0 + 64} stroke="#000" />
                    <line x1={LEFT} x2={RIGHT} y1={y0 + 88} y2={y0 + 88} stroke={s.accent} strokeWidth={1} />
                    {[0, 1].map((i) => (
                      <rect key={i} x={LEFT} y={y0 + 110 + i * 130} width={RIGHT - LEFT} height={104} fill="#f1f1f3" stroke="#d0d0d5" />
                    ))}
                  </g>
                );
              })()}
            </g>
          ) : (
            <g>
              {logoUrl ? <image href={logoUrl} x={s.logo.position === "right" ? RIGHT - 70 : LEFT} y={13} width={70} height={16} preserveAspectRatio={s.logo.position === "right" ? "xMaxYMid meet" : "xMinYMid meet"} /> : null}
              {[0, 1].map((i) => (
                <g key={i}>
                  <rect x={LEFT} y={62 + i * 190} width={RIGHT - LEFT} height={170} fill="#f1f1f3" stroke="#d0d0d5" />
                  {t(`${i + 1}`, LEFT + 4, 78 + i * 190, 11.5, { bold: true, family: serif ? "Times New Roman, serif" : "Helvetica, Arial, sans-serif" })}
                </g>
              ))}
            </g>
          )}
        </g>
      )}

      {/* running header (question pages) */}
      {!isCover && !(kind === "worksheet" && view === "cover") && !(view === "cover" && !s.cover.show) ? (
        <g>
          {slots(s.header, 24, logoUrl && s.logo.position !== "right" ? LEFT + 78 : LEFT)}
          <line x1={LEFT} x2={RIGHT} y1={32} y2={32} stroke={s.accent} strokeWidth={0.8} />
        </g>
      ) : null}

      {/* footer */}
      <line x1={LEFT} x2={RIGHT} y1={H - 30} y2={H - 30} stroke={s.accent} strokeWidth={0.8} />
      {slots(s.footer, H - 18)}
      {wm}
    </svg>
  );
}
