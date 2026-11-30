import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import picomatch from "picomatch";
import type { VaultConfig } from "../config/index.js";
import { parseNote } from "../markdown/index.js";
import { isUnderPrefix, resolveFolderPrefix } from "./folder.js";
import { PathError } from "./paths.js";
import { walkNotes } from "./walk.js";

export interface NoteEntry {
  /** Forward-slash path relative to the vault root. */
  path: string;
  /** File name without the .md extension (what Obsidian shows as the note title). */
  title: string;
  /** Last modified time, ISO 8601. */
  modified: string;
  size: number;
}

export interface ListNotesOptions {
  /** Only notes under this folder (relative to the vault root). */
  folder?: string;
  /** Only notes whose path matches this glob, e.g. `wiki/**\/*.md`. */
  glob?: string;
  /** Only notes carrying this tag (frontmatter or inline). Nested tags match their parents. */
  tag?: string;
  /** Only notes modified at or after this time (anything `Date.parse` understands). */
  modifiedSince?: string;
  sort?: "path" | "modified";
  limit?: number;
  offset?: number;
}

export interface ListNotesResult {
  total: number;
  offset: number;
  notes: NoteEntry[];
  nextOffset?: number;
}

export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 500;

function hasTag(noteTags: string[], wanted: string): boolean {
  const w = wanted.replace(/^#/, "").toLowerCase();
  return noteTags.some((t) => {
    const lower = t.toLowerCase();
    return lower === w || lower.startsWith(`${w}/`);
  });
}

export function listNotes(vault: VaultConfig, opts: ListNotesOptions = {}): ListNotesResult {
  let since: number | undefined;
  if (opts.modifiedSince !== undefined) {
    since = Date.parse(opts.modifiedSince);
    if (Number.isNaN(since)) {
      throw new PathError(
        "INVALID_PATH",
        `modified_since "${opts.modifiedSince}" is not a valid date; use ISO 8601, e.g. 2024-01-31 or 2024-01-31T10:00:00Z.`,
      );
    }
  }

  const prefix = resolveFolderPrefix(vault, opts.folder);
  const globMatch = opts.glob ? picomatch(opts.glob, { dot: true, nocase: true }) : undefined;

  const entries: NoteEntry[] = [];
  for (const rel of walkNotes(vault)) {
    if (!isUnderPrefix(rel, prefix)) continue;
    if (globMatch && !globMatch(rel)) continue;

    const abs = path.join(vault.path, ...rel.split("/"));
    let stat;
    try {
      stat = statSync(abs);
    } catch {
      continue; // vanished between walk and stat
    }
    if (since !== undefined && stat.mtimeMs < since) continue;

    if (opts.tag) {
      try {
        if (!hasTag(parseNote(readFileSync(abs, "utf8")).tags, opts.tag)) continue;
      } catch {
        continue;
      }
    }

    entries.push({
      path: rel,
      title: path.posix.basename(rel).replace(/\.md$/i, ""),
      modified: stat.mtime.toISOString(),
      size: stat.size,
    });
  }

  if (opts.sort === "modified") {
    entries.sort((a, b) => b.modified.localeCompare(a.modified) || a.path.localeCompare(b.path));
  }

  const limit = Math.min(Math.max(opts.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const offset = Math.max(opts.offset ?? 0, 0);
  const page = entries.slice(offset, offset + limit);
  const result: ListNotesResult = { total: entries.length, offset, notes: page };
  if (offset + limit < entries.length) result.nextOffset = offset + limit;
  return result;
}
