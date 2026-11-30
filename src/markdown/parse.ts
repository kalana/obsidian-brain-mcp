import { parse as parseYaml } from "yaml";

export interface Heading {
  /** 1-6 */
  level: number;
  text: string;
  /** 1-based line number in the full file (frontmatter included). */
  line: number;
}

export interface WikiLink {
  /** The link exactly as written, e.g. `![[Note#Head|alias]]`. */
  raw: string;
  /** Note name or path as written; "" for same-note links like `[[#Heading]]`. */
  target: string;
  heading?: string;
  block?: string;
  alias?: string;
  /** True for `![[...]]` embeds. */
  embed: boolean;
  /** 1-based line number in the full file. */
  line: number;
}

export interface ParsedNote {
  hasFrontmatter: boolean;
  /** Parsed YAML mapping; `{}` when absent, empty or invalid. */
  frontmatter: Record<string, unknown>;
  /** Set when a frontmatter block exists but could not be used. */
  frontmatterError?: string;
  /** Everything after the frontmatter block (or the whole file when there is none). */
  body: string;
  /** 1-based line of the first body line in the full file. */
  bodyStartLine: number;
  headings: Heading[];
  links: WikiLink[];
  /** Frontmatter tags then inline tags, without '#', de-duplicated case-insensitively. */
  tags: string[];
  /** Values of frontmatter `aliases` / `alias`. */
  aliases: string[];
}

/** Pulls the YAML block off the top of a file. */
function splitFrontmatter(lines: string[]): {
  raw?: string;
  endIndex: number; // index of the first body line
} {
  const strip = (s: string): string => s.replace(/\r$/, "");
  if (lines.length === 0 || strip(lines[0]!).trimEnd() !== "---") return { endIndex: 0 };
  for (let i = 1; i < lines.length; i++) {
    const t = strip(lines[i]!).trimEnd();
    if (t === "---" || t === "...") {
      return { raw: lines.slice(1, i).map(strip).join("\n"), endIndex: i + 1 };
    }
  }
  return { endIndex: 0 }; // unterminated: treat the whole file as body
}

function toStringList(value: unknown): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) {
    return value
      .filter((v) => typeof v === "string" || typeof v === "number")
      .map((v) => String(v).trim())
      .filter(Boolean);
  }
  if (typeof value === "string" || typeof value === "number") {
    return String(value)
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#/, "");
}

const WIKILINK_RE = /(!?)\[\[([^[\]\n]+?)\]\]/g;
// A tag starts at line start / after whitespace or an opening bracket, comma or semicolon.
// Pure-number "tags" like #2024 are not tags (filtered after matching).
const TAG_RE = /(?<=^|[\s(,;])#([\p{L}\p{N}_/-]+)/gu;
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const INLINE_CODE_RE = /(`+)(?!`)(.+?)(?<!`)\1(?!`)/g;

function blank(s: string): string {
  return " ".repeat(s.length);
}

function parseWikiLinkInner(
  inner: string,
): Pick<WikiLink, "target" | "heading" | "block" | "alias"> {
  // `\|` is how Obsidian writes the alias separator inside tables.
  const pipe = inner.search(/\\?\|/);
  let linkPart = inner;
  let alias: string | undefined;
  if (pipe >= 0) {
    linkPart = inner.slice(0, pipe);
    alias = inner.slice(inner.indexOf("|", pipe) + 1).trim();
  }
  const hash = linkPart.indexOf("#");
  let target = linkPart;
  let heading: string | undefined;
  let block: string | undefined;
  if (hash >= 0) {
    target = linkPart.slice(0, hash);
    const rest = linkPart.slice(hash + 1);
    if (rest.startsWith("^")) {
      block = rest.slice(1).trim();
    } else {
      const caret = rest.indexOf("#^");
      if (caret >= 0) {
        heading = rest.slice(0, caret).trim();
        block = rest.slice(caret + 2).trim();
      } else {
        heading = rest.trim();
      }
    }
  }
  const out: ReturnType<typeof parseWikiLinkInner> = { target: target.trim() };
  if (heading) out.heading = heading;
  if (block) out.block = block;
  if (alias) out.alias = alias;
  return out;
}

/**
 * Extracts `[[wikilinks]]` and `![[embeds]]` from a single line of text (no code masking is
 * applied here). Escaped brackets (`\\[[x]]`) are skipped. Exported so callers can scan
 * frontmatter lines, which Obsidian also treats as links.
 */
export function extractWikiLinks(text: string, line: number): WikiLink[] {
  const out: WikiLink[] = [];
  for (const m of text.matchAll(WIKILINK_RE)) {
    const idx = m.index!;
    if (idx > 0 && text[idx - 1] === "\\") continue; // escaped
    out.push({ raw: m[0], ...parseWikiLinkInner(m[2]!), embed: m[1] === "!", line });
  }
  return out;
}

/**
 * Parses an Obsidian-flavoured markdown note. Pure and tolerant: malformed input never throws;
 * problems are reported through `frontmatterError`. Links, tags and headings inside fenced code
 * blocks and inline code are ignored. Markdown-style links `[t](x.md)` are not extracted (yet).
 */
export function parseNote(content: string): ParsedNote {
  const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const lines = text.split("\n");
  const fm = splitFrontmatter(lines);

  let frontmatter: Record<string, unknown> = {};
  let frontmatterError: string | undefined;
  const hasFrontmatter = fm.raw !== undefined;
  if (fm.raw !== undefined) {
    try {
      const value: unknown = parseYaml(fm.raw);
      if (value == null) frontmatter = {};
      else if (typeof value === "object" && !Array.isArray(value)) {
        frontmatter = value as Record<string, unknown>;
      } else frontmatterError = "Frontmatter is not a YAML mapping.";
    } catch (err) {
      frontmatterError = `Invalid YAML in frontmatter: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`;
    }
  }

  const bodyLines = lines.slice(fm.endIndex);
  const bodyStartLine = fm.endIndex + 1;
  const headings: Heading[] = [];
  const links: WikiLink[] = [];
  const inlineTags: string[] = [];

  let fence: { char: string; length: number } | null = null;
  bodyLines.forEach((rawLine, i) => {
    const line = rawLine.replace(/\r$/, "");
    const lineNo = bodyStartLine + i;

    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length) fence = null;
      return;
    }
    const open = FENCE_OPEN_RE.exec(line);
    if (open && !(open[1]![0] === "`" && open[2]!.includes("`"))) {
      fence = { char: open[1]![0]!, length: open[1]!.length };
      return;
    }

    const heading = HEADING_RE.exec(line);
    if (heading && heading[2]!.trim()) {
      headings.push({ level: heading[1]!.length, text: heading[2]!.trim(), line: lineNo });
    }

    const noCode = line.replace(INLINE_CODE_RE, blank);

    links.push(...extractWikiLinks(noCode, lineNo));

    const noLinks = noCode.replace(WIKILINK_RE, blank);
    if (!heading) {
      for (const m of noLinks.matchAll(TAG_RE)) {
        if (/\D/.test(m[1]!)) inlineTags.push(m[1]!);
      }
    }
  });

  const tags: string[] = [];
  const seen = new Set<string>();
  for (const t of [
    ...toStringList(frontmatter.tags),
    ...toStringList(frontmatter.tag),
    ...inlineTags,
  ].map(normalizeTag)) {
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      tags.push(t);
    }
  }

  const aliases = [...toStringList(frontmatter.aliases), ...toStringList(frontmatter.alias)];

  const result: ParsedNote = {
    hasFrontmatter,
    frontmatter,
    body: bodyLines.join("\n"),
    bodyStartLine,
    headings,
    links,
    tags,
    aliases,
  };

  if (frontmatterError) result.frontmatterError = frontmatterError;
  return result;
}
