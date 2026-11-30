import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Config } from "../config/index.js";
import { MAX_ORPHAN_LIMIT, findOrphans } from "../graph/orphans.js";
import { findVault } from "../vault/index.js";
import { ok, safe } from "./util.js";

export function registerFindOrphans(server: McpServer, config: Config): void {
  server.registerTool(
    "find_orphans",
    {
      description:
        "Find notes that are disconnected from the rest of the vault's link graph. Default kind " +
        "'isolated' = nothing links to the note and it links to nothing; 'no_inbound' = nothing links " +
        "to it; 'no_outbound' = it links to no other note. Links in frontmatter (e.g. `parent`) " +
        "count. Use it for vault health checks, or to find notes that still need to be wired into the " +
        "graph. Note that some notes (logs, indexes, daily notes) are orphans by design.",
      inputSchema: {
        vault: z.string().describe("Vault name from list_vaults."),
        kind: z
          .enum(["isolated", "no_inbound", "no_outbound"])
          .optional()
          .describe("Default 'isolated'."),
        folder: z.string().optional().describe("Only check notes under this folder."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_ORPHAN_LIMIT)
          .optional()
          .describe("Page size, default 100."),
        offset: z.number().int().min(0).optional().describe("Start index for pagination."),
      },
    },
    safe(async (args) => {
      const vault = findVault(config, args.vault);
      const result = findOrphans(vault, {
        kind: args.kind,
        folder: args.folder,
        limit: args.limit,
        offset: args.offset,
      });
      return ok({
        vault: vault.name,
        kind: result.kind,
        examined: result.examined,
        total: result.total,
        offset: result.offset,
        returned: result.notes.length,
        ...(result.nextOffset !== undefined ? { next_offset: result.nextOffset } : {}),
        notes: result.notes,
      });
    }),
  );
}
