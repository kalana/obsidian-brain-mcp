import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Config } from "../config/index.js";
import { MAX_BROKEN_LIMIT, findBrokenLinks } from "../graph/broken-links.js";
import { findVault } from "../vault/index.js";
import { ok, safe } from "./util.js";

export function registerFindBrokenLinks(server: McpServer, config: Config): void {
  server.registerTool(
    "find_broken_links",
    {
      description:
        "List wikilinks that point to notes which do not exist: each with the note it is written " +
        "in, the line, and the missing target. Includes links in frontmatter (e.g. `parent`). " +
        "Attachments such as images are not checked. Use it for vault health checks, to find stubs " +
        "that still need creating, and after renaming or deleting notes. Some broken links are " +
        "intentional (e.g. history in a log file), so review before fixing.",
      inputSchema: {
        vault: z.string().describe("Vault name from list_vaults."),
        folder: z
          .string()
          .optional()
          .describe("Only report links written in notes under this folder."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_BROKEN_LIMIT)
          .optional()
          .describe("Page size, default 100."),
        offset: z.number().int().min(0).optional().describe("Start index for pagination."),
        include_context: z
          .boolean()
          .optional()
          .describe("Include the text of each link's line (default true)."),
      },
    },
    safe(async (args) => {
      const vault = findVault(config, args.vault);
      const result = findBrokenLinks(vault, {
        folder: args.folder,
        limit: args.limit,
        offset: args.offset,
        includeContext: args.include_context,
      });
      return ok({
        vault: vault.name,
        examined: result.examined,
        total: result.total,
        offset: result.offset,
        returned: result.links.length,
        ...(result.nextOffset !== undefined ? { next_offset: result.nextOffset } : {}),
        links: result.links,
      });
    }),
  );
}
