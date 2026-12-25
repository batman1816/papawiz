// Copies the files PDF.js fetches while drawing (and their licences) into public/, under the package version.
import { cpSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const { version } = JSON.parse(readFileSync(at("node_modules/pdfjs-dist/package.json"), "utf8"));

for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  cpSync(at(`node_modules/pdfjs-dist/${dir}`), at(`public/pdfjs/${version}/${dir}`), { recursive: true });
}
cpSync(at("node_modules/pdfjs-dist/LICENSE"), at(`public/pdfjs/${version}/LICENSE`));
