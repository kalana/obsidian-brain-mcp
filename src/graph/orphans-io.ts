import type { LinkIndex } from "./link-index.js";

/**
 * Which notes count as orphans:
 *  - isolated: no links to other notes AND no notes link to them (Obsidian's "orphan")
 *  - no_inbound: nothing links to them (they may link out)
 *  - no_outbound: they link to no other note (others may link in)
 */
export type OrphanKind = "isolated" | "no_inbound" | "no_outbound";

export interface LinkCounts {
  /** Links from OTHER notes that resolve to this note. */
  inbound: number;
  /** Links in this note that resolve to OTHER existing notes. */
  outbound: number;
}

/**
 * Counts a note's connections using the link index. Only links between notes count: self-links,
 * broken links and attachments are ignored; frontmatter links (e.g. `parent: [[X]]`) count like
 * body links. Each link occurrence counts once (two links to the same note count as 2).
 */
export function countLinks(index: LinkIndex, notePath: string): LinkCounts {
  const outbound = index
    .outgoing(notePath)
    .filter((l) => l.kind === "note" && l.resolved !== null && l.resolved !== notePath).length;
  // backlinks() already excludes self-links and only contains links that resolved to the note.
  const inbound = index.backlinks(notePath).length;
  return { inbound, outbound };
}

/** Whether a note with these counts is an orphan of the given kind. */
export function matchesKind(counts: LinkCounts, kind: OrphanKind): boolean {
  switch (kind) {
    case "isolated":
      return counts.inbound === 0 && counts.outbound === 0;
    case "no_inbound":
      return counts.inbound === 0;
    case "no_outbound":
      return counts.outbound === 0;
  }
}
