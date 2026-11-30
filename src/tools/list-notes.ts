import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Config } from "../config/index.js";
import { MAX_LIMIT, findVault, listNotes } from "../vault/index.js";
import { ok, safe } from "./util.js";

export function registerListNotes(server: McpServer, config: Config): void {
  server.registerTool(
    "list_notes",
    {
      description:
        "List markdown notes in a vault, optionally filtered. Returns path, title, last-modified " +
        "time and size, sorted by path (or most recently modified first). Paginated: if " +
        "`next_offset` is returned, call again with it as `offset`. Use it to browse folders or " +
        "find recent changes; use `read_note` with `name` to open a note by title.",
      inputSchema: {
        vault: z.string().describe("Vault name from list_vaults."),
        folder: z
          .string()
          .optional()
          .describe("Only notes under this folder, e.g. 'wiki/concepts'."),
        glob: z
          .string()
          .optional()
          .describe("Only paths matching this glob, e.g. 'wiki/**/*.md' or '**/Notes.md'."),
        tag: z
          .string()
          .optional()
          .describe(
            "Only notes with this tag (frontmatter or inline). 'area' also matches 'area/sub'.",
          ),
        modified_since: z
          .string()
          .optional()
          .describe("Only notes modified at or after this ISO 8601 date/time, e.g. '2024-01-31'."),
        sort: z.enum(["path", "modified"]).optional().describe("Default 'path'."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_LIMIT)
          .optional()
          .describe("Page size, default 100."),
        offset: z.number().int().min(0).optional().describe("Start index for pagination."),
      },
    },
    safe(async (args) => {
      const vault = findVault(config, args.vault);
      const result = listNotes(vault, {
        folder: args.folder,
        glob: args.glob,
        tag: args.tag,
        modifiedSince: args.modified_since,
        sort: args.sort,
        limit: args.limit,
        offset: args.offset,
      });
      return ok({
        vault: vault.name,
        total: result.total,
        offset: result.offset,
        returned: result.notes.length,
        ...(result.nextOffset !== undefined ? { next_offset: result.nextOffset } : {}),
        notes: result.notes,
      });
    }),
  );
}
