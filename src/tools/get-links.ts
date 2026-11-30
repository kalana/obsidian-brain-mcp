import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Config } from "../config/index.js";
import { MAX_LINK_LIMIT, getLinks } from "../graph/links.js";
import { findVault } from "../vault/index.js";
import { ok, safe } from "./util.js";

export function registerGetLinks(server: McpServer, config: Config): void {
  server.registerTool(
    "get_links",
    {
      description:
        "Show how a note connects to the rest of the vault: its outgoing links (resolved to note " +
        "paths, with broken ones flagged) and its backlinks (notes that link to it), each with the " +
        "line it appears on. Links in frontmatter such as `parent: [[X]]` count. Use it to find " +
        "related notes before writing, to see what a note is part of, and to check what depends " +
        "on a note before renaming or deleting it. Identify the note with exactly one of `path` " +
        "or `name`.",
      inputSchema: {
        vault: z.string().describe("Vault name from list_vaults."),
        path: z.string().optional().describe("Vault-relative path, e.g. 'wiki/concepts/Alpha.md'."),
        name: z.string().optional().describe("Note title or alias, e.g. 'Alpha'."),
        direction: z
          .enum(["both", "outgoing", "backlinks"])
          .optional()
          .describe("Which links to return. Default 'both'."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_LINK_LIMIT)
          .optional()
          .describe("Max entries per list (default 200); `counts` always shows the full totals."),
        include_context: z
          .boolean()
          .optional()
          .describe("Include the text of each link's line (default true)."),
      },
    },
    safe(async (args) => {
      const vault = findVault(config, args.vault);
      const result = getLinks(vault, {
        path: args.path,
        name: args.name,
        direction: args.direction,
        limit: args.limit,
        includeContext: args.include_context,
      });
      return ok({ vault: vault.name, ...result });
    }),
  );
}
