/**
 * stdout is the MCP protocol channel for stdio servers, so all logging
 * MUST go to stderr. Never use console.log in this codebase.
 */
type Level = "debug" | "info" | "warn" | "error";

const order: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };

function threshold(): number {
  const env = process.env.OBSIDIAN_BRAIN_LOG_LEVEL as Level | undefined;
  return order[env ?? "info"] ?? order.info;
}

function write(level: Level, message: string): void {
  if (order[level] < threshold()) return;
  process.stderr.write(`[obsidian-brain-mcp] ${level}: ${message}\n`);
}

export const logger = {
  debug: (m: string) => write("debug", m),
  info: (m: string) => write("info", m),
  warn: (m: string) => write("warn", m),
  error: (m: string) => write("error", m),
};
