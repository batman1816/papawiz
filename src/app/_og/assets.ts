import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Assets for the generated share image and app icons (rendered at build time).
 * Fonts: Bricolage Grotesque and JetBrains Mono (SIL Open Font Licence), as TTF because
 * the image renderer can't read WOFF2. Stickers: Fluent Emoji (MIT) with the white
 * die-cut edge baked in, since the renderer has no drop-shadow filter.
 */
const dir = join(process.cwd(), "src/app/_og");

export const display = () => readFile(join(dir, "bricolage-800.ttf"));
export const mono = () => readFile(join(dir, "jetbrains-mono-600.ttf"));

export async function sticker(name: string): Promise<string> {
  const png = await readFile(join(dir, `${name}.png`));
  return `data:image/png;base64,${png.toString("base64")}`;
}

export const CHAPTER_COLOURS = ["#ffd93d", "#3ddc84", "#ff4d4d", "#a07bff", "#3d8bff", "#ff5cc8"] as const;
export const PINK = "#ff5cc8";
