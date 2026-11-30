import { appendFileSync } from "node:fs";
import path from "node:path";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { connectClient, makeFixtureVault } from "../../test/helpers.js";

let fx: ReturnType<typeof makeFixtureVault>;
let client: Client;

beforeEach(async () => {
  fx = makeFixtureVault();
  client = await connectClient(fx.config);
});
afterEach(async () => {
  await client.close();
  fx.cleanup();
});

interface NoteResult {
  path: string;
  title: string;
  hash: string;
  size: number;
  frontmatter: Record<string, unknown>;
  tags: string[];
  aliases: string[];
  headings: { level: number; text: string; line: number }[];
  links: { target: string; heading?: string; alias?: string; embed: boolean; line: number }[];
  body?: string;
  section?: { heading: string; level: number; start_line: number; end_line: number };
}

async function read(args: Record<string, unknown>) {
  const res = await client.callTool({
    name: "read_note",
    arguments: { vault: "fixture", ...args },
  });
  return { res, note: res.structuredContent as unknown as NoteResult };
}
const text = (res: unknown): string =>
  ((res as { content: { text: string }[] }).content[0] ?? { text: "" }).text;

describe("read_note: by path", () => {
  it("returns parsed metadata, body, outline, links and a hash", async () => {
    const { res, note } = await read({ path: "wiki/concepts/Alpha.md" });
    expect(res.isError).toBeFalsy();
    expect(note.path).toBe("wiki/concepts/Alpha.md");
    expect(note.title).toBe("Alpha");
    expect(note.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(note.frontmatter).toMatchObject({ type: "concept", status: "digested" });
    expect(note.aliases).toEqual(["A", "First Concept"]);
    expect(note.tags).toEqual(["core", "demo"]);
    expect(note.headings.map((h) => h.text)).toEqual(["Alpha", "Details", "Sources"]);
    expect(note.links.map((l) => l.target)).toEqual(["Topics"]);
    expect(note.body).toContain("First concept.");
    expect(note.body).not.toContain("type: concept"); // frontmatter is separate
  });

  it("accepts a path without .md and with odd separators", async () => {
    expect((await read({ path: "wiki/concepts/Alpha" })).note.path).toBe("wiki/concepts/Alpha.md");
    expect((await read({ path: "wiki\\concepts\\Alpha.md" })).note.path).toBe(
      "wiki/concepts/Alpha.md",
    );
  });

  it("hash changes when the file changes and is stable otherwise", async () => {
    const a = (await read({ path: "index.md" })).note.hash;
    expect((await read({ path: "index.md" })).note.hash).toBe(a);
    appendFileSync(path.join(fx.vault.path, "index.md"), "\nmore\n");
    expect((await read({ path: "index.md" })).note.hash).not.toBe(a);
  });

  it("can read from read-only folders", async () => {
    expect((await read({ path: "raw/source-one.md" })).res.isError).toBeFalsy();
  });

  it("handles empty frontmatter and notes without any", async () => {
    expect((await read({ path: "wiki/edge/EmptyFrontmatter.md" })).note.frontmatter).toEqual({});
    expect((await read({ path: "daily/2024-01-01.md" })).note.headings).toEqual([]);
  });
});

describe("read_note: by name", () => {
  it.each(["Alpha", "alpha", "wiki/concepts/Alpha", "concepts/Alpha.md", "Café Näme", "Café Näme"])(
    "resolves %s",
    async (name) => {
      const { res, note } = await read({ name });
      expect(res.isError).toBeFalsy();
      expect(note.path).toMatch(/\.md$/);
    },
  );

  it("resolves duplicates when qualified, and reports ambiguity otherwise", async () => {
    expect((await read({ name: "archive/Notes" })).note.path).toBe("archive/Notes.md");
    const amb = await read({ name: "Notes" });
    expect(amb.res.isError).toBe(true);
    expect(text(amb.res)).toContain('"archive/Notes.md"');
    expect(text(amb.res)).toContain('"projects/Notes.md"');
  });

  it("also resolves frontmatter aliases when no file name matches", async () => {
    expect((await read({ name: "First Concept" })).note.path).toBe("wiki/concepts/Alpha.md");
  });

  it("reports unknown names and never finds ignored notes", async () => {
    expect((await read({ name: "Nope" })).res.isError).toBe(true);
    expect((await read({ name: "hidden" })).res.isError).toBe(true);
  });
});

describe("read_note: options", () => {
  it("frontmatter_only omits the body", async () => {
    const { note } = await read({ path: "wiki/concepts/Alpha.md", frontmatter_only: true });
    expect(note.body).toBeUndefined();
    expect(note.headings.length).toBe(3);
  });

  it("returns a section including subsections, with line range", async () => {
    const { note } = await read({ path: "wiki/concepts/Alpha.md", section: "Sources" });
    expect(note.body).toBe("## Sources\n\n- Origin note.\n");
    expect(note.section).toMatchObject({ heading: "Sources", level: 2 });

    const top = await read({ path: "wiki/concepts/Alpha.md", section: "Alpha" });
    expect(top.note.body).toContain("## Details");
    expect(top.note.body).toContain("## Sources");
  });

  it("matches headings case-insensitively and tolerates a leading #", async () => {
    expect(
      (await read({ path: "wiki/concepts/Alpha.md", section: "## sources" })).note.section,
    ).toMatchObject({ heading: "Sources" });
  });

  it("handles duplicate headings via section_occurrence", async () => {
    const amb = await read({ path: "wiki/concepts/Beta.md", section: "Details" });
    expect(amb.res.isError).toBe(true);
    expect(text(amb.res)).toContain("section_occurrence");

    const first = await read({
      path: "wiki/concepts/Beta.md",
      section: "Details",
      section_occurrence: 1,
    });
    const second = await read({
      path: "wiki/concepts/Beta.md",
      section: "Details",
      section_occurrence: 2,
    });
    expect(first.note.body).toContain("Beta details here.");
    expect(first.note.body).not.toContain("second heading");
    expect(second.note.body).toContain("second heading");
    expect(
      (await read({ path: "wiki/concepts/Beta.md", section: "Details", section_occurrence: 3 })).res
        .isError,
    ).toBe(true);
  });

  it("lists available headings when the section is missing", async () => {
    const r = await read({ path: "wiki/concepts/Alpha.md", section: "Nope" });
    expect(r.res.isError).toBe(true);
    expect(text(r.res)).toContain('"Details"');
  });
});

describe("read_note: errors", () => {
  it("requires exactly one of path or name", async () => {
    expect((await read({})).res.isError).toBe(true);
    expect((await read({ path: "index.md", name: "index" })).res.isError).toBe(true);
  });

  it.each([
    ["missing note", "wiki/Nope.md", "No note at"],
    ["ignored folder", ".obsidian/hidden.md", "excluded"],
    ["traversal", "../etc/passwd", ".."],
    ["absolute path", "/etc/passwd", "relative"],
    ["a folder", "wiki", "folder"],
    ["non-markdown file", "raw/diagram.png", "not a markdown"],
  ])("rejects %s", async (_label, p, fragment) => {
    const r = await read({ path: p });
    expect(r.res.isError).toBe(true);
    expect(text(r.res)).toContain(fragment);
  });

  it("rejects an unknown vault", async () => {
    const res = await client.callTool({
      name: "read_note",
      arguments: { vault: "x", path: "a.md" },
    });
    expect(res.isError).toBe(true);
  });
});
