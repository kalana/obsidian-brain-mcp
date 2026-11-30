import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { VaultConfig } from "../config/index.js";
import { extractWikiLinks, parseNote, type WikiLink } from "../markdown/index.js";
import { walkNotes } from "../vault/walk.js";

export type LinkKind = "note" | "attachment" | "broken";

export interface ResolvedLink {
  /** Note containing the link (vault-relative path). */
  source: string;
  /** Where in the note the link was written. */
  location: "body" | "frontmatter";
  /** 1-based line in the file. */
  line: number;
  embed: boolean;
  /** Target text as written, without heading/block/alias. "" for same-note links. */
  target: string;
  heading?: string;
  block?: string;
  alias?: string;
  /** note: resolved to a note; attachment: non-markdown file (existence not checked); broken: no match. */
  kind: LinkKind;
  /** Target note path for kind "note"; null otherwise. */
  resolved: string | null;
  /** Other notes the link could have meant, when the target name is not unique. */
  ambiguous?: string[];
}

export interface LinkResolution {
  kind: LinkKind;
  resolved: string | null;
  ambiguous?: string[];
}

export type NameLookup =
  | { status: "found"; path: string; via: "path" | "alias" }
  | { status: "ambiguous"; candidates: string[] }
  | { status: "not_found" };

export interface RefreshStats {
  added: number;
  changed: number;
  removed: number;
}

interface NoteRecord {
  path: string;
  title: string;
  aliases: string[];
  mtimeMs: number;
  size: number;
  links: (WikiLink & { location: "body" | "frontmatter" })[];
}

const norm = (s: string): string => s.normalize("NFC").toLowerCase();
const stripMd = (s: string): string => s.replace(/\.md$/i, "");
const dirOf = (p: string): string => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const depthOf = (p: string): number => p.split("/").length;

/** Non-markdown targets such as `diagram.png` or `paper.pdf`. */
// The extension must contain a letter so "Note v1.2" is not mistaken for a file.
const ATTACHMENT_EXT = /\.(?!md$)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{1,8}$/i;

function pushUnique<K>(map: Map<K, string[]>, key: K, value: string): void {
  const list = map.get(key);
  if (!list) map.set(key, [value]);
  else if (!list.includes(value)) list.push(value);
}

/**
 * In-memory index of one vault's notes, aliases and links, with Obsidian-compatible link
 * resolution. `refresh()` re-reads only files whose mtime or size changed.
 *
 * Resolution rules:
 *  - Links resolve by file name or by any trailing part of the path (`[[folder/Note]]`),
 *    ignoring case, Unicode composition and the `.md` extension. Frontmatter aliases are NOT
 *    used for links (same as Obsidian) but ARE used by `lookupName`, for agents.
 *  - Ambiguous link targets are resolved like Obsidian does (same folder as the source, then
 *    shortest path, then alphabetical) and the alternatives are reported in `ambiguous`.
 *  - Wikilinks in frontmatter values (e.g. `parent: "[[Topics]]"`) count as links.
 */
export class LinkIndex {
  private records = new Map<string, NoteRecord>();
  private bySuffix = new Map<string, string[]>();
  private byAlias = new Map<string, string[]>();
  private outgoingMap?: Map<string, ResolvedLink[]>;
  private incomingMap?: Map<string, ResolvedLink[]>;

  constructor(private readonly vault: Pick<VaultConfig, "path" | "ignore">) {}

  /** Syncs the index with the files on disk. Cheap when nothing changed. */
  refresh(): RefreshStats {
    const stats: RefreshStats = { added: 0, changed: 0, removed: 0 };
    const present = new Set<string>();

    for (const rel of walkNotes(this.vault)) {
      const abs = path.join(this.vault.path, ...rel.split("/"));
      let stat;
      try {
        stat = statSync(abs);
      } catch {
        continue;
      }
      present.add(rel);
      const existing = this.records.get(rel);
      if (existing && existing.mtimeMs === stat.mtimeMs && existing.size === stat.size) continue;

      let text: string;
      try {
        text = readFileSync(abs, "utf8");
      } catch {
        present.delete(rel);
        continue;
      }
      this.records.set(rel, this.buildRecord(rel, text, stat.mtimeMs, stat.size));
      if (existing) stats.changed++;
      else stats.added++;
    }

    for (const rel of [...this.records.keys()]) {
      if (!present.has(rel)) {
        this.records.delete(rel);
        stats.removed++;
      }
    }

    if (stats.added || stats.changed || stats.removed) {
      this.rebuildLookups();
      this.outgoingMap = undefined;
      this.incomingMap = undefined;
    }
    return stats;
  }

  private buildRecord(rel: string, text: string, mtimeMs: number, size: number): NoteRecord {
    const parsed = parseNote(text);
    const links: NoteRecord["links"] = parsed.links.map((l) => ({ ...l, location: "body" }));

    if (parsed.hasFrontmatter) {
      // Frontmatter content sits between the opening and closing '---' lines.
      const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split("\n");
      for (let i = 1; i <= parsed.bodyStartLine - 3; i++) {
        for (const l of extractWikiLinks((lines[i] ?? "").replace(/\r$/, ""), i + 1)) {
          links.push({ ...l, location: "frontmatter" });
        }
      }
    }

    return {
      path: rel,
      title: path.posix.basename(rel).replace(/\.md$/i, ""),
      aliases: parsed.aliases,
      mtimeMs,
      size,
      links,
    };
  }

  private rebuildLookups(): void {
    this.bySuffix = new Map();
    this.byAlias = new Map();
    for (const rec of [...this.records.values()].sort((a, b) => a.path.localeCompare(b.path))) {
      const segments = stripMd(rec.path).split("/");
      for (let i = 0; i < segments.length; i++) {
        pushUnique(this.bySuffix, norm(segments.slice(i).join("/")), rec.path);
      }
      for (const alias of rec.aliases) pushUnique(this.byAlias, norm(alias), rec.path);
    }
  }

  get noteCount(): number {
    return this.records.size;
  }

  /** All indexed note paths, sorted. */
  paths(): string[] {
    return [...this.records.keys()].sort();
  }

  has(notePath: string): boolean {
    return this.records.has(notePath);
  }

  /**
   * Finds a note by title, partial path or alias, for agents asking "which note is X?".
   * Never guesses: several matches are reported as ambiguous. File/path matches beat aliases.
   */
  lookupName(name: string): NameLookup {
    const key = norm(stripMd(name.trim().replace(/\\/g, "/").replace(/^\/+/, "")));
    if (!key) return { status: "not_found" };

    const byPath = this.bySuffix.get(key) ?? [];
    if (byPath.length > 0) {
      const exact = byPath.filter((p) => norm(stripMd(p)) === key);
      const pick = exact.length > 0 ? exact : byPath;
      return pick.length === 1
        ? { status: "found", path: pick[0]!, via: "path" }
        : { status: "ambiguous", candidates: [...pick] };
    }
    const byAlias = this.byAlias.get(key) ?? [];
    if (byAlias.length === 1) return { status: "found", path: byAlias[0]!, via: "alias" };
    if (byAlias.length > 1) return { status: "ambiguous", candidates: [...byAlias] };
    return { status: "not_found" };
  }

  /** Resolves a wikilink target as written (without #heading or |alias) from a source note. */
  resolveLink(target: string, from?: string): LinkResolution {
    const cleaned = target.trim().replace(/\\/g, "/").replace(/^\/+/, "");
    if (cleaned === "") {
      return from && this.records.has(from)
        ? { kind: "note", resolved: from }
        : { kind: "broken", resolved: null };
    }

    const key = norm(stripMd(cleaned));
    const candidates = this.bySuffix.get(key) ?? [];
    if (candidates.length > 0) {
      const exact = candidates.filter((p) => norm(stripMd(p)) === key);
      const pool = exact.length > 0 ? exact : candidates;
      const ranked = [...pool].sort((a, b) => {
        const sameA = from !== undefined && dirOf(a) === dirOf(from) ? 0 : 1;
        const sameB = from !== undefined && dirOf(b) === dirOf(from) ? 0 : 1;
        return sameA - sameB || depthOf(a) - depthOf(b) || a.localeCompare(b);
      });
      const result: LinkResolution = { kind: "note", resolved: ranked[0]! };
      if (ranked.length > 1) result.ambiguous = ranked;
      return result;
    }
    if (ATTACHMENT_EXT.test(cleaned)) return { kind: "attachment", resolved: null };
    return { kind: "broken", resolved: null };
  }

  private edges(): { out: Map<string, ResolvedLink[]>; inc: Map<string, ResolvedLink[]> } {
    if (!this.outgoingMap || !this.incomingMap) {
      const out = new Map<string, ResolvedLink[]>();
      const inc = new Map<string, ResolvedLink[]>();
      for (const rec of [...this.records.values()].sort((a, b) => a.path.localeCompare(b.path))) {
        const list: ResolvedLink[] = [];
        for (const l of rec.links) {
          const res = this.resolveLink(l.target, rec.path);
          const link: ResolvedLink = {
            source: rec.path,
            location: l.location,
            line: l.line,
            embed: l.embed,
            target: l.target,
            ...(l.heading ? { heading: l.heading } : {}),
            ...(l.block ? { block: l.block } : {}),
            ...(l.alias ? { alias: l.alias } : {}),
            kind: res.kind,
            resolved: res.resolved,
            ...(res.ambiguous ? { ambiguous: res.ambiguous } : {}),
          };
          list.push(link);
          if (link.resolved) {
            const bucket = inc.get(link.resolved);
            if (bucket) bucket.push(link);
            else inc.set(link.resolved, [link]);
          }
        }
        out.set(rec.path, list);
      }
      this.outgoingMap = out;
      this.incomingMap = inc;
    }
    return { out: this.outgoingMap, inc: this.incomingMap };
  }

  /** Links written in `notePath`, resolved, in file order (frontmatter before body). */
  outgoing(notePath: string): ResolvedLink[] {
    const list = this.edges().out.get(notePath) ?? [];
    return [...list].sort(
      (a, b) =>
        (a.location === b.location ? 0 : a.location === "frontmatter" ? -1 : 1) || a.line - b.line,
    );
  }

  /** Links in other notes that resolve to `notePath` (self-links excluded). */
  backlinks(notePath: string): ResolvedLink[] {
    return (this.edges().inc.get(notePath) ?? []).filter((l) => l.source !== notePath);
  }

  /** Every resolved link in the vault. */
  allLinks(): ResolvedLink[] {
    return [...this.edges().out.values()].flat();
  }
}

const cache = new Map<string, LinkIndex>();

/** Shared, freshly refreshed index for a vault (one per vault root path). */
export function getLinkIndex(vault: Pick<VaultConfig, "path" | "ignore">): LinkIndex {
  let index = cache.get(vault.path);
  if (!index) {
    index = new LinkIndex(vault);
    cache.set(vault.path, index);
  }
  index.refresh();
  return index;
}
