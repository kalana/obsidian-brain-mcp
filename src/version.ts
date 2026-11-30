import { readFileSync } from "node:fs";

export const SERVER_NAME = "obsidian-brain-mcp";

/** Reads the version from package.json (works from both src/ and dist/). */
export function getVersion(): string {
  try {
    const url = new URL("../package.json", import.meta.url);
    const pkg = JSON.parse(readFileSync(url, "utf8")) as { version?: string };
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}
