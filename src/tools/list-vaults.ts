import { existsSync } from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Config, VaultConfig } from "../config/index.js";
import { createIgnoreMatcher, toPosix, walkNotes } from "../vault/index.js";

export interface VaultSummary {
  name: string;
  description: string;
  note_count: number;
  guide_files_found: string[];
  guide_files_missing: string[];
  readonly_globs: string[];
}

export function summarizeVault(vault: VaultConfig): VaultSummary {
  const ignored = createIgnoreMatcher(vault.ignore);
  const found: string[] = [];
  const missing: string[] = [];
  for (const file of vault.guideFiles) {
    if (!ignored(toPosix(file)) && existsSync(path.join(vault.path, file))) found.push(file);
    else missing.push(file);
  }
  return {
    name: vault.name,
    description: vault.description,
    note_count: walkNotes(vault).length,
    guide_files_found: found,
    guide_files_missing: missing,
    readonly_globs: vault.readonly,
  };
}

export function registerListVaults(server: McpServer, config: Config): void {
  server.registerTool(
    "list_vaults",
    {
      description:
        "List the Obsidian vaults available through this server, with a description of what " +
        "each is for. Call this first to choose the right vault for the user's content; if " +
        "more than one vault plausibly fits, ask the user. Pass the chosen vault's `name` to " +
        "other tools.",
    },
    async () => {
      const vaults = config.vaults.map(summarizeVault);
      return {
        content: [{ type: "text", text: JSON.stringify({ vaults }, null, 2) }],
        structuredContent: { vaults },
      };
    },
  );
}
