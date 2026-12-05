import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Config } from "../config/index.js";
import { MAX_TAG_LIMIT, findVault, listTags } from "../vault/index.js";
import { ok, safe } from "./util.js";

export function registerListTags(server: McpServer, config: Config): void {
  server.registerTool(
    "list_tags",
    {
      description:
        "List the tags used in a vault with the number of notes carrying each one (tags from " +
        "frontmatter and inline #tags, case-insensitive), most used first. Use it to see what " +
        "topics exist before choosing a tag for a note, or to find spelling variants. Paginated: " +
        "if `next_offset` is returned, call again with it as `offset`.",
      inputSchema: {
        vault: z.string().describe("Vault name from list_vaults."),
        folder: z
          .string()
          .optional()
          .describe("Only count notes under this folder, e.g. 'wiki/concepts'."),
        min_count: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Only tags used by at least this many notes. Default 1."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_TAG_LIMIT)
          .optional()
          .describe("Page size, default 200."),
        offset: z.number().int().min(0).optional().describe("Start index for pagination."),
      },
    },
    safe(async (args) => {
      const vault = findVault(config, args.vault);
      const result = listTags(vault, {
        folder: args.folder,
        minCount: args.min_count,
        limit: args.limit,
        offset: args.offset,
      });
      return ok({
        vault: vault.name,
        total: result.total,
        offset: result.offset,
        returned: result.tags.length,
        ...(result.nextOffset !== undefined ? { next_offset: result.nextOffset } : {}),
        tags: result.tags,
      });
    }),
  );
}
