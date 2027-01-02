import { beforeEach, describe, expect, it, vi } from "vitest";
import { Drafts } from "../drafts";
import type { Mark } from "../marks";
import { InkStore, type Backend, type PageId, type SaveAnswer, type SavedPage } from "../store";

const dot = (n: number): Mark => ({ t: "pen", c: "#111111", w: 1, p: [n, n] });

const PLACE = "papawiz.ink.me.0625|2018|May/Jun|9|1";

/** The database, as `annotations_save` behaves, and one device that several tabs share. */
class Server {
  rows = new Map<PageId, SavedPage>();
  device = new Map<string, string>();
  saves = 0;
  answer: SaveAnswer | null = null;
  down = false;
  /** Milliseconds until an answer comes. */
  slow = 0;

  tab(): Backend {
    const drafts = new Drafts(PLACE, () => this.storage);
    return {
      load: async () => {
        if (this.down) throw new Error("offline");
        return structuredClone([...this.rows.values()]);
      },
      save: async ({ id, marks, revision }) => {
        this.saves++;
        if (this.slow) await new Promise((done) => setTimeout(done, this.slow));
        if (this.down) throw new Error("offline");
        if (this.answer) return this.answer;
        const now = this.rows.get(id);
        if ((now?.revision ?? 0) !== revision) return { ok: false, why: "newer", marks: structuredClone(now?.marks ?? []), revision: now?.revision ?? 0 };
        this.rows.set(id, { id, marks: structuredClone(marks), revision: revision + 1 });
        return { ok: true, revision: revision + 1 };
      },
      readDrafts: () => drafts.read(),
      writeDrafts: (pages) => drafts.write(pages),
    };
  }
  private get storage() {
    const { device } = this;
    return { get length() { return device.size; }, key: (i: number) => [...device.keys()][i] ?? null, getItem: (k: string) => device.get(k) ?? null, setItem: (k: string, v: string) => void device.set(k, v), removeItem: (k: string) => void device.delete(k) };
  }
  /** What waits on the device, whichever tab wrote it. */
  get drafts(): SavedPage[] {
    return [...this.device.values()].flatMap((text) => JSON.parse(text) as SavedPage[]);
  }
}

let server: Server;
const tab = async () => {
  const store = new InkStore(server.tab());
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

  it("made in a tab without internet survive another tab that saves", async () => {
    const [a, b] = [await tab(), await tab()];
    server.down = true;
    a.change("qp:1", [dot(1)]);
    await settle();
    a.close();
    server.down = false;
    b.change("qp:1", [dot(2)]);
    await settle();
    expect(onServer()).toEqual([dot(2)]);
    expect((await tab()).marks("qp:1")).toEqual([dot(2), dot(1)]);
    await settle();
    expect(onServer()).toEqual([dot(2), dot(1)]);
    expect(server.drafts).toEqual([]);
  });

  it("made in two tabs without internet are both there next time", async () => {
    const [a, b] = [await tab(), await tab()];
    server.down = true;
    a.change("qp:1", [dot(1)]);
    b.change("qp:1", [dot(2)]);
    await settle();
    a.close();
    b.close();
    await settle();
    server.down = false;
    expect((await tab()).marks("qp:1")).toEqual([dot(1), dot(2)]);
  });

  it("are on the device within a second, also when the internet is gone or hangs", async () => {
    const ink = await tab();
    server.down = true;
    ink.change("qp:1", [dot(1)]);
    await vi.advanceTimersByTimeAsync(40_000); // the next try is a minute away
    ink.change("qp:1", [dot(1), dot(2)]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(server.drafts).toMatchObject([{ marks: [dot(1), dot(2)] }]);

    server.down = false;
    server.slow = 120_000;
    const other = await tab();
    for (let i = 3; i < 13; i++) { // someone who writes without a pause
      other.change("qp:2", [...other.marks("qp:2"), dot(i)]);
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(server.drafts.find((d) => d.id === "qp:2")!.marks.length).toBeGreaterThan(5);
  });

  it("that were made during a save reach the server when the paper is closed", async () => {
    const ink = await tab();
    server.slow = 1500;
    ink.change("qp:1", [dot(1)]);
    await vi.advanceTimersByTimeAsync(1000);
    ink.change("qp:1", [dot(1), dot(2)]);
    ink.close();
    await vi.advanceTimersByTimeAsync(5000);
    expect(onServer()).toEqual([dot(1), dot(2)]);
    expect(server.drafts).toEqual([]);
  });

  it("don't come back from a draft the server already has", async () => {
    server.rows.set("qp:1", { id: "qp:1", marks: [dot(1)], revision: 2 });
    server.device.set(PLACE, JSON.stringify([{ id: "qp:1", marks: [dot(1)], revision: 1 }])); // written by the version before, without a tab
    expect((await tab()).marks("qp:1")).toEqual([dot(1)]);
    expect(server.device.size).toBe(0);
    server.rows.set("qp:1", { id: "qp:1", marks: [], revision: 3 }); // rubbed out on another device
    expect((await tab()).marks("qp:1")).toEqual([]);
  });

  it("include what is still being typed when the page goes", async () => {
    const ink = await tab();
    ink.leaving.add(() => ink.change("qp:1", [dot(7)]));
    server.down = true;
    ink.leave();
    expect(server.drafts).toMatchObject([{ id: "qp:1", marks: [dot(7)] }]);
  });
});
