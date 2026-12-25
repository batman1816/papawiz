/**
 * Reading a Google Drive folder that is shared as "anyone with the link".
 * Uses Google's own simple folder page, so no key or Google project is needed. Only Drive ids ever go into a web address.
 */
export type DriveFile = { id: string; name: string; folders: string[] };
export type DriveListing = { name: string; files: DriveFile[]; complete: boolean };
type Entry = { id: string; name: string; folder: boolean };

export const DRIVE_ID = /^[A-Za-z0-9_-]{10,100}$/;

/** The id in a pasted Drive link (or a bare id), and whether it is a folder or a file. */
export function parseDriveLink(text: string): { id: string; type: "folder" | "file" } | null {
  const t = text.trim();
  let url: URL;
  try {
    url = new URL(t);
  } catch {
    return null;
  }
  if (!/^(drive|docs)\.google\.com$/.test(url.hostname)) return null;
  const folder = /\/folders\/([^/?#]+)/.exec(url.pathname)?.[1];
  if (folder && DRIVE_ID.test(folder)) return { id: folder, type: "folder" };
  const file = /\/file\/(?:u\/\d+\/)?d\/([^/?#]+)/.exec(url.pathname)?.[1];
  if (file && DRIVE_ID.test(file)) return { id: file, type: "file" };
  const q = url.searchParams.get("id");
  if (q && DRIVE_ID.test(q)) return { id: q, type: /folder/.test(url.pathname) ? "folder" : "file" };
  return null;
}

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();

/** The entries on Google's embedded folder page. */
export function parseFolderPage(html: string): { name: string; entries: Entry[] } {
  const name = decode(/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "") || "Google Drive folder";
  const entries: Entry[] = [];
  for (const part of html.split(/<div class="flip-entry"/).slice(1)) {
    const href = /href="([^"]+)"/.exec(part)?.[1];
    const title = /class="flip-entry-title"[^>]*>([\s\S]*?)<\/div>/.exec(part)?.[1];
    const link = href ? parseDriveLink(decode(href)) : null;
    if (link && title) entries.push({ id: link.id, name: decode(title), folder: link.type === "folder" });
  }
  return { name, entries };
}

export class DriveError extends Error {}

const NOT_SHARED = "Google won't let us open that. in Drive press share, choose \"anyone with the link\", then try again.";

async function page(url: string, fetcher: typeof fetch): Promise<string> {
  let res: Response;
  try {
    res = await fetcher(url, { cache: "no-store", signal: AbortSignal.timeout(12_000), headers: { "accept-language": "en" } });
  } catch {
    throw new DriveError("Google Drive didn't answer. try again in a minute.");
  }
  if (res.status === 404 || res.status === 403 || res.status === 401 || /accounts\.google\.com/.test(res.url)) throw new DriveError(NOT_SHARED);
  if (!res.ok) throw new DriveError("Google Drive is busy right now. try again in a minute.");
  return res.text();
}

export async function listFolder(folderId: string, opts: { fetcher?: typeof fetch; budgetMs?: number; maxFolders?: number } = {}): Promise<DriveListing> {
  if (!DRIVE_ID.test(folderId)) throw new DriveError("that isn't a Google Drive folder link.");
  const fetcher = opts.fetcher ?? fetch;
  const deadline = Date.now() + (opts.budgetMs ?? 40_000);
  const maxFolders = opts.maxFolders ?? 400;
  const read = async (id: string) => parseFolderPage(await page(`https://drive.google.com/embeddedfolderview?id=${id}#list`, fetcher));

  const root = await read(folderId);
  const files: DriveFile[] = [];
  const seen = new Set([folderId]);
  let queue: Array<{ id: string; path: string[] }> = [];
  const take = (entries: Entry[], path: string[]) => {
    for (const e of entries) {
      if (!e.folder) {
        if (/\.pdf$/i.test(e.name)) files.push({ id: e.id, name: e.name, folders: path });
      } else if (!seen.has(e.id) && path.length < 7) {
        seen.add(e.id);
        queue.push({ id: e.id, path: [...path, e.name] });
      }
    }
  };
  take(root.entries, [root.name]);

  let complete = true;
  while (queue.length > 0) {
    if (Date.now() > deadline || seen.size > maxFolders) {
      complete = false;
      break;
    }
    const batch = queue.slice(0, 8);
    queue = queue.slice(8);
    const pages = await Promise.all(batch.map((b) => read(b.id).then((p) => ({ b, p })).catch(() => null)));
    for (const r of pages) {
      if (r) take(r.p.entries, r.b.path);
      else complete = false;
    }
  }
  return { name: root.name, files, complete };
}

/** The name of one shared file. */
export async function fileName(fileId: string, fetcher: typeof fetch = fetch): Promise<string> {
  const html = await page(`https://drive.google.com/file/d/${fileId}/view`, fetcher);
  const title = decode(/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").replace(/ - Google Drive$/, "");
  if (!title || /sign[- ]in/i.test(title)) throw new DriveError(NOT_SHARED);
  return title;
}

export const drivePreview = (id: string) => `https://drive.google.com/file/d/${id}/preview`;
export const driveDownload = (id: string) => `https://drive.google.com/uc?export=download&id=${id}`;
export const driveView = (id: string) => `https://drive.google.com/file/d/${id}/view`;
