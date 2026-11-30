import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isCaseInsensitiveFs, makeFixtureVault } from "../../test/helpers.js";
import { findBrokenLinks, type BrokenLinkDeps } from "./broken-links.js";
import { attachContext, collectBrokenLinks, type BrokenLink } from "./broken-links-io.js";
import { LinkIndex } from "./link-index.js";

let fx: ReturnType<typeof makeFixtureVault>;
beforeEach(() => {
  fx = makeFixtureVault();
});
afterEach(() => fx.cleanup());

const link = (n: number): BrokenLink => ({
  source: `n${n}.md`,
  line: n,
  location: "body",
  target: `Missing ${n}`,
  embed: false,
});

function fakeDeps(links: BrokenLink[]) {
  const collect = vi.fn<BrokenLinkDeps["collectBrokenLinks"]>(() => links);
  const context = vi.fn<BrokenLinkDeps["attachContext"]>((_v, page) =>
    page.map((l) => ({ ...l, context: `ctx:${l.target}` })),
  );
  const deps: BrokenLinkDeps = { collectBrokenLinks: collect, attachContext: context };
  return { deps, collect, context };
}

describe("findBrokenLinks workflow", () => {
  it("returns what the collector finds, with totals, and the examined note count", () => {
    const { deps } = fakeDeps([link(1), link(2)]);
    const r = findBrokenLinks(fx.vault, {}, deps);
    expect(r).toMatchObject({ examined: 15, total: 2, offset: 0 });
    expect(r.links.map((l) => l.target)).toEqual(["Missing 1", "Missing 2"]);
    expect(r.nextOffset).toBeUndefined();
  });

  it("passes the validated folder prefix to the collector and scopes `examined`", () => {
    const { deps, collect } = fakeDeps([]);
    expect(findBrokenLinks(fx.vault, {}, deps).examined).toBe(15);
    expect(collect.mock.calls[0]![1]).toBe("");
    const folder = isCaseInsensitiveFs(fx.vault.path) ? "WIKI/entities" : "wiki/entities";
    const r = findBrokenLinks(fx.vault, { folder }, deps);
    expect(collect.mock.calls[1]![1]).toBe("wiki/entities/");
    expect(r.examined).toBe(3);
  });

  it("paginates, and adds context only to the returned page", () => {
    const { deps, context } = fakeDeps(Array.from({ length: 7 }, (_v, i) => link(i + 1)));
    const first = findBrokenLinks(fx.vault, { limit: 3 }, deps);
    expect(first.links).toHaveLength(3);
    expect(first.nextOffset).toBe(3);
    expect(context.mock.calls[0]![1]).toHaveLength(3);
    expect(first.links[0]!.context).toBe("ctx:Missing 1");

    const last = findBrokenLinks(fx.vault, { limit: 3, offset: 6 }, deps);
    expect(last.links.map((l) => l.target)).toEqual(["Missing 7"]);
    expect(last.nextOffset).toBeUndefined();
  });

  it("skips context when disabled or when the page is empty", () => {
    const { deps, context } = fakeDeps([link(1)]);
    const r = findBrokenLinks(fx.vault, { includeContext: false }, deps);
    expect(r.links[0]!.context).toBeUndefined();
    findBrokenLinks(fx.vault, { offset: 5 }, deps);
    expect(context).not.toHaveBeenCalled();
  });

  it("rejects bad folders with path errors before collecting", () => {
    const { deps, collect } = fakeDeps([]);
    expect(() => findBrokenLinks(fx.vault, { folder: "nope" }, deps)).toThrow(/does not exist/);
    expect(() => findBrokenLinks(fx.vault, { folder: ".obsidian" }, deps)).toThrow(/excluded/);
    expect(() => findBrokenLinks(fx.vault, { folder: "index.md" }, deps)).toThrow(/folder/);
    expect(collect).not.toHaveBeenCalled();
  });
});

describe("collectBrokenLinks (real index, fixture vault)", () => {
  const put = (rel: string, content: string): void => {
    const abs = path.join(fx.vault.path, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  };
  const collect = (prefix = ""): BrokenLink[] => {
    const index = new LinkIndex(fx.vault);
    index.refresh();
    return collectBrokenLinks(index, prefix);
  };

  it("finds the fixture's one broken link with full detail", () => {
    expect(collect()).toEqual([
      {
        source: "wiki/entities/Gamma.md",
        line: 12,
        location: "body",
        target: "Missing Note",
        embed: false,
      },
    ]);
  });

  it("does not report attachments, ambiguous names, code-fenced or escaped links", () => {
    const targets = collect().map((l) => l.target);
    expect(targets).not.toContain("diagram.png"); // attachment
    expect(targets).not.toContain("Notes"); // ambiguous but resolvable
    expect(targets).not.toContain("NotALink"); // in a code fence
    expect(targets).not.toContain("AlsoNotALink"); // inline code
    expect(targets).not.toContain("escaped"); // escaped brackets
    put("wiki/Pics.md", "![[missing-image.png]] and [[paper.pdf]]\n");
    expect(collect().map((l) => l.target)).not.toContain("missing-image.png");
  });

  it("does not treat a missing heading in an existing note as a broken link", () => {
    put("wiki/Head.md", "See [[Alpha#No Such Heading]].\n");
    expect(collect().map((l) => l.source)).not.toContain("wiki/Head.md");
  });

  it("reports frontmatter links, heading/alias/embed details", () => {
    put(
      "wiki/Ghosty.md",
      '---\nparent: "[[Ghost Parent]]"\n---\n\nText [[Nope#Section|shown]] and ![[Ghost Embed]].\n',
    );
    const mine = collect().filter((l) => l.source === "wiki/Ghosty.md");
    expect(mine).toEqual([
      {
        source: "wiki/Ghosty.md",
        line: 2,
        location: "frontmatter",
        target: "Ghost Parent",
        embed: false,
      },
      {
        source: "wiki/Ghosty.md",
        line: 5,
        location: "body",
        target: "Nope",
        heading: "Section",
        alias: "shown",
        embed: false,
      },
      { source: "wiki/Ghosty.md", line: 5, location: "body", target: "Ghost Embed", embed: true },
    ]);
  });

  it("orders results by source path, then frontmatter before body, then line", () => {
    put("a/Zed.md", "[[Gone 2]]\n[[Gone 1]]\n");
    put("a/Aye.md", '---\nrelated: "[[Gone F]]"\n---\n[[Gone B]]\n');
    const order = collect()
      .filter((l) => l.source.startsWith("a/"))
      .map((l) => `${l.source}:${l.location}:${l.target}`);
    expect(order).toEqual([
      "a/Aye.md:frontmatter:Gone F",
      "a/Aye.md:body:Gone B",
      "a/Zed.md:body:Gone 2",
      "a/Zed.md:body:Gone 1",
    ]);
  });

  it("scopes by the folder of the note containing the link, case-insensitively", () => {
    expect(collect("wiki/entities/")).toHaveLength(1);
    expect(collect("WIKI/ENTITIES/")).toHaveLength(1);
    expect(collect("wiki/concepts/")).toEqual([]);
    expect(collect("daily/")).toEqual([]);
  });

  it("stops reporting a link once its target note is created", () => {
    expect(collect().map((l) => l.target)).toContain("Missing Note");
    put("wiki/entities/Missing Note.md", "# Missing Note\n");
    expect(collect()).toEqual([]);
  });

  it("works through findBrokenLinks (context off) with the real collector", () => {
    const r = findBrokenLinks(fx.vault, { includeContext: false });
    expect(r).toMatchObject({ examined: 15, total: 1, offset: 0 });
    expect(r.links[0]!.target).toBe("Missing Note");
  });
});

describe("attachContext (real files, fixture vault)", () => {
  const put = (rel: string, content: string): void => {
    const abs = path.join(fx.vault.path, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  };
  const bl = (source: string, line: number, target = "X"): BrokenLink => ({
    source,
    line,
    location: "body",
    target,
    embed: false,
  });

  it("adds the trimmed text of the link's line", () => {
    const [out] = attachContext(fx.vault, [bl("wiki/entities/Gamma.md", 12, "Missing Note")]);
    expect(out!.context).toBe(
      "A tool built on [[Beta]]. Mentions a [[Missing Note]] that does not exist.",
    );
  });

  it("handles frontmatter lines, several links per file, and shared lines", () => {
    put("wiki/F.md", '---\nparent: "[[Ghost]]"\n---\nfirst [[A]] and [[B]]\nsecond [[C]]\n');
    const out = attachContext(fx.vault, [
      { ...bl("wiki/F.md", 2, "Ghost"), location: "frontmatter" },
      bl("wiki/F.md", 4, "A"),
      bl("wiki/F.md", 4, "B"),
      bl("wiki/F.md", 5, "C"),
    ]);
    expect(out.map((l) => l.context)).toEqual([
      'parent: "[[Ghost]]"',
      "first [[A]] and [[B]]",
      "first [[A]] and [[B]]",
      "second [[C]]",
    ]);
  });

  it("caps long lines at 300 characters plus an ellipsis", () => {
    put("long.md", `${"x".repeat(1000)} [[Gone]]\n`);
    const [out] = attachContext(fx.vault, [bl("long.md", 1, "Gone")]);
    expect(out!.context).toHaveLength(301);
    expect(out!.context!.endsWith("…")).toBe(true);
  });

  it("handles CRLF files and a BOM on the first line", () => {
    put("crlf.md", "\uFEFFfirst [[Gone1]]\r\nsecond [[Gone2]]\r\n");
    const out = attachContext(fx.vault, [bl("crlf.md", 1), bl("crlf.md", 2)]);
    expect(out.map((l) => l.context)).toEqual(["first [[Gone1]]", "second [[Gone2]]"]);
  });

  it("leaves context unset when the file is gone or the line does not exist", () => {
    put("tmp.md", "only line [[Gone]]\n");
    const links = [bl("tmp.md", 1), bl("tmp.md", 99), bl("tmp.md", 1, "again")];
    rmSync(path.join(fx.vault.path, "tmp.md"));
    expect(attachContext(fx.vault, links).every((l) => l.context === undefined)).toBe(true);
    put("tmp.md", "only line [[Gone]]\n");
    const out = attachContext(fx.vault, [bl("tmp.md", 1), bl("tmp.md", 99)]);
    expect(out[0]!.context).toBe("only line [[Gone]]");
    expect(out[1]!.context).toBeUndefined();
  });

  it("does not mutate its input and keeps all other fields", () => {
    const input = [{ ...bl("wiki/entities/Gamma.md", 12), heading: "H", alias: "a" }];
    const out = attachContext(fx.vault, input);
    expect(input[0]!.context).toBeUndefined();
    expect(out[0]).toMatchObject({ heading: "H", alias: "a", source: "wiki/entities/Gamma.md" });
    expect(out[0]).not.toBe(input[0]);
  });

  it("returns an empty array for no links", () => {
    expect(attachContext(fx.vault, [])).toEqual([]);
  });

  it("end to end through findBrokenLinks (defaults)", () => {
    const r = findBrokenLinks(fx.vault);
    expect(r.links).toHaveLength(1);
    expect(r.links[0]!.context).toContain("[[Missing Note]]");
    expect(findBrokenLinks(fx.vault, { includeContext: false }).links[0]!.context).toBeUndefined();
  });
});
