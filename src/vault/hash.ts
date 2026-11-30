import { createHash } from "node:crypto";

/** SHA-256 (hex) of file content; used as the optimistic-concurrency token for edits. */
export function hashContent(content: Buffer | string): string {
  return createHash("sha256").update(content).digest("hex");
}
