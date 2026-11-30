import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PathError, resolveVaultPath } from "./paths.js";

let base: string;
let root: string;
let outside: string;
let vault: { path: string; ignore: string[]; readonly: string[] };

function touch(abs: string): void {
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, "x");
}

function trySymlink(target: string, linkPath: string, type?: "dir" | "file"): boolean {
  try {
    symlinkSync(target, linkPath, type);
    return true;
  } catch {
    return false; // e.g. Windows without symlink privilege
  }
}

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof PathError ? e.code : `other:${String(e)}`;
  }
  return undefined;
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), "obm-paths-")));
  root = path.join(base, "vault");
  outside = path.join(base, "outside");
  touch(path.join(root, "wiki", "a.md"));
  touch(path.join(root, ".obsidian", "app.json"));
  touch(path.join(root, ".git", "HEAD"));
  touch(path.join(root, "raw", "src.md"));
  touch(path.join(outside, "secret.md"));
  vault = {
    path: root,
    ignore: [".obsidian/**", ".git/**", ".trash/**"],
    readonly: ["raw/**"],
  };
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe("resolveVaultPath: basics", () => {
  it("resolves an existing note", () => {
    const r = resolveVaultPath(vault, "wiki/a.md", { mustExist: true });
    expect(r).toEqual({ abs: path.join(root, "wiki", "a.md"), rel: "wiki/a.md", exists: true });
  });

  it("normalizes ./, duplicate slashes and backslashes", () => {
    expect(resolveVaultPath(vault, "./wiki//a.md").rel).toBe("wiki/a.md");
    expect(resolveVaultPath(vault, "wiki\\a.md").rel).toBe("wiki/a.md");
  });

  it("resolves not-yet-existing paths inside the vault", () => {
    const r = resolveVaultPath(vault, "wiki/new/deep/n.md", { access: "write" });
    expect(r.exists).toBe(false);
    expect(r.abs).toBe(path.join(root, "wiki", "new", "deep", "n.md"));
  });

  it("allows the vault root for reads, not writes", () => {
    expect(resolveVaultPath(vault, "").rel).toBe("");
    expect(code(() => resolveVaultPath(vault, "", { access: "write" }))).toBe("INVALID_PATH");
  });

  it("reports NOT_FOUND when mustExist", () => {
    expect(code(() => resolveVaultPath(vault, "wiki/nope.md", { mustExist: true }))).toBe(
      "NOT_FOUND",
    );
  });
});

describe("resolveVaultPath: traversal and absolute paths", () => {
  it.each(["../outside/secret.md", "wiki/../../outside/secret.md", "..", "wiki/.."])(
    "rejects %s",
    (p) => {
      expect(code(() => resolveVaultPath(vault, p))).toBe("OUTSIDE_VAULT");
    },
  );

  it.each(["/etc/passwd", "C:\\Windows\\win.ini", "C:/x", "\\\\server\\share"])(
    "rejects absolute path %s",
    (p) => {
      expect(code(() => resolveVaultPath(vault, p))).toBe("INVALID_PATH");
    },
  );

  it("rejects NUL bytes", () => {
    expect(code(() => resolveVaultPath(vault, "wiki/a.md\u0000.png"))).toBe("INVALID_PATH");
  });
});

describe("resolveVaultPath: symlinks", () => {
  it("rejects a symlinked folder that escapes the vault", () => {
    if (!trySymlink(outside, path.join(root, "link"), "dir")) return;
    expect(code(() => resolveVaultPath(vault, "link/secret.md"))).toBe("OUTSIDE_VAULT");
    expect(code(() => resolveVaultPath(vault, "link/new.md", { access: "write" }))).toBe(
      "OUTSIDE_VAULT",
    );
  });

  it("rejects a symlinked file that escapes the vault", () => {
    if (!trySymlink(path.join(outside, "secret.md"), path.join(root, "wiki", "s.md"), "file")) {
      return;
    }
    expect(code(() => resolveVaultPath(vault, "wiki/s.md"))).toBe("OUTSIDE_VAULT");
  });

  it("rejects broken symlinks", () => {
    if (!trySymlink(path.join(base, "missing"), path.join(root, "wiki", "dead.md"), "file")) {
      return;
    }
    expect(code(() => resolveVaultPath(vault, "wiki/dead.md"))).toBe("OUTSIDE_VAULT");
  });

  it("allows symlinks that stay inside the vault", () => {
    if (!trySymlink(path.join(root, "wiki"), path.join(root, "alias"), "dir")) return;
    expect(resolveVaultPath(vault, "alias/a.md", { mustExist: true }).rel).toBe("wiki/a.md");
  });

  it("applies ignore rules to the symlink's real target", () => {
    if (!trySymlink(path.join(root, ".git"), path.join(root, "sneaky"), "dir")) return;
    expect(code(() => resolveVaultPath(vault, "sneaky/HEAD"))).toBe("IGNORED");
  });
});

describe("resolveVaultPath: ignore and readonly", () => {
  it("blocks ignored folders and their contents, in any letter case", () => {
    for (const p of [".obsidian", ".obsidian/app.json", ".git/HEAD", ".OBSIDIAN/app.json"]) {
      expect(code(() => resolveVaultPath(vault, p))).toBe("IGNORED");
    }
  });

  it("allows reading but not writing readonly paths", () => {
    expect(resolveVaultPath(vault, "raw/src.md").rel).toBe("raw/src.md");
    expect(code(() => resolveVaultPath(vault, "raw/src.md", { access: "write" }))).toBe("READONLY");
    expect(code(() => resolveVaultPath(vault, "raw/new/x.md", { access: "write" }))).toBe(
      "READONLY",
    );
    expect(code(() => resolveVaultPath(vault, "RAW/src.md", { access: "write" }))).toBe("READONLY");
  });

  it("blocks writing into ignored paths", () => {
    expect(code(() => resolveVaultPath(vault, ".obsidian/x.md", { access: "write" }))).toBe(
      "IGNORED",
    );
  });
});

describe("resolveVaultPath: file names on write", () => {
  it.each(["a:b.md", "a?.md", 'q".md', "a|b.md", "name.", "name "])("rejects %s", (n) => {
    expect(code(() => resolveVaultPath(vault, `wiki/${n}`, { access: "write" }))).toBe(
      "INVALID_PATH",
    );
  });

  it("rejects writing under a parent that is a file", () => {
    expect(code(() => resolveVaultPath(vault, "wiki/a.md/child.md", { access: "write" }))).toBe(
      "INVALID_PATH",
    );
  });

  it("does not restrict reads of oddly named paths", () => {
    expect(code(() => resolveVaultPath(vault, "wiki/what?.md"))).toBeUndefined();
  });
});
