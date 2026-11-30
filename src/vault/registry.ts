import type { Config, VaultConfig } from "../config/index.js";

export class VaultNotFoundError extends Error {
  override name = "VaultNotFoundError";
}

/** Finds a configured vault by name (case-insensitive), with an agent-friendly error. */
export function findVault(config: Config, name: string): VaultConfig {
  const wanted = name.trim().toLowerCase();
  const vault = config.vaults.find((v) => v.name.toLowerCase() === wanted);
  if (!vault) {
    const names = config.vaults.map((v) => `"${v.name}"`).join(", ");
    throw new VaultNotFoundError(
      `Unknown vault "${name}". Available vaults: ${names}. Call list_vaults to see what each is for.`,
    );
  }
  return vault;
}
