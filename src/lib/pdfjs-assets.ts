import pdfjs from "pdfjs-dist/package.json";

const base = `/pdfjs/${pdfjs.version}`;

/** Spread into pdf.js getDocument(). The files are put there by scripts/copy-pdfjs.mjs. */
export const PDFJS_ASSETS = {
  cMapUrl: `${base}/cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${base}/standard_fonts/`,
  wasmUrl: `${base}/wasm/`,
  iccUrl: `${base}/iccs/`,
};
