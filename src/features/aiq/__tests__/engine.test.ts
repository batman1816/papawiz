import { describe, expect, it, vi } from "vitest";
import { remakeQuestions, type AiqDeps, type RemakeInput } from "../engine";
import { StoreError, type AiqStore, type SaveItem } from "../store";
import type { QuestionOptions } from "@/services/ai/question";
import { parseSourceQuestion } from "@/services/ai/solution";
import { AiError, type AiProvider, type AiRequest } from "@/services/ai/types";

const para = (text: string) => ({ v: 1, blocks: [{ type: "paragraph", inlines: [{ type: "text", text }] }] });

const GOOD_Q = {
  stem: "A farmer fences a field shaped like a right-angled triangle with sides 9 m, 12 m and 15 m.",
  parts: [
    { label: "a", text: "Show that the triangle is right-angled.", marks: 2 },
    { label: "b", text: "Calculate the area of the field.", marks: 3 },
  ],
  total_marks: 5,
  answers: [
    { part: "a", text: "81 + 144 = 225 = 15²" },
    { part: "b", text: "54 m²" },
  ],
  mark_scheme: [
    { part: "a", text: "M1 81 + 144; A1 225 = 15²", marks: 2 },
    { part: "b", text: "M1 ½ × 9 × 12; M1 substitution; A1 54", marks: 3 },
  ],
};
const GOOD = JSON.stringify({ questions: [GOOD_Q] });
const CHECK_OK = JSON.stringify({ results: [{ q: 1, answers: [{ part: "a", answer: "81 + 144 = 225 = 15²" }, { part: "b", answer: "54 m²" }] }] });
const CHECK_BAD = JSON.stringify({ results: [{ q: 1, answers: [{ part: "a", answer: "225" }, { part: "b", answer: "60 m²" }] }] });

class FakeStore implements AiqStore {
  figure = false;
  begun: Array<Record<string, unknown>> = [];
  finished: Array<{ ok: boolean; error: string | null; model: string; inputTokens: number }> = [];
  saved: SaveItem[][] = [];
  beginError: StoreError | null = null;
  saveError = false;
  models: Record<string, string | null> = { generate: "gen-1", validate: "chk-1" };
  async sourceQuestion(id: string) {
    return parseSourceQuestion({
      question_id: id,
      total_marks: 5,
      number: "4",
      syllabus_code: "0580",
      stem_content: para("A rectangle has length 12.5 cm and width 8 cm. Work out the area."),
      parts: [],
      mark_scheme: [{ part_id: null, marks: 5, text: "A1 100" }],
      has_figure: this.figure,
    });
  }
  async activeModel(p: "generate" | "validate") {
    return this.models[p] ?? null;
  }
  async beginRequest(_id: string, options: Record<string, unknown>) {
    if (this.beginError) throw this.beginError;
    this.begun.push(options);
    return { requestId: "req-1", creditsLeft: 10 };
  }
  async finishRequest(a: { ok: boolean; error: string | null; model: string; inputTokens: number }) {
    this.finished.push(a);
  }
  async saveQuestions(_r: string, items: SaveItem[]) {
    if (this.saveError) throw new StoreError("boom", "XX000");
    this.saved.push(items);
    return items.map((_, i) => `ai-${i + 1}`);
  }
}

function provider(model: string, reply: (req: AiRequest) => string | Error): AiProvider & { calls: AiRequest[] } {
  const calls: AiRequest[] = [];
  return {
    name: "fake",
    model,
    calls,
    listModels: async () => [],
    complete: vi.fn(async (req: AiRequest) => {
      calls.push(req);
      const r = reply(req);
      if (r instanceof Error) throw r;
      return { text: r, inputTokens: 100, outputTokens: 40, model };
    }),
  };
}

const options = (over: Partial<QuestionOptions> = {}): QuestionOptions => ({ count: 1, difficulty: "same", targetMarks: "same", format: "same", extra: "", ...over });
const input = (over: Partial<RemakeInput> = {}): RemakeInput => ({ sourceId: "q-1", options: options(), basedOn: "0580 · May/Jun 2023 · Q4", ...over });

function setup(opts: { gen?: (r: AiRequest) => string | Error; chk?: (r: AiRequest) => string | Error; noKey?: boolean } = {}) {
  const store = new FakeStore();
  const gen = provider("gen-1", opts.gen ?? (() => GOOD));
  const chk = provider("chk-1", opts.chk ?? (() => CHECK_OK));
  const deps: AiqDeps = { store, getProvider: (m) => (opts.noKey ? null : m === "chk-1" ? chk : gen) };
  return { store, gen, chk, deps };
}

describe("remakeQuestions", () => {
  it("writes, checks, saves and finishes: one begin, one write call, one check call", async () => {
    const { store, gen, chk, deps } = setup();
    const r = await remakeQuestions(deps, input());
    expect(r.state).toBe("done");
    expect(r.questions).toHaveLength(1);
    expect(r.questions[0]).toMatchObject({ id: "ai-1", totalMarks: 5, validation: "passed", basedOn: "0580 · May/Jun 2023 · Q4" });
    expect(r.message).toMatch(/ai can be wrong/);
    expect(r.creditsLeft).toBe(10);
    expect(store.begun).toHaveLength(1);
    expect(store.begun[0]).toMatchObject({ count: 1, marks: 5, prompt_version: "q-1" });
    expect(gen.calls).toHaveLength(1);
    expect(chk.calls).toHaveLength(1);
    expect(store.saved[0]![0]).toMatchObject({ total_marks: 5, validation_status: "passed", difficulty_relation: "same" });
    expect((store.saved[0]![0]!.content as { based_on?: string }).based_on).toBe("0580 · May/Jun 2023 · Q4");
    expect(store.finished).toEqual([expect.objectContaining({ ok: true, error: null, inputTokens: 200 })]);
  });

  it("the check call never sees the answers", async () => {
    const { chk, deps } = setup();
    await remakeQuestions(deps, input());
    expect(chk.calls[0]!.user).not.toMatch(/54 m/);
    expect(chk.calls[0]!.user).not.toMatch(/M1/);
  });

  it("a different answer flags the question but keeps it", async () => {
    const { store, deps } = setup({ chk: () => CHECK_BAD });
    const r = await remakeQuestions(deps, input());
    expect(r.state).toBe("done");
    expect(r.questions[0]!.validation).toBe("flagged");
    expect(store.saved[0]![0]!.validation_status).toBe("flagged");
    expect(JSON.stringify(store.saved[0]![0]!.validation_report)).toMatch(/60 m/);
  });

  it("a failed check call leaves the questions unverifiable", async () => {
    const { store, deps } = setup({ chk: () => new AiError("timeout", "slow") });
    const r = await remakeQuestions(deps, input());
    expect(r.state).toBe("done");
    expect(r.questions[0]!.validation).toBe("unverifiable");
    expect(store.finished[0]!.ok).toBe(true);
  });

  it("with no check model it uses the writing model", async () => {
    const { store, gen, deps } = setup({ gen: (r) => (/careful exam candidate/.test(r.system) ? CHECK_OK : GOOD) });
    store.models.validate = null;
    const r = await remakeQuestions(deps, input());
    expect(r.questions[0]!.validation).toBe("passed");
    expect(gen.calls).toHaveLength(2);
  });

  it("refuses a question with a figure before any credit is used", async () => {
    const { store, gen, deps } = setup();
    store.figure = true;
    const r = await remakeQuestions(deps, input());
    expect(r.state).toBe("refused");
    expect(r.message).toMatch(/diagram/);
    expect(store.begun).toHaveLength(0);
    expect(gen.calls).toHaveLength(0);
  });

  it("refuses impossible marks before any credit is used", async () => {
    const { store, deps } = setup();
    const r = await remakeQuestions(deps, input({ options: options({ format: "multiple choice" }) }));
    expect(r.state).toBe("refused");
    expect(store.begun).toHaveLength(0);
  });

  it("says so when no key is set, before any credit is used", async () => {
    const { store, deps } = setup({ noKey: true });
    const r = await remakeQuestions(deps, input());
    expect(r.state).toBe("not_configured");
    expect(store.begun).toHaveLength(0);
  });

  it.each([
    ["42501", "this is a premium feature", "not_premium"],
    ["42501", "sign in first", "error"],
    ["53400", "you have used all your AI credits", "out_of_credits"],
    ["AIDAY", "the free ai has used up today's allowance", "error"],
    ["P0002", "question not found", "error"],
  ])("maps database error %s (%s) to %s", async (code, message, state) => {
    const { store, gen, deps } = setup();
    store.beginError = new StoreError(message, code);
    const r = await remakeQuestions(deps, input());
    expect(r.state).toBe(state);
    expect(gen.calls).toHaveLength(0);
    if (code === "AIDAY") expect(r.message).toMatch(/6am bangladesh/);
  });

  it("gives the credits back when the AI cannot make a good question", async () => {
    const { store, deps } = setup({ gen: () => JSON.stringify({ questions: [{ ...GOOD_Q, answers: [] }] }) });
    const r = await remakeQuestions(deps, input());
    expect(r.state).toBe("error");
    expect(r.message).toMatch(/weren't charged/);
    expect(store.finished).toEqual([expect.objectContaining({ ok: false })]);
    expect(store.saved).toHaveLength(0);
  });

  it("gives the credits back when the provider is down", async () => {
    const { store, deps } = setup({ gen: () => new AiError("rate_limited", "429") });
    const r = await remakeQuestions(deps, input());
    expect(r.message).toMatch(/rate limit/);
    expect(store.finished[0]).toMatchObject({ ok: false, error: "rate_limited: 429" });
  });

  it("gives the credits back when saving fails", async () => {
    const { store, deps } = setup();
    store.saveError = true;
    const r = await remakeQuestions(deps, input());
    expect(r.state).toBe("error");
    expect(store.finished).toEqual([expect.objectContaining({ ok: false })]);
  });

  it("says when fewer questions came out than asked for", async () => {
    const { deps } = setup({ gen: () => GOOD, chk: () => CHECK_OK });
    const r = await remakeQuestions(deps, input({ options: options({ count: 2 }) }));
    expect(r.state).toBe("done");
    expect(r.questions).toHaveLength(1);
    expect(r.message).toMatch(/1 of the 2/);
  });

  it("an unexpected crash still closes the request", async () => {
    const { store, deps } = setup();
    store.saveQuestions = async () => {
      throw new Error("not a StoreError");
    };
    const r = await remakeQuestions(deps, input());
    expect(r.state).toBe("error");
    expect(store.finished[0]!.ok).toBe(false);
  });

  it("cleans the label that gets printed", async () => {
    const { store, deps } = setup();
    await remakeQuestions(deps, input({ basedOn: "  <b>0580</b>\n\n Q4  " }));
    expect((store.saved[0]![0]!.content as { based_on?: string }).based_on).toBe("b 0580 /b Q4");
  });
});
