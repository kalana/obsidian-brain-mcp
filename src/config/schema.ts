import { z } from "zod";

/** Folders that are never exposed, in every vault. Not user-configurable on purpose. */
export const BUILTIN_IGNORE = [".obsidian/**", ".git/**", ".trash/**"] as const;

export const DEFAULT_GUIDE_FILES = ["CLAUDE.md", "AGENTS.md", "index.md"] as const;

const vaultName = z
  .string()
  .min(1)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9 _.-]*$/,
    "must start with a letter or digit and contain only letters, digits, spaces, '_', '.', '-'",
  );

const globList = z.array(z.string().min(1)).default([]);

export const vaultSchema = z.object({
  /** Identifier agents use to select the vault. Unique (case-insensitive). */
  name: vaultName,
  /** Folder of the vault. `~` is expanded; relative paths resolve against the config file. */
  path: z.string().min(1),
  /** Free text telling agents when this vault is the right one to use. */
  description: z.string().default(""),
  /** Files (relative to the vault root) served by get_vault_guide. */
  guide_files: z.array(z.string().min(1)).default([...DEFAULT_GUIDE_FILES]),
  /** Log file (relative to the vault root) whose tail get_vault_guide shows; null disables. */
  log_file: z.string().min(1).nullable().default("log.md"),
  /** Globs (relative to the vault root) that may be read but never written. */
  readonly: globList,
  /** Extra globs hidden from the server, in addition to the built-in ones. */
  ignore: globList,
});

export const configSchema = z.object({
  vaults: z.array(vaultSchema).min(1, "define at least one vault"),
});

export type VaultConfigInput = z.input<typeof vaultSchema>;
export type VaultSchemaOutput = z.output<typeof vaultSchema>;

/** A validated vault with its path resolved to an absolute, existing directory. */
export interface VaultConfig {
  name: string;
  /** Absolute path of the vault root. */
  path: string;
  description: string;
  guideFiles: string[];
  /** Log file whose recent entries are shown with the guide, or null. */
  logFile: string | null;
  readonly: string[];
  /** Built-in ignore globs followed by the user's. */
  ignore: string[];
}

export interface Config {
  /** Absolute path of the config file that was loaded. */
  configPath: string;
  vaults: VaultConfig[];
}
