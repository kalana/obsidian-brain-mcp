import { statSync } from "node:fs";
import type { VaultConfig } from "../config/index.js";
import { PathError, resolveVaultPath } from "./paths.js";
import { getLinkIndex } from "../graph/index.js";

export interface ResolvedNote {
  abs: string;
  /** Forward-slash path relative to the vault root, with the .md extension. */
  rel: string;
}

// Resolves a vault-relative path (the `.md` extension is optional) to an existing note.
export function resolveNoteByPath(vault: VaultConfig, input: string): ResolvedNote {
  let resolved = resolveVaultPath(vault, input);
  if (!resolved.exists && !/\.md$/i.test(input)) {
    const withExt = resolveVaultPath(vault, `${input}.md`);
    if (withExt.exists) resolved = withExt;
  }

  if (!resolved.exists) {
    throw new PathError(
      "NOT_FOUND",
      `No note at "${input}". Use list_notes to browse, or pass \`name\` to look a note up by its title.`,
    );
  }
  if (!statSync(resolved.abs).isFile()) {
    throw new PathError("INVALID_PATH", `"${input}" is a folder, not a note.`);
  }
  if (!/\.md$/i.test(resolved.rel)) {
    throw new PathError("INVALID_PATH", `"${input}" is not a markdown note (.md).`);
  }
  return { abs: resolved.abs, rel: resolved.rel };
}

/**
 * Looks a note up by title, partial path (`folder/Note`) or frontmatter alias, ignoring case and
 * the `.md` extension. File/path matches beat aliases. Never guesses: several matches raise
 * AMBIGUOUS with the candidate paths.
 */
export function resolveNoteByName(vault: VaultConfig, name: string): ResolvedNote {
  if (!name.trim()) throw new PathError("INVALID_PATH", "Note name is empty.");

  const lookup = getLinkIndex(vault).lookupName(name);
  if (lookup.status === "not_found") {
    throw new PathError(
      "NOT_FOUND",
      `No note named "${name}" in vault "${vault.name}" (file names, paths and aliases were checked). ` +
        "Try search, or list_notes to browse.",
    );
  }
  if (lookup.status === "ambiguous") {
    throw new PathError(
      "AMBIGUOUS",
      `"${name}" matches ${lookup.candidates.length} notes: ${lookup.candidates.map((m) => `"${m}"`).join(", ")}. ` +
        "Retry with one of these full paths.",
    );
  }
  return resolveNoteByPath(vault, lookup.path);
}

/** Resolves a note given as exactly one of `path` or `name` (what most tools accept). */
export function resolveNoteRef(
  vault: VaultConfig,
  ref: { path?: string; name?: string },
): ResolvedNote {
  if ((ref.path === undefined) === (ref.name === undefined)) {
    throw new PathError("INVALID_PATH", "Provide exactly one of `path` or `name`.");
  }
  return ref.path !== undefined
    ? resolveNoteByPath(vault, ref.path)
    : resolveNoteByName(vault, ref.name!);
}
