/**
 * Branding template settings (paper_templates.settings). Everything has a safe default, text and numbers are
 * clamped, and `parseSettings` never throws: a bad field falls back to its own default, never the whole template.
 * Pure: shared by the editor, the server actions and the PDF renderer.
 */
import { z } from "zod";

export const PLACEHOLDERS = ["title", "subject", "code", "date", "page", "pages", "institution"] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

export const LIMITS = {
  name: 60,
  institution: 80,
  slot: 100,
  watermarkText: 60,
  extraInstructions: 400,
  opacity: { min: 0.03, max: 0.4 },
  rotation: { min: -90, max: 90 },
  /** Watermark size: percent of the page width the long side takes (a tile's width when repeating). */
  size: { min: 10, max: 90 },
} as const;

export const LOGO_POSITIONS = ["left", "centre", "right"] as const;
export const LOGO_SIZES = ["small", "medium", "large"] as const;
export const WATERMARK_KINDS = ["none", "text", "image"] as const;
export const WATERMARK_POSITIONS = ["centre", "top", "bottom", "corners"] as const;
export const FONTS = ["serif", "sans"] as const;

// ---------------------------------------------------------------------------------------------
// Leaf schemas: each one falls back to its default instead of failing.

const text = (max: number, def = "") =>
  z.preprocess((v) => (typeof v === "string" ? stripControl(v).slice(0, max) : v), z.string()).catch(def);

const pick = <T extends readonly [string, ...string[]]>(values: T, def: T[number]) =>
  z.preprocess((v) => (typeof v === "string" ? v : undefined), z.enum(values)).catch(def);

const num = (min: number, max: number, def: number) =>
  z
    .preprocess((v) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined), z.number())
    .catch(def);

const flag = (def: boolean) => z.boolean().catch(def);

/** Normalises #rgb / #rrggbb to lower-case #rrggbb. */
export function normaliseColour(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim());
  if (!m) return null;
  const h = m[1]!.toLowerCase();
  return `#${h.length === 3 ? [...h].map((c) => c + c).join("") : h}`;
}
const colour = (def: string) => z.preprocess((v) => normaliseColour(v) ?? undefined, z.string()).catch(def);

/** A storage path inside a user folder: `<user uuid>/<file>`. Whose folder is checked by isOwnAssetPath. */
const ASSET_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
export function isAssetPathShape(p: unknown): p is string {
  return typeof p === "string" && p.length <= 160 && ASSET_PATH.test(p) && !p.includes("..");
}
const assetPath = z.preprocess((v) => (isAssetPathShape(v) ? v : null), z.string().nullable()).catch(null);

/** True when `path` is a well-formed path inside this user's own folder of the user-assets bucket. */
export function isOwnAssetPath(path: unknown, userId: string): path is string {
  return isAssetPathShape(path) && typeof userId === "string" && path.toLowerCase().startsWith(`${userId.toLowerCase()}/`);
}

function stripControl(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f]/g, " ");
}

/** Missing or non-object input becomes `{}` so every leaf can use its default. */
const section = <S extends z.ZodRawShape>(shape: S) =>
  z.preprocess((v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), z.object(shape));

// ---------------------------------------------------------------------------------------------

export const DEFAULTS = {
  accent: "#292e3d",
  watermarkColour: "#808080",
} as const;

export const BrandingSchema = section({
  institution: text(LIMITS.institution),
  logo: section({
    path: assetPath,
    position: pick(LOGO_POSITIONS, "left"),
    size: pick(LOGO_SIZES, "medium"),
  }),
  watermark: section({
    kind: pick(WATERMARK_KINDS, "none"),
    text: text(LIMITS.watermarkText),
    path: assetPath,
    opacity: num(LIMITS.opacity.min, LIMITS.opacity.max, 0.12),
    rotation: num(LIMITS.rotation.min, LIMITS.rotation.max, 30),
    size: num(LIMITS.size.min, LIMITS.size.max, 55),
    position: pick(WATERMARK_POSITIONS, "centre"),
    repeat: flag(false),
    colour: colour(DEFAULTS.watermarkColour),
  }),
  header: section({
    left: text(LIMITS.slot, "{title}"),
    centre: text(LIMITS.slot, ""),
    right: text(LIMITS.slot, "{code} {subject}"),
  }),
  footer: section({
    left: text(LIMITS.slot, ""),
    centre: text(LIMITS.slot, ""),
    right: text(LIMITS.slot, "Page {page} of {pages}"),
  }),
  cover: section({
    show: flag(true),
    fields: section({
      candidateName: flag(true),
      candidateNumber: flag(true),
      date: flag(true),
      duration: flag(true),
      totalMarks: flag(true),
    }),
    extraInstructions: text(LIMITS.extraInstructions),
  }),
  accent: colour(DEFAULTS.accent),
  font: pick(FONTS, "sans"),
});

export type BrandingSettings = z.output<typeof BrandingSchema>;
export type WatermarkSettings = BrandingSettings["watermark"];
export type LogoSettings = BrandingSettings["logo"];

/** Settings from anything stored or posted. Never throws; a bad field takes its default. */
export function parseSettings(raw: unknown): BrandingSettings {
  try {
    const r = BrandingSchema.safeParse(raw);
    if (r.success) return r.data;
  } catch {
    // fall through
  }
  return BrandingSchema.parse({});
}

export function defaultSettings(): BrandingSettings {
  return BrandingSchema.parse({});
}

/** Drops asset paths that are not inside this user's folder (a copied or forged path can't leak another user's file). */
export function ownAssetsOnly(settings: BrandingSettings, userId: string): BrandingSettings {
  return {
    ...settings,
    logo: { ...settings.logo, path: isOwnAssetPath(settings.logo.path, userId) ? settings.logo.path : null },
    watermark: { ...settings.watermark, path: isOwnAssetPath(settings.watermark.path, userId) ? settings.watermark.path : null },
  };
}

/** The asset paths a template uses. */
export function assetPaths(settings: BrandingSettings): string[] {
  return [settings.logo.path, settings.watermark.path].filter((p): p is string => typeof p === "string");
}

export type TemplateRow = {
  id: string;
  name: string;
  is_default: boolean;
  settings: BrandingSettings;
  updated_at: string;
};

export const TEMPLATE_NAME = z
  .string()
  .trim()
  .min(1, { error: "give the template a name." })
  .max(LIMITS.name, { error: `keep the name under ${LIMITS.name} characters.` });

/** A small example for the free preview and for new templates in the editor. */
export function exampleSettings(): BrandingSettings {
  const s = defaultSettings();
  return {
    ...s,
    institution: "Your School Name",
    watermark: { ...s.watermark, kind: "text", text: "YOUR SCHOOL", opacity: 0.1, repeat: true, size: 30 },
    footer: { ...s.footer, left: "{institution}", centre: "{subject}" },
    accent: "#e11d74",
  };
}
