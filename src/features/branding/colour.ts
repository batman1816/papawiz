/** Colour helpers (sRGB, 0..1 channels). */

export type Rgb = { r: number; g: number; b: number };

export function hexToRgb(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return { r: 0.5, g: 0.5, b: 0.5 };
  const n = parseInt(m[1]!, 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}

export function luminance({ r, g, b }: Rgb): number {
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** Contrast ratio against white. */
export function contrastOnWhite(c: Rgb): number {
  return 1.05 / (luminance(c) + 0.05);
}

/** The colour darkened (towards black) until it reads on white paper (contrast >= 4.5). For text, not for rules. */
export function readableOnWhite(hex: string): Rgb {
  let c = hexToRgb(hex);
  for (let i = 0; i < 20 && contrastOnWhite(c) < 4.5; i++) c = { r: c.r * 0.88, g: c.g * 0.88, b: c.b * 0.88 };
  return c;
}

/**
 * Opacity a watermark may really use. The watermark is multiplied over the page, so text underneath keeps its
 * darkness; this also caps how dark the paper itself gets so printed text stays easy to read.
 */
export function safeWatermarkOpacity(opacity: number, hex: string, maxInk = 0.2): number {
  const lum = luminance(hexToRgb(hex));
  const ink = Math.max(0.05, 1 - lum);
  return Math.min(0.4, Math.max(0.03, opacity), maxInk / ink);
}
