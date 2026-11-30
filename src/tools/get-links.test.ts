import { writeFileSync } from "node:fs";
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

interface Out {
  target: string;
  kind: string;
  resolved: string | null;
  ambiguous?: string[];
  location: string;
  line: number;
  context?: string;
  heading?: string;
  alias?: string;
  embed: boolean;
}
interface Back {
  source: string;
  location: string;
  line: number;
  context?: string;
}
interface Result {
  path: string;
  title: string;
  outgoing?: Out[];
  backlinks?: Back[];
  counts: { outgoing?: number; backlinks?: number; broken_outgoing?: number };
  outgoing_truncated?: boolean;
  backlinks_truncated?: boolean;
}

async function links(args: Record<string, unknown>) {
  const res = await client.callTool({
    name: "get_links",
    arguments: { vault: "fixture", ...args },
  });
  return { res, data: res.structuredContent as unknown as Result };
}
const text = (res: unknown): string =>
  ((res as { content: { text: string }[] }).content[0] ?? { text: "" }).text;

describe("get_links: outgoing", () => {
  it("returns resolved links with line context, frontmatter first", async () => {
    const { data } = await links({ path: "wiki/concepts/Beta.md" });
    const out = data.outgoing!;
    expect(out[0]).toMatchObject({
      target: "Topics",
      location: "frontmatter",
      resolved: "wiki/concepts/Topics.md",
      kind: "note",
    });
    expect(out[0]!.context).toBe('parent: "[[Topics]]"');

    const body = out.filter((l) => l.location === "body");
    expect(body.map((l) => [l.target, l.kind, l.heading, l.alias, l.embed])).toEqual([
      ["Alpha", "note", undefined, undefined, false],
      ["Alpha", "note", undefined, "the first one", false],
      ["Alpha", "note", "Details", undefined, false],
      ["diagram.png", "attachment", undefined, undefined, true],
    ]);
    expect(body[0]!.context).toContain("Links to [[Alpha]]");
    expect(body[0]!.line).toBe(body[1]!.line); // same line, different links
    expect(data.counts).toMatchObject({ outgoing: 5, broken_outgoing: 0 });
  });

  it("flags broken links", async () => {
    const { data } = await links({ name: "Gamma" });
    const broken = data.outgoing!.filter((l) => l.kind === "broken");
    expect(broken).toHaveLength(1);
    expect(broken[0]).toMatchObject({ target: "Missing Note", resolved: null });
    expect(data.counts.broken_outgoing).toBe(1);
  });

  it("reports ambiguous targets with alternatives", async () => {
    const { data } = await links({ path: "projects/Notes.md" });
    const amb = data.outgoing!.find((l) => l.target === "Notes")!;
    expect(amb.resolved).toBe("projects/Notes.md");
    expect(amb.ambiguous).toEqual(["projects/Notes.md", "archive/Notes.md"]);
  });
});

describe("get_links: backlinks", () => {
  it("lists linking notes with context, sorted by source", async () => {
    const { data } = await links({ path: "wiki/concepts/Alpha.md", direction: "backlinks" });
    expect(data.outgoing).toBeUndefined();
    const sources = data.backlinks!.map((b) => b.source);
    expect(sources).toEqual([...sources].sort());
    expect([...new Set(sources)]).toEqual([
      "index.md",
      "wiki/concepts/Beta.md",
      "wiki/concepts/Topics.md",
      "wiki/entities/Café Näme.md",
    ]);
    const fromIndex = data.backlinks!.find((b) => b.source === "index.md")!;
    expect(fromIndex.context).toBe("- [[Alpha]] — first concept");
    expect(data.counts.backlinks).toBe(data.backlinks!.length);
  });

  it("includes frontmatter edges (Gamma's parent) as backlinks of Beta", async () => {
    const { data } = await links({ name: "Beta", direction: "backlinks" });
    const gamma = data.backlinks!.filter((b) => b.source.endsWith("Gamma.md"));
    expect(gamma.map((b) => b.location)).toEqual(["frontmatter", "body"]);
  });

  it("excludes self-links", async () => {
    const { data } = await links({ path: "projects/Notes.md", direction: "backlinks" });
    expect(data.backlinks).toEqual([]);
  });

  it("returns empty lists for an orphan", async () => {
    const { data } = await links({ name: "Delta" });
    expect(data.outgoing).toEqual([]);
    expect(data.backlinks).toEqual([]);
    expect(data.counts).toEqual({ outgoing: 0, broken_outgoing: 0, backlinks: 0 });
  });
});

describe("get_links: options", () => {
  it("direction outgoing omits backlinks", async () => {
    const { data } = await links({ name: "Alpha", direction: "outgoing" });
    expect(data.backlinks).toBeUndefined();
    expect(data.counts.backlinks).toBeUndefined();
  });

  it("limit truncates lists but counts stay complete", async () => {
    const { data } = await links({ name: "Alpha", direction: "backlinks", limit: 2 });
    expect(data.backlinks).toHaveLength(2);
    expect(data.backlinks_truncated).toBe(true);
    expect(data.counts.backlinks).toBeGreaterThan(2);
  });

  it("include_context false omits line text", async () => {
    const { data } = await links({ name: "Beta", include_context: false });
    expect(data.outgoing!.every((l) => l.context === undefined)).toBe(true);
    expect(data.outgoing![0]!.line).toBeGreaterThan(0);
  });

  it("caps very long context lines", async () => {
    writeFileSync(
      path.join(fx.vault.path, "wiki/entities/Long.md"),
      `${"x".repeat(600)} [[Delta]]\n`,
    );
    const { data } = await links({ name: "Delta", direction: "backlinks" });
    const ctx = data.backlinks![0]!.context!;
    expect(ctx.length).toBeLessThanOrEqual(301);
    expect(ctx.endsWith("…")).toBe(true);
  });

  it("sees edits made after the first call", async () => {
    expect((await links({ name: "Delta", direction: "backlinks" })).data.counts.backlinks).toBe(0);
    writeFileSync(path.join(fx.vault.path, "wiki/entities/New.md"), "See [[Delta]].\n");
    const again = (await links({ name: "Delta", direction: "backlinks" })).data;
    expect(again.backlinks!.map((b) => b.source)).toEqual(["wiki/entities/New.md"]);
  });
});

describe("get_links: errors", () => {
  it("requires exactly one of path or name", async () => {
    expect((await links({})).res.isError).toBe(true);
    expect((await links({ path: "index.md", name: "index" })).res.isError).toBe(true);
  });

  it.each([
    [{ path: "nope.md" }, "No note at"],
    [{ name: "Notes" }, "matches 2 notes"],
    [{ path: ".obsidian/hidden.md" }, "excluded"],
    [{ path: "../x.md" }, ".."],
    [{ name: "Nope" }, "No note named"],
  ])("rejects %j", async (args, fragment) => {
    const r = await links(args);
    expect(r.res.isError).toBe(true);
    expect(text(r.res)).toContain(fragment);
  });

  it("rejects out-of-range limit and an unknown vault", async () => {
    expect((await links({ name: "Alpha", limit: 0 })).res.isError).toBe(true);
    const res = await client.callTool({
      name: "get_links",
      arguments: { vault: "x", name: "Alpha" },
    });
    expect(res.isError).toBe(true);
  });
});
