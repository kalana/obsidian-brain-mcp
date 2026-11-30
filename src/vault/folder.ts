import { statSync } from "node:fs";
import type { VaultConfig } from "../config/index.js";
import { PathError, resolveVaultPath } from "./paths.js";

/**
 * Validates an optional `folder` argument and turns it into a path prefix ("" = whole vault,
 * otherwise "folder/sub/"). Goes through the path-safety layer: ignored, outside, missing and
 * non-folder paths raise PathError.
 */
export function resolveFolderPrefix(vault: VaultConfig, folder: string | undefined): string {
  if (folder === undefined || folder.trim() === "") return "";
  const dir = resolveVaultPath(vault, folder, { mustExist: true });
  if (!statSync(dir.abs).isDirectory()) {
    throw new PathError("INVALID_PATH", `"${folder}" is a file, not a folder.`);
  }
  return dir.rel === "" ? "" : `${dir.rel}/`;
}

/** Case-insensitive prefix test matching how resolveVaultPath treats paths. */
export function isUnderPrefix(relPath: string, prefix: string): boolean {
  return !prefix || relPath.toLowerCase().startsWith(prefix.toLowerCase());
}
