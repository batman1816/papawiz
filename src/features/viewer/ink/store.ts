import { merge, type Mark } from "./marks";

/** The question paper or the mark scheme. */
export type Side = "qp" | "ms";
export type PageId = `${Side}:${number}`;
export type SavedPage = { id: PageId; marks: Mark[]; revision: number };
export type SaveAnswer =
  | { ok: true; revision: number }
  /** Another tab was faster: this is what it saved. */
  | { ok: false; why: "newer"; marks: Mark[]; revision: number }
  | { ok: false; why: "offline" }
  /** It makes no sense to try again by ourselves. */
  | { ok: false; why: "refused"; message: string; signIn?: boolean };
export type Backend = {
  /** Every page of this paper with drawings on it. Throws when it can't be reached. */
  load(): Promise<SavedPage[]>;
  save(page: SavedPage): Promise<SaveAnswer>;
  /** What other tabs of this device couldn't save. The next `writeDrafts` takes its place. */
  readDrafts(): SavedPage[];
  /** What this tab couldn't save yet. */
  writeDrafts(pages: SavedPage[]): void;
};

type Page = { marks: Mark[]; /** What the server has, as far as we know. */ saved: Mark[]; revision: number; saving: boolean; refused: Mark[] | null };
type Change = { id: PageId; before: Mark[]; after: Mark[] };
export type InkState = {
  /** `waiting`: no internet, kept on this device and tried again. `stuck`: refused, see `problem`. */
  status: "loading" | "idle" | "saving" | "saved" | "waiting" | "stuck";
  problem: { message: string; signIn?: boolean } | null;
  canUndo: boolean;
  canRedo: boolean;
};

const NONE: Mark[] = [];
const SAVE_AFTER = 900;
/** Nothing is ever longer than this on screen alone, also while the internet is gone or someone draws without a pause. */
const KEEP_AFTER = 1000;
const RETRY = [3000, 8000, 20_000, 60_000];
const MOST_STEPS = 200;

/** All drawings on one paper: what is on screen, what is saved, and the way back. Lives as long as the paper is open. */
export class InkStore {
  private pages = new Map<PageId, Page>();
  private steps: Change[] = [];
  /** How many of `steps` are done. The rest can be done again. */
  private at = 0;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private keeping: ReturnType<typeof setTimeout> | undefined;
  private misses = 0;
  private loaded = false;
  private loading = false;
  private closed = false;
  private problem: InkState["problem"] = null;
  private touched = false;
  state: InkState = { status: "loading", problem: null, canUndo: false, canRedo: false };
  /** Puts away what is still open on a page, like a text someone is typing, before the page goes. */
  readonly leaving = new Set<() => void>();

  constructor(private backend: Backend) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;
  marks = (id: PageId): Mark[] => this.pages.get(id)?.marks ?? NONE;
  /** Pages of one side that have something on them, from 1. */
  drawnPages = (side: Side) => [...this.pages].filter(([id, p]) => id.startsWith(`${side}:`) && p.marks.length).map(([id]) => Number(id.slice(3)));

  private page(id: PageId): Page {
    let page = this.pages.get(id);
    if (!page) this.pages.set(id, (page = { marks: NONE, saved: NONE, revision: 0, saving: false, refused: null }));
    return page;
  }

  private unsaved = () => [...this.pages].filter(([, p]) => p.marks !== p.saved);

  private tell() {
    const pages = [...this.pages.values()];
    const dirty = this.unsaved();
    const status = this.problem ? "stuck" : this.misses ? "waiting" : !this.loaded && !this.touched ? "loading" : dirty.length || pages.some((p) => p.saving) ? "saving" : this.touched ? "saved" : "idle";
    const next: InkState = { status, problem: this.problem, canUndo: this.at > 0, canRedo: this.at < this.steps.length };
    const same = (Object.keys(next) as (keyof InkState)[]).every((k) => next[k] === this.state[k]);
    if (!same) this.state = next;
    this.listeners.forEach((l) => l());
  }

  /** Fetches what was drawn before. Drawing can start right away: it is added to what comes in. */
  async open() {
    this.closed = false;
    if (this.loaded || this.loading) return;
    this.loading = true;
    try {
      const saved = await this.backend.load();
      for (const s of saved) {
        const page = this.page(s.id);
        if (page.revision >= s.revision && page.revision > 0) continue; // saved again while this was on its way
        page.marks = merge(page.saved, page.marks, s.marks);
        page.saved = s.marks;
        page.revision = s.revision;
      }
      this.loaded = true;
      this.misses = 0;
      const drafts = this.backend.readDrafts();
      for (const d of drafts) {
        const page = this.page(d.id);
        // from the version the server still has: exactly as it was left. Otherwise nothing is thrown away.
        page.marks = d.revision === page.revision ? merge(page.saved, d.marks, page.marks) : merge(NONE, d.marks, page.marks);
      }
      if (drafts.length) {
        this.touched = true;
        this.keepDrafts(); // they are ours now
      }
    } catch {
      this.misses++;
    }
    this.loading = false;
    if (this.misses) this.later(this.wait());
    else if (this.unsaved().length) this.later(0);
    this.tell();
  }

  private wait = () => RETRY[Math.min(this.misses, RETRY.length) - 1] ?? SAVE_AFTER;

  private later(ms: number) {
    clearTimeout(this.timer);
    if (!this.closed) this.timer = setTimeout(() => void this.flush(), ms);
  }

  private put(id: PageId, marks: Mark[]) {
    const page = this.page(id);
    page.marks = marks;
    this.touched = true;
    this.problem = null;
    if (!this.misses) this.later(SAVE_AFTER);
    this.keeping ??= setTimeout(() => this.keepDrafts(), KEEP_AFTER);
    this.tell();
  }

  /** A change by the student, which can be undone. */
  change(id: PageId, after: Mark[]) {
    const before = this.marks(id);
    if (before === after) return;
    this.steps = [...this.steps.slice(0, this.at), { id, before, after }].slice(-MOST_STEPS);
    this.at = this.steps.length;
    this.put(id, after);
  }

  /** Undoes the last change and says on which page it was. */
  undo(): PageId | null {
    const step = this.steps[this.at - 1];
    if (!step) return null;
    this.at--;
    this.put(step.id, merge(step.after, step.before, this.marks(step.id)));
    return step.id;
  }

  redo(): PageId | null {
    const step = this.steps[this.at];
    if (!step) return null;
    this.at++;
    this.put(step.id, merge(step.before, step.after, this.marks(step.id)));
    return step.id;
  }

  /** Nothing before this moment can be undone. */
  forget() {
    this.steps = [];
    this.at = 0;
    this.tell();
  }

  /** Saves everything that isn't, now. */
  async flush() {
    clearTimeout(this.timer);
    if (!this.loaded) await this.open();
    if (!this.loaded) return;
    await Promise.all(this.unsaved().map(([id, page]) => this.save(id, page)));
  }

  private async save(id: PageId, page: Page) {
    if (page.saving || page.refused === page.marks) return;
    const sent = page.marks;
    page.saving = true;
    this.tell();
    const answer = await this.backend.save({ id, marks: sent, revision: page.revision }).catch((): SaveAnswer => ({ ok: false, why: "offline" }));
    page.saving = false;
    if (answer.ok) {
      page.saved = sent;
      page.revision = answer.revision;
      page.refused = null;
      this.misses = 0;
    } else if (answer.why === "newer") {
      page.marks = merge(page.saved, page.marks, answer.marks);
      page.saved = answer.marks;
      page.revision = answer.revision;
      this.misses = 0;
    } else if (answer.why === "offline") {
      this.misses++;
    } else {
      page.refused = sent;
      this.problem = { message: answer.message, signIn: answer.signIn };
    }
    this.keepDrafts();
    if (page.marks !== page.saved && page.refused !== page.marks) {
      if (this.closed && !this.misses) void this.save(id, page); // drawn while this was on its way, and nobody waits for it any more
      else this.later(this.misses ? this.wait() : answer.ok ? SAVE_AFTER : 0);
    }
    this.tell();
  }

  /** Puts what isn't saved on this device, in case the page never comes back. */
  keepDrafts() {
    clearTimeout(this.keeping);
    this.keeping = undefined;
    if (this.touched) this.backend.writeDrafts(this.unsaved().map(([id, p]) => ({ id, marks: p.marks, revision: p.revision })));
  }

  /** The paper is being closed or the page hidden. */
  leave() {
    this.leaving.forEach((putAway) => putAway());
    this.keepDrafts();
    void this.flush();
  }

  close() {
    this.leave();
    this.closed = true;
    clearTimeout(this.timer);
  }

  /** The internet is back. */
  retry() {
    if (this.misses) void this.flush();
  }
}
