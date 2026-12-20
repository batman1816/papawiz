/**
 * The topic tree of the builder: checkbox state at every level, the request it turns into,
 * search and live counts. Pure: no React, no database.
 *
 * Model: `checked` is a set of node ids. A node is in the set when it and everything below it is
 * ticked, so a ticked parent means every child is ticked too and a parent with only some children
 * ticked is not in the set (it shows as partly ticked).
 */

export type TreeInput = { id: string; parent_id: string | null; code: string | null; title: string; questions: number; depth: number };

export type TreeIndex = {
  nodes: readonly TreeInput[];
  byId: Map<string, TreeInput>;
  /** Position of every node in `nodes` (the pool refers to topics by this number). */
  indexOf: Map<string, number>;
  children: Map<string | null, string[]>;
  parent: Map<string, string | null>;
  roots: string[];
};

export type CheckState = "on" | "partial" | "off";
export type TopicMode = "include" | "exclude";

export function buildTreeIndex(nodes: readonly TreeInput[]): TreeIndex {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string | null, string[]>();
  const parent = new Map<string, string | null>();
  const indexOf = new Map<string, number>();
  nodes.forEach((n, i) => {
    indexOf.set(n.id, i);
    // a node whose parent is missing is treated as a root, so nothing is ever unreachable
    const p = n.parent_id && byId.has(n.parent_id) ? n.parent_id : null;
    parent.set(n.id, p);
    children.set(p, [...(children.get(p) ?? []), n.id]);
  });
  return { nodes, byId, indexOf, children, parent, roots: children.get(null) ?? [] };
}

export function kidsOf(index: TreeIndex, id: string): string[] {
  return index.children.get(id) ?? [];
}

/** Every node below `id` (not including it). */
export function descendantsOf(index: TreeIndex, id: string): string[] {
  const out: string[] = [];
  const walk = (x: string, depth: number) => {
    if (depth > 32) return;
    for (const c of kidsOf(index, x)) {
      out.push(c);
      walk(c, depth + 1);
    }
  };
  walk(id, 0);
  return out;
}

export function ancestorsOf(index: TreeIndex, id: string): string[] {
  const out: string[] = [];
  let p = index.parent.get(id) ?? null;
  for (let i = 0; p && i < 32; i++) {
    out.push(p);
    p = index.parent.get(p) ?? null;
  }
  return out;
}

export function nodeState(index: TreeIndex, checked: ReadonlySet<string>, id: string): CheckState {
  if (checked.has(id)) return "on";
  return descendantsOf(index, id).some((d) => checked.has(d)) ? "partial" : "off";
}

/** The state of every node in one pass (a node is partly ticked when something below it is ticked). */
export function computeStates(index: TreeIndex, checked: ReadonlySet<string>): Map<string, CheckState> {
  const out = new Map<string, CheckState>();
  const visit = (id: string, depth: number): boolean => {
    let anyBelow = false;
    if (depth < 32) for (const k of kidsOf(index, id)) anyBelow = visit(k, depth + 1) || anyBelow;
    const on = checked.has(id);
    out.set(id, on ? "on" : anyBelow ? "partial" : "off");
    return on || anyBelow;
  };
  for (const r of index.roots) visit(r, 0);
  return out;
}

/** Tick or untick one node (and everything below it), keeping parents in step. */
export function toggleNode(index: TreeIndex, checked: ReadonlySet<string>, id: string): Set<string> {
  if (!index.byId.has(id)) return new Set(checked);
  const next = new Set(checked);
  const turnOn = !next.has(id);
  for (const x of [id, ...descendantsOf(index, id)]) {
    if (turnOn) next.add(x);
    else next.delete(x);
  }
  for (const a of ancestorsOf(index, id)) {
    const allOn = kidsOf(index, a).every((k) => next.has(k));
    if (allOn) next.add(a);
    else next.delete(a);
  }
  return next;
}

export function selectAll(index: TreeIndex): Set<string> {
  return new Set(index.nodes.map((n) => n.id));
}

/** The ticked nodes whose parent isn't ticked: the smallest list that says the same thing. */
export function cover(index: TreeIndex, checked: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const n of index.nodes) {
    if (!checked.has(n.id)) continue;
    const p = index.parent.get(n.id) ?? null;
    if (p === null || !checked.has(p)) out.push(n.id);
  }
  return out;
}

/**
 * The include / exclude lists for the request. Include mode with nothing ticked, or with every
 * chapter ticked, means "everything" (no filter, so questions with no topic yet stay in too).
 */
export function selectionToFilter(index: TreeIndex, checked: ReadonlySet<string>, mode: TopicMode): { include: string[]; exclude: string[] } {
  const c = cover(index, checked);
  if (mode === "exclude") return { include: [], exclude: c };
  const allRoots = index.roots.length > 0 && index.roots.every((r) => checked.has(r));
  return { include: c.length === 0 || allRoots ? [] : c, exclude: [] };
}

/** Rebuilds the ticks from a request's lists (used when a one-tap fix clears them). */
export function filterToChecked(index: TreeIndex, ids: readonly string[]): Set<string> {
  let next = new Set<string>();
  for (const id of ids) if (index.byId.has(id) && !next.has(id)) next = toggleNode(index, next, id);
  return next;
}

/** Short words for what is selected. */
export function describeSelection(index: TreeIndex, checked: ReadonlySet<string>, mode: TopicMode): string {
  const { include, exclude } = selectionToFilter(index, checked, mode);
  const name = (id: string) => index.byId.get(id)?.title.toLowerCase() ?? "?";
  const list = (ids: string[]) => (ids.length <= 2 ? ids.map(name).join(", ") : `${ids.length} topics`);
  if (include.length > 0) return list(include);
  if (exclude.length > 0) return `everything except ${list(exclude)}`;
  return "everything";
}

/** Nodes to show for a search: matches and their parents (so the match is reachable), and what to open. */
export function searchTree(index: TreeIndex, query: string): { visible: Set<string>; open: Set<string>; matches: Set<string> } | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const matches = new Set<string>();
  for (const n of index.nodes) {
    if (n.title.toLowerCase().includes(q) || (n.code ?? "").toLowerCase().includes(q)) matches.add(n.id);
  }
  const visible = new Set<string>();
  const open = new Set<string>();
  for (const m of matches) {
    visible.add(m);
    for (const a of ancestorsOf(index, m)) {
      visible.add(a);
      open.add(a);
    }
  }
  return { visible, open, matches };
}

/** Questions that sit at or below each node, for the questions given (each tagged with node numbers). */
export function countByNode(index: TreeIndex, taggedQuestions: Iterable<readonly number[]>): Map<string, number> {
  const counts = new Map<string, number>();
  const ancestorCache = new Map<number, string[]>();
  const chain = (nodeIdx: number): string[] => {
    const hit = ancestorCache.get(nodeIdx);
    if (hit) return hit;
    const id = index.nodes[nodeIdx]?.id;
    const list = id ? [id, ...ancestorsOf(index, id)] : [];
    ancestorCache.set(nodeIdx, list);
    return list;
  };
  for (const tags of taggedQuestions) {
    const seen = new Set<string>();
    for (const t of tags) for (const id of chain(t)) seen.add(id);
    for (const id of seen) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
