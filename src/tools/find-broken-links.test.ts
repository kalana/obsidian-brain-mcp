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

const text = (res: unknown): string =>
  ((res as { content: { text: string }[] }).content[0] ?? { text: "" }).text;
const call = (args: Record<string, unknown>) =>
  client.callTool({ name: "find_broken_links", arguments: { vault: "fixture", ...args } });

describe("find_broken_links (wiring)", () => {
  it("is registered with a documented schema", async () => {
    const tool = (await client.listTools()).tools.find((t) => t.name === "find_broken_links")!;
    expect(tool.description).toContain("do not exist");
    expect(Object.keys(tool.inputSchema.properties ?? {}).sort()).toEqual([
      "folder",
      "include_context",
      "limit",
      "offset",
      "vault",
    ]);
  });

  it("rejects an unknown vault", async () => {
    const res = await client.callTool({ name: "find_broken_links", arguments: { vault: "nope" } });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain("Unknown vault");
  });

  it("rejects invalid arguments at the schema level", async () => {
    for (const args of [{ limit: 0 }, { limit: 501 }, { offset: -1 }, { include_context: "yes" }]) {
      expect((await call(args)).isError).toBe(true);
    }
  });

  it("validates the folder before doing any work", async () => {
    const res = await call({ folder: ".obsidian" });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain("excluded");
  });

  it("returns the vault's broken links (context off) with paging fields", async () => {
    const res = await call({ include_context: false });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual({
      vault: "fixture",
      examined: 15,
      total: 1,
      offset: 0,
      returned: 1,
      links: [
        {
          source: "wiki/entities/Gamma.md",
          line: 12,
          location: "body",
          target: "Missing Note",
          embed: false,
        },
      ],
    });
  });

  it("scopes by folder, and an empty result needs no context lookup", async () => {
    const empty = await call({ folder: "wiki/concepts" });
    expect(empty.isError).toBeFalsy();
    expect(empty.structuredContent).toMatchObject({
      examined: 3,
      total: 0,
      returned: 0,
      links: [],
    });
  });

  it("paginates and sees new broken links immediately", async () => {
    for (let i = 1; i <= 5; i++) {
      writeFileSync(path.join(fx.vault.path, `Gen${i}.md`), `[[Ghost ${i}]]\n`);
    }
    const first = (await call({ include_context: false, limit: 4 })).structuredContent as {
      total: number;
      returned: number;
      next_offset: number;
    };
    expect(first).toMatchObject({ total: 6, returned: 4, next_offset: 4 });
    const second = (await call({ include_context: false, limit: 4, offset: 4 }))
      .structuredContent as { returned: number; next_offset?: number };
    expect(second.returned).toBe(2);
    expect(second.next_offset).toBeUndefined();
  });

  it("includes the text of each link's line by default", async () => {
    const res = await call({});
    expect(res.isError).toBeFalsy();
    const d = res.structuredContent as { links: { target: string; context?: string }[] };
    expect(d.links[0]).toMatchObject({ target: "Missing Note" });
    expect(d.links[0]!.context).toBe(
      "A tool built on [[Beta]]. Mentions a [[Missing Note]] that does not exist.",
    );
  });

  it("adds context only to the returned page", async () => {
    for (let i = 1; i <= 3; i++) {
      writeFileSync(path.join(fx.vault.path, `Gen${i}.md`), `text [[Ghost ${i}]]\n`);
    }
    const d = (await call({ limit: 2 })).structuredContent as {
      links: { context?: string }[];
      next_offset: number;
    };
    expect(d.links).toHaveLength(2);
    expect(d.links.every((l) => typeof l.context === "string")).toBe(true);
    expect(d.next_offset).toBe(2);
  });
});
