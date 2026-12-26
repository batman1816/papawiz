import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Mark } from "../marks";
import { InkStore, type Backend, type PageId, type SaveAnswer, type SavedPage } from "../store";

const dot = (n: number): Mark => ({ t: "pen", c: "#111111", w: 1, p: [n, n] });

/** The database, as `annotations_save` behaves. */
class Server implements Backend {
  rows = new Map<PageId, SavedPage>();
  drafts: SavedPage[] = [];
  saves = 0;
  answer: SaveAnswer | null = null;
  down = false;
  async load() {
    if (this.down) throw new Error("offline");
    return structuredClone([...this.rows.values()]);
  }
  async save({ id, marks, revision }: SavedPage): Promise<SaveAnswer> {
    this.saves++;
    if (this.down) throw new Error("offline");
    if (this.answer) return this.answer;
    const now = this.rows.get(id);
    if ((now?.revision ?? 0) !== revision) return { ok: false, why: "newer", marks: structuredClone(now?.marks ?? []), revision: now?.revision ?? 0 };
    this.rows.set(id, { id, marks: structuredClone(marks), revision: revision + 1 });
    return { ok: true, revision: revision + 1 };
  }
  readDrafts = () => structuredClone(this.drafts);
  writeDrafts = (pages: SavedPage[]) => void (this.drafts = structuredClone(pages));
}

let server: Server;
const tab = async () => {
  const store = new InkStore(server);
  await store.open();
  return store;
};
const settle = () => vi.advanceTimersByTimeAsync(3000);
const onServer = (id: PageId = "qp:1") => server.rows.get(id)?.marks;
beforeEach(() => {
  vi.useFakeTimers();
  server = new Server();
});

describe("drawings", () => {
  it("save themselves, several strokes in one go", async () => {
    const ink = await tab();
    expect(ink.state.status).toBe("idle");
    for (let i = 1; i <= 5; i++) ink.change("qp:1", [...ink.marks("qp:1"), dot(i)]);
    expect(ink.state.status).toBe("saving");
    await settle();
    expect(onServer()).toHaveLength(5);
    expect(server.saves).toBe(1);
    expect(ink.state.status).toBe("saved");
    expect((await tab()).marks("qp:1")).toEqual([1, 2, 3, 4, 5].map(dot));
  });

  it("go back and forward, a cleared page too", async () => {
    const ink = await tab();
    ink.change("qp:1", [dot(1)]);
    ink.change("ms:3", [dot(2)]);
    ink.change("qp:1", []);
    expect(ink.drawnPages("qp")).toEqual([]);
    expect(ink.undo()).toBe("qp:1");
    expect(ink.marks("qp:1")).toEqual([dot(1)]);
    expect(ink.undo()).toBe("ms:3");
    expect(ink.redo()).toBe("ms:3");
    expect(ink.drawnPages("ms")).toEqual([3]);
    expect(ink.state).toMatchObject({ canUndo: true, canRedo: true });
    ink.change("qp:2", [dot(9)]);
    expect(ink.state.canRedo).toBe(false);
    await settle();
    expect(onServer()).toEqual([dot(1)]);
  });

  it("from two tabs are both kept, and undo only takes back its own", async () => {
    const [a, b] = [await tab(), await tab()];
    a.change("qp:1", [dot(1)]);
    await settle();
    b.change("qp:1", [dot(2)]);
    await settle();
    expect(onServer()).toEqual([dot(1), dot(2)]);
    expect(b.marks("qp:1")).toEqual([dot(1), dot(2)]);
    b.undo();
    await settle();
    expect(onServer()).toEqual([dot(1)]);
  });

  it("wait on the device while there is no internet", async () => {
    const ink = await tab();
    server.down = true;
    ink.change("qp:1", [dot(1)]);
    await settle();
    expect(ink.state.status).toBe("waiting");
    expect(server.drafts).toEqual([{ id: "qp:1", marks: [dot(1)], revision: 0 }]);
    server.down = false;
    ink.retry();
    await settle();
    expect(onServer()).toEqual([dot(1)]);
    expect(server.drafts).toEqual([]);
    expect(ink.state.status).toBe("saved");
  });

  it("come back from the device when the page was closed too early", async () => {
    const first = await tab();
    first.change("qp:1", [dot(1), dot(2)]);
    await settle();
    server.down = true;
    first.change("qp:1", [dot(2), dot(3)]);
    first.close();
    await settle();
    server.down = false;
    const next = await tab();
    expect(next.marks("qp:1")).toEqual([dot(2), dot(3)]);
    await settle();
    expect(onServer()).toEqual([dot(2), dot(3)]);
    expect(server.drafts).toEqual([]);
  });

  it("can start before the old ones have come in", async () => {
    server.rows.set("qp:1", { id: "qp:1", marks: [dot(1)], revision: 4 });
    server.down = true;
    const ink = await tab();
    ink.change("qp:1", [dot(2)]);
    ink.keepDrafts();
    server.down = false;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ink.marks("qp:1")).toEqual([dot(1), dot(2)]);
    expect(onServer()).toEqual([dot(1), dot(2)]);
  });

  it("say why when they are refused, and don't keep asking", async () => {
    const ink = await tab();
    server.answer = { ok: false, why: "refused", message: "this page is full." };
    ink.change("qp:1", [dot(1)]);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(server.saves).toBe(1);
    expect(ink.state).toMatchObject({ status: "stuck", problem: { message: "this page is full." } });
    expect(server.drafts).toHaveLength(1);
    server.answer = null;
    ink.change("qp:1", []);
    await settle();
    expect(ink.state).toMatchObject({ problem: null, status: "saved" });
  });
});
