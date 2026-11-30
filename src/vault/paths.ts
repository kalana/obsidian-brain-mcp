import { lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import type { VaultConfig } from "../config/index.js";
import { createIgnoreMatcher, toPosix } from "./walk.js";

export type PathErrorCode =
  "INVALID_PATH" | "OUTSIDE_VAULT" | "IGNORED" | "READONLY" | "NOT_FOUND" | "AMBIGUOUS";

export class PathError extends Error {
  override name = "PathError";
  constructor(
    readonly code: PathErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface ResolveOptions {
  /** "write" additionally enforces the vault's readonly globs. Default "read". */
  access?: "read" | "write";
  /** Fail with NOT_FOUND when the target does not exist. Default false. */
  mustExist?: boolean;
}

export interface ResolvedPath {
  /** Absolute, symlink-resolved path on disk. */
  abs: string;
  /** Forward-slash path relative to the vault root, in the filesystem's canonical case. "" = root. */
  rel: string;
  exists: boolean;
}

type VaultPaths = Pick<VaultConfig, "path" | "ignore" | "readonly">;

// Characters Obsidian and Windows refuse in file names; also checked on writes everywhere
// so a vault stays portable between operating systems.
// eslint-disable-next-line no-control-regex -- control characters are exactly what we reject
const FORBIDDEN_NAME_CHARS = /[<>:"|?*\u0000-\u001f]/;

function isInside(root: string, target: string): boolean {
  const r = path.relative(root, target);
  return r === "" || (r !== ".." && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r));
}

function isErrno(err: unknown, code: string): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === code;
}

/** Normalizes user input into clean relative segments, or throws INVALID_PATH. */
function toSegments(input: string): string[] {
  if (typeof input !== "string") throw new PathError("INVALID_PATH", "Path must be a string.");
  if (input.includes("\u0000")) throw new PathError("INVALID_PATH", "Path contains a NUL byte.");

  const unified = input.replace(/\\/g, "/");
  if (unified.startsWith("/") || /^[A-Za-z]:/.test(unified)) {
    throw new PathError(
      "INVALID_PATH",
      `Path must be relative to the vault root, not absolute: "${input}".`,
    );
  }
  const segments: string[] = [];
  for (const seg of unified.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      throw new PathError("OUTSIDE_VAULT", `Path may not contain "..": "${input}".`);
    }
    segments.push(seg);
  }
  return segments;
}

/**
 * The single gate between user-supplied paths and the filesystem. Every read and write in the
 * server must resolve its target through this function.
 *
 * Guarantees on success: the target (and every existing parent) is inside the vault after
 * symlink resolution, is not ignored, and — for write access — is not readonly.
 */
export function resolveVaultPath(
  vault: VaultPaths,
  input: string,
  opts: ResolveOptions = {},
): ResolvedPath {
  const access = opts.access ?? "read";
  const segments = toSegments(input);
  const ignored = createIgnoreMatcher(vault.ignore);
  const readonly = createIgnoreMatcher(vault.readonly);

  const isIgnored = (rel: string): boolean => rel !== "" && (ignored(rel) || ignored(`${rel}/x`));
  const isReadonly = (rel: string): boolean =>
    rel !== "" && (readonly(rel) || readonly(`${rel}/x`));

  const checkPolicy = (rel: string): void => {
    if (isIgnored(rel)) {
      throw new PathError("IGNORED", `"${rel}" is not accessible: it is excluded from this vault.`);
    }
    if (access === "write") {
      if (rel === "") throw new PathError("INVALID_PATH", "Cannot write to the vault root itself.");
      if (isReadonly(rel)) {
        throw new PathError(
          "READONLY",
          `"${rel}" is read-only in this vault and cannot be modified.`,
        );
      }
      for (const seg of segments) {
        if (FORBIDDEN_NAME_CHARS.test(seg) || /[. ]$/.test(seg)) {
          throw new PathError(
            "INVALID_PATH",
            `"${seg}" is not a valid file name (avoid < > : " | ? * , control characters, and trailing dots or spaces).`,
          );
        }
      }
    }
  };

  // 1. Policy on the lexical path (cheap, and avoids touching the disk for forbidden paths).
  checkPolicy(segments.join("/"));

  // 2. Resolve symlinks: find the deepest existing ancestor and canonicalize it.
  const root = realpathSync.native(vault.path);
  let depth = segments.length;
  let realExisting = root;
  for (; depth >= 0; depth--) {
    const candidate = path.join(root, ...segments.slice(0, depth));
    try {
      realExisting = realpathSync.native(candidate);
      break;
    } catch (err) {
      if (isErrno(err, "ENOTDIR")) {
        throw new PathError("INVALID_PATH", `A parent of "${input}" is a file, not a folder.`);
      }
      if (!isErrno(err, "ENOENT")) throw err;
      let dangling = false;
      try {
        lstatSync(candidate);
        dangling = true;
      } catch {
        /* really absent */
      }
      if (dangling) {
        throw new PathError("OUTSIDE_VAULT", `"${input}" is a broken symbolic link.`);
      }
    }
  }

  if (!isInside(root, realExisting)) {
    throw new PathError("OUTSIDE_VAULT", `"${input}" resolves outside the vault.`);
  }

  const remaining = segments.slice(depth);
  const abs = path.join(realExisting, ...remaining);
  const exists = remaining.length === 0;
  if (opts.mustExist && !exists) {
    throw new PathError("NOT_FOUND", `"${input}" does not exist in the vault.`);
  }

  // 3. Policy again on the canonical path (catches symlinks into ignored/readonly areas
  //    and differences in letter case).
  const rel = toPosix(path.relative(root, abs));
  checkPolicy(rel);

  return { abs, rel, exists };
}
