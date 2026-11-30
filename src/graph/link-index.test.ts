import { mkdirSync, rmSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeFixtureVault } from "../../test/helpers.js";
import { LinkIndex } from "./link-index.js";

let fx: ReturnType<typeof makeFixtureVault>;
let index: LinkIndex;

beforeEach(() => {
  fx = makeFixtureVault();
  index = new LinkIndex(fx.vault);
  index.refresh();
});
afterEach(() => fx.cleanup());

const write = (rel: string, content: string): void => {
  const abs = path.join(fx.vault.path, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, content);
  // Guarantee a distinct mtime even on coarse filesystems.
  const t = new Date(Date.now() + 5000 * (write.counter = (write.counter ?? 0) + 1));
  utimesSync(abs, t, t);
};
write.counter = 0 as number | undefined as number;

describe("index contents", () => {
  it("indexes every visible note and skips ignored folders", () => {
    expect(index.noteCount).toBe(15);
    expect(index.has(".obsidian/hidden.md")).toBe(false);
    expect(index.paths()).toContain("wiki/entities/Café Näme.md");
  });
});

describe("outgoing links", () => {
  it("resolves Beta's body links, ignoring code, and flags attachments", () => {
    const body = index.outgoing("wiki/concepts/Beta.md").filter((l) => l.location === "body");
    expect(body.map((l) => [l.target, l.kind, l.resolved])).toEqual([
      ["Alpha", "note", "wiki/concepts/Alpha.md"],
      ["Alpha", "note", "wiki/concepts/Alpha.md"],
      ["Alpha", "note", "wiki/concepts/Alpha.md"],
      ["diagram.png", "attachment", null],
    ]);
    expect(body[1]!.alias).toBe("the first one");
    expect(body[2]!.heading).toBe("Details");
    expect(body[3]!.embed).toBe(true);
    expect(body.map((l) => l.target)).not.toContain("NotALink");
  });

  it("counts wikilinks in frontmatter values (parent, related) as links", () => {
    const fm = index.outgoing("wiki/concepts/Alpha.md").filter((l) => l.location === "frontmatter");
    expect(fm.map((l) => [l.target, l.resolved, l.line])).toEqual([
      ["Topics", "wiki/concepts/Topics.md", 3],
      ["Beta", "wiki/concepts/Beta.md", 7],
    ]);
  });

  it("marks links to missing notes as broken", () => {
    const gamma = index.outgoing("wiki/entities/Gamma.md");
    const broken = gamma.filter((l) => l.kind === "broken");
    expect(broken.map((l) => [l.target, l.resolved])).toEqual([["Missing Note", null]]);
  });

  it("returns nothing for orphans and unknown notes", () => {
    expect(index.outgoing("wiki/entities/Delta.md")).toEqual([]);
    expect(index.outgoing("nope.md")).toEqual([]);
  });
});

describe("backlinks", () => {
  it("lists every linking note, body and frontmatter, excluding self-links", () => {
    const sources = new Set(index.backlinks("wiki/concepts/Alpha.md").map((l) => l.source));
    expect([...sources].sort()).toEqual([
      "index.md",
      "wiki/concepts/Beta.md",
      "wiki/concepts/Topics.md",
      "wiki/entities/Café Näme.md",
    ]);
  });

  it("includes frontmatter 'parent' edges as backlinks", () => {
    const fromGamma = index
      .backlinks("wiki/concepts/Beta.md")
      .filter((l) => l.source.endsWith("Gamma.md"));
    expect(fromGamma.map((l) => l.location).sort()).toEqual(["body", "frontmatter"]);
  });

  it("has none for the orphan", () => {
    expect(index.backlinks("wiki/entities/Delta.md")).toEqual([]);
  });
});

describe("resolveLink", () => {
  it("is case-insensitive, extension-optional and path-suffix aware", () => {
    for (const t of [
      "alpha",
      "Alpha.md",
      "concepts/Alpha",
      "wiki/concepts/alpha",
      "/wiki/concepts/Alpha",
    ]) {
      expect(index.resolveLink(t, "index.md")).toEqual({
        kind: "note",
        resolved: "wiki/concepts/Alpha.md",
      });
    }
  });

  it("handles Unicode composition differences", () => {
    expect(index.resolveLink("Café Näme").resolved).toBe("wiki/entities/Café Näme.md");
  });

  it("resolves same-note links to the source", () => {
    expect(index.resolveLink("", "wiki/concepts/Beta.md").resolved).toBe("wiki/concepts/Beta.md");
    expect(index.resolveLink("").kind).toBe("broken");
  });

  it("does not resolve links through aliases (Obsidian semantics)", () => {
    expect(index.resolveLink("First Concept").kind).toBe("broken");
  });

  it("breaks duplicate-name ties like Obsidian and reports alternatives", () => {
    const fromProjects = index.resolveLink("Notes", "projects/Notes.md");
    expect(fromProjects.resolved).toBe("projects/Notes.md"); // same folder wins
    expect(fromProjects.ambiguous).toEqual(["projects/Notes.md", "archive/Notes.md"]);

    const elsewhere = index.resolveLink("Notes", "daily/2024-01-01.md");
    expect(elsewhere.resolved).toBe("archive/Notes.md"); // then alphabetical
    expect(elsewhere.ambiguous).toHaveLength(2);

    expect(index.resolveLink("archive/Notes", "daily/2024-01-01.md")).toEqual({
      kind: "note",
      resolved: "archive/Notes.md",
    });
  });

  it("treats unknown non-markdown extensions as attachments, unknown names as broken", () => {
    expect(index.resolveLink("paper.pdf").kind).toBe("attachment");
    expect(index.resolveLink("Nope").kind).toBe("broken");
    expect(index.resolveLink("Note v1.2").kind).toBe("broken"); // ".2" has no letter, so not a file extension
  });
});

describe("lookupName (agent-facing)", () => {
  it("finds notes by title, partial path and alias, ignoring case", () => {
    expect(index.lookupName("alpha")).toEqual({
      status: "found",
      path: "wiki/concepts/Alpha.md",
      via: "path",
    });
    expect(index.lookupName("First Concept")).toEqual({
      status: "found",
      path: "wiki/concepts/Alpha.md",
      via: "alias",
    });
    expect(index.lookupName("a")).toMatchObject({ status: "found", via: "alias" });
  });

  it("never guesses between duplicates", () => {
    expect(index.lookupName("Notes")).toEqual({
      status: "ambiguous",
      candidates: ["archive/Notes.md", "projects/Notes.md"],
    });
    expect(index.lookupName("projects/Notes")).toMatchObject({ status: "found" });
  });

  it("reports unknown names, ignored notes and empty input", () => {
    expect(index.lookupName("Nope").status).toBe("not_found");
    expect(index.lookupName("hidden").status).toBe("not_found");
    expect(index.lookupName("  ").status).toBe("not_found");
  });

  it("prefers file-name matches over alias matches", () => {
    write("wiki/Topics Alias.md", "---\naliases: [Alpha]\n---\nx\n");
    index.refresh();
    expect(index.lookupName("Alpha")).toMatchObject({
      path: "wiki/concepts/Alpha.md",
      via: "path",
    });
  });
});

describe("incremental refresh", () => {
  it("reports no changes when nothing changed", () => {
    expect(index.refresh()).toEqual({ added: 0, changed: 0, removed: 0 });
  });

  it("picks up edited, added and removed notes", () => {
    write("wiki/entities/Delta.md", "# Delta\nNow links to [[Alpha]].\n");
    write("wiki/entities/New.md", "Links to [[Delta]] and [[Ghost]].\n");
    unlinkSync(path.join(fx.vault.path, "daily/2024-01-01.md"));
    expect(index.refresh()).toEqual({ added: 1, changed: 1, removed: 1 });

    expect(index.has("daily/2024-01-01.md")).toBe(false);
    expect(index.outgoing("wiki/entities/Delta.md").map((l) => l.resolved)).toEqual([
      "wiki/concepts/Alpha.md",
    ]);
    expect(index.backlinks("wiki/entities/Delta.md").map((l) => l.source)).toEqual([
      "wiki/entities/New.md",
    ]);
    expect(index.outgoing("wiki/entities/New.md").find((l) => l.target === "Ghost")?.kind).toBe(
      "broken",
    );
    // Gamma lost its inbound link from the deleted daily note.
    expect(index.backlinks("wiki/entities/Gamma.md").map((l) => l.source)).toEqual(["index.md"]);
  });

  it("updates aliases when frontmatter changes", () => {
    write("wiki/concepts/Alpha.md", "---\naliases: [Renamed]\n---\n# Alpha\n");
    index.refresh();
    expect(index.lookupName("Renamed").status).toBe("found");
    expect(index.lookupName("First Concept").status).toBe("not_found");
  });

  it("handles notes that disappear along with their folder", () => {
    rmSync(path.join(fx.vault.path, "wiki/edge"), { recursive: true });
    expect(index.refresh().removed).toBe(2);
  });
});
