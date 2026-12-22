import { describe, expect, it } from "vitest";
import { friendlyUploadError, pagePath, uploadPage, uploadPages, type UploadStorage } from "../upload";

function fakeStorage(rules: { failFirst?: Set<string>; existing?: Set<string>; alwaysFail?: Set<string> } = {}) {
  const files = new Map<string, Blob>();
  const attempts = new Map<string, number>();
  const storage: UploadStorage = {
    async upload(path, body) {
      attempts.set(path, (attempts.get(path) ?? 0) + 1);
      if (rules.alwaysFail?.has(path)) return { error: { message: "Failed to fetch" } };
      if (rules.failFirst?.has(path) && attempts.get(path) === 1) return { error: { message: "network timeout" } };
      if (files.has(path) || rules.existing?.has(path)) return { error: { message: "The resource already exists", statusCode: "409" } };
      files.set(path, body);
      return { error: null };
    },
    async remove(paths) {
      for (const p of paths) {
        files.delete(p);
        rules.existing?.delete(p);
      }
      return { error: null };
    },
  };
  return { storage, files, attempts };
}

const blob = (n: number) => new Blob([String(n)], { type: "image/jpeg" });

describe("uploading pages", () => {
  it("uses <user>/<check>/<page>.jpg", () => {
    expect(pagePath("u", "s", 3)).toBe("u/s/3.jpg");
  });

  it("uploads every page and numbers them from 1", async () => {
    const { storage, files } = fakeStorage();
    const done: number[] = [];
    const res = await uploadPages(storage, "u", "s", [blob(1), blob(2), blob(3)], [0, 1, 2], (r) => done.push(r.index), { retryDelayMs: 0 });
    expect(res.every((r) => r.error === null)).toBe(true);
    expect([...files.keys()].sort()).toEqual(["u/s/1.jpg", "u/s/2.jpg", "u/s/3.jpg"]);
    expect(done.sort()).toEqual([0, 1, 2]);
  });

  it("retries a dropped connection once, and replaces a page that is already there", async () => {
    const a = fakeStorage({ failFirst: new Set(["u/s/1.jpg"]) });
    expect(await uploadPage(a.storage, "u/s/1.jpg", blob(1), { retryDelayMs: 0 })).toBeNull();
    expect(a.attempts.get("u/s/1.jpg")).toBe(2);
    const b = fakeStorage({ existing: new Set(["u/s/2.jpg"]) });
    expect(await uploadPage(b.storage, "u/s/2.jpg", blob(2), { retryDelayMs: 0 })).toBeNull();
    expect(b.files.has("u/s/2.jpg")).toBe(true);
  });

  it("reports a failing page clearly and still uploads the others, so a retry can do just that one", async () => {
    const { storage, files } = fakeStorage({ alwaysFail: new Set(["u/s/2.jpg"]) });
    const res = await uploadPages(storage, "u", "s", [blob(1), blob(2), blob(3)], [0, 1, 2], () => undefined, { retryDelayMs: 0 });
    expect(res.map((r) => r.error === null)).toEqual([true, false, true]);
    expect(res[1]!.error).toMatch(/connection dropped/);
    expect(files.size).toBe(2);
    const again = fakeStorage();
    const retried = await uploadPages(again.storage, "u", "s", [blob(1), blob(2), blob(3)], [1], () => undefined, { retryDelayMs: 0 });
    expect(retried).toEqual([{ index: 1, error: null }]);
    expect([...again.files.keys()]).toEqual(["u/s/2.jpg"]);
  });

  it("explains errors in plain words", () => {
    expect(friendlyUploadError("new row violates row-level security policy")).toMatch(/sign in again/);
    expect(friendlyUploadError("The object exceeded the maximum allowed size")).toMatch(/too big/);
    expect(friendlyUploadError("weird")).toMatch(/retry/);
  });
});
