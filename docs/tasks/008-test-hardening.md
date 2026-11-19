# 008-test-hardening (milestone M0, fixes from the review of 001 to 003)
**Status:** open · **Branch:** `task/008-test-hardening`

```harness-spec
{
 "spec_version": 1,
 "id": "008-test-hardening",
 "family": "code",
 "task_type": "tests",
 "status": "open",
 "assignee": null,
 "branch": "task/008-test-hardening",
 "owns": [
  "tests/unit/validate/validate.test.ts",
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

## Out of scope
- Any change to `src/` or `schema/`. If a strengthened test fails on the source as it is, the source is wrong: leave the test failing and report it.
- The process-level fault listeners (work order 009, held).
- New behaviour. Every test here pins something DESIGN.md or a merged work order already states.

## Result
*Filled in by the orchestrator from the worker's report: the worker may not edit `docs/tasks/`.*

## Review
*Filled in by the lead.*
