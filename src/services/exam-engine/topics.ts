import type { CandidateUnit } from "./types";

/** Normalise an id to an ltree-safe label (ltree labels: letters, digits, '_' and '-'). */
export function toLabel(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, "_");
}

/** True if `path` equals `ancestor` or lies below it (ltree `path <@ ancestor`). */
export function pathWithin(path: string, ancestor: string): boolean {
  return path === ancestor || path.startsWith(ancestor + ".");
}

/**
 * Resolves syllabus node ids to ltree paths for subtree checks. Paths come from the pool's
 * `topicPaths` plus optional explicit `nodePaths`. A node whose path is unknown is matched by
 * its label appearing anywhere in a path (works when paths are built from node ids).
 */
export class TopicResolver {
  private readonly paths = new Map<string, string>();

  constructor(units: readonly CandidateUnit[], nodePaths?: Record<string, string>) {
    for (const u of units) {
      for (const [node, path] of Object.entries(u.topicPaths)) {
        if (!this.paths.has(node)) this.paths.set(node, path);
      }
    }
    if (nodePaths) for (const [node, path] of Object.entries(nodePaths)) this.paths.set(node, path);
  }

  pathOf(nodeId: string): string | undefined {
    return this.paths.get(nodeId);
  }

  /** Is the topic with this path inside the subtree rooted at `nodeId`? */
  inSubtree(path: string, nodeId: string): boolean {
    const root = this.paths.get(nodeId);
    if (root !== undefined) return pathWithin(path, root);
    const label = toLabel(nodeId);
    return path.split(".").includes(label);
  }

  /** Is `a` inside the subtree of node `b` (both node ids)? */
  nodeWithin(a: string, b: string): boolean {
    if (a === b) return true;
    const pa = this.paths.get(a);
    return pa !== undefined ? this.inSubtree(pa, b) : false;
  }

  /** Path of a unit's topic node: the unit's own path, else the resolver's, else its label. */
  unitTopicPath(unit: CandidateUnit, nodeId: string): string {
    return unit.topicPaths[nodeId] ?? this.paths.get(nodeId) ?? toLabel(nodeId);
  }

  /** Node id whose path equals `path`, if known. */
  nodeForPath(path: string): string | undefined {
    for (const [node, p] of this.paths) if (p === path) return node;
    return undefined;
  }
}

/** A unit's topic marks rescaled so they sum to the unit's marks (empty if it has no topics). */
export function normalisedTopicMarks(unit: CandidateUnit): Array<[string, number]> {
  const entries = Object.entries(unit.topicMarks).filter(([, m]) => Number.isFinite(m) && m > 0);
  if (entries.length === 0) {
    const ids = Object.keys(unit.topicPaths).length > 0 ? Object.keys(unit.topicPaths) : unit.primaryTopicIds;
    if (ids.length === 0) return [];
    return ids.map((id) => [id, unit.marks / ids.length]);
  }
  const sum = entries.reduce((a, [, m]) => a + m, 0);
  return entries.map(([id, m]) => [id, (m * unit.marks) / sum]);
}

/** All topic node ids of a unit. */
export function unitTopicIds(unit: CandidateUnit): string[] {
  const ids = new Set<string>([...Object.keys(unit.topicMarks), ...Object.keys(unit.topicPaths), ...unit.primaryTopicIds]);
  return [...ids];
}
