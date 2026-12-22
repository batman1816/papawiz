/**
 * Browser-side picture preparation for logo and watermark uploads: checks the file, shrinks it, and turns webp
 * into PNG (pdf-lib only embeds PNG and JPEG). Client only.
 */
import { ACCEPTED_UPLOAD_TYPES, MAX_IMAGE_BYTES, MAX_PICK_BYTES, fitWithin } from "./images";

export type AssetKind = "logo" | "watermark";

export const MAX_SIDE: Record<AssetKind, number> = { logo: 800, watermark: 1400 };

export type PreparedImage = { blob: Blob; mime: "image/png" | "image/jpeg"; ext: "png" | "jpg"; width: number; height: number };

export class ImageError extends Error {}

export function checkFile(file: File): void {
  if (!(ACCEPTED_UPLOAD_TYPES as readonly string[]).includes(file.type)) throw new ImageError("use a png, jpg or webp picture.");
  if (file.size === 0) throw new ImageError("that file is empty.");
  if (file.size > MAX_PICK_BYTES) throw new ImageError("that picture is over 12 MB. pick a smaller one.");
}

function toBlob(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
}

function hasTransparency(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  // Sample a grid: cheap, and logos with see-through corners show it straight away.
  const step = Math.max(1, Math.floor(Math.min(w, h) / 24));
  for (let y = 0; y < h; y += step) {
    const row = ctx.getImageData(0, y, w, 1).data;
    for (let x = 0; x < w; x += step) if (row[x * 4 + 3]! < 250) return true;
  }
  return false;
}

/** Decode, shrink to the kind's size and re-encode under 2 MB. Throws ImageError with a friendly message. */
export async function prepareImage(file: File, kind: AssetKind): Promise<PreparedImage> {
  checkFile(file);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ImageError("couldn't read that picture. try another one.");
  }
  try {
    let side = MAX_SIDE[kind];
    for (let attempt = 0; attempt < 5; attempt++, side = Math.round(side * 0.75)) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, side);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new ImageError("your browser can't shrink pictures. try another browser.");
      ctx.drawImage(bitmap, 0, 0, width, height);
      const transparent = file.type !== "image/jpeg" && hasTransparency(ctx, width, height);
      // PNG keeps see-through backgrounds; a photo-like picture is far smaller as JPEG.
      let out: { blob: Blob | null; mime: "image/png" | "image/jpeg" };
      if (transparent || file.type === "image/png" || file.type === "image/webp") {
        out = { blob: await toBlob(canvas, "image/png"), mime: "image/png" };
        if (out.blob && out.blob.size > MAX_IMAGE_BYTES && !transparent) {
          const flat = document.createElement("canvas");
          flat.width = width;
          flat.height = height;
          const fctx = flat.getContext("2d")!;
          fctx.fillStyle = "#fff";
          fctx.fillRect(0, 0, width, height);
          fctx.drawImage(canvas, 0, 0);
          out = { blob: await toBlob(flat, "image/jpeg", 0.88), mime: "image/jpeg" };
        }
      } else {
        out = { blob: await toBlob(canvas, "image/jpeg", 0.88), mime: "image/jpeg" };
      }
      if (out.blob && out.blob.size > 0 && out.blob.size <= MAX_IMAGE_BYTES) {
        return { blob: out.blob, mime: out.mime, ext: out.mime === "image/png" ? "png" : "jpg", width, height };
      }
    }
    throw new ImageError("that picture is too detailed to shrink under 2 MB. try a simpler one.");
  } finally {
    bitmap.close();
  }
}
