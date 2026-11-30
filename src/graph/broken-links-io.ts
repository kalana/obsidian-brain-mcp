import type { VaultConfig } from "../config/index.js";
import { isUnderPrefix } from "../vault/folder.js";
import { contextKey, loadLineContexts } from "./context.js";
import type { LinkIndex } from "./link-index.js";

export interface BrokenLink {
  /** Note containing the broken link. */
  source: string;
  /** 1-based line in the source file. */
  line: number;
  location: "body" | "frontmatter";
  /** Target as written, e.g. "Missing Note" (without heading or alias). */
  target: string;
  heading?: string;
  alias?: string;
  embed: boolean;
  /** The text of the line the link is on (added by attachContext). */
  context?: string;
}

/**
 * Every link in the index that failed to resolve to a note (kind "broken") and whose SOURCE
 * note is under `folderPrefix` ("" = whole vault). Frontmatter links are included; attachments,
 * ambiguous-but-resolved links and links to a missing heading of an existing note are not
 * broken links. Stable order: by source path, then frontmatter before body, then line.
 */
export function collectBrokenLinks(index: LinkIndex, folderPrefix: string): BrokenLink[] {
  const broken: BrokenLink[] = [];
  for (const source of index.paths()) {
    if (!isUnderPrefix(source, folderPrefix)) continue;
    for (const l of index.outgoing(source)) {
      if (l.kind !== "broken") continue;
      broken.push({
        source,
        line: l.line,
        location: l.location,
        target: l.target,
        ...(l.heading ? { heading: l.heading } : {}),
        ...(l.alias ? { alias: l.alias } : {}),
        embed: l.embed,
      });
    }
  }
  return broken;
}

/**
 * Fills in `context`: the trimmed, 300-character-capped text of the line each link is written
 * on, reading each source file at most once. Returns new objects (the input is not mutated);
 * links whose file or line cannot be read keep `context` unset.
 */
export function attachContext(vault: VaultConfig, links: BrokenLink[]): BrokenLink[] {
  const wanted = new Map<string, Set<number>>();
  for (const l of links) {
    const lines = wanted.get(l.source) ?? new Set<number>();
    lines.add(l.line);
    wanted.set(l.source, lines);
  }
  const contexts = loadLineContexts(vault, wanted);
  return links.map((l) => {
    const text = contexts.get(contextKey(l.source, l.line));
    return text === undefined ? { ...l } : { ...l, context: text };
  });
}
