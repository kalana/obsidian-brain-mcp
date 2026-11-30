import { describe, expect, it, vi } from "vitest";
import type { VaultConfig } from "../config/index.js";
import { getVaultGuide, type GuideDeps } from "./guide.js";
import type { GuideFile } from "./guide-io.js";
import { PathError } from "./paths.js";

const vault: VaultConfig = {
  name: "v",
  path: "/unused",
  description: "A test vault",
  guideFiles: ["CLAUDE.md", "AGENTS.md", "index.md"],
  logFile: "log.md",
  readonly: ["raw/**"],
  ignore: [],
};

function fakeDeps(files: Record<string, string | PathError>): GuideDeps & {
  read: ReturnType<typeof vi.fn>;
  tail: ReturnType<typeof vi.fn>;
} {
  const read = vi.fn((_v: VaultConfig, rel: string): GuideFile | null => {
    const hit = files[rel];
    if (hit === undefined) return null;
    if (hit instanceof PathError) throw hit;
    return { path: rel, content: hit, truncated: false };
  });
  const tail = vi.fn((content: string, n: number) => `TAIL(${n}):${content}`);
  return { readGuideFile: read, tailLines: tail, read, tail };
}

describe("getVaultGuide workflow", () => {
  it("returns found files in configured order and lists missing ones with a reason", () => {
    const deps = fakeDeps({ "CLAUDE.md": "# schema", "index.md": "# index" });
    const g = getVaultGuide(vault, {}, deps);
    expect(g.files.map((f) => f.path)).toEqual(["CLAUDE.md", "index.md"]);
    expect(g.missing).toEqual([{ path: "AGENTS.md", reason: "file does not exist" }]);
    expect(g.vault).toBe("v");
    expect(g.description).toBe("A test vault");
    expect(g.readonly_globs).toEqual(["raw/**"]);
  });

  it("reports path-policy failures as missing, not as errors", () => {
    const deps = fakeDeps({ "AGENTS.md": new PathError("IGNORED", "excluded from this vault") });
    const g = getVaultGuide(vault, {}, deps);
    expect(g.missing).toContainEqual({ path: "AGENTS.md", reason: "excluded from this vault" });
  });

  it("propagates unexpected errors", () => {
    const deps = fakeDeps({});
    deps.read.mockImplementation(() => {
      throw new Error("disk on fire");
    });
    expect(() => getVaultGuide(vault, {}, deps)).toThrow("disk on fire");
  });

  it("adds the log tail with the default and a custom line count", () => {
    const deps = fakeDeps({ "log.md": "a\nb\nc" });
    expect(getVaultGuide(vault, {}, deps).log_tail).toMatchObject({
      path: "log.md",
      lines_requested: 20,
      content: "TAIL(20):a\nb\nc",
    });
    expect(getVaultGuide(vault, { logLines: 3 }, deps).log_tail?.lines_requested).toBe(3);
  });

  it("clamps the requested log lines", () => {
    const deps = fakeDeps({ "log.md": "x" });
    expect(getVaultGuide(vault, { logLines: 99999 }, deps).log_tail?.lines_requested).toBe(200);
    expect(getVaultGuide(vault, { logLines: -5 }, deps).log_tail).toBeUndefined();
  });

  it("skips the log when disabled, absent, or 0 lines requested", () => {
    const withLog = fakeDeps({ "log.md": "x" });
    expect(getVaultGuide({ ...vault, logFile: null }, {}, withLog).log_tail).toBeUndefined();
    expect(getVaultGuide(vault, { logLines: 0 }, withLog).log_tail).toBeUndefined();
    expect(getVaultGuide(vault, {}, fakeDeps({})).log_tail).toBeUndefined();
    expect(withLog.tail).not.toHaveBeenCalled();
  });

  it("does not repeat the log when it is also a configured guide file", () => {
    const deps = fakeDeps({ "log.md": "x" });
    const g = getVaultGuide({ ...vault, guideFiles: ["log.md"] }, {}, deps);
    expect(g.files.map((f) => f.path)).toEqual(["log.md"]);
    expect(g.log_tail).toBeUndefined();
  });

  it("reads the log from its end so the newest entries survive truncation", () => {
    const deps = fakeDeps({ "log.md": "x" });
    getVaultGuide(vault, {}, deps);
    expect(deps.read).toHaveBeenCalledWith(vault, "log.md", { from: "end" });
    expect(deps.read).toHaveBeenCalledWith(vault, "CLAUDE.md", undefined);
  });

  it("flags a truncated log", () => {
    const deps = fakeDeps({});
    deps.read.mockImplementation((_v: VaultConfig, rel: string) =>
      rel === "log.md" ? { path: rel, content: "x", truncated: true } : null,
    );
    expect(getVaultGuide(vault, {}, deps).log_tail?.truncated).toBe(true);
  });
});
