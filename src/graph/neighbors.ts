import path from "node:path";
import type { VaultConfig } from "../config/index.js";
import { resolveNoteRef } from "../vault/resolve.js";
import { getLinkIndex } from "./link-index.js";

export const DEFAULT_DEPTH = 1;
export const MAX_DEPTH = 4;
export const DEFAULT_MAX_NODES = 50;
export const MAX_NODES = 500;

/** outgoing: follow links written in a note; incoming: follow backlinks; both: either way. */
export type NeighborDirection = "both" | "outgoing" | "incoming";

export interface NeighborsOptions {
  path?: string;
  name?: string;
  depth?: number;
  direction?: NeighborDirection;
  maxNodes?: number;
}

export interface NeighborNode {
  path: string;
  title: string;
  /** Link-hops from the starting note (0 = the note itself). */
  depth: number;
  /** The already-included note this one was first reached from (absent for the start). */
  via?: string;
}

export interface NeighborEdge {
  from: string;
  to: string;
  /** Number of separate links from `from` to `to`. */
  count: number;
}

export interface NeighborsResult {
  start: string;
  depth: number;
  direction: NeighborDirection;
  nodes: NeighborNode[];
  /** Every link between the included notes (not just the ones followed), aggregated per direction. */
  edges: NeighborEdge[];
  /** True when `maxNodes` stopped the search before it covered the whole neighbourhood. */
  truncated: boolean;
}

const titleOf = (p: string): string => path.posix.basename(p).replace(/\.md$/i, "");

/**
 * Breadth-first neighbourhood of a note in the vault's link graph. Only links to existing notes
 * are followed (broken links and attachments are ignored; so are self-links). Within a depth,
 * notes are visited in path order so results are deterministic.
 */
export function getNeighbors(vault: VaultConfig, opts: NeighborsOptions): NeighborsResult {
  const note = resolveNoteRef(vault, opts);
  const depthLimit = Math.min(Math.max(opts.depth ?? DEFAULT_DEPTH, 1), MAX_DEPTH);
  const maxNodes = Math.min(Math.max(opts.maxNodes ?? DEFAULT_MAX_NODES, 1), MAX_NODES);
  const direction = opts.direction ?? "both";

  const index = getLinkIndex(vault);
  const neighborsOf = (p: string): string[] => {
    const found = new Set<string>();
    if (direction !== "incoming") {
      for (const l of index.outgoing(p)) {
        if (l.resolved && l.resolved !== p) found.add(l.resolved);
      }
    }
    if (direction !== "outgoing") {
      for (const l of index.backlinks(p)) found.add(l.source);
    }
    return [...found].sort();
  };

  const nodes = new Map<string, NeighborNode>();
  nodes.set(note.rel, { path: note.rel, title: titleOf(note.rel), depth: 0 });
  let frontier = [note.rel];
  let truncated = false;

  for (let d = 1; d <= depthLimit && frontier.length > 0 && !truncated; d++) {
    const next: string[] = [];
    for (const from of frontier) {
      for (const to of neighborsOf(from)) {
        if (nodes.has(to)) continue;
        if (nodes.size >= maxNodes) {
          truncated = true;
          break;
        }
        nodes.set(to, { path: to, title: titleOf(to), depth: d, via: from });
        next.push(to);
      }
      if (truncated) break;
    }
    frontier = next.sort();
  }

  const counts = new Map<string, number>();
  for (const p of nodes.keys()) {
    for (const l of index.outgoing(p)) {
      if (l.resolved && l.resolved !== p && nodes.has(l.resolved)) {
        const key = `${p}\u0000${l.resolved}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  const edges: NeighborEdge[] = [...counts]
    .map(([key, count]) => {
      const [from, to] = key.split("\u0000") as [string, string];
      return { from, to, count };
    })
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

  return {
    start: note.rel,
    depth: depthLimit,
    direction,
    nodes: [...nodes.values()],
    edges,
    truncated,
  };
}
