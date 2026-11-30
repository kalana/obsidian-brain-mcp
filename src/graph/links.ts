import path from "node:path";
import type { VaultConfig } from "../config/index.js";
import { resolveNoteRef } from "../vault/resolve.js";
import { contextKey, loadLineContexts } from "./context.js";
import { getLinkIndex, type LinkKind, type ResolvedLink } from "./link-index.js";

export const DEFAULT_LINK_LIMIT = 200;
export const MAX_LINK_LIMIT = 1000;

export type LinkDirection = "both" | "outgoing" | "backlinks";

export interface GetLinksOptions {
  path?: string;
  name?: string;
  direction?: LinkDirection;
  /** Max entries per list (default 200). */
  limit?: number;
  /** Include the text of the line each link appears on (default true). */
  includeContext?: boolean;
}

interface LinkCommon {
  location: "body" | "frontmatter";
  line: number;
  /** The line the link is written on, trimmed and capped; absent when context is off. */
  context?: string;
  heading?: string;
  block?: string;
  alias?: string;
  embed: boolean;
}

export interface OutgoingEntry extends LinkCommon {
  /** Target as written in the note. */
  target: string;
  kind: LinkKind;
  /** Resolved note path (kind "note"), else null. */
  resolved: string | null;
  /** Other notes the target name could mean, when it is not unique. */
  ambiguous?: string[];
}

export interface BacklinkEntry extends LinkCommon {
  /** The note that links here. */
  source: string;
}

export interface LinksResult {
  path: string;
  title: string;
  outgoing?: OutgoingEntry[];
  backlinks?: BacklinkEntry[];
  counts: { outgoing?: number; backlinks?: number; broken_outgoing?: number };
  outgoing_truncated?: boolean;
  backlinks_truncated?: boolean;
}

const byLocation = (a: ResolvedLink, b: ResolvedLink): number =>
  (a.location === b.location ? 0 : a.location === "frontmatter" ? -1 : 1) || a.line - b.line;

function common(l: ResolvedLink, contexts?: Map<string, string>): LinkCommon {
  const ctx = contexts?.get(contextKey(l.source, l.line));
  return {
    location: l.location,
    line: l.line,
    ...(ctx !== undefined ? { context: ctx } : {}),
    ...(l.heading ? { heading: l.heading } : {}),
    ...(l.block ? { block: l.block } : {}),
    ...(l.alias ? { alias: l.alias } : {}),
    embed: l.embed,
  };
}

/**
 * Outgoing links and backlinks of one note, resolved Obsidian-style (frontmatter links such as
 * `parent: [[X]]` included), each with the line it is written on.
 */
export function getLinks(vault: VaultConfig, opts: GetLinksOptions): LinksResult {
  const note = resolveNoteRef(vault, opts);

  const direction = opts.direction ?? "both";
  const limit = Math.min(Math.max(opts.limit ?? DEFAULT_LINK_LIMIT, 1), MAX_LINK_LIMIT);
  const withContext = opts.includeContext ?? true;

  const index = getLinkIndex(vault);
  const outAll = direction === "backlinks" ? [] : index.outgoing(note.rel);
  const backAll =
    direction === "outgoing"
      ? []
      : [...index.backlinks(note.rel)].sort(
          (a, b) => a.source.localeCompare(b.source) || byLocation(a, b),
        );

  const outPage = outAll.slice(0, limit);
  const backPage = backAll.slice(0, limit);

  let contexts: Map<string, string> | undefined;
  if (withContext) {
    const wanted = new Map<string, Set<number>>();
    for (const l of [...outPage, ...backPage]) {
      const set = wanted.get(l.source) ?? new Set<number>();
      set.add(l.line);
      wanted.set(l.source, set);
    }
    contexts = loadLineContexts(vault, wanted);
  }

  const result: LinksResult = {
    path: note.rel,
    title: path.posix.basename(note.rel).replace(/\.md$/i, ""),
    counts: {},
  };
  if (direction !== "backlinks") {
    result.outgoing = outPage.map((l) => ({
      target: l.target,
      kind: l.kind,
      resolved: l.resolved,
      ...(l.ambiguous ? { ambiguous: l.ambiguous } : {}),
      ...common(l, contexts),
    }));
    result.counts.outgoing = outAll.length;
    result.counts.broken_outgoing = outAll.filter((l) => l.kind === "broken").length;
    if (outAll.length > limit) result.outgoing_truncated = true;
  }
  if (direction !== "outgoing") {
    result.backlinks = backPage.map((l) => ({ source: l.source, ...common(l, contexts) }));
    result.counts.backlinks = backAll.length;
    if (backAll.length > limit) result.backlinks_truncated = true;
  }
  return result;
}
