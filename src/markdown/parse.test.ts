import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseNote } from "./parse.js";

const fixture = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(`../../test/fixtures/vault/${rel}`, import.meta.url)), "utf8");

describe("frontmatter", () => {
  it("parses a mapping and reports body offsets", () => {
    const n = parseNote("---\ntitle: Hi\nn: 2\n---\n# Body\n");
    expect(n.hasFrontmatter).toBe(true);
    expect(n.frontmatter).toEqual({ title: "Hi", n: 2 });
    expect(n.body).toBe("# Body\n");
    expect(n.bodyStartLine).toBe(5);
    expect(n.headings).toEqual([{ level: 1, text: "Body", line: 5 }]);
  });

  it.each([
    ["empty block", "---\n---\nText"],
    ["empty block with blank line", "---\n\n---\nText"],
  ])("handles %s", (_n, src) => {
    const n = parseNote(src);
    expect(n.hasFrontmatter).toBe(true);
    expect(n.frontmatter).toEqual({});
    expect(n.frontmatterError).toBeUndefined();
    expect(n.body).toBe("Text");
  });

  it("treats a file without frontmatter as all body", () => {
    const n = parseNote("# Title\n\ntext");
    expect(n.hasFrontmatter).toBe(false);
    expect(n.bodyStartLine).toBe(1);
    expect(n.body).toBe("# Title\n\ntext");
  });

  it("does not treat a '---' later in the file or an unterminated block as frontmatter", () => {
    expect(parseNote("text\n---\na: 1\n---\n").hasFrontmatter).toBe(false);
    const open = parseNote("---\na: 1\nno end");
    expect(open.hasFrontmatter).toBe(false);
    expect(open.body).toBe("---\na: 1\nno end");
  });

  it("reports invalid YAML without throwing", () => {
    const n = parseNote("---\na: [unclosed\n---\nbody");
    expect(n.hasFrontmatter).toBe(true);
    expect(n.frontmatter).toEqual({});
    expect(n.frontmatterError).toMatch(/Invalid YAML/);
    expect(n.body).toBe("body");
  });

  it("rejects non-mapping frontmatter", () => {
    expect(parseNote("---\n- a\n- b\n---\n").frontmatterError).toMatch(/not a YAML mapping/);
  });

  it("handles CRLF and BOM", () => {
    const n = parseNote("﻿---\r\ntitle: X\r\n---\r\n# H\r\n");
    expect(n.frontmatter).toEqual({ title: "X" });
    expect(n.headings).toEqual([{ level: 1, text: "H", line: 4 }]);
  });
});

describe("headings", () => {
  it("extracts levels, trims closing hashes, ignores non-headings", () => {
    const n = parseNote(
      [
        "# One",
        "## Two ##",
        "###### Six",
        "####### Seven",
        "#NoSpace",
        "    # indented code",
        "#",
      ].join("\n"),
    );
    expect(n.headings.map((h) => [h.level, h.text, h.line])).toEqual([
      [1, "One", 1],
      [2, "Two", 2],
      [6, "Six", 3],
    ]);
  });

  it("ignores headings inside fenced code (backtick and tilde, longer closers)", () => {
    const n = parseNote(
      [
        "```",
        "# not",
        "```",
        "# yes",
        "~~~~",
        "# not2",
        "~~~",
        "# still not",
        "~~~~",
        "# yes2",
      ].join("\n"),
    );
    expect(n.headings.map((h) => h.text)).toEqual(["yes", "yes2"]);
  });

  it("treats an unclosed fence as code to the end", () => {
    expect(parseNote("```\n# a\n# b").headings).toEqual([]);
  });

  it("keeps duplicate heading names as separate entries", () => {
    const n = parseNote("## Details\nx\n## Details\n");
    expect(n.headings).toHaveLength(2);
  });
});

describe("wikilinks", () => {
  const one = (src: string) => parseNote(src).links[0];

  it.each([
    ["[[Note]]", { target: "Note", embed: false }],
    ["[[Note|alias]]", { target: "Note", alias: "alias", embed: false }],
    ["[[Note#Head]]", { target: "Note", heading: "Head", embed: false }],
    ["[[Note#Head|alias]]", { target: "Note", heading: "Head", alias: "alias", embed: false }],
    ["[[Note#^abc123]]", { target: "Note", block: "abc123", embed: false }],
    ["[[Note#Head#^abc]]", { target: "Note", heading: "Head", block: "abc", embed: false }],
    ["[[#Local]]", { target: "", heading: "Local", embed: false }],
    ["[[folder/Note]]", { target: "folder/Note", embed: false }],
    ["![[img.png]]", { target: "img.png", embed: true }],
    ["![[Note#Head]]", { target: "Note", heading: "Head", embed: true }],
    ["[[Note\\|alias]]", { target: "Note", alias: "alias", embed: false }],
    ["[[ Spaced ]]", { target: "Spaced", embed: false }],
  ])("parses %s", (src, expected) => {
    expect(one(`See ${src} here`)).toMatchObject(expected);
  });

  it("records raw text and 1-based line numbers (after frontmatter)", () => {
    const n = parseNote("---\na: 1\n---\n\nfirst\n[[X]] and [[Y|y]]\n");
    expect(n.links.map((l) => [l.raw, l.line])).toEqual([
      ["[[X]]", 6],
      ["[[Y|y]]", 6],
    ]);
  });

  it("ignores links in code fences and inline code, and escaped brackets", () => {
    const n = parseNote(
      [
        "```",
        "[[fenced]]",
        "```",
        "`[[inline]]` and ``[[double]]``",
        "\\[[escaped]]",
        "[[real]]",
      ].join("\n"),
    );
    expect(n.links.map((l) => l.target)).toEqual(["real"]);
  });

  it("finds several links on one line and ignores single brackets", () => {
    const n = parseNote("[[A]] [not a link] [[B]] [x](y.md)");
    expect(n.links.map((l) => l.target)).toEqual(["A", "B"]);
  });

  it("ignores empty or unterminated links", () => {
    expect(parseNote("[[]] [[open").links).toEqual([]);
  });
});

describe("tags", () => {
  it("collects inline tags, nested tags, and skips numbers, urls and code", () => {
    const n = parseNote(
      [
        "Text #alpha and #area/sub-topic, (#paren) #2024 #2024-q1",
        "url https://x.com/page#section and mail a#b",
        "`#incode` and [[Note#Heading]]",
        "# Heading is not a tag",
        "```",
        "#fenced",
        "```",
        "#startline",
      ].join("\n"),
    );
    expect(n.tags).toEqual(["alpha", "area/sub-topic", "paren", "2024-q1", "startline"]);
  });

  it("merges frontmatter tags (list, string, # prefixed) with inline, case-insensitive dedupe", () => {
    expect(parseNote("---\ntags: [Core, '#demo']\n---\n#core #extra").tags).toEqual([
      "Core",
      "demo",
      "extra",
    ]);
    expect(parseNote("---\ntags: a, b\n---\n").tags).toEqual(["a", "b"]);
    expect(parseNote("---\ntag: solo\n---\n").tags).toEqual(["solo"]);
  });

  it("supports unicode tags", () => {
    expect(parseNote("#café #日本語").tags).toEqual(["café", "日本語"]);
  });
});

describe("aliases", () => {
  it("reads alias and aliases as list or string", () => {
    expect(parseNote("---\naliases: [A, B]\n---\n").aliases).toEqual(["A", "B"]);
    expect(parseNote("---\nalias: Solo\n---\n").aliases).toEqual(["Solo"]);
    expect(parseNote("---\ntitle: x\n---\n").aliases).toEqual([]);
  });
});

describe("fixture vault", () => {
  it("Alpha: frontmatter, aliases, tags, headings", () => {
    const n = parseNote(fixture("wiki/concepts/Alpha.md"));
    expect(n.frontmatter).toMatchObject({
      type: "concept",
      parent: "[[Topics]]",
      status: "digested",
    });
    expect(n.aliases).toEqual(["A", "First Concept"]);
    expect(n.tags).toEqual(["core", "demo"]);
    expect(n.headings.map((h) => h.text)).toEqual(["Alpha", "Details", "Sources"]);
    expect(n.links.map((l) => l.target)).toEqual(["Topics"]);
  });

  it("Beta: all link forms, ignores code, inline tags, duplicate headings", () => {
    const n = parseNote(fixture("wiki/concepts/Beta.md"));
    expect(n.links.map((l) => [l.target, l.heading, l.alias, l.embed])).toEqual([
      ["Alpha", undefined, undefined, false],
      ["Alpha", undefined, "the first one", false],
      ["Alpha", "Details", undefined, false],
      ["diagram.png", undefined, undefined, true],
    ]);
    expect(n.tags).toEqual(["demo", "beta-inline", "area/sub"]);
    expect(n.headings.filter((h) => h.text === "Details")).toHaveLength(2);
  });

  it("Gamma: broken link target is still parsed", () => {
    const n = parseNote(fixture("wiki/entities/Gamma.md"));
    expect(n.links.map((l) => l.target)).toEqual(["Beta", "Missing Note"]);
  });

  it("edge notes", () => {
    const empty = parseNote(fixture("wiki/edge/EmptyFrontmatter.md"));
    expect(empty.hasFrontmatter).toBe(true);
    expect(empty.frontmatter).toEqual({});
    const plain = parseNote(fixture("wiki/edge/NoFrontmatter.md"));
    expect(plain.hasFrontmatter).toBe(false);
    expect(plain.links).toEqual([]); // escaped brackets
    expect(parseNote(fixture("daily/2024-01-01.md")).headings).toEqual([]);
  });
});
