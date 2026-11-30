import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_CONTEXT_CHARS, contextKey, loadLineContexts } from "./context.js";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "obm-ctx-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const put = (rel: string, content: string): void => {
  const abs = path.join(root, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, content);
};

describe("loadLineContexts", () => {
  it("returns trimmed lines keyed by path and line", () => {
    put("a/n.md", "one\n  two  \nthree\n");
    const out = loadLineContexts({ path: root }, new Map([["a/n.md", new Set([1, 2, 3])]]));
    expect(out.get(contextKey("a/n.md", 1))).toBe("one");
    expect(out.get(contextKey("a/n.md", 2))).toBe("two");
    expect(out.get(contextKey("a/n.md", 3))).toBe("three");
  });

  it("caps long lines", () => {
    put("n.md", "y".repeat(MAX_CONTEXT_CHARS + 50));
    const text = loadLineContexts({ path: root }, new Map([["n.md", new Set([1])]])).get(
      contextKey("n.md", 1),
    )!;
    expect(text).toBe(`${"y".repeat(MAX_CONTEXT_CHARS)}…`);
  });

  it("omits unreadable files and out-of-range lines", () => {
    put("n.md", "only");
    const out = loadLineContexts(
      { path: root },
      new Map([
        ["n.md", new Set([1, 2, 0])],
        ["missing.md", new Set([1])],
      ]),
    );
    expect([...out.keys()]).toEqual([contextKey("n.md", 1)]);
  });

  it("keeps an empty line as an empty string", () => {
    put("n.md", "a\n\nb");
    const out = loadLineContexts({ path: root }, new Map([["n.md", new Set([2])]]));
    expect(out.get(contextKey("n.md", 2))).toBe("");
  });
});
