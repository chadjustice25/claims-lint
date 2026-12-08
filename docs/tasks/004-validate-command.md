# 004-validate-command (milestone M0)
**Status:** merged · **Branch:** `task/004-validate-command`

```harness-spec
{
 "spec_version": 1,
 "id": "004-validate-command",
 "family": "code",
 "task_type": "cli-command",
 "status": "merged",
 "assignee": {"person": "Chad", "agent": "claude-code", "model": "claude-sonnet-5-5"},
 "branch": "task/004-validate-command",
 "owns": [
  "src/cli.ts",
  "src/commands/validate.ts",
  "scripts/expect.sh",
  "scripts/expect-all.sh",
  "tests/invalid/",
  "tests/cli/validate.test.ts",
  "tests/cli/expect.test.ts"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "src/rules/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh"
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

**Runs after 007, 010 and 011.** Do not route it until work orders 007, 010 and 011 are merged: this order prints the validation errors that they correct.

## Goal
Add the `validate` command to the CLI, and the two shell scripts every later milestone uses to prove the tool's exit codes and result lines: `scripts/expect.sh` runs one case, `scripts/expect-all.sh` runs every case in a folder. Then add one invalid rules file per active V-code under `tests/invalid/`, each with the exact last line it must produce, so `scripts/expect-all.sh tests/invalid` shows the validator rejecting each defect for the right reason.

## Read first
- `docs/DESIGN.md`: §1.7 (V-codes and the `FILE:LINE: ` prefix), §5.1 (the `validate` command; paths printed as given), §5.5 and §5.6 (exit codes, result lines, the `(+N more error)` suffix), §5.7 rows NSZ-01 and NSZ-02, §8 first paragraph (what a case and an `.expected` file are), and M0 in §10.
- `checks/npm-check.sh`: the gate.
- `src/cli.ts`: the command table you add `validate` to.
- `src/rules/load.ts` and `src/rules/validate.ts`: `loadRulesFile`, `validateRules` and `formatError`. Use them; do not change them.
- `tests/cli/skeleton.test.ts`: how CLI tests spawn `dist/cli.js`.

## You may change
- `src/cli.ts`
- `src/commands/validate.ts` (new)
- `scripts/expect.sh` (new, executable)
- `scripts/expect-all.sh` (new, executable)
- `tests/invalid/` (new folder)
- `tests/cli/validate.test.ts` (new)
- `tests/cli/expect.test.ts` (new)

Nothing else.

## Build
1. Write `src/commands/validate.ts` and register it in `src/cli.ts` as `validate --rules FILE`:
   - Load with `loadRulesFile`, then validate with `validateRules`.
   - Valid: print exactly `PASS claims-lint validate: <n> rules (<a> approved, <c> candidate, <r> retired)` and exit 0.
   - Invalid: print every error as its own line, `formatError(path, error)` (for NSZ-01, which has no line, the message alone), sorted by line. Then print the result line `ERROR claims-lint: <the first error, formatted the same way>`, followed by ` (+1 more error)` or ` (+<k> more errors)` when there are others. Exit 3 (§5.5: an invalid rules file is ERROR, never FAIL).
   - `validate` without `--rules`, or with `--rules` and no value: `ERROR claims-lint: validate needs --rules FILE`, exit 3. An unknown flag after `validate` gives the existing unknown-flag error, exit 3.
   - The path is printed exactly as given on the command line.
2. Write `scripts/expect.sh CASE.expected -- COMMAND...`. An `.expected` file has this format; blank lines and lines starting with `#` are ignored:
   ```
   command: validate --rules tests/invalid/V01.yaml
   exit: 3
   last: ERROR claims-lint: tests/invalid/V01.yaml:1: unsupported schema "claims-lint/v0"; expected "claims-lint/v1"
   ```
   `expect.sh` runs `COMMAND...` as given (its `command:` line is ignored), captures stdout, and compares the exit code with `exit:` and the last line of stdout with `last:`, exactly. Its own result line is the last line it prints: `PASS expect: <case>` (exit 0), `FAIL expect: <case>: expected exit <e>, got <g>` or `FAIL expect: <case>: last line differs: expected '<e>', got '<g>'` (exit 1), or `ERROR expect: <reason>` (exit 3) for a missing or malformed `.expected` file or no command.
3. Write `scripts/expect-all.sh DIR...`. From the repository root, for each `*.expected` file in each `DIR` (sorted by name), it runs `node dist/cli.js` with the words of its `command:` line, and checks it as `expect.sh` does. It prints `ok <case>` or the case's FAIL line for each, and then its result line: `PASS expect-all: <n> cases in <d> directories` (exit 0), `FAIL expect-all: <f> of <n> cases failed (first: <case>)` (exit 1), or `ERROR expect-all: <reason>` (exit 3) when a directory is missing, a directory holds no cases (no silent zero), `dist/cli.js` does not exist, or an `.expected` file is malformed. Both scripts are bash, run on macOS and Linux (no `sed -i`, no GNU-only flags), and exit only 0, 1 or 3.
4. Write `tests/invalid/`: for each active V-code checked at M0 (V01 to V06, V08, V10, V12 to V17, V19, V20; that is 16 cases, V18 is milestone M1), a file `Vnn.yaml` with exactly that one defect in an otherwise valid rules file, and `Vnn.expected` with its command, `exit: 3` and its exact last line. Base each file on a small valid rule with an invented `JD-9nn` id; use only the invented names already in DESIGN.md.
5. Write `tests/cli/validate.test.ts`, spawning `node dist/cli.js`: `validate` on a valid temporary copy of the §1.8 file prints the PASS line with `5 rules (5 approved, 0 candidate, 0 retired)` and exits 0; a file with two errors prints both lines and ends `(+1 more error)`; a missing file ends `ERROR claims-lint: cannot read rules file "<path>": not found`; `validate` with no `--rules` exits 3 with its message; stderr stays empty.
6. Write `tests/cli/expect.test.ts`: runs `scripts/expect-all.sh tests/invalid` and asserts exit 0 and the last line `PASS expect-all: 16 cases in 1 directories`. Also prove the scripts can fail: copy one case to a temporary folder with a wrong `last:` line and assert `expect-all.sh` exits 1 with the FAIL line naming it; an empty temporary folder exits 3.
7. Commit on branch `task/004-validate-command`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Known gaps
- `scripts/expect-all.sh` needs `dist/cli.js`; the vitest global setup builds it before the suite, so the tests can call the script directly.
- "1 directories" is the fixed plural form, kept simple so the result line is one template.
- If `validateRules` or `loadRulesFile` disagrees with DESIGN.md §1.7 for some case, do not change them: write the `.expected` file to the design, let that case fail, and report the disagreement.
- Your sandbox has no network. `npm ci --offline --no-audit` installs from the local package cache, and this order adds no dependency. If the install reports a missing package, stop and say so; do not try another way to fetch it. The dependency audit is run outside the worker's sandbox, before the merge.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci --offline --no-audit` exits 0 and `npm run check` exits 0.
- [ ] `npm run build && node dist/cli.js validate --rules tests/invalid/V01.yaml; echo "exit $?"` prints the V01 line twice (error line, then result line) and `exit 3`.
- [ ] `scripts/expect-all.sh tests/invalid` exits 0 and its last line is `PASS expect-all: 16 cases in 1 directories`.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- The example rules files and their ledgers: work order 005.
- `check`, `selftest`, `explain`, `drift`, and every NSZ code other than NSZ-01 and NSZ-02.
- Changing anything under `src/rules/`.

## Result
Merged 2026-12-07 as `df02fda` (fast-forward; two commits, `3340339` and `df02fda`, on `9eea7c3`). Worker: Sonnet 5.5 at medium effort. Merged = first gate-passed commit: no; the review's fix round came first.

- Attempt 1, on 2026-12-06, passed the gate with the ownership check on: `PASS npm-check: type check clean, 137 tests passed in 7 files; only owned paths changed`. 143,646 tokens, 64 tool calls, about 9.5 minutes. `scripts/expect-all.sh tests/invalid` printed `PASS expect-all: 16 cases in 1 directories`, and probes of `validate` with no `--rules`, an empty `--rules`, a missing file, a directory, an empty file and an unknown flag each gave exit 3 and the expected line.
- The worker added, unasked, and reported: a stray word after `validate` gives `unexpected argument "<word>"`. `src/commands/validate.ts` also holds the `CommandResult` and `Handler` types the CLI shares.
- Review: `gpt-6.2-astra` (OpenAI), at high effort, in two scopes, found 17 defects, all reproduced, 0 wrong (`docs/reviews/m0-004_verification.md`). 13 were in what 004 added; 4 were older (A-F1, A-F2, A-F4, A-F5).
- Attempt 2, on 2026-12-07, the fix round, sent to the same worker with its context: 14 fixes (A-F2, A-F3, A-F6 to A-F8, B-F1 to B-F9) and 11 new tests. The gate passed with the ownership check on: `PASS npm-check: type check clean, 148 tests passed in 7 files; only owned paths changed`. 209,421 tokens as reported, 21 tool calls, about 4 minutes; the report does not say whether the token figure includes attempt 1.
- Checked after the gate: the reviewer's reproductions for all 14 fixes, run unchanged under `/bin/bash` 3.2.57 and bash 5.3.9, each give the result the decisions require. V13's, V14's and V19's repaired fixtures agree with DESIGN.md §2.5, §3.2 and §5.3; all 16 `.expected` lines are unchanged and all 16 cases pass.
- The worker added, unasked: `expect-all.sh` also rejects a directory name that holds a control character, and a FAIL line shows control characters as `?`.
- Install and audit: the worker ran `npm ci --offline --no-audit`, exit 0. `npm audit`, run outside the worker's sandbox on the unchanged lockfile, exited 0 with "found 0 vulnerabilities" on 2026-12-06 and again before the merge on 2026-12-07.
- After the merge, the suite on `main` failed 2 runs in 8: the test "inherited errexit, nounset and CDPATH do not change the result" runs all 16 cases four times and sometimes runs past vitest's 5-second limit. No assertion failed. Work order 012 fixes it.
- Left to work order 012: A-F1, A-F4 and A-F5, in `src/rules/`, which 004 may not change.

## Review
*Filled in by the lead.*
