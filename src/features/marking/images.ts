/**
 * Shrinking photos in the browser before upload: longest side at most 1600 px, JPEG of about 300 KB.
 * Drawing onto a canvas and saving it again also drops the photo's location and camera data (EXIF).
 * The maths is pure (and tested); `shrinkImage` is the browser part.
 */

export const MAX_SIDE = 1600;
export const TARGET_BYTES = 300 * 1024;
/** The storage bucket refuses anything larger than this. */
export const HARD_LIMIT_BYTES = 1_572_864;
export const MAX_PAGES = 12;
export const START_QUALITY = 0.82;
const MIN_QUALITY = 0.5;
const QUALITY_STEP = 0.08;
const SCALE_STEP = 0.85;
const MIN_SIDE = 700;

export type Rotation = 0 | 90 | 180 | 270;

/** The size an image gets after it is scaled so its longest side is at most `max`. Never makes it bigger. */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number; height: number; scale: number } {
  const w = Math.max(Math.round(width), 1);
  const h = Math.max(Math.round(height), 1);
  const longest = Math.max(w, h);
  if (longest <= max) return { width: w, height: h, scale: 1 };
  const scale = max / longest;
  return { width: Math.max(Math.round(w * scale), 1), height: Math.max(Math.round(h * scale), 1), scale };
}

/** Width and height after a quarter-turn rotation. */
export function rotatedSize(width: number, height: number, rotation: Rotation): { width: number; height: number } {
  return rotation === 90 || rotation === 270 ? { width: height, height: width } : { width, height };
}

export type ShrinkState = { quality: number; scale: number };

/**
 * After an attempt produced `bytes`, what to try next, or null when it is small enough (or cannot get smaller).
 * Quality drops first (0.82 down to 0.5), then the picture shrinks by 15 % and quality starts again at 0.7.
 */
export function nextShrink(state: ShrinkState, bytes: number, longestSide: number, target = TARGET_BYTES): ShrinkState | null {
  if (bytes <= target) return null;
  if (state.quality - QUALITY_STEP >= MIN_QUALITY - 1e-9) return { quality: Math.round((state.quality - QUALITY_STEP) * 100) / 100, scale: state.scale };
  if (longestSide * SCALE_STEP < MIN_SIDE) return null;
  return { quality: 0.7, scale: Math.round(state.scale * SCALE_STEP * 1000) / 1000 };
}

export const fitsStorage = (bytes: number) => bytes > 0 && bytes <= HARD_LIMIT_BYTES;

/** A short message for a file the browser cannot use. */
export function checkFile(file: { type: string; size: number }): string | null {
  if (!/^image\//.test(file.type)) return "that isn't a photo. use a jpg, png or webp.";
  if (file.size > 40 * 1024 * 1024) return "that photo is huge (over 40 MB). take it again at a lower quality.";
  return null;
}

// ---------------------------------------------------------------------------------------------
// Browser part

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // fall through to an <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("couldn't save the photo"))), "image/jpeg", quality);
  });
}

/** A JPEG of the photo, turned by `rotation`, at most 1600 px and about 300 KB. Throws with a friendly message. */
export async function shrinkImage(file: Blob, rotation: Rotation = 0): Promise<Blob> {
  let img;
  try {
    img = await decode(file);
  } catch {
    throw new Error("couldn't open that photo. it might be damaged or an unsupported type.");
  }
  try {
    const turned = rotatedSize(img.width, img.height, rotation);
    const base = fitWithin(turned.width, turned.height);
    let state: ShrinkState = { quality: START_QUALITY, scale: 1 };
    const canvas = document.createElement("canvas");
    for (let guard = 0; guard < 12; guard++) {
      const w = Math.max(Math.round(base.width * state.scale), 1);
      const h = Math.max(Math.round(base.height * state.scale), 1);
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("this browser can't shrink photos");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      const dw = rotation === 90 || rotation === 270 ? h : w;
      const dh = rotation === 90 || rotation === 270 ? w : h;
      ctx.drawImage(img.source, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
      const blob = await toBlob(canvas, state.quality);
      const next = nextShrink(state, blob.size, Math.max(w, h));
      if (!next) {
        if (!fitsStorage(blob.size)) throw new Error("couldn't make that photo small enough. try a clearer, closer photo.");
        return blob;
      }
      state = next;
    }
    throw new Error("couldn't make that photo small enough. try a clearer, closer photo.");
  } finally {
    img.close();
  }
}
