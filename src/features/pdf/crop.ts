/**
 * A question's crop PDF, embedded once, plus the parts of each of its pages that get printed (compact.ts).
 */
import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  clip,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  type PDFEmbeddedPage,
  type PDFPage,
} from "pdf-lib";
import { bandsOf, compactSlices, pieces, sliceHeight, without, type Slice } from "./compact";
import { trimFurniture } from "./furniture";
import { decodeG4, type Row } from "./g4";
import { findTotalLine } from "./totals";
import { cropAsset, type RenderItem } from "./types";

export type CropSegment = {
  embedded: PDFEmbeddedPage;
  /** What is printed: points. */
  width: number;
  height: number;
  /** x of the printed part's left edge on the original page. */
  x: number | null;
  /** How far into the embedded page that edge is (points). */
  left: number;
  /** The printed bands of the embedded page, top down. */
  slices: Slice[];
};

type Options = {
  /** Shorten working space and answer lines (worksheets). */
  compact: boolean;
  /** Leave out the board's "Total for Question" line (Edexcel). */
  totals: boolean;
  /** Leave out barcodes, scanner marks, the copyright rule and "[Total: N]" (Cambridge). */
  furniture?: boolean;
};

/** Nothing but a sliver this low (picture rows) can be left of a page that holds only the top of the next question. */
const SLIVER = 72;

/** Black runs of the one G4 picture on a crop page, or null (JPEG pages and anything unexpected). */
export function pageRows(src: PDFDocument, index: number): { rows: Row[]; width: number } | null {
  try {
    const resources = src.getPage(index).node.Resources();
    const xobjects = resources?.lookupMaybe(PDFName.of("XObject"), PDFDict);
    const refs = xobjects?.values() ?? [];
    if (refs.length !== 1) return null;
    const image = src.context.lookup(refs[0]!);
    if (!(image instanceof PDFRawStream)) return null;
    const dict = image.dict;
    if (!String(dict.lookup(PDFName.of("Filter"))).includes("CCITTFaxDecode")) return null;
    const columns = dict.lookup(PDFName.of("Width"), PDFNumber).asNumber();
    const lines = dict.lookup(PDFName.of("Height"), PDFNumber).asNumber();
    const parms = String(dict.lookup(PDFName.of("DecodeParms")));
    if (!parms.includes("/K -1") || !parms.includes("/BlackIs1 true")) return null;
    const rows = decodeG4(image.contents, columns, lines);
    // img2pdf stores these with BlackIs1 on a grey colour space, so the coded "white" runs are the ink.
    return rows ? { rows: rows.map((r) => invert(r, columns)), width: columns } : null;
  } catch {
    return null;
  }
}

/** The printed segments of one question; null when the crop is missing or can't be read. */
export async function embedCrop(doc: PDFDocument, item: RenderItem, bytes: Uint8Array | null, opts: Options): Promise<CropSegment[] | null> {
  if (!bytes) return null;
  try {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const indices = src.getPageIndices();
    if (indices.length === 0) return null;
    const pages = await doc.embedPdf(src, indices);
    const meta = cropAsset(item)?.meta;
    const pictures = opts.compact || opts.totals || opts.furniture ? pages.map((_, i) => pageRows(src, i)) : [];
    const cuts = pictures.map((p) => (opts.totals && p ? findTotalLine(p.rows, p.width) : null));
    const trims = pictures.map((p) => (opts.furniture && p ? trimFurniture(p.rows, p.width) : null));
    // The "leave blank" margin runs down every page of a question: found once, cut from all of them.
    const margin = Math.min(1, ...cuts.map((c, i) => (c ? c.right / pictures[i]!.width : 1)));
    const out: CropSegment[] = [];
    let lines = 0;
    pages.forEach((embedded, i) => {
      const picture = pictures[i];
      const scale = picture ? picture.width / embedded.width : 1;
      const trim = trims[i];
      const bottom = Math.min(embedded.height, (cuts[i]?.bottom ?? trim?.bottom ?? Infinity) / scale);
      const top = (trim?.top ?? 0) / scale;
      const right = embedded.width * margin;
      if (bottom - top < 4) return; // nothing but the total line, or a barcode
      if (out.length > 0 && i === pages.length - 1 && picture && isSliver(picture)) return;
      let slices: Slice[] = without({ from: 0, to: bottom }, []);
      let breaks: number[] = [];
      if (opts.compact && picture) {
        const rows = picture.rows.slice(0, Math.round(bottom * scale)).map((r, y) => (y < top * scale - 0.5 ? [] : clipRow(r, right * scale)));
        const a = compactSlices(rows, Math.round(right * scale), scale, bottom);
        // A further page of bare answer lines adds nothing once the question has room to answer.
        if (a.onlySpace && out.length > 0 && lines >= 6) return;
        slices = a.slices;
        breaks = a.breaks;
        lines += a.lines;
      }
      if (top > 0) slices = slices.filter((s) => s.to > top + 0.5).map((s) => ({ from: Math.max(s.from, top), to: s.to }));
      const x0 = meta?.segments?.[i]?.bbox?.[0];
      // A page that was only this wide because of a barcode or a mark beside the text: back to the width of the text.
      const left = trim && trim.minX > 24 ? (trim.minX - 7) / scale : 0;
      const width = (trim ? Math.min(right, (trim.maxX + 7) / scale) : right) - left;
      for (const piece of pieces(slices, breaks)) {
        out.push({ embedded, width, height: sliceHeight(piece), x: typeof x0 === "number" ? x0 + left : null, left, slices: piece });
      }
    });
    // Everything taken off: that can't be a question, so print the picture as it is.
    return out.length ? out : pages.map((embedded) => ({ embedded, width: embedded.width, height: embedded.height, x: null, left: 0, slices: [{ from: 0, to: embedded.height }] }));
  } catch {
    return null;
  }
}

/** A last page with a single line on it, sliced through by the foot of the picture: the top of the next question. */
export function isSliver(p: { rows: Row[]; width: number }): boolean {
  if (p.rows.length > SLIVER) return false;
  const bands = bandsOf(p.rows, p.width);
  return bands.length === 1 && bands[0]!.bottom >= p.rows.length - 1 && bands[0]!.minX < p.width * 0.8;
}

/** The runs between the runs. */
export function invert(row: Row, width: number): Row {
  const edges = [0, ...row, width];
  const out: Row = [];
  for (let i = 0; i < edges.length; i += 2) if (edges[i + 1]! > edges[i]!) out.push(edges[i]!, edges[i + 1]!);
  return out;
}

function clipRow(row: Row, width: number): Row {
  const out: Row = [];
  for (let i = 0; i < row.length && row[i]! < width; i += 2) out.push(row[i]!, Math.min(row[i + 1]!, width));
  return out;
}

/** Draw the printed bands of a segment into the box the layout gave it (x, y is its bottom left). */
export function drawCrop(page: PDFPage, seg: CropSegment, at: { x: number; y: number; scale: number }) {
  const { embedded, width, left, slices } = seg;
  const k = at.scale;
  let top = at.y + seg.height * k;
  for (const s of slices) {
    const h = (s.to - s.from) * k;
    page.pushOperators(pushGraphicsState(), rectangle(at.x, top - h, width * k, h), clip(), endPath());
    page.drawPage(embedded, { x: at.x - left * k, y: top + s.from * k - embedded.height * k, width: embedded.width * k, height: embedded.height * k });
    page.pushOperators(popGraphicsState());
    top -= h;
  }
}
