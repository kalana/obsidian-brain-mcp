import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { walkNotes } from "./walk.js";

let root: string;

function touch(rel: string): void {
  const abs = path.join(root, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, "x");
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "obm-walk-"));
  touch("a.md");
  touch("wiki/b.md");
  touch("wiki/deep/c.MD");
  touch("wiki/image.png");
  touch(".obsidian/workspace.md");
  touch(".git/x.md");
  touch("private/secret.md");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("walkNotes", () => {
  it("returns markdown notes sorted, relative, forward-slashed", () => {
    expect(walkNotes({ path: root, ignore: [".obsidian/**", ".git/**", "private/**"] })).toEqual([
      "a.md",
      "wiki/b.md",
      "wiki/deep/c.MD",
    ]);
  });

  it("prunes ignored directories but includes everything else", () => {
    expect(walkNotes({ path: root, ignore: [] })).toContain(".obsidian/workspace.md");
    expect(walkNotes({ path: root, ignore: ["wiki/**"] })).not.toContain("wiki/b.md");
  });

  it("ignores single files by glob", () => {
    expect(walkNotes({ path: root, ignore: ["**/b.md"] })).not.toContain("wiki/b.md");
  });
});
