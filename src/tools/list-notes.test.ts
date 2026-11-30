import { utimesSync } from "node:fs";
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

interface ListResult {
  vault: string;
  total: number;
  offset: number;
  returned: number;
  next_offset?: number;
  notes: { path: string; title: string; modified: string; size: number }[];
}

async function list(args: Record<string, unknown> = {}) {
  const res = await client.callTool({
    name: "list_notes",
    arguments: { vault: "fixture", ...args },
  });
  return { res, data: res.structuredContent as unknown as ListResult };
}
const text = (res: unknown): string =>
  ((res as { content: { text: string }[] }).content[0] ?? { text: "" }).text;
const paths = (d: ListResult) => d.notes.map((n) => n.path);

describe("list_notes", () => {
  it("lists all visible notes with metadata, sorted by path", async () => {
    const { data } = await list();
    expect(data.total).toBe(15);
    expect(data.returned).toBe(15);
    expect(data.next_offset).toBeUndefined();
    expect(paths(data)).toEqual([...paths(data)].sort());
    expect(paths(data)).not.toContain(".obsidian/hidden.md");
    const alpha = data.notes.find((n) => n.path === "wiki/concepts/Alpha.md")!;
    expect(alpha.title).toBe("Alpha");
    expect(alpha.size).toBeGreaterThan(0);
    expect(new Date(alpha.modified).toString()).not.toBe("Invalid Date");
  });

  it("is case-insensitive about the vault name", async () => {
    const { res } = await list({ vault: "FIXTURE" });
    expect(res.isError).toBeFalsy();
  });

  it("filters by folder", async () => {
    const { data } = await list({ folder: "wiki" });
    expect(data.total).toBe(8);
    expect(paths(data).every((p) => p.startsWith("wiki/"))).toBe(true);
    expect((await list({ folder: "wiki/concepts/" })).data.total).toBe(3);
  });

  it("filters by glob", async () => {
    expect(paths((await list({ glob: "**/Notes.md" })).data)).toEqual([
      "archive/Notes.md",
      "projects/Notes.md",
    ]);
    expect((await list({ glob: "wiki/**/*.md" })).data.total).toBe(8);
  });

  it("filters by tag, including nested tag parents and a leading #", async () => {
    expect(paths((await list({ tag: "demo" })).data)).toEqual([
      "wiki/concepts/Alpha.md",
      "wiki/concepts/Beta.md",
    ]);
    expect(paths((await list({ tag: "#area" })).data)).toEqual(["wiki/concepts/Beta.md"]);
    expect((await list({ tag: "nonexistent" })).data.total).toBe(0);
  });

  it("combines filters", async () => {
    const { data } = await list({ folder: "wiki", tag: "demo", glob: "**/Beta.md" });
    expect(paths(data)).toEqual(["wiki/concepts/Beta.md"]);
  });

  it("filters by modified_since and sorts by modified", async () => {
    const old = new Date("2020-01-01T00:00:00Z");
    for (const f of ["index.md", "log.md"]) {
      utimesSync(path.join(fx.vault.path, f), old, old);
    }
    const recent = await list({ modified_since: "2021-01-01" });
    expect(paths(recent.data)).not.toContain("index.md");
    expect(recent.data.total).toBe(13);

    const future = await list({ modified_since: "2999-01-01" });
    expect(future.data.total).toBe(0);

    const byModified = await list({ sort: "modified" });
    expect(paths(byModified.data).slice(-2).sort()).toEqual(["index.md", "log.md"]);
  });

  it("paginates", async () => {
    const first = (await list({ limit: 6 })).data;
    expect(first.returned).toBe(6);
    expect(first.next_offset).toBe(6);
    const second = (await list({ limit: 6, offset: first.next_offset })).data;
    const third = (await list({ limit: 6, offset: second.next_offset })).data;
    expect(third.returned).toBe(3);
    expect(third.next_offset).toBeUndefined();
    expect([...paths(first), ...paths(second), ...paths(third)]).toEqual(
      paths((await list()).data),
    );
  });

  it("returns clear errors", async () => {
    const unknown = await list({ vault: "nope" });
    expect(unknown.res.isError).toBe(true);
    expect(text(unknown.res)).toContain('Available vaults: "fixture"');

    const hidden = await list({ folder: ".obsidian" });
    expect(hidden.res.isError).toBe(true);

    const missing = await list({ folder: "does/not/exist" });
    expect(missing.res.isError).toBe(true);
    expect(text(missing.res)).toContain("does not exist");

    const escape = await list({ folder: "../" });
    expect(escape.res.isError).toBe(true);

    const file = await list({ folder: "index.md" });
    expect(file.res.isError).toBe(true);

    const badDate = await list({ modified_since: "not a date" });
    expect(badDate.res.isError).toBe(true);
    expect(text(badDate.res)).toContain("ISO 8601");
  });

  it("rejects out-of-range arguments at the schema level", async () => {
    await expect(
      client.callTool({ name: "list_notes", arguments: { vault: "fixture", limit: 0 } }),
    ).resolves.toMatchObject({ isError: true });
  });
});
