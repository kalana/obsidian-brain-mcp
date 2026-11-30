import type { VaultConfig } from "../config/index.js";
import { isUnderPrefix, resolveFolderPrefix } from "../vault/folder.js";
import { attachContext, collectBrokenLinks, type BrokenLink } from "./broken-links-io.js";
import { getLinkIndex, type LinkIndex } from "./link-index.js";

export const DEFAULT_BROKEN_LIMIT = 100;
export const MAX_BROKEN_LIMIT = 500;

export interface BrokenLinkDeps {
  collectBrokenLinks: (index: LinkIndex, folderPrefix: string) => BrokenLink[];
  attachContext: (vault: VaultConfig, links: BrokenLink[]) => BrokenLink[];
}

export const defaultBrokenLinkDeps: BrokenLinkDeps = { collectBrokenLinks, attachContext };

export interface FindBrokenLinksOptions {
  /** Only report links written in notes under this folder. */
  folder?: string;
  limit?: number;
  offset?: number;
  /** Include each link's line text (default true). */
  includeContext?: boolean;
}

export interface BrokenLinksResult {
  /** Notes examined (after the folder filter). */
  examined: number;
  /** Broken links found, before pagination. */
  total: number;
  offset: number;
  links: BrokenLink[];
  nextOffset?: number;
}

/**
 * Main workflow behind find_broken_links: validate the folder scope, collect unresolved links
 * from the link index, paginate, then (optionally) add line context to just the returned page.
 * The collection and context primitives are injectable.
 */
export function findBrokenLinks(
  vault: VaultConfig,
  opts: FindBrokenLinksOptions = {},
  deps: BrokenLinkDeps = defaultBrokenLinkDeps,
): BrokenLinksResult {
  const prefix = resolveFolderPrefix(vault, opts.folder);
  const index = getLinkIndex(vault);

  const all = deps.collectBrokenLinks(index, prefix);

  const limit = Math.min(Math.max(opts.limit ?? DEFAULT_BROKEN_LIMIT, 1), MAX_BROKEN_LIMIT);
  const offset = Math.max(opts.offset ?? 0, 0);
  let page = all.slice(offset, offset + limit);
  if ((opts.includeContext ?? true) && page.length > 0) page = deps.attachContext(vault, page);

  const result: BrokenLinksResult = {
    examined: index.paths().filter((p) => isUnderPrefix(p, prefix)).length,
    total: all.length,
    offset,
    links: page,
  };
  if (offset + limit < all.length) result.nextOffset = offset + limit;
  return result;
}
