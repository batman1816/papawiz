/**
 * Branding for the paper PDF: logo, running header, footer, cover options, accent colour and the watermarks.
 * render.ts calls into this; all the maths is in features/branding (pure). Never throws on a bad image.
 *
 * Rules (see features/branding/resolve.ts): the free platform watermark and "made free with" footer depend only on
 * `PdfBranding.platform` (the existing entitlement check) and are drawn whatever the template says.
 */
import { BlendMode, PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { hexToRgb, readableOnWhite, safeWatermarkOpacity } from "@/features/branding/colour";
import { originForCentre, watermarkPlacements } from "@/features/branding/geometry";
import { MAX_IMAGE_BYTES, imageInfo, isEmbeddable } from "@/features/branding/images";
import { fillPlaceholders, formatPrintDate, printableText } from "@/features/branding/placeholders";
import { resolveBranding, type BrandingPlan } from "@/features/branding/resolve";
import { defaultSettings, isOwnAssetPath, type BrandingSettings, type LogoSettings } from "@/features/branding/types";
import { CONTENT, MARGIN, centredRotatedText } from "./layout";
import { toWinAnsi, truncateToWidth } from "./text";

export const USER_ASSETS_BUCKET = "user-assets";

/** What the route hands the renderer. */
export type PdfBranding = {
  plan: BrandingPlan;
  /** Raw PNG / JPEG bytes (already size-checked), or null when missing or unusable. */
  logo: Uint8Array | null;
  watermarkImage: Uint8Array | null;
};

// ---------------------------------------------------------------------------------------------
// Loading the user's pictures (server side, with the user's own session)

type StorageLike = {
  from(bucket: string): { download(path: string): Promise<{ data: Blob | null; error: unknown }> };
};

async function fetchAsset(storage: StorageLike, path: string): Promise<Uint8Array | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      storage.from(USER_ASSETS_BUCKET).download(path),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 10_000);
      }),
    ]);
    if (!result || result.error || !result.data) return null;
    if (result.data.size > MAX_IMAGE_BYTES) return null;
    const bytes = new Uint8Array(await result.data.arrayBuffer());
    return isEmbeddable(bytes) ? bytes : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Downloads the logo and watermark picture the plan needs. Paths outside the user's own folder are ignored; a
 * missing, oversized, webp or broken picture gives null and the PDF is built without it.
 */
export async function loadBranding(storage: StorageLike, userId: string, plan: BrandingPlan): Promise<PdfBranding> {
  const logoPath = plan.custom ? plan.settings.logo.path : null;
  const wm = plan.watermark;
  const wmPath = wm && wm.kind === "image" ? wm.path : null;
  const [logo, watermarkImage] = await Promise.all([
    logoPath && isOwnAssetPath(logoPath, userId) ? fetchAsset(storage, logoPath) : null,
    wmPath && isOwnAssetPath(wmPath, userId) ? fetchAsset(storage, wmPath) : null,
  ]);
  return { plan, logo, watermarkImage };
}

// ---------------------------------------------------------------------------------------------
// Pure text layout for the three header / footer slots

export type Slots = { left: string; centre: string; right: string };
export type PlacedText = { slot: keyof Slots; text: string; x: number };

/**
 * Left, centre and right texts on one line between `left` and `right`. Right and centre may take about 30% of the
 * width each (and are shortened with an ellipsis beyond that); the left text gets the room that remains.
 */
export function layoutSlots(measure: (s: string) => number, texts: Slots, area: { left: number; right: number }, gap = 12): PlacedText[] {
  const W = Math.max(0, area.right - area.left);
  const cap = W * 0.3;
  const out: PlacedText[] = [];
  const fit = (s: string, max: number) => (s && max > 0 ? truncateToWidth(s, max, measure) : "");

  const rightText = fit(texts.right, cap);
  const rw = rightText ? measure(rightText) : 0;
  if (rightText) out.push({ slot: "right", text: rightText, x: area.right - rw });

  const centreText = fit(texts.centre, cap);
  const cw = centreText ? measure(centreText) : 0;
  let cx = area.left + (W - cw) / 2;
  if (centreText) {
    // Never run into the right text.
    if (rightText) cx = Math.min(cx, area.right - rw - gap - cw);
    out.push({ slot: "centre", text: centreText, x: Math.max(area.left, cx) });
  }

  const leftEnd = centreText ? Math.max(area.left, cx) - gap : rightText ? area.right - rw - gap : area.right;
  const leftText = fit(texts.left, leftEnd - area.left);
  if (leftText) out.push({ slot: "left", text: leftText, x: area.left });
  return out;
}

// ---------------------------------------------------------------------------------------------

const GREY = rgb(0.38, 0.38, 0.4);
const LIGHT = rgb(0.75, 0.75, 0.77);
const INK = rgb(0, 0, 0);

const LOGO_HEIGHT: Record<LogoSettings["size"], number> = { small: 26, medium: 40, large: 54 };

export type PreparedLogo = { image: PDFImage; position: LogoSettings["position"]; size: LogoSettings["size"] };

/** Where a logo goes inside `area` (left / centre / right) and how big it is; `scale` shrinks it for small spaces. */
export function logoPlacement(logo: PreparedLogo, area: { left: number; right: number }, scale = 1): { x: number; w: number; h: number } {
  const box = logoBox(logo.image, LOGO_HEIGHT[logo.size] * scale, (area.right - area.left) * 0.45);
  const x = logo.position === "right" ? area.right - box.w : logo.position === "centre" ? area.left + (area.right - area.left - box.w) / 2 : area.left;
  return { x, w: box.w, h: box.h };
}

/** Size of the logo inside a max box, keeping its shape. */
export function logoBox(img: { width: number; height: number }, maxH: number, maxW: number): { w: number; h: number } {
  const k = Math.min(maxH / img.height, maxW / img.width);
  return { w: img.width * k, h: img.height * k };
}

export type PainterInput = {
  doc: PDFDocument;
  fonts: { regular: PDFFont; bold: PDFFont };
  title: string;
  subject: string;
  code: string;
  institution: string | null;
  /** "Teacher copy" / "Mark scheme" / null. */
  copyLabel: string | null;
  /** Right header text when there is no custom header (institution, or "code subject", or the copy label). */
  defaultRight: string;
  siteHost: string;
  /** The free plan's platform watermark and footer: the existing entitlement check, nothing else. */
  platform: boolean;
  branding: PdfBranding | null | undefined;
  /** For tests: the printed date. */
  date?: string;
};

export type BrandPainter = {
  /** Logo, header, footer, cover options, accent and font apply (premium: pdf.custom_branding). */
  custom: boolean;
  settings: BrandingSettings;
  /** Rule / bar colour: the accent when custom, else black. */
  accent: ReturnType<typeof rgb>;
  /** Accent darkened until it reads as text on white. */
  accentText: ReturnType<typeof rgb>;
  /** Bold font for titles (serif or sans). */
  titleFont: PDFFont;
  logo: PreparedLogo | null;
  /** Header, footer and watermarks of one page. `running`: false on pages that draw their own header; `chrome`: false when the caller draws header and footer too. */
  paintPage(page: PDFPage, index: number, total: number, running: boolean, chrome?: boolean): void;
};

async function embedImage(doc: PDFDocument, bytes: Uint8Array | null): Promise<PDFImage | null> {
  if (!bytes) return null;
  try {
    const info = imageInfo(bytes);
    if (!info) return null;
    return info.type === "png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  } catch {
    return null;
  }
}

export async function createBrandPainter(input: PainterInput): Promise<BrandPainter> {
  const { doc, fonts } = input;
  const branding = input.branding ?? null;
  const plan = branding?.plan ?? resolveBranding([], null);
  // `resolveBranding([])` has no custom entitlements, so everything custom stays off.
  const platform = input.platform;
  const custom = plan.custom;
  const settings = custom ? plan.settings : defaultSettings();
  const date = input.date ?? formatPrintDate(new Date());

  const serif = custom && settings.font === "serif";
  const titleFont = serif ? await doc.embedFont(StandardFonts.TimesRomanBold) : fonts.bold;
  const wmFont = serif ? await doc.embedFont(StandardFonts.TimesRomanBold) : fonts.bold;

  const logoImage = custom ? await embedImage(doc, branding?.logo ?? null) : null;
  const logo: PreparedLogo | null = logoImage ? { image: logoImage, position: settings.logo.position, size: settings.logo.size } : null;
  const wmImage = plan.watermark?.kind === "image" ? await embedImage(doc, branding?.watermarkImage ?? null) : null;

  const accent = custom ? (() => { const c = hexToRgb(settings.accent); return rgb(c.r, c.g, c.b); })() : INK;
  const at = custom ? readableOnWhite(settings.accent) : { r: 0, g: 0, b: 0 };
  const accentText = rgb(at.r, at.g, at.b);

  const institution = input.institution ?? "";
  const ctxFor = (page: number, pages: number) => ({
    title: input.title,
    subject: input.subject,
    code: input.code,
    date,
    page,
    pages,
    institution: institution || settings.institution,
  });

  const textAt = (page: PDFPage, s: string, x: number, y: number, size: number, font: PDFFont, color = GREY) => {
    const safe = toWinAnsi(s);
    if (safe) page.drawText(safe, { x, y, size, font, color });
  };
  const measure = (font: PDFFont, size: number) => (s: string) => font.widthOfTextAtSize(toWinAnsi(s), size);

  // Every page is measured by its own size: mark schemes have landscape pages.
  const rightOf = (page: PDFPage) => page.getWidth() - MARGIN.right;
  const footerY = MARGIN.bottom - 24;

  function drawHeader(page: PDFPage, index: number, total: number) {
    const headerY = page.getHeight() - MARGIN.top + 22;
    const ruleY = page.getHeight() - MARGIN.top + 14;
    const edge = rightOf(page);
    if (!custom) {
      const right = input.defaultRight;
      const rightW = right ? fonts.bold.widthOfTextAtSize(toWinAnsi(right), 8) : 0;
      const t = truncateToWidth(toWinAnsi(input.title), (edge - CONTENT.left) - rightW - 24, measure(fonts.regular, 8));
      textAt(page, t, CONTENT.left, headerY, 8, fonts.regular);
      if (right) textAt(page, right, edge - rightW, headerY, 8, fonts.bold);
      page.drawLine({ start: { x: CONTENT.left, y: ruleY }, end: { x: edge, y: ruleY }, thickness: 0.5, color: LIGHT });
      return;
    }
    const ctx = ctxFor(index + 1, total);
    const h = settings.header;
    let right = fillPlaceholders(h.right, ctx);
    if (input.copyLabel) right = right ? `${input.copyLabel} \u00b7 ${right}` : input.copyLabel;
    let area: { left: number; right: number } = { left: CONTENT.left, right: edge };
    if (logo) {
      const box = logoBox(logo.image, 16, 70);
      const onRight = logo.position === "right";
      const x = onRight ? edge - box.w : CONTENT.left;
      page.drawImage(logo.image, { x, y: ruleY + 3, width: box.w, height: box.h });
      area = onRight ? { left: area.left, right: area.right - box.w - 8 } : { left: area.left + box.w + 8, right: area.right };
    }
    for (const p of layoutSlots(measure(fonts.regular, 8), { left: fillPlaceholders(h.left, ctx), centre: fillPlaceholders(h.centre, ctx), right }, area)) {
      textAt(page, p.text, p.x, headerY, 8, fonts.regular);
    }
    page.drawLine({ start: { x: CONTENT.left, y: ruleY }, end: { x: edge, y: ruleY }, thickness: 0.8, color: accent });
  }

  function drawFooter(page: PDFPage, index: number, total: number) {
    const edge = rightOf(page);
    page.drawLine({ start: { x: CONTENT.left, y: MARGIN.bottom - 12 }, end: { x: edge, y: MARGIN.bottom - 12 }, thickness: custom ? 0.8 : 0.5, color: custom ? accent : LIGHT });
    const platformText = platform ? `made free with ${input.siteHost}` : "";
    if (!custom) {
      const pageLabel = `Page ${index + 1} of ${total}`;
      textAt(page, pageLabel, edge - fonts.regular.widthOfTextAtSize(pageLabel, 8), footerY, 8, fonts.regular);
      if (platformText) textAt(page, platformText, CONTENT.left, footerY, 8, fonts.bold);
      return;
    }
    const ctx = ctxFor(index + 1, total);
    const f = settings.footer;
    const reserved = platformText ? fonts.bold.widthOfTextAtSize(platformText, 8) + 10 : 0;
    if (platformText) textAt(page, platformText, CONTENT.left, footerY, 8, fonts.bold);
    const placed = layoutSlots(
      measure(fonts.regular, 8),
      { left: fillPlaceholders(f.left, ctx), centre: fillPlaceholders(f.centre, ctx), right: fillPlaceholders(f.right, ctx) },
      { left: CONTENT.left + reserved, right: edge },
    );
    for (const p of placed) textAt(page, p.text, p.x, footerY, 8, fonts.regular);
  }

  function drawCustomWatermark(page: PDFPage) {
    const wm = plan.watermark;
    if (!wm) return;
    try {
      const opacity = safeWatermarkOpacity(wm.opacity, wm.kind === "text" ? wm.colour : "#808080");
      const common = { rotate: degrees(wm.rotation), opacity, blendMode: BlendMode.Multiply };
      if (wm.kind === "text") {
        const txt = printableText(wm.text);
        if (!txt) return;
        const base = 100;
        const w = wmFont.widthOfTextAtSize(txt, base);
        const cap = wmFont.heightAtSize(base, { descender: false }) * 0.72;
        const c = hexToRgb(wm.colour);
        for (const p of watermarkPlacements({ page: { w: page.getWidth(), h: page.getHeight() }, box: { w, h: cap }, rotation: wm.rotation, size: wm.size, position: wm.position, repeat: wm.repeat })) {
          const o = originForCentre(p.cx, p.cy, w * p.scale, cap * p.scale, wm.rotation);
          page.drawText(txt, { x: o.x, y: o.y, size: base * p.scale, font: wmFont, color: rgb(c.r, c.g, c.b), ...common });
        }
      } else if (wmImage) {
        for (const p of watermarkPlacements({ page: { w: page.getWidth(), h: page.getHeight() }, box: { w: wmImage.width, h: wmImage.height }, rotation: wm.rotation, size: wm.size, position: wm.position, repeat: wm.repeat })) {
          const w = wmImage.width * p.scale;
          const h = wmImage.height * p.scale;
          const o = originForCentre(p.cx, p.cy, w, h, wm.rotation);
          page.drawImage(wmImage, { x: o.x, y: o.y, width: w, height: h, ...common });
        }
      }
    } catch {
      // a watermark problem must never break the paper
    }
  }

  function drawPlatformWatermark(page: PDFPage) {
    const size = 120;
    const w = fonts.bold.widthOfTextAtSize("papawiz", size);
    const cap = fonts.bold.heightAtSize(size, { descender: false }) * 0.72;
    const at = centredRotatedText(w, cap, 35, { width: page.getWidth(), height: page.getHeight() });
    page.drawText("papawiz", { x: at.x, y: at.y, size, font: fonts.bold, color: rgb(0.5, 0.5, 0.52), opacity: 0.085, rotate: degrees(35), blendMode: BlendMode.Multiply });
  }

  return {
    custom,
    settings,
    accent,
    accentText,
    titleFont,
    logo,
    paintPage(page, index, total, running, chrome = true) {
      // chrome false: the caller draws the header, page number and footer itself (frame.ts); only the watermarks are added here.
      if (chrome) {
        if (running) drawHeader(page, index, total);
        drawFooter(page, index, total);
      }
      // Watermarks go on top: question crops are opaque.
      drawCustomWatermark(page);
      if (platform) drawPlatformWatermark(page);
    },
  };
}
