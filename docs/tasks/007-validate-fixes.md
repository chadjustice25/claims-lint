# 007-validate-fixes (milestone M0, fixes from the review of 001 to 003)
**Status:** merged · **Branch:** `task/007-validate-fixes`

```harness-spec
{
 "spec_version": 1,
 "id": "007-validate-fixes",
 "family": "code",
 "task_type": "validator",
 "status": "merged",
 "assignee": {"person": "Chad", "agent": "claude-code", "model": "claude-sonnet-5-5"},
 "branch": "task/007-validate-fixes",
 "owns": [
  "src/rules/validate.ts",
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
  "src/rules/load.ts",
  "src/rules/schema.ts"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "src/rules/validate.ts",
  "tests/unit/validate/validate.test.ts"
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

**Runs before 004 and before 008.** Work order 004 prints these errors, and 008 edits the same test file.

## Goal
Fix three places where rules validation (`src/rules/validate.ts`, built by work order 003) disagrees with DESIGN.md §1.7. Two were found by an independent review of the merged code (`docs/reviews/m0-001-003_verification.md`, findings D-F1 and D-F2). The third is a choice the design has since made the other way (C-8 in the same file). Each fix comes with tests that fail on the code as it is today.

## Read first
- `docs/DESIGN.md`: §1.7 is the specification, word for word. Read the V08 and V13 rows of its table, the list "Cases the table leaves open are decided as follows" (its last bullet is change 3 below), and the table of `<detail>` phrases under it. §3.1 says an `allow` id is unique. §4.5 defines the case setting and says matching uses Unicode simple case folding.
- `checks/npm-check.sh`: the gate.
- `src/rules/validate.ts`: the file you change. `allowAt` checks `allow` entries; `fixturesAt` checks fixtures.
- `tests/unit/validate/validate.test.ts`: the tests you add to. Follow its `BASE`, `mutate`, `errs` and `run` helpers.

## You may change
- `src/rules/validate.ts`
- `tests/unit/validate/` (add tests; do not weaken or delete an existing one)

Nothing else.

## Build
1. **A duplicate `allow` id within a rule is V13** (`src/rules/validate.ts`). Today two entries of one rule may carry the same id and the file validates.
   - In `allowAt`, keep the set of ids seen in this rule. An id that repeats an earlier entry's id is `<rule id>: invalid allow entry <n>: duplicate allow id "<allow id>"`, where `<n>` is the later entry's position counting from 1. The line is the line of that entry's `id` value.
   - Check only ids that passed the prefix check, so one entry is never reported for both.
   - Test with this file, which today validates. Expected: exactly one error, `["V13", 17, 'JD-004: invalid allow entry 2: duplicate allow id "JD-004-A1"']`.
     ```yaml
     schema: claims-lint/v1
     rules:
       - id: JD-004
         type: forbid
         severity: error
         status: candidate
         message: "Spanish is conversational."
         source:
           kind: external
           ref: "LEDGER.md"
         terms: ["fluent"]
         allow:
           - id: JD-004-A1
             terms: ["native English speaker"]
             reason: "Permitted phrase."
             fixture: "Native English speaker with conversational Spanish."
           - id: JD-004-A1
             terms: ["fluent in Python"]
             reason: "Permitted phrase."
             fixture: "I am fluent in Python. My Spanish is conversational."
         fixtures:
           must_fail:
             - text: "Fluent in Spanish."
               reason: "JD-004 x"
           must_pass:
             - text: "Conversational Spanish."
     ```
   - Also test three entries where the first and third share an id (one error, entry 3), and that the same file with the second id changed to `JD-004-A2` validates.
2. **V08 is reported at most once per rule** (`src/rules/validate.ts`). Today a rule with neither list reports the same V08 twice.
   - In `fixturesAt`, when both `must_fail` and `must_pass` are missing or empty, add one V08, at the place the first of the two is reported today: the `must_fail` value's line when that key is present, else the `fixtures` mapping's line.
   - Tests, on the test file's `BASE` layout, each asserting the full error list:
     - `fixtures: {}` gives exactly `["V08", 12, "JD-001: needs at least one must_fail and one must_pass fixture"]` (today: the same error twice);
     - `must_fail: []` on line 13 and `must_pass: []` on line 14 give exactly one V08, at line 13 (today: two, at lines 13 and 14).
   - The existing V08 tests still pass unchanged.
3. **`against` follows the rule's case setting** (`src/rules/validate.ts`; DESIGN.md §1.7, last bullet of the list; §4.5). Today an `against` entry must be spelled exactly like a `near` term.
   - The rule's case setting is its own `case` when present and valid, else `defaults.case` when present and valid, else `insensitive`.
   - On a `sensitive` rule nothing changes: the entry must equal a `near` term exactly.
   - On an `insensitive` rule, an entry names a `near` term when the two are equal under Unicode simple case folding. No other normalisation applies.
   - The typed result keeps each `against` entry as the file wrote it. The V13 message is unchanged and prints the entry as written.
   - Tests, each on a rule with `near: { terms: [Spanish], words: 6 }` and one allow entry, asserting `ok` or the code, line and message:
     - no `case` anywhere, `against: ["spanish"]`: valid, and the typed entry's `against` is `["spanish"]`;
     - `case: sensitive` on the rule, `against: ["spanish"]`: V13 `<id>: invalid allow entry 1: against names "spanish", which is not a near term`;
     - `defaults: { case: sensitive }` and no `case` on the rule: the same V13;
     - `defaults: { case: sensitive }` and `case: insensitive` on the rule: valid;
     - simple folding, not lowercasing: `near` term `σ` with `against: ["ς"]` is valid;
     - simple folding, not full folding: `near` term `Straße` with `against: ["STRASSE"]` is V13.
4. Commit on branch `task/007-validate-fixes`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- No case-folding function exists yet; the text pipeline is milestone M1. Keep the comparison in one small function in `validate.ts` so M1 can replace it. JavaScript has no built-in simple case folding, and `toLowerCase()` is not it (it keeps `ς` and `σ` apart). One way that needs no table: a regular expression with the `i` and `u` flags compares by simple case folding, so two strings are equal when they have the same number of code points and each pair is identical or matches `new RegExp("^\\u{<hex code point>}$", "iu")`.
- Every example in a test uses only the invented names already in DESIGN.md. Language names and single Greek letters are not names.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci` exits 0 and `npm test -- tests/unit/validate` exits 0.
- [ ] Each new test fails on the code as it was before your change. Check it once, before you commit: `cp src/rules/validate.ts "$TMPDIR/validate.fixed.ts" && git show main:src/rules/validate.ts > src/rules/validate.ts`, run `npm test -- tests/unit/validate` and see every new test fail and no old one, then `cp "$TMPDIR/validate.fixed.ts" src/rules/validate.ts`. Report the names of the tests that failed.
- [ ] `npm run check` exits 0.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Any other V-code, message or line. If you find another disagreement with DESIGN.md §1.7, report it; do not fix it.
- `src/rules/load.ts`, `src/rules/schema.ts`, `schema/rules.v1.json` and `src/cli.ts`.
- Weak tests the review found (work order 008) and the `validate` command (work order 004).

## Result
Merged 2026-11-18 as `67dc209` (fast-forward). Attempt 1 passed the gate with the ownership check on: `PASS npm-check: type check clean, 78 tests passed in 4 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 98,120 tokens, 23 tool calls, about 1.7 minutes. 14 new tests in a new file, `tests/unit/validate/fixes.test.ts`; `validate.test.ts` is unchanged.

- Duplicate `allow` ids: a set of ids per rule in `allowAt`; a repeat is V13 on the later entry, at its id's line. The reviewer's D-F1 script, run unchanged, now prints `ok: false`, and the one error is V13 at line 17.
- V08: reported once per rule. The reviewer's D-F2 script, run unchanged, now prints one V08 at line 12.
- `against`: compared under the rule's case setting by a small `foldEqual` function, which uses a regular expression with the `i` and `u` flags for simple case folding. Milestone M1's text pipeline replaces it.
- Checked after the gate, in a throwaway copy: with the old `validate.ts`, 8 of the new tests fail and no old test does. Five single wrong changes to the new code each fail the suite: no duplicate check, no V08 guard, folding on a sensitive rule, lowercasing in place of simple folding, and ignoring `defaults.case`.
- The other 6 new tests pass on the old code too; they pin behaviour that was already right.
- One new test (a duplicate id that also fails the prefix check) asserts the two messages only, not their codes and lines.
- The worker's worktree was cut from the commit on GitHub, which did not hold this order; it fast-forwarded its branch to local `main` before starting. Later spawns name the base commit.

## Review
Reviewed 2026-11-18 by OpenAI's `gpt-6-astra` (Codex CLI 0.169.0, high effort requested) on `7ad2e95`, before 008 merged and before either order was pushed, from `docs/reviews/m0-007-008_BRIEF.md`, run as two scoped passes. Replies: `docs/reviews/m0-007-008_gpt-6-astra_{A,B}.md`. Each finding re-run and checked by mutation in `docs/reviews/m0-007-008_verification.md`.

- No defect found in the three code changes. The reviewer ran 73 inputs before and after and found only the changes this order asked for.
- Confirmed A-F3, A-F4, A-F5 (P2): three of this order's tests passed on wrong code (the folding tests, the allow-id line, the V08 flag's scope). Fixed in 008's fix round (`4f64fa9`), which added to `fixes.test.ts`; the reviewer's five mutations now fail the suite.
- Confirmed A-F1 (P3; reviewer said P0) and A-F2 (P1): two sentences added to DESIGN.md §1.7 before this order did not describe the code. A-F1 is fixed in the text (the `count` bound). A-F2 is fixed in the code by work order 010.
- A-Q1: this order's "Done when" said every new test must fail on the old code; 6 of the 14 are controls that rightly pass on it. The wording was too strict.
