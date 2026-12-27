# 016-rule-engine (milestone M1)
**Status:** merged · **Branch:** `task/016-rule-engine`

```harness-spec
{
 "spec_version": 1,
 "id": "016-rule-engine",
 "family": "code",
 "task_type": "engine",
 "status": "merged",
 "assignee": null,
 "branch": "task/016-rule-engine",
 "owns": [
  "src/engine/",
  "src/match/numbers.ts",
  "tests/unit/engine/",
  "tests/unit/match/numbers.test.ts"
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
  "src/text/",
  "src/match/terms.ts",
  "tests/cli/",
  "tests/invalid/",
  "tests/unit/text/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "src/rules/schema.ts",
  "src/match/terms.ts",
  "src/text/types.ts",
  "src/text/words.ts",
  "tests/unit/match/examples.ts"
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

**Runs after 015.** Do not route it until work order 015 is merged: its fixture test uses the Markdown, scope and line functions.

## Goal
Judge one rule against one region of text: find its terms, take out the permitted ones, apply the rule type, and return findings with the exact reason strings the fixtures assert. Pure functions with no file access and no output; `check` (work order 017) and `selftest` (018) call them. When this order is done, every fixture of both example files gives the result it states.

## Read first
- `docs/DESIGN.md`: §2.5 (Semantics), §3, §4.4 to §4.10, §4.12, §5.3, §6.1 steps 1 to 4, §6.2, and the rows forbid, allow, require_with, ceiling and Output (04) in §8.1, with T-ADV-04 to T-ADV-07 and T-ADV-12 in §8.2. They are the specification.
- `checks/npm-check.sh`: the gate.
- `src/rules/schema.ts`: the `Rule` types, which you import and do not redefine.
- `src/match/terms.ts`, `src/text/types.ts` and `src/text/words.ts`: what you build on.
- `tests/unit/match/examples.ts`: reads the fixtures of both example files.

## You may change
- `src/engine/` (new; step 1 names its exported types)
- `src/match/numbers.ts` (new)
- `tests/unit/engine/` and `tests/unit/match/numbers.test.ts` (new)

Nothing else. No new dependency.

## Build
1. **Types** (`src/engine/types.ts`). Later work orders build on these names, so keep them:
   ```ts
   /** One region, ready to be judged. Every Span is a range of `text`. */
   export interface Checked {
     text: string;              // normalised (§4.2)
     paragraphs: Paragraph[];
     words: Span[];
     /** The 1-based source line of text[i]. Never decreases. */
     lineOf(i: number): number;
   }
   export interface Finding extends Span { rule: string; severity: Severity; reason: string; }
   export interface Allowed extends Span { rule: string; allow: string; }
   export interface RuleResult { findings: Finding[]; allowed: Allowed[]; }
   export interface RuleOptions {
     /** defaults.case; a rule's own `case` wins. */
     case: CaseMode;
     /** Does the rule's `lines` filter let this source line count? Always true without a filter. */
     counts(line: number): boolean;
   }
   ```
2. **Numbers** (`src/match/numbers.ts`): `findNumbers(text: string): NumberExpr[]` finds every number expression of §4.10, in order, none overlapping.
   ```ts
   export interface NumberExpr extends Span {
     /** Exact decimal, no thousands separators: "12", "1200.5", "100.0". */
     value: string;
     range: boolean;
     open: boolean;
   }
   export function compareDecimal(a: string, b: string): -1 | 0 | 1;
   ```
   - Values are decimal strings and stay strings: no `Number`, no `parseFloat`, no `BigInt`. For an open-ended form `value` is the lower value, already stepped for `more than` and `over`.
   - A number's edges are checked as a term's are (§4.4): no letter or digit may touch it, except where a form says so. A `-` may, so `6-engineer` and `fourteen-hour` hold numbers.
3. **Exceptions** (`src/engine/allow.ts`): the masking of §3.2 and the counting of §3.3. `against` is judged per pair of anchor and `near` term, on `ceiling` as on `forbid`.
4. **Rule types** (`src/engine/forbid.ts`, `src/engine/require-with.ts`, `src/engine/ceiling.ts`): §4.8, §4.9 and §4.10. The filter applies to primary terms only (§2.5).
   - `window: line` is a source line, by `lineOf`, not a line of `text`: the cells of one Markdown table row are one source line.
5. **Entry point** (`src/engine/run.ts`): `runRule(rule: Rule, t: Checked, opts: RuleOptions): RuleResult`. Findings come back in order of `start`, with §4.12's overlap rule applied; so do the allowed occurrences.
6. Commit on branch `task/016-rule-engine`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Tests
Name each test with its ID from §8.1. Each asserts the full returned value, not a count or a part of it.
- T-FORBID-01 to 04, T-ALLOW-01 to 06, T-REQ-01 to 05, T-CEIL-01 to 06, T-OUT-04, and T-NUM as a table with one row per form and example of §4.10: the text, and every expression found with its span, value, range and open.
- Text that only looks like a number expression, each finding nothing: `w6`, `6th`, `2M`, `3.2.1`, `½`, `2½`, `often`, `someone`, `sixth`, `network`, `overt 5` (the 5 is found, not open).
- **Every fixture of both example files**, run as §6.1 describes, with the functions of 014 and 015 (`findScope` with scope `whole`, `flatten` when its format is `md`, `normalize`, `paragraphs`, `words`, and `selectLines` with `passes` for a rule with `lines`): each must_fail gives exactly its count, reason and severity; each must_pass gives nothing; each allow fixture gives nothing and at least one allowed occurrence; each known limit gives the outcome it states. Assert how many fixtures ran, so an empty loop cannot pass.
- Both sides of every limit in §4.8 to §4.10: distance N and N+1, `gap_words` and one more, `max` and one step to each side, 60 and 61 characters of quoted text.
- Worst cases, each with a time limit in the test: 20,000 repeats, in one segment, of `fluent Spanish `, `native English speaker `, `5 engineers `, `mentored `, `engineers `, `twenty `, `hundred `, `to 5 `, `5-`, `5,`; 200,000 digits; 200,000 spaces. Every rule of both example files on each takes under 2 seconds in all, and none throws.
- 1 MB of mixed prose with every rule of both example files, in under 10 seconds.

## Known gaps
- If two sentences of DESIGN.md disagree, or a fixture states a result the text does not give, stop at that point and report it. Do not choose for the maintainer, and never change a fixture.
- Where DESIGN.md is silent, choose the reading that reports more, carry on, and list the choice in your report.
- Your sandbox has no network. `npm ci --offline --no-audit` installs from the local package cache. If the install reports a missing package, stop and say so; do not try another way to fetch it.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci --offline --no-audit` exits 0 and `npm run check` exits 0.
- [ ] `grep -rhoE 'T-(FORBID|ALLOW|REQ|CEIL)-[0-9]{2}|T-OUT-04|T-NUM' tests/unit/engine tests/unit/match/numbers.test.ts | sort -u | wc -l` prints `23`.
- [ ] `grep -rnE "from ['\"](node:)?(fs|http|https|net|dns|child_process)|parseFloat|Number\(|BigInt" src/engine src/match` prints nothing.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Reading files, scope, sorting across files, printing, exit codes and the header (017).
- The `selftest` command and V18 (018).
- `status_gate`, `regex` and the mutation check.

## Result
Merged 2026-12-26 as `3668b52` (worker), `1cbfcd8` and `5bae79b` (orchestrator), fast-forward on `27b3701`. Attempt 1 passed the gate with the ownership check on, with 848 tests; the merged commit passes it with 874: `PASS npm-check: type check clean, 874 tests passed in 31 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 298,443 tokens, 53 tool calls, about 22 minutes. Merged = first gate-passed commit: no.

- All 68 fixtures of both example files give their stated result: 36 must_fail, 21 must_pass, 2 allow, 9 known_limits.
- Every rule of both files takes under 0.1 seconds on each worst case of 20,000 repeats or 200,000 characters.
- `ceiling` findings that overlap are all kept, one per number: with the overlap rule, an advisory phrase could hide an error inside it. DESIGN.md 4.12 now says so.
- `npm audit`, run before the merge: 0 vulnerabilities.

## Review
No outside review yet. The orchestrator read the source in full, probed it, and fixed three defects that the gate had passed:

1. A number phrase that ran over a segment boundary ("grew to more than", then "12 engineers" on the next line) left its noun behind, and nothing was reported (`1cbfcd8`).
2. "No more than 5" was read as 6 or higher, a false error; "three to five or more" was read as at most 5, a missed one. DESIGN.md had not named either form (`1cbfcd8`).
3. A `near` term inside a permitted phrase was masked without being counted, so a rule could pass through an exception and report none (`5bae79b`).

42 deliberate breakages of the source: the tests catch 40 (five of them only after tests were added), and two change no result.
