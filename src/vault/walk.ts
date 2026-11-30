import { readdirSync } from "node:fs";
import path from "node:path";
import picomatch from "picomatch";
import type { VaultConfig } from "../config/index.js";

export const NOTE_EXTENSION = ".md";

// nocase: macOS/Windows filesystems are case-insensitive, so ".OBSIDIAN" must hit ".obsidian/**".
const MATCH_OPTS = { dot: true, nocase: true } as const;

/** Compiles vault ignore globs (relative, forward-slash paths) into a predicate. */
export function createIgnoreMatcher(globs: readonly string[]): (relPath: string) => boolean {
  if (globs.length === 0) return () => false;
  const isMatch = picomatch([...globs], MATCH_OPTS);
  return (relPath) => isMatch(relPath);
}

/** Converts an OS path relative to the vault root into a forward-slash relative path. */
export function toPosix(relPath: string): string {
  return relPath.split(path.sep).join("/");
}

/**
 * Lists every markdown note in the vault as forward-slash paths relative to the vault root,
 * skipping ignored paths. Symlinks are not followed. Sorted for stable output.
 */
export function walkNotes(vault: Pick<VaultConfig, "path" | "ignore">): string[] {
  const ignored = createIgnoreMatcher(vault.ignore);
  const notes: string[] = [];

  const visit = (absDir: string, relDir: string): void => {
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        // Probe with a child path so globs like "raw/**" prune the directory itself.
        if (ignored(rel) || ignored(`${rel}/x`)) continue;
        visit(path.join(absDir, entry.name), rel);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(NOTE_EXTENSION)) {
        if (!ignored(rel)) notes.push(rel);
      }
    }
  };

  visit(vault.path, "");
  return notes.sort();
}
