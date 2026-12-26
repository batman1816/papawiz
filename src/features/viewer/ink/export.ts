import type { PDFDocument, PDFOperator } from "pdf-lib";
import { openDocument } from "../pdf/document";
import { boxOf, LINE_HEIGHT, stepsOf, type Mark, type Words } from "./marks";
import { HIGHLIGHT, isHighlight, measure, textFont } from "./tools";

type Lib = typeof import("pdf-lib");
type Matrix = [number, number, number, number, number, number];
/** Text as a sharp picture, so any alphabet and emoji come out as they look on screen. */
export type Picture = { png: Uint8Array; left: number; top: number; width: number; height: number };

/** From our points (top left corner, as the page is shown) to the PDF's own, for a page that may be cropped or turned. */
export function pageMatrix(box: { x: number; y: number; width: number; height: number }, turn: number, unit = 1): Matrix {
  const [left, bottom, right, top] = [box.x, box.y, box.x + box.width, box.y + box.height];
  const u = 1 / unit;
  switch (((turn % 360) + 360) % 360) {
    case 90:
      return [0, u, u, 0, left, bottom];
    case 180:
      return [-u, 0, 0, u, right, bottom];
    case 270:
      return [0, -u, -u, 0, right, top];
    default:
      return [u, 0, 0, -u, left, top];
  }
}

export async function drawOn(lib: Lib, pdf: PDFDocument, drawings: Map<number, Mark[]>, picture: (m: Words) => Promise<Picture>) {
  for (const [number, marks] of drawings) {
    if (!marks.length || number > pdf.getPageCount()) continue;
    const page = pdf.getPage(number - 1);
    const media = page.getMediaBox();
    const crop = page.getCropBox();
    const [x, y] = [Math.max(media.x, crop.x), Math.max(media.y, crop.y)];
    const seen = { x, y, width: Math.min(media.x + media.width, crop.x + crop.width) - x, height: Math.min(media.y + media.height, crop.y + crop.height) - y };
    const unit = page.node.lookupMaybe(lib.PDFName.of("UserUnit"), lib.PDFNumber)?.asNumber() ?? 1;
    const bright = page.node.newExtGState("Ink", pdf.context.obj({ Type: "ExtGState", BM: "Multiply", CA: HIGHLIGHT, ca: HIGHLIGHT }));
    const out: PDFOperator[] = [
      lib.pushGraphicsState(),
      lib.concatTransformationMatrix(...pageMatrix(seen, page.getRotation().angle, unit)),
      lib.setLineCap(lib.LineCapStyle.Round),
      lib.setLineJoin(lib.LineJoinStyle.Round),
    ];
    for (const mark of [...marks.filter(isHighlight), ...marks.filter((m) => !isHighlight(m))]) {
      out.push(lib.pushGraphicsState());
      if (mark.t === "text") {
        const { png, left, top, width, height } = await picture(mark);
        const name = page.node.newXObject("Ink", (await pdf.embedPng(png)).ref);
        out.push(lib.concatTransformationMatrix(width, 0, 0, -height, left, top + height), lib.drawObject(name));
      } else {
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(mark.c.slice(i, i + 2), 16) / 255) as [number, number, number];
        if (mark.t === "hl") out.push(lib.setGraphicsState(bright));
        out.push(lib.setStrokingRgbColor(r, g, b), lib.setLineWidth(mark.w));
        for (const step of stepsOf(mark)) {
          if (step[0] === "M") out.push(lib.moveTo(step[1], step[2]));
          else if (step[0] === "L") out.push(lib.lineTo(step[1], step[2]));
          else if (step[0] === "C") out.push(lib.appendBezierCurve(step[1], step[2], step[3], step[4], step[5], step[6]));
          else out.push(lib.closePath());
        }
        out.push(lib.stroke());
      }
      out.push(lib.popGraphicsState());
    }
    page.pushOperators(...out, lib.popGraphicsState());
  }
}

const SHARP = 4;
const bytesOf = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Uint8Array>((done, fail) => canvas.toBlob((b) => (b ? b.arrayBuffer().then((a) => done(new Uint8Array(a)), fail) : fail(new Error("no picture"))), type, quality));

async function textPicture(mark: Words): Promise<Picture> {
  const { left, top, right, bottom } = boxOf(mark, measure);
  const spare = mark.w * 0.3; // letters like j stick out a little
  const [width, height] = [right - left + 2 * spare, bottom - top + 2 * spare];
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * SHARP);
  canvas.height = Math.ceil(height * SHARP);
  const pen = canvas.getContext("2d")!;
  pen.scale(SHARP, SHARP);
  pen.font = textFont(mark.w);
  pen.fillStyle = mark.c;
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText("x");
  mark.x.split("\n").forEach((line, i) => pen.fillText(line, spare, spare + (i + 0.5) * mark.w * LINE_HEIGHT + (up - down) / 2));
  return { png: await bytesOf(canvas, "image/png"), left: left - spare, top: top - spare, width: canvas.width / SHARP, height: canvas.height / SHARP };
}

/** For a PDF that is locked against changes: a new one with a picture of each page, like printing it. */
async function photographed(lib: Lib, src: string): Promise<PDFDocument> {
  const out = await lib.PDFDocument.create();
  await new Promise<void>((done, fail) => {
    let started = false;
    const close = openDocument(
      src,
      ({ pdf }) => {
        if (started) return;
        started = true;
        (async () => {
          for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const { width, height } = page.getViewport({ scale: 1 });
            const viewport = page.getViewport({ scale: 2.2 });
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            await page.render({ canvas, viewport }).promise;
            const photo = await out.embedJpg(await bytesOf(canvas, "image/jpeg", 0.88));
            canvas.width = canvas.height = 0;
            out.addPage([width, height]).drawImage(photo, { x: 0, y: 0, width, height });
          }
        })().then(done, fail).finally(() => close());
      },
      () => fail(new Error("couldn't open the PDF")),
    );
  });
  return out;
}

/** The original with the student's drawings on it. */
export async function drawnPdf(src: string, drawings: Map<number, Mark[]>): Promise<Blob> {
  const [lib, res] = await Promise.all([import("pdf-lib"), fetch(src)]);
  if (!res.ok) throw new Error(`download: ${res.status}`);
  const bytes = await res.arrayBuffer();
  const pdf = await lib.PDFDocument.load(bytes, { updateMetadata: false }).catch(() => photographed(lib, src));
  await drawOn(lib, pdf, drawings, textPicture);
  return new Blob([(await pdf.save()) as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
