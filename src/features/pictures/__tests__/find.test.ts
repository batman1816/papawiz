import { describe, expect, it } from "vitest";
import { PICTURE_PATH, pictureHref } from "../address";
import { findPicture, type Place } from "../find";

const PATH = "qa/598ac0ad-2e1e-4e1b-a8d1-11d5cbb9fb5d.pdf";
const OLD = "https://old.example/x.pdf";
const A = "1jdzgl115U25NcAAAAAAAAAAAA", B = "1jdzgl115U25NcBBBBBBBBBBBB";
const pdf = (text: string) => Buffer.from(`%PDF-${text}`);
const one = pdf("picture one"), two = pdf("picture two!");
const pack = Buffer.concat([Buffer.from("zip header"), one, Buffer.from("between"), two]);
const place = (bytes: Buffer, drive_ids = [A]): Place => ({ drive_ids, start: pack.indexOf(bytes), size: bytes.byteLength });

type Answer = (range: string | null) => Response | Promise<Response>;
const ranged: Answer = (range) => {
  const [, a, b] = /bytes=(\d+)-(\d+)/.exec(range!)!.map(Number) as [number, number, number];
  return new Response(pack.subarray(a, b + 1), { status: 206, headers: { "content-range": `bytes ${a}-${b}/${pack.byteLength}` } });
};
function net(drive: Partial<Record<string, Answer>>, old?: Answer) {
  const calls: string[] = [];
  const fetcher = (async (url: string, init?: RequestInit) => {
    const id = new URL(url).searchParams.get("id");
    calls.push(id ?? "old");
    const answer = id ? drive[id] : old;
    if (!answer) throw new Error("no answer");
    return answer(new Headers(init?.headers).get("range"));
  }) as typeof fetch;
  return { calls, fetcher };
}
const text = (b: Uint8Array | null) => b && Buffer.from(b).toString();

describe("a picture's address", () => {
  it("is its old path on our own domain", () => {
    expect(pictureHref(PATH)).toBe(`/pic/${PATH}`);
    expect(PICTURE_PATH.exec("qa/598ac0ad-2e1e-4e1b-a8d1-11d5cbb9fb5d/ms.pdf")?.[1]).toBe("598ac0ad-2e1e-4e1b-a8d1-11d5cbb9fb5d");
    for (const bad of ["qa/../x.pdf", "qa/598ac0ad.pdf", `${PATH}.exe`, `x/${PATH}`, "qa/598ac0ad-2e1e-4e1b-a8d1-11d5cbb9fb5d/other.pdf", ""]) expect(PICTURE_PATH.test(bad)).toBe(false);
  });
});

describe("finding the bytes", () => {
  it("takes exactly its own bytes out of the pack", async () => {
    const n = net({ [A]: ranged });
    expect(text(await findPicture(PATH, place(one), { old: OLD, fetcher: n.fetcher }))).toBe("%PDF-picture one");
    expect(text(await findPicture(PATH, place(two), { old: OLD, fetcher: n.fetcher }))).toBe("%PDF-picture two!");
    expect(n.calls).toEqual([A, A]);
  });

  it("asks the next Drive, then again, then the old storage", async () => {
    const n = net({ [A]: () => new Response("busy", { status: 429 }), [B]: ranged });
    expect(text(await findPicture(PATH, place(one, [A, B]), { old: OLD, fetcher: n.fetcher }))).toBe("%PDF-picture one");
    expect(n.calls).toEqual([A, B]);
    const down = net({}, () => new Response(one));
    expect(text(await findPicture(PATH, place(one, [A, B]), { old: OLD, fetcher: down.fetcher }))).toBe("%PDF-picture one");
    expect(down.calls).toEqual([A, B, A, B, "old"]);
  });

  it("never takes anything else for a picture", async () => {
    const answers: Answer[] = [
      () => new Response("<html>too many people opened this file</html>", { status: 200, headers: { "content-type": "text/html" } }),
      () => new Response(pack, { status: 200 }), // the whole pack
      () => new Response(one.subarray(0, 6), { status: 206, headers: { "content-range": `bytes ${pack.indexOf(one)}-${pack.indexOf(one) + one.byteLength - 1}/${pack.byteLength}` } }), // cut off
      () => new Response(one, { status: 206, headers: { "content-range": "bytes 0-15/99" } }), // other bytes than asked
    ];
    for (const a of answers) expect(await findPicture(PATH, place(one), { old: OLD, fetcher: net({ [A]: a }).fetcher })).toBeNull();
    // right place, wrong bytes: not a PDF
    expect(await findPicture(PATH, { drive_ids: [A], start: 0, size: 10 }, { old: OLD, fetcher: net({ [A]: ranged }).fetcher })).toBeNull();
  });

  it("uses the old storage for what isn't packed yet, and says so when nothing is there", async () => {
    const n = net({}, () => new Response(two));
    expect(text(await findPicture(PATH, null, { old: OLD, fetcher: n.fetcher }))).toBe("%PDF-picture two!");
    expect(n.calls).toEqual(["old"]);
    expect(await findPicture(PATH, null, { old: OLD, fetcher: net({}, () => new Response("gone", { status: 404 })).fetcher })).toBeNull();
    expect(await findPicture(PATH, { drive_ids: ["../../etc"], start: 0, size: 5 }, { old: OLD, fetcher: net({}).fetcher })).toBeNull();
  });
});
