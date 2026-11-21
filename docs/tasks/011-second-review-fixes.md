# 011-second-review-fixes (milestone M0, fixes from the review of 010 and of 008's fix round)
**Status:** merged · **Branch:** `task/011-second-review-fixes`

```harness-spec
{
 "spec_version": 1,
 "id": "011-second-review-fixes",
 "family": "code",
 "task_type": "validator",
 "status": "merged",
 "assignee": {"person": "Chad", "agent": "claude-code", "model": "claude-sonnet-5-5"},
 "branch": "task/011-second-review-fixes",
 "owns": [
  "src/rules/load.ts",
  "src/rules/validate.ts",
  "tests/unit/load/load.test.ts",
  "tests/unit/validate/"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "schema/",
  "src/cli.ts",
  "src/rules/schema.ts"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "docs/reviews/m0-008r2-010_verification.md",
  "docs/reviews/m0-008r2-010_gpt-6.2-astra_A.md",
  "docs/reviews/m0-008r2-010_gpt-6.2-astra_B.md",
  "src/rules/load.ts",
  "src/rules/validate.ts",
  "tests/unit/load/load.test.ts",
  "tests/unit/validate/validate.test.ts",
  "tests/unit/validate/fixes.test.ts",
  "tests/unit/validate/selectors.test.ts"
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

**Runs before 004.** Work order 004 prints the errors this order corrects.

## Goal
Close what a second independent review found (`docs/reviews/m0-008r2-010_verification.md`). Three defects in code that work orders 002 and 003 built: a rules file that uses a YAML alias is wrongly rejected, one error is reported at the wrong line, and dates before the year 0100 are refused. And twelve tests that still pass on wrong code. The review's other findings were answered in DESIGN.md's text and need no code.

## Read first
- `docs/DESIGN.md`: §1.1 (the bullet on anchors and aliases) and §1.7 (the paragraph under the V-code table, the V17 row, the V19 rows of the `<detail>` table). They are the specification.
- `checks/npm-check.sh`: the gate.
- `docs/reviews/m0-008r2-010_verification.md`: every finding named below, with its verdict.
- `docs/reviews/m0-008r2-010_gpt-6.2-astra_A.md` and `docs/reviews/m0-008r2-010_gpt-6.2-astra_B.md`: the reviewer's two replies. Under each finding they hold the exact wrong change that the tests must learn to catch (its before and after text).
- `src/rules/load.ts` and `src/rules/validate.ts`: the code you change. `walk` in the loader records each node's line and scalar style by path; `selectorsAt`, `validDate`, `fixturesAt`, `allowAt` and `foldEqual` are in the validator.
- `tests/unit/load/load.test.ts`, `tests/unit/validate/validate.test.ts`, `tests/unit/validate/fixes.test.ts` and `tests/unit/validate/selectors.test.ts`: the tests you add to, and their helpers.

## You may change
- `src/rules/load.ts`
- `src/rules/validate.ts`
- `tests/unit/load/load.test.ts`
- `tests/unit/validate/` (add tests; do not weaken or delete an existing one)

Nothing else.

## Build
Code, in `src/rules/load.ts` and `src/rules/validate.ts`:

1. **Aliases** (finding A-F2; `src/rules/load.ts`). Today `walk` stops at an alias, so nothing under it has a line or a style, and a rule whose `approved` is an alias of another rule's gets V17. Make `walk` record, under the alias's own path, every node of the value the alias names: the same relative paths, each scalar's own `style`, and for every `line` (in `nodes` and in `keyLines`) the line of the alias. Do not follow an alias into the anchor it is already inside; the loader must end on a file that refers to itself. Tests, each asserting the full result:
   - two approved rules, the first with `approved: &ap { by: "Jane Doe", date: "2026-01-05" }` and the second with `approved: *ap`: valid, 2 approved;
   - the same with the alias on the date alone (`date: &d "2026-01-05"` and `date: *d`): valid;
   - the first file with the anchored date unquoted: two V17 errors, the first at the line of the anchored date and the second at the line of the alias;
   - `terms: &t ["a", ""]` in one rule and `terms: *t` in the next: two V06 errors, at the blank term's line and at the alias's line;
   - `'schema: claims-lint/v1\nrules: &r\n  - *r\n'` returns exactly `["V04", 3, 'malformed rule id ""']`, as it does today;
   - a loader test: for the first file, `nodes.get("rules[1].approved.date")` has `style: "quoted"` and the alias's line.
2. **The heading's own line** (finding A-F3; `src/rules/validate.ts`). In `selectorsAt`, report `section needs a non-empty heading` at the line of the `section` value, not the selector's line. Test, on the layout of `selectors.test.ts` (first selector line 14): the selector `- x: 1`, then `  section:`, then `    [a]` gives `["V02", 14, 'unknown key "x" in JD-001']`, then `["V19", 16, "JD-001: invalid lines filter: section needs a non-empty heading"]`. Today both are at 14.
3. **Dates before the year 0100** (finding A-F10; `src/rules/validate.ts`). `validDate` builds its date with `Date.UTC`, which reads years 0 to 99 as 1900 to 1999. Make it right for every four-digit year. Test: an approved rule with `date: "0099-06-15"` is valid, and with `date: "0099-02-30"` is V17.

Tests only, in the files named:

4. **`selectors.test.ts`** (findings A-F11, A-F12).
   - "accepts a valid section selector" must assert that validation is `ok` and that the rule's typed `lines` equals `{ only: [{ section: "References" }] }`. Its helper `errs` returns `[]` both for a valid file and for a failed one with no errors; do not use it for a positive case.
   - Under `skip`, `- dated` and then `- { x: 1, section: "a", y: 2 }`: exactly `["V02", 15, 'unknown key "x" in JD-001']`, then `["V02", 15, 'unknown key "y" in JD-001']`.
   - `- { x: a, y: b }`: exactly `["V19", 14, 'JD-001: invalid lines filter: unknown selector "x, y"']`.
   - `- { section: 5 }`: exactly `["V19", 14, "JD-001: invalid lines filter: section needs a non-empty heading"]`.
5. **`fixes.test.ts`** (findings B-F2, B-F6).
   - A prefix is not a match: `near` term `a` with `against: ["ab"]` is V13 `against names "ab", which is not a near term`, and `near` term `ab` with `against: ["a"]` is V13 `against names "a", which is not a near term`. Assert code, line and message.
   - The id value's own line: a duplicate-id case and a wrong-prefix case in which the later entry's `id:` key is on one line and its value on the next. The error is at the value's line. Assert code, line and message.
6. **`validate.test.ts`** (findings B-F3, B-F5, B-F7, B-F8, B-F10, B-F11).
   - On `BASE`, with the fixtures written as `fixtures:` then `      must_fail: [{text: a, reason: JD-002 x}]` and no `must_pass`: exactly `["V08", 13, "JD-001: needs at least one must_fail and one must_pass fixture"]`, then `["V15", 13, "JD-001: fixture reason belongs to another rule"]`.
   - On `BASE`, with the fixtures written as `    fixtures: {` on line 12, `      must_pass: [{text: b}]` on line 13 and `    }` on line 14: exactly one V08, at line 12.
   - On `BASE`, with lines 4 and 5 replaced by `    severity: x` then `    type: x`: exactly `["V03", 4, 'JD-001: invalid severity "x"']`, then `["V03", 5, 'JD-001: invalid type "x"']`.
   - Rule lines for rules that are not approved, for all three rule types: a valid `forbid`, `require_with` and `ceiling` rule, each as `candidate` and as `retired`, keeps the line of its `- id:` item.
   - The schema test's walker asserts that every `enum` it meets holds a list, before it records the path.
   - `$defs.severity` is exactly `{ enum: [...SEVERITIES] }` and `$defs.status` is exactly `{ enum: [...STATUSES] }`.
7. **`load.test.ts`** (finding B-F9). Add a case with errors on lines 11 and 100: `"\n".repeat(10) + "a: !nope 1\n" + "\n".repeat(87) + "b: 1\nb: 2\n"` gives `{ code: "V20", line: 11, message: "invalid YAML: Unresolved tag: !nope" }`, then `{ code: "V16", line: 100, message: 'duplicate key "b"' }`.
8. Commit on branch `task/011-second-review-fixes`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- Three of the review's test findings are accepted and not fixed here: B-F1 and B-F4 (contrived wrong changes) and B-F12 (three loader tests assert the YAML library's own wording, which can only change on a deliberate version bump). Do not add tests for them.
- A merge key (`<<`) is not part of the YAML 1.2 core schema and stays an unknown key (V02). Aliases are the only new thing the loader understands.
- Your sandbox has no network. `npm ci --offline --no-audit` installs from the local package cache, and this order adds no dependency. If the install reports a missing package, stop and say so; do not try another way to fetch it. The dependency audit is run outside the worker's sandbox, before the merge.
- Wrong changes are tried in a throwaway copy, never in your worktree:
  ```sh
  B="$TMPDIR/cl-mut" && rm -rf "$B" && mkdir -p "$B" \
    && rsync -a --exclude .git --exclude node_modules --exclude dist ./ "$B/" \
    && ln -s "$PWD/node_modules" "$B/node_modules"
  ```
  Apply one change in `$B`, run `(cd "$B" && npx tsc -p tsconfig.json --noEmit && npx vitest run)`, note which tests fail, then restore that file from your worktree before the next. A change that no longer applies because your code fix rewrote that line is tried in the nearest equivalent form; say so in your report.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci --offline --no-audit` exits 0 and `npm run check` exits 0.
- [ ] The tests of Build steps 1 to 3 fail on the code as it was. Check it once, before you commit: copy your two source files to `$TMPDIR`, put back `main`'s with `git show main:src/rules/load.ts > src/rules/load.ts` and the same for `validate.ts`, run `npm test`, then copy yours back. Report which tests failed.
- [ ] In the throwaway copy, each wrong change below makes the suite fail, one at a time. The exact before and after of each is in the reviewer's reply, under the finding named. Report the failing tests for each.
  | # | Finding | File | Wrong change |
  |---|---|---|---|
  | S1, S2 | A-F11 | `src/rules/validate.ts` | `selectorsAt` returns nothing unless a word selector is present; a section selector is stored as `"dated"` |
  | S3 to S8 | A-F12 | `src/rules/validate.ts` | the six changes to `selectorsAt` listed under A-F12 |
  | S9 | B-F2 | `src/rules/validate.ts` | `foldEqual` compares lengths with `>` instead of `!==` |
  | S10 | B-F5 | `src/rules/validate.ts` | `fixturesAt` returns early when a list is missing |
  | S11 | B-F6 | `src/rules/validate.ts` | both allow-id errors use the `id` key's line |
  | S12 | B-F7 | `src/rules/validate.ts` | a missing list is reported at the other key's line |
  | S13 | B-F8 | `src/rules/validate.ts` | the final sort leaves equal codes unsorted |
  | S14 | B-F10 | `src/rules/validate.ts` | a candidate `require_with` rule gets line 0 |
  | S15 | B-F9 | `src/rules/load.ts` | line numbers are compared as two-character text |
  | S16 | B-F11 | `schema/rules.v1.json` | `near_words` gains `"enum": 1` |
  | S17 | B-F3 | `schema/rules.v1.json` | `severity` gains an `allOf` that allows only `error` |
- [ ] With every change undone, `(cd "$B" && npx vitest run)` exits 0.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, `git diff --stat main -- schema` prints nothing, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Any V-code, message or line not named above. If you find another disagreement with DESIGN.md §1.7, report it; do not fix it.
- `src/rules/schema.ts`, `schema/rules.v1.json` and `src/cli.ts`.
- Keeping exact digits of numbers, and paths that cannot collide: both are recorded in DESIGN.md as limits.

## Result
Merged 2026-11-21 as `f930be2` (fast-forward). Attempt 1, on 2026-11-19, passed the gate with the ownership check on: `PASS npm-check: type check clean, 125 tests passed in 5 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 137,463 tokens, 53 tool calls, about 4.2 minutes. Merged = first gate-passed commit: yes.

- Aliases: the loader's `walk` follows an alias and records the value it names under the alias's path, each scalar with its own style, every line the alias's line. It does not follow an alias into a value it is already inside. The reviewer's A-F2 script, run unchanged, now reports both files valid.
- The heading's line: `section needs a non-empty heading` is reported at the `section` value's line. The reviewer's A-F3 script now prints V19 at line 45, where the value is.
- Early dates: `validDate` uses `setUTCFullYear`. The reviewer's A-F10 script now accepts `0099-06-15`.
- Checked after the gate, in throwaway copies: with `main`'s two source files, 6 of the new tests fail and no other; all seventeen of the reviewer's wrong changes (S1 to S17) fail the suite, the eight in `selectorsAt` through the reviewer's own helper; the unchanged copy passes 125 of 125.
- Two of the alias tests (the unquoted aliased date, the aliased blank term) pass on the old code too, because it happened to report the same lines. They pin the behaviour without proving the fix; the other four alias tests prove it.
- Install and audit: the worker ran `npm ci --offline --no-audit`, exit 0. `npm audit`, run outside the worker's sandbox on the same lockfile on 2026-11-19, exited 0 with "found 0 vulnerabilities", with and without development dependencies.
- Accepted and not fixed, as the order says: B-F1, B-F4 and B-F12 of the review.
- Not yet reviewed by anyone outside the vendor that wrote it.

## Review
*Filled in by the lead.*
