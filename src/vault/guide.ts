import type { VaultConfig } from "../config/index.js";
import { readGuideFile, tailLines, type GuideFile, type ReadGuideOptions } from "./guide-io.js";
import { PathError } from "./paths.js";

export const DEFAULT_LOG_LINES = 20;
export const MAX_LOG_LINES = 200;

export interface GuideDeps {
  readGuideFile: (vault: VaultConfig, rel: string, opts?: ReadGuideOptions) => GuideFile | null;
  tailLines: (content: string, n: number) => string;
}

export const defaultGuideDeps: GuideDeps = { readGuideFile, tailLines };

export interface VaultGuide {
  vault: string;
  description: string;
  /** Guide files that exist, in configured order. */
  files: GuideFile[];
  /** Configured guide files that could not be served, with the reason. */
  missing: { path: string; reason: string }[];
  /** Most recent lines of the vault's log file, when it has one. */
  log_tail?: { path: string; lines_requested: number; content: string; truncated: boolean };
  readonly_globs: string[];
}

export interface GuideOptions {
  logLines?: number;
}

function tryRead(
  deps: GuideDeps,
  vault: VaultConfig,
  rel: string,
  opts?: ReadGuideOptions,
): { file: GuideFile } | { reason: string } {
  try {
    const file = deps.readGuideFile(vault, rel, opts);
    return file ? { file } : { reason: "file does not exist" };
  } catch (err) {
    if (err instanceof PathError) return { reason: err.message };
    throw err;
  }
}

/**
 * The main workflow behind get_vault_guide: collect the vault's own instructions (its
 * configured guide files, e.g. CLAUDE.md / index.md) plus the tail of its log, so an agent can
 * learn the vault's conventions before writing. Low-level IO is injectable for testing.
 */
export function getVaultGuide(
  vault: VaultConfig,
  opts: GuideOptions = {},
  deps: GuideDeps = defaultGuideDeps,
): VaultGuide {
  const files: GuideFile[] = [];
  const missing: VaultGuide["missing"] = [];

  for (const rel of vault.guideFiles) {
    const result = tryRead(deps, vault, rel);
    if ("file" in result) files.push(result.file);
    else missing.push({ path: rel, reason: result.reason });
  }

  const guide: VaultGuide = {
    vault: vault.name,
    description: vault.description,
    files,
    missing,
    readonly_globs: vault.readonly,
  };

  const lines = Math.min(Math.max(opts.logLines ?? DEFAULT_LOG_LINES, 0), MAX_LOG_LINES);
  if (vault.logFile && lines > 0) {
    const alreadyServed = files.some((f) => f.path.toLowerCase() === vault.logFile!.toLowerCase());
    if (!alreadyServed) {
      const result = tryRead(deps, vault, vault.logFile, { from: "end" });
      if ("file" in result) {
        guide.log_tail = {
          path: result.file.path,
          lines_requested: lines,
          content: deps.tailLines(result.file.content, lines),
          truncated: result.file.truncated,
        };
      }
    }
  }
  return guide;
}
