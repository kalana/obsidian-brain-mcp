# Test fixtures

`vault/` is a small **synthetic** Obsidian vault used by the test suite. It contains no personal
content. Tests never use it in place: `makeFixtureVault()` (in `test/helpers.ts`) copies it to a
temp directory, applies `readonly: ["raw/**"]` and the built-in ignores, and returns a `Config`.
Tests may therefore write to it freely.

Prettier skips this folder (formatting would alter intentional edge cases). Do not "tidy" the
files without checking the facts below, which later tests assert.

## Known facts

| Feature                                | Where                                                              |
| -------------------------------------- | ------------------------------------------------------------------ |
| Vault guide files                      | `CLAUDE.md`, `index.md`, `log.md` (no `AGENTS.md` — "missing")     |
| Frontmatter: scalars, lists, wikilinks | `wiki/concepts/Alpha.md` (`aliases: [A, First Concept]`, `parent`) |
| All wikilink forms                     | `Beta.md`: `[[Alpha]]`, `[[Alpha\|alias]]`, `[[Alpha#Details]]`, `![[diagram.png]]` |
| Links in code fence / inline code      | `Beta.md` (`[[NotALink]]`, `[[AlsoNotALink]]` must NOT be links)   |
| Inline tags, nested tag                | `Beta.md` (`#beta-inline`, `#area/sub`)                            |
| Duplicate heading names                | `Beta.md` (two `## Details`)                                       |
| Broken link                            | `Gamma.md` → `[[Missing Note]]`                                    |
| Orphan (no links in or out)            | `wiki/entities/Delta.md`                                           |
| Duplicate basename (ambiguous link)    | `projects/Notes.md` and `archive/Notes.md`                         |
| Spaces + non-ASCII file name           | `wiki/entities/Café Näme.md`                                       |
| Empty frontmatter block                | `wiki/edge/EmptyFrontmatter.md`                                    |
| No frontmatter, no heading             | `daily/2024-01-01.md`; escaped `\[[escaped]]` in `NoFrontmatter.md` |
| Read-only folder (via config)          | `raw/**`                                                           |
| Ignored folder                         | `.obsidian/` (contains `hidden.md`, which must never be exposed)   |
| Non-markdown file                      | `raw/diagram.png`                                                  |
| Link graph (body + frontmatter `parent`/`related`) | Topics→Alpha,Beta; Alpha→Topics(parent, body),Beta(related); Beta→Topics(parent),Alpha; Gamma→Beta(parent, body),Missing Note(broken); daily→Gamma; Café→Alpha; index→Topics,Alpha,Beta,Gamma; projects/Notes→itself (ambiguous),archive/Notes |

Note: `.git/` cannot be committed inside a fixture; tests that need it create it at runtime.
