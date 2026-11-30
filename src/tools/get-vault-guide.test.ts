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

describe("get_vault_guide (wiring)", () => {
  it("is registered", async () => {
    expect((await client.listTools()).tools.map((t) => t.name)).toContain("get_vault_guide");
  });

  it("rejects an unknown vault", async () => {
    const res = await client.callTool({ name: "get_vault_guide", arguments: { vault: "nope" } });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain("Unknown vault");
  });

  it("returns the vault's guide files, missing list and log tail", async () => {
    const res = await client.callTool({ name: "get_vault_guide", arguments: { vault: "fixture" } });
    expect(res.isError).toBeFalsy();
    const g = res.structuredContent as unknown as {
      vault: string;
      description: string;
      files: { path: string; content: string; truncated: boolean }[];
      missing: { path: string; reason: string }[];
      log_tail?: { path: string; content: string };
      readonly_globs: string[];
    };
    expect(g.vault).toBe("fixture");
    expect(g.files.map((f) => f.path)).toEqual(["CLAUDE.md", "index.md"]);
    expect(g.files[0]!.content).toContain("Fixture Vault");
    expect(g.missing).toEqual([{ path: "AGENTS.md", reason: "file does not exist" }]);
    expect(g.readonly_globs).toEqual(["raw/**"]);
    expect(g.log_tail?.path).toBe("log.md");
    expect(g.log_tail?.content.split("\n")).toHaveLength(3);
  });

  it("honours log_lines, including 0", async () => {
    const two = await client.callTool({
      name: "get_vault_guide",
      arguments: { vault: "fixture", log_lines: 2 },
    });
    const tail = (two.structuredContent as { log_tail: { content: string } }).log_tail.content;
    expect(tail.split("\n")).toHaveLength(2);
    expect(tail).toContain("Beta"); // newest-first fixture: last two lines are the oldest entries
    expect(tail).not.toContain("| Gamma");

    const none = await client.callTool({
      name: "get_vault_guide",
      arguments: { vault: "fixture", log_lines: 0 },
    });
    expect((none.structuredContent as { log_tail?: unknown }).log_tail).toBeUndefined();
  });

  it("rejects out-of-range log_lines", async () => {
    const res = await client.callTool({
      name: "get_vault_guide",
      arguments: { vault: "fixture", log_lines: 1000 },
    });
    expect(res.isError).toBe(true);
  });

  it("works for a vault with no guide files or log", async () => {
    const bare = makeFixtureVault({ guideFiles: ["NOPE.md"], logFile: null });
    const c = await connectClient(bare.config);
    const res = await c.callTool({ name: "get_vault_guide", arguments: { vault: "fixture" } });
    const g = res.structuredContent as { files: unknown[]; missing: unknown[]; log_tail?: unknown };
    expect(g.files).toEqual([]);
    expect(g.missing).toHaveLength(1);
    expect(g.log_tail).toBeUndefined();
    await c.close();
    bare.cleanup();
  });
});
