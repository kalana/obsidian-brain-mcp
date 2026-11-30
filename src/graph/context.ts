import { readFileSync } from "node:fs";
import path from "node:path";
import type { VaultConfig } from "../config/index.js";

export const MAX_CONTEXT_CHARS = 300;

/** Key used by loadLineContexts results. */
export const contextKey = (notePath: string, line: number): string => `${notePath}:${line}`;

/**
 * Reads the text of the requested lines (1-based) from vault notes, one file read per note.
 * Lines are trimmed and capped at MAX_CONTEXT_CHARS (with a trailing "…"). Notes that cannot
 * be read (e.g. deleted since indexing) and lines past the end of a file are simply absent
 * from the result.
 */
export function loadLineContexts(
  vault: Pick<VaultConfig, "path">,
  wanted: Map<string, Set<number>>,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const [rel, lineNos] of wanted) {
    let lines: string[];
    try {
      const raw = readFileSync(path.join(vault.path, ...rel.split("/")), "utf8");
      lines = (raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw).split("\n");
    } catch {
      continue;
    }
    for (const n of lineNos) {
      const line = lines[n - 1];
      if (line === undefined) continue;
      const text = line.replace(/\r$/, "").trim();
      out.set(
        contextKey(rel, n),
        text.length > MAX_CONTEXT_CHARS ? `${text.slice(0, MAX_CONTEXT_CHARS)}…` : text,
      );
    }
  }
  return out;
}
