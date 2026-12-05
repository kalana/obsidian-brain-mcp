import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";
import { makeFixtureVault, makeTempConfig } from "../../test/helpers.js";
import { listTags } from "./tags.js";

let fx: ReturnType<typeof makeFixtureVault>;
beforeEach(() => {
  fx = makeFixtureVault();
});
afterEach(() => fx.cleanup());

const pairs = (r: ReturnType<typeof listTags>) => r.tags.map((t) => [t.tag, t.notes]);

describe("listTags", () => {
  it("counts notes per tag, from frontmatter and inline tags", () => {
    const r = listTags(fx.vault);
    expect(r.tags.find((t) => t.tag === "demo")?.notes).toBe(2); // Alpha and Beta
    expect(r.tags.find((t) => t.tag === "beta-inline")?.notes).toBe(1);
    expect(r.tags.find((t) => t.tag === "area/sub")?.notes).toBe(1);
  });

  it("sorts by count descending, then by name", () => {
    const r = listTags(fx.vault);
    expect(r.tags[0]).toEqual({ tag: "demo", notes: 2 });
    const ones = r.tags.filter((t) => t.notes === 1).map((t) => t.tag);
    expect(ones).toEqual([...ones].sort((a, b) => a.localeCompare(b)));
  });

  it("groups tags case-insensitively and keeps the first spelling", () => {
    const t = makeTempConfig({
      "a.md": "---\ntags: [Project]\n---\n#project/x",
      "b.md": "#PROJECT #other",
    });
    try {
      const r = listTags(t.config.vaults[0]!);
      expect(r.tags).toEqual([
        { tag: "Project", notes: 2 },
        { tag: "other", notes: 1 },
        { tag: "project/x", notes: 1 },
      ]);
    } finally {
      rmSync(t.root, { recursive: true, force: true });
    }
  });

  it("restricts counting to a folder", () => {
    const r = listTags(fx.vault, { folder: "wiki/entities" });
    expect(pairs(r)).toEqual([
      ["orphan", 1],
      ["tool", 1],
    ]);
  });

  it("applies minCount", () => {
    const r = listTags(fx.vault, { minCount: 2 });
    expect(pairs(r)).toEqual([["demo", 2]]);
    expect(r.total).toBe(1);
  });

  it("paginates and reports nextOffset", () => {
    const all = listTags(fx.vault);
    const page = listTags(fx.vault, { limit: 2, offset: 1 });
    expect(page.tags).toEqual(all.tags.slice(1, 3));
    expect(page.total).toBe(all.total);
    expect(page.nextOffset).toBe(3);
    const last = listTags(fx.vault, { limit: 1000, offset: 0 });
    expect(last.nextOffset).toBeUndefined();
  });
});
