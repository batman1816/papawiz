/**
 * What a paper's branding may actually do, given the account's entitlements.
 *
 * The free platform watermark and the "made free with" footer depend ONLY on `pdf.no_platform_watermark`:
 * nothing in a template can switch them off. A custom watermark needs `pdf.custom_watermark`; the logo,
 * header, footer, cover, accent colour and font need `pdf.custom_branding`.
 */
import { defaultSettings, parseSettings, type BrandingSettings, type WatermarkSettings } from "./types";

export const FEATURE = {
  noPlatformWatermark: "pdf.no_platform_watermark",
  customWatermark: "pdf.custom_watermark",
  customBranding: "pdf.custom_branding",
} as const;

export type BrandingPlan = {
  /** Free plan: the diagonal "papawiz" watermark and the "made free with" footer. */
  platformWatermark: boolean;
  /** Logo, header, footer, cover, accent, font, institution may be used. */
  custom: boolean;
  /** The user's own watermark, or null when none / not entitled / nothing to draw. */
  watermark: WatermarkSettings | null;
  /** Settings for the custom parts; defaults when not entitled. */
  settings: BrandingSettings;
};

export function watermarkIsDrawable(w: WatermarkSettings): boolean {
  if (w.kind === "text") return w.text.trim().length > 0;
  if (w.kind === "image") return Boolean(w.path);
  return false;
}

export function resolveBranding(entitlements: readonly string[] | null | undefined, rawSettings: unknown): BrandingPlan {
  const has = (k: string) => Boolean(entitlements?.includes(k));
  const parsed = parseSettings(rawSettings ?? {});
  const custom = has(FEATURE.customBranding);
  const wm = has(FEATURE.customWatermark) && watermarkIsDrawable(parsed.watermark) ? parsed.watermark : null;
  return {
    platformWatermark: !has(FEATURE.noPlatformWatermark),
    custom,
    watermark: wm,
    settings: custom ? parsed : { ...defaultSettings(), watermark: parsed.watermark },
  };
}
