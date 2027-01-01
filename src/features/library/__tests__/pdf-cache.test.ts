import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/(viewer)/past-papers/file/[id]/pdf/route";
import { config } from "@/proxy";
import { etagMatches, pdfCacheHeaders, pdfEtag } from "../pdf-cache";

// who the database answers: `visitor` without a session, `reader` with the request's session
const db = vi.hoisted(() => ({ visitor: null as unknown, reader: null as unknown, error: null as unknown, asked: [] as string[] }));
vi.mock("@/lib/supabase/server", () => {
  const client = (who: "visitor" | "reader") => ({
    rpc: async () => {
      db.asked.push(who);
      return { data: db[who], error: db.error };
    },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "https://store.test/a.pdf" } }) }) },
  });
  return { createPublicClient: () => client("visitor"), createClient: async () => client("reader") };
});

const ID = "3f8b1c2a-1111-4222-8333-944455556666";
const row = { provider: "gdrive", drive_id: "1AbcDEFghij_-klmn", storage_path: null, file_name: "0580_s23_qp_42.pdf" };
const upstream = (headers: Record<string, string> = { etag: '"v1"' }) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response("%PDF-1.7 hello", { headers })));
const get = (init: RequestInit & { query?: string; id?: string } = {}) =>
  GET(new Request(`https://x.test/past-papers/file/${init.id ?? ID}/pdf${init.query ?? ""}`, init), { params: Promise.resolve({ id: init.id ?? ID }) });
const cdn = (r: Response) => r.headers.get("vercel-cdn-cache-control");

beforeEach(() => {
  Object.assign(db, { visitor: row, reader: row, error: null, asked: [] });
  upstream();
});

describe("header decisions", () => {
  it("shares only what a visitor may open", () => {
    expect(pdfCacheHeaders({ shared: true, etag: '"a"' })).toEqual({ "Cache-Control": "public, max-age=300", ETag: '"a"', "Vercel-CDN-Cache-Control": "max-age=300", "Vercel-Cache-Tag": "library" });
    expect(pdfCacheHeaders({ shared: false, etag: '"a"' })).toEqual({ "Cache-Control": "private, max-age=300", ETag: '"a"' });
    expect(pdfCacheHeaders({ shared: false, etag: null })).toEqual({ "Cache-Control": "private, max-age=3600" });
  });

  it("makes a new tag when the file or its name changes, and none without a version", () => {
    expect(pdfEtag("v1|10", "id", "a")).toBe(pdfEtag("v1|10", "id", "a"));
    expect(pdfEtag("v2|10", "id", "a")).not.toBe(pdfEtag("v1|10", "id", "a"));
    expect(pdfEtag("v1|10", "id", "b")).not.toBe(pdfEtag("v1|10", "id", "a"));
    expect(pdfEtag(null, "id", "a")).toBeNull();
  });

  it("reads If-None-Match", () => {
    expect(etagMatches('"x", W/"a"', '"a"')).toBe(true);
    expect(etagMatches('"b"', '"a"')).toBe(false);
    expect(etagMatches(null, '"a"')).toBe(false);
    expect(etagMatches('"a"', null)).toBe(false);
  });
});

describe("the PDF route", () => {
  it("lets the CDN keep a public paper, without reading the session", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(cdn(r)).toBe("max-age=300");
    expect(r.headers.get("cache-control")).toBe("public, max-age=300");
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(r.headers.get("content-disposition")).toMatch(/^inline; /);
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(db.asked).toEqual(["visitor"]);
    expect(await r.text()).toBe("%PDF-1.7 hello");
  });

  it("keeps a staff preview of a hidden paper away from the CDN", async () => {
    db.visitor = null;
    const r = await get();
    expect(r.status).toBe(200);
    expect(cdn(r)).toBeNull();
    expect(r.headers.get("vercel-cache-tag")).toBeNull();
    expect(r.headers.get("cache-control")).toBe("private, max-age=300");
    expect(db.asked).toEqual(["visitor", "reader"]);
  });

  it("never lets an error be kept", async () => {
    const cases: Array<[number, () => void, string?]> = [
      [404, () => Object.assign(db, { visitor: null, reader: null })],
      [404, () => {}, "not-an-id"],
      [502, () => (db.error = { message: "down" })],
      [502, () => upstream({ "content-type": "text/html" })],
      [404, () => vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })))],
    ];
    for (const [status, arrange, id] of cases) {
      Object.assign(db, { visitor: row, reader: row, error: null });
      upstream();
      arrange();
      const r = await get({ id });
      expect(r.status).toBe(status);
      expect(r.headers.get("cache-control")).toBe("private, no-store");
      expect(cdn(r)).toBeNull();
      expect(r.headers.get("etag")).toBeNull();
    }
  });

  it("answers 304 to a browser that has this copy, and only while it may see it", async () => {
    const etag = (await get()).headers.get("etag")!;
    const again = await get({ headers: { "if-none-match": etag } });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
    expect((await get({ query: "?download=1", headers: { "if-none-match": etag } })).status).toBe(200);
    upstream({ etag: '"v2"' });
    expect((await get({ headers: { "if-none-match": etag } })).status).toBe(200);
    Object.assign(db, { visitor: null, reader: null });
    expect((await get({ headers: { "if-none-match": etag } })).status).toBe(404);
  });

  it("has one address per file, so a made-up query can't make us fetch it again", async () => {
    const at = `/past-papers/file/${ID}/pdf`;
    const cases: Array<[string, string, string?]> = [
      ["?x=1", at], ["?fbclid=abc", at], ["?download=2", at], ["?download", at], ["?download=1&x=2", `${at}?download=1`], ["?download=1&download=1", `${at}?download=1`],
      ["", at, ID.toUpperCase()], ["?download=1", `${at}?download=1`, ID.replace("3f8b", "3F8b")],
    ];
    for (const [query, to, id] of cases) {
      const r = await get({ query, id });
      expect([r.status, r.headers.get("location")], query).toEqual([308, to]);
      expect(r.headers.get("set-cookie")).toBeNull();
    }
    expect(db.asked).toEqual([]); // nothing was looked up or fetched for those
    expect(fetch).not.toHaveBeenCalled();
    // where it sends people is answered, not sent on again
    for (const query of ["", "?download=1", "?download=%31", "?&"]) expect((await get({ query })).status, query).toBe(200);
  });

  it("keeps the longer browser time when the store says nothing about the version", async () => {
    upstream({});
    const r = await get();
    expect(r.headers.get("etag")).toBeNull();
    expect(r.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(cdn(r)).toBe("max-age=300");
  });

  it("covers files in our own storage, keyed by where they are", async () => {
    db.visitor = { ...row, provider: "supabase", drive_id: null, storage_path: "a.pdf" };
    const a = await get();
    db.visitor = { ...(db.visitor as object), storage_path: "b.pdf" };
    expect((await get()).headers.get("etag")).not.toBe(a.headers.get("etag"));
    expect(cdn(a)).toBe("max-age=300");
  });
});

describe("the proxy", () => {
  const runs = (url: string) => unstable_doesMiddlewareMatch({ config, url });

  it("stays off the past paper PDFs only", () => {
    expect(runs(`/past-papers/file/${ID}/pdf`)).toBe(false);
    expect(runs(`/past-papers/file/${ID}/pdf?download=1`)).toBe(false);
    for (const url of [`/past-papers/file/${ID}`, "/past-papers", `/papers/${ID}/pdf`, "/account/branding/preview", "/"]) expect(runs(url)).toBe(true);
  });
});
