# 003-validate-rules (milestone M0)
**Status:** merged · **Branch:** `task/003-validate-rules`

```harness-spec
{
 "spec_version": 1,
 "id": "003-validate-rules",
 "family": "code",
 "task_type": "validator",
 "status": "merged",
 "assignee": {"person": "Chad", "agent": "claude-code", "model": "claude-sonnet-5-5"},
 "branch": "task/003-validate-rules",
 "owns": [
  "src/rules/schema.ts",
  "src/rules/validate.ts",
  "schema/rules.v1.json",
  "tests/unit/validate/"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "src/cli.ts",
  "src/rules/load.ts"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "src/rules/load.ts",
  "tests/unit/load/load.test.ts"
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

## Goal
Write rules validation: given a loaded rules file (work order 002's `LoadResult`), check its shape against DESIGN.md §1.2 to §1.7 and return either a typed rules file or every error with its exact V-code message and line. This is the code behind `claims-lint validate`, which work order 004 wires into the CLI. All active V-codes are in scope except V18, which needs the text pipeline and is built in milestone M1.

## Read first
- `docs/DESIGN.md`: §1.2 to §1.7 are the specification for this task, word for word; §0.2 lists the features that must be rejected (`regex`, `status_gate`, `ledger_section`, `section` and `file` windows); §2.5 defines the `lines` selectors (`dated`, `top_block`, `{ section: ... }`); §3.1 the `allow` entry; §1.8 and §1.9 are two complete valid files.
- `checks/npm-check.sh`: the gate.
- `src/rules/load.ts`: the loader's output, with `nodes` (value lines and scalar styles) and `keyLines`. Do not change it.
- `tests/unit/load/load.test.ts`: how the loader is tested, and its temporary-file pattern.

## You may change
- `src/rules/schema.ts` (new)
- `src/rules/validate.ts` (new)
- `schema/rules.v1.json` (new)
- `tests/unit/validate/` (new folder)

Nothing else.

## Build
1. Write `src/rules/schema.ts`: TypeScript types for a valid rules file. `RulesFile` (`schema`, `ledger` with defaults applied, `defaults` with defaults applied, `rules`), a `Rule` union discriminated by `type` (`forbid`, `require_with`, `ceiling`), and the shared parts (`Source`, `Fixtures`, `AllowEntry`, `KnownLimit`, `LinesFilter`, `Approved`). Every rule keeps `line` (the line of its `- id:` item) for later error messages. Export the lists of allowed keys per level as constants, so the JSON schema and the validator share one source of names.
2. Write `src/rules/validate.ts` exporting `validateRules(loaded: Extract<LoadResult, {ok: true}>): ValidateResult`, where `ValidateResult` is `{ ok: true; rules: RulesFile; counts: {approved: number; candidate: number; retired: number} }` or `{ ok: false; errors: ValidationError[] }`, and `ValidationError` is `{ code: string; line: number; message: string }`. A helper `formatError(path, error)` returns `<path>:<line>: <message>`.
3. Implement every check of DESIGN.md §1.7 except V18, with the messages exactly as the table gives them (placeholders filled in, quotes as shown). Rules where the table leaves room:
   - Report every error in the file, not just the first, sorted by line, then by code. An error inside a rule does not stop the checks on other rules.
   - The line is the offending key's line (`keyLines`) for an unknown, duplicate-meaning or missing-companion key, and the value's line (`nodes`) for a bad value. A missing required key is reported at the line of the mapping that lacks it.
   - `regex` anywhere in a rule is V05 with field `regex` (§0.2), not V02. `type: status_gate` is V03. `source.kind: ledger_section` and `window: section` or `window: file` are V03.
   - V03 also covers an unknown `window`, `source.kind`, fixture `format`, fixture `severity`, `bare_upper_bound` or known-limit `expect` value, and a known-limit `limit` outside `L1` to `L9`.
   - V14: `max` is a number of 0 or more with at most 6 decimal places (a quoted number is V14 too); `words` is an integer 1 to 50; `gap_words` an integer 0 to 5.
   - V17: `approved.date` must be a quoted scalar (`style: 'quoted'`) of the form `YYYY-MM-DD` that is a real date.
   - V10: a `ledger_row` source needs one `hashes` entry per hash column of the file's `ledger.hash_columns` (default `[Status, Permitted, Forbidden]`). Each value must start with `sha256:`; whether it is current is not checked (§1.7).
   - V13: every allow `id` starts with its rule's id followed by `-`; `against` is allowed only on a rule with `near`, and each of its entries must be one of that rule's `near` terms.
   - V15: a fixture `reason` whose first word looks like a rule id (`^[A-Z]{2,4}-\d{3}[a-z]?$`) and is not the rule's own id.
   - Defaults are applied after validation: `case: insensitive`, `near_words: 8`, `require_window: paragraph`, `newline_is_boundary: false`, `gap_words: 2`, `bare_upper_bound: ignore`, fixture `count: 1` and `format: txt`, fixture `severity` defaulting to the rule's severity.
4. Write `schema/rules.v1.json`, a JSON Schema (draft 2020-12) of the same shape, for editors. It does not need to express cross-field rules such as V10, V13 or V15; it does need the same key names and `additionalProperties: false` everywhere the validator rejects unknown keys.
5. Write tests in `tests/unit/validate/`. Each test loads YAML through `loadRulesFile` (temporary files, as in the loader's tests) and validates it:
   - the Jane Doe file of §1.8 and the Wrenfield file of §1.9, copied into the tests: both `ok`, counts `5 approved, 0 candidate, 0 retired` for each;
   - one failing case per active V-code (V01 to V06, V08, V10, V12 to V15, V17, V19), each asserting the code, the exact message and the line. V16 and V20 come from the loader and are already tested there;
   - a file with three errors in three different rules returns all three, in line order;
   - `regex:` is V05, `type: status_gate` is V03 and `window: section` is V03;
   - every key name in `schema/rules.v1.json` is one of the constants exported by `schema.ts`, and the reverse (read the JSON file in the test).
6. Commit on branch `task/003-validate-rules`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- §1.7's V13 detail text `<detail>` is not fixed by the design. Use short fixed phrases (`missing "fixture"`, `id must start with "JD-004-"`, `against names "French", which is not a near term`) and assert them in the tests, so they cannot drift.
- `lines` is allowed on all three rule types; `allow` is not allowed on `require_with` (V13).
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci` exits 0 and `npm test -- tests/unit/validate` exits 0.
- [ ] `npm run check` exits 0.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- The `validate` command, its output and exit codes, `scripts/` and `tests/invalid/`: work order 004.
- V18 (milestone M1), matching, and anything that reads text to be checked.
- Changing `src/rules/load.ts` or `src/cli.ts`. If the loader is missing something you need, say so in your report.

## Result
Merged 2026-11-18 as `37e5386` (fast-forward). Attempt 1 passed the gate with the ownership check on: `PASS npm-check: type check clean, 64 tests passed in 3 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 153,578 tokens, 31 tool calls, about 6.5 minutes. 43 validation tests; the Jane Doe and Wrenfield files in `tests/unit/validate/examples.ts` were checked against DESIGN.md §1.8 and §1.9 and match exactly.

- Every message template of the §1.7 table is in `validate.ts` and asserted in the tests.
- §1.7 leaves about ten cases open; the worker chose: a missing `message`, `source`, `source.row`, `source.ref`, fixture `text` or `reason` is V03 `invalid <field> ""`; unknown keys inside `ledger` and `defaults` are labelled `top level`; V13's `<n>` counts from 1; a missing `max` is V14; a fixture `count` must be 1 or more (V14); a missing `approved.by` is V10; a missing or empty `near.terms` is V05; `against` is compared to the `near` terms exactly, without case folding. These are to be written into DESIGN.md §1.7 before work order 004 runs.
- The loader's dotted paths could collide for a mapping key that itself contains `.` or `[`; no rules-file key does today.

## Review
Reviewed 2026-11-18 by Gemini (`gemini-3.8-flash-high`, Antigravity CLI 1.5.9, Google pool) on `b5baa4f`, from `docs/reviews/m0-001-003_BRIEF.md`, run as three scoped passes (design, tests, open choices). Replies: `docs/reviews/m0-001-003_gemini-3.8-flash-high_{design,tests,choices}.md`. Each finding re-run and checked by mutation in `docs/reviews/m0-001-003_verification.md`.

- Confirmed D-F1 (P0 on the brief's scale): duplicate `allow` ids within a rule pass validation (§3.1: "unique"). §1.7's V13 row does not list duplicates; add it, then fix.
- Confirmed D-F2 (P3; reviewer said P1): `fixtures: {}` reports the same V08 twice.
- Confirmed T-F1, T-F3 (P2): the same-line sort test has its errors on different lines; the rule-line assertion compares a value with itself (JD-001's line is 14).
- Confirmed T-F7 (P2, partly): no test for `must_fail: []`; the reviewer's mutation is caught, a narrower one survives.
- Confirmed T-F4 (P3): the JSON Schema test does not compare enum values with `schema.ts`; the order asked for key names only.
- Open choices C-1 to C-8: all quotations exact; the reviewer finds the design silent on all but C-2 and agrees with each choice. C-8 (`against` without case folding) has an argument the other way (§4.5).
- Follow-ups proposed: a, b (007-validate-fixes) and c, e, f, i (008-test-hardening).
