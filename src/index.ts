#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ConfigError, loadConfig, resolveConfigPath } from "./config/index.js";
import { logger } from "./logger.js";
import { createServer } from "./server.js";

async function main(): Promise<void> {
  const config = loadConfig(resolveConfigPath());
  logger.info(`loaded ${config.vaults.length} vault(s) from ${config.configPath}`);
  const server = createServer(config);
  await server.connect(new StdioServerTransport());
  logger.info("server started on stdio");
}

main().catch((err: unknown) => {
  if (err instanceof ConfigError) logger.error(err.message);
  else logger.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
  process.exit(1);
});
