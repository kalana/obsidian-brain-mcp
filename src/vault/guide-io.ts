import { closeSync, openSync, readSync, statSync } from "node:fs";
import type { VaultConfig } from "../config/index.js";
import { PathError, resolveVaultPath } from "./paths.js";

export interface GuideFile {
  /** Forward-slash path relative to the vault root. */
  path: string;
  content: string;
  /** True when the file was cut at the size cap. */
  truncated: boolean;
}

export interface ReadGuideOptions {
  /**
   * Which part to keep when the file exceeds MAX_GUIDE_BYTES: "start" (default; right for
   * instructions) or "end" (right for logs, whose newest entries are last).
   */
  from?: "start" | "end";
}

/** Largest guide file returned in full; bigger files are truncated. */
export const MAX_GUIDE_BYTES = 200 * 1024;

const REPLACEMENT_CHAR = "�";

function readRange(abs: string, position: number, length: number): Buffer {
  const fd = openSync(abs, "r");
  try {
    const buf = Buffer.alloc(length);
    const read = readSync(fd, buf, 0, length, position);
    return buf.subarray(0, read);
  } finally {
    closeSync(fd);
  }
}

/**
 * Reads one guide file through the path-safety layer (read access), as UTF-8 without a BOM.
 * Files over MAX_GUIDE_BYTES are truncated; a partial character or (when keeping the end)
 * a partial first line is dropped so the text stays clean.
 * Returns null when the file does not exist; throws PathError for ignored/outside/folder paths.
 */
export function readGuideFile(
  vault: VaultConfig,
  rel: string,
  opts: ReadGuideOptions = {},
): GuideFile | null {
  const resolved = resolveVaultPath(vault, rel);
  if (!resolved.exists) return null;

  const stat = statSync(resolved.abs);
  if (!stat.isFile()) {
    throw new PathError("INVALID_PATH", `"${rel}" is a folder, not a file.`);
  }

  const truncated = stat.size > MAX_GUIDE_BYTES;
  let content: string;
  if (!truncated) {
    content = readRange(resolved.abs, 0, stat.size).toString("utf8");
  } else if (opts.from === "end") {
    content = readRange(resolved.abs, stat.size - MAX_GUIDE_BYTES, MAX_GUIDE_BYTES).toString(
      "utf8",
    );
    // We landed mid-file: drop the leading partial character and partial line.
    content = content.replace(new RegExp(`^${REPLACEMENT_CHAR}+`), "");
    const firstBreak = content.indexOf("\n");
    content = firstBreak >= 0 ? content.slice(firstBreak + 1) : content;
  } else {
    content = readRange(resolved.abs, 0, MAX_GUIDE_BYTES).toString("utf8");
    content = content.replace(new RegExp(`${REPLACEMENT_CHAR}+$`), ""); // split character
  }
  if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);

  return { path: resolved.rel, content, truncated };
}

/**
 * The last `n` lines of `content` (trailing blank lines ignored; n <= 0 gives ""),
 * joined with "\n". Handles \r\n and a missing final newline.
 */
export function tailLines(content: string, n: number): string {
  if (n <= 0) return "";
  const lines = content.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  if (lines.length === 1 && lines[0] === "") return "";
  return lines.slice(-n).join("\n");
}
