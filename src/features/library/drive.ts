/**
 * Reading a Google Drive folder that is shared as "anyone with the link".
 * Uses Google's own simple folder page, so no key or Google project is needed. Only Drive ids ever go into a web address.
 */
export type DriveFile = { id: string; name: string; folders: string[] };
/** A folder that still has to be read, and the names above it. */
export type Pending = { id: string; path: string[] };
export type DriveListing = {
  name: string;
  files: DriveFile[];
  /** Every folder was read in this one look. */
  complete: boolean;
  /** Names of files that can't be shown because they aren't PDFs (zip, Word). */
  others?: string[];
  /** The folders there was no time for: give them to the next look as `from`. */
  rest?: Pending[];
};
type Entry = { id: string; name: string; folder: boolean; pdf: boolean };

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

/**
 * The entries on Google's embedded folder page. It has no pages to turn: a folder of 5,000 files came back whole (tried on
 * 26 Dec 2026, it takes Google about 6 seconds).
 */
export function parseFolderPage(html: string): { name: string; entries: Entry[] } {
  const name = decode(/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "") || "Google Drive folder";
  const entries: Entry[] = [];
  for (const part of html.split(/<div class="flip-entry"/).slice(1)) {
    const href = /href="([^"]+)"/.exec(part)?.[1];
    const title = /class="flip-entry-title"[^>]*>([\s\S]*?)<\/div>/.exec(part)?.[1];
    const link = href ? parseDriveLink(decode(href)) : null;
    if (!link || !title) continue;
    const name = decode(title);
    // the icon knows the type of a file that lost its ".pdf" when it was renamed
    entries.push({ id: link.id, name, folder: link.type === "folder", pdf: /\.pdf$/i.test(name) || /\/type\/application\/pdf"/.test(part) });
  }
  return { name, entries };
}

export class DriveError extends Error {}
/** Worth another try. */
class BusyError extends DriveError {}

const NOT_SHARED = "Google won't let us open that. in Drive press share, choose \"anyone with the link\", then try again.";

async function page(url: string, fetcher: typeof fetch, timeoutMs = 12_000): Promise<string> {
  let res: Response;
  try {
    res = await fetcher(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs), headers: { "accept-language": "en" } });
  } catch {
    throw new BusyError("Google Drive didn't answer. try again in a minute.");
  }
  if (res.status === 404 || res.status === 403 || res.status === 401 || /accounts\.google\.com/.test(res.url)) throw new DriveError(NOT_SHARED);
  if (!res.ok) throw new BusyError("Google Drive is busy right now. try again in a minute.");
  return res.text();
}

const AT_ONCE = 8;
const MAX_DEPTH = 15;

/**
 * Reads a folder and everything below it, 8 pages at a time. What doesn't fit in the time comes back as `rest`.
 * A page that fails is tried three times; if it still fails the listing is not complete.
 * `skip`: folders inside it that are looked at on their own (a big collection has one entry per subject).
 */
export async function listFolder(
  folderId: string,
  opts: { fetcher?: typeof fetch; budgetMs?: number; maxFolders?: number; from?: readonly Pending[]; pauseMs?: number; skip?: Iterable<string> } = {},
): Promise<DriveListing> {
  if (!DRIVE_ID.test(folderId)) throw new DriveError("that isn't a Google Drive folder link.");
  const fetcher = opts.fetcher ?? fetch;
  const deadline = Date.now() + (opts.budgetMs ?? 40_000);
  const maxFolders = opts.maxFolders ?? 5000;
  const read = async (id: string) => {
    for (let tries = 1; ; tries++) {
      try {
        const html = await page(`https://drive.google.com/embeddedfolderview?id=${id}#list`, fetcher, Math.max(1000, Math.min(25_000, deadline + 8000 - Date.now())));
        // an empty folder still has the frame of a folder page; a sign-in or "unusual traffic" page must not look like one
        if (!/class="flip-/.test(html)) throw new BusyError("Google Drive didn't show that folder. try again in a minute.");
        return parseFolderPage(html);
      } catch (e) {
        if (!(e instanceof BusyError) || tries === 3 || Date.now() > deadline) throw e;
        await new Promise((r) => setTimeout(r, (opts.pauseMs ?? 1000) * 3 ** (tries - 1)));
      }
    }
  };

  const root = await read(folderId);
  const files: DriveFile[] = [];
  const others: string[] = [];
  // The newest is read first, so one branch is finished before the next one starts. That keeps `rest` short.
  const queue: Pending[] = [...(opts.from ?? [])];
  const seen = new Set([folderId, ...(opts.skip ?? []), ...queue.map((q) => q.id)]);
  let missed = false;
  const take = (entries: Entry[], path: string[]) => {
    for (const e of entries) {
      if (e.folder) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        if (path.length < MAX_DEPTH) queue.push({ id: e.id, path: [...path, e.name] });
        else missed = true;
      } else if (e.pdf) files.push({ id: e.id, name: e.name, folders: path });
      else others.push(e.name);
    }
  };
  if (!queue.length) take(root.entries, [root.name]);

  let running = 0;
  let started = 0;
  await new Promise<void>((done) => {
    const next = () => {
      while (running < AT_ONCE && queue.length > 0 && started < maxFolders && Date.now() < deadline) {
        const b = queue.pop()!;
        running++;
        started++;
        read(b.id)
          .then((p) => take(p.entries, b.path))
          .catch(() => {
            missed = true;
          })
          .finally(() => {
            running--;
            next();
          });
      }
      if (running === 0) done();
    };
    next();
  });
  return { name: root.name, files, complete: !missed && queue.length === 0 && !opts.from?.length, others, rest: queue };
}

/** The name of one shared file. */
export async function fileName(fileId: string, fetcher: typeof fetch = fetch): Promise<string> {
  const html = await page(`https://drive.google.com/file/d/${fileId}/view`, fetcher);
  const title = decode(/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").replace(/ - Google Drive$/, "");
  if (!title || /sign[- ]in/i.test(title)) throw new DriveError(NOT_SHARED);
  return title;
}
