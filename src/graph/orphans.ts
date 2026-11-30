import path from "node:path";
import type { VaultConfig } from "../config/index.js";
import { isUnderPrefix, resolveFolderPrefix } from "../vault/folder.js";
import { getLinkIndex } from "./link-index.js";
import { countLinks, matchesKind, type LinkCounts, type OrphanKind } from "./orphans-io.js";
import type { LinkIndex } from "./link-index.js";

export const DEFAULT_ORPHAN_LIMIT = 100;
export const MAX_ORPHAN_LIMIT = 500;

export interface OrphanDeps {
  countLinks: (index: LinkIndex, notePath: string) => LinkCounts;
  matchesKind: (counts: LinkCounts, kind: OrphanKind) => boolean;
}

export const defaultOrphanDeps: OrphanDeps = { countLinks, matchesKind };

export interface FindOrphansOptions {
  /** Default "isolated". */
  kind?: OrphanKind;
  /** Only consider notes under this folder (relative to the vault root). */
  folder?: string;
  limit?: number;
  offset?: number;
}

export interface OrphanEntry extends LinkCounts {
  path: string;
  title: string;
}

export interface OrphansResult {
  kind: OrphanKind;
  /** Notes examined (after the folder filter). */
  examined: number;
  /** Orphans found, before pagination. */
  total: number;
  offset: number;
  notes: OrphanEntry[];
  nextOffset?: number;
}

/**
 * Main workflow behind find_orphans: walk the (optionally folder-scoped) notes of the link
 * index, classify each by its link counts, then sort and paginate the orphans. The counting and
 * classification primitives are injectable.
 */
export function findOrphans(
  vault: VaultConfig,
  opts: FindOrphansOptions = {},
  deps: OrphanDeps = defaultOrphanDeps,
): OrphansResult {
  const kind = opts.kind ?? "isolated";

  const prefix = resolveFolderPrefix(vault, opts.folder);

  const index = getLinkIndex(vault);
  const candidates = index.paths().filter((p) => isUnderPrefix(p, prefix));

  const orphans: OrphanEntry[] = [];
  for (const p of candidates) {
    const counts = deps.countLinks(index, p);
    if (deps.matchesKind(counts, kind)) {
      orphans.push({
        path: p,
        title: path.posix.basename(p).replace(/\.md$/i, ""),
        inbound: counts.inbound,
        outbound: counts.outbound,
      });
    }
  }
  orphans.sort((a, b) => a.path.localeCompare(b.path));

  const limit = Math.min(Math.max(opts.limit ?? DEFAULT_ORPHAN_LIMIT, 1), MAX_ORPHAN_LIMIT);
  const offset = Math.max(opts.offset ?? 0, 0);
  const result: OrphansResult = {
    kind,
    examined: candidates.length,
    total: orphans.length,
    offset,
    notes: orphans.slice(offset, offset + limit),
  };
  if (offset + limit < orphans.length) result.nextOffset = offset + limit;
  return result;
}
