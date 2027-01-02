import { readMarks } from "./marks";
import type { SavedPage } from "./store";

type Store = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

/**
 * Drawings that couldn't be saved yet, kept on this device. Every open tab has a place of its own, so one tab never writes over what
 * another one still has to save. What a closed tab left behind is taken over by the next one that opens the paper.
 */
export class Drafts {
  private own: string;
  /** What other tabs left, as it was when we read it. */
  private left = new Map<string, string>();

  constructor(private place: string, private storage: () => Store = () => localStorage, tab = Math.random().toString(36).slice(2)) {
    this.own = `${place}#${tab}`;
  }

  /** Everything other tabs kept for this paper. The next `write` takes its place, so what it says has to be in there. */
  read(): SavedPage[] {
    this.left.clear();
    try {
      const storage = this.storage();
      const names = Array.from({ length: storage.length }, (_, i) => storage.key(i)!);
      for (const name of names) {
        // the one without a tab is from before tabs had their own
        if (name !== this.own && (name === this.place || name.startsWith(`${this.place}#`))) this.left.set(name, storage.getItem(name) ?? "");
      }
    } catch {
      return []; // blocked
    }
    return [...this.left.values()].flatMap(parse);
  }

  write(pages: SavedPage[]) {
    try {
      const storage = this.storage();
      if (pages.length) storage.setItem(this.own, JSON.stringify(pages));
      else storage.removeItem(this.own);
      for (const [name, text] of this.left) if (storage.getItem(name) === text) storage.removeItem(name);
      this.left.clear();
    } catch {} // full or blocked: it stays on screen and is tried again
  }
}

function parse(text: string): SavedPage[] {
  try {
    const saved: unknown = JSON.parse(text);
    return Array.isArray(saved) ? (saved as SavedPage[]).filter((d) => /^(qp|ms):\d+$/.test(d?.id) && Number.isInteger(d.revision)).map((d) => ({ id: d.id, revision: d.revision, marks: readMarks(d.marks) })) : [];
  } catch {
    return [];
  }
}
