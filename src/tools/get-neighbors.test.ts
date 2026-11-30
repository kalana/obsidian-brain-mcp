import { mkdirSync, writeFileSync } from "node:fs";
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

interface Result {
  start: string;
  depth: number;
  direction: string;
  nodes: { path: string; title: string; depth: number; via?: string }[];
  edges: { from: string; to: string; count: number }[];
  truncated: boolean;
}

async function neighbors(args: Record<string, unknown>) {
  const res = await client.callTool({
    name: "get_neighbors",
    arguments: { vault: "fixture", ...args },
  });
  return { res, data: res.structuredContent as unknown as Result };
}
const paths = (d: Result, depth?: number): string[] =>
  d.nodes
    .filter((n) => depth === undefined || n.depth === depth)
    .map((n) => n.path)
    .sort();
const text = (res: unknown): string =>
  ((res as { content: { text: string }[] }).content[0] ?? { text: "" }).text;

const ALPHA = "wiki/concepts/Alpha.md";
const BETA = "wiki/concepts/Beta.md";
const TOPICS = "wiki/concepts/Topics.md";
const GAMMA = "wiki/entities/Gamma.md";

describe("get_neighbors: traversal", () => {
  it("depth 1 (default) returns direct neighbours in both directions", async () => {
    const { data } = await neighbors({ name: "Gamma" });
    expect(data.start).toBe(GAMMA);
    expect(data.nodes[0]).toEqual({ path: GAMMA, title: "Gamma", depth: 0 });
    expect(paths(data, 1)).toEqual(["daily/2024-01-01.md", "index.md", BETA]);
    expect(data.truncated).toBe(false);
  });

  it("depth 2 and 3 reach further notes, each with a valid 'via'", async () => {
    const two = (await neighbors({ name: "Gamma", depth: 2 })).data;
    expect(paths(two, 2)).toEqual([ALPHA, TOPICS]);
    const three = (await neighbors({ name: "Gamma", depth: 3 })).data;
    expect(paths(three, 3)).toEqual(["wiki/entities/Café Näme.md"]);

    const byPath = new Map(three.nodes.map((n) => [n.path, n]));
    for (const n of three.nodes.filter((x) => x.depth > 0)) {
      const via = byPath.get(n.via!)!;
      expect(via.depth).toBe(n.depth - 1);
    }
  });

  it("outgoing follows only links written in the notes", async () => {
    const { data } = await neighbors({ name: "Gamma", depth: 3, direction: "outgoing" });
    expect(paths(data)).toEqual([ALPHA, BETA, TOPICS, GAMMA]);
    expect(paths(data)).not.toContain("index.md"); // links *to* Gamma are not followed
  });

  it("incoming follows backlinks", async () => {
    const { data } = await neighbors({ path: ALPHA, direction: "incoming" });
    expect(paths(data, 1)).toEqual(["index.md", BETA, TOPICS, "wiki/entities/Café Näme.md"]);
  });

  it("returns only the start note for an orphan", async () => {
    const { data } = await neighbors({ name: "Delta", depth: 3 });
    expect(data.nodes).toHaveLength(1);
    expect(data.edges).toEqual([]);
    expect(data.truncated).toBe(false);
  });

  it("ignores self-links: an ambiguous [[Notes]] that resolves to itself adds no node", async () => {
    const { data } = await neighbors({ path: "projects/Notes.md", direction: "outgoing" });
    // Only the explicit [[archive/Notes]] link produces a neighbour.
    expect(paths(data, 1)).toEqual(["archive/Notes.md"]);
    expect(data.edges).toEqual([{ from: "projects/Notes.md", to: "archive/Notes.md", count: 1 }]);
  });

  it("ignores broken links and attachments", async () => {
    const { data } = await neighbors({ path: BETA, depth: 1, direction: "outgoing" });
    expect(paths(data, 1)).toEqual([ALPHA, TOPICS]); // not diagram.png, not NotALink
  });

  it("is deterministic across calls", async () => {
    const a = (await neighbors({ name: "Gamma", depth: 3 })).data;
    const b = (await neighbors({ name: "Gamma", depth: 3 })).data;
    expect(a).toEqual(b);
  });
});

describe("get_neighbors: edges", () => {
  it("aggregates links per direction between included notes", async () => {
    const { data } = await neighbors({ path: BETA, depth: 1 });
    const edge = (from: string, to: string) =>
      data.edges.find((e) => e.from === from && e.to === to);
    expect(edge(BETA, ALPHA)?.count).toBe(3); // three body links
    expect(edge(ALPHA, BETA)?.count).toBe(1); // frontmatter 'related'
    expect(edge(BETA, TOPICS)?.count).toBe(1); // frontmatter 'parent'
    expect(edge(GAMMA, BETA)?.count).toBe(2); // parent + body
    expect(data.edges.every((e) => e.from !== e.to)).toBe(true);
  });

  it("only lists edges whose both ends are included", async () => {
    const { data } = await neighbors({ path: GAMMA, depth: 1 });
    const included = new Set(paths(data));
    expect(data.edges.every((e) => included.has(e.from) && included.has(e.to))).toBe(true);
    expect(data.edges.some((e) => e.to === ALPHA)).toBe(false);
  });
});

describe("get_neighbors: caps", () => {
  it("stops at max_nodes and says so", async () => {
    const { data } = await neighbors({ name: "Gamma", depth: 4, max_nodes: 3 });
    expect(data.nodes).toHaveLength(3);
    expect(data.truncated).toBe(true);
  });

  it("is not truncated when the neighbourhood exactly fits", async () => {
    const { data } = await neighbors({ name: "Gamma", depth: 1, max_nodes: 4 });
    expect(data.nodes).toHaveLength(4);
    expect(data.truncated).toBe(false);
  });

  it("handles a larger generated graph within the node cap", async () => {
    const dir = path.join(fx.vault.path, "gen");
    mkdirSync(dir);
    writeFileSync(
      path.join(dir, "Hub.md"),
      Array.from({ length: 120 }, (_v, i) => `[[N${i}]]`).join(" "),
    );
    for (let i = 0; i < 120; i++) writeFileSync(path.join(dir, `N${i}.md`), "[[Hub]]\n");
    const { data } = await neighbors({ path: "gen/Hub.md", depth: 2, max_nodes: 100 });
    expect(data.nodes).toHaveLength(100);
    expect(data.truncated).toBe(true);
  });
});

describe("get_neighbors: errors", () => {
  it("requires exactly one of path or name", async () => {
    expect((await neighbors({})).res.isError).toBe(true);
    expect((await neighbors({ path: "index.md", name: "index" })).res.isError).toBe(true);
  });

  it.each([
    [{ name: "Nope" }, "No note named"],
    [{ name: "Notes" }, "matches 2 notes"],
    [{ path: ".obsidian/hidden.md" }, "excluded"],
  ])("rejects %j", async (args, fragment) => {
    const r = await neighbors(args);
    expect(r.res.isError).toBe(true);
    expect(text(r.res)).toContain(fragment);
  });

  it("validates depth and max_nodes ranges", async () => {
    expect((await neighbors({ name: "Alpha", depth: 0 })).res.isError).toBe(true);
    expect((await neighbors({ name: "Alpha", depth: 5 })).res.isError).toBe(true);
    expect((await neighbors({ name: "Alpha", max_nodes: 0 })).res.isError).toBe(true);
    expect((await neighbors({ name: "Alpha", direction: "sideways" })).res.isError).toBe(true);
  });
});
