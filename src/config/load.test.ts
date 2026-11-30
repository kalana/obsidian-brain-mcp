import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConfigError, defaultConfigPath, loadConfig, resolveConfigPath } from "./load.js";

let dir: string;
let vaultA: string;
let vaultB: string;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "obm-config-")));
  vaultA = path.join(dir, "vault-a");
  vaultB = path.join(dir, "vault-b");
  mkdirSync(vaultA);
  mkdirSync(vaultB);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function write(yaml: string): string {
  const file = path.join(dir, "vaults.yaml");
  writeFileSync(file, yaml);
  return file;
}

describe("loadConfig", () => {
  it("loads a valid config and applies defaults", () => {
    const cfg = loadConfig(write(`vaults:\n  - name: tech\n    path: ${JSON.stringify(vaultA)}\n`));
    expect(cfg.vaults).toHaveLength(1);
    const v = cfg.vaults[0]!;
    expect(v.name).toBe("tech");
    expect(v.path).toBe(vaultA);
    expect(v.description).toBe("");
    expect(v.guideFiles).toEqual(["CLAUDE.md", "AGENTS.md", "index.md"]);
    expect(v.readonly).toEqual([]);
    expect(v.ignore).toEqual([".obsidian/**", ".git/**", ".trash/**"]);
  });

  it("keeps built-in ignores and appends user ones", () => {
    const cfg = loadConfig(
      write(
        `vaults:\n  - name: tech\n    path: ${JSON.stringify(vaultA)}\n` +
          `    ignore: ["private/**"]\n    readonly: ["raw/**"]\n` +
          `    guide_files: ["README.md"]\n    description: Tech notes\n`,
      ),
    );
    const v = cfg.vaults[0]!;
    expect(v.ignore).toEqual([".obsidian/**", ".git/**", ".trash/**", "private/**"]);
    expect(v.readonly).toEqual(["raw/**"]);
    expect(v.guideFiles).toEqual(["README.md"]);
    expect(v.description).toBe("Tech notes");
  });

  it("resolves relative paths against the config file and expands ~", () => {
    const cfg = loadConfig(
      write(`vaults:\n  - name: rel\n    path: vault-a\n  - name: home\n    path: ~/vault-b\n`),
      { home: dir },
    );
    expect(cfg.vaults[0]!.path).toBe(vaultA);
    expect(cfg.vaults[1]!.path).toBe(vaultB);
  });

  it("supports multiple vaults", () => {
    const cfg = loadConfig(
      write(
        `vaults:\n  - name: a\n    path: ${JSON.stringify(vaultA)}\n` +
          `  - name: b\n    path: ${JSON.stringify(vaultB)}\n`,
      ),
    );
    expect(cfg.vaults.map((v) => v.name)).toEqual(["a", "b"]);
  });

  it("fails when the config file is missing", () => {
    expect(() => loadConfig(path.join(dir, "nope.yaml"))).toThrow(/Config file not found/);
  });

  it("fails on invalid YAML", () => {
    expect(() => loadConfig(write("vaults: [unclosed"))).toThrow(ConfigError);
  });

  it("fails on schema violations with field paths", () => {
    expect(() => loadConfig(write(`vaults:\n  - path: ${JSON.stringify(vaultA)}\n`))).toThrow(
      /vaults\.0\.name/,
    );
    expect(() => loadConfig(write("vaults: []\n"))).toThrow(/at least one vault/);
    expect(() => loadConfig(write("something: else\n"))).toThrow(/vaults/);
  });

  it("fails when a vault path does not exist", () => {
    expect(() =>
      loadConfig(
        write(`vaults:\n  - name: ghost\n    path: ${JSON.stringify(dir + "/missing")}\n`),
      ),
    ).toThrow(/Vault "ghost": path does not exist/);
  });

  it("fails when a vault path is a file", () => {
    const file = path.join(dir, "file.md");
    writeFileSync(file, "x");
    expect(() =>
      loadConfig(write(`vaults:\n  - name: f\n    path: ${JSON.stringify(file)}\n`)),
    ).toThrow(/not a directory/);
  });

  it("rejects duplicate names, ignoring case", () => {
    expect(() =>
      loadConfig(
        write(
          `vaults:\n  - name: Tech\n    path: ${JSON.stringify(vaultA)}\n` +
            `  - name: tech\n    path: ${JSON.stringify(vaultB)}\n`,
        ),
      ),
    ).toThrow(/Duplicate vault name "tech"/);
  });
});

describe("config path resolution", () => {
  it("prefers --config, then env, then the default", () => {
    const env = { OBSIDIAN_BRAIN_CONFIG: "/env/vaults.yaml" };
    expect(resolveConfigPath({ argv: ["--config", "/cli/a.yaml"], env, home: "/h" })).toBe(
      "/cli/a.yaml",
    );
    expect(resolveConfigPath({ argv: ["--config=/cli/b.yaml"], env, home: "/h" })).toBe(
      "/cli/b.yaml",
    );
    expect(resolveConfigPath({ argv: [], env, home: "/h" })).toBe("/env/vaults.yaml");
    expect(resolveConfigPath({ argv: [], env: {}, platform: "linux", home: "/h" })).toBe(
      "/h/.config/obsidian-brain-mcp/vaults.yaml",
    );
  });

  it("errors when --config has no value", () => {
    expect(() => resolveConfigPath({ argv: ["--config"], env: {}, home: "/h" })).toThrow(
      /requires a file path/,
    );
  });

  it("uses OS-appropriate defaults", () => {
    expect(defaultConfigPath({ env: {}, platform: "darwin", home: "/Users/x" })).toBe(
      "/Users/x/.config/obsidian-brain-mcp/vaults.yaml",
    );
    expect(
      defaultConfigPath({ env: { XDG_CONFIG_HOME: "/xdg" }, platform: "linux", home: "/h" }),
    ).toBe("/xdg/obsidian-brain-mcp/vaults.yaml");
    expect(
      defaultConfigPath({
        env: { APPDATA: "C:\\Users\\x\\AppData\\Roaming" },
        platform: "win32",
        home: "C:\\Users\\x",
      }),
    ).toBe("C:\\Users\\x\\AppData\\Roaming\\obsidian-brain-mcp\\vaults.yaml");
  });
});
