import { describe, expect, it } from "vitest";
import { DriveError, listFolder, parseDriveLink, parseFolderPage } from "../drive";

const entry = (href: string, name: string) =>
  `<div class="flip-entry" id="entry-x" tabindex="0" role="link"><div class="flip-entry-info"><a href="${href}" target="_blank"><div class="flip-entry-title">${name}</div></a></div></div>`;
const html = (title: string, ...e: string[]) => `<html><head><title>${title}</title></head><body>${e.join("")}</body></html>`;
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
    expect(r).toEqual({ name: "My papers", entries: [{ id: "aaaaaaaaaaa1", name: "Q & A '23.pdf", folder: false }] });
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

  it("says when part of it could not be read, and when it is not shared", async () => {
    const r = await listFolder("rootroot001", { fetcher: fake({ rootroot001: html("Papers", entry(dir("missing0001"), "x")) }) });
    expect(r.complete).toBe(false);
    await expect(listFolder("rootroot009", { fetcher: fake({}) })).rejects.toBeInstanceOf(DriveError);
  });
});
