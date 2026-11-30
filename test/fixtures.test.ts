import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveVaultPath, walkNotes } from "../src/vault/index.js";
import { makeFixtureVault } from "./helpers.js";

let fx: ReturnType<typeof makeFixtureVault>;
beforeEach(() => {
  fx = makeFixtureVault();
});
afterEach(() => fx.cleanup());

describe("fixture vault", () => {
  it("contains exactly the documented visible notes", () => {
    expect(walkNotes(fx.vault)).toEqual([
      "CLAUDE.md",
      "archive/Notes.md",
      "daily/2024-01-01.md",
      "index.md",
      "log.md",
      "projects/Notes.md",
      "raw/source-one.md",
      "wiki/concepts/Alpha.md",
      "wiki/concepts/Beta.md",
      "wiki/concepts/Topics.md",
      "wiki/edge/EmptyFrontmatter.md",
      "wiki/edge/NoFrontmatter.md",
      "wiki/entities/Café Näme.md",
      "wiki/entities/Delta.md",
      "wiki/entities/Gamma.md",
    ]);
  });

  it("hides the ignored .obsidian folder", () => {
    expect(() => resolveVaultPath(fx.vault, ".obsidian/hidden.md")).toThrow(/excluded/);
  });

  it("treats raw/ as read-only", () => {
    expect(resolveVaultPath(fx.vault, "raw/source-one.md", { mustExist: true }).exists).toBe(true);
    expect(() => resolveVaultPath(fx.vault, "raw/source-one.md", { access: "write" })).toThrow(
      /read-only/,
    );
  });

  it("is an isolated copy: edits do not touch the committed fixture", () => {
    expect(fx.vault.path).not.toContain("test/fixtures");
  });
});
