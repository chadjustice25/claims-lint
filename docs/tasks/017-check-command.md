# 017-check-command (milestone M1)
**Status:** merged · **Branch:** `task/017-check-command`

```harness-spec
{
 "spec_version": 1,
 "id": "017-check-command",
 "family": "code",
 "task_type": "cli",
 "status": "merged",
 "assignee": null,
 "branch": "task/017-check-command",
 "owns": [
  "src/cli.ts",
  "src/commands/",
  "src/report/",
  "src/rules/load.ts",
  "schema/report.v1.json",
  "tests/cli/",
  "tests/no-silent-zero/",
  "tests/unit/report/"
 ],
 "forbids": [
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "schema/rules.v1.json",
  "scripts/",
  "examples/",
  "src/engine/",
  "src/match/",
  "src/text/",
  "tests/invalid/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "checks/npm-check.sh",
  "src/cli.ts",
  "src/commands/validate.ts",
  "src/rules/load.ts",
  "scripts/expect-all.sh"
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

**Runs after 016.** Do not route it until work order 016 is merged: it prints what that engine returns.

## Goal
`claims-lint check FILE... --rules RULES` works: it reads the files, runs every approved rule over the checked regions, prints the report of §5.2, can write the JSON report of §5.4, and ends with the result line and the exit code a script can trust. Nothing is ever skipped without a line saying so.

## Read first
- `docs/DESIGN.md`: §2.1, §2.4, §2.5 (the header lines), §3.3, §4.1, §4.12, all of §5 but `explain` and `drift`, and the rows Output, Exit codes and No silent zero in §8.1, with T-ADV-08 to T-ADV-11, T-ADV-13, T-ADV-14 and T-ADV-16 in §8.2. They are the specification.
- `checks/npm-check.sh`: the gate.
- `src/cli.ts` and `src/commands/validate.ts`: the command table, the result line and the argument style you follow.
- `src/rules/load.ts`: the reasons for a file that cannot be read.
- `scripts/expect-all.sh`: runs the cases of step 5.
- The exported functions of `src/text/` and `src/engine/`.

## You may change
- `src/cli.ts`, `src/commands/` and `src/report/` (new)
- `src/rules/load.ts`, only to export what the reasons of NSZ-16 and NSZ-17 need
- `schema/report.v1.json` (new)
- `tests/cli/`, `tests/no-silent-zero/` (new) and `tests/unit/report/` (new); do not weaken or delete an existing test

Nothing else. No new dependency.

## Build
1. **Arguments** (`src/commands/check.ts`): §5.1, left to right, the first problem reported. `validate` keeps its exact messages; share the code that reads a flag's value if that makes both shorter.
2. **One file** (`src/commands/check-file.ts`): bytes to findings, in the order decode, scope, flatten or map, normalise, paragraphs and words, then `runRule` for each rule. It returns data and prints nothing; `selftest` (018) will call it with a text in place of a file.
   - Flatten and normalise a region once, not once per rule: the Markdown parser takes about 6 seconds for 1 MB. `flattenDetailed` gives both the text and what `selectLines` takes as its last argument.
   - Every condition of §5.7 that a file can meet is returned as an error, one per region for NSZ-05, never as an empty result.
3. **Report** (`src/report/text.ts` and `src/report/json.ts`): §5.2 to §5.4. Reasons come from the engine and are printed as they are.
   - Positions for many findings on one long line take time linear in that line, not one scan of it per finding.
   - `schema/report.v1.json` describes the JSON, with `additionalProperties: false` at every level.
4. **Exit code and result line** (`src/commands/check.ts`, `src/cli.ts`): §5.5 and §5.6, `--strict` included. Findings of the readable files are printed before the ERROR result line.
   - When stdout is closed early (`check ... | head -1`), the process ends without a loop or a stack trace.
5. **Cases** (`tests/no-silent-zero/`): one `NSZ-xx.expected` file, with its rules or input file beside it, for every row of §5.7 that `check` can meet and that a command line without quoting can express. The others are tests in `tests/cli/`.
6. Commit on branch `task/017-check-command`. Use the repository's configured author; do not change any git config. End the commit message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Never add a `Claude-Session:` line or any other session link: this repository is going public.

## Tests
Name each test with its ID from §8.1. Tests in `tests/cli/` spawn the built command and assert the exit code and the full stdout, not a part of it.
- T-OUT-01 to T-OUT-06 and T-EXIT-01 to T-EXIT-08; T-NSZ for every row but 14 and 15; the header half of T-SCOPE-08 to T-SCOPE-10 and of T-LINES-06. The golden files of §8.3 are work order 019: use small inputs of your own, written to a temporary folder.
- Every argument rule of §5.1: each flag without a value, with an empty value, twice, and as `--flag=value`; a value that starts with `-`; an unknown flag before and after a file.
- Several files in one run: one that passes, one that fails, one that cannot be read, in every order. The exit code is 3 each time, and the findings are printed each time.
- T-OUT-05: two runs give the same bytes, and no absolute path appears in the output or the JSON.
- T-OUT-06: the JSON of every run in the test file is valid against `schema/report.v1.json`, checked by a small function in the tests that throws on a schema keyword it does not know. A changed key, a missing key and a wrong type are each caught.
- `--json` naming the rules file or an input file, also through `./` and a symbolic link: refused, and the file's bytes are unchanged.
- Worst cases, each with a time limit in the test: 20,000 findings on one line, under 10 seconds; T-ADV-10 (1 MB of `.txt` with Jane Doe's rules), under 60 seconds.

## Known gaps
- If two sentences of DESIGN.md disagree, stop at that point and report it. Do not choose for the maintainer.
- Where DESIGN.md is silent, choose the reading that reports more, carry on, and list the choice in your report.
- Your sandbox has no network. `npm ci --offline --no-audit` installs from the local package cache. If the install reports a missing package, stop and say so; do not try another way to fetch it.
- `npx --no-install claims-lint` hangs in your sandbox. Run `node dist/cli.js` instead.
- The gate script lives in the main checkout, never your worktree, but it judges the current directory: run it from your worktree's root, as the Done-when command shows.
- Use Node 24.22.3. If your shell refuses `source ~/.nvm/nvm.sh`, put `$HOME/.nvm/versions/node/v24.22.3/bin` first on `PATH` in each command instead.

## Done when
- [ ] `npm ci --offline --no-audit` exits 0 and `npm run check` exits 0.
- [ ] `scripts/expect-all.sh tests/invalid tests/no-silent-zero` prints `PASS expect-all: ...` and exits 0.
- [ ] `printf 'I single-handedly rebuilt it.\n' | node dist/cli.js check - --rules examples/jane-doe/rules.yaml | tail -1` prints `FAIL claims-lint: 1 error, 0 advisory in 1 of 1 files (5 rules, 0 allowed)`.
- [ ] `grep -rhoE 'T-OUT-0[1-6]|T-EXIT-0[1-8]' tests/cli tests/unit/report | sort -u | wc -l` prints `14`.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- `selftest`, V18 and `tests/meta/` (018); samples, goldens and `tests/adversarial/` (019).
- `explain`, `drift` and `--mutate`: they stay an unknown command or flag.

## Result
Merged 2026-12-26 as `491b553` (worker) and `8dd2799` (orchestrator, tests only), fast-forward on `315c6f5`. Attempt 1 passed the gate with the ownership check on, with 993 tests; the merged commit passes it with 1,003: `PASS npm-check: type check clean, 1003 tests passed in 37 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 241,106 tokens, 44 tool calls, about 18 minutes. Merged = first gate-passed commit: no.

- 1 MB of `.txt` with Jane Doe's rules takes 0.4 seconds, and 20,000 findings on one line 0.3 seconds.
- Settled by the worker and now in DESIGN.md: the extra keys of the JSON report, `, <n> retired skipped` in the header, and `--require-markers` with `--scope whole` as an error.
- `--stdin-format` without `-` is accepted and has no effect.
- `npm audit`, run before the merge: 0 vulnerabilities.

## Review
No outside review yet. The orchestrator read the source in full and ran the built command on broken markers, front matter, odd encodings, directories and overwrites. No defect was found in the source; the gaps were in its tests.

36 deliberate breakages of the source: the tests catch 33, nine of them only after tests were added (the worst: nothing noticed when a rule's line filter was ignored). One is stopped by the type check, and two change no result.
