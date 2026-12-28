# 025-review-fixes-commands (milestone M1)
**Status:** merged · **Branch:** `task/025-review-fixes-commands`

```harness-spec
{
 "spec_version": 1,
 "id": "025-review-fixes-commands",
 "family": "code",
 "task_type": "cli",
 "status": "merged",
 "assignee": null,
 "branch": "task/025-review-fixes-commands",
 "owns": [
  "src/cli.ts",
  "src/commands/",
  "src/report/",
  "schema/report.v1.json",
  "tests/cli/",
  "tests/unit/report/",
  "tests/golden/",
  "tests/no-silent-zero/",
  "tests/meta/"
 ],
 "forbids": [
  "README.md",
  "checks/",
  "docs/",
  ".harness/",
  "package.json",
  "package-lock.json",
  "scripts/",
  "schema/rules.v1.json",
  "examples/",
  "src/text/",
  "src/match/",
  "src/engine/",
  "src/rules/",
  ".github/"
 ],
 "read_first": [
  "docs/DESIGN.md",
  "docs/reviews/m1-014-021_gpt-6.3-astra_C.md",
  "src/commands/args.ts",
  "src/commands/check.ts",
  "src/commands/check-file.ts",
  "src/commands/selftest.ts",
  "src/commands/selftest-rule.ts",
  "src/report/json.ts",
  "src/report/summary.ts",
  "src/report/text.ts",
  "schema/report.v1.json",
  "tests/cli/helpers.ts",
  "tests/cli/golden.test.ts"
 ],
 "gate": {
  "argv": [
   "checks/npm-check.sh"
  ],
  "timeout_s": 600
 },
 "review_tier": "P2",
 "parallel_safe": true,
 "budget": {
  "max_attempts": 2,
  "max_tokens": null,
  "max_budget_usd": null
 },
 "checkpoint_every_n_tool_calls": 25
}
```

## Goal
`check --json` never damages a file it was given, and every error of a run is printed. This order fixes findings C-F20 to C-F28 of the outside review.

## Read first
- `docs/DESIGN.md`: §5 and §6. They are the specification.
- `docs/reviews/m1-014-021_gpt-6.3-astra_C.md`: C-F20 to C-F28, each with the command that shows it.
- The code to fix: `src/commands/args.ts`, `src/commands/check.ts`, `src/commands/check-file.ts`, `src/commands/selftest.ts`, `src/commands/selftest-rule.ts`, `src/report/json.ts`, `src/report/summary.ts` and `src/report/text.ts`.
- `schema/report.v1.json`: the description of `rules_run`.
- `tests/cli/helpers.ts` and `tests/cli/golden.test.ts`: `claims()` validates a report; the golden runner does not use it yet.

## You may change
- `src/cli.ts`, `src/commands/`, `src/report/`
- `schema/report.v1.json`: descriptions only
- `tests/cli/`, `tests/unit/report/`, `tests/golden/`, `tests/no-silent-zero/`, `tests/meta/`

## Build
**How to work through the list**
- The review file holds, for each finding, a command that shows it and a suggested fix. The rule in `docs/DESIGN.md` decides, not the suggestion. DESIGN.md was changed after the review: read it as it is now.
- Start each finding with a test that fails for the stated reason, then fix the cause, not the one example. Name the finding in the test title, for example `T-MD-02 (A-F1): ...`.
- Existing tests may pin the old behaviour. Change such an expectation only when DESIGN.md now says otherwise, and list each one in your report with its section.
- If two sentences of DESIGN.md disagree, stop and report. Where it is silent, take the reading that reports more, and list it.
- Install with `npm ci --offline --no-audit`. Run the tool as `node dist/cli.js` after `npm run build`, not with `npx`.
- Commit on the task branch with the author git is already set up with, change no git setting, and end the message with `Co-Authored-By: <your model name> <noreply@anthropic.com>`. Add no `Claude-Session:` line.

1. **`--json` never damages a file, in `src/commands/check.ts`:** C-F20 (the file behind standard input), C-F21 (the file or pipe that standard output goes to), C-F22 (a symbolic link to an input that does not exist yet, through several links too). The messages are in §5.4. Compare by device and inode where the file exists, and by the resolved path where it does not. `/dev/null` and a terminal as standard output are not refused.
2. **Errors:** C-F24 (`src/commands/args.ts`: the first conflict on the command line is the one reported), C-F25 (`src/report/text.ts`: each run-level error has a line of its own, §5.2), C-F23 (`src/commands/check-file.ts`: a NUL character in a fixture is an ERROR, §6.1), C-F27 (`src/commands/selftest.ts`: an ERROR about a fixture ends with the counts, §5.6 and §6.4).
3. **`rules_run` (C-F26), in `src/commands/check.ts` and `src/report/json.ts`:** the number of rules that judged some text, 0 when no file could be judged.
4. **Golden runs (C-F28), in `tests/cli/golden.test.ts`:** every golden `check` run also writes a JSON report to a temporary file, validates it against `schema/report.v1.json`, and compares its result, exit code and counts with what was printed. The `.expected` files keep their command lines.

## Tests
- Each finding: its review example and the neighbouring case that must still work, for example `--json new.json` in a new place, and `check - < a.txt --json b.json`.
- For C-F20 to C-F22, assert that the bytes of the file are unchanged, or that it still does not exist.
- An input error together with a failed JSON write prints both lines, in the order of §5.2.

## Known gaps
- Another process may replace a file between the comparison and the write. Not covered.
- On a disk that ignores case, a missing input and a `--json` path that differ only in case are not seen as the same. No file is lost, because the input does not exist.

## Done when
- [ ] `node dist/cli.js check - --rules examples/jane-doe/rules.yaml --json letter.txt < letter.txt`, in a temporary directory, exits 3 and leaves `letter.txt` as it was.
- [ ] Every finding listed under Build has at least one test that names it: `grep -rhoE '\((A-F|B-F|C-F|N-)[0-9]+\)' tests | sort -u` lists them all. Your report has one line for each: the test, and what the review's own command prints now.
- [ ] From your worktree's root (the gate checks the current directory), run the gate script that lives in the main checkout: `"$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/checks/npm-check.sh"`. It prints `PASS npm-check: ...` and exits 0.
- [ ] `git status --porcelain` is empty after your commit, and `git log -1 --format=%B | grep -c Claude-Session` prints `0`.

## Out of scope
- How text is read (022) and judged (023).
- A new field in the JSON report.
- `README.md`: C-F29 to C-F32 are the orchestrator's.

## Result
Merged 2026-12-27 as `9421867` (worker) and `ef2a1d6` (orchestrator). Attempt 1 passed the gate: `PASS npm-check: type check clean, 1455 tests passed in 55 files; only owned paths changed`. Worker: Sonnet 5.5 at medium effort, 161,229 tokens, 31 tool calls, about 13 minutes. Merged = first gate-passed commit: no.

- All nine findings are fixed.
- `npm audit`, run before the merge: 0 vulnerabilities.

## Review
The orchestrator read the source in full and tried a dozen unusual report paths: hard links, links through a folder, a loop of links, `/dev/stdout`, redirected output. No input was damaged, and no source had to change.

27 deliberate breakages: the worker's tests caught 21. Four more are caught after tests were added, one changes no result, and one (two files with the same number on two disks) cannot be tested on one disk.
