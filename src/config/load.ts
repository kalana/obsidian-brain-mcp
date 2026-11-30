import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { BUILTIN_IGNORE, configSchema, type Config, type VaultConfig } from "./schema.js";

export class ConfigError extends Error {
  override name = "ConfigError";
}

export interface ConfigPathOptions {
  argv?: readonly string[];
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
}

/**
 * Where the config lives, in priority order:
 *   1. `--config <file>` / `--config=<file>`
 *   2. $OBSIDIAN_BRAIN_CONFIG
 *   3. the per-OS default (see defaultConfigPath)
 */
export function resolveConfigPath(opts: ConfigPathOptions = {}): string {
  const argv = opts.argv ?? process.argv.slice(2);
  const env = opts.env ?? process.env;
  const home = opts.home ?? os.homedir();

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--config") {
      const value = argv[i + 1];
      if (!value) throw new ConfigError("--config requires a file path");
      return expandHome(value, home);
    }
    if (arg?.startsWith("--config=")) return expandHome(arg.slice("--config=".length), home);
  }
  if (env.OBSIDIAN_BRAIN_CONFIG) return expandHome(env.OBSIDIAN_BRAIN_CONFIG, home);
  return defaultConfigPath({ env, platform: opts.platform, home });
}

/** ~/.config/obsidian-brain-mcp/vaults.yaml (XDG-aware); %APPDATA%\obsidian-brain-mcp\vaults.yaml on Windows. */
export function defaultConfigPath(opts: ConfigPathOptions = {}): string {
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const home = opts.home ?? os.homedir();
  // Pick the path module matching the target platform so this is testable on any OS.
  const p = platform === "win32" ? path.win32 : path.posix;

  if (platform === "win32") {
    const base = env.APPDATA || p.join(home, "AppData", "Roaming");
    return p.join(base, "obsidian-brain-mcp", "vaults.yaml");
  }
  const base = env.XDG_CONFIG_HOME || p.join(home, ".config");
  return p.join(base, "obsidian-brain-mcp", "vaults.yaml");
}

function expandHome(p: string, home: string): string {
  if (p === "~") return home;
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(home, p.slice(2));
  return p;
}

export function loadConfig(configPath: string, opts: { home?: string } = {}): Config {
  const home = opts.home ?? os.homedir();
  const absConfig = path.resolve(configPath);

  if (!existsSync(absConfig)) {
    throw new ConfigError(
      `Config file not found: ${absConfig}\n` +
        "Create it (see the README for an example) or point to another file with " +
        "--config <file> or the OBSIDIAN_BRAIN_CONFIG environment variable.",
    );
  }

  let raw: unknown;
  try {
    raw = parseYaml(readFileSync(absConfig, "utf8"));
  } catch (err) {
    throw new ConfigError(
      `Could not parse ${absConfig} as YAML: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    const lines = parsed.error.issues.map(
      (i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`,
    );
    throw new ConfigError(`Invalid config ${absConfig}:\n${lines.join("\n")}`);
  }

  const configDir = path.dirname(absConfig);
  const seen = new Map<string, string>();
  const vaults: VaultConfig[] = parsed.data.vaults.map((v, index) => {
    const key = v.name.toLowerCase();
    if (seen.has(key)) {
      throw new ConfigError(
        `Duplicate vault name "${v.name}" (vaults.${index}); names must be unique, ignoring case ` +
          `(already used by "${seen.get(key)}").`,
      );
    }
    seen.set(key, v.name);

    const abs = path.resolve(configDir, expandHome(v.path, home));
    let real: string;
    try {
      real = realpathSync(abs);
    } catch {
      throw new ConfigError(`Vault "${v.name}": path does not exist: ${abs}`);
    }
    if (!statSync(real).isDirectory()) {
      throw new ConfigError(`Vault "${v.name}": path is not a directory: ${abs}`);
    }

    return {
      name: v.name,
      path: real,
      description: v.description,
      guideFiles: v.guide_files,
      logFile: v.log_file,
      readonly: v.readonly,
      ignore: [...BUILTIN_IGNORE, ...v.ignore],
    };
  });

  return { configPath: absConfig, vaults };
}
