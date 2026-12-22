import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, PDFPage } from "pdf-lib";
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { buildPaperPdf } from "../render";
import { layoutSlots, loadBranding, logoPlacement, type PdfBranding } from "../branding";
import { printableText } from "@/features/branding/placeholders";
import { FEATURE, resolveBranding } from "@/features/branding/resolve";
import { sampleCrops, sampleData } from "@/features/branding/sample";
import { parseSettings } from "@/features/branding/types";

const UID = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";

// --- fixtures -------------------------------------------------------------------------------

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set([...type].map((c) => c.charCodeAt(0)), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
/** A real RGBA PNG: a rounded badge with a letter-like cross, transparent outside. */
export function makePng(w: number, h: number, rgb: [number, number, number] = [225, 29, 116]): Uint8Array {
  const raw = new Uint8Array(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (1 + w * 4) + 1 + x * 4;
      const dx = (x - w / 2) / (w / 2);
      const dy = (y - h / 2) / (h / 2);
      const inCircle = dx * dx + dy * dy < 0.9;
      const cross = Math.abs(dx) < 0.18 || Math.abs(dy) < 0.18;
      raw.set(inCircle ? (cross ? [255, 255, 255, 255] : [...rgb, 255]) : [0, 0, 0, 0], o);
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Only a header that claims 30000 x 30000 pixels. */
function hugeHeader(): Uint8Array {
  const b = new Uint8Array(40);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, 30000);
  new DataView(b.buffer).setUint32(20, 30000);
  return b;
}

const base = (extra: Partial<Parameters<typeof buildPaperPdf>[1]> = {}) => ({ watermark: true, institution: null, crops: [] as Array<Uint8Array | null>, ...extra });

function brandingOf(entitlements: string[], settings: unknown, logo: Uint8Array | null = null, watermarkImage: Uint8Array | null = null): PdfBranding {
  return { plan: resolveBranding(entitlements, settings), logo, watermarkImage };
}

async function spied(fn: () => Promise<unknown>) {
  const text: string[] = [];
  let images = 0;
  const t = PDFPage.prototype.drawText;
  const i = PDFPage.prototype.drawImage;
  vi.spyOn(PDFPage.prototype, "drawText").mockImplementation(function (this: PDFPage, s: string, o?: Parameters<PDFPage["drawText"]>[1]) {
    text.push(s);
    return t.call(this, s, o);
  });
  vi.spyOn(PDFPage.prototype, "drawImage").mockImplementation(function (this: PDFPage, img, o) {
    images++;
    return i.call(this, img, o);
  });
  try {
    await fn();
  } finally {
    vi.restoreAllMocks();
  }
  return { text, images };
}

afterEach(() => vi.restoreAllMocks());

// --- layoutSlots ----------------------------------------------------------------------------

const m = (s: string) => s.length * 5;

describe("layoutSlots", () => {
  const area = { left: 40, right: 540 };
  it("anchors right to the edge, centres the middle, starts left at the edge", () => {
    const p = layoutSlots(m, { left: "Left", centre: "Mid", right: "Right" }, area);
    const by = Object.fromEntries(p.map((x) => [x.slot, x]));
    expect(by.left!.x).toBe(40);
    expect(by.right!.x + m("Right")).toBe(540);
    expect(by.centre!.x + m("Mid") / 2).toBeCloseTo(290);
  });
  it("never overlaps and shortens long text with an ellipsis", () => {
    const long = "x".repeat(200);
    const p = layoutSlots(m, { left: long, centre: long, right: long }, area);
    const sorted = [...p].sort((a, b) => a.x - b.x);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i - 1]!.x + m(sorted[i - 1]!.text)).toBeLessThanOrEqual(sorted[i]!.x);
    expect(p.every((x) => x.x >= 40 && x.x + m(x.text) <= 540)).toBe(true);
    expect(p.find((x) => x.slot === "left")!.text.endsWith("\u2026")).toBe(true);
  });
  it("skips empty slots", () => {
    expect(layoutSlots(m, { left: "", centre: "", right: "" }, area)).toEqual([]);
    expect(layoutSlots(m, { left: "a", centre: "", right: "" }, area)).toHaveLength(1);
  });
  it("copes with a tiny area", () => {
    expect(() => layoutSlots(m, { left: "abc", centre: "def", right: "ghi" }, { left: 10, right: 12 })).not.toThrow();
  });
});

describe("helpers", () => {
  it("printableText drops text the standard fonts can't print", () => {
    expect(printableText("  DRAFT  copy ")).toBe("DRAFT copy");
    expect(printableText("\u09AA\u09B0\u09C0\u0995\u09CD\u09B7\u09BE")).toBe("");
  });
  it("logoPlacement keeps the shape and honours the position", () => {
    const logo = { image: { width: 200, height: 100 }, position: "right", size: "medium" } as never;
    const b = logoPlacement(logo, { left: 40, right: 540 });
    expect(b.w / b.h).toBeCloseTo(2);
    expect(b.x + b.w).toBeCloseTo(540);
    const c = logoPlacement({ ...(logo as object), position: "centre" } as never, { left: 40, right: 540 });
    expect(c.x + c.w / 2).toBeCloseTo(290);
  });
});

// --- loading pictures -----------------------------------------------------------------------

function storage(files: Record<string, Uint8Array | "throw">) {
  const asked: string[] = [];
  return {
    asked,
    api: {
      from: (_bucket: string) => ({
        download: async (path: string) => {
          asked.push(path);
          const f = files[path];
          if (f === "throw") throw new Error("boom");
          return f ? { data: new Blob([f as BlobPart]), error: null } : { data: null, error: { message: "not found" } };
        },
      }),
    },
  };
}

describe("loadBranding", () => {
  const premium = Object.values(FEATURE);
  const tpl = { logo: { path: `${UID}/logo.png` }, watermark: { kind: "image", path: `${UID}/wm.png` } };

  it("loads only the user's own pictures", async () => {
    const s = storage({ [`${UID}/logo.png`]: makePng(40, 20), [`${UID}/wm.png`]: makePng(40, 40) });
    const b = await loadBranding(s.api, UID, resolveBranding(premium, tpl));
    expect(b.logo).not.toBeNull();
    expect(b.watermarkImage).not.toBeNull();
    const foreign = storage({ [`${OTHER}/logo.png`]: makePng(40, 20) });
    const f = await loadBranding(foreign.api, UID, resolveBranding(premium, { logo: { path: `${OTHER}/logo.png` } }));
    expect(foreign.asked).toEqual([]);
    expect(f.logo).toBeNull();
  });

  it("does not even download what the account may not use", async () => {
    const s = storage({ [`${UID}/logo.png`]: makePng(40, 20), [`${UID}/wm.png`]: makePng(40, 40) });
    const b = await loadBranding(s.api, UID, resolveBranding([], tpl));
    expect(s.asked).toEqual([]);
    expect(b.logo).toBeNull();
    const wmOnly = storage({ [`${UID}/logo.png`]: makePng(40, 20), [`${UID}/wm.png`]: makePng(40, 40) });
    await loadBranding(wmOnly.api, UID, resolveBranding([FEATURE.customWatermark], tpl));
    expect(wmOnly.asked).toEqual([`${UID}/wm.png`]);
  });

  it("missing, broken, webp, huge and throwing files give null without throwing", async () => {
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    for (const file of [undefined, new Uint8Array([1, 2, 3]), webp, hugeHeader(), new Uint8Array(3 * 1024 * 1024), "throw" as const]) {
      const s = storage(file === undefined ? {} : { [`${UID}/logo.png`]: file });
      const b = await loadBranding(s.api, UID, resolveBranding(premium, { logo: { path: `${UID}/logo.png` } }));
      expect(b.logo).toBeNull();
    }
  });
});

// --- rendering ------------------------------------------------------------------------------

describe("branding in the pdf", () => {
  const d = () => sampleData("exam", UID);

  it("free account with a template: the platform watermark and footer stay, the template's parts do not appear", async () => {
    const tpl = { watermark: { kind: "text", text: "MYSCHOOL" }, footer: { left: "FOOTERLEFT" }, institution: "Secret Inst" };
    const r = await spied(async () => buildPaperPdf(d(), base({ watermark: true, branding: brandingOf([], tpl), crops: await sampleCrops(4) })));
    const all = r.text.join("\n");
    expect(all).toContain("papawiz");
    expect(all).toContain("made free with");
    expect(all).not.toContain("MYSCHOOL");
    expect(all).not.toContain("FOOTERLEFT");
  });

  it("a template can't remove the platform watermark of a free account whatever it says", async () => {
    const tpl = { watermark: { kind: "none" }, footer: { left: "", centre: "", right: "" }, platformWatermark: false, hidePlatform: true };
    const r = await spied(async () => buildPaperPdf(d(), base({ watermark: true, branding: brandingOf(Object.values(FEATURE).filter((f) => f !== FEATURE.noPlatformWatermark), tpl), crops: await sampleCrops(4) })));
    const all = r.text.join("\n");
    expect(all).toContain("made free with");
    expect(r.text.filter((t) => t === "papawiz").length).toBeGreaterThan(1);
  });

  it("premium: no platform marks, custom tiled text watermark on every page", async () => {
    const tpl = { watermark: { kind: "text", text: "MYSCHOOL", repeat: true, size: 25 } };
    let pages = 0;
    const r = await spied(async () => {
      const bytes = await buildPaperPdf(d(), base({ watermark: false, branding: brandingOf(Object.values(FEATURE), tpl), crops: await sampleCrops(4) }));
      pages = (await PDFDocument.load(bytes)).getPageCount();
    });
    const all = r.text.join("\n");
    expect(all).not.toContain("made free with");
    expect(r.text).not.toContain("papawiz");
    expect(r.text.filter((t) => t === "MYSCHOOL").length).toBeGreaterThanOrEqual(pages * 4);
  });

  it("custom watermark with a free platform watermark draws both", async () => {
    const tpl = { watermark: { kind: "text", text: "MYSCHOOL" } };
    const r = await spied(async () => buildPaperPdf(d(), base({ watermark: true, branding: brandingOf([FEATURE.customWatermark], tpl), crops: await sampleCrops(4) })));
    expect(r.text).toContain("MYSCHOOL");
    expect(r.text).toContain("papawiz");
  });

  it("image watermark and logo are drawn; a broken picture is skipped, the pdf still builds", async () => {
    const tpl = { logo: { path: `${UID}/l.png` }, watermark: { kind: "image", path: `${UID}/w.png`, repeat: false } };
    const ok = await spied(async () => buildPaperPdf(d(), base({ watermark: false, branding: brandingOf(Object.values(FEATURE), tpl, makePng(80, 40), makePng(200, 200)), crops: await sampleCrops(4) })));
    expect(ok.images).toBeGreaterThanOrEqual(2);
    const broken = await spied(async () => buildPaperPdf(d(), base({ watermark: false, branding: brandingOf(Object.values(FEATURE), tpl, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]), new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])), crops: await sampleCrops(4) })));
    expect(broken.images).toBe(0);
    const bytes = await buildPaperPdf(d(), base({ watermark: false, branding: brandingOf(Object.values(FEATURE), tpl, new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])), crops: await sampleCrops(4) }));
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
  });

  it("header and footer fill placeholders on every page", async () => {
    const tpl = { header: { left: "{subject} {code}", centre: "{title}", right: "{institution}" }, footer: { left: "L {date}", centre: "{page}/{pages}", right: "" }, institution: "Dhaka Grammar" };
    const r = await spied(async () => buildPaperPdf(d(), base({ watermark: false, institution: "Dhaka Grammar", branding: brandingOf(Object.values(FEATURE), tpl), crops: await sampleCrops(4) })));
    expect(r.text).toContain("Mathematics 0580");
    expect(r.text).toContain("Dhaka Grammar");
    expect(r.text.some((t) => /^2\/\d+$/.test(t))).toBe(true);
    expect(r.text.some((t) => /^L \d{1,2} \w{3} \d{4}$/.test(t))).toBe(true);
  });

  it("custom footer text sits next to the platform footer without removing it", async () => {
    const tpl = { footer: { left: "Keep it quiet" } };
    const r = await spied(async () => buildPaperPdf(d(), base({ watermark: true, branding: brandingOf(Object.values(FEATURE).filter((f) => f !== FEATURE.noPlatformWatermark), tpl), crops: await sampleCrops(4) })));
    expect(r.text.some((t) => t.startsWith("made free with"))).toBe(true);
    expect(r.text).toContain("Keep it quiet");
  });

  it("cover off: one page fewer and the compact name / date / score header; cover fields can be hidden", async () => {
    const crops = await sampleCrops(4);
    const withCover = await PDFDocument.load(await buildPaperPdf(d(), base({ watermark: false, branding: brandingOf(Object.values(FEATURE), {}), crops })));
    const noCover = await spied(async () => buildPaperPdf(d(), base({ watermark: false, branding: brandingOf(Object.values(FEATURE), { cover: { show: false } }), crops })));
    const noCoverDoc = await PDFDocument.load(await buildPaperPdf(d(), base({ watermark: false, branding: brandingOf(Object.values(FEATURE), { cover: { show: false } }), crops })));
    expect(noCoverDoc.getPageCount()).toBe(withCover.getPageCount() - 1);
    expect(noCover.text).toContain("Name");

    const slim = await spied(async () => buildPaperPdf(d(), base({ watermark: false, branding: brandingOf(Object.values(FEATURE), { cover: { fields: { candidateName: false, candidateNumber: false, date: false, duration: false, totalMarks: false }, extraInstructions: "Bring a ruler" } }), crops })));
    expect(slim.text).not.toContain("CANDIDATE NAME");
    expect(slim.text).not.toContain("CLASS / DATE");
    expect(slim.text).not.toContain("TIME");
    expect(slim.text).not.toContain("TOTAL MARKS");
    expect(slim.text).toContain("QUESTIONS");
    expect(slim.text).toContain("Bring a ruler");
    const full = await spied(async () => buildPaperPdf(d(), base({ watermark: false, branding: brandingOf(Object.values(FEATURE), {}), crops })));
    expect(full.text).toContain("CANDIDATE NAME");
    expect(full.text).toContain("TIME");
  });

  it("works for the teacher copy, mark scheme and worksheet", async () => {
    const tpl = { logo: { path: `${UID}/l.png` }, watermark: { kind: "text", text: "WM" }, font: "serif", accent: "#e11d74" };
    const b = brandingOf(Object.values(FEATURE), tpl, makePng(80, 40));
    for (const [kind, copy] of [["exam", "teacher"], ["exam", "markscheme"], ["worksheet", "student"], ["worksheet", "teacher"]] as const) {
      const bytes = await buildPaperPdf(sampleData(kind, UID), base({ watermark: false, copy, branding: b, crops: copy === "markscheme" ? [] : await sampleCrops(4) }));
      expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0);
    }
  });

  it("no branding at all builds the same plain paper", async () => {
    const crops = await sampleCrops(4);
    const a = await PDFDocument.load(await buildPaperPdf(d(), base({ crops })));
    const b = await PDFDocument.load(await buildPaperPdf(d(), base({ crops, branding: null })));
    expect(a.getPageCount()).toBe(b.getPageCount());
  });
});

// Writes real sample PDFs for eyeballing: PDF_SAMPLE_DIR=/tmp/x npx vitest run branding
describe.skipIf(!process.env.PDF_SAMPLE_DIR)("sample output", () => {
  it("writes branded samples", async () => {
    const dir = process.env.PDF_SAMPLE_DIR!;
    mkdirSync(dir, { recursive: true });
    const crops = await sampleCrops(4);
    const all = Object.values(FEATURE);
    const logo = makePng(240, 120);
    const wm = makePng(300, 300, [20, 120, 220]);
    const jobs: Array<[string, "exam" | "worksheet", "student" | "teacher" | "markscheme", boolean, PdfBranding]> = [
      ["tiled-text", "exam", "student", false, brandingOf(all, { institution: "Dhaka Grammar School", watermark: { kind: "text", text: "DHAKA GRAMMAR", repeat: true, size: 28, opacity: 0.14 }, footer: { left: "{institution}", centre: "{subject}" }, accent: "#e11d74" })],
      ["image-wm", "exam", "student", false, brandingOf(all, { institution: "Dhaka Grammar School", watermark: { kind: "image", path: `${UID}/w.png`, opacity: 0.18, rotation: 0, size: 60 } }, null, wm)],
      ["logo-cover", "exam", "student", false, brandingOf(all, { institution: "Dhaka Grammar School", logo: { path: `${UID}/l.png`, position: "left", size: "large" }, font: "serif", accent: "#0b6e4f", cover: { extraInstructions: "Calculators are allowed. Write your answers in the spaces provided." } }, logo)],
      ["worksheet", "worksheet", "student", false, brandingOf(all, { institution: "Dhaka Grammar School", logo: { path: `${UID}/l.png`, position: "right", size: "small" }, watermark: { kind: "text", text: "WORKSHEET", position: "corners", size: 40 }, cover: { extraInstructions: "Work in pairs." } }, logo)],
      ["free-with-template", "exam", "student", true, brandingOf([FEATURE.customWatermark], { watermark: { kind: "text", text: "MY SCHOOL", repeat: true, size: 30 } })],
      ["teacher", "exam", "teacher", false, brandingOf(all, { institution: "Dhaka Grammar School", logo: { path: `${UID}/l.png` }, watermark: { kind: "text", text: "TEACHER ONLY", position: "top", rotation: 0 } }, logo)],
    ];
    for (const [name, kind, copy, platform, branding] of jobs) {
      const institution = branding.plan.custom ? branding.plan.settings.institution || null : null;
      writeFileSync(`${dir}/${name}.pdf`, await buildPaperPdf(sampleData(kind, UID), { watermark: platform, institution, copy, branding, crops: copy === "markscheme" ? [] : crops }));
    }
  });
});
