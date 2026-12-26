/**
 * What is in a public Google Drive folder, or in a folder on this computer, as JSON for drive_source.py.
 * It uses the site's own code, so the importer and the past papers page read every name the same way.
 *   node tools/ingest/list-source.ts <Google Drive folder link | local folder>
 */
import { readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { type DriveListing, listFolder, parseDriveLink } from "../../src/features/library/drive.ts";
import { OTHER_SPEC, parsePaperName } from "../../src/features/library/parse-name.ts";
import { OUR_CODE } from "../../src/features/library/sync.ts";

function local(root: string): DriveListing {
  const files: DriveListing["files"] = [];
  const others: string[] = [];
  const walk = (dir: string, folders: string[]) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.name.startsWith(".")) continue;
      if (e.isDirectory()) walk(join(dir, e.name), [...folders, e.name]);
      else if (e.isFile() && /\.pdf$/i.test(e.name)) files.push({ id: join(dir, e.name), name: e.name, folders });
      else others.push(e.name);
    }
  };
  walk(root, [basename(root)]);
  return { name: basename(root), files, complete: true, others };
}

const source = process.argv[2] ?? "";
const link = /^https?:/.test(source) ? parseDriveLink(source) : null;
if (/^https?:/.test(source) && link?.type !== "folder") throw new Error("that isn't a Google Drive folder link.");
const listing = link ? await listFolder(link.id, { budgetMs: 20 * 60_000 }) : local(resolve(source));

const files = listing.files.map((f) => {
  const p = parsePaperName(f.name, f.folders);
  const otherSpec = !p.code && [f.name, ...f.folders].some((s) => OTHER_SPEC.test(s.replace(/[_-]/g, " ")));
  return { id: f.id, name: f.name, path: [...f.folders, f.name].join("/"), ...p, code: (p.code && OUR_CODE[p.code]) ?? p.code, otherSpec };
});
process.stdout.write(JSON.stringify({ drive: !!link, name: listing.name, complete: listing.complete, others: listing.others ?? [], files }));
