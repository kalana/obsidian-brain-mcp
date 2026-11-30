import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { VaultConfig } from "../config/index.js";
import { parseNote, type Heading, type WikiLink } from "../markdown/index.js";
import { hashContent } from "./hash.js";
import { PathError } from "./paths.js";
import { resolveNoteRef } from "./resolve.js";

export const MAX_NOTE_BYTES = 5 * 1024 * 1024;

export interface ReadNoteOptions {
  path?: string;
  name?: string;
  /** Return only this heading's section (heading line through the line before the next heading of the same or higher level). */
  section?: string;
  /** Which match to use when the heading text occurs more than once (1-based). */
  occurrence?: number;
  frontmatterOnly?: boolean;
}

export interface SectionInfo {
  heading: string;
  level: number;
  start_line: number;
  end_line: number;
}

export interface NoteContent {
  path: string;
  title: string;
  /** SHA-256 of the whole file; pass back as expected_hash when editing. */
  hash: string;
  modified: string;
  size: number;
  frontmatter: Record<string, unknown>;
  frontmatter_error?: string;
  tags: string[];
  aliases: string[];
  headings: Heading[];
  links: Omit<WikiLink, "raw">[];
  /** Whole body, or just the section when `section` is given. Absent for frontmatterOnly. */
  body?: string;
  section?: SectionInfo;
}

function extractSection(
  lines: string[],
  headings: Heading[],
  wanted: string,
  occurrence: number | undefined,
): { text: string; info: SectionInfo } {
  const key = wanted
    .trim()
    .replace(/^#+\s*/, "")
    .toLowerCase();

  const matches = headings.filter((h) => h.text.toLowerCase() === key);

  if (matches.length === 0) {
    const available =
      headings.map((h) => `"${h.text}"`).join(", ") || "(this note has no headings)";
    throw new PathError(
      "NOT_FOUND",
      `No heading "${wanted}". Headings in this note: ${available}.`,
    );
  }

  if (matches.length > 1 && occurrence === undefined) {
    const where = matches.map((h, i) => `#${i + 1} at line ${h.line}`).join(", ");
    throw new PathError(
      "AMBIGUOUS",
      `Heading "${wanted}" occurs ${matches.length} times (${where}). Pass section_occurrence to choose one.`,
    );
  }

  const idx = (occurrence ?? 1) - 1;
  const target = matches[idx];
  if (!target) {
    throw new PathError(
      "NOT_FOUND",
      `Heading "${wanted}" has only ${matches.length} occurrence(s); section_occurrence ${occurrence} is out of range.`,
    );
  }

  const after = headings.find((h) => h.line > target.line && h.level <= target.level);
  const endLine = after ? after.line - 1 : lines.length;

  return {
    text: lines.slice(target.line - 1, endLine).join("\n"),
    info: { heading: target.text, level: target.level, start_line: target.line, end_line: endLine },
  };
}

export function readNote(vault: VaultConfig, opts: ReadNoteOptions): NoteContent {
  const note = resolveNoteRef(vault, opts);

  const stat = statSync(note.abs);
  if (stat.size > MAX_NOTE_BYTES) {
    throw new PathError(
      "INVALID_PATH",
      `"${note.rel}" is ${stat.size} bytes, over the ${MAX_NOTE_BYTES}-byte read limit.`,
    );
  }
  const buffer = readFileSync(note.abs);
  const text = buffer.toString("utf8");
  const parsed = parseNote(text);

  const out: NoteContent = {
    path: note.rel,
    title: path.posix.basename(note.rel).replace(/\.md$/i, ""),
    hash: hashContent(buffer),
    modified: stat.mtime.toISOString(),
    size: stat.size,
    frontmatter: parsed.frontmatter,
    tags: parsed.tags,
    aliases: parsed.aliases,
    headings: parsed.headings,
    links: parsed.links.map((l) => {
      const copy: Partial<WikiLink> = { ...l };
      delete copy.raw;
      return copy as Omit<WikiLink, "raw">;
    }),
  };
  if (parsed.frontmatterError) out.frontmatter_error = parsed.frontmatterError;

  if (opts.frontmatterOnly) return out;

  if (opts.section !== undefined) {
    const withoutBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    const { text: sectionText, info } = extractSection(
      withoutBom.split("\n"),
      parsed.headings,
      opts.section,
      opts.occurrence,
    );
    out.body = sectionText;
    out.section = info;
  } else {
    out.body = parsed.body;
  }
  return out;
}
