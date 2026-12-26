# 014-text-core (milestone M1)
**Status:** merged · **Branch:** `task/014-text-core`

```harness-spec
{
 "spec_version": 1,
 "id": "014-text-core",
 "family": "code",
 "task_type": "text-pipeline",
 "status": "merged",
 "assignee": null,
 "branch": "task/014-text-core",
 "owns": [
  "src/text/",
  "src/match/terms.ts",
  "tests/unit/text/",
  "tests/unit/match/"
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
  "tests/cli/",
  "tests/invalid/",
  "tests/unit/load/",
  "tests/unit/validate/"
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

**Runs after 013.** Do not route it until work order 013 is merged.

## Goal
Build the text core that every rule type stands on, as pure functions with no file access and no output: decode bytes, normalise text while remembering where every character came from, split it into paragraphs, segments and words, and find literal terms in it. Nothing calls it yet; `check` (work order 017) will. Markdown, scope markers and line filters are work order 015; allow masking and the rule types are 016.

## Read first
- `docs/DESIGN.md`: §4.1, §4.2, §4.4, §4.5, §4.6, §4.7, the definition of a heading and a bullet in §2.5, NSZ-08 in §5.7, and the rows Normalisation, Segments and Terms in §8.1. They are the specification.
- `checks/npm-check.sh`: the gate.
- `src/rules/schema.ts`: `CaseMode`, `Format` and `Defaults`, which you import and do not redefine.

## You may change
- `src/text/` (new; step 1 to step 5 name its files)
- `src/match/terms.ts` (new)
- `tests/unit/text/` and `tests/unit/match/` (new)

Nothing else. No new dependency.

## Build
1. **Shared types** (`src/text/types.ts`). Later work orders build on these names, so keep them:
   ```ts
   /** Normalised text. at[i] is the offset in the source string of the first
    *  source character behind text[i]; end[i] is the offset just past the last. */
   export interface MappedText { text: string; at: number[]; end: number[]; }
   /** A half-open range [start, end) of a MappedText's text. */
   export interface Span { start: number; end: number; }
   export interface Paragraph extends Span { segments: Span[]; }
   ```
2. **Decode** (`src/text/decode.ts`): `decodeText(bytes: Uint8Array)` returns `{ ok: true, text }` or `{ ok: false, byte }`. Invalid UTF-8 and a NUL byte are both not ok, and `byte` is the 0-based offset of the first bad byte (for a truncated or invalid sequence, the offset where that sequence starts). A leading BOM is dropped. CRLF and a lone CR become LF.
   Also `positionAt(source: string, offset: number): { line: number; col: number }`: both 1-based, and `col` counts Unicode code points, so a character outside the BMP is one column.
3. **Normalise** (`src/text/normalize.ts`): `normalize(input: MappedText): MappedText` applies steps 1 to 6 of §4.2 in order, and `mapped(source: string): MappedText` makes the identity map to start from. `normalize` takes a `MappedText` because 015 passes it flattened Markdown.
   - Step 1 (NFKC) keeps the map by working one grapheme cluster at a time (`Intl.Segmenter`, granularity `grapheme`): every character a cluster produces maps to that cluster's source range. A cluster whose NFKC form is itself is copied character by character, so offsets inside it stay exact.
   - One case differs from NFKC of the whole string: compatibility jamo such as U+3131 U+314F, where two clusters compose. When `nfkc(a + b)` is not `nfkc(a) + nfkc(b)` for neighbouring clusters, treat them as one cluster. The result's `text` must equal `source.normalize("NFKC")` after step 1 for every input.
   - U+2028 becomes `\n`; U+2029 becomes `\n\n`, both characters mapping to it.
4. **Segments** (`src/text/segment.ts`): `paragraphs(t: MappedText, opts: { format: Format; newlineIsBoundary: boolean; abbreviations: string[] }): Paragraph[]` follows §4.6. Export `isBullet(line)` and `isTxtHeading(line)` (§2.5) for 015.
   - Spans leave out surrounding whitespace, and an empty one is not returned.
   - Abbreviations are compared as §4.6 rule 1 says: without regard to case, after any opening bracket or quote, and with an entry of `opts.abbreviations` counting with or without its final `.`.
   - A `.`, `!` or `?` followed by a closing quote or bracket is not a boundary (§4.6 names only whitespace and the end of the paragraph). Do not add one: a wider window is the design's choice when a boundary is unclear.
   - The two extra paragraph rules of §4.6 (a heading line, a non-bullet line after a bullet line) apply to `txt` only. Table cells are 015's.
5. **Words** (`src/text/words.ts`): `words(text: string): Span[]` follows §4.7, and `distance(ws: Span[], a: Span, b: Span): number` gives the number of words strictly between two spans, 0 when they touch or overlap, in either order.
6. **Terms** (`src/match/terms.ts`): `compileTerm(term: string, mode: CaseMode): Matcher` and `findTerm(m: Matcher, text: string): Span[]` follow §4.4 and §4.5.
   - The term is normalised as the text is, before it is compiled.
   - "Unicode simple case folding" is a regular expression with the `u` and `i` flags. Every character of the term that is special in a pattern is escaped, so a term is never a pattern.
   - "A run of whitespace including one line break" means that a blank line never matches.
   - Matches are returned in order and may not overlap each other.
7. Commit on branch `task/014-text-core`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Tests
Name each test with its ID from §8.1. Each asserts the full returned value, not a count or a part of it.
- T-NORM-01 to T-NORM-07, except that T-NORM-07 (a decoded `&shy;`) is built here by passing `normalize` a `MappedText` whose text holds U+00AD; 015 adds the Markdown half.
- T-NORM-06 is a property test with a fixed seed: 2,000 strings made from the must_fail texts of both files under `examples/` by inserting random step 2 characters anywhere and swapping some quotes, spaces and hyphens for the look-alikes of steps 3 to 5. For each, `findTerm` finds the same number of matches of the rule's terms as in the clean text, and the source character at each match's first offset is the first character of the match. It runs in under 5 seconds.
- T-NORM-08: for 20,000 random strings from a fixed seed, plus U+3131 U+314F and U+FFA1 U+FFC2, step 1 gives exactly `source.normalize("NFKC")`; `at` never decreases, and `at[i] < end[i]`.
- T-SEG-01 to T-SEG-05 and T-SEG-07 to T-SEG-09. T-SEG-06 is 015's.
- T-TERM-01 to T-TERM-06, plus terms that would be patterns: `a.b`, `(x)`, `5+`, `[y]`, `\d`.
- `decodeText`: the BOM, CRLF and CR, a NUL at byte 3, a lone 0xFF at byte 5, and a sequence cut off by the end of the input. `positionAt`: a column after an emoji, and one on the second line of a CRLF file.
- For every fixture of both example files whose rule is `forbid`, every term the reason quotes is found by `findTerm` in that fixture's text.

## Known gaps
- Lookalike letters are limit L8: do not map them.
- If two sentences of DESIGN.md disagree, or a test ID asks for something the text does not say, stop at that point and report it. Do not choose for the maintainer.
- Your sandbox has no network. `npm ci --offline --no-audit` installs from the local package cache, and this order adds no dependency. If the install reports a missing package, stop and say so; do not try another way to fetch it.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci --offline --no-audit` exits 0 and `npm run check` exits 0.
- [ ] `npm test -- tests/unit/text tests/unit/match` exits 0, and `grep -rhoE 'T-(NORM|SEG|TERM)-[0-9]{2}' tests/unit | sort -u` lists every ID named under Tests.
- [ ] `grep -rnE "from ['\"](node:)?(fs|http|https|net|dns|child_process)" src/text src/match` prints nothing.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Markdown, table cells, scope markers, front matter and line filters (015).
- Allow masking, `near`, `require_with`, `ceiling` and number expressions (016).
- Any command, output or exit code (017).

## Result
Merged 2026-12-26 as `4a104a2` (worker) and `6a5d363` (orchestrator), fast-forward on `0396643`. Attempt 1 passed the gate with the ownership check on, with 280 tests; the merged commit passes it with 285: `PASS npm-check: type check clean, 285 tests passed in 15 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 156,371 tokens, 27 tool calls, about 8.5 minutes. Merged = first gate-passed commit: no.

- Every name in this order is exported as given; `applyNfkc` (step 1 alone), `DecodeResult` and `ParagraphOptions` are exported too.
- The choices the worker reported where DESIGN.md was silent are now in DESIGN 2.5, 4.6 and 4.7.
- 1 MB of mixed prose, timed by the worker on its own commit: decode 2 ms, normalise 115 ms, paragraphs 19 ms, words 32 ms, one term 2 ms.
- `npm audit`, run before the merge: 0 vulnerabilities.

## Review
No outside review yet. The orchestrator read the source in full, probed it, and fixed three defects that the gate had passed (`6a5d363`):

1. A whitespace part of a term could match nothing, so `a - b` was found in "a b" and a rule forbidding ` - ` would have reported single spaces. A run is now taken whole, and only a `-` between two other characters stands for whitespace (DESIGN 4.4).
2. Neighbouring whitespace parts shared a run: `a - b` took cubic time on a run of spaces, and `-free` quadratic. Eight such terms on 200,000 spaces now take under 2 seconds together, by test.
3. A hidden character between a letter and its combining accent hid the word (DESIGN 4.2 step 2).

22 deliberate breakages of the source: the tests catch 20 (one of them only after a test was added), the type check catches one, and one changes no result.

Known and left alone: one letter carrying 200,000 stacked accents takes about 9 seconds to normalise, nearly all of it inside the built-in `String.prototype.normalize`.
