import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Config } from "./config/index.js";
import { registerFindBrokenLinks } from "./tools/find-broken-links.js";
import { registerFindOrphans } from "./tools/find-orphans.js";
import { registerGetLinks } from "./tools/get-links.js";
import { registerGetNeighbors } from "./tools/get-neighbors.js";
import { registerGetVaultGuide } from "./tools/get-vault-guide.js";
import { registerListNotes } from "./tools/list-notes.js";
import { registerListTags } from "./tools/list-tags.js";
import { registerReadNote } from "./tools/read-note.js";
import { registerListVaults } from "./tools/list-vaults.js";
import { SERVER_NAME, getVersion } from "./version.js";

export function createServer(config: Config): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: getVersion() });

  server.registerTool(
    "ping",
    {
      description: "Health check. Returns 'pong' and the server version.",
    },
    async () => ({
      content: [{ type: "text", text: `pong (${SERVER_NAME} ${getVersion()})` }],
    }),
  );

  registerListVaults(server, config);
  registerListNotes(server, config);
  registerListTags(server, config);
  registerReadNote(server, config);
  registerGetVaultGuide(server, config);
  registerGetLinks(server, config);
  registerGetNeighbors(server, config);
  registerFindOrphans(server, config);
  registerFindBrokenLinks(server, config);

  return server;
}
