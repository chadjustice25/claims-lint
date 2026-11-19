# 008-test-hardening (milestone M0, fixes from the review of 001 to 003)
**Status:** merged · **Branch:** `task/008-test-hardening`

```harness-spec
{
 "spec_version": 1,
 "id": "008-test-hardening",
 "family": "code",
 "task_type": "tests",
 "status": "merged",
 "assignee": {"person": "Chad", "agent": "claude-code", "model": "claude-sonnet-5-5"},
 "branch": "task/008-test-hardening",
 "owns": [
  "tests/unit/validate/validate.test.ts",
  "tests/unit/validate/fixes.test.ts",
  "tests/unit/load/load.test.ts",
  "tests/cli/skeleton.test.ts"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "schema/",
  "src/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "src/cli.ts",
  "src/rules/load.ts",
  "src/rules/schema.ts",
  "src/rules/validate.ts",
  "schema/rules.v1.json",
  "tests/unit/validate/validate.test.ts",
  "tests/unit/validate/examples.ts",
  "tests/unit/load/load.test.ts",
  "tests/cli/skeleton.test.ts"
 ],
 "gate": {
  "argv": [
   "checks/npm-check.sh"
  ],
  "timeout_s": 600
 },
 "review_tier": "P3",
 "parallel_safe": false,
 "budget": {
  "max_attempts": 2,
  "max_tokens": null,
  "max_budget_usd": null
 },
 "checkpoint_every_n_tool_calls": 25
}
```

**Runs after 007.** Do not route it until work order 007 is merged: both edit `tests/unit/validate/validate.test.ts`.

## Goal
Strengthen six tests that pass on wrong code. An independent review of work orders 001 to 003 (`docs/reviews/m0-001-003_verification.md`, findings T-F1 to T-F4, T-F6 and T-F7) named, for each, a small wrong change to the source that the whole suite still accepts. This order changes tests only. It is done when each of those wrong changes makes the suite fail, and the suite passes on the source as it is.

## Read first
- `docs/DESIGN.md`: §1.7 ("Every error is reported, sorted by line, then by code"; the V08 row), §5.1 (`--version` "prints one line").
- `checks/npm-check.sh`: the gate.
- `src/cli.ts`, `src/rules/load.ts`, `src/rules/schema.ts`, `src/rules/validate.ts`, `schema/rules.v1.json`: the code under test. Do not change any of them.
- `tests/unit/validate/validate.test.ts`, `tests/unit/validate/examples.ts`, `tests/unit/load/load.test.ts`, `tests/cli/skeleton.test.ts`: the tests you change, and their helpers.

## You may change
- `tests/unit/validate/validate.test.ts`
- `tests/unit/validate/fixes.test.ts` (fix round only)
- `tests/unit/load/load.test.ts`
- `tests/cli/skeleton.test.ts`

Nothing else.

## Build
1. **Same-line sort in the validator** (`validate.test.ts`, the test "sorts errors on the same line by code"). Its two errors are on different lines, so sorting by line alone satisfies it. Replace it with a rule written as one flow mapping, so both errors share line 3, and assert the full list:
   ```yaml
   schema: claims-lint/v1
   rules:
     - { id: jd-1, type: nope, severity: error, status: candidate, message: "m", source: { kind: external, ref: "r" }, terms: ["a"], fixtures: { must_fail: [{ text: "a", reason: "x" }], must_pass: [{ text: "b" }] } }
   ```
   Expected, in this order: `["V03", 3, 'jd-1: invalid type "nope"']`, then `["V04", 3, 'malformed rule id "jd-1"']`. The validator finds V04 first, so only the sort by code puts V03 first.
2. **Sort in the loader** (`load.test.ts`, the test "sorts errors by line, then by code"). It compares the lines with a sorted copy of themselves, on input the parser already reports in order. Replace it with two cases, each asserting the full error list:
   - `'a: !nope 1\nb: 1\nb: 2\n'`. The parser reports the duplicate key on line 3 before the unresolved tag on line 1. Expected: `{ code: "V20", line: 1, message: "invalid YAML: Unresolved tag: !nope" }`, then `{ code: "V16", line: 3, message: 'duplicate key "b"' }`.
   - `'x: { a: "p" "q", c: 1, c: 2 }\n'`. Both errors are on line 1 and the parser reports the syntax error first. Expected: `{ code: "V16", line: 1, message: 'duplicate key "c"' }`, then `{ code: "V20", line: 1, message: "invalid YAML: Unexpected double-quoted-scalar at node end" }`.
3. **Rule lines** (`validate.test.ts`, "applies defaults after validation"). The assertion `expect(jd001.line).toBe(r.rules.rules[0]!.line)` compares a value with itself. Replace it with the line of every rule of the Jane Doe file: `JD-001` 14, `JD-002` 42, `JD-003` 69, `JD-004` 116, `JD-007` 158. Add the same for the Wrenfield file: `WL-001` 14, `WL-002` 36, `WL-003` 72, `WL-004` 101, `WL-005` 125.
4. **Enum values in the JSON Schema** (`validate.test.ts`, the `schema/rules.v1.json` block). The tests compare key names only. Add a test that walks the whole schema, collects every `enum` with its path, and compares each with its constant in `schema.ts`, same members in any order:
   - `severity`: `SEVERITIES`; `status`: `STATUSES`; every `case`: `CASE_MODES`;
   - `require_window` and `window`: `WINDOWS`; `bare_upper_bound`: `BARE_UPPER_BOUNDS`;
   - every `format`: `FORMATS`; `expect`: `EXPECTS`; the `lines` selector words: `SELECTOR_WORDS`.
   
   The test must fail on an `enum` it has no constant for, so a new enum cannot go unchecked. Also assert that `$defs.rule_id.pattern` equals `RULE_ID_PATTERN.source`.
5. **`--version` prints one line** (`skeleton.test.ts`). The `run` helper keeps only the last line of stdout. Make it return the whole stdout as well, and assert that `--version` writes exactly `PASS claims-lint version: 1.1.0\n`: one line, nothing before it.
6. **An empty `must_fail`** (`validate.test.ts`, beside "V08 no must_pass"). On the `BASE` layout, replace the `must_fail` list with `must_fail: []`. Expected: exactly `["V08", 13, "JD-001: needs at least one must_fail and one must_pass fixture"]`.
7. Commit on branch `task/008-test-hardening`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- The wrong changes are tried in a throwaway copy because this order may not touch the source or the schema in your worktree, not even for a moment. Make the copy from your worktree after your tests are written:
  ```sh
  B="$TMPDIR/cl-mut" && rm -rf "$B" && mkdir -p "$B" \
    && rsync -a --exclude .git --exclude node_modules --exclude dist ./ "$B/" \
    && ln -s "$PWD/node_modules" "$B/node_modules"
  ```
  Apply one change in `$B`, run `(cd "$B" && npx vitest run)`, note which tests fail, then restore that file from your worktree (`cp src/... "$B/src/..."`) before the next.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci` exits 0 and `npm run check` exits 0.
- [ ] In the copy, each wrong change below makes `npx vitest run` exit non-zero, one change at a time, and the test named for it is among the failures. Report the failing tests for each.
  | # | File | Wrong change | Build step |
  |---|---|---|---|
  | M1 | `src/rules/validate.ts` | the final `errors.sort` compares by line only | 1 |
  | M2 | `src/rules/validate.ts` | the final `errors.sort` reverses the order of codes on a tie | 1 |
  | M3 | `src/rules/load.ts` | `errors.sort(` becomes `[...errors].sort(`, so `errors` stays in parser order | 2 |
  | M4 | `src/rules/load.ts` | the sort reverses the order of codes on a tie | 2 |
  | M5 | `src/rules/validate.ts` | `type, id, line,` becomes `type, id, line: 0,` in all three places a typed rule is built | 3 |
  | M6 | `schema/rules.v1.json` | `$defs.severity.enum` becomes `["error", "bogus_severity"]` | 4 |
  | M7 | `src/cli.ts` | the `--version` line becomes `` `claims-lint banner\nPASS claims-lint version: ${readVersion()}` `` | 5 |
  | M8 | `src/rules/validate.ts` | in `fixturesAt`, an empty list counts as missing only when the list is `must_pass` | 6 |
- [ ] With every change undone, `(cd "$B" && npx vitest run)` exits 0.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, `git diff --stat main -- src schema` prints nothing, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Fix round (attempt 2)
An independent review of this order's first commit (`7ad2e95`) and of work order 007 found eight tests that still pass on wrong code (`docs/reviews/m0-007-008_verification.md`: B-F1 to B-F5 here, A-F3 to A-F5 in 007's tests). The second attempt closes them on this branch. For it, this order also owns `tests/unit/validate/fixes.test.ts`. Still tests only.

1. **A missing list** (`validate.test.ts`). On `BASE`, delete the `must_fail` key with its list and keep `must_pass`: exactly `["V08", 13, "JD-001: needs at least one must_fail and one must_pass fixture"]`. The same with `must_pass` deleted and `must_fail` kept: the same one error, at line 13.
2. **Line outranks code** (`validate.test.ts`). Keep "sorts errors on the same line by code". Add two cases with full `[code, line, message]` lists:
   - the case this order's first attempt removed, under a true name: `BASE` with `id: jd-1` and `type: nope` gives `["V04", 3, 'malformed rule id "jd-1"']`, then `["V03", 4, 'jd-1: invalid type "nope"']`;
   - one the validator finds in the opposite order: `BASE` with the line `    severity: error` replaced by `    terms: []` and the line `    terms: ["a"]` replaced by `    severity: x` gives `["V05", 5, 'JD-001: "terms" must be a non-empty list of terms']`, then `["V03", 11, 'JD-001: invalid severity "x"']`.
3. **The schema test** (`validate.test.ts`). Replace the "more than 10" count with the exact list of the 14 paths that hold an `enum`. Assert that no object holding an `enum` also holds a `const`. Also assert `$defs.top.properties.schema.const` equals `SCHEMA_ID` and `$defs.known_limit.properties.limit.pattern` equals `LIMIT_PATTERN.source`.
4. **Numeric line order in the loader** (`load.test.ts`). Add a case with errors on lines 2 and 11: `"\na: !nope 1\n" + "\n".repeat(7) + "b: 1\nb: 2\n"` gives `{ code: "V20", line: 2, message: "invalid YAML: Unresolved tag: !nope" }`, then `{ code: "V16", line: 11, message: 'duplicate key "b"' }`.
5. **Lines of rules that are not approved** (`validate.test.ts`). Assert that `BASE`, whose one rule is a candidate, validates with that rule at line 3, and that the two retired rules of "defaults a missing window, near words, bare_upper_bound and ledger" are at lines 4 and 15.
6. **Folding** (`fixes.test.ts`). Add three cases, quoting the terms in the YAML: `near` term `𐐀` (U+10400) with `against: ["𐐨"]` (U+10428) is valid; `near` term `.` with `against: ["a"]` is V13; `near` term `[` with `against: ["]"]` is V13. Assert the full `[code, line, message]` for the two errors.
7. **The id's own line** (`fixes.test.ts`). Add a duplicate-id case and a wrong-prefix case in which the later entry's `id` is not its first key and sits on a later line than the entry starts, and assert the full `[code, line, message]` at the id's line. Make "does not also report a duplicate that fails the prefix check" assert codes and lines as well as messages.
8. **V08 in two rules** (`fixes.test.ts`). One file with two rules, each with `fixtures: {}`, gives two V08 errors, one per rule, each at its own line.

Done when, for this round, in a throwaway copy as before:
- [ ] Each wrong change below makes `npx vitest run` exit non-zero, one at a time. Report the failing tests for each.
  | # | File | Wrong change |
  |---|---|---|
  | R1 | `src/rules/validate.ts` | in `fixturesAt`, skip the check for `must_fail` when that key is absent and `must_pass` is present |
  | R2 | `src/rules/validate.ts` | the final sort returns 0 for errors on different lines and compares codes only on the same line |
  | R3 | `src/rules/validate.ts` | the final sort ignores lines when there are exactly two errors |
  | R4 | `schema/rules.v1.json` | `"severity": { "enum": ["error", "advisory"] }` becomes `"severity": {}` |
  | R5 | `schema/rules.v1.json` | the same object gains `"const": "error"` |
  | R6 | `schema/rules.v1.json` | the schema `const` becomes `"claims-lint/v2"` |
  | R7 | `schema/rules.v1.json` | the limit `pattern` becomes `"^L[0-9]$"` |
  | R8 | `src/rules/load.ts` | the sort compares `String(line)` values with `localeCompare` |
  | R9 | `src/rules/validate.ts` | `type, id, line,` becomes `type, id, line: status === "approved" ? line : 0,` in all three places |
  | R10 | `src/rules/validate.ts` | in `foldEqual`, `Array.from(a)` and `Array.from(b)` become `a.split("")` and `b.split("")` |
  | R11 | `src/rules/validate.ts` | in `foldEqual`, the pattern is built from the raw character instead of its `\u{...}` escape |
  | R12 | `src/rules/validate.ts` | the duplicate-id error is reported at the entry's line (`eLine`) |
  | R13 | `src/rules/validate.ts` | the prefix error is reported at the entry's line (`eLine`) |
  | R14 | `src/rules/validate.ts` | the V08 flag is declared once for the whole file instead of inside `fixturesAt` |
- [ ] M1 to M8 above still fail the suite, and the unchanged source passes.
- [ ] The gate passes, `git status --porcelain` is empty after your commit, `git diff --stat main -- src schema` prints nothing, and the new commit's message has no `Claude-Session` line.

## Out of scope
- Any change to `src/` or `schema/`. If a strengthened test fails on the source as it is, the source is wrong: leave the test failing and report it.
- The process-level fault listeners (work order 009, held).
- New behaviour. Every test here pins something DESIGN.md or a merged work order already states.

## Result
Merged 2026-11-18 as `f022d0e`, a merge commit: `main` had gained a documents-only commit while this branch was open, so a fast-forward was not possible. Two attempts, both by one worker (Sonnet 5.5 at medium effort) on one branch. Merged = first gate-passed commit: no.

- Attempt 1, `7ad2e95`: passed the gate with the ownership check on, `PASS npm-check: type check clean, 83 tests passed in 4 files; only owned paths changed`. 100,411 tokens, 22 tool calls, about 1.8 minutes. Each of M1 to M8 failed the suite, checked by the worker and again by the orchestrator in a throwaway copy.
- An independent review of `7ad2e95` then found five more wrong changes this order's tests accepted, and three in 007's tests (Review, below). Three of the five came from inputs this order gave the worker, and one from its instruction to replace a test where it should have said to add to it.
- Attempt 2, the fix round, `4f64fa9`: passed the gate, `PASS npm-check: type check clean, 97 tests passed in 4 files; only owned paths changed`. The completion report gives 137,535 tokens, 23 tool calls and about 2.8 minutes; it is not clear whether the token figure includes attempt 1.
- Checked after the gate: the reviewer's fourteen surviving mutations, run through the reviewer's own scripts unchanged, each fail the suite, and so do M1 to M8. The unchanged source passes 97 of 97.
- Findings on the first gate-passed commit, by class and by who found them: 5 test weaknesses, all found by the independent review; none by the gate or the orchestrator's checks. One of them (the removed line-over-code check) traces to this order's own wording.

## Review
Reviewed 2026-11-18 by OpenAI's `gpt-6-astra` (Codex CLI 0.169.0, high effort requested) on `7ad2e95`, before 008 merged and before either order was pushed, from `docs/reviews/m0-007-008_BRIEF.md`, run as two scoped passes. Replies: `docs/reviews/m0-007-008_gpt-6-astra_{A,B}.md`. Each finding re-run and checked by mutation in `docs/reviews/m0-007-008_verification.md`.

- The reviewer confirmed that each of M1 to M8 fails the suite.
- Confirmed B-F1 (P2): a missing `must_fail` key had no test; only an empty list did.
- Confirmed B-F2 (P2): replacing the validator's sort test removed the only check that line outranks code. The order said "Replace it".
- Confirmed B-F3 (P2, and P3 for the parts outside step 4): the schema test missed a deleted `enum`, an added `const`, the schema-id `const` and the limit `pattern`.
- Confirmed B-F4 (P2): the loader's sort tests passed when line numbers were compared as text.
- Confirmed B-F5 (P2): rule lines were asserted only for approved rules.
- All five are closed by the fix round (`4f64fa9`).
- B-Q1 (the order of errors that share a line and a code) is now stated in DESIGN.md §1.7. B-Q2 (`--version` literal or package version) changes nothing today.
