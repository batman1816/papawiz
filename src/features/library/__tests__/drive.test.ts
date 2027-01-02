import { describe, expect, it } from "vitest";
import { DriveError, listFolder, parseDriveLink, parseFolderPage, type Pending } from "../drive";
import { planSync, type KnownFile } from "../sync";

const entry = (href: string, name: string) =>
  `<div class="flip-entry" id="entry-x" tabindex="0" role="link"><div class="flip-entry-info"><a href="${href}" target="_blank"><div class="flip-entry-title">${name}</div></a></div></div>`;
const html = (title: string, ...e: string[]) => `<html><head><title>${title}</title></head><body><div class="flip-entries">${e.join("")}</div></body></html>`;
const file = (id: string) => `https://drive.google.com/file/d/${id}/view?usp=drive_web`;
const dir = (id: string) => `https://drive.google.com/drive/folders/${id}`;
const fake = (pages: Record<string, string>) =>
  (async (u: string) => {
    const id = new URL(u).searchParams.get("id")!;
    const body = pages[id];
    return new Response(body ?? "", { status: body ? 200 : 404 });
  }) as unknown as typeof fetch;

describe("google drive links", () => {
  it("reads folder and file links and refuses anything else", () => {
    expect(parseDriveLink("https://drive.google.com/drive/folders/1AbcDEFghij_-klmn?usp=sharing")).toEqual({ id: "1AbcDEFghij_-klmn", type: "folder" });
    expect(parseDriveLink("https://drive.google.com/drive/u/0/folders/1AbcDEFghij")).toEqual({ id: "1AbcDEFghij", type: "folder" });
    expect(parseDriveLink(" https://drive.google.com/file/d/1AbcDEFghij/view ")).toEqual({ id: "1AbcDEFghij", type: "file" });
    expect(parseDriveLink("https://drive.google.com/open?id=1AbcDEFghij")).toEqual({ id: "1AbcDEFghij", type: "file" });
    expect(parseDriveLink("https://evil.example/drive/folders/1AbcDEFghij")).toBeNull();
    expect(parseDriveLink("hello")).toBeNull();
  });

  it("reads names safely", () => {
    const r = parseFolderPage(html("My papers", entry(file("aaaaaaaaaaa1"), "Q &amp; A &#39;23.pdf"), entry("https://evil.example/x", "bad.pdf")));
    expect(r).toEqual({ name: "My papers", entries: [{ id: "aaaaaaaaaaa1", name: "Q & A '23.pdf", folder: false, pdf: true }] });
  });

  it("walks folders, keeps only PDFs and survives a loop", async () => {
    const r = await listFolder("rootroot001", {
      fetcher: fake({
        rootroot001: html("Papers", entry(dir("subsubsub01"), "4MA1"), entry(file("fffffffff01"), "a.pdf"), entry(file("fffffffff02"), "b.docx")),
        subsubsub01: html("4MA1", entry(dir("rootroot001"), "back"), entry(file("fffffffff03"), "c.pdf")),
      }),
    });
    expect(r.complete).toBe(true);
    expect(r.files).toEqual([
      { id: "fffffffff01", name: "a.pdf", folders: ["Papers"] },
      { id: "fffffffff03", name: "c.pdf", folders: ["Papers", "4MA1"] },
    ]);
  });

  it("leaves out folders that are looked at on their own", async () => {
    const asked: string[] = [];
    const pages = fake({
      rootroot001: html("Papers", entry(dir("levellevel1"), "Cambridge IGCSE"), entry(file("fffffffff01"), "a.pdf")),
      levellevel1: html("Cambridge IGCSE", entry(dir("subject0001"), "Physics (0625)"), entry(dir("subject0002"), "new subject")),
      subject0002: html("new subject", entry(file("fffffffff02"), "b.pdf")),
    });
    const fetcher = ((u: string) => (asked.push(new URL(u).searchParams.get("id")!), pages(u))) as typeof fetch;
    const r = await listFolder("rootroot001", { skip: ["subject0001"], fetcher });
    expect(r.files.map((f) => f.id)).toEqual(["fffffffff01", "fffffffff02"]);
    expect(r.complete).toBe(true);
    expect(asked).not.toContain("subject0001");
  });

  it("says when part of it could not be read, and when it is not shared", async () => {
    const r = await listFolder("rootroot001", { fetcher: fake({ rootroot001: html("Papers", entry(dir("missing0001"), "x")) }) });
    expect(r).toMatchObject({ complete: false, rest: [] });
    await expect(listFolder("rootroot009", { fetcher: fake({}) })).rejects.toBeInstanceOf(DriveError);
  });
});

/** Two boards, 20 subjects, 5 years, 3 sessions and some folders in them: 400 folders under the root with 15 files each. */
function bigDrive() {
  const pages: Record<string, string> = {};
  const entries = new Map<string, string[]>([["root0000000", []]]);
  let folders = 0, files = 0;
  const id = (kind: string, n: number) => `${kind}${String(n).padStart(9, "0")}`;
  const folder = (parent: string, name: string) => {
    const f = id("dir", folders++);
    entries.get(parent)!.push(entry(dir(f), name));
    entries.set(f, []);
    return f;
  };
  const levels: Array<[string, string[]]> = [["Edexcel IGCSE", ["4MA1", "4PH1", "4CH1", "4BI1", "4EC1", "4AC1"]], ["Cambridge IGCSE", ["0580", "0625", "0620", "0610", "0455", "0452"]]];
  const leaves: string[] = [];
  for (const [level, subjects] of levels) {
    const l = folder("root0000000", level);
    for (const s of subjects) {
      const c = folder(l, s);
      for (const y of [2020, 2021, 2022, 2023, 2024]) {
        const yf = folder(c, String(y));
        for (const m of ["January", "May June", "Oct-Nov", "February March"]) if (folders < 400) leaves.push(folder(yf, m));
      }
    }
  }
  while (folders < 400) leaves.push(folder(leaves[folders % 50]!, "more"));
  const all = [...entries.keys()].slice(1);
  for (; files < 6000; files++) entries.get(all[files % all.length]!)!.push(entry(file(id("fil", files)), `Paper ${files % 4} QP ${files}.pdf`));
  for (const [k, v] of entries) pages[k] = html(k, ...v);
  return pages;
}

describe("a Drive with 6,000 files in 400 folders", () => {
  const pages = bigDrive();
  const all = (r: { files: { id: string }[] }) => new Set(r.files.map((f) => f.id)).size;
  /** Never more than 8 pages at once, and `trouble` says which answers go wrong. */
  const drive = (trouble: (id: string, nth: number) => number | "sign-in" | null = () => null) => {
    const asked = new Map<string, number>();
    const seen = { most: 0, pages: 0 };
    let open = 0;
    const fetcher = (async (u: string) => {
      const id = new URL(u).searchParams.get("id")!;
      asked.set(id, (asked.get(id) ?? 0) + 1);
      seen.pages++;
      seen.most = Math.max(seen.most, ++open);
      await new Promise((r) => setTimeout(r, 1));
      open--;
      const t = trouble(id, asked.get(id)!);
      if (t === "sign-in") return new Response("<html><title>Sign in - Google Accounts</title></html>", { status: 200 });
      return new Response(t ? "" : pages[id]!, { status: t ?? 200 });
    }) as unknown as typeof fetch;
    return { fetcher, seen };
  };

  it("is read completely, 8 pages at a time", async () => {
    expect(Object.keys(pages)).toHaveLength(401);
    const d = drive();
    const r = await listFolder("root0000000", { fetcher: d.fetcher });
    expect([all(r), r.files.length, r.complete, r.rest]).toEqual([6000, 6000, true, []]);
    expect(d.seen).toEqual({ most: 8, pages: 401 });
  });

  it("tries again when Google is busy or shows another page", async () => {
    const d = drive((id, nth) => (id !== "root0000000" && Number(id.slice(3)) % 7 === 0 && nth < 3 ? (nth === 1 ? 429 : "sign-in") : null));
    const r = await listFolder("root0000000", { fetcher: d.fetcher, pauseMs: 1 });
    expect([all(r), r.complete]).toEqual([6000, true]);
  });

  it("never takes a page that keeps failing for an empty folder", async () => {
    const known = (await listFolder("root0000000", { fetcher: drive().fetcher })).files.map((f): KnownFile => ({ id: f.id, drive_id: f.id, edited: false, file_name: f.name, kind: "question_paper", syllabus_id: null, year: null, series: null, paper_number: null, variant: null }));
    const r = await listFolder("root0000000", { fetcher: drive((id) => (id === "dir000000020" ? "sign-in" : null)).fetcher, pauseMs: 1 });
    expect(r.complete).toBe(false);
    expect(all(r)).toBeLessThan(6000);
    expect(planSync(r, known, new Map()).gone).toEqual([]);
  });

  it("goes on where the last look stopped, and gets everything in the end", async () => {
    const found = new Set<string>();
    let from: Pending[] = [];
    let looks = 0;
    let longest = 0;
    do {
      const r = await listFolder("root0000000", { fetcher: drive().fetcher, maxFolders: 90, from });
      r.files.forEach((f) => found.add(f.id));
      from = r.rest!;
      longest = Math.max(longest, from.length);
      expect(r.complete).toBe(false);
      looks++;
    } while (from.length && looks < 20);
    expect([found.size, looks]).toEqual([6000, 5]);
    expect(longest).toBeLessThan(40); // it is kept between looks
  });

  it("stops in time", async () => {
    const start = Date.now();
    const r = await listFolder("root0000000", { fetcher: drive().fetcher, budgetMs: 30 });
    expect(Date.now() - start).toBeLessThan(1000);
    expect(r.complete).toBe(false);
    expect(r.rest!.length).toBeGreaterThan(0);
  });
});

describe("files in a folder", () => {
  it("knows a PDF without the ending, and names what isn't a PDF", async () => {
    const icon = (type: string, e: string) => e.replace('<div class="flip-entry-info">', `<div class="flip-entry-info"><img src="https://drive-thirdparty.googleusercontent.com/16/type/${type}"/>`);
    const r = await listFolder("rootroot001", {
      fetcher: fake({ rootroot001: html("Papers", icon("application/pdf", entry(file("fffffffff01"), "4MA1 1H June 2023")), icon("application/zip", entry(file("fffffffff02"), "4PH1.zip"))) }),
    });
    expect(r.files.map((f) => f.name)).toEqual(["4MA1 1H June 2023"]);
    expect(r.others).toEqual(["4PH1.zip"]);
  });
});
