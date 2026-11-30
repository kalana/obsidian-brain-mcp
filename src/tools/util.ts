import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ConfigError } from "../config/index.js";
import { NotImplementedError } from "../errors.js";
import { logger } from "../logger.js";
import { PathError, VaultNotFoundError } from "../vault/index.js";

/** Successful result carrying both machine-readable and human-readable forms. */
export function ok(data: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

/** Wraps a handler so expected failures become clear MCP tool errors instead of crashes. */
export function safe<A>(
  handler: (args: A) => CallToolResult | Promise<CallToolResult>,
): (args: A) => Promise<CallToolResult> {
  return async (args) => {
    try {
      return await handler(args);
    } catch (err) {
      if (
        err instanceof PathError ||
        err instanceof VaultNotFoundError ||
        err instanceof ConfigError ||
        err instanceof NotImplementedError
      ) {
        return { isError: true, content: [{ type: "text", text: err.message }] };
      }
      logger.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
      return {
        isError: true,
        content: [{ type: "text", text: "Internal error; see the server log for details." }],
      };
    }
  };
}
