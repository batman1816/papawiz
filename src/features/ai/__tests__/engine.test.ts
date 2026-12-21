import { describe, expect, it, vi } from "vitest";
import { generateSolutions, solutionsStatus, summarise, type EngineDeps } from "../engine";
import { StoreError, type PaperItem, type PaperStatus, type SolutionsStore } from "../store";
import { parseSourceQuestion, type SolutionContent } from "@/services/ai/solution";
import { AiError, type AiProvider, type AiRequest } from "@/services/ai/types";

const GOOD = JSON.stringify({ steps: [{ part: null, text: "12.5 × 8 = 100" }], final: [{ part: null, text: "100 cm²" }] });
const WRONG = JSON.stringify({ steps: [{ part: null, text: "12.5 × 8 = 96" }], final: [{ part: null, text: "96" }] });

type Req = { id: string; question: string; ok: boolean | null; error: string | null; model: string | null; tokens: [number, number]; credit: number };

/** An in-memory stand-in for the database, with the same rules: credit cap, refunds, give-up after two bad outputs. */
class FakeStore implements SolutionsStore {
  solutions = new Map<string, SolutionContent>();
  requests: Req[] = [];
  figure = new Set<string>();
  premium = true;
  limit: number | null = 100;
  failSave = false;
  activeModelName: string | null = "gem-1";
  beginCalls = 0;
  sourceCalls: string[] = [];
  /** Questions that "somebody else" caches the moment we look. */
  cachedBehindOurBack = new Set<string>();

  constructor(public questions: string[]) {}

  private failedBy(q: string, prefix: string) {
    return this.requests.filter((r) => r.question === q && r.ok === false && r.error?.startsWith(prefix)).length;
  }
  private used() {
    return this.requests.reduce((n, r) => n + r.credit, 0);
  }
  async paperStatus(paperId: string): Promise<PaperStatus> {
    if (!this.premium) throw new StoreError("this is a premium feature", "42501");
    if (paperId !== "paper-1") throw new StoreError("paper not found", "P0002");
    const items: PaperItem[] = this.questions.map((q, i) => {
      const has = this.solutions.has(q);
      return {
        questionId: q,
        position: i + 1,
        hasSolution: has,
        hasFigure: !has && this.figure.has(q),
        gaveUp: !has && (this.failedBy(q, "unsolvable:") > 0 || this.failedBy(q, "bad_output:") >= 2),
      };
    });
    return { items, creditsLeft: this.limit === null ? null : Math.max(this.limit - this.used(), 0) };
  }
  async activeModel() {
    return this.activeModelName;
  }
  async sourceQuestion(id: string) {
    this.sourceCalls.push(id);
    return parseSourceQuestion({
      question_id: id,
      number: "1",
      stem: "A rectangle is 12.5 cm by 8 cm. Find the area.",
      parts: [],
      mark_scheme: [{ part_id: null, marks: 2, text: "A1: 100" }],
      has_figure: this.figure.has(id),
    });
  }
  async isCached(id: string) {
    if (this.cachedBehindOurBack.has(id)) {
      this.solutions.set(id, { v: 1, steps: [{ part: null, text: "x" }], final: [{ part: null, text: "x" }] });
    }
    return this.solutions.has(id);
  }
  async beginRequest(id: string) {
    this.beginCalls++;
    if (!this.premium) throw new StoreError("this is a premium feature", "42501");
    if (this.limit !== null && this.used() + 1 > this.limit) throw new StoreError("you have used all your AI credits", "53400");
    const r: Req = { id: `r${this.requests.length + 1}`, question: id, ok: null, error: null, model: null, tokens: [0, 0], credit: 1 };
    this.requests.push(r);
    return { requestId: r.id, creditsLeft: this.limit === null ? null : this.limit - this.used() };
  }
  async finishRequest(a: Parameters<SolutionsStore["finishRequest"]>[0]) {
    const r = this.requests.find((x) => x.id === a.requestId)!;
    r.ok = a.ok;
    r.error = a.error;
    r.model = a.model;
    r.tokens = [a.inputTokens, a.outputTokens];
    if (!a.ok) r.credit = 0;
  }
  async saveSolution(id: string, version: string, content: SolutionContent, requestId: string) {
    if (this.failSave) throw new StoreError("boom", "XX000");
    expect(version).toBe("sol-1");
    expect(this.requests.find((r) => r.id === requestId)?.question).toBe(id);
    this.solutions.set(id, content);
  }
}

type FakeProvider = AiProvider & { calls: AiRequest[]; maxParallel: number };
function provider(reply: (req: AiRequest, n: number) => string | Error, delayMs = 0): FakeProvider {
  let active = 0;
  const p: FakeProvider = {
    name: "fake",
    model: "gem-1",
    calls: [],
    maxParallel: 0,
    listModels: async () => [],
    complete: async (req) => {
      const n = p.calls.push(req);
      active++;
      p.maxParallel = Math.max(p.maxParallel, active);
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      active--;
      const out = reply(req, n);
      if (out instanceof Error) throw out;
      return { text: out, inputTokens: 100, outputTokens: 40, model: "gem-1-001" };
    },
  };
  return p;
}

function deps(store: FakeStore, p: AiProvider | null, extra: Partial<EngineDeps> = {}): EngineDeps {
  return { store, getProvider: () => p, isConfigured: () => p !== null, ...extra };
}
const qs = (n: number) => Array.from({ length: n }, (_v, i) => `q${i + 1}`);

describe("solutionsStatus", () => {
  it("counts have / figure / failed / remaining without calling the AI", async () => {
    const store = new FakeStore(qs(5));
    store.solutions.set("q1", { v: 1, steps: [], final: [] });
    store.figure.add("q2");
    store.requests.push({ id: "old", question: "q3", ok: false, error: "unsolvable: needs a graph", model: null, tokens: [0, 0], credit: 0 });
    const p = provider(() => GOOD);
    const r = await solutionsStatus(deps(store, p), "paper-1");
    expect(r).toMatchObject({ state: "working", total: 5, have: 1, skippedFigure: 1, failed: 1, remaining: 2, creditsLeft: 100 });
    expect(p.calls).toHaveLength(0);
    expect(store.beginCalls).toBe(0);
  });

  it("is done when nothing is left, even without a key", async () => {
    const store = new FakeStore(qs(2));
    store.solutions.set("q1", { v: 1, steps: [], final: [] });
    store.figure.add("q2");
    const r = await solutionsStatus(deps(store, null), "paper-1");
    expect(r).toMatchObject({ state: "done", total: 2, have: 1, skippedFigure: 1, remaining: 0 });
    expect(r.message).toMatch(/skipped/);
  });

  it("maps database refusals", async () => {
    const store = new FakeStore(qs(1));
    store.premium = false;
    expect(await solutionsStatus(deps(store, null), "paper-1")).toMatchObject({ state: "not_premium", total: 0 });
    store.premium = true;
    expect(await solutionsStatus(deps(store, null), "paper-1")).toMatchObject({ state: "not_configured", remaining: 1 });
    store.limit = 0;
    expect(await solutionsStatus(deps(store, provider(() => GOOD)), "paper-1")).toMatchObject({ state: "out_of_credits", creditsLeft: 0 });
    expect(await solutionsStatus(deps(store, null), "somebody-elses")).toMatchObject({ state: "error", message: expect.stringContaining("couldn't find") });
  });
});

describe("generateSolutions", () => {
  it("writes solutions, closes every request as succeeded and reports done", async () => {
    const store = new FakeStore(qs(3));
    const p = provider(() => GOOD);
    const r = await generateSolutions(deps(store, p), "paper-1");
    expect(r).toMatchObject({ state: "done", total: 3, have: 3, remaining: 0 });
    expect([...store.solutions.keys()].sort()).toEqual(["q1", "q2", "q3"]);
    expect(store.requests.every((x) => x.ok === true && x.credit === 1 && x.model === "gem-1-001" && x.tokens[0] === 100)).toBe(true);
    expect(r.creditsLeft).toBe(97);
  });

  it("does at most 6 questions per call, 2 at a time, and says working", async () => {
    const store = new FakeStore(qs(10));
    const p = provider(() => GOOD, 5);
    const r = await generateSolutions(deps(store, p), "paper-1");
    expect(store.solutions.size).toBe(6);
    expect(p.maxParallel).toBe(2);
    expect(r).toMatchObject({ state: "working", have: 6, remaining: 4 });
    const r2 = await generateSolutions(deps(store, p), "paper-1");
    expect(r2).toMatchObject({ state: "done", have: 10 });
  });

  it("skips questions that already have a solution, including ones cached while we ran", async () => {
    const store = new FakeStore(qs(3));
    store.solutions.set("q1", { v: 1, steps: [], final: [] });
    store.cachedBehindOurBack.add("q2");
    const p = provider(() => GOOD);
    await generateSolutions(deps(store, p), "paper-1");
    expect(store.requests.map((r) => r.question)).toEqual(["q3"]); // q2 was found cached before any credit was used
    expect(p.calls).toHaveLength(1);
  });

  it("never sends a figure question to the model and counts it", async () => {
    const store = new FakeStore(qs(3));
    store.figure.add("q2");
    const p = provider(() => GOOD);
    const r = await generateSolutions(deps(store, p), "paper-1");
    expect(p.calls).toHaveLength(2);
    expect(store.sourceCalls).not.toContain("q2");
    expect(r).toMatchObject({ state: "done", have: 2, skippedFigure: 1, remaining: 0 });
  });

  it("refunds a failed question, does not cache it, and gives up after a second failure", async () => {
    const store = new FakeStore(qs(2));
    const p = provider((req) => (req.user.includes("12.5") ? WRONG : GOOD));
    const first = await generateSolutions(deps(store, p), "paper-1");
    expect(store.solutions.size).toBe(0);
    expect(store.requests).toHaveLength(2);
    expect(store.requests.every((x) => x.ok === false && x.credit === 0 && x.error!.startsWith("bad_output:"))).toBe(true);
    expect(first).toMatchObject({ state: "working", remaining: 2, failed: 0, creditsLeft: 100 });
    const second = await generateSolutions(deps(store, p), "paper-1");
    expect(second).toMatchObject({ state: "done", have: 0, failed: 2, remaining: 0, creditsLeft: 100 });
    expect(second.message).toMatch(/couldn't do/);
  });

  it("records an unsolvable answer as a failure the model gave up on", async () => {
    const store = new FakeStore(qs(1));
    const r = await generateSolutions(deps(store, provider(() => '{"unsolvable":true,"reason":"needs the graph"}')), "paper-1");
    expect(store.requests[0]).toMatchObject({ ok: false, credit: 0, error: "unsolvable: needs the graph" });
    expect(r).toMatchObject({ state: "done", failed: 1, remaining: 0 });
  });

  it("refunds when saving fails", async () => {
    const store = new FakeStore(qs(1));
    store.failSave = true;
    await generateSolutions(deps(store, provider(() => GOOD)), "paper-1");
    expect(store.requests[0]).toMatchObject({ ok: false, credit: 0 });
    expect(store.requests[0]!.error).toMatch(/^save_failed/);
  });

  it("stops when credits run out and says so", async () => {
    const store = new FakeStore(qs(5));
    store.limit = 2;
    const p = provider(() => GOOD);
    const r = await generateSolutions(deps(store, p, { concurrency: 1 }), "paper-1");
    expect(store.solutions.size).toBe(2);
    expect(p.calls).toHaveLength(2);
    expect(r).toMatchObject({ state: "out_of_credits", have: 2, remaining: 3, creditsLeft: 0 });
  });

  it("does not even start when there are no credits", async () => {
    const store = new FakeStore(qs(2));
    store.limit = 0;
    const p = provider(() => GOOD);
    expect(await generateSolutions(deps(store, p), "paper-1")).toMatchObject({ state: "out_of_credits" });
    expect(p.calls).toHaveLength(0);
    expect(store.beginCalls).toBe(0);
  });

  it("maps losing premium to not_premium", async () => {
    const store = new FakeStore(qs(2));
    store.premium = false;
    expect(await generateSolutions(deps(store, provider(() => GOOD)), "paper-1")).toMatchObject({ state: "not_premium" });
  });

  it("reports not_configured without a key or a model and touches nothing", async () => {
    const store = new FakeStore(qs(2));
    expect(await generateSolutions(deps(store, null), "paper-1")).toMatchObject({ state: "not_configured", remaining: 2 });
    const noModel = { ...provider(() => GOOD), model: null };
    expect(await generateSolutions(deps(store, noModel), "paper-1")).toMatchObject({ state: "not_configured", message: expect.stringContaining("model") });
    expect(store.beginCalls).toBe(0);
  });

  it("passes the saved model to getProvider", async () => {
    const store = new FakeStore(qs(1));
    const getProvider = vi.fn(() => provider(() => GOOD));
    await generateSolutions({ store, getProvider, isConfigured: () => true }, "paper-1");
    expect(getProvider).toHaveBeenCalledWith("gem-1");
  });

  it("stops on a rate limit, refunds, and returns error (not an endless loop)", async () => {
    const store = new FakeStore(qs(4));
    const p = provider(() => new AiError("rate_limited", "429"));
    const r = await generateSolutions(deps(store, p, { concurrency: 1 }), "paper-1");
    expect(p.calls).toHaveLength(1); // the rest were not tried
    expect(store.requests).toHaveLength(1);
    expect(store.requests[0]).toMatchObject({ ok: false, credit: 0, error: expect.stringMatching(/^rate_limited:/) });
    expect(r).toMatchObject({ state: "error", message: expect.stringContaining("rate limit"), remaining: 4 });
    // a provider outage is not counted as the model giving up
    expect(r.failed).toBe(0);
  });

  it("keeps going (working) when a rate limit hits after some succeeded", async () => {
    const store = new FakeStore(qs(5));
    const p = provider((_r, n) => (n <= 2 ? GOOD : new AiError("rate_limited", "429")));
    const r = await generateSolutions(deps(store, p, { concurrency: 1 }), "paper-1");
    expect(r).toMatchObject({ state: "working", have: 2, remaining: 3 });
  });

  it("stops starting new questions when the time budget is used", async () => {
    const store = new FakeStore(qs(6));
    let t = 0;
    const p = provider(() => {
      t += 50_000;
      return GOOD;
    });
    const r = await generateSolutions(deps(store, p, { concurrency: 1, now: () => t, budgetMs: 120_000 }), "paper-1");
    // after 2 questions t = 100 s; less than 15 s would be left of 120 s only after the third: 3 done at most
    expect(store.solutions.size).toBeLessThanOrEqual(3);
    expect(store.solutions.size).toBeGreaterThanOrEqual(2);
    expect(r.state).toBe("working");
  });

  it("rejects a paper that is not the caller's", async () => {
    const store = new FakeStore(qs(1));
    const p = provider(() => GOOD);
    expect(await generateSolutions(deps(store, p), "other")).toMatchObject({ state: "error" });
    expect(p.calls).toHaveLength(0);
  });
});

describe("summarise", () => {
  it("makes every question exactly one thing", () => {
    const items: PaperItem[] = [
      { questionId: "a", position: 1, hasSolution: true, hasFigure: false, gaveUp: false },
      { questionId: "b", position: 2, hasSolution: false, hasFigure: true, gaveUp: false },
      { questionId: "c", position: 3, hasSolution: false, hasFigure: false, gaveUp: true },
      { questionId: "d", position: 4, hasSolution: false, hasFigure: false, gaveUp: false },
    ];
    const s = summarise({ items, creditsLeft: null });
    expect(s).toEqual({ total: 4, have: 1, skippedFigure: 1, failed: 1, remaining: 1, creditsLeft: null });
  });
});
