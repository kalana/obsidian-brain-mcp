import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { fileURLToPath } from "node:url";
import type { Config, VaultConfig } from "../src/config/index.js";

/** Creates a temp vault with the given files (relative path -> content) and returns a Config. */
export function makeTempConfig(
  files: Record<string, string>,
  vault: Partial<Config["vaults"][number]> = {},
): { config: Config; root: string; configFile: string } {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "obm-test-")));
  const vaultDir = path.join(root, "vault");
  mkdirSync(vaultDir);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(vaultDir, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  const configFile = path.join(root, "vaults.yaml");
  writeFileSync(
    configFile,
    `vaults:\n  - name: ${vault.name ?? "test"}\n    path: ${JSON.stringify(vaultDir)}\n` +
      (vault.description ? `    description: ${JSON.stringify(vault.description)}\n` : "") +
      (vault.readonly?.length ? `    readonly: ${JSON.stringify(vault.readonly)}\n` : ""),
  );
  const config: Config = {
    configPath: configFile,
    vaults: [
      {
        name: vault.name ?? "test",
        path: vaultDir,
        description: vault.description ?? "",
        guideFiles: vault.guideFiles ?? ["CLAUDE.md", "AGENTS.md", "index.md"],
        logFile: vault.logFile === undefined ? "log.md" : vault.logFile,
        readonly: vault.readonly ?? [],
        ignore: vault.ignore ?? [".obsidian/**", ".git/**", ".trash/**"],
      },
    ],
  };
  return { config, root, configFile };
}

const FIXTURE_DIR = fileURLToPath(new URL("./fixtures/vault", import.meta.url));

/**
 * Copies the committed fixture vault (test/fixtures/vault) into a fresh temp dir so tests may
 * write freely, and returns a Config for it. Call `cleanup()` when done.
 */
export function makeFixtureVault(overrides: Partial<VaultConfig> = {}): {
  config: Config;
  vault: VaultConfig;
  root: string;
  cleanup: () => void;
} {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "obm-fixture-")));
  const vaultDir = path.join(root, "vault");
  cpSync(FIXTURE_DIR, vaultDir, { recursive: true });
  const vault: VaultConfig = {
    name: "fixture",
    path: vaultDir,
    description: "Synthetic test vault",
    guideFiles: ["CLAUDE.md", "AGENTS.md", "index.md"],
    logFile: "log.md",
    readonly: ["raw/**"],
    ignore: [".obsidian/**", ".git/**", ".trash/**"],
    ...overrides,
  };
  return {
    config: { configPath: path.join(root, "vaults.yaml"), vaults: [vault] },
    vault,
    root,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

/** Connects an in-memory MCP client to a fresh server for `config`. */
export async function connectClient(config: Config): Promise<Client> {
  const { createServer } = await import("../src/server.js");
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([createServer(config).connect(serverT), client.connect(clientT)]);
  return client;
}

/**
 * True when the filesystem holding `dir` ignores letter case (default on macOS and Windows,
 * not on Linux). Tests that rely on case-insensitive lookups should branch on this.
 */
export function isCaseInsensitiveFs(dir: string): boolean {
  const name = `.case-probe-${process.pid}`;
  const probe = path.join(dir, name);
  writeFileSync(probe, "");
  try {
    return existsSync(path.join(dir, name.toUpperCase()));
  } finally {
    rmSync(probe, { force: true });
  }
}
