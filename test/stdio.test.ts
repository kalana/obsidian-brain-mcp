import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeTempConfig } from "./helpers.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const entry = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const fixture = makeTempConfig({ "CLAUDE.md": "# schema", "n.md": "note" }, { name: "demo" });

describe("built server over stdio", () => {
  beforeAll(() => {
    const tsc = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url));
    execFileSync(process.execPath, [tsc, "-p", "tsconfig.build.json"], {
      cwd: root,
      stdio: "pipe",
    });
  }, 60_000);
  afterAll(() => rmSync(fixture.root, { recursive: true, force: true }));

  it("starts as a subprocess, answers ping and list_vaults", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [entry, "--config", fixture.configFile],
    });
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(transport);

    const ping = await client.callTool({ name: "ping", arguments: {} });
    expect(JSON.stringify(ping.content)).toContain("pong");

    const res = await client.callTool({ name: "list_vaults", arguments: {} });
    const vaults = (res.structuredContent as { vaults: { name: string; note_count: number }[] })
      .vaults;
    expect(vaults.map((v) => [v.name, v.note_count])).toEqual([["demo", 2]]);
    await client.close();
  }, 30_000);

  it("exits non-zero with a clear message when the config is missing", () => {
    let stderr = "";
    let code = 0;
    try {
      execFileSync(process.execPath, [entry, "--config", "/definitely/not/here.yaml"], {
        stdio: "pipe",
      });
    } catch (err) {
      const e = err as { status: number; stderr: Buffer };
      code = e.status;
      stderr = e.stderr.toString();
    }
    expect(code).toBe(1);
    expect(stderr).toContain("Config file not found");
  });
});
