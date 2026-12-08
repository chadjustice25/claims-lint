# 012-loader-fixes (milestone M0, fixes from the review of 004)
**Status:** merged · **Branch:** `task/012-loader-fixes`

```harness-spec
{
 "spec_version": 1,
 "id": "012-loader-fixes",
 "family": "code",
 "task_type": "validator",
 "status": "merged",
 "assignee": null,
 "branch": "task/012-loader-fixes",
 "owns": [
  "src/rules/load.ts",
  "src/rules/validate.ts",
  "tests/unit/load/load.test.ts",
  "tests/unit/validate/",
  "tests/cli/validate.test.ts",
  "tests/cli/expect.test.ts"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "schema/",
  "scripts/",
  "src/cli.ts",
  "src/commands/",
  "src/rules/schema.ts",
  "tests/invalid/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "docs/reviews/m0-004_verification.md",
  "docs/reviews/m0-004_gpt-6.2-astra_A.md",
  "src/rules/load.ts",
  "src/rules/validate.ts",
  "tests/unit/load/load.test.ts",
  "tests/unit/validate/fixes.test.ts",
  "tests/cli/validate.test.ts",
  "tests/cli/expect.test.ts"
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

**Runs before 005.** Work order 005's example files go through the loader this order corrects, and its gate would meet the slow test of step 4.

## Goal
Close the three defects that the review of 004 found in code that work orders 002, 003 and 007 built (`docs/reviews/m0-004_verification.md`, findings A-F1, A-F4 and A-F5), which 004 was not allowed to change. A file holding a character YAML forbids passes, one wrong ledger setting brings four wrong errors with it, and a key that is a list is reported at line 1 with a warning on stderr. Also give one slow CLI test the time it needs, so the gate stops failing about one run in four.

## Read first
- `docs/DESIGN.md`: §1.1 (parsing), §1.7 (the V02, V10 and V20 rows, and the paragraph under the V-code table: "A part that is itself invalid is not checked further, and neither is anything that depends on it"), §5.1 ("All output goes to stdout"). They are the specification.
- `checks/npm-check.sh`: the gate.
- `docs/reviews/m0-004_verification.md`: the findings named below, with their verdicts.
- `docs/reviews/m0-004_gpt-6.2-astra_A.md`: findings A-F1, A-F4 and A-F5, each with the script that shows it and the output it gives today.
- `src/rules/load.ts`: `loadRulesFile`, which decodes, parses and calls `doc.toJS()`, and `walk`, which records each key's line.
- `src/rules/validate.ts`: the `ledger` block (search for `hash_columns`) and the hash checks in `sourceAt`.
- `tests/unit/load/load.test.ts`, `tests/unit/validate/fixes.test.ts`, `tests/cli/validate.test.ts` and `tests/cli/expect.test.ts`: the tests you add to, and their helpers.

## You may change
- `src/rules/load.ts`
- `src/rules/validate.ts`
- `tests/unit/load/load.test.ts`
- `tests/unit/validate/` (add tests; do not weaken or delete an existing one)
- `tests/cli/validate.test.ts` (add tests only)
- `tests/cli/expect.test.ts` (step 4 only)

Nothing else.

## Build
1. **Characters YAML forbids** (finding A-F1; `src/rules/load.ts`). YAML 1.2 allows only printable characters in a stream. After decoding, removing the BOM and normalising line breaks, and before parsing, look for any character in these ranges: U+0000 to U+0008, U+000B, U+000C, U+000E to U+001F, U+007F, U+0080 to U+0084, U+0086 to U+009F, U+FFFE and U+FFFF. For each line that holds one, report `{ code: "V20", line, message: "invalid YAML: character U+XXXX is not allowed" }`, naming the first such character on that line in four uppercase hex digits. If there is any, return those errors and do not parse. An escape such as `"\0"` inside a quoted string is two printable characters and stays valid. Tests in `load.test.ts`, each asserting the full error list:
   - the reviewer's file: `# a`, a NUL, `b`, a line break, then a valid rules file: exactly `[{ code: "V20", line: 1, message: "invalid YAML: character U+0000 is not allowed" }]`;
   - a U+0001 on line 3, and a U+0080 and then a U+0001 on line 5, of an otherwise valid file: exactly V20 at line 3 naming `U+0001`, then V20 at line 5 naming `U+0080`;
   - a valid file whose `message` is a quoted value holding a tab, a U+0085 and a U+00A0 loads, with those three characters in the value;
   - `msg: "a\0b"` written with a backslash: loads, and the value holds U+0000.
2. **A bad ledger setting must not change the hash columns** (finding A-F4; `src/rules/validate.ts`). Today any invalid field in `ledger` drops the whole ledger, so the hash checks fall back to the default columns. Decide the hash columns from `hash_columns` alone: the file's list when it is valid, the defaults when it is absent, and, when `hash_columns` itself is invalid, none at all. Then no rule gets a V10 for a missing hash or a V02 for an unknown key in `hashes`, since both depend on it (§1.7). A `ledger` that is not a mapping keeps today's behaviour. Tests in `fixes.test.ts`, each asserting code, line and message of every error:
   - the reviewer's file (A-F4: `ledger: {key_column: [], hash_columns: [x]}` and one rule whose `hashes` is `{x: ...}`): exactly the one error at line 2, `top level: invalid key_column "[]"`;
   - the same file with `ledger: {path: 5, hash_columns: [x]}`: exactly the one error for `path`;
   - `ledger: {hash_columns: []}` and a rule with no `hashes` for any column: exactly the one error for `hash_columns`, and no V10;
   - with `ledger` absent, a rule that lacks the hash for `Status` still gets its V10, as today.
3. **A key that is a list or a map** (finding A-F5; `src/rules/load.ts`). Today a key such as `? [a, b]` is recorded at its parent's line (line 1 at the top level), and `doc.toJS()` writes "Keys with collection values will be stringified" to stderr. Record every key's line from the key's own node when it has one, scalar or not, and make sure nothing reaches stderr while loading: the CLI's output goes to stdout only. The message stays as it is today, `unknown key "[ a, b ]" in top level`. Tests:
   - in `fixes.test.ts`: a valid rules file followed by `? [a, b]` and `: x` on its last two lines gives exactly one error, V02 at the `? [a, b]` line, `unknown key "[ a, b ]" in top level`;
   - the same inside a rule (`? {a: 1}` then `: x` among its keys): exactly one V02, at the `? {a: 1}` line, naming the rule;
   - in `tests/cli/validate.test.ts`: `validate` on the first file exits 3, its last line is `ERROR claims-lint: <path>:<line>: unknown key "[ a, b ]" in top level`, and stderr is empty.
4. **A slow test** (`tests/cli/expect.test.ts`). After 004 merged, "inherited errexit, nounset and CDPATH do not change the result" failed 2 runs in 8 on `main` with `Test timed out in 5000ms`: it runs all 16 cases four times. Give that one test a timeout of 30000 ms as the last argument of its `it`. Change nothing else in the file, and do not change the global `testTimeout`.
5. Commit on branch `task/012-loader-fixes`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- The decision of 2026-11-19 stands: no tests are checked by trying wrong changes on the code. Each test asserts the full result, as the steps say.
- The 16 cases in `tests/invalid/` do not change; V20 already has its case.
- Your sandbox has no network. `npm ci --offline --no-audit` installs from the local package cache, and this order adds no dependency. If the install reports a missing package, stop and say so; do not try another way to fetch it. The dependency audit is run outside the worker's sandbox, before the merge.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci --offline --no-audit` exits 0 and `npm run check` exits 0.
- [ ] The tests of steps 1 to 3 fail on the code as it was. Check it once, before you commit: copy your two source files to `$TMPDIR`, put back `main`'s with `git show main:src/rules/load.ts > src/rules/load.ts` and the same for `validate.ts`, run `npm test`, then copy yours back. Report which tests failed.
- [ ] The reviewer's three scripts for A-F1, A-F4 and A-F5, run unchanged from your worktree's root after `npm run build`, give exit 3 and the errors the steps name, and the A-F5 script's stderr file is empty.
- [ ] `npx vitest run tests/cli/expect.test.ts` passes five times in a row.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- Any V-code, message or line not named above. If you find another disagreement with DESIGN.md §1.7, report it; do not fix it.
- `src/cli.ts`, `src/commands/`, `scripts/`, `src/rules/schema.ts` and `schema/rules.v1.json`.
- A `ledger` that is not a mapping, and a key that is an alias.

## Result
Merged 2026-12-08 as `3b8c5d4` (fast-forward, one commit on `30e3c5b`). Attempt 1, on 2026-12-08, passed the gate with the ownership check on: `PASS npm-check: type check clean, 159 tests passed in 7 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 113,196 tokens, 37 tool calls, about 8.7 minutes. Merged = first gate-passed commit: yes.

- Characters: the loader rejects the characters step 1 lists before parsing, one V20 per line naming the first. The reviewer's A-F1 script, run unchanged, gives exactly its one V20.
- Hash columns: decided from `hash_columns` alone; none when it is invalid, so no V10 or V02 on `hashes` then. The reviewer's A-F4 script gives exactly its one error.
- Collection keys: a list or map key's line comes from its own node, and `process.emitWarning` is silenced around `doc.toJS()`. The reviewer's A-F5 script gives V02 at its own line with an empty stderr.
- Slow test: 30000 ms. Ten runs of the suite after the gate all passed; the slow test's longest was 4,846 ms.
- Found by the worker and confirmed: a list key holding a quoted string (`? [1, "x y"]`) is still reported at line 1, because the name `walk` gives it differs from the one `toJS` gives it.
- Install and audit: the worker ran `npm ci --offline --no-audit`, exit 0. `npm audit`, run outside the worker's sandbox before the merge on 2026-12-08, exited 0 with "found 0 vulnerabilities"; 012 changes no dependency.

## Review
Reviewed before the merge by `gpt-6.2-astra` (OpenAI), at high effort, in two scopes (`docs/reviews/m0-012_verification.md`): 7 findings, all reproduced, 0 wrong, all 7 already present at `30e3c5b`. 012's four steps hold. Two findings (A-F3, A-F4) are cases step 3 named in general terms that the fix does not reach: keys whose name changes on conversion get their parent's line, and a collection key inside a collection key still writes YAML's warning to stderr. The maintainer chose on 2026-12-08 to merge 012 as it is and fix all seven in work order 013, after 005.
