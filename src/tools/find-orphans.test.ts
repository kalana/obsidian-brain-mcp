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

const text = (res: unknown): string =>
  ((res as { content: { text: string }[] }).content[0] ?? { text: "" }).text;

describe("find_orphans (wiring)", () => {
  it("is registered with a documented schema", async () => {
    const tool = (await client.listTools()).tools.find((t) => t.name === "find_orphans")!;
    expect(tool.description).toContain("isolated");
    expect(Object.keys(tool.inputSchema.properties ?? {}).sort()).toEqual([
      "folder",
      "kind",
      "limit",
      "offset",
      "vault",
    ]);
  });

  it("rejects an unknown vault", async () => {
    const res = await client.callTool({ name: "find_orphans", arguments: { vault: "nope" } });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain("Unknown vault");
  });

  it("rejects invalid arguments at the schema level", async () => {
    for (const args of [{ kind: "weird" }, { limit: 0 }, { offset: -1 }]) {
      const res = await client.callTool({
        name: "find_orphans",
        arguments: { vault: "fixture", ...args },
      });
      expect(res.isError).toBe(true);
    }
  });

  it("validates the folder before doing any work", async () => {
    const res = await client.callTool({
      name: "find_orphans",
      arguments: { vault: "fixture", folder: ".obsidian" },
    });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain("excluded");
  });

  it("returns isolated notes by default, with counts and paging fields", async () => {
    const res = await client.callTool({ name: "find_orphans", arguments: { vault: "fixture" } });
    expect(res.isError).toBeFalsy();
    const d = res.structuredContent as unknown as {
      vault: string;
      kind: string;
      examined: number;
      total: number;
      returned: number;
      next_offset?: number;
      notes: { path: string; title: string; inbound: number; outbound: number }[];
    };
    expect(d).toMatchObject({
      vault: "fixture",
      kind: "isolated",
      examined: 15,
      total: 6,
      returned: 6,
    });
    expect(d.next_offset).toBeUndefined();
    expect(d.notes.find((n) => n.path === "wiki/entities/Delta.md")).toEqual({
      path: "wiki/entities/Delta.md",
      title: "Delta",
      inbound: 0,
      outbound: 0,
    });
  });

  it("supports kind, folder and pagination", async () => {
    const call = (args: Record<string, unknown>) =>
      client.callTool({ name: "find_orphans", arguments: { vault: "fixture", ...args } });
    const noIn = (await call({ kind: "no_inbound" })).structuredContent as { total: number };
    expect(noIn.total).toBe(10);

    const folder = (await call({ kind: "no_outbound", folder: "wiki/edge" })).structuredContent as {
      total: number;
    };
    expect(folder.total).toBe(2);

    const page1 = (await call({ kind: "no_inbound", limit: 4 })).structuredContent as {
      returned: number;
      next_offset: number;
      notes: { path: string }[];
    };
    expect(page1.returned).toBe(4);
    const page3 = (await call({ kind: "no_inbound", limit: 4, offset: page1.next_offset * 2 }))
      .structuredContent as { returned: number; next_offset?: number; notes: { path: string }[] };
    expect(page3.returned).toBe(2);
    expect(page3.next_offset).toBeUndefined();
    expect(page3.notes[0]!.path).not.toBe(page1.notes[0]!.path);
  });
});
