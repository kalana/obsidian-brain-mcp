# Contributing

Thanks for your interest in improving obsidian-brain-mcp!

## Before you start

- For anything larger than a small fix, **open an issue first** so we can agree on the approach.
- The server is intentionally vault-agnostic. Features that assume a particular folder layout or
  frontmatter schema belong in a vault's guide file, not in the server.

## Development setup

Requires Node.js 20+.

```bash
git clone https://github.com/<you>/obsidian-brain-mcp.git
cd obsidian-brain-mcp
npm install
npm run check   # lint + typecheck + tests
```

To try your changes in a client, build (`npm run build`) and point the client at `dist/index.js`
(see the README), or use the MCP Inspector.

## Workflow

1. Fork the repo and create a short-lived branch from `main`, e.g. `feat/search-tool` or
   `fix/heading-parse`.
2. Keep each PR small and focused: one feature or fix, with its tests.
3. Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages and PR
   titles: `feat: ...`, `fix: ...`, `docs: ...`, `test: ...`, `refactor: ...`, `chore: ...`.
4. Run `npm run check` before pushing. CI runs the same checks on Linux and macOS.
5. Open a pull request and fill in the template. PRs are squash-merged.

## Code guidelines

- TypeScript, strict mode, ESM. Format with Prettier (`npm run format`).
- **Never write to stdout** outside the MCP transport; use the logger (stderr).
- All user-supplied paths must go through the path-safety layer (`src/vault/paths.ts`).
- Tools are thin: put logic in `src/vault`, `src/markdown` or `src/graph` and unit-test it there.
- Tool descriptions are written for LLMs: say what the tool does, when to use it, and what to do
  next on errors.

## Tests

- `vitest`; tests live next to the code (`*.test.ts`) and in `test/`.
- Use the synthetic fixture vault in `test/fixtures/vault` via `makeFixtureVault()`, which copies
  it to a temp folder. Read `test/fixtures/README.md` before changing it; tests rely on its facts.
- **Never add real vault content, personal paths or secrets** to tests or fixtures.

## Reporting bugs and security issues

- Bugs and feature ideas: GitHub issues (templates provided).
- Security issues: see [SECURITY.md](SECURITY.md); please do not open public issues for them.

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
