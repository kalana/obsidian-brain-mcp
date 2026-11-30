import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Config } from "../config/index.js";
import { MAX_LOG_LINES, findVault, getVaultGuide } from "../vault/index.js";
import { ok, safe } from "./util.js";

export function registerGetVaultGuide(server: McpServer, config: Config): void {
  server.registerTool(
    "get_vault_guide",
    {
      description:
        "Get a vault's own instructions: its schema/convention files (e.g. CLAUDE.md, AGENTS.md), " +
        "its index, and the most recent log entries. CALL THIS BEFORE WRITING to a vault and follow " +
        "its conventions (folder layout, frontmatter, linking, naming, workflows): they differ per " +
        "vault and this server enforces none of them. Also shows which paths are read-only.",
      inputSchema: {
        vault: z.string().describe("Vault name from list_vaults."),
        log_lines: z
          .number()
          .int()
          .min(0)
          .max(MAX_LOG_LINES)
          .optional()
          .describe("How many trailing log lines to include (default 20; 0 to skip)."),
      },
    },
    safe(async (args) => {
      const vault = findVault(config, args.vault);
      return ok({ ...getVaultGuide(vault, { logLines: args.log_lines }) });
    }),
  );
}
