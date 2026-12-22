/** Image sniffing and size maths. Pure (works on bytes), used by the PDF loader and the browser upload. */

export type ImageInfo = { type: "png" | "jpeg"; width: number; height: number };

/** Largest picture the PDF will embed: decoding a huge one would exhaust memory. */
export const MAX_IMAGE_SIDE = 4000;
export const MAX_IMAGE_PIXELS = 12_000_000;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** PNG or JPEG with its size, read from the header only. WebP (and anything else) is null: pdf-lib can't embed it. */
export function imageInfo(b: Uint8Array): ImageInfo | null {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!) !== "IHDR") return null;
    return { type: "png", width: dv.getUint32(16), height: dv.getUint32(20) };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1]!;
      if (marker === 0xff) {
        i++;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = (b[i + 2]! << 8) | b[i + 3]!;
      const sof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (sof) return { type: "jpeg", height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]! };
      if (len < 2) return null;
      i += 2 + len;
    }
  }
  return null;
}

/** True when the bytes are an embeddable picture of a sane size. */
export function isEmbeddable(b: Uint8Array): boolean {
  if (b.byteLength === 0 || b.byteLength > MAX_IMAGE_BYTES) return false;
  const info = imageInfo(b);
  if (!info || info.width < 1 || info.height < 1) return false;
  return info.width <= MAX_IMAGE_SIDE && info.height <= MAX_IMAGE_SIDE && info.width * info.height <= MAX_IMAGE_PIXELS;
}

/** Size that fits inside max x max, keeping the shape; never enlarges. */
export function fitWithin(w: number, h: number, max: number): { width: number; height: number } {
  if (!(w > 0) || !(h > 0)) return { width: 1, height: 1 };
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

export const ACCEPTED_UPLOAD_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
/** What a person may pick (before shrinking). */
export const MAX_PICK_BYTES = 12 * 1024 * 1024;
