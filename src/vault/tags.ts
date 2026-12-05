import { readFileSync } from "node:fs";
import path from "node:path";
import type { VaultConfig } from "../config/index.js";
import { parseNote } from "../markdown/index.js";
import { resolveFolderPrefix, isUnderPrefix } from "./folder.js";
import { walkNotes } from "./walk.js";

export interface TagCount {
  /** Tag as written in the first note that uses it (without '#'). */
  tag: string;
  /** Number of notes carrying the tag (frontmatter or inline). */
  notes: number;
}

export interface ListTagsOptions {
  /** Only count notes under this folder (relative to the vault root). */
  folder?: string;
  /** Drop tags used by fewer notes than this. Default 1. */
  minCount?: number;
  limit?: number;
  offset?: number;
}

export interface ListTagsResult {
  /** Distinct tags (case-insensitive) before pagination and `minCount`. Not the same as `tags.length`. */
  total: number;
  offset: number;
  tags: TagCount[];
  nextOffset?: number;
}

export const DEFAULT_TAG_LIMIT = 200;
export const MAX_TAG_LIMIT = 1000;

/**
 * Counts how many notes carry each tag. Tags are compared case-insensitively, the way Obsidian
 * does. Results are sorted by count (descending), then by tag name. Notes that cannot be read
 * are skipped.
 */
export function listTags(vault: VaultConfig, opts: ListTagsOptions = {}): ListTagsResult {
  const prefix = resolveFolderPrefix(vault, opts.folder);
  const counts = new Map<string, TagCount>();

  for (const rel of walkNotes(vault)) {
    if (!isUnderPrefix(rel, prefix)) continue;
    let tags: string[];
    try {
      tags = parseNote(readFileSync(path.join(vault.path, ...rel.split("/")), "utf8")).tags;
    } catch {
      continue;
    }
    for (const tag of tags) {
      const key = tag.toLowerCase();
      const entry = counts.get(key);
      if (entry) entry.notes += 1;
      else counts.set(key, { tag, notes: 1 });
    }
  }

  const minCount = Math.max(opts.minCount ?? 1, 1);
  const all = [...counts.values()]
    .filter((t) => t.notes >= minCount)
    .sort((a, b) => b.notes - a.notes || a.tag.localeCompare(b.tag));

  const limit = Math.min(Math.max(opts.limit ?? DEFAULT_TAG_LIMIT, 1), MAX_TAG_LIMIT);
  const offset = Math.max(opts.offset ?? 0, 0);
  const result: ListTagsResult = {
    total: all.length,
    offset,
    tags: all.slice(offset, offset + limit),
  };
  if (offset + limit < all.length) result.nextOffset = offset + limit;
  return result;
}
