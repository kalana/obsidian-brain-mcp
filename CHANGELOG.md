# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- stdio MCP server with YAML multi-vault config.
- Path-safety layer confining all access to configured vaults.
- Tools: `ping`, `list_vaults`, `list_notes`, `list_tags`, `read_note`, `get_vault_guide`, `get_links`,
  `get_neighbors`, `find_orphans`, `find_broken_links`.
- CI on Linux and macOS (Node 20 and 22).
