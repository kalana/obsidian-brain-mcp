import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { VaultConfig } from "../config/index.js";
import { MAX_GUIDE_BYTES, readGuideFile, tailLines } from "./guide-io.js";
import { PathError } from "./paths.js";

let base: string;
let vault: VaultConfig;

function put(rel: string, content: string | Buffer): void {
  const abs = path.join(vault.path, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(path.join(os.tmpdir(), "obm-guide-")));
  const root = path.join(base, "vault");
  mkdirSync(root);
  vault = {
    name: "t",
    path: root,
    description: "",
    guideFiles: [],
    logFile: null,
    readonly: [],
    ignore: [".obsidian/**"],
  };
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe("readGuideFile", () => {
  it("reads a file in full", () => {
    put("CLAUDE.md", "# Rules\nBe nice.\n");
    expect(readGuideFile(vault, "CLAUDE.md")).toEqual({
      path: "CLAUDE.md",
      content: "# Rules\nBe nice.\n",
      truncated: false,
    });
  });

  it("returns null for a missing file", () => {
    expect(readGuideFile(vault, "AGENTS.md")).toBeNull();
  });

  it("strips a BOM and preserves non-ASCII text", () => {
    put("CLAUDE.md", Buffer.from("﻿Café 日本語"));
    expect(readGuideFile(vault, "CLAUDE.md")?.content).toBe("Café 日本語");
  });

  it("reports the canonical path regardless of input case/separators", () => {
    put("docs/Guide.md", "x");
    expect(readGuideFile(vault, "docs\\Guide.md")?.path).toBe("docs/Guide.md");
  });

  it("enforces path safety", () => {
    put(".obsidian/app.md", "secret");
    const code = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        return (e as PathError).code;
      }
    };
    expect(code(() => readGuideFile(vault, ".obsidian/app.md"))).toBe("IGNORED");
    expect(code(() => readGuideFile(vault, "../x.md"))).toBe("OUTSIDE_VAULT");
    expect(code(() => readGuideFile(vault, "/etc/passwd"))).toBe("INVALID_PATH");
  });

  it("rejects symlinks that leave the vault", () => {
    writeFileSync(path.join(base, "outside.md"), "secret");
    try {
      symlinkSync(path.join(base, "outside.md"), path.join(vault.path, "link.md"), "file");
    } catch {
      return; // no symlink privilege (Windows)
    }
    expect(() => readGuideFile(vault, "link.md")).toThrow(PathError);
  });

  it("rejects a folder", () => {
    mkdirSync(path.join(vault.path, "dir"));
    expect(() => readGuideFile(vault, "dir")).toThrow(/folder/);
  });

  it("truncates oversized files from the start without splitting a character", () => {
    // 'é' is 2 bytes; make the cap land in the middle of one.
    put("big.md", "é".repeat(MAX_GUIDE_BYTES));
    const r = readGuideFile(vault, "big.md")!;
    expect(r.truncated).toBe(true);
    expect(r.content).not.toContain("�");
    expect(Buffer.byteLength(r.content)).toBeLessThanOrEqual(MAX_GUIDE_BYTES);
    expect(r.content.startsWith("éé")).toBe(true);
  });

  it("keeps the end of oversized files with from: 'end', dropping the partial first line", () => {
    const lines = Array.from({ length: 40_000 }, (_v, i) => `line ${i}`);
    put("log.md", lines.join("\n") + "\n");
    const r = readGuideFile(vault, "log.md", { from: "end" })!;
    expect(r.truncated).toBe(true);
    expect(r.content.endsWith("line 39999\n")).toBe(true);
    expect(r.content).not.toContain("�");
    const first = r.content.split("\n")[0]!;
    expect(first).toMatch(/^line \d+$/); // a whole line, not a fragment
    expect(first).not.toBe("line 0");
  });

  it("does not flag files at exactly the cap", () => {
    put("edge.md", "a".repeat(MAX_GUIDE_BYTES));
    expect(readGuideFile(vault, "edge.md")?.truncated).toBe(false);
  });
});

describe("tailLines", () => {
  it.each([
    ["a\nb\nc", 2, "b\nc"],
    ["a\nb\nc\n", 2, "b\nc"],
    ["a\nb\nc\n\n\n", 2, "b\nc"],
    ["a\r\nb\r\nc\r\n", 2, "b\nc"],
    ["a\nb", 10, "a\nb"],
    ["only", 1, "only"],
    ["a\n\nb", 3, "a\n\nb"],
    ["", 5, ""],
    ["\n\n", 5, ""],
    ["a\nb", 0, ""],
    ["a\nb", -1, ""],
  ])("tailLines(%j, %i) = %j", (input, n, expected) => {
    expect(tailLines(input, n)).toBe(expected);
  });
});
