import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isCaseInsensitiveFs, makeFixtureVault } from "../../test/helpers.js";
import { LinkIndex } from "./link-index.js";
import { findOrphans, type OrphanDeps } from "./orphans.js";
import { countLinks, matchesKind, type LinkCounts, type OrphanKind } from "./orphans-io.js";

let fx: ReturnType<typeof makeFixtureVault>;
beforeEach(() => {
  fx = makeFixtureVault();
});
afterEach(() => fx.cleanup());

/** Fake primitives: counts come from a table; classification is a simple rule. */
function fakeDeps(table: Record<string, LinkCounts> = {}) {
  const count = vi.fn(
    (_i: unknown, p: string): LinkCounts => table[p] ?? { inbound: 1, outbound: 1 },
  );
  const match = vi.fn((c: LinkCounts, kind: OrphanKind): boolean =>
    kind === "isolated"
      ? c.inbound === 0 && c.outbound === 0
      : kind === "no_inbound"
        ? c.inbound === 0
        : c.outbound === 0,
  );
  const deps: OrphanDeps = { countLinks: count, matchesKind: match };
  return { deps, count, match };
}

describe("findOrphans workflow", () => {
  it("examines every indexed note and returns those the classifier accepts, sorted by path", () => {
    const { deps, count } = fakeDeps({
      "wiki/entities/Delta.md": { inbound: 0, outbound: 0 },
      "daily/2024-01-01.md": { inbound: 0, outbound: 0 },
    });
    const r = findOrphans(fx.vault, {}, deps);
    expect(count).toHaveBeenCalledTimes(15);
    expect(r.examined).toBe(15);
    expect(r.total).toBe(2);
    expect(r.notes).toEqual([
      { path: "daily/2024-01-01.md", title: "2024-01-01", inbound: 0, outbound: 0 },
      { path: "wiki/entities/Delta.md", title: "Delta", inbound: 0, outbound: 0 },
    ]);
  });

  it("defaults to the 'isolated' kind and passes the requested kind through", () => {
    const { deps, match } = fakeDeps();
    expect(findOrphans(fx.vault, {}, deps).kind).toBe("isolated");
    expect(match.mock.calls[0]![1]).toBe("isolated");
    match.mockClear();
    expect(findOrphans(fx.vault, { kind: "no_inbound" }, deps).kind).toBe("no_inbound");
    expect(match.mock.calls[0]![1]).toBe("no_inbound");
  });

  it("restricts the examined notes to a folder (case-insensitively where the FS is)", () => {
    const { deps, count } = fakeDeps();
    const folder = isCaseInsensitiveFs(fx.vault.path) ? "WIKI/entities" : "wiki/entities";
    const r = findOrphans(fx.vault, { folder }, deps);
    expect(r.examined).toBe(3);
    const asked = count.mock.calls.map((c) => c[1] as string).sort();
    expect(asked).toEqual([
      "wiki/entities/Café Näme.md",
      "wiki/entities/Delta.md",
      "wiki/entities/Gamma.md",
    ]);
  });

  it("paginates the orphans", () => {
    const all = fakeDeps({});
    all.match.mockReturnValue(true);
    const first = findOrphans(fx.vault, { limit: 6 }, all.deps);
    expect(first.total).toBe(15);
    expect(first.notes).toHaveLength(6);
    expect(first.nextOffset).toBe(6);
    const last = findOrphans(fx.vault, { limit: 6, offset: 12 }, all.deps);
    expect(last.notes).toHaveLength(3);
    expect(last.nextOffset).toBeUndefined();
  });

  it("returns an empty result when nothing matches", () => {
    const { deps } = fakeDeps();
    expect(findOrphans(fx.vault, {}, deps)).toMatchObject({ total: 0, notes: [] });
  });

  it("rejects bad folders with path errors", () => {
    const { deps } = fakeDeps();
    expect(() => findOrphans(fx.vault, { folder: "nope" }, deps)).toThrow(/does not exist/);
    expect(() => findOrphans(fx.vault, { folder: ".obsidian" }, deps)).toThrow(/excluded/);
    expect(() => findOrphans(fx.vault, { folder: "index.md" }, deps)).toThrow(/not a folder|file/);
    expect(() => findOrphans(fx.vault, { folder: "../x" }, deps)).toThrow(/\.\./);
  });

  it("never examines notes in ignored folders", () => {
    const { deps, count } = fakeDeps();
    findOrphans(fx.vault, {}, deps);
    expect(count.mock.calls.some((c) => String(c[1]).startsWith(".obsidian"))).toBe(false);
  });
});

describe("countLinks", () => {
  let index: LinkIndex;
  beforeEach(() => {
    index = new LinkIndex(fx.vault);
    index.refresh();
  });

  it("counts body and frontmatter links between notes, ignoring broken links and attachments", () => {
    // Beta: parent (frontmatter) + 3 body links to Alpha; diagram.png is an attachment.
    // In: Alpha.related (fm), Topics (body), Gamma (parent fm + body), index (body).
    expect(countLinks(index, "wiki/concepts/Beta.md")).toEqual({ inbound: 5, outbound: 4 });
    // Gamma: Beta twice (parent + body); [[Missing Note]] is broken. In: index + daily.
    expect(countLinks(index, "wiki/entities/Gamma.md")).toEqual({ inbound: 2, outbound: 2 });
  });

  it("ignores self-links", () => {
    // projects/Notes links to itself via the ambiguous [[Notes]] and to archive/Notes explicitly.
    expect(countLinks(index, "projects/Notes.md")).toEqual({ inbound: 0, outbound: 1 });
    expect(countLinks(index, "archive/Notes.md")).toEqual({ inbound: 1, outbound: 0 });
  });

  it("returns zeros for unconnected notes and unknown paths", () => {
    expect(countLinks(index, "wiki/entities/Delta.md")).toEqual({ inbound: 0, outbound: 0 });
    expect(countLinks(index, "wiki/edge/NoFrontmatter.md")).toEqual({ inbound: 0, outbound: 0 }); // escaped brackets
    expect(countLinks(index, "does/not/exist.md")).toEqual({ inbound: 0, outbound: 0 });
  });
});

describe("matchesKind", () => {
  it.each([
    [{ inbound: 0, outbound: 0 }, "isolated", true],
    [{ inbound: 1, outbound: 0 }, "isolated", false],
    [{ inbound: 0, outbound: 2 }, "isolated", false],
    [{ inbound: 0, outbound: 0 }, "no_inbound", true],
    [{ inbound: 0, outbound: 3 }, "no_inbound", true],
    [{ inbound: 1, outbound: 3 }, "no_inbound", false],
    [{ inbound: 0, outbound: 0 }, "no_outbound", true],
    [{ inbound: 4, outbound: 0 }, "no_outbound", true],
    [{ inbound: 4, outbound: 1 }, "no_outbound", false],
  ] as [LinkCounts, OrphanKind, boolean][])("%j as %s -> %s", (counts, kind, expected) => {
    expect(matchesKind(counts, kind)).toBe(expected);
  });
});

describe("findOrphans with real primitives (fixture vault)", () => {
  const paths = (kind: OrphanKind, extra = {}) =>
    findOrphans(fx.vault, { kind, ...extra }).notes.map((n) => n.path);

  it("isolated: notes with no connections either way", () => {
    expect(paths("isolated")).toEqual([
      "CLAUDE.md",
      "log.md",
      "raw/source-one.md",
      "wiki/edge/EmptyFrontmatter.md",
      "wiki/edge/NoFrontmatter.md",
      "wiki/entities/Delta.md",
    ]);
  });

  it("is the default kind", () => {
    expect(findOrphans(fx.vault).kind).toBe("isolated");
    expect(findOrphans(fx.vault).total).toBe(6);
  });

  it("no_inbound: nothing links to them, even if they link out", () => {
    expect(paths("no_inbound")).toEqual([
      "CLAUDE.md",
      "daily/2024-01-01.md",
      "index.md",
      "log.md",
      "projects/Notes.md",
      "raw/source-one.md",
      "wiki/edge/EmptyFrontmatter.md",
      "wiki/edge/NoFrontmatter.md",
      "wiki/entities/Café Näme.md",
      "wiki/entities/Delta.md",
    ]);
  });

  it("no_outbound: link to no other note", () => {
    expect(paths("no_outbound")).toEqual([
      "archive/Notes.md",
      "CLAUDE.md",
      "log.md",
      "raw/source-one.md",
      "wiki/edge/EmptyFrontmatter.md",
      "wiki/edge/NoFrontmatter.md",
      "wiki/entities/Delta.md",
    ]);
  });

  it("reports link counts alongside each orphan", () => {
    const r = findOrphans(fx.vault, { kind: "no_inbound" });
    const byPath = Object.fromEntries(r.notes.map((n) => [n.path, [n.inbound, n.outbound]]));
    expect(byPath["daily/2024-01-01.md"]).toEqual([0, 1]);
    expect(byPath["wiki/entities/Delta.md"]).toEqual([0, 0]);
    expect(r.examined).toBe(15);
  });

  it("combines with the folder filter", () => {
    expect(paths("isolated", { folder: "wiki" })).toEqual([
      "wiki/edge/EmptyFrontmatter.md",
      "wiki/edge/NoFrontmatter.md",
      "wiki/entities/Delta.md",
    ]);
  });

  it("reflects edits: linking to an orphan removes it from the list", () => {
    expect(paths("isolated")).toContain("wiki/entities/Delta.md");
    writeFileSync(path.join(fx.vault.path, "wiki/entities/Fresh.md"), "Points at [[Delta]].\n");
    expect(paths("isolated")).not.toContain("wiki/entities/Delta.md");
    expect(paths("no_inbound")).toContain("wiki/entities/Fresh.md");
  });
});
