import { rmSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempConfig } from "../test/helpers.js";
import { createServer } from "./server.js";

let root: string;
let client: Client;

beforeEach(async () => {
  const t = makeTempConfig(
    {
      "CLAUDE.md": "# schema",
      "index.md": "# index",
      "wiki/a.md": "a",
      "wiki/b.md": "b",
      "wiki/pic.png": "x",
      ".obsidian/app.md": "hidden",
    },
    { name: "tech", description: "Tech notes", readonly: ["raw/**"] },
  );
  root = t.root;
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([createServer(t.config).connect(serverT), client.connect(clientT)]);
});

afterEach(async () => {
  await client.close();
  rmSync(root, { recursive: true, force: true });
});

describe("server (in-memory)", () => {
  it("lists its tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "find_broken_links",
      "find_orphans",
      "get_links",
      "get_neighbors",
      "get_vault_guide",
      "list_notes",
      "list_tags",
      "list_vaults",
      "ping",
      "read_note",
    ]);
  });

  it("answers ping", async () => {
    const res = await client.callTool({ name: "ping", arguments: {} });
    expect(JSON.stringify(res.content)).toContain("pong");
  });

  it("list_vaults summarizes each vault", async () => {
    const res = await client.callTool({ name: "list_vaults", arguments: {} });
    expect(res.structuredContent).toEqual({
      vaults: [
        {
          name: "tech",
          description: "Tech notes",
          note_count: 4,
          guide_files_found: ["CLAUDE.md", "index.md"],
          guide_files_missing: ["AGENTS.md"],
          readonly_globs: ["raw/**"],
        },
      ],
    });
  });
});
