# 015-markdown-scope-lines (milestone M1)
**Status:** merged · **Branch:** `task/015-markdown-scope-lines`

```harness-spec
{
 "spec_version": 1,
 "id": "015-markdown-scope-lines",
 "family": "code",
 "task_type": "text-pipeline",
 "status": "merged",
 "assignee": null,
 "branch": "task/015-markdown-scope-lines",
 "owns": [
  "src/text/markdown.ts",
  "src/text/scope.ts",
  "src/text/lines.ts",
  "tests/unit/text/"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "schema/",
  "scripts/",
  "examples/",
  "src/cli.ts",
  "src/commands/",
  "src/rules/",
  "src/match/",
  "tests/cli/",
  "tests/invalid/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "src/rules/schema.ts"
 ],
 "gate": {
  "argv": [
   "checks/npm-check.sh"
  ],
  "timeout_s": 600
 },
 "review_tier": "P2",
 "parallel_safe": false,
 "budget": {
  "max_attempts": 2,
  "max_tokens": null,
  "max_budget_usd": null
 },
 "checkpoint_every_n_tool_calls": 25
}
```

**Runs after 014.** Do not route it until work order 014 is merged: it builds on `src/text/types.ts` and the functions beside it.

## Goal
Decide which part of a file is checked, turn Markdown into the text a reader sees without losing where each character came from, and select lines for a rule's `lines:` filter. Still pure functions with no file access and no output; `check` (work order 017) calls them.

## Read first
- `docs/DESIGN.md`: §2 (all of it), §4.3, §4.6 on paragraphs and table cells, NSZ-05, NSZ-06 and NSZ-11 with its `<detail>` table in §5.7, and the rows Markdown, Scope, Line filters and T-SEG-06 in §8.1. They are the specification.
- `checks/npm-check.sh`: the gate.
- `src/rules/schema.ts`: `Format`, `LineSelector` and `LinesFilter`, which you import.
- `src/text/` as 014 left it: `types.ts`, `normalize.ts`, `segment.ts` (`isBullet`, `isTxtHeading`) and `decode.ts` (`positionAt`).

## You may change
- `src/text/markdown.ts`, `src/text/scope.ts` and `src/text/lines.ts` (new)
- `tests/unit/text/` (add tests; do not weaken or delete an existing one)

Nothing else. The Markdown packages of §9.1 are already installed; add no dependency, and import only packages the project lists as its own.

## Build
1. **Scope** (`src/text/scope.ts`).
   ```ts
   export type ScopeMode = "auto" | "markers" | "whole";
   /** Lines are 1-based and inclusive; [start, end) are offsets in the source. */
   export interface Region { start: number; end: number; firstLine: number; lastLine: number; }
   export type ScopeResult =
     | { ok: true; used: "markers" | "whole"; regions: Region[]; frontMatter?: { firstLine: number; lastLine: number } }
     | { ok: false; code: "NSZ-06" }
     | { ok: false; code: "NSZ-11"; line: number; detail: string };
   export function findScope(source: string, opts: { format: Format; mode: ScopeMode; requireMarkers: boolean }): ScopeResult;
   ```
   - A region between markers starts on the line after `begin` and ends on the line before `end`. Marker errors are reported in every mode, `whole` included.
   - In `whole` scope the one region is the whole file, less front matter. A marker line in it is dropped from `.md` as a comment and is ordinary text in `.txt`.
   - Front matter is a line `---` on line 1 of an `.md` file, through the next line that is `---` or `...`. Without that closing line there is no front matter.
2. **Markdown** (`src/text/markdown.ts`): `flatten(source: string, region: Region): MappedText` follows §4.3, parsing the region's text alone and mapping every character to its offset in `source`.
   - Every character that comes from the source maps to the source characters it came from: an entity maps to the whole of `&mdash;`, and an escape to both characters of `\*`. A character the flattening adds (a blank line between blocks, the brackets and spaces of `text (url)`) maps to an empty range at the end of what stands before it. `at` never decreases.
   - The parser gives a text node's decoded value and only its start and end offsets, so you align the value with its source: entities, backslash escapes, `\|` in a table cell, and the `>` or indentation at the start of a continued line are where the two differ.
   - Tags are removed and the text between them kept, inside an HTML block too. A comment is removed whole, even across lines.
3. **Line filters** (`src/text/lines.ts`): `selectLines(source: string, region: Region, format: Format, selectors: LineSelector[]): Set<number>` gives the 1-based lines that any of the selectors selects, and `passes(filter: LinesFilter | undefined, …)` applies `only` or `skip`. Headings in `.md` come from the parse tree, ATX and setext; a line inside a code block is never a heading. Heading text is compared after flattening and normalising both sides, without regard to case.
4. Commit on branch `task/015-markdown-scope-lines`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Tests
Name each test with its ID from §8.1. Each asserts the full returned value, not a count or a part of it.
- T-MD-01 to T-MD-07, T-SCOPE-01 to T-SCOPE-10, T-LINES-01 to T-LINES-06, T-SEG-06 and the Markdown half of T-NORM-07. Where an ID names output (the header, an exit code), assert the value the output will be made from: 017 prints it.
- Every `<detail>` of NSZ-11, each with its exact text and line, and the first of two errors in one file.
- For every Markdown form §4.3 names: the exact flattened text, and for each character that comes from the source, that `source.slice(at, end)` is the piece it came from.
- A property test with a fixed seed: 2,000 documents built from random pieces (emphasis, links, entities, escapes, tables, nested quotes and lists, code, HTML, CRLF already read as LF). For each: `at` never decreases, no offset leaves the region, and every letter or digit of the flattened text that does not come from an entity equals the source character at its offset. It runs in under 5 seconds.
- Worst cases, each with a time limit in the test: 20,000 characters of each of `[`, `*a `, `> `, `&amp;`, `<!-- `, `| `, `\*`, `<b>` and a space; 5,000 nested quotes; 2,000 regions in one file; 20,000 headings with a `section` selector. None throws (a deep tree must not overflow the stack), and each takes under 2 seconds. The parser alone needs under 40 ms for any 20,000 characters of these, so a slow case is in your code.
- Text that only looks like the thing, for every rule you write: a `#` that is not a heading, a date that is not a range, `claims-lint` in ordinary prose, a `<` that opens no tag. Assert that nothing is found.

## Known gaps
- If two sentences of DESIGN.md disagree, or a test ID asks for something the text does not say, stop at that point and report it. Do not choose for the maintainer.
- Your sandbox has no network. `npm ci --offline --no-audit` installs from the local package cache. If the install reports a missing package, stop and say so; do not try another way to fetch it.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci --offline --no-audit` exits 0 and `npm run check` exits 0.
- [ ] `grep -rhoE 'T-(MD|SCOPE|LINES)-[0-9]{2}|T-SEG-06' tests/unit/text | sort -u | wc -l` prints `24`.
- [ ] `grep -rnE "from ['\"](node:)?(fs|http|https|net|dns|child_process)" src/text` prints nothing.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Printing the header, any message prefix or an exit code (017).
- Matching terms or judging rules (014 and 016).
- `--between` and any skip marker (§0.2, §2.2).

## Result
Merged 2026-12-26 as `9573916` (worker) and `54b2322` (orchestrator), fast-forward on `b515c89`. Attempt 1 passed the gate with the ownership check on, with 395 tests; the merged commit passes it with 404: `PASS npm-check: type check clean, 404 tests passed in 20 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 206,916 tokens, 28 tool calls, about 13 minutes. Merged = first gate-passed commit: no.

- Exported beyond the order: `splitLines`, `fencedBlocks`, `flattenDetailed` and `selectorsOf`. `passes(filter, line, selected)` takes the set that `selectLines` gives for `selectorsOf(filter)`.
- A region with no lines has `firstLine` one more than `lastLine`.
- 1 MB of mixed Markdown takes about 7 seconds to flatten, 6 of them in the parser. Flatten a region once, not once per rule.
- `npm audit`, run before the merge: 0 vulnerabilities.

## Review
No outside review yet. The orchestrator read the source in full, probed it, and fixed four defects that the gate had passed (`54b2322`):

1. `<br>` and block tags added nothing, so `nine<br>engineers` read as one word and the claim was missed.
2. Code blocks were tracked by hand. An indented fence, or one behind a quote mark, ended the block too early, so a marker shown as code could end the checked region in silence. The parser now says where a block ends.
3. The same tracking gave a false error after a code block that ended with its list item.
4. A marker comment split over lines was read as an ordinary comment, so its section was never checked.

26 deliberate breakages of the source: the tests catch 23 (three of them only after tests were added), and three change no result.
