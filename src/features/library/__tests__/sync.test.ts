import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { DriveListing } from "../drive";
import { details, looksWrong, planSync, syncFolder, type KnownFile } from "../sync";

const codes = new Map([["0625", "physics"]]);
const listing = (names: string[], complete = true): DriveListing => ({ name: "papers", complete, files: names.map((n) => ({ id: `id-${n}`, name: `${n}.pdf`, folders: ["papers"] })) });
const known = (n: string, o: Partial<KnownFile> = {}): KnownFile => ({ id: `row-${n}`, drive_id: `id-${n}`, edited: false, file_name: `${n}.pdf`, ...details(`${n}.pdf`, ["papers"], codes), ...o });
const QP = "0625_s23_qp_42", MS = "0625_s23_ms_42";

describe("what a look at a Drive folder changes", () => {
  it("adds a new paper with its details and writes nothing for the ones that are the same", () => {
    const p = planSync(listing([QP, MS]), [known(QP)], codes);
    expect(p.save).toEqual([{ drive_id: `id-${MS}`, file_name: `${MS}.pdf`, kind: "mark_scheme", syllabus_id: "physics", year: 2023, series: "May/Jun", paper_number: "4", variant: "2" }]);
    expect(p).toMatchObject({ added: 1, gone: [], unsure: [] });
  });

  it("follows a rename in Drive, but not over details a person set", () => {
    const old = { file_name: "scan 1.pdf", syllabus_id: null, year: null };
    expect(planSync(listing([QP]), [known(QP, old)], codes)).toMatchObject({ added: 0, save: [{ file_name: `${QP}.pdf`, year: 2023 }] });
    expect(planSync(listing([QP]), [known(QP, { ...old, edited: true })], codes)).toMatchObject({ save: [], unsure: [] });
  });

  it("names the files it can't place, and never counts missing ones from a half-read folder", () => {
    expect(planSync(listing(["scan 1"]), [], codes).unsure).toEqual(["scan 1.pdf"]);
    expect(planSync(listing([QP]), [known(QP), known(MS)], codes).gone).toEqual([`row-${MS}`]);
    expect(planSync(listing([QP], false), [known(QP), known(MS)], codes).gone).toEqual([]);
  });

  it("leaves out a second copy, but not the one we have or one a person edited", () => {
    const twice = [`${QP} (1)`, QP];
    expect(planSync(listing(twice), [], codes)).toMatchObject({ copies: 1, save: [{ file_name: `${QP}.pdf` }] });
    expect(planSync(listing(twice), [known(twice[0]!)], codes)).toMatchObject({ copies: 1, save: [], gone: [] });
    expect(planSync(listing(twice), [known(QP), known(twice[0]!, { edited: true })], codes)).toMatchObject({ copies: 0, save: [], gone: [] });
  });

  it("keeps two files whose names don't say which paper they are", () => {
    const two: DriveListing = { name: "4PH1", complete: true, files: ["1P", "2P"].map((x) => ({ id: x, name: "mark scheme.pdf", folders: ["0625", "June 2023", `Paper ${x[0]}`] })) };
    expect(planSync(two, [], codes)).toMatchObject({ copies: 0, added: 2 });
  });

  it("a code we don't have stays without a subject, whatever its folder is called", () => {
    const bangla = new Map([["4BA0", "bangla"]]);
    expect(details("4ba0-01-que-20240702.pdf", [], bangla).syllabus_id).toBe("bangla");
    expect(planSync({ ...listing([]), files: [{ id: "x", name: "4bn1-01-que-20240702.pdf", folders: ["Edexcel IGCSE", "Bangla"] }] }, [], bangla)).toMatchObject({ save: [{ syllabus_id: null }], unsure: ["4bn1-01-que-20240702.pdf"] });
  });

  it("knows a hiccup from a clean-up", () => {
    expect([looksWrong(0, 0), looksWrong(1, 5), looksWrong(10, 20), looksWrong(20, 100)]).toEqual([false, false, false, false]);
    expect([looksWrong(1, 1), looksWrong(5, 5), looksWrong(40, 100)]).toEqual([true, true, true]);
  });
});

describe("the automatic check", () => {
  const run = async (careful?: { suspectSince: number | null; now: number }) => {
    const deleted: string[] = [];
    const read = { select: () => read, eq: () => read, order: () => read, range: async () => ({ data: [known(QP), known(MS)], error: null }) };
    const db = { from: () => ({ ...read, delete: () => ({ in: async (_: string, ids: string[]) => (deleted.push(...ids), { error: null }) }) }) } as unknown as SupabaseClient;
    const r = await syncFolder(db, { id: "f", drive_id: "d" }, codes, { listing: listing([]), careful });
    return { deleted: deleted.length, removed: r.removed, kept: r.kept };
  };
  const now = 1_800_000_000_000, hour = 3_600_000;

  it("keeps the papers when the whole folder suddenly looks empty, and lets go after a day of that", async () => {
    expect(await run({ suspectSince: null, now })).toEqual({ deleted: 0, removed: 0, kept: 2 });
    expect(await run({ suspectSince: now - 23 * hour, now })).toEqual({ deleted: 0, removed: 0, kept: 2 });
    expect(await run({ suspectSince: now - 25 * hour, now })).toEqual({ deleted: 2, removed: 2, kept: 0 });
  });

  it("removes them at once when a person presses refresh", async () => {
    expect(await run()).toEqual({ deleted: 2, removed: 2, kept: 0 });
  });
});
