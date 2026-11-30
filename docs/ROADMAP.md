# Roadmap

High-level direction. Concrete work is tracked in
[GitHub issues](https://github.com/kalana/obsidian-brain-mcp/issues).

## Principles

- **Generic gateway.** The server knows markdown, frontmatter, wikilinks and folders, never a
  particular vault's taxonomy. Structure and workflows live in each vault's own guide files.
- **No LLM in the server.** Intelligence lives in the calling agent.
- **Filesystem-native.** Works with Obsidian closed; no plugin required.
- **Safe by default.** Path confinement, read-only globs, optimistic concurrency, delete to trash.
- **Text only** for now; no embeddings until keyword + graph search proves insufficient.

## Done

- Vault registry and YAML config
- Path-safety layer
- Note parser (frontmatter, headings, wikilinks, tags)
- Read tools: `list_vaults`, `list_notes`, `read_note`, `get_vault_guide`
- Graph tools: `get_links`, `get_neighbors`, `find_orphans`, `find_broken_links`

## Next

1. **Frontmatter queries** — `query_notes` (field equals / contains / exists) and `list_tags`.
2. **Search** — BM25 keyword search across one or all vaults, with snippets; performance budget
   for vaults of ~5k notes.
3. **Write tools** — atomic writes with content-hash conflict detection: `create_note`,
   `append_to_note`, `patch_section`, `update_frontmatter`, `edit_note`, `delete_note`
   (to OS trash), `rename_note` / `move_note` with vault-wide link rewriting.
4. **Agent ergonomics** — clearer errors, MCP prompts (`ingest_into_vault`, `query_vault`),
   optional MCP resources, config hot-reload.
5. **Packaging** — npm release, `npx` usage, `--check` / `--version` flags, verified client setup
   docs.
