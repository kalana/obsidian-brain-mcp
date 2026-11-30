import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Config } from "../config/index.js";
import { findVault, readNote } from "../vault/index.js";
import { ok, safe } from "./util.js";

export function registerReadNote(server: McpServer, config: Config): void {
  server.registerTool(
    "read_note",
    {
      description:
        "Read one note: parsed frontmatter, body, headings outline, outgoing links, tags and a " +
        "content `hash`. Identify the note with exactly one of `path` (vault-relative, `.md` " +
        "optional) or `name` (its title, resolved like an Obsidian link; ambiguous names return " +
        "the candidate paths). Use `section` to read just one heading's content, or " +
        "`frontmatter_only` for cheap metadata. Keep the returned `hash` if you plan to edit.",
      inputSchema: {
        vault: z.string().describe("Vault name from list_vaults."),
        path: z.string().optional().describe("Vault-relative path, e.g. 'wiki/concepts/Alpha.md'."),
        name: z.string().optional().describe("Note title, e.g. 'Alpha' or 'folder/Alpha'."),
        section: z
          .string()
          .optional()
          .describe("Heading text; returns that heading and everything under it."),
        section_occurrence: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Which match to use if the heading text appears more than once (1-based)."),
        frontmatter_only: z
          .boolean()
          .optional()
          .describe("Skip the body; return metadata, headings, links and tags only."),
      },
    },

    safe(async (args) => {
      const vault = findVault(config, args.vault);
      const note = readNote(vault, {
        path: args.path,
        name: args.name,
        section: args.section,
        occurrence: args.section_occurrence,
        frontmatterOnly: args.frontmatter_only,
      });

      return ok({ vault: vault.name, ...note });
    }),
  );
}
