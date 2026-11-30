# Security policy

obsidian-brain-mcp reads (and, in future, writes) files on your machine on behalf of AI agents,
so issues such as path traversal, symlink escapes, access to ignored folders, or writes to
read-only paths are taken seriously.

## Supported versions

The project is pre-1.0; only the latest commit on `main` (and, once published, the latest
release) receives fixes.

## Reporting a vulnerability

Please **do not** open a public issue. Instead use GitHub's private vulnerability reporting:
[Report a vulnerability](https://github.com/kalana/obsidian-brain-mcp/security/advisories/new).

Include steps to reproduce, the affected version or commit, and the impact. You should get a
response within a week. Once a fix is released you will be credited unless you prefer otherwise.
