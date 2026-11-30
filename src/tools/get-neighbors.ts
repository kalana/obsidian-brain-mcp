import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Config } from "../config/index.js";
import { MAX_DEPTH, MAX_NODES, getNeighbors } from "../graph/neighbors.js";
import { findVault } from "../vault/index.js";
import { ok, safe } from "./util.js";

export function registerGetNeighbors(server: McpServer, config: Config): void {
  server.registerTool(
    "get_neighbors",
    {
      description:
        "Explore the neighbourhood of a note in the vault's link graph: all notes within N link-hops, " +
        "with each note's distance, the note it was reached through, and the links between them. " +
        "Use it to see what a topic is connected to, to find the right place (and the right parent or " +
        "related notes) for new content, or to spot clusters. Depth 1 equals get_links without the " +
        "detail; larger depths are capped by `max_nodes`. Identify the note with exactly one of " +
        "`path` or `name`.",
      inputSchema: {
        vault: z.string().describe("Vault name from list_vaults."),
        path: z.string().optional().describe("Vault-relative path of the starting note."),
        name: z.string().optional().describe("Title or alias of the starting note."),
        depth: z
          .number()
          .int()
          .min(1)
          .max(MAX_DEPTH)
          .optional()
          .describe(`How many link-hops to explore, 1-${MAX_DEPTH} (default 1).`),
        direction: z
          .enum(["both", "outgoing", "incoming"])
          .optional()
          .describe(
            "'outgoing' follows links the notes contain, 'incoming' follows backlinks, 'both' (default) either.",
          ),
        max_nodes: z
          .number()
          .int()
          .min(1)
          .max(MAX_NODES)
          .optional()
          .describe(
            `Stop after this many notes (default 50, max ${MAX_NODES}); \`truncated\` tells you.`,
          ),
      },
    },
    safe(async (args) => {
      const vault = findVault(config, args.vault);
      const result = getNeighbors(vault, {
        path: args.path,
        name: args.name,
        depth: args.depth,
        direction: args.direction,
        maxNodes: args.max_nodes,
      });
      return ok({ vault: vault.name, ...result });
    }),
  );
}
