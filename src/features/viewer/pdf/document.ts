import type { PDFDocumentProxy } from "pdfjs-dist";
import { PDFJS_ASSETS } from "@/lib/pdfjs-assets";
import { DrawQueue } from "./draw-queue";
import type { Size } from "./geometry";

/** pdf.js, fetched when the first paper opens. The legacy build is the one that runs on phones a few years old. */
const loadPdfjs = () => import("pdfjs-dist/legacy/build/pdf.mjs");

/** Its worker, from the same build. */
const workerUrl = () => new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url);

export type OpenDocument = {
  pdf: PDFDocumentProxy;
  TextLayer: Awaited<ReturnType<typeof loadPdfjs>>["TextLayer"];
  queue: DrawQueue;
  sizes: Size[];
};

/**
 * Opens a PDF. `onOpen` is called with every page the size of the first one, and once more if some turn out different:
 * finding out can need the whole file. Returns the function that stops everything and ends the worker.
 */
export function openDocument(src: string, onOpen: (doc: OpenDocument) => void, onError: () => void): () => void {
  let closed = false;
  let cleanUp = () => {};

  async function open() {
    const { getDocument, PDFWorker, TextLayer } = await loadPdfjs();
    if (closed) return;
    // Our own worker, because pdf.js replaces one that fails by running on the page, where our policy blocks its wasm
    const port = new Worker(workerUrl(), { type: "module" });
    const worker = PDFWorker.create({ port });
    const task = getDocument({ url: src, worker, ...PDFJS_ASSETS, disableRange: true });
    cleanUp = () => {
      const end = () => {
        worker.destroy();
        port.terminate();
      };
      task.destroy().then(end, end);
    };
    const crashed = new Promise<never>((_, reject) => port.addEventListener("error", reject, { once: true }));
    const pdf = await Promise.race([task.promise, crashed]);

    const sizeOf = async (page: number): Promise<Size> => {
      const { width, height } = (await pdf.getPage(page)).getViewport({ scale: 1 });
      return { width, height };
    };
    const first = await sizeOf(1);
    if (closed) return;
    const doc = { pdf, TextLayer, queue: new DrawQueue(), sizes: Array.from({ length: pdf.numPages }, () => first) };
    onOpen(doc);

    const sizes = await Promise.all(doc.sizes.map((_, i) => sizeOf(i + 1).catch(() => first)));
    const mixed = sizes.some((s) => s.width !== first.width || s.height !== first.height);
    if (!closed && mixed) onOpen({ ...doc, sizes });
  }

  function close() {
    closed = true;
    cleanUp();
  }
  open().catch(() => {
    if (closed) return;
    close();
    onError();
  });
  return close;
}
